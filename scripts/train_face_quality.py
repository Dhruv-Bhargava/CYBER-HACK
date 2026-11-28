"""Fit a face-quality scorer from reviewer labels, split by source recording."""

import argparse
import csv
import json
import random
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from backend import store
from backend.face_quality import FEATURES


def export_labels(path: Path):
    if not store.DB_PATH.is_file():
        raise SystemExit("Drishti database missing. Run a CCTV scan before exporting labels.")
    with store.connect() as db:
        scans = db.execute(
            """SELECT a.clip_id, a.result_json
               FROM analyses a WHERE a.status='completed' ORDER BY a.created_at DESC"""
        ).fetchall()
        crops = dict(db.execute("SELECT id, image_path FROM candidates"))
    seen = set()
    rows = []
    for scan in scans:
        result = store.json_load(scan["result_json"], {})
        for candidate in result.get("candidates", []):
            metrics = candidate.get("metrics", {})
            key = (scan["clip_id"], candidate.get("time"), tuple(candidate.get("bbox", [])))
            image = crops.get(candidate.get("id"))
            if key in seen or not image or not Path(image).is_file() or not all(k in metrics for k in FEATURES):
                continue
            seen.add(key)
            rows.append([scan["clip_id"], "", *(metrics[k] for k in FEATURES), candidate.get("time"), image])
    if not rows:
        raise SystemExit("No saved face crops found. Complete a scan that detects faces first.")
    try:
        with path.open("x", encoding="utf-8-sig", newline="") as output:
            writer = csv.writer(output)
            writer.writerow(["recording_id", "score", *FEATURES, "frame_seconds", "image_path"])
            writer.writerows(rows)
    except FileExistsError:
        raise SystemExit(f"{path} already exists. Export to a new name to preserve your labels.")
    print(f"Exported {len(rows)} crops from {len({row[0] for row in rows})} clips to {path}. Fill the score column.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("labels", type=Path, nargs="?", help="CSV with recording_id, score, and " + ", ".join(FEATURES))
    parser.add_argument("--output", type=Path, default=Path("models/face_quality.json"))
    parser.add_argument("--export-labels", type=Path, metavar="CSV")
    args = parser.parse_args()
    if args.export_labels:
        export_labels(args.export_labels)
        return
    if not args.labels or not args.labels.is_file():
        parser.error("Labels CSV missing. Run with --export-labels face_quality_labels.csv first.")
    with args.labels.open(encoding="utf-8-sig", newline="") as source:
        rows = [row for row in csv.DictReader(source) if (row.get("score") or "").strip()]
    try:
        groups = [row["recording_id"].strip() for row in rows]
        scores = np.array([[float(row[key]) for key in (*FEATURES, "score")] for row in rows])
    except (KeyError, ValueError, TypeError) as exc:
        parser.error(f"Invalid labels CSV: {exc}")
    recordings = sorted(set(groups))
    if len(rows) < 30 or len(recordings) < 5 or "" in recordings:
        parser.error("Provide at least 30 reviewer-labelled crops from at least five recordings.")
    if not np.isfinite(scores).all() or (scores < 0).any() or (scores > 100).any():
        parser.error("Features and reviewer scores must be within 0–100.")
    random.Random(42).shuffle(recordings)
    held_out = set(recordings[:max(1, len(recordings) // 5)])
    test = np.array([group in held_out for group in groups])
    design = np.column_stack((np.ones(len(rows)), scores[:, :-1] / 100))
    expected = scores[:, -1]
    penalty = np.diag([0.0] + [0.1] * len(FEATURES))
    training = design[~test]
    if len(training) <= len(FEATURES):
        parser.error("Provide more crops spread across different recordings.")
    weights = np.linalg.solve(training.T @ training + penalty, training.T @ expected[~test])
    predicted = np.clip(design[test] @ weights, 0, 100)
    mae = float(np.mean(np.abs(predicted - expected[test])))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({
        "version": 1,
        "features": FEATURES,
        "weights": weights.tolist(),
        "validation_mae": mae,
    }, indent=2) + "\n", encoding="utf-8")
    print(f"Saved {args.output}. Held-out MAE: {mae:.2f}/100 on {test.sum()} crops.")


if __name__ == "__main__":
    main()
