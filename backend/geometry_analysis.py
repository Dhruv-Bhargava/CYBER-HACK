"""Conservative, source-linked geometry observations for the five-point detector.

This module deliberately does not reconstruct a 3D face, infer hidden anatomy,
classify masks/headwear, or perform identity comparison.
"""
from __future__ import annotations

import math

LANDMARK_NAMES = ("left_eye_center", "right_eye_center", "nose_point", "left_mouth_corner", "right_mouth_corner")


def observed_landmarks(points, width: int, height: int) -> list[dict]:
    """Return only valid detector points, preserving unavailable entries explicitly."""
    if width <= 0 or height <= 0:
        return [{"name": name, "status": "unavailable", "point": None} for name in LANDMARK_NAMES]
    result = []
    for index, name in enumerate(LANDMARK_NAMES):
        point = points[index] if isinstance(points, (list, tuple)) and index < len(points) else None
        try:
            x, y = float(point[0]), float(point[1])
        except (TypeError, ValueError, IndexError):
            x = y = math.nan
        valid = math.isfinite(x) and math.isfinite(y) and 0 <= x < width and 0 <= y < height
        result.append({"name": name, "status": "detector_point_observed" if valid else "unavailable", "point": [round(x, 2), round(y, 2)] if valid else None})
    return result


def region_availability(points, width: int, height: int) -> list[dict]:
    """Expose supported point locations without claiming a region is uncovered."""
    measured = observed_landmarks(points, width, height)
    by_name = {item["name"]: item["status"] for item in measured}
    return [
        {"region": "forehead", "status": "unavailable", "basis": "five-point detector has no forehead landmark"},
        {"region": "eyes", "status": "points_observed" if by_name["left_eye_center"] == by_name["right_eye_center"] == "detector_point_observed" else "unavailable", "basis": "eye-center landmarks only; no eyelid segmentation"},
        {"region": "nose", "status": "point_observed" if by_name["nose_point"] == "detector_point_observed" else "unavailable", "basis": "nose point only; no surface or depth estimate"},
        {"region": "cheeks", "status": "unavailable", "basis": "no cheek landmarks or validated occlusion segmentation"},
        {"region": "mouth", "status": "points_observed" if by_name["left_mouth_corner"] == by_name["right_mouth_corner"] == "detector_point_observed" else "unavailable", "basis": "mouth-corner points only; no coverage classification"},
        {"region": "chin", "status": "unavailable", "basis": "five-point detector has no chin landmark"},
        {"region": "jawline", "status": "unavailable", "basis": "five-point detector has no jaw contour"},
    ]
