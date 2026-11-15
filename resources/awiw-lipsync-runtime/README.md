# AWIW lip-sync runtime

Optional component that redraws the mouth of an already made video so it follows a vocal track.

- Lip sync: [LatentSync 1.6](https://github.com/bytedance/LatentSync) (code Apache-2.0, weights `ByteDance/LatentSync-1.6` under CreativeML OpenRAIL++-M — its use restrictions apply).
- Vocal separation: [Demucs](https://github.com/facebookresearch/demucs) `htdemucs_ft` (MIT).

Nothing is bundled with AWIW. `backend/lipsync-runtime.mjs` prepares it on request into `runtimes/lipsync/`:
the pinned LatentSync source, an isolated Python environment that reuses the built-in ComfyUI torch, and the
model files downloaded from their original publishers (about 6–7 GB in all).

`lipsync.py` wraps LatentSync's own inference: the face landmarks are smoothed over time, and only the mouth area
is pasted back, so the real jaw line of the frame stays (LatentSync alone pastes the whole lower face, and the jaw
line it draws shows as a second chin that pops out for a frame).

The redrawn mouth is sharpened before it is pasted (it comes back softer than the frame, which reads as a smeared
mouth in motion).
