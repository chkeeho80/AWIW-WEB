"""AWIW's model selection and independent branch contract for H3 Relay."""

from copy import deepcopy
import re


def configure_sequence(sequence, run_name, clip_name, vae_name, audio_vae_name,
                       width, height, clip_device="default"):
    if not isinstance(sequence, dict) or sequence.get("format") != "h3_steer_sequence_v1":
        raise ValueError("Choose a valid H3 Relay sequence.")
    if not re.fullmatch(r"awiw_[a-zA-Z0-9_-]{1,100}", run_name):
        raise ValueError("Use an AWIW-owned H3 Relay run name.")
    if sequence.get("segments") and sequence.get("run_name") == run_name:
        raise ValueError("Use an independent run so accepted history remains unchanged.")
    if any(type(value) is not int or value < 32 or value > 2048 or value % 32
           for value in (width, height)):
        raise ValueError("Choose valid H3 Relay canvas dimensions.")
    if sequence.get("width") != width or sequence.get("height") != height:
        raise ValueError("This history uses different canvas dimensions. Start a new sequence.")
    files = {"clip_name": clip_name, "vae_name": vae_name,
             "audio_vae_name": audio_vae_name, "clip_device": clip_device}
    if any(not isinstance(value, str) or not value for value in files.values()):
        raise ValueError("Select all H3 Relay model components.")
    if clip_device not in ("default", "cpu"):
        raise ValueError("Choose a valid text encoder device.")
    previous = sequence.get("awiw_model_files")
    if sequence.get("segments") and previous != files:
        raise ValueError("This accepted history uses different model components. Start a new sequence.")
    result = deepcopy(sequence)
    result["run_name"] = run_name
    result["awiw_model_files"] = files
    return result
