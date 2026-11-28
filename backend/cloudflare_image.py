"""Opt-in AI illustration from reviewed CCTV crops. Never use as source evidence."""

from __future__ import annotations

import base64
import json
import os
import re
import urllib.error
import urllib.request
import uuid

import cv2
import numpy as np

MODEL = "@cf/black-forest-labs/flux-2-dev"
NOTICE = "AI GENERATED - NOT CCTV EVIDENCE"


def config() -> tuple[str, str]:
    account = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "").strip()
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "").strip()
    if not re.fullmatch(r"[a-fA-F0-9]{32}", account) or not token:
        raise ValueError("Cloudflare Account ID and API token are needed in the local .env file.")
    return account, token


def _reference(crop: np.ndarray) -> bytes:
    height, width = crop.shape[:2]
    scale = min(1.0, 510 / max(height, width))
    if scale < 1:
        crop = cv2.resize(crop, (max(1, round(width * scale)), max(1, round(height * scale))))
    ok, encoded = cv2.imencode(".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 90])
    if not ok:
        raise ValueError("A selected face frame could not be prepared.")
    return encoded.tobytes()


def label_image(image_bytes: bytes) -> bytes:
    """Embed a visible warning in downloaded AI images, regardless of provider."""
    if len(image_bytes) > 15_000_000:
        raise ValueError("Image is too large")
    frame = cv2.imdecode(np.frombuffer(image_bytes, dtype=np.uint8), cv2.IMREAD_COLOR)
    if frame is None:
        raise ValueError("Invalid image")
    height, width = frame.shape[:2]
    band = max(46, round(height * 0.075))
    labelled = cv2.copyMakeBorder(frame, 0, band, 0, 0, cv2.BORDER_CONSTANT, value=(15, 32, 53))
    cv2.putText(labelled, NOTICE, (max(12, width // 35), height + band // 2 + 7),
                cv2.FONT_HERSHEY_SIMPLEX, min(0.9, width / 1050), (255, 255, 255), 2, cv2.LINE_AA)
    ok, encoded = cv2.imencode(".png", labelled)
    if not ok:
        raise ValueError("Could not label the AI image")
    return encoded.tobytes()


def generate(crops: list[np.ndarray]) -> bytes:
    account, token = config()
    if not 2 <= len(crops) <= 4:
        raise ValueError("Select two to four frames of the same person.")
    boundary = "drishti-" + uuid.uuid4().hex
    fields = [
        ("prompt", b"Create a photorealistic, high-detail AI-generated contact sheet using these reference images of the same person. Three distinct panels: front, left profile, right profile. Keep facial proportions, skin tone, hair, and other visible traits as consistent with the references as possible; do not beautify or alter them. Preserve eyeglasses exactly when visible, including frame shape and color, and keep visible accessories such as a cap, mask, or jewelry in every panel. Never remove, add, or change an accessory. Do not invent hidden facial details, scars, tattoos, names, age, identity, or evidence. Side profiles are speculative because unseen angles cannot be recovered from the references. Neutral plain background, consistent natural lighting, no text."),
        ("width", b"1024"), ("height", b"768"), ("steps", b"25"),
    ]
    body = bytearray()
    for name, value in fields:
        body.extend(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{name}\"\r\n\r\n".encode())
        body.extend(value + b"\r\n")
    for index, crop in enumerate(crops):
        body.extend(f"--{boundary}\r\nContent-Disposition: form-data; name=\"input_image_{index}\"; filename=\"reference-{index}.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n".encode())
        body.extend(_reference(crop) + b"\r\n")
    body.extend(f"--{boundary}--\r\n".encode())
    request = urllib.request.Request(
        f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{MODEL}",
        data=bytes(body), method="POST",
        headers={"Authorization": f"Bearer {token}", "Content-Type": f"multipart/form-data; boundary={boundary}"},
    )
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            payload = json.load(response)
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"Cloudflare image request failed (HTTP {exc.code}).") from None
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        raise RuntimeError("Cloudflare image service did not return a usable response.") from None
    result = payload.get("result") if isinstance(payload, dict) else None
    image = result.get("image") if isinstance(result, dict) else None
    if not isinstance(payload, dict) or not payload.get("success") or not isinstance(image, str):
        raise RuntimeError("Cloudflare did not return an image. Check account access and model permissions.")
    try:
        image_bytes = base64.b64decode(image, validate=True)
        return label_image(image_bytes)
    except (ValueError, cv2.error):
        raise RuntimeError("Cloudflare returned an unreadable image.") from None
