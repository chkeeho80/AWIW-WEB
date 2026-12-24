"""VoxCPM2: a new voice from an English direction, or the voice of a recording. One loaded model serves a line of requests."""

import json
from pathlib import Path
import random
import re

RATE = 48000
PART = 260
GAP = 0.16


def parts(text, most=PART):
    """Long writing is read a few sentences at a time: in one breath the model wanders off the voice it began with."""
    sentences = [piece.strip() for piece in re.split(r"(?<=[.!?。！？…])\s+|\n+", text) if piece.strip()]
    result = []
    for sentence in sentences:
        while len(sentence) > most:
            cut = max(sentence.rfind(mark, 0, most) for mark in (",", "、", "，", " "))
            cut = cut + 1 if cut > most // 3 else most
            result.append(sentence[:cut].strip())
            sentence = sentence[cut:].strip()
        if result and sentence and len(result[-1]) + len(sentence) + 1 <= most:
            result[-1] += " " + sentence
        elif sentence:
            result.append(sentence)
    return result


class VoxEngine:
    def __init__(self, model_path, lora_path="", device="auto"):
        import torch
        from voxcpm import VoxCPM
        self.torch = torch
        self.device = "cuda" if device != "cpu" and torch.cuda.is_available() else "cpu"
        options = {}
        if lora_path:
            from voxcpm.model.voxcpm2 import LoRAConfig
            saved = Path(lora_path) / "lora_config.json"
            described = json.loads(saved.read_text("utf-8")) if saved.is_file() else {}
            described = described.get("lora_config", described)
            known = LoRAConfig.model_fields
            options = {"lora_weights_path": lora_path, "lora_config": LoRAConfig(**{"enable_lm": True, "enable_dit": True, **{key: value for key, value in described.items() if key in known}})}
        self.model = VoxCPM(model_path, zipenhancer_model_path=None, enable_denoiser=False, optimize=False, device=self.device, **options)

    def speak(self, settings, folder, progress=lambda done, total: None):
        import numpy as np
        import soundfile as sf
        torch, seed = self.torch, settings["seed"]
        random.seed(seed)
        np.random.seed(seed % 2**32)
        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)
        direction, reference = settings["direction"], settings.get("reference_path")
        # Without a direction the recording is followed exactly, words and all; with one, only its voice is taken.
        voice = {"reference_wav_path": reference} if reference else {}
        if reference and not direction:
            voice.update(prompt_wav_path=reference, prompt_text=settings["referenceText"])
        lead, sound, pieces = f"({direction})" if direction else "", [], parts(settings["text"])
        for index, piece in enumerate(pieces):
            wave = np.asarray(self.model.generate(text=lead + piece, cfg_value=2.0, inference_timesteps=10, **voice), dtype=np.float32).reshape(-1)
            if not wave.size or not np.isfinite(wave).all():
                raise ValueError("The speech model returned invalid audio.")
            if index:
                sound.append(np.zeros(int(RATE * GAP), dtype=np.float32))
            sound.append(wave)
            if not index and len(pieces) > 1 and not reference:
                # The person who spoke first goes on: a direction alone would cast somebody new for every part.
                first = str(Path(folder) / f"voice-{seed}.wav")
                sf.write(first, wave, RATE, subtype="PCM_16")
                voice, lead = {"reference_wav_path": first, "prompt_wav_path": first, "prompt_text": piece}, ""
            progress(index + 1, len(pieces))
        return np.concatenate(sound), RATE
