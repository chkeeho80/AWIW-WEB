"""Small local Voice contract; no AI imports or network activity."""

import json
import math
from pathlib import Path

TTS_ID = "qwen3-tts-custom-voice"
TTS_SMALL_ID = "qwen3-tts-0.6b-custom-voice"
COSY_ID = "cosyvoice3-0.5b"
ASR_ID = "qwen3-asr-0.6b"
WHISPER_ID = "whisper-large-v3-turbo"
TTS_LANGUAGES = ("Auto", "Korean", "English", "Chinese", "Japanese", "German", "French", "Russian", "Portuguese", "Spanish", "Italian")
COSY_LANGUAGES = tuple(language for language in TTS_LANGUAGES if language != "Portuguese")
ASR_LANGUAGES = ("Auto", "Chinese", "English", "Cantonese", "Arabic", "German", "French", "Spanish", "Portuguese", "Indonesian", "Italian", "Korean", "Russian", "Thai", "Vietnamese", "Japanese", "Turkish", "Hindi", "Malay", "Dutch", "Swedish", "Danish", "Finnish", "Polish", "Czech", "Filipino", "Persian", "Greek", "Hungarian", "Macedonian", "Romanian")
VOICES = ("vivian", "serena", "uncle_fu", "dylan", "eric", "ryan", "aiden", "ono_anna", "sohee")
MAX_SECONDS = 600
MAX_TEXT = 3000
SAMPLE_RATE = 24000


def text(value, label, maximum, required=True):
    if not isinstance(value, str) or len(value) > maximum or (required and not value.strip()) or any(ord(char) < 32 and char not in "\n\r\t" for char in value):
        raise ValueError(f"{label} must be text within {maximum} characters.")
    return value.strip()


def tts_request(payload):
    spoken = text(payload.get("text"), "Speech text", MAX_TEXT)
    language = payload.get("language", "Korean")
    voice = payload.get("voice", "sohee")
    if language not in TTS_LANGUAGES or voice not in VOICES:
        raise ValueError("Choose a supported speech language and preset voice.")
    seed = payload.get("seed", 0)
    if type(seed) is not int or not 0 <= seed <= 2**53 - 1:
        raise ValueError("Speech seed must be a nonnegative safe integer.")
    model_id = payload.get("modelId", TTS_ID)
    if model_id not in (TTS_ID, TTS_SMALL_ID):
        raise ValueError("Choose a supported Qwen CustomVoice model.")
    instruction = text(payload.get("instruction", ""), "Voice direction", 500, False)
    if model_id == TTS_SMALL_ID and instruction:
        raise ValueError("Qwen3-TTS 0.6B does not support voice directions.")
    return {"text": spoken, "language": language, "voice": voice, "instruction": instruction, "seed": seed, "modelId": model_id}


def cosy_request(payload):
    spoken = text(payload.get("text"), "Speech text", MAX_TEXT)
    reference = text(payload.get("referenceText"), "Exact reference transcript", MAX_TEXT)
    language = payload.get("language", "Auto")
    if language not in COSY_LANGUAGES:
        raise ValueError("Choose a language supported by CosyVoice3.")
    if payload.get("instruction", "") or payload.get("voice", ""):
        raise ValueError("CosyVoice3 uses the reference recording, without a preset voice or voice direction.")
    seed = payload.get("seed", 0)
    if type(seed) is not int or not 0 <= seed <= 2**53 - 1:
        raise ValueError("Speech seed must be a nonnegative safe integer.")
    if payload.get("modelId", COSY_ID) != COSY_ID:
        raise ValueError("Choose the supported CosyVoice model.")
    return {"text": spoken, "referenceText": reference, "language": language, "seed": seed}


def safe_tensor(path):
    try:
        size = path.stat().st_size
        with path.open("rb") as stream:
            length = int.from_bytes(stream.read(8), "little")
            if not 2 <= length <= 64 * 1024 * 1024 or length + 8 >= size:
                return False
            header = json.loads(stream.read(length))
        offsets = [value.get("data_offsets") for name, value in header.items() if name != "__metadata__" and isinstance(value, dict)]
        return bool(offsets) and all(isinstance(pair, list) and len(pair) == 2 and all(type(n) is int for n in pair) and 0 <= pair[0] < pair[1] <= size - length - 8 for pair in offsets) and max(pair[1] for pair in offsets) == size - length - 8
    except (OSError, ValueError, TypeError, AttributeError):
        return False


def model_complete(directory, kind):
    path = Path(directory)
    try:
        if not path.is_absolute():
            return False
        config = json.loads((path / "config.json").read_text("utf-8"))
        required = ["generation_config.json", "preprocessor_config.json", "tokenizer_config.json", "vocab.json"]
        if kind in ("tts", "tts06"):
            if config.get("model_type") != "qwen3_tts" or config.get("tts_model_type") != "custom_voice" or config.get("tts_model_size") != ("0b6" if kind == "tts06" else "1b7"):
                return False
            required += ["speech_tokenizer/config.json", "speech_tokenizer/configuration.json", "speech_tokenizer/preprocessor_config.json"]
        elif kind == "asr":
            if config.get("model_type") != "qwen3_asr" or config.get("thinker_config", {}).get("text_config", {}).get("hidden_size") != 1024:
                return False
            required += ["chat_template.json"]
        elif kind == "whisper":
            if config.get("model_type") != "whisper" or config.get("decoder_layers") != 4 or config.get("d_model") != 1280:
                return False
            required += ["tokenizer.json", "special_tokens_map.json", "normalizer.json", "added_tokens.json"]
        else:
            return False
        for name in required:
            if not isinstance(json.loads((path / name).read_text("utf-8")), dict):
                return False
        if not (path / "merges.txt").is_file() or not (path / "merges.txt").stat().st_size:
            return False
        return safe_tensor(path / "model.safetensors") and (kind not in ("tts", "tts06") or safe_tensor(path / "speech_tokenizer/model.safetensors"))
    except (OSError, ValueError, TypeError, AttributeError):
        return False


def audio_duration(frames, rate):
    if type(frames) is not int or not isinstance(rate, (int, float)) or frames <= 0 or not math.isfinite(rate) or rate <= 0:
        raise ValueError("Audio has no valid samples.")
    seconds = frames / rate
    if seconds > MAX_SECONDS:
        raise ValueError("Use audio of at most 10 minutes for this Voice transcription.")
    return seconds


def reference_duration(frames, rate, channels):
    seconds = audio_duration(frames, rate)
    if rate != SAMPLE_RATE or channels != 1 or not 3 <= seconds <= 30:
        raise ValueError("Use a reference recording of 3–30 seconds.")
    return seconds


def transcription_duration(frames, rate, purpose=None):
    seconds = audio_duration(frames, rate)
    if purpose == "reference" and not 3 <= seconds <= 30:
        raise ValueError("Use a reference recording of 3–30 seconds.")
    return seconds
