from __future__ import annotations

import unittest

from backend.analysis import transaction_offset
from backend.geometry_analysis import observed_landmarks, region_availability


class GeometryResearchTests(unittest.TestCase):
    def test_absolute_incident_time_maps_to_clip_relative_offset(self):
        self.assertEqual(transaction_offset({
            "time_mode": "absolute",
            "clip_start_time": "2026-11-29T14:00",
            "transaction_time": "2026-11-29T16:00",
        }), 7200)

    def test_mixed_timezone_basis_is_rejected(self):
        with self.assertRaisesRegex(ValueError, "same timezone basis"):
            transaction_offset({
                "time_mode": "absolute",
                "clip_start_time": "2026-11-29T14:00",
                "transaction_time": "2026-11-29T16:00+05:30",
            })

    def test_unsupported_facial_regions_remain_unavailable(self):
        points = [[20, 20], [40, 20], [30, 31], [23, 42], [37, 42]]
        regions = {item["region"]: item["status"] for item in region_availability(points, 60, 70)}
        self.assertEqual(regions["eyes"], "points_observed")
        self.assertEqual(regions["nose"], "point_observed")
        self.assertEqual(regions["mouth"], "points_observed")
        for region in ("forehead", "cheeks", "chin", "jawline"):
            self.assertEqual(regions[region], "unavailable")

    def test_out_of_crop_landmark_is_not_reported_as_observed(self):
        values = observed_landmarks([[-1, 3]], 20, 20)
        self.assertEqual(values[0]["status"], "unavailable")
        self.assertIsNone(values[0]["point"])
        self.assertEqual(values[2]["status"], "unavailable")


if __name__ == "__main__":
    unittest.main()
