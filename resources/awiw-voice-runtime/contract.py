"""Small local Voice contract; no AI imports or network activity."""

import json
import math
from pathlib import Path

VOX_ID = "voxcpm2"
ASR_ID = "qwen3-asr-0.6b"
WHISPER_ID = "whisper-large-v3-turbo"
ALIGNER_ID = "qwen3-forced-aligner-0.6b"
ASR_LANGUAGES = ("Auto", "Chinese", "English", "Cantonese", "Arabic", "German", "French", "Spanish", "Portuguese", "Indonesian", "Italian", "Korean", "Russian", "Thai", "Vietnamese", "Japanese", "Turkish", "Hindi", "Malay", "Dutch", "Swedish", "Danish", "Finnish", "Polish", "Czech", "Filipino", "Persian", "Greek", "Hungarian", "Macedonian", "Romanian")
ALIGNER_LANGUAGES = ("Chinese", "English", "Cantonese", "French", "German", "Italian", "Japanese", "Korean", "Portuguese", "Russian", "Spanish")
MAX_ALIGNMENT_SECONDS = 180
MAX_ALIGNMENT_TEXT = 30000
MAX_ALIGNMENT_WORDS = 20000
MAX_SECONDS = 600
MAX_TEXT = 3000
MAX_DIRECTION = 1000
REFERENCE_SECONDS = (1, 60)


def text(value, label, maximum, required=True):
    if not isinstance(value, str) or len(value) > maximum or (required and not value.strip()) or any(ord(char) < 32 and char not in "\n\r\t" for char in value):
        raise ValueError(f"{label} must be text within {maximum} characters.")
    return value.strip()


def vox_request(payload):
    spoken = text(payload.get("text"), "Speech text", MAX_TEXT)
    direction = text(payload.get("direction", ""), "Voice direction", MAX_DIRECTION, False)
    if any(not char.isascii() and char.isalpha() and not "\u00c0" <= char <= "\u024f" for char in direction):
        raise ValueError("Give the voice direction in English: the model reads other writing aloud.")
    seed = payload.get("seed", 0)
    if type(seed) is not int or not 0 <= seed <= 2**53 - 1:
        raise ValueError("Speech seed must be a nonnegative safe integer.")
    reference = payload.get("reference_path") or ""
    words = text(payload.get("referenceText", ""), "Exact reference transcript", MAX_TEXT, False)
    if reference and not direction and not words:
        raise ValueError("Enter the exact words spoken in the reference recording.")
    # Brackets around the direction are what mark it: one inside would end it early and the rest would be said.
    return {"text": spoken, "direction": direction.replace("(", ", ").replace(")", ","), "seed": seed, "reference_path": reference, "referenceText": words}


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
        if kind == "asr":
            if config.get("model_type") != "qwen3_asr" or config.get("thinker_config", {}).get("text_config", {}).get("hidden_size") != 1024 or config.get("thinker_config", {}).get("model_type") == "qwen3_forced_aligner":
                return False
            required += ["chat_template.json"]
        elif kind == "aligner":
            thinker = config.get("thinker_config", {})
            if config.get("model_type") != "qwen3_asr" or config.get("timestamp_token_id") != 151705 or config.get("timestamp_segment_time") != 80 or thinker.get("model_type") != "qwen3_forced_aligner" or thinker.get("classify_num") != 5000:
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
        return safe_tensor(path / "model.safetensors")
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
    if channels != 1 or not REFERENCE_SECONDS[0] <= seconds <= REFERENCE_SECONDS[1]:
        raise ValueError("Use a reference recording of 1–60 seconds.")
    return seconds


def transcription_duration(frames, rate, purpose=None):
    seconds = audio_duration(frames, rate)
    if purpose == "reference" and not REFERENCE_SECONDS[0] <= seconds <= REFERENCE_SECONDS[1]:
        raise ValueError("Use a reference recording of 1–60 seconds.")
    return seconds


def alignment_request(payload):
    # These are existing, recorded lyrics, never a prompt asking ASR to invent
    # another transcript. Keep their text and explicit language separate.
    lyrics = text(payload.get("text"), "Exact recorded lyrics", MAX_ALIGNMENT_TEXT)
    if any(0xD800 <= ord(char) <= 0xDFFF or ord(char) == 127 for char in lyrics):
        raise ValueError("Provide well-formed recorded lyrics.")
    if payload.get("modelId", ALIGNER_ID) != ALIGNER_ID:
        raise ValueError("Choose the supported local lyric alignment model.")
    language = payload.get("language", "Korean")
    if language not in ALIGNER_LANGUAGES:
        raise ValueError("Choose an explicit language supported by lyric alignment.")
    if payload.get("device", "auto") not in ("auto", "cpu"):
        raise ValueError("Choose automatic hardware selection or CPU.")
    return {"text": lyrics, "language": language, "modelId": ALIGNER_ID}


def alignment_duration(frames, rate, channels):
    seconds = audio_duration(frames, rate)
    if rate != 16000 or channels != 1 or seconds > MAX_ALIGNMENT_SECONDS:
        raise ValueError("Prepare mono 16 kHz audio of at most 180 seconds for lyric alignment.")
    return seconds


def alignment_words(items, duration):
    words = list(items)
    if not words or len(words) > MAX_ALIGNMENT_WORDS:
        raise ValueError("The lyric aligner returned an invalid number of tokens.")
    result = []
    for item in words:
        content = text(getattr(item, "text", None), "Aligned token", 500)
        start, end = getattr(item, "start_time", None), getattr(item, "end_time", None)
        if any(type(value) not in (int, float) or not math.isfinite(value) for value in (start, end)) or start < 0 or end < start or end > duration + .08:
            raise ValueError("The lyric aligner returned invalid timestamps.")
        # Individual zero-duration syllables exist in valid model outputs.
        # Coverage/collapsed-line checks belong to the original-line mapper.
        result.append({"text": content, "start": round(float(start), 3), "end": round(float(end), 3)})
    return result


def whisper_alignment_words(chunks, duration):
    if not isinstance(chunks, list) or not chunks or len(chunks) > 256:
        raise ValueError("Whisper did not return bounded measured word timestamps.")
    words, previous_start, previous_end = [], -1.0, -1.0
    for chunk in chunks:
        if not isinstance(chunk, dict):
            raise ValueError("Whisper returned an invalid word timestamp.")
        content = text(chunk.get("text"), "Recognized word", 500)
        interval = chunk.get("timestamp")
        if len(content.split()) != 1 or not isinstance(interval, (list, tuple)) or len(interval) != 2:
            raise ValueError("Whisper must return separate measured words.")
        start, end = interval
        if any(type(value) not in (int, float) or not math.isfinite(value) for value in (start, end)) or start < 0 or end <= start or end > duration + .02 or start < previous_start or end < previous_end:
            raise ValueError("Whisper returned invalid measured word timestamps.")
        words.append({"text": content, "start": float(start), "end": float(end)})
        previous_start, previous_end = start, end
    return words
