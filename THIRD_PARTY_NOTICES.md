# Third-party notices

## OpenCV Zoo — person detection model

`person_detection_mediapipe_2023mar.onnx` and the detector design are from OpenCV Zoo's MediaPipe person detector, licensed under Apache License 2.0. The copyright/license terms are available in the [OpenCV Zoo model directory](https://github.com/opencv/opencv_zoo/tree/main/models/person_detection_mediapipe).

## YuNet — face detection model

`face_detection_yunet_2023mar.onnx` is distributed under the MIT license. See the [upstream YuNet model license](https://github.com/opencv/opencv_zoo/blob/main/models/face_detection_yunet/LICENSE).

## SFace — face embedding model

`face_recognition_sface_2021dec.onnx` is distributed under the Apache License 2.0 via OpenCV Zoo. See the [upstream SFace model directory](https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface).

## FSRCNN x2 — local review-image upscaler

`backend/models/FSRCNN_x2.pb` is the pretrained FSRCNN x2 model from [Saafke/FSRCNN_Tensorflow](https://github.com/Saafke/FSRCNN_Tensorflow), licensed Apache-2.0. The full upstream license is included in `backend/models/FSRCNN_LICENSE.txt`. This generic super-resolution model may estimate image texture; its output is labelled review-only and is not original evidence.

## OpenCV

OpenCV is used for video decode, image processing, and ONNX inference. See the [OpenCV license](https://github.com/opencv/opencv/blob/4.x/LICENSE).

## Python cryptography

The `cryptography` package provides the AES-GCM primitive for passphrase-encrypted database snapshots. It is available under either Apache License 2.0 or the BSD license; see the [upstream changelog](https://cryptography.io/en/stable/changelog/).

This short notice is not a substitute for preserving full upstream notices or reviewing the licenses of every dependency in the installed distribution.
