# Drishti facial geometry and occlusion research

Status: local research extension integrated; validated 3D reconstruction is not enabled.

## Product boundary

This extension is for source-linked review and synthetic geometry demonstration. It does not construct a hidden or unmasked face, identify a masked/capped/helmeted person, match faces, infer guilt, or output calibrated body measurements. A detector miss or covered area is unavailable for examination, not evidence about identity. The source video remains the evidence record; processed crops and visualizations remain review aids.

The 3D panel currently renders a procedural synthetic reference surface in the browser. It is deliberately independent from the selected CCTV image. The five-point SCRFD/YuNet detector output (when newly analyzed) is retained in SQLite and shown separately over the original crop. The face detector in this checkout does not produce MediaPipe's 478 landmarks, segmentation masks, a dense mesh, or calibrated pose.

## Incident timestamp alignment

The analysis intake accepts either clip-relative `HH:MM:SS`, or an absolute incident timestamp plus the CCTV clip start timestamp. For absolute timestamps, `backend.analysis.transaction_offset` computes `incident - clip_start` and analysis samples around that clip-relative offset. Both values must use the same timezone basis. For a clip starting at 14:00 and an incident at 16:00, the offset is 7,200 seconds (`02:00:00`). A ±15 second window is 15:59:45–16:00:15. The review page timeline marks the incident offset; candidate thumbnails and source-player seeks use clip-relative seconds.

Wall-clock values entered through `datetime-local` have no timezone field and are interpreted in the investigator's local clock. Verify camera clock drift and daylight-saving/timezone changes against source records before relying on alignment. This application does not estimate camera drift. Keep the original bank timestamp and clip-start timestamp in the case record.

## Architecture

1. `backend.analysis.run_analysis` samples the configured transaction window and invokes the installed face/person pipeline.
2. For new candidate records, the five crop-relative landmark coordinates and crop dimensions are saved in `candidates.metrics_json`. Existing rows migrate with an empty JSON object and are reported as unavailable.
3. `GET /api/analyses/{analysis_id}/geometry` returns the event/clip offset, source filename and SHA-256, candidate timestamps, quality fields, supported detector points, source URLs, and conservative region availability. It does not return synthetic mesh vertices as case data.
4. `src/GeometryResearch.tsx` shows the incident marker, candidate frames, person samples that did not yield a saved face candidate, the original source player/frame, the five observed point locations, and per-frame quality/availability. Its rotatable grid is procedural and clearly labeled synthetic.
5. Existing evidence bundle and SHA-256 mechanisms remain the source-integrity path. A source-frame URL is a view into the stored clip; no geometry operation edits source media.

## Region semantics in the current implementation

| Region | Available measurement | Current output |
| --- | --- | --- |
| Eyes | Two detector eye-center points | Points observed / unavailable |
| Nose | Detector nose point | Point observed / unavailable |
| Mouth | Two detector mouth-corner points | Points observed / unavailable |
| Forehead, cheeks, chin, jawline | No corresponding landmarks or validated segmentation | Unavailable |

“Point observed” does not mean skin is visible, uncovered, or reliable. No mask/cap/helmet label is emitted. Sharpness and illumination retain their existing 0–100 review signals; sharpness is only a blur proxy. Eye-line angle is a 2D crop-space measurement. Yaw, pitch, depth, facial ratios and absolute dimensions are unavailable.

## Reference comparison and compatibility

| Reference | Relevant capability | Compatibility / license finding | Integration decision |
| --- | --- | --- | --- |
| MediaPipe Face Landmarker | 478 3D landmarks and transformation matrices; official task supports image/video modes | The official task docs describe the task and output. A separate 478-point model/task package is not installed in this Python local pipeline. | Not silently substituted for current five-point output. A future package/model review must pin versions, weights, checksums and local-only runtime. |
| DECA | Single-image detailed face/head regression and expression-dependent detail | Official repository documents PyTorch ≥1.6 and PyTorch3D-era dependencies and marks code/model for non-commercial scientific research. That restriction is incompatible with assuming public-sector operational rights. | Not installed or used on CCTV. Evaluate only after counsel confirms rights and a consenting research protocol is approved. |
| FLAME | Parametric 3D head model | FLAME site separates licenses: FLAME 2023 Open is CC-BY-4.0; previous model releases are non-commercial research. Model/data/texture terms are distinct. | No model assets bundled. Review exact version and asset license before use. |
| 3DDFA-V2 | Dense face alignment and 3DMM parameters | Repository code is MIT; that does not itself establish downstream pretrained-weight, dataset or operational suitability. Its project setup is a distinct PyTorch pipeline. | Not enabled; inspect model/data terms and validate with consented data before deployment. |
| Depth Anything V2 | Monocular relative depth prediction at multiple scales | Official repository says Small weights are Apache-2.0 while Base/Large/Giant weights are CC-BY-NC-4.0. Monocular relative depth is not calibrated facial geometry. | Not integrated; no depth map or 3D metric is claimed. If researched later, Small is the only listed weight tier with permissive repo license, subject to model-card review. |
| OpenCV / current detector | Existing local five-point landmarks and image quality values | Already present in the project environment and analysis path. | Persist and surface only those outputs; do not relabel them as a dense 3D face model. |

Three.js / React Three Fiber are not installed in this checkout. The current self-contained browser canvas provides drag rotation and zoom for a synthetic wireframe without adding an unverified dependency or model. Replacing that small demonstrator with Three.js/R3F is a UI implementation task; it must keep the same synthetic-only label and leave evidence processing unaffected.

## API contract

`GET /api/analyses/{analysis_id}/geometry` (authenticated local session)

- `timeAlignment`: input mode, original event and clip-start strings, derived clip offset and analysis-window bounds.
- `sourceEvidence`: clip ID, original filename and ingest SHA-256.
- `frames[]`: candidate ID, clip-relative seconds, track number, original quality signals, crop dimensions, five named landmark entries, region availability, source-frame URL and source-crop URL.
- `limitations[]`: explicit notices for unavailable 478-point, DECA/FLAME/3DDFA/Depth Anything outputs and non-inferred anatomy/identity.

Old analysis rows and invalid/out-of-crop landmark coordinates return `unavailable`; the endpoint does not backfill estimates.

## Synthetic test fixture and evaluation report

`scripts/test_geometry_research.py` uses a hand-authored five-point coordinate fixture (not a person image) to verify supported/unavailable regions and rejects mixed timezone inputs. It also verifies the 14:00→16:00 conversion equals 7,200 seconds. There is no labeled, consented face-occlusion dataset in the repository, so detection recall, mask/headwear accuracy, 3D reconstruction error, calibration error and cross-camera generalization are **not evaluated**. The current CCTV pipeline cannot emit regional occlusion accuracy metrics; no performance claims are made.

Before any model-backed research is activated: use synthetic or written-consent footage, obtain model/data rights review, pin model artifacts and checksums, preserve source hashes, record inference versions and settings, calibrate each camera before metric claims, and report uncertainty against a labeled evaluation set. Hidden facial surface estimates must never be exported as observed evidence or identity material.

## Local setup

No additional Python model package is required for this extension. Use the existing project environment and start the app as documented in the root README. New candidate landmarks are persisted on future analysis runs; older analyses remain usable with landmark availability marked unavailable. Unit coverage: `python -m unittest scripts.test_geometry_research`.

## Primary references

- MediaPipe Face Landmarker docs: https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker
- MediaPipe repository: https://github.com/google-ai-edge/mediapipe
- DECA repository / license statement: https://github.com/yfeng95/DECA
- DECA paper: https://arxiv.org/abs/2012.04012
- FLAME model and license pages: https://flame.is.tue.mpg.de/ and https://flame.is.tue.mpg.de/modellicense.html
- 3DDFA-V2 repository: https://github.com/cleardusk/3DDFA_V2
- 3DDFA-V2 paper: https://arxiv.org/abs/2009.09960
- Depth Anything V2 repository and model licenses: https://github.com/DepthAnything/Depth-Anything-V2
- Depth Anything V2 paper: https://arxiv.org/abs/2406.09414
