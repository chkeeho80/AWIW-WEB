"""Bounded-memory RTX VSR video processing inside the owning Comfy prompt.

Uses the installed NVIDIA SDK's public frame API. No runtime or model download
is performed. The IMAGE/SeedVR2 Upscale Studio graph remains independent.
"""
from __future__ import annotations

from contextlib import ExitStack
from fractions import Fraction
import math
import os
from pathlib import Path
import shutil
import stat
import tempfile

QUALITIES = ("ULTRA", "HIGHBITRATE_ULTRA")
MAX_SIDE = 4096
MAX_PIXELS = 16 * 1024 * 1024
MAX_SOURCE_PIXELS = 4 * 1024 * 1024
MAX_DURATION = 3600
MAX_FRAMES = 216000
MAX_INPUT_BYTES = 2 * 1024 ** 3
MAX_FILE_BYTES = 4 * 1024 ** 3
FREE_RESERVE_BYTES = 256 * 1024 ** 2


def fit_geometry(source_width, source_height, width, height):
    """Fit to an even-sized encoder rectangle, with only a small SDK grid correction."""
    values = (source_width, source_height, width, height)
    if any(isinstance(value, bool) or not isinstance(value, int) for value in values):
        raise ValueError("Video dimensions must be integers.")
    if min(source_width, source_height) < 2 or max(source_width, source_height) > MAX_SIDE:
        raise ValueError("Unsupported source video dimensions.")
    if min(width, height) < 64 or max(width, height) > MAX_SIDE or width % 8 or height % 8:
        raise ValueError("RTX video canvas dimensions must be multiples of 8 from 64 to 4096.")
    if source_width * source_height > MAX_SOURCE_PIXELS or width * height > MAX_PIXELS:
        raise ValueError("RTX video dimensions exceed the per-frame pixel budget.")
    scale = min(width / source_width, height / source_height)
    if not math.isfinite(scale) or not 1 <= scale <= 4:
        raise ValueError("RTX video upscaling supports a 1–4× fitted enlargement.")
    # H.264 4:2:0 requires even dimensions. Fit rounding is bounded to <2px;
    # the separate 8px SDK grid is corrected before padding, never stretched
    # to the final canvas's aspect ratio.
    inner_width = min(width, max(2, math.floor(source_width * scale / 2 + 1e-8) * 2))
    inner_height = min(height, max(2, math.floor(source_height * scale / 2 + 1e-8) * 2))
    sdk_width = math.ceil(inner_width / 8) * 8
    sdk_height = math.ceil(inner_height / 8) * 8
    if sdk_width > source_width * 4:
        sdk_width = math.floor(source_width * 4 / 8) * 8
    if sdk_height > source_height * 4:
        sdk_height = math.floor(source_height * 4 / 8) * 8
    if min(sdk_width, sdk_height) < 8 or sdk_width > MAX_SIDE or sdk_height > MAX_SIDE:
        raise ValueError("The fitted video cannot meet the RTX output grid.")
    return {"width": width, "height": height, "inner_width": inner_width,
            "inner_height": inner_height, "sdk_width": sdk_width, "sdk_height": sdk_height,
            "left": (width - inner_width) // 2, "top": (height - inner_height) // 2,
            "scale": scale, "grid_resample": (sdk_width, sdk_height) != (inner_width, inner_height)}


def _regular_file(path):
    if not isinstance(path, str) or not os.path.isabs(path):
        raise ValueError("RTX video requires a local file-backed VIDEO; tensor or remote sources are unsupported.")
    target = Path(path)
    info = target.lstat()
    if not stat.S_ISREG(info.st_mode) or target.is_symlink() or getattr(target, "is_junction", lambda: False)():
        raise ValueError("RTX video source must be a regular local file.")
    if not 0 < info.st_size <= MAX_INPUT_BYTES:
        raise ValueError("The RTX video input exceeds the file size limit.")
    return target.resolve(strict=True), info


def _stamp(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def _color_tags(context):
    """Preserve known SDR metadata; unspecified RGB sources default to BT.709."""
    space = int(context.colorspace or 0)
    if space not in (0, 1, 2, 4, 5, 6, 7, 9):
        raise ValueError("Normalize this video color matrix before RTX streaming.")
    space = 1 if space in (0, 2) else space
    trc = int(context.color_trc or 0)
    primaries = int(context.color_primaries or 0)
    return {"space": space, "matrix": 5 if space == 6 else space,
        "range": int(context.color_range) if context.color_range in (1, 2) else 1,
        "trc": trc if trc in (1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 17) else 1,
        "primaries": primaries if primaries in (1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 22) else 1}


def _check_source(source, initial):
    current = source.lstat()
    if not stat.S_ISREG(current.st_mode) or source.is_symlink() or _stamp(current) != _stamp(initial):
        raise RuntimeError("The source video changed during RTX upscaling.")


def _scratch_directory(root):
    root = Path(root)
    info = root.lstat()
    if not stat.S_ISDIR(info.st_mode) or root.is_symlink() or getattr(root, "is_junction", lambda: False)():
        raise RuntimeError("ComfyUI temporary storage must be a regular directory.")
    resolved = root.resolve(strict=True)
    if shutil.disk_usage(resolved).free < FREE_RESERVE_BYTES:
        raise RuntimeError("Insufficient free temporary disk space for RTX upscaling.")
    scratch = Path(tempfile.mkdtemp(prefix="awiw_rtx_video_", dir=resolved))
    if scratch.parent.resolve(strict=True) != resolved or scratch.is_symlink():
        raise RuntimeError("RTX temporary storage moved.")
    return resolved, scratch


def _guard_scratch(root, scratch):
    if (scratch.parent != root or scratch.is_symlink() or not scratch.is_dir()
            or scratch.resolve(strict=True) != scratch):
        raise RuntimeError("RTX temporary storage moved.")


def _partial_output_size(path):
    # av.open(..., mode="w") creates its file lazily on the first mux. H.264
    # lookahead may keep more than a checkpoint's frames before that happens.
    try:
        info = path.lstat()
    except FileNotFoundError:
        return 0
    if not stat.S_ISREG(info.st_mode) or path.is_symlink():
        raise RuntimeError("RTX partial output storage moved.")
    return info.st_size


def stream_upscale_video(video, width, height, quality="ULTRA", strength=1.0):
    """Decode, enhance and encode one frame at a time; return a silent file VIDEO."""
    # Optional GPU dependencies are imported only when this node executes.
    import av
    import numpy as np
    import torch
    import nvvfx
    import folder_paths
    import comfy.model_management as management
    from comfy.utils import ProgressBar
    from comfy_api.latest import InputImpl

    if quality not in QUALITIES:
        raise ValueError("Choose ULTRA or HIGHBITRATE_ULTRA RTX quality.")
    if isinstance(strength, bool) or not isinstance(strength, (float, int)) or not math.isfinite(strength) or not 0 <= strength <= 1:
        raise ValueError("RTX strength must be between zero and one.")
    if not isinstance(video, InputImpl.VideoFromFile):
        raise ValueError("Connect a file-backed VIDEO from Load Video. Materialized image batches are unsupported.")
    source, source_stat = _regular_file(video.get_stream_source())
    source_width, source_height = video.get_dimensions()
    geometry = fit_geometry(source_width, source_height, width, height)
    start, window = video.get_active_trim_window()
    if start or window:
        raise ValueError("Apply and save VIDEO trims before RTX streaming; lazy trim windows are unsupported.")
    duration = float(video.get_duration())
    rate = Fraction(video.get_frame_rate())
    if (not math.isfinite(duration) or not 0 < duration <= MAX_DURATION or not math.isfinite(start) or start < 0
            or not math.isfinite(window) or window < 0 or not 1 <= float(rate) <= 60):
        raise ValueError("RTX video requires a nonempty clip up to one hour at 1–60 FPS.")
    expected = max(1, int(round(duration * rate)))
    if expected > MAX_FRAMES:
        raise ValueError("The RTX video exceeds the frame count limit.")
    device = management.get_torch_device()
    if device.type != "cuda":
        raise RuntimeError("RTX video upscaling requires the selected ComfyUI CUDA device.")
    device_index = device.index if device.index is not None else torch.cuda.current_device()
    management.throw_exception_if_processing_interrupted()
    # Release only Comfy-managed cached models, under this queue's execution.
    per_frame_bytes = 12 * (source_width * source_height + 4 * geometry["sdk_width"] * geometry["sdk_height"])
    management.free_memory(max(1024 ** 3, per_frame_bytes * 2), device)
    root, scratch = _scratch_directory(folder_paths.get_temp_directory())
    partial = scratch / "upscaled.partial.mp4"
    final = scratch / "upscaled.mp4"
    completed = False
    count = 0
    try:
        with ExitStack() as stack:
            source_handle = stack.enter_context(source.open("rb"))
            # Windows stat()/fstat() differ in st_ctime interpretation. Compare
            # file identity, size and mtime across the open handle, then keep
            # full path fingerprints for subsequent source mutation checks.
            if _stamp(os.fstat(source_handle.fileno()))[:4] != _stamp(source_stat)[:4]:
                raise RuntimeError("The source video changed before RTX decoding.")
            container = stack.enter_context(av.open(source_handle, mode="r"))
            if not container.streams.video:
                raise ValueError("The RTX source contains no video stream.")
            stream = container.streams.video[0]
            if (stream.width, stream.height) != (source_width, source_height):
                raise ValueError("Apply spatial VIDEO crops before RTX streaming; hidden lazy crop transforms are unsupported.")
            sar = stream.sample_aspect_ratio
            if sar and Fraction(sar) != 1:
                raise ValueError("Normalize non-square video pixels before RTX upscaling.")
            if stream.codec_context.color_trc in (16, 18):
                raise ValueError("This RTX path handles SDR video; convert HDR explicitly before upscaling.")
            color = _color_tags(stream.codec_context)
            stream.thread_type = "AUTO"
            base_time = float((stream.start_time or 0) * stream.time_base)
            if start:
                container.seek(int((base_time + start) / stream.time_base), stream=stream)
            output = stack.enter_context(av.open(str(partial), mode="w", format="mp4", options={"movflags": "+faststart"}))
            encoded = output.add_stream("libx264", rate=rate)
            encoded.width, encoded.height = width, height
            encoded.pix_fmt = "yuv420p"
            encoded.options = {"crf": "18", "preset": "fast"}
            encoded.codec_context.max_b_frames = 0
            encoded.codec_context.color_range = color["range"]
            encoded.codec_context.colorspace = color["space"]
            encoded.codec_context.color_primaries = color["primaries"]
            encoded.codec_context.color_trc = color["trc"]
            reformatter = av.video.reformatter.VideoReformatter()
            progress = ProgressBar(expected)
            stack.enter_context(torch.cuda.device(device))
            stack.enter_context(torch.inference_mode())
            effect = stack.enter_context(nvvfx.VideoSuperRes(quality=nvvfx.QualityLevel[quality],
                strength=float(strength), device=device_index, image_encoding=nvvfx.ImageEncoding.RGB8))
            effect.output_width, effect.output_height = geometry["sdk_width"], geometry["sdk_height"]
            effect.load()
            first_time = None
            for frame in container.decode(stream):
                management.throw_exception_if_processing_interrupted()
                at = float(frame.pts * frame.time_base) - base_time if frame.pts is not None else count / float(rate)
                if at + 1e-7 < start:
                    continue
                if window and at >= start + window - 1e-7:
                    break
                if count >= MAX_FRAMES or count / float(rate) >= MAX_DURATION:
                    raise ValueError("RTX decoded video exceeded its duration or frame limit.")
                if (frame.width, frame.height) != (source_width, source_height):
                    raise ValueError("The video changes dimensions midstream.")
                if abs(float(getattr(frame, "rotation", 0) or 0)) > .01:
                    raise ValueError("Apply video rotation before RTX streaming.")
                if first_time is None:
                    first_time = at
                elif abs((at - first_time) - count / float(rate)) > max(.002, .1 / float(rate)):
                    raise ValueError("Normalize variable-frame-rate video before RTX upscaling.")
                pixels = frame.to_ndarray(format="rgb24")
                tensor = torch.from_numpy(pixels).to(device=device, dtype=torch.float32).div_(255).movedim(-1, 0).contiguous()
                # NVIDIA owns the result capsule. Copy and synchronize before
                # the following run()/close() can reuse or free that buffer.
                torch.cuda.synchronize(device)
                enhanced = torch.from_dlpack(effect.run(tensor).image).clone()
                result = enhanced.clamp_(0, 1).mul_(255).round_().to(dtype=torch.uint8).movedim(0, -1).contiguous().cpu().numpy()
                torch.cuda.synchronize(device)
                del enhanced, tensor
                if geometry["grid_resample"]:
                    result = av.VideoFrame.from_ndarray(result, format="rgb24").reformat(
                        width=geometry["inner_width"], height=geometry["inner_height"], format="rgb24").to_ndarray(format="rgb24")
                if (geometry["inner_width"], geometry["inner_height"]) != (width, height):
                    canvas = np.zeros((height, width, 3), dtype=np.uint8)
                    x, y = geometry["left"], geometry["top"]
                    canvas[y:y + geometry["inner_height"], x:x + geometry["inner_width"]] = result
                    result = canvas
                target = av.VideoFrame.from_ndarray(result, format="rgb24")
                target = reformatter.reformat(target, format="yuv420p",
                    dst_colorspace=av.video.reformatter.Colorspace(color["matrix"]),
                    src_color_range=av.video.reformatter.ColorRange.JPEG,
                    dst_color_range=av.video.reformatter.ColorRange(color["range"]),
                    dst_color_trc=color["trc"], dst_color_primaries=color["primaries"])
                target.pts, target.time_base = count, 1 / rate
                for packet in encoded.encode(target):
                    output.mux(packet)
                count += 1
                progress.update_absolute(count, max(expected, count))
                management.throw_exception_if_processing_interrupted()
                if count % 24 == 0:
                    _check_source(source, source_stat)
                    _guard_scratch(root, scratch)
                    if _partial_output_size(partial) > MAX_FILE_BYTES or shutil.disk_usage(root).free < FREE_RESERVE_BYTES:
                        raise RuntimeError("RTX output exceeded its temporary disk budget.")
            if not count:
                raise ValueError("The selected RTX source contains no video frames.")
            if abs(count - expected) > 1:
                raise ValueError("Decoded RTX frame count differs from the declared source duration.")
            for packet in encoded.encode():
                output.mux(packet)
        management.throw_exception_if_processing_interrupted()
        _check_source(source, source_stat)
        _guard_scratch(root, scratch)
        if not 0 < partial.stat().st_size <= MAX_FILE_BYTES:
            raise RuntimeError("The completed RTX video exceeds its file budget.")
        with av.open(str(partial), mode="r") as verify:
            saved = verify.streams.video[0]
            if (saved.width, saved.height) != (width, height) or int(saved.frames) != count or Fraction(saved.average_rate) != rate:
                raise RuntimeError("The completed RTX video failed geometry, FPS or frame count validation.")
            if verify.streams.audio:
                raise RuntimeError("RTX intermediate video unexpectedly contains audio.")
        os.rename(partial, final)
        completed = True
        return InputImpl.VideoFromFile(str(final)), {"backend": "rtx-vsr", "processing": "sequential-video",
            "frame_count": count, "fps": float(rate), "duration": float(count / rate),
            "input_size": f"{source_width} x {source_height}", "target_size": f"{width} x {height}",
            "quality": quality, "strength": float(strength), "audio_preserved": False,
            "audio_handled_by_final_assembly": True, "geometry": geometry, "color": color}
    finally:
        if not completed:
            _guard_scratch(root, scratch)
            shutil.rmtree(scratch)


__all__ = ["QUALITIES", "fit_geometry", "stream_upscale_video"]
