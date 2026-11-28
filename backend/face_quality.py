"""Supervised face-crop quality scoring with a heuristic fallback."""

import json
from functools import lru_cache

import numpy as np

from backend import store

FEATURES = ("sharpness", "illumination", "faceSize", "pose", "confidence", "occlusionFree")


@lru_cache(maxsize=1)
def _parameters():
    path = store.ROOT / "models" / "face_quality.json"
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        if data["version"] != 1 or tuple(data["features"]) != FEATURES:
            return None
        weights = np.asarray(data["weights"], dtype=float)
        if weights.shape == (len(FEATURES) + 1,) and np.isfinite(weights).all():
            return weights
    except (OSError, ValueError, TypeError, KeyError):
        pass
    return None


def predict(metrics: dict, fallback: float) -> float:
    weights = _parameters()
    if weights is None:
        return fallback
    features = np.asarray([1.0, *(metrics[key] / 100 for key in FEATURES)])
    return float(np.clip(features @ weights, 0, 100))
