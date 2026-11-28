"""Operator-approved upload to a controlled instance of the Windows default browser.

Google login stays in the browser. This never reads a Google password or exports
its cookies; the dedicated profile is stored locally and excluded from Git.
"""

from __future__ import annotations

import base64
import tempfile
import time
from pathlib import Path
from typing import Callable

from selenium import webdriver
from selenium.common.exceptions import WebDriverException
from selenium.webdriver.common.by import By
from selenium.webdriver.common.keys import Keys
from selenium.webdriver.support.ui import WebDriverWait

from backend import gemini_handoff, store

try:
    import winreg
except ImportError:  # Linux deployments can still use the manual handoff.
    winreg = None


def default_browser() -> str:
    if winreg is None:
        raise RuntimeError("Auto upload abhi Windows par available hai. Manual handoff use karein.")
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                       r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice") as key:
        name = str(winreg.QueryValueEx(key, "ProgId")[0]).lower()
    for browser in ("firefox", "chrome", "edge"):
        if browser in name or (browser == "edge" and "mse" in name):
            return browser
    raise RuntimeError("Default browser Firefox, Chrome ya Edge hona chahiye. Gemini manual handoff use karein.")


def _driver(browser: str):
    profile = store.DATA / f"gemini-{browser}-automation-profile"
    profile.mkdir(parents=True, exist_ok=True)
    if browser == "firefox":
        options = webdriver.FirefoxOptions()
        options.add_argument("-profile")
        options.add_argument(str(profile))
        return webdriver.Firefox(options=options)
    if browser == "chrome":
        options = webdriver.ChromeOptions()
        options.add_argument(f"--user-data-dir={profile}")
        return webdriver.Chrome(options=options)
    options = webdriver.EdgeOptions()
    options.add_argument(f"--user-data-dir={profile}")
    return webdriver.Edge(options=options)


def _images(driver) -> set[str]:
    return set(driver.execute_script("return [...document.images].map(x => x.currentSrc || x.src).filter(Boolean)"))


def _image_bytes(driver, source: str) -> bytes | None:
    try:
        encoded = driver.execute_async_script("""const [src, done] = arguments;
            fetch(src, {credentials: 'include'}).then(response => response.blob()).then(blob => {
              if (!blob.type.startsWith('image/') || blob.size > 15000000) return done(null);
              const reader = new FileReader();
              reader.onload = () => done(reader.result.split(',')[1]);
              reader.onerror = () => done(null);
              reader.readAsDataURL(blob);
            }).catch(() => done(null));""", source)
        return base64.b64decode(encoded, validate=True) if encoded else None
    except (WebDriverException, ValueError):
        return None


def run(frame_paths: list[Path], report: Callable[[str, str], None]) -> bytes:
    if not 2 <= len(frame_paths) <= 8:
        raise ValueError("Ek person ke 2 se 8 frames chunein.")
    browser = default_browser()
    report("opening", f"Default {browser.title()} browser khul raha hai…")
    try:
        driver = _driver(browser)
    except WebDriverException as exc:
        raise RuntimeError(f"{browser.title()} automation shuru nahi hui. .\\start-tool.ps1 -Setup chalayein, ya manual handoff use karein.") from exc
    try:
        driver.get(gemini_handoff.URL)
        report("login", "Zaroorat ho to Gemini mein sign in karein. Browser khula rakhein.")
        with tempfile.TemporaryDirectory(prefix="drishti-gemini-") as temp:
            paths = []
            for index, source in enumerate(frame_paths, 1):
                destination = Path(temp) / f"frame-{index:02d}.jpg"
                destination.write_bytes(source.read_bytes())
                paths.append(str(destination))

            def file_input_ready(d):
                if not d.current_url.startswith("https://gemini.google.com/"):
                    return False
                inputs = d.find_elements(By.CSS_SELECTOR, 'input[type="file"]')
                if inputs:
                    return inputs[-1]
                buttons = d.find_elements(By.XPATH, '//button[contains(@aria-label,"Upload") or contains(@aria-label,"Add files")]')
                if buttons:
                    buttons[0].click()
                return False

            try:
                upload = WebDriverWait(driver, 300, poll_frequency=2).until(file_input_ready)
                report("uploading", f"{len(paths)} selected frames Gemini ko upload ho rahe hain…")
                if upload.get_attribute("multiple") is not None:
                    upload.send_keys("\n".join(paths))
                else:
                    for path in paths:
                        upload = WebDriverWait(driver, 20).until(file_input_ready)
                        upload.send_keys(path)
                before = _images(driver)
                composer = WebDriverWait(driver, 30).until(lambda d: next((x for x in d.find_elements(
                    By.CSS_SELECTOR, '[contenteditable="true"], textarea') if x.is_displayed()), None))
                composer.send_keys(gemini_handoff.PROMPT)
                composer.send_keys(Keys.ENTER)
                report("generating", "Frames aur prompt bhej diye. Gemini image bana raha hai…")
                deadline = time.monotonic() + 240
                while time.monotonic() < deadline:
                    for image in reversed(driver.find_elements(By.CSS_SELECTOR, "img")):
                        try:
                            source = image.get_attribute("currentSrc") or image.get_attribute("src")
                            if source not in before and image.size["width"] >= 400 and image.size["height"] >= 400:
                                return _image_bytes(driver, source) or image.screenshot_as_png
                        except WebDriverException:
                            continue
                    time.sleep(2)
                raise RuntimeError("Gemini output auto-import nahi hua. Browser se image download karke manual import karein.")
            except WebDriverException as exc:
                raise RuntimeError("Gemini page control badal gaya ya login poora nahi hua. Manual handoff use karein.") from exc
    finally:
        try:
            driver.quit()
        except WebDriverException:
            pass
