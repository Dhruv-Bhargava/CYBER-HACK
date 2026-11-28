# Local face review upscaler

`FSRCNN_x2.pb` is the 38 KB x2 pretrained FSRCNN model from
[Saafke/FSRCNN_Tensorflow](https://github.com/Saafke/FSRCNN_Tensorflow),
trained on T91 and fine-tuned on General100. The upstream project is Apache-2.0;
its license is included as `FSRCNN_LICENSE.txt`.

Drishti uses this model locally through OpenCV contrib's `dnn_superres` module.
It is a generic super-resolution model, not a face recognition model. Its output
can estimate texture and must be treated as an enhanced review aid, never as
original CCTV evidence or proof of identity. Drishti preserves the source crop
and labels generated output by default. A single-source response requested with
`label=0` can omit the visible label, including when learned upscaling is enabled.
Multi-frame output always carries a visible label. Set `DRISHTI_LOCAL_SR=0` to disable learned
upscaling; the local contrast/sharpening fallback remains available.
