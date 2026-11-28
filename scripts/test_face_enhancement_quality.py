import unittest

import numpy as np

from backend import analysis
from backend.face_enhancement import quality


class FaceQualityTests(unittest.TestCase):
    def test_low_interocular_resolution_reduces_quality_score(self):
        face = np.full((80, 80, 3), 120, dtype=np.uint8)

        def detection(eye_distance):
            return np.array([20, 15, 40, 45, 40 - eye_distance / 2, 28,
                             40 + eye_distance / 2, 28, 40, 40, 32, 51, 48, 51, 0.95])

        clear_score, _, clear_flags = analysis._occlusion_and_quality(face, detection(28), face, 0.95, 0)
        low_score, _, low_flags = analysis._occlusion_and_quality(face, detection(8), face, 0.95, 0)
        self.assertGreater(clear_score, low_score)
        self.assertNotIn("low resolution", clear_flags)
        self.assertIn("low resolution", low_flags)

    def test_source_crop_requires_face_redetection(self):
        crop = np.full((80, 80, 3), 120, dtype=np.uint8)
        landmarks = np.array([[25, 28], [55, 28], [40, 42], [29, 55], [51, 55]], dtype=np.float32)
        no_face = lambda _frame: np.empty((0, 15), dtype=np.float32)

        self.assertEqual(quality(crop, no_face, (landmarks, 0.99))["score"], 0.0)
        self.assertGreater(
            quality(crop, no_face, (landmarks, 0.99), allow_geometry_fallback=True)["score"],
            0.0,
        )


if __name__ == "__main__":
    unittest.main()
