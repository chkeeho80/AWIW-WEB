# RTX Video Upscale

`Anythingwhatiwant_RTXVideoUpscale` is a VIDEO-only node for longer, file-backed
SDR clips. It runs in ComfyUI's normal queue and uses the selected CUDA device
and the separately installed official NVIDIA VFX SDK. No SDK or model is
downloaded by this node.

Connect **Load Video → RTX Video Upscale → Save Video**. The output is a silent
H.264 video; AWIW's editor and composer attach the existing audio during final
assembly. The existing Upscale Studio IMAGE/SeedVR2 inputs and outputs are
unchanged.

- Width and height specify the final canvas, in multiples of 8, up to 4096 per
  side and 16 megapixels. The source must fit 4 megapixels and a 4096px side.
- The image fits inside the canvas without cropping or aspect-ratio stretching;
  any unused area is black. The fitted enlargement must remain between 1 and 4.
- The NVIDIA inference grid is rounded upward to 8px (downward at the 4×
  boundary); a small resample restores the fitted rectangle before padding.
  For 1344×768 → 3840×2160, inference uses 3784×2160, the image is corrected to
  3780×2160, and 30px black bars are added on the left and right.
- Processing keeps only a frame and bounded working buffers in memory, rather
  than holding the complete clip as IMAGE tensors. The SDK is loaded once.
- Limits: 1–60 FPS, one hour, 216,000 frames, 2 GiB input and 4 GiB intermediate
  output. Free temporary disk space must remain above 256 MiB.
- Apply and save lazy trims, crops, rotation, non-square pixels, HDR conversion
  and variable-frame-rate normalization before this node. Unsupported inputs
  fail explicitly instead of processing a different range.

Cancellation is checked between decoding, inference and encoding frames.
Failed/canceled partial files are removed from this node's private ComfyUI temp
directory. Successful temp files remain available for the owning job's output
collection and ComfyUI's normal temp lifecycle.

The implementation follows the public NVIDIA
[VideoSuperRes frame API](https://docs.nvidia.com/maxine/vfx-python/latest/index.html)
and its SDK-owned DLPack buffer lifetime rules. NVIDIA libraries remain optional
and are not redistributed in this node pack.
