"""One Voice request per process. All model loads are local-only."""

import argparse
import contextlib
import json
import os
from pathlib import Path
import random
import sys
import time

from contract import ASR_ID, ASR_LANGUAGES, MAX_SECONDS, SAMPLE_RATE, TTS_ID, TTS_SMALL_ID, COSY_ID, WHISPER_ID, audio_duration, cosy_request, model_complete, reference_duration, transcription_duration, tts_request
from alignment import align_lyrics


def _device(torch, preference="auto"):
    if preference not in ("auto", "cpu"):
        raise ValueError("Choose automatic hardware selection or CPU.")
    if preference != "cpu" and torch.cuda.is_available():
        dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
        return "cuda:0", dtype
    return "cpu", torch.float32


def _hardware(torch, device):
    if device.startswith("cuda"):
        properties = torch.cuda.get_device_properties(device)
        return {"device": device, "name": properties.name, "totalMemoryBytes": properties.total_memory, "peakAllocatedBytes": torch.cuda.max_memory_allocated(device)}
    return {"device": "cpu", "threads": torch.get_num_threads()}


def synthesize(payload, emit):
    settings = tts_request(payload)
    kind = "tts06" if settings["modelId"] == TTS_SMALL_ID else "tts"
    if not model_complete(payload["model_path"], kind):
        raise ValueError("A complete local model matching the selected Qwen3-TTS size is required.")
    output = Path(payload["output_path"])
    if not output.is_absolute() or output.suffix.lower() != ".wav" or output.exists():
        raise ValueError("Speech output must be a new absolute WAV path.")
    import numpy as np
    import soundfile as sf
    import torch
    from qwen_tts import Qwen3TTSModel
    random.seed(settings["seed"])
    np.random.seed(settings["seed"] % 2**32)
    torch.manual_seed(settings["seed"])
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(settings["seed"])
    device, dtype = _device(torch, payload.get("device", "auto"))
    if device.startswith("cuda"):
        torch.cuda.reset_peak_memory_stats(device)
    emit({"phase": "loading", "message": "Loading local speech model", "progress": 0.1})
    model = Qwen3TTSModel.from_pretrained(payload["model_path"], local_files_only=True, device_map=device, dtype=dtype, attn_implementation="sdpa")
    emit({"phase": "generating", "message": "Generating speech", "progress": 0.25})
    with torch.inference_mode():
        waveforms, rate = model.generate_custom_voice(text=settings["text"], language=settings["language"], speaker=settings["voice"], instruct=settings["instruction"], non_streaming_mode=True, max_new_tokens=7500)
    waveform = np.asarray(waveforms[0], dtype=np.float32)
    if rate != SAMPLE_RATE or waveform.ndim != 1 or not waveform.size or not np.isfinite(waveform).all():
        raise ValueError("The speech model returned invalid audio.")
    seconds = audio_duration(int(waveform.size), rate)
    if seconds >= 599.8:
        raise ValueError("Speech reached its generation limit. Shorten the text; unfinished speech was not saved.")
    emit({"phase": "saving", "message": "Saving speech audio", "progress": 0.95})
    sf.write(str(output), waveform, rate, subtype="PCM_16")
    return {"outputPath": str(output), "sampleRate": rate, "samples": int(waveform.size), "duration": seconds, "modelId": settings["modelId"], "device": device, "hardware": _hardware(torch, device)}


def synthesize_cosy(payload, emit):
    settings = cosy_request(payload)
    if payload.get("device", "auto") not in ("auto", "cpu"):
        raise ValueError("Choose automatic hardware selection or CPU.")
    output = Path(payload["output_path"])
    if not output.is_absolute() or output.suffix.lower() != ".wav" or output.exists():
        raise ValueError("Speech output must be a new absolute WAV path.")
    # FFmpeg has already decoded to a private WAV. Validate duration before any
    # model imports; never shorten an overlong recording without telling users.
    import soundfile as sf
    info = sf.info(payload["reference_path"])
    reference_seconds = reference_duration(info.frames, info.samplerate, info.channels)
    import numpy as np
    import torch
    from cosy_engine import CosyEngine
    random.seed(settings["seed"])
    np.random.seed(settings["seed"] % 2**32)
    torch.manual_seed(settings["seed"])
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(settings["seed"])
        torch.cuda.reset_peak_memory_stats()
    emit({"phase": "loading", "message": "Loading local reference-voice model", "progress": 0.1})
    engine = CosyEngine(payload)
    metadata = engine.load()
    # The official YAML sets initialization seeds. Restore the user's seed
    # after model/reference initialization so it controls this generation.
    random.seed(settings["seed"])
    np.random.seed(settings["seed"] % 2**32)
    torch.manual_seed(settings["seed"])
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(settings["seed"])
    emit({"phase": "generating", "message": "Generating speech from the reference voice", "progress": 0.25})
    waveform, rate = engine.synthesize(settings["text"])
    seconds = audio_duration(int(waveform.size), rate)
    emit({"phase": "saving", "message": "Saving speech audio", "progress": 0.95})
    sf.write(str(output), waveform, rate, subtype="PCM_16")
    return {"outputPath": str(output), "sampleRate": rate, "samples": int(waveform.size), "duration": seconds, "modelId": COSY_ID, "device": metadata["device"], "hardware": _hardware(torch, metadata["device"]), "reference": {"duration": reference_seconds, "sampleRate": info.samplerate}, "referenceConditioning": "zero-shot", "inference": metadata}


def transcription_timing(model_id):
    # Duration is decoded sample count / sample rate, not a speech boundary.
    # Qwen needs an additional aligner; Whisper timestamps are not requested.
    return {"status": "unavailable", "unit": "seconds", "scope": "whole-input-duration-only", "durationBasis": "decoded-samples/sample-rate", "segmentTimestamps": False, "wordTimestamps": False, "accuracy": "not-measured", "reason": "forced-aligner-not-configured" if model_id == ASR_ID else "timestamp-output-not-enabled"}


def transcribe(payload, emit):
    if not model_complete(payload["model_path"], "asr"):
        raise ValueError("A complete local Qwen3-ASR 0.6B model is required.")
    source = Path(payload["input_path"])
    if not source.is_absolute() or not source.is_file():
        raise ValueError("Choose a local audio file for transcription.")
    language = payload.get("language", "Auto")
    if language not in ASR_LANGUAGES:
        raise ValueError("Choose a supported transcription language or Auto.")
    import numpy as np
    import soundfile as sf
    # Read the header before allocating the decoded audio buffer.
    info = sf.info(str(source))
    seconds = transcription_duration(info.frames, info.samplerate, payload.get("purpose"))
    waveform, rate = sf.read(str(source), dtype="float32", always_2d=True)
    if not waveform.size or not np.isfinite(waveform).all():
        raise ValueError("The input audio is empty or invalid.")
    waveform = waveform.mean(axis=1)
    import torch
    from qwen_asr import Qwen3ASRModel
    device, dtype = _device(torch, payload.get("device", "auto"))
    if device.startswith("cuda"):
        torch.cuda.reset_peak_memory_stats(device)
    emit({"phase": "loading", "message": "Loading local transcription model", "progress": 0.1})
    model = Qwen3ASRModel.from_pretrained(payload["model_path"], local_files_only=True, device_map=device, dtype=dtype, attn_implementation="sdpa", max_inference_batch_size=1, max_new_tokens=4096)
    emit({"phase": "transcribing", "message": "Transcribing audio", "progress": 0.3})
    with torch.inference_mode():
        results = model.transcribe(audio=(waveform, rate), language=None if language == "Auto" else language)
    if not isinstance(results, list) or len(results) != 1 or not isinstance(results[0].text, str):
        raise ValueError("The transcription model returned invalid text.")
    return {"text": results[0].text.strip(), "language": results[0].language, "duration": seconds, "modelId": ASR_ID, "device": device, "hardware": _hardware(torch, device), "timing": transcription_timing(ASR_ID)}


def transcribe_whisper(payload, emit):
    if not model_complete(payload["model_path"], "whisper"):
        raise ValueError("A complete local Whisper large-v3-turbo model is required.")
    source = Path(payload["input_path"])
    if not source.is_absolute() or not source.is_file():
        raise ValueError("Choose a local audio file for transcription.")
    language = payload.get("language", "Auto")
    if language not in ASR_LANGUAGES:
        raise ValueError("Choose a supported transcription language or Auto.")
    import numpy as np
    import soundfile as sf
    info = sf.info(str(source))
    seconds = transcription_duration(info.frames, info.samplerate, payload.get("purpose"))
    waveform, rate = sf.read(str(source), dtype="float32", always_2d=True)
    if not waveform.size or not np.isfinite(waveform).all() or rate != 16000:
        raise ValueError("Prepare a valid 16 kHz audio file for transcription.")
    waveform = waveform.mean(axis=1)
    import torch
    from transformers import AutoModelForSpeechSeq2Seq, AutoProcessor, pipeline
    device, dtype = _device(torch, payload.get("device", "auto"))
    # Official Whisper recipe uses FP16 for CUDA and FP32 on CPU.
    dtype = torch.float16 if device.startswith("cuda") else torch.float32
    if device.startswith("cuda"):
        torch.cuda.reset_peak_memory_stats(device)
    emit({"phase": "loading", "message": "Loading local Whisper transcription model", "progress": 0.1})
    model = AutoModelForSpeechSeq2Seq.from_pretrained(payload["model_path"], local_files_only=True, torch_dtype=dtype, low_cpu_mem_usage=True, attn_implementation="sdpa").to(device)
    processor = AutoProcessor.from_pretrained(payload["model_path"], local_files_only=True)
    recognizer = pipeline("automatic-speech-recognition", model=model, tokenizer=processor.tokenizer, feature_extractor=processor.feature_extractor, torch_dtype=dtype, device=device, chunk_length_s=30, batch_size=1)
    arguments = {"task": "transcribe"}
    if language != "Auto":
        arguments["language"] = "tagalog" if language == "Filipino" else language.lower()
    emit({"phase": "transcribing", "message": "Transcribing audio with Whisper", "progress": 0.3})
    with torch.inference_mode():
        result = recognizer({"array": waveform, "sampling_rate": rate}, generate_kwargs=arguments, return_language=True)
    if not isinstance(result, dict) or not isinstance(result.get("text"), str):
        raise ValueError("Whisper returned invalid transcription text.")
    detected = list(dict.fromkeys(chunk["language"].capitalize() for chunk in result.get("chunks", []) if isinstance(chunk.get("language"), str)))
    if language == "Auto" and not detected:
        # Transformers' chunk pipeline can omit the initial language token
        # from its decoded chunks. Use Whisper's own detection head on the
        # first window, rather than inventing a language from the text.
        from transformers.models.whisper.tokenization_whisper import LANGUAGES
        features = processor.feature_extractor(waveform[:rate * 30], sampling_rate=rate, return_tensors="pt").input_features.to(device, dtype=dtype)
        with torch.inference_mode():
            identifier = int(model.detect_language(input_features=features)[0])
        token = next((key for key, value in model.generation_config.lang_to_id.items() if value == identifier), "")
        name = LANGUAGES.get(token.removeprefix("<|").removesuffix("|>"))
        if name:
            detected = [name.capitalize()]
    return {"text": result["text"].strip(), "language": ",".join(detected) or (language if language != "Auto" else ""), "duration": seconds, "modelId": WHISPER_ID, "device": device, "hardware": _hardware(torch, device), "timing": transcription_timing(WHISPER_ID)}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--request", required=True)
    args = parser.parse_args()
    payload = json.loads(Path(args.request).read_text("utf-8"))
    protocol = sys.stdout
    def emit(value):
        protocol.write(json.dumps(value, ensure_ascii=False) + "\n")
        protocol.flush()
    # Package banners must not corrupt the parent's JSONL progress stream.
    with contextlib.redirect_stdout(sys.stderr):
        started = time.monotonic()
        if payload.get("operation") in ("tts", "tts06"):
            result = synthesize(payload, emit)
        elif payload.get("operation") == "cosy":
            result = synthesize_cosy(payload, emit)
        elif payload.get("operation") == "asr":
            result = transcribe(payload, emit)
        elif payload.get("operation") == "whisper":
            result = transcribe_whisper(payload, emit)
        elif payload.get("operation") == "aligner":
            result = align_lyrics(payload, emit, _device, _hardware)
        else:
            raise ValueError("Unsupported Voice operation.")
    emit({"phase": "complete", "progress": 1, "result": {**result, "elapsedSeconds": time.monotonic() - started}})


if __name__ == "__main__":
    # Parent also sets these. Keep direct worker invocations local-only.
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    os.environ["MODELSCOPE_OFFLINE"] = "1"
    try:
        main()
    except Exception as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr, flush=True)
        raise SystemExit(1)
