"""Conservative, within-analysis grouping of face crops for investigator review."""
from __future__ import annotations

import numpy as np

from backend import store

# Pairwise verification thresholds are too permissive for clustering many crops.
# Use a stricter local threshold and leave low-quality faces ungrouped.
# Conservative grouping threshold: uncertain/occluded crops stay separate for
# investigator review instead of being presented as one person.
SIMILARITY_THRESHOLD = 0.78
UNRELIABLE_FLAGS = {"low resolution", "low face confidence", "partial face", "turned face",
                    "possible mask", "possible helmet", "possible cap / headgear"}


def group_candidates(rows: list[dict]) -> list[dict]:
    """Group by continuous person track first, then conservative SFace similarity.

    These are review groups, not verified identities. Tracks without usable
    embeddings remain separate unless their local person tracker is continuous.
    """
    groups: list[dict] = []
    track_groups: dict[tuple[str, str, int], int] = {}
    for row in sorted(rows, key=lambda item: (float(item["frame_seconds"]), int(item["track_id"]), item["id"])):
        descriptor = np.asarray(store.json_load(row.get("descriptor_json"), []), dtype=np.float32)
        flags = set(store.json_load(row.get("flags_json"), []))
        if flags & UNRELIABLE_FLAGS:
            descriptor = None
        if descriptor is not None and (descriptor.shape != (128,) or not np.isfinite(descriptor).all()):
            descriptor = None
        elif descriptor is not None and np.linalg.norm(descriptor) > 0:
            descriptor = descriptor / np.linalg.norm(descriptor)
        elif descriptor is not None:
            descriptor = None

        frame_seconds = float(row["frame_seconds"])
        track_key = (row["clip_id"], row["analysis_id"], int(row["track_id"]))

        def conflicts(group):
            occupants = group["tracksByTime"].get(frame_seconds, set())
            return row["track_id"] > 0 and bool(occupants - {track_key})

        group_index = track_groups.get(track_key) if row["track_id"] > 0 else None
        if group_index is not None and conflicts(groups[group_index]):
            group_index = None
        match_similarity = None
        if group_index is None and descriptor is not None:
            best_similarity = SIMILARITY_THRESHOLD
            for index, group in enumerate(groups):
                if group["clipId"] != row["clip_id"] or group["embeddingCount"] == 0 or conflicts(group):
                    continue
                similarities = [float(descriptor @ member) for member in group["embeddings"]]
                similarity = min(similarities) if similarities else -1.0
                if similarity >= best_similarity:
                    group_index, best_similarity = index, similarity
                    match_similarity = similarity

        if group_index is None:
            group_index = len(groups)
            groups.append({
                "clipId": row["clip_id"], "candidateIds": [], "trackIds": set(), "tracksByTime": {},
                "start": float(row["frame_seconds"]), "end": float(row["frame_seconds"]),
                "bestCandidateId": row["id"], "bestScore": float(row["score"]),
                "embeddingSum": np.zeros(128, dtype=np.float32), "embeddingCount": 0,
                "embeddings": [], "methods": set(), "matchSimilarities": [],
            })
        group = groups[group_index]
        group["candidateIds"].append(row["id"])
        if row["track_id"] > 0:
            group["tracksByTime"].setdefault(frame_seconds, set()).add(track_key)
            group["trackIds"].add(int(row["track_id"]))
            track_groups[track_key] = group_index
        group["end"] = float(row["frame_seconds"])
        if descriptor is not None:
            group["embeddingSum"] += descriptor
            group["embeddingCount"] += 1
            group["embeddings"].append(descriptor.copy())
        if match_similarity is not None:
            group["matchSimilarities"].append(match_similarity)
            group["methods"].add("SFace similarity assist")
        if row["track_id"] > 0:
            group["methods"].add("Person track continuity")
        if float(row["score"]) > group["bestScore"]:
            group["bestCandidateId"] = row["id"]
            group["bestScore"] = float(row["score"])

    output = []
    for index, group in enumerate(groups, start=1):
        output.append({
            "id": f"person-{index:02}",
            "label": (f"Track {min(group['trackIds']):02}" if len(group["trackIds"]) == 1
                      else f"Possible group {index:02}" if group["trackIds"] or group["embeddingCount"] > 1
                      else f"Untracked frame {index:02}"),
            "candidateIds": group["candidateIds"],
            "trackIds": sorted(group["trackIds"]),
            "frameCount": len(group["candidateIds"]),
            "start": group["start"],
            "end": group["end"],
            "bestCandidateId": group["bestCandidateId"],
            "groupingMethod": ", ".join(sorted(group["methods"])) or "Separate review group; no match signal",
            "minimumSFaceSimilarity": round(min(group["matchSimilarities"]), 3) if group["matchSimilarities"] else None,
        })
    return output
