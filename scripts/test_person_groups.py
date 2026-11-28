from __future__ import annotations

import json
import unittest

import numpy as np

from backend.person_groups import group_candidates


class PersonGroupTests(unittest.TestCase):
    def test_tracks_and_sface_similarity_group_candidate_frames_conservatively(self):
        same = np.zeros(128, dtype=np.float32)
        same[0] = 1
        different = np.zeros(128, dtype=np.float32)
        different[1] = 1
        borderline = np.zeros(128, dtype=np.float32)
        borderline[0] = 0.395
        borderline[2] = np.sqrt(1 - borderline[0] ** 2)
        strong = np.zeros(128, dtype=np.float32)
        strong[0] = 0.82
        strong[2] = np.sqrt(1 - strong[0] ** 2)

        def row(candidate_id, timestamp, track, descriptor):
            return {
                "id": candidate_id, "clip_id": "clip-a", "frame_seconds": timestamp,
                "track_id": track, "score": 70,
                "descriptor_json": json.dumps(descriptor.tolist()),
                "flags_json": json.dumps([]),
            }

        groups = group_candidates([
            row("a", 1, 1, same),
            row("b", 2, 7, strong),
            row("c", 3, 9, different),
            row("d", 4, 0, borderline),
            {**row("e", 5, 0, same), "flags_json": json.dumps(["low resolution"])},
        ])

        self.assertEqual(len(groups), 4)
        self.assertEqual(groups[0]["candidateIds"], ["a", "b"])
        self.assertEqual(groups[0]["trackIds"], [1, 7])
        self.assertIn("SFace similarity assist", groups[0]["groupingMethod"])
        self.assertEqual(groups[0]["label"], "Possible group 01")
        self.assertEqual(groups[1]["candidateIds"], ["c"])
        self.assertEqual(groups[2]["candidateIds"], ["d"])
        self.assertEqual(groups[3]["candidateIds"], ["e"])


if __name__ == "__main__":
    unittest.main()
