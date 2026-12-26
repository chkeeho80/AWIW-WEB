"""Enlarges a video file a stretch at a time, so its length does not decide the memory.

RTX VSR and RelayVSR read the source frame by frame and write frame by frame.
Nothing is installed or downloaded here.
"""
from __future__ import annotations

from contextlib import ExitStack
from fractions import Fraction
import importlib
import math
import os
from pathlib import Path, PureWindowsPath
import shutil
import stat
import tempfile

QUALITIES = ("ULTRA", "HIGHBITRATE_ULTRA")
SIZES = ("2x", "4k", "4x", "custom")
RTX_MAX_SIDE = 4096
MAX_SIDE = 8192
MAX_PIXELS = 36 * 1024 * 1024
MAX_SOURCE_PIXELS = 4 * 1024 * 1024
MAX_DURATION = 3600
MAX_FRAMES = 216000
MAX_INPUT_BYTES = 2 * 1024 ** 3
MAX_FILE_BYTES = 4 * 1024 ** 3
FREE_RESERVE_BYTES = 256 * 1024 ** 2
# RelayVSR draws every 15th frame with the large model; a small decoder makes the frames between two of them.
KEY = 15
# Keyframes sampled together (30 s at 24 FPS), after a few earlier ones the model may look back at.
STRETCH = 48
LOOK_BACK = 6


def target_size(source_width, source_height, size, width=0, height=0):
    """The canvas a size stands for. 4K follows the way the picture is turned."""
    if size == "4k":
        if source_width == source_height:
            return 3840, 3840
        return (3840, 2160) if source_width > source_height else (2160, 3840)
    if size == "custom":
        return width, height
    if size not in SIZES:
        raise ValueError("Choose 2x, 4k, 4x or custom.")
    times = int(size[0])
    return source_width * times, source_height * times


def fit_geometry(source_width, source_height, width, height):
    """Fit the whole picture into an even canvas; what stays free is black."""
    values = (source_width, source_height, width, height)
    if any(isinstance(value, bool) or not isinstance(value, int) for value in values):
        raise ValueError("Video dimensions must be integers.")
    if min(source_width, source_height) < 2 or source_width * source_height > MAX_SOURCE_PIXELS:
        raise ValueError("Unsupported source video dimensions.")
    if min(width, height) < 64 or max(width, height) > MAX_SIDE or width % 2 or height % 2 or width * height > MAX_PIXELS:
        raise ValueError(f"The enlarged video must be even, from 64 to {MAX_SIDE} pixels a side and within 36 megapixels.")
    scale = min(width / source_width, height / source_height)
    if not 1 <= scale <= 4:
        raise ValueError("A video can be enlarged 1 to 4 times.")
    inner_width = min(width, max(2, math.floor(source_width * scale / 2 + 1e-8) * 2))
    inner_height = min(height, max(2, math.floor(source_height * scale / 2 + 1e-8) * 2))
    return {"width": width, "height": height, "inner_width": inner_width, "inner_height": inner_height,
            "left": (width - inner_width) // 2, "top": (height - inner_height) // 2, "scale": scale}


def rtx_grid(source_width, source_height, geometry):
    """The SDK works in steps of 8 px and never beyond 4 times the source."""
    grid = []
    for source, inner in ((source_width, geometry["inner_width"]), (source_height, geometry["inner_height"])):
        grid.append(min(math.ceil(inner / 8), source * 4 // 8) * 8)
    if min(grid) < 8 or max(geometry["width"], geometry["height"], *grid) > RTX_MAX_SIDE:
        raise ValueError(f"RTX video goes up to {RTX_MAX_SIDE} pixels a side.")
    return tuple(grid)


def relay_files(factor):
    """The installed RelayVSR model and decoder of this factor, the small int8 model first."""
    folder_paths = importlib.import_module("folder_paths")

    def find(folder, start):
        names = [name for name in folder_paths.get_filename_list(folder)
                 if PureWindowsPath(name).name.casefold().startswith(start)]
        return min(names, key=lambda name: ("int8" not in name.casefold(), name.casefold()), default=None)

    return find("diffusion_models", f"relayvsr_x{factor}_"), find("vae", f"relayvsr_flash_vae_x{factor}_")


def _need_relay_files(scale):
    """The smallest installed model that reaches this scale; the result is shrunk to size after it."""
    for factor in (2, 4):
        files = relay_files(factor)
        if factor >= scale and None not in files:
            return factor, files
    factor = 2 if scale <= 2 else 4
    raise RuntimeError(f"RelayVSR {factor}x is not installed. Get the {factor}x model and its decoder from the Model Hub, or choose another engine.")


def _regular_file(path):
    if not isinstance(path, str) or not os.path.isabs(path):
        raise ValueError("Connect a VIDEO that is a local file.")
    target = Path(path)
    info = target.lstat()
    if not stat.S_ISREG(info.st_mode) or target.is_symlink() or getattr(target, "is_junction", lambda: False)():
        raise ValueError("The video source must be a regular local file.")
    if not 0 < info.st_size <= MAX_INPUT_BYTES:
        raise ValueError("The video input exceeds the file size limit.")
    return target.resolve(strict=True), info


def _stamp(info):
    return info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns, info.st_ctime_ns


def _color_tags(context):
    """Preserve known SDR metadata; unspecified RGB sources default to BT.709."""
    space = int(context.colorspace or 0)
    if space not in (0, 1, 2, 4, 5, 6, 7, 9):
        raise ValueError("Normalize this video color matrix before enlarging it.")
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
        raise RuntimeError("The source video changed during upscaling.")


def _scratch_directory(root):
    root = Path(root)
    info = root.lstat()
    if not stat.S_ISDIR(info.st_mode) or root.is_symlink() or getattr(root, "is_junction", lambda: False)():
        raise RuntimeError("ComfyUI temporary storage must be a regular directory.")
    resolved = root.resolve(strict=True)
    if shutil.disk_usage(resolved).free < FREE_RESERVE_BYTES:
        raise RuntimeError("Insufficient free temporary disk space for upscaling.")
    scratch = Path(tempfile.mkdtemp(prefix="awiw_video_upscale_", dir=resolved))
    if scratch.parent.resolve(strict=True) != resolved or scratch.is_symlink():
        raise RuntimeError("The temporary storage moved.")
    return resolved, scratch


def _guard_scratch(root, scratch):
    if (scratch.parent != root or scratch.is_symlink() or not scratch.is_dir()
            or scratch.resolve(strict=True) != scratch):
        raise RuntimeError("The temporary storage moved.")


def _partial_output_size(path):
    # av.open(..., mode="w") creates its file lazily on the first mux. H.264
    # lookahead may keep more than a checkpoint's frames before that happens.
    try:
        info = path.lstat()
    except FileNotFoundError:
        return 0
    if not stat.S_ISREG(info.st_mode) or path.is_symlink():
        raise RuntimeError("The partial output storage moved.")
    return info.st_size


class _Source:
    """One video file: checked once, readable from its start as often as needed."""

    def __init__(self, video):
        from comfy_api.latest import InputImpl

        if not isinstance(video, InputImpl.VideoFromFile):
            raise ValueError("Connect a file-backed VIDEO from Load Video. Materialized image batches are unsupported.")
        self.path, self.stat = _regular_file(video.get_stream_source())
        self.width, self.height = video.get_dimensions()
        if any(video.get_active_trim_window()):
            raise ValueError("Apply and save VIDEO trims before enlarging it; lazy trim windows are unsupported.")
        duration = float(video.get_duration())
        self.rate = Fraction(video.get_frame_rate())
        if not math.isfinite(duration) or not 0 < duration <= MAX_DURATION or not 1 <= float(self.rate) <= 60:
            raise ValueError("Enlarging a video needs a nonempty clip up to one hour at 1–60 FPS.")
        self.expected = max(1, int(round(duration * self.rate)))
        if self.expected > MAX_FRAMES:
            raise ValueError("The video exceeds the frame count limit.")
        with self._open() as container:
            if not container.streams.video:
                raise ValueError("The source contains no video stream.")
            stream = container.streams.video[0]
            if (stream.width, stream.height) != (self.width, self.height):
                raise ValueError("Apply spatial VIDEO crops before enlarging it; hidden lazy crop transforms are unsupported.")
            if stream.sample_aspect_ratio and Fraction(stream.sample_aspect_ratio) != 1:
                raise ValueError("Normalize non-square video pixels before enlarging the video.")
            if stream.codec_context.color_trc in (16, 18):
                raise ValueError("Only SDR video can be enlarged; convert HDR explicitly first.")
            self.color = _color_tags(stream.codec_context)

    def _open(self):
        import av

        return av.open(str(self.path), mode="r")

    def check(self):
        _check_source(self.path, self.stat)

    def frames(self):
        """Every frame as RGB bytes."""
        import comfy.model_management as management

        self.check()
        with self._open() as container:
            stream = container.streams.video[0]
            stream.thread_type = "AUTO"
            start = float((stream.start_time or 0) * stream.time_base)
            rate, count, first = float(self.rate), 0, None
            for frame in container.decode(stream):
                management.throw_exception_if_processing_interrupted()
                if count >= MAX_FRAMES or count / rate >= MAX_DURATION:
                    raise ValueError("The decoded video exceeded its duration or frame limit.")
                if (frame.width, frame.height) != (self.width, self.height):
                    raise ValueError("The video changes dimensions midstream.")
                if abs(float(getattr(frame, "rotation", 0) or 0)) > .01:
                    raise ValueError("Apply video rotation before enlarging the video.")
                at = float(frame.pts * frame.time_base) - start if frame.pts is not None else count / rate
                first = at if first is None else first
                if abs((at - first) - count / rate) > max(.002, .1 / rate):
                    raise ValueError("Normalize variable-frame-rate video before enlarging it.")
                yield frame.to_ndarray(format="rgb24")
                count += 1
        if not count:
            raise ValueError("The source contains no video frames.")
        if abs(count - self.expected) > 1:
            raise ValueError("The decoded frame count differs from the declared source duration.")


def _rtx_frames(source, grid, quality, strength):
    # The optional NVIDIA SDK is imported only when this engine runs.
    import nvvfx
    import torch
    import comfy.model_management as management

    device = management.get_torch_device()
    if device.type != "cuda":
        raise RuntimeError("RTX video upscaling requires the selected ComfyUI CUDA device.")
    index = device.index if device.index is not None else torch.cuda.current_device()
    # Release only Comfy-managed cached models, under this queue's execution.
    per_frame_bytes = 12 * (source.width * source.height + 4 * grid[0] * grid[1])
    management.free_memory(max(1024 ** 3, per_frame_bytes * 2), device)
    with ExitStack() as stack:
        stack.enter_context(torch.cuda.device(device))
        effect = stack.enter_context(nvvfx.VideoSuperRes(quality=nvvfx.QualityLevel[quality],
            strength=float(strength), device=index, image_encoding=nvvfx.ImageEncoding.RGB8))
        effect.output_width, effect.output_height = grid
        effect.load()
        for pixels in source.frames():
            tensor = torch.from_numpy(pixels).to(device=device, dtype=torch.float32).div_(255).movedim(-1, 0).contiguous()
            # NVIDIA owns the result capsule. Copy and synchronize before
            # the following run()/close() can reuse or free that buffer.
            torch.cuda.synchronize(device)
            enhanced = torch.from_dlpack(effect.run(tensor).image).clone()
            result = _bytes(enhanced.movedim(0, -1))
            torch.cuda.synchronize(device)
            del enhanced, tensor
            yield result


def _bytes(pixels):
    import torch

    return pixels.clamp(0, 1).mul(255).round_().to(dtype=torch.uint8).contiguous().cpu().numpy()


def _relay_frames(source, files, factor, detail, progress):
    import torch

    draw, decode = _relay_model(files)
    # The decoder gives every frame of a window at once, as floats. Few windows at a time keep that small.
    windows = max(1, 1024 ** 3 // (12 * KEY * source.width * source.height * factor ** 2))
    yield from relay_stretches(source.frames(), lambda frames: torch.stack([torch.from_numpy(frame) for frame in frames]).float().div_(255),
        progress.drawing(draw), lambda latents, images: decode(latents, images, detail), windows)


class _Progress:
    """One bar for the whole video: ComfyUI's own bars start from zero for every part."""

    # Drawing the keyframes takes about this much of a RelayVSR run.
    DRAWING = 0.15

    def __init__(self, frames, draws):
        import comfy.model_management as management
        import comfy.utils as utils

        self.utils, self.management, self.frames = utils, management, max(1, frames)
        self.share = self.DRAWING if draws else 0
        self.drawn, self.now, self.written = 0, 0, 0
        self.outer, self.bar = utils.PROGRESS_BAR_HOOK, utils.ProgressBar(1000)

    def __enter__(self):
        self.utils.set_progress_bar_global_hook(self._part)
        return self

    def __exit__(self, *_):
        self.utils.set_progress_bar_global_hook(self.outer)

    def _show(self, part=0):
        drawn = min(self.frames, self.drawn + self.now * part)
        self.bar.update_absolute(round(1000 * (self.share * drawn + (1 - self.share) * min(self.frames, self.written)) / self.frames))

    def _part(self, value, total, *_, **__):
        self.management.throw_exception_if_processing_interrupted()
        if self.now and total:
            self._show(value / total)

    def drawing(self, draw):
        def run(images, number):
            self.now = max(0, min(STRETCH * KEY, self.frames - self.drawn))
            try:
                return draw(images, number)
            finally:
                self.drawn, self.now = self.drawn + self.now, 0
        return run

    def write(self):
        self.written += 1
        self._show()


def relay_stretches(frames, images, draw, decode, windows, stretch=STRETCH):
    """Enlarge any number of frames with a bounded number of them in memory.

    A stretch begins with the last keyframe of the one before and keeps its
    latent, and the decoder is only cut at keyframes, where it starts anew
    anyway. So a cut between two stretches or decodes leaves no step.
    """
    import torch

    held, earlier, last, count, more = [], [], None, 0, True
    frames = iter(frames)
    while more:
        while len(held) <= stretch * KEY:
            frame = next(frames, None)
            if frame is None:
                more = False
                break
            held.append(frame)
        if len(held) < (1 if last is None else 2):
            return
        keys = [*range(0, len(held) - 1, KEY), len(held) - 1]
        latents = draw(images([*earlier, *(held[key] for key in keys)]), count - len(earlier))[:, :, len(earlier):]
        if last is not None:
            latents = torch.cat((last, latents[:, :, 1:]), dim=2)
        for first in range(0, max(1, len(keys) - 1), windows):
            part = keys[first:first + windows + 1]
            decoded = decode(latents[:, :, first:first + windows + 1], images(held[part[0]:part[-1] + 1]))
            yield from (_bytes(frame) for frame in decoded[0 if last is None and not first else 1:])
        count += len(keys) - 1
        earlier = [held[key] for key in keys[max(0, len(keys) - 1 - LOOK_BACK):-1]]
        last, held = latents[:, :, -1:], held[-1:]


def _relay_model(files):
    """ComfyUI's own RelayVSR model and decoder, in one step the way its template runs them."""
    import torch
    import comfy.model_management as management
    import comfy.sample
    from comfy.ldm.wan.model_vsr import relay_latent_size

    nodes = importlib.import_module("nodes")
    model, vae = nodes.UNETLoader().load_unet(files[0], "default")[0], nodes.VAELoader().load_vae(files[1])[0]
    relay = model.model.diffusion_model
    channels = model.model.latent_format.latent_channels

    def draw(images, number):
        size = relay_latent_size(images.shape[1], images.shape[2], relay.latent_stride)
        latent = torch.zeros([1, channels, len(images), *size], device=management.intermediate_device())
        # Every keyframe has noise of its own, so a stretch does not depend on where it was cut.
        noise = torch.stack([torch.randn((1, channels, *size), generator=torch.Generator().manual_seed(number + index))
                             for index in range(len(images))], dim=2)
        positive = [[relay.positive_conditioning.unsqueeze(0).clone(), {"lq_images": images}]]
        return comfy.sample.sample(model, noise, 1, 1.0, "euler", "simple", positive, positive, latent, denoise=1.0, disable_pbar=True, seed=0)

    def decode(latents, images, detail):
        decoded = vae.decode(latents, vae_options={"lq_images": images, "detail": detail})
        return decoded.reshape(-1, *decoded.shape[-3:])

    return draw, decode


MP4_SOUND = ("aac", "mp3", "ac3", "eac3", "alac")


def _open_sound(container, output):
    """Take the first sound track along: as it is, or as AAC when MP4 does not hold it."""
    given = container.streams.audio[0]
    as_is = given.codec_context.name in MP4_SOUND
    stream = output.add_stream_from_template(given) if as_is else output.add_stream("aac", rate=given.codec_context.sample_rate)
    video = container.streams.video[0]
    begin = Fraction(video.start_time or 0) * video.time_base

    def write():
        shift = round(begin / given.time_base)
        if as_is:
            for packet in container.demux(given):
                if packet.dts is not None:
                    packet.pts, packet.dts, packet.stream = packet.pts - shift, packet.dts - shift, stream
                    output.mux(packet)
            return
        for frame in container.decode(given):
            if frame.pts is not None:
                frame.pts -= shift
            output.mux(stream.encode(frame))
        output.mux(stream.encode())

    return write


def _fit(frame, geometry):
    """RGB bytes of any size onto the canvas."""
    import av
    import numpy as np

    size = geometry["inner_width"], geometry["inner_height"]
    if (frame.shape[1], frame.shape[0]) != size:
        frame = av.VideoFrame.from_ndarray(frame, format="rgb24").reformat(width=size[0], height=size[1], format="rgb24",
            interpolation=av.video.reformatter.Interpolation.LANCZOS).to_ndarray(format="rgb24")
    if size == (geometry["width"], geometry["height"]):
        return frame
    canvas = np.zeros((geometry["height"], geometry["width"], 3), dtype=np.uint8)
    x, y = geometry["left"], geometry["top"]
    canvas[y:y + size[1], x:x + size[0]] = frame
    return canvas


def stream_upscale_video(video, *, engine, size="custom", width=0, height=0, quality="ULTRA", strength=1.0, detail=0.6):
    """Enlarge a video file with RTX VSR or RelayVSR; frame rate and sound stay as they are."""
    import av
    import torch
    import folder_paths
    import comfy.model_management as management
    from comfy_api.latest import InputImpl

    if engine not in ("relayvsr", "rtx-vsr"):
        raise ValueError("Choose RelayVSR or RTX VSR.")
    if quality not in QUALITIES:
        raise ValueError("Choose ULTRA or HIGHBITRATE_ULTRA RTX quality.")
    for name, value in (("RTX strength", strength), ("RelayVSR detail", detail)):
        if isinstance(value, bool) or not isinstance(value, (float, int)) or not 0 <= value <= 1:
            raise ValueError(f"{name} must be between zero and one.")
    source = _Source(video)
    geometry = fit_geometry(source.width, source.height, *target_size(source.width, source.height, size, width, height))
    progress = _Progress(source.expected, engine == "relayvsr")
    if engine == "rtx-vsr":
        grid = rtx_grid(source.width, source.height, geometry)
        frames, used = _rtx_frames(source, grid, quality, strength), {"quality": quality, "strength": float(strength), "grid": grid}
    else:
        factor, files = _need_relay_files(geometry["scale"])
        frames, used = _relay_frames(source, files, factor, float(detail), progress), {"model": files[0], "vae": files[1], "factor": factor, "detail": float(detail)}
    root, scratch = _scratch_directory(folder_paths.get_temp_directory())
    partial, final = scratch / "upscaled.partial.mp4", scratch / "upscaled.mp4"
    completed, count, rate, color = False, 0, source.rate, source.color
    try:
        with ExitStack() as stack:
            stack.enter_context(torch.inference_mode())
            stack.callback(frames.close)
            stack.enter_context(progress)
            output = stack.enter_context(av.open(str(partial), mode="w", format="mp4", options={"movflags": "+faststart"}))
            encoded = output.add_stream("libx264", rate=rate)
            encoded.width, encoded.height = geometry["width"], geometry["height"]
            encoded.pix_fmt = "yuv420p"
            encoded.options = {"crf": "18", "preset": "fast"}
            encoded.codec_context.max_b_frames = 0
            encoded.codec_context.color_range = color["range"]
            encoded.codec_context.colorspace = color["space"]
            encoded.codec_context.color_primaries = color["primaries"]
            encoded.codec_context.color_trc = color["trc"]
            original = stack.enter_context(source._open())
            write_sound = _open_sound(original, output) if original.streams.audio else None
            reformatter = av.video.reformatter.VideoReformatter()
            for frame in frames:
                target = av.VideoFrame.from_ndarray(_fit(frame, geometry), format="rgb24")
                target = reformatter.reformat(target, format="yuv420p",
                    dst_colorspace=av.video.reformatter.Colorspace(color["matrix"]),
                    src_color_range=av.video.reformatter.ColorRange.JPEG,
                    dst_color_range=av.video.reformatter.ColorRange(color["range"]),
                    dst_color_trc=color["trc"], dst_color_primaries=color["primaries"])
                target.pts, target.time_base = count, 1 / rate
                output.mux(encoded.encode(target))
                count += 1
                progress.write()
                management.throw_exception_if_processing_interrupted()
                if count % 24 == 0:
                    source.check()
                    _guard_scratch(root, scratch)
                    if _partial_output_size(partial) > MAX_FILE_BYTES or shutil.disk_usage(root).free < FREE_RESERVE_BYTES:
                        raise RuntimeError("The output exceeded its temporary disk budget.")
            output.mux(encoded.encode())
            if write_sound:
                write_sound()
        management.throw_exception_if_processing_interrupted()
        source.check()
        _guard_scratch(root, scratch)
        if not 0 < partial.stat().st_size <= MAX_FILE_BYTES:
            raise RuntimeError("The completed video exceeds its file budget.")
        with av.open(str(partial), mode="r") as verify:
            saved = verify.streams.video[0]
            if (saved.width, saved.height) != (geometry["width"], geometry["height"]) or int(saved.frames) != count or Fraction(saved.average_rate) != rate:
                raise RuntimeError("The completed video failed geometry, FPS or frame count validation.")
            if bool(verify.streams.audio) != bool(write_sound):
                raise RuntimeError("The sound of the source is missing from the completed video.")
        os.rename(partial, final)
        completed = True
        return InputImpl.VideoFromFile(str(final)), {"backend": engine, "engine": engine, "media_type": "video", "frame_count": count,
            "fps": float(rate), "duration": float(count / rate), "input_size": f"{source.width} x {source.height}",
            "target_size": f"{geometry['width']} x {geometry['height']}", "audio_preserved": bool(write_sound),
            "geometry": geometry, "color": color, **used}
    finally:
        if not completed:
            _guard_scratch(root, scratch)
            shutil.rmtree(scratch)


__all__ = ["QUALITIES", "SIZES", "fit_geometry", "relay_files", "relay_stretches", "rtx_grid", "stream_upscale_video", "target_size"]
