"""Visible Gemini browser handoff for an officer-approved pair of face crops.

The browser login is performed by the operator. This module never reads passwords or
Google cookies; the dedicated browser profile stays in the local evidence directory.
"""

from __future__ import annotations

import base64
import os
import re
import time
from pathlib import Path
from typing import Callable

import cv2
import numpy as np
from playwright.sync_api import Error as PlaywrightError, TimeoutError as PlaywrightTimeout, sync_playwright

from backend import store

GEMINI_URL = "https://gemini.google.com/images"
PROMPT = (
    "Create a photorealistic, high-detail AI-generated illustration using these TWO "
    "reference images of the same person. Show three panels: front, left profile and "
    "right profile. Keep visible facial proportions, skin tone, hair, eyeglasses "
    "(same frame shape and color), and any other visible accessories consistent across "
    "all panels. Do not remove glasses, cap, mask or jewelry that appears in the "
    "references. Do not invent hidden facial details, scars, tattoos, identity, or "
    "evidence. The unseen side views are speculative. Neutral background and natural "
    "lighting. No text."
)


def browser_path() -> Path:
    configured = os.environ.get("DRISHTI_GEMINI_BROWSER_PATH", "")
    choices = [configured, r"C:\Program Files\Google\Chrome\Application\chrome.exe",
               r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
               r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
               r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"]
    for choice in choices:
        if choice and Path(choice).is_file():
            return Path(choice)
    raise RuntimeError("Chrome ya Edge nahi mila. Browser install karein ya DRISHTI_GEMINI_BROWSER_PATH set karein.")


def _upload_file(crop: np.ndarray, index: int) -> dict:
    ok, data = cv2.imencode(".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 95])
    if not ok:
        raise RuntimeError("Reference image taiyar nahi ho saki.")
    return {"name": f"drishti-reference-{index + 1}.jpg", "mimeType": "image/jpeg", "buffer": data.tobytes()}


def _image_sources(page) -> set[str]:
    return set(page.locator("img").evaluate_all("els => els.map(el => el.currentSrc || el.src).filter(Boolean)"))


def _fetch_image(page, source: str) -> bytes | None:
    try:
        encoded = page.evaluate("""async src => {
            const response = await fetch(src, {credentials: 'include'});
            if (!response.ok) return null;
            const blob = await response.blob();
            if (!blob.type.startsWith('image/') || blob.size > 15000000) return null;
            return await new Promise(resolve => { const reader = new FileReader();
                reader.onload = () => resolve(reader.result.split(',')[1]);
                reader.onerror = () => resolve(null); reader.readAsDataURL(blob); });
        }""", source)
        return base64.b64decode(encoded, validate=True) if encoded else None
    except (PlaywrightError, ValueError):
        return None


def run(crops: list[np.ndarray], report: Callable[[str, str], None],
        manual_result: Callable[[], bytes | None]) -> bytes:
    """Open a visible browser, wait for manual login, then upload and submit two crops."""
    if len(crops) != 2:
        raise ValueError("Gemini ke liye do face frames chunein.")
    browser = browser_path()
    profile = store.DATA / "gemini-browser-profile"
    profile.mkdir(parents=True, exist_ok=True, mode=0o700)
    try:
        profile.chmod(0o700)
    except OSError:
        pass
    report("opening", "Gemini browser khul raha hai…")
    with sync_playwright() as playwright:
        context = playwright.chromium.launch_persistent_context(
            str(profile), executable_path=str(browser), headless=False, accept_downloads=True,
            args=["--no-first-run"], viewport={"width": 1180, "height": 850},
            env={key: value for key, value in os.environ.items() if key not in {
                "CLOUDFLARE_API_TOKEN", "DRISHTI_BRIDGE_KEY", "DRISHTI_DISPATCH_TOKEN",
                "DRISHTI_AUDIT_CHECKPOINT_TOKEN", "DRISHTI_AUDIT_CHECKPOINT_SIGNING_KEY",
            }},
        )
        try:
            page = next((tab for tab in context.pages if tab.url.startswith("https://gemini.google.com/")), None)
            if page is None:
                page = context.new_page()
            page.goto(GEMINI_URL, wait_until="domcontentloaded", timeout=30000)
            report("login", "Gemini browser mein sign in karein. Phir Gemini tab par wapas aayein.")
            deadline = time.monotonic() + 300
            upload_menu = None
            sign_in_started = False
            while time.monotonic() < deadline:
                if not page.url.startswith("https://gemini.google.com/"):
                    page.wait_for_timeout(1500)
                    continue
                try:
                    if page.get_by_role("button", name="Sign in", exact=True).count():
                        if not sign_in_started:
                            page.get_by_role("button", name="Sign in", exact=True).first.click(timeout=2500)
                            sign_in_started = True
                        else:
                            page.reload(wait_until="domcontentloaded", timeout=15000)
                        page.wait_for_timeout(2000)
                        continue
                    page.get_by_role("button", name="Upload & tools").click(timeout=2500)
                    upload_menu = page.get_by_text(re.compile(r"Upload files|Upload from (device|computer)", re.I)).first
                    if upload_menu.count() and upload_menu.is_visible():
                        break
                    page.keyboard.press("Escape")
                except PlaywrightError:
                    pass
                page.wait_for_timeout(2000)
            else:
                raise RuntimeError("Gemini login ya image upload 5 minute mein ready nahi hua.")

            report("uploading", "Do selected face frames Gemini ko bheje ja rahe hain…")
            files = [_upload_file(crop, index) for index, crop in enumerate(crops)]
            try:
                with page.expect_file_chooser(timeout=12000) as chooser_info:
                    upload_menu.click()
                chooser = chooser_info.value
                if chooser.is_multiple():
                    chooser.set_files(files)
                else:
                    chooser.set_files(files[0])
                    page.get_by_role("button", name="Upload & tools").click()
                    with page.expect_file_chooser(timeout=12000) as second:
                        page.get_by_text(re.compile(r"Upload files|Upload from (device|computer)", re.I)).first.click()
                    second.value.set_files(files[1])
            except PlaywrightTimeout:
                file_input = page.locator('input[type="file"]').last
                if not file_input.count() or file_input.get_attribute("multiple") is None:
                    raise RuntimeError("Gemini upload control badal gaya hai. Browser mein manually frames upload karein.") from None
                file_input.set_input_files(files)
            page.wait_for_timeout(1500)
            composer = page.get_by_role("textbox", name="Enter a prompt for Gemini")
            composer.fill(PROMPT)
            before = _image_sources(page)
            composer.press("Enter")
            report("generating", "Gemini image bana raha hai. Browser khula rakhein…")
            deadline = time.monotonic() + 240
            while time.monotonic() < deadline:
                uploaded = manual_result()
                if uploaded:
                    return uploaded
                try:
                    options = page.locator("img").evaluate_all("""els => els.map(el => ({
                        src: el.currentSrc || el.src, width: el.naturalWidth, height: el.naturalHeight,
                        alt: el.alt || ''})).filter(x => x.src && x.width >= 512 && x.height >= 512)""")
                    for option in reversed(options):
                        if option["src"] in before:
                            continue
                        image = _fetch_image(page, option["src"])
                        if image:
                            return image
                except PlaywrightError:
                    pass
                page.wait_for_timeout(2500)
            report("manual_result", "Gemini ki image ban gayi ho to browser se download karein, phir yahan image file chunein.")
            deadline = time.monotonic() + 300
            while time.monotonic() < deadline:
                image = manual_result()
                if image:
                    return image
                page.wait_for_timeout(1000)
            raise RuntimeError("Gemini image 5 minute mein import nahi hui. Dobara koshish karein.")
        except PlaywrightTimeout as exc:
            raise RuntimeError("Gemini page ka control nahi mila. Browser mein manually check karein.") from exc
        finally:
            context.close()
