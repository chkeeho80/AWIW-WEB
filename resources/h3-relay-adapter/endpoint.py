"""Exact displayed-frame and PCM contracts for Relay continuation.

These helpers do not depend on ComfyUI or the sampler. They work on CPU tensor
views and never read a padded predecessor checkpoint or change a source take.
"""

import math


FPS = 24
CONTEXT_FRAMES = 18


def _copy(value):
    return value.detach().cpu().contiguous().clone()


def _audio_slice(audio, start_frame, end_frame):
    if audio is None:
        return None, None
    if not isinstance(audio, dict):
        raise ValueError("The accepted take has invalid audio components.")
    rate = audio.get("sample_rate")
    waveform = audio.get("waveform")
    if type(rate) is not int or rate < 1 or rate > 384000:
        raise ValueError("The accepted take has an invalid audio sample rate.")
    if getattr(waveform, "ndim", 0) != 3 or waveform.shape[0] != 1:
        raise ValueError("Use one accepted take with batch/channel/sample audio.")
    end = round(end_frame * rate / FPS)
    # Anchor the exclusive displayed end once, then quantize the interval's
    # duration. Rounding both absolute boundaries separately can lose or add a
    # sample (for example an odd frame endpoint at 44.1 kHz).
    start = max(0, end - round((end_frame - start_frame) * rate / FPS))
    if waveform.shape[-1] < end:
        raise ValueError("The accepted take's audio does not reach its displayed endpoint.")
    return {"waveform": _copy(waveform[..., start:end]), "sample_rate": rate}, {
        "sampleRate": rate, "startSample": start, "endSample": end,
        "samples": end - start,
    }


def accepted_video_tail(images, frame_rate, end_frame, audio, width, height):
    rate = float(frame_rate)
    if not math.isfinite(rate) or abs(rate - FPS) > 1e-9:
        raise ValueError("Relay continuation requires the accepted take at exactly 24 fps.")
    if (getattr(images, "ndim", 0) != 4 or images.shape[1] != height
            or images.shape[2] != width or images.shape[3] != 3):
        raise ValueError("The accepted take's canvas differs from this continuation.")
    if (type(end_frame) is not int or end_frame < CONTEXT_FRAMES
            or end_frame > int(images.shape[0])):
        raise ValueError("Choose an exclusive displayed endpoint inside the accepted take.")
    start_frame = end_frame - CONTEXT_FRAMES
    tail_audio, audio_receipt = _audio_slice(audio, start_frame, end_frame)
    receipt = {"fps": FPS, "startFrame": start_frame, "endFrame": end_frame,
               "frames": CONTEXT_FRAMES, "audio": audio_receipt}
    return _copy(images[start_frame:end_frame]), tail_audio, receipt


def exact_delivery(images, frame_count, audio=None):
    if (type(frame_count) is not int or frame_count < 1
            or frame_count > int(images.shape[0])):
        raise ValueError("The sampled video does not contain every authored delivery frame.")
    delivered_audio, _ = _audio_slice(audio, 0, frame_count)
    return _copy(images[:frame_count]), delivered_audio
