"""Integration only: existing native-edit guider and official waveform splice.

No new denoising mask, sampler, music model, loudness normalization or fade-out is
implemented here. See README.md and provenance.json for the two upstream sources.
"""

import math
import hashlib
from importlib import import_module
from pathlib import Path
import sys

import torch

PROFILE = "ryan-52daf666-official-splice-ca1e85fe-v1"
CALIBRATION_PATH = Path(__file__).parent / "data" / "silence_latent.pt"
CALIBRATION_BYTES = 3841215
CALIBRATION_SHA256 = "a778e9dd942f5e8b2c09c55370782d318834432b03dabbcdf70e6ed49ad6358b"
LANGUAGES = [
    "ar", "az", "bg", "bn", "ca", "cs", "da", "de", "el", "en", "es", "fa",
    "fi", "fr", "he", "hi", "hr", "ht", "hu", "id", "is", "it", "ja", "ko",
    "la", "lt", "ms", "ne", "nl", "no", "pa", "pl", "pt", "ro", "ru", "sa",
    "sk", "sr", "sv", "sw", "ta", "te", "th", "tl", "tr", "uk", "ur", "vi",
    "yue", "zh", "unknown",
]
KEYS = [f"{root} {quality}" for quality in ["major", "minor"] for root in
        ["C", "C#", "Db", "D", "D#", "Eb", "E", "F", "F#", "Gb", "G", "G#", "Ab", "A", "A#", "Bb", "B"]]


def finite(value, label, minimum=0.0):
    number = float(value)
    if not math.isfinite(number) or number < minimum:
        raise ValueError(f"{label} must be finite and at least {minimum}.")
    return number


def component_status():
    """No inference: refresh the profile marker only for complete local inputs."""
    try:
        if CALIBRATION_PATH.is_symlink() or not CALIBRATION_PATH.is_file():
            return False, "Official internal silence calibration is missing."
        data = CALIBRATION_PATH.read_bytes()
        if len(data) != CALIBRATION_BYTES or hashlib.sha256(data).hexdigest() != CALIBRATION_SHA256:
            return False, "Official internal silence calibration failed its pinned hash."
        loguru = import_module("loguru")
        if getattr(loguru, "__version__", None) != "0.7.3":
            return False, "Install the pinned loguru 0.7.3 dependency."
        import_module("torchaudio")
        if sys.platform == "win32":
            import_module("colorama")
            import_module("win32_setctime")
        return True, ""
    except Exception as error:
        return False, f"ACE repaint component import/read failed: {type(error).__name__}."


def update_description(node_class):
    ready, reason = component_status()
    node_class.DESCRIPTION = f"{PROFILE}. {node_class.SUMMARY}" if ready else f"ACE repaint unavailable: {reason}"
    return ready


def edit_implementation():
    ready, reason = component_status()
    if not ready:
        raise RuntimeError(reason)
    # Import lazily: installing this node pack alone must not patch other tasks.
    from .vendor.ryan import patches
    from .vendor.ryan.ace_step_guiders_v15 import ACEStep15NativeEditGuider
    from .vendor.ryan import ace_step_utils

    # Internal calibration data lives with this pack, outside registered model
    # asset folders. The unchanged upstream loader accepts its path via this
    # vendor-local function; no global Comfy model path is changed.
    ace_step_utils.get_silence_latent_path = lambda: str(CALIBRATION_PATH)
    patches.apply_acestep_patches()
    return ACEStep15NativeEditGuider


class AWIWACEStep15RepaintTextEncode:
    SUMMARY = "Pinned community task tokenizer with the official repaint instruction. Source-conditioned repaint skips LM audio codes."
    CATEGORY = "AWIW/integrations/audio"
    RETURN_TYPES = ("CONDITIONING",)
    FUNCTION = "encode"

    @classmethod
    def INPUT_TYPES(cls):
        update_description(cls)
        return {"required": {
            "clip": ("CLIP",), "tags": ("STRING", {"multiline": True}),
            "lyrics": ("STRING", {"multiline": True}),
            "seed": ("INT", {"default": 0, "min": 0, "max": 0xffffffffffffffff}),
            "bpm": ("INT", {"default": 120, "min": 10, "max": 300}),
            "duration": ("FLOAT", {"default": 60.0, "min": 1.0, "max": 1000.0}),
            "timesignature": (["2", "3", "4", "6"],),
            "language": (LANGUAGES, {"default": "ko"}), "keyscale": (KEYS,),
            "cfg_scale": ("FLOAT", {"default": 2.0, "min": 0.0, "max": 100.0}),
            "temperature": ("FLOAT", {"default": 0.85, "min": 0.0, "max": 2.0}),
            "top_p": ("FLOAT", {"default": 0.9, "min": 0.0, "max": 1.0}),
            "top_k": ("INT", {"default": 0, "min": 0, "max": 100}),
            "min_p": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1.0}),
        }}

    def encode(self, clip, tags, lyrics, seed, bpm, duration, timesignature,
               language, keyscale, cfg_scale, temperature, top_p, top_k, min_p):
        edit_implementation()
        tokens = clip.tokenize(
            tags, lyrics=lyrics, seed=seed, bpm=bpm, duration=duration,
            timesignature=int(timesignature), language=language, keyscale=keyscale,
            cfg_scale=cfg_scale, temperature=temperature, top_p=top_p, top_k=top_k,
            min_p=min_p, task_type="repaint", generate_audio_codes=False,
        )
        # The pinned community tokenizer predates the official direct-conditioning
        # LM-skip fix. Preserve its task prompt, override only this metadata flag.
        if not isinstance(tokens, dict) or not isinstance(tokens.get("lm_metadata"), dict):
            raise RuntimeError("The ACE task tokenizer returned an unsupported metadata contract.")
        tokens["lm_metadata"]["generate_audio_codes"] = False
        return (clip.encode_from_tokens_scheduled(tokens),)


class AWIWACEStep15EditBridge:
    SUMMARY = "Uses the unchanged pinned Ryan native ACE 1.5 edit guider. Right extension and source-context repaint; no custom sampler or hand-built mask."
    CATEGORY = "AWIW/integrations/audio"
    RETURN_TYPES = ("GUIDER", "LATENT")
    RETURN_NAMES = ("guider", "output_latent")
    FUNCTION = "prepare"

    @classmethod
    def INPUT_TYPES(cls):
        update_description(cls)
        return {"required": {
            "model": ("MODEL",), "positive": ("CONDITIONING",),
            "negative": ("CONDITIONING",), "source_latents": ("LATENT",),
            "cfg": ("FLOAT", {"default": 1.0, "min": 0.0, "max": 100.0}),
            "extend_right_seconds": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 90.0}),
            "repaint_start_seconds": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1000.0}),
            "repaint_end_seconds": ("FLOAT", {"default": 10.0, "min": 0.0, "max": 1000.0}),
        }}

    def prepare(self, model, positive, negative, source_latents, cfg,
                extend_right_seconds, repaint_start_seconds, repaint_end_seconds):
        source = source_latents.get("samples")
        if not isinstance(source, torch.Tensor) or source.ndim != 3 or source.shape[1] != 64:
            raise ValueError("ACE 1.5 source latents must have shape [batch, 64, time].")
        start = finite(repaint_start_seconds, "Repaint start")
        end = finite(repaint_end_seconds, "Repaint end")
        extension = finite(extend_right_seconds, "Right extension")
        if end <= start or end - start > 90.0 + 1e-6 or extension > 90.0:
            raise ValueError("Use a valid repaint interval of at most 90 seconds.")
        duration = source.shape[-1] / 25.0 + extension
        if start >= duration or end > duration + 0.04 + 1e-6:
            raise ValueError("Repaint interval exceeds the source and its explicit ending extension.")
        implementation = edit_implementation()
        guider = implementation(
            model, positive, negative, float(cfg), source,
            extend_left_seconds=0.0, extend_right_seconds=extension,
            repaint_start_seconds=start, repaint_end_seconds=end,
        )
        return (guider, {"samples": guider.working_latent, "type": "audio"})


class AWIWACEStep15SpliceAudio:
    SUMMARY = "Exact official ACE waveform splice. Restores original PCM outside the edit; keeps generated ending extension. No gain normalization or fades."
    CATEGORY = "AWIW/integrations/audio"
    RETURN_TYPES = ("AUDIO",)
    FUNCTION = "splice"

    @classmethod
    def INPUT_TYPES(cls):
        update_description(cls)
        return {"required": {
            "original_audio": ("AUDIO",), "processed_audio": ("AUDIO",),
            "repaint_start_seconds": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 1000.0}),
            "repaint_end_seconds": ("FLOAT", {"default": 10.0, "min": 0.0, "max": 1000.0}),
            "crossfade_seconds": ("FLOAT", {"default": 0.0, "min": 0.0, "max": 0.0}),
            "target_seconds": ("FLOAT", {"default": 60.0, "min": 1.0, "max": 1000.0}),
        }}

    def splice(self, original_audio, processed_audio, repaint_start_seconds,
               repaint_end_seconds, crossfade_seconds, target_seconds):
        ready, reason = component_status()
        if not ready:
            raise RuntimeError(reason)
        from .vendor.official.repaint_waveform_splice import apply_repaint_waveform_splice
        from torchaudio.functional import resample

        start = finite(repaint_start_seconds, "Repaint start")
        end = finite(repaint_end_seconds, "Repaint end")
        crossfade = finite(crossfade_seconds, "Crossfade")
        target = finite(target_seconds, "Target duration", 1.0)
        if end <= start or end > target + 0.04 + 1e-6 or crossfade != 0.0:
            raise ValueError("Invalid waveform splice interval.")
        original = original_audio["waveform"]
        generated = processed_audio["waveform"]
        sample_rate = int(processed_audio["sample_rate"])
        original_rate = int(original_audio["sample_rate"])
        if original.ndim != 3 or generated.ndim != 3 or original.shape[:2] != generated.shape[:2]:
            raise ValueError("Original and generated audio must have matching [batch, channels, samples] shapes.")
        if sample_rate <= 0 or original_rate <= 0:
            raise ValueError("Audio sample rate is invalid.")
        if original_rate != sample_rate:
            original = resample(original, original_rate, sample_rate)
        expected_samples = round(target * sample_rate)
        if generated.shape[-1] < expected_samples - math.ceil(0.04 * sample_rate):
            raise ValueError("Generated audio is shorter than the requested target; missing music will not be padded.")
        generated = generated[..., :expected_samples]
        if not torch.isfinite(generated).all() or not torch.isfinite(original).all():
            raise ValueError("The audio contains non-finite samples.")
        batch = generated.shape[0]
        result = apply_repaint_waveform_splice(
            generated, original, [start] * batch, [end] * batch,
            sample_rate=sample_rate, crossfade_duration=crossfade,
        )
        return ({"waveform": result, "sample_rate": sample_rate},)


for _node_class in (AWIWACEStep15RepaintTextEncode, AWIWACEStep15EditBridge, AWIWACEStep15SpliceAudio):
    update_description(_node_class)
