"""Local Voice work. Transcription and alignment take one request per process; speech takes a line of them, one after
another, on one loaded model. All model loads are local-only."""

import argparse
import contextlib
import json
import math
import os
from collections import Counter
from pathlib import Path
import sys
import time

from contract import ASR_ID, ASR_LANGUAGES, WHISPER_ID, audio_duration, model_complete, reference_duration, transcription_duration, vox_request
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


def synthesize(payload, emit, engines):
    settings = vox_request(payload)
    output = Path(payload["output_path"])
    if not output.is_absolute() or output.suffix.lower() != ".wav" or output.exists():
        raise ValueError("Speech output must be a new absolute WAV path.")
    import soundfile as sf
    if settings["reference_path"]:
        info = sf.info(settings["reference_path"])
        reference_duration(info.frames, info.samplerate, info.channels)
    if not engines:
        emit({"phase": "loading", "message": "Loading local speech model", "progress": 0.05})
        from vox_engine import VoxEngine
        engines.append(VoxEngine(payload["model_path"], payload.get("lora_path") or "", payload.get("device", "auto")))
    import torch
    engine = engines[0]
    if engine.device == "cuda":
        torch.cuda.reset_peak_memory_stats()
    emit({"phase": "generating", "message": "Generating speech", "progress": 0.2})
    waveform, rate = engine.speak(settings, output.parent, lambda done, total: emit({"phase": "generating", "message": "Generating speech", "progress": 0.2 + 0.7 * done / total}))
    seconds = audio_duration(int(waveform.size), rate)
    emit({"phase": "saving", "message": "Saving speech audio", "progress": 0.95})
    sf.write(str(output), waveform, rate, subtype="PCM_16")
    return {"outputPath": str(output), "sampleRate": rate, "samples": int(waveform.size), "duration": seconds, "modelId": payload["modelId"], "device": engine.device, "hardware": _hardware(torch, engine.device)}


def serve(emit):
    """Speech requests, one JSON line each, until the input closes. A request that fails says so and the next one goes on."""
    engines = []
    for line in sys.stdin:
        if not line.strip():
            continue
        started = time.monotonic()
        try:
            result = synthesize(json.loads(line), emit, engines)
            emit({"phase": "complete", "progress": 1, "result": {**result, "elapsedSeconds": time.monotonic() - started}})
        except Exception as error:
            emit({"phase": "failed", "error": f"{type(error).__name__}: {error}"[:2000]})


def transcription_timing(model_id):
    # Duration is decoded sample count / sample rate, not a speech boundary.
    # Qwen needs an additional aligner; Whisper timestamps are not requested.
    return {"status": "unavailable", "unit": "seconds", "scope": "whole-input-duration-only", "durationBasis": "decoded-samples/sample-rate", "segmentTimestamps": False, "wordTimestamps": False, "accuracy": "not-measured", "reason": "forced-aligner-not-configured" if model_id == ASR_ID else "timestamp-output-not-enabled"}


# The mean log probability of what was written, below which it is a guess (Whisper's own measure of a failed stretch).
HEARD_SURE = -1.0
HEARD_MOST = 120


def listen_by_stretch(stretches, seconds, language, hear, emit):
    """A song's words, stretch by stretch, so that they come with about when they are sung.
    hear(pair, language or None) -> {"from", "text", "language", "sure"?}. Returns the pieces and the language of the whole."""
    if not isinstance(stretches, list) or not 1 <= len(stretches) <= 400 or not all(isinstance(pair, list) and len(pair) == 2 and all(type(at) in (int, float) for at in pair) and 0 <= pair[0] < pair[1] <= pair[0] + 60 and pair[0] < seconds for pair in stretches):
        raise ValueError("Choose up to 400 stretches of the recording, each up to 60 seconds long.")
    pieces = []
    for index, pair in enumerate(stretches):
        pieces.append(hear(pair, None if language == "Auto" else language))
        emit({"phase": "transcribing", "message": "Transcribing audio", "progress": 0.3 + 0.65 * (index + 1) / len(stretches)})
    # A few words alone are easily taken for another language: such a stretch is heard once more in the language of the
    # whole. English stays, for songs of other languages have lines of it, when it is the surer of the two; where the ear
    # does not say how sure it is, unless it is only a moment.
    if language == "Auto":
        sung = Counter()
        for piece, pair in zip(pieces, stretches):
            sung[piece["language"]] += pair[1] - pair[0] if piece["text"] else 0
        whole = sung.most_common(1)[0][0]
        if whole in ASR_LANGUAGES:
            def again(piece, pair):
                if piece["language"] == whole or not piece["text"]:
                    return piece
                if "sure" not in piece:
                    return piece if piece["language"] == "English" and pair[1] - pair[0] >= 2 else hear(pair, whole)
                other = hear(pair, whole)
                return piece if piece["language"] == "English" and piece["sure"] > other["sure"] else other
            pieces = [again(piece, pair) for piece, pair in zip(pieces, stretches)]
            language = whole
    # What it guessed at (a held note, a breath) is not written down as words.
    return [{**piece, "text": ""} if piece.get("sure", 0) < HEARD_SURE else piece for piece in pieces], language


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
    # Asked for in stretches: given ones, or `every` so many seconds.
    every, stretches = payload.get("every"), payload.get("stretches")
    if every is not None or stretches is not None:
        if stretches is None:
            if type(every) not in (int, float) or not 5 <= every <= 60:
                raise ValueError("Choose stretches of 5 to 60 seconds.")
            stretches = [[start * every, (start + 1) * every] for start in range(max(1, math.ceil((seconds - 0.5) / every)))]

        def hear(pair, spoken):
            with torch.inference_mode():
                heard = model.transcribe(audio=(waveform[int(pair[0] * rate):int(pair[1] * rate)], rate), language=spoken)[0]
            return {"from": round(pair[0], 2), "text": heard.text.strip(), "language": str(heard.language or "")}

        pieces, language = listen_by_stretch(stretches, seconds, language, hear, emit)
        return {"text": " ".join(piece["text"] for piece in pieces).strip(), "pieces": pieces, "language": language, "duration": seconds, "modelId": ASR_ID, "device": device, "hardware": _hardware(torch, device), "timing": transcription_timing(ASR_ID)}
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
    if payload.get("stretches") is not None:
        from transformers.models.whisper.tokenization_whisper import LANGUAGES

        def hear(pair, spoken):
            features = processor.feature_extractor(waveform[int(pair[0] * rate):int(pair[1] * rate)], sampling_rate=rate, return_tensors="pt").input_features.to(device, dtype=dtype)
            with torch.inference_mode():
                if spoken is None:
                    identifier = int(model.detect_language(input_features=features)[0])
                    code = next(key for key, value in model.generation_config.lang_to_id.items() if value == identifier).removeprefix("<|").removesuffix("|>")
                    name = LANGUAGES[code]
                else:
                    name = "tagalog" if spoken == "Filipino" else spoken.lower()
                tokens = model.generate(input_features=features, task="transcribe", language=name, max_new_tokens=HEARD_MOST)
                # How sure it is of the words; one that never came to an end went round in a circle ("ooh, ooh, ooh").
                end = processor.tokenizer.eos_token_id
                words = [token for token in tokens[0].tolist() if token < end]
                body = torch.tensor(words + [end], device=device)
                prompt = torch.tensor([model.config.decoder_start_token_id] + [token for _, token in processor.get_decoder_prompt_ids(language=name, task="transcribe")], device=device)
                chance = torch.log_softmax(model(input_features=features, decoder_input_ids=torch.cat([prompt, body])[None, :-1]).logits[0].float(), dim=-1)[len(prompt) - 1:]
                sure = float(chance.gather(1, body[:, None]).mean()) if len(words) < HEARD_MOST - 1 else -99.0
            return {"from": round(pair[0], 2), "text": processor.batch_decode(tokens, skip_special_tokens=True)[0].strip(), "language": "Filipino" if name == "tagalog" else name.capitalize(), "sure": round(sure, 3)}

        emit({"phase": "transcribing", "message": "Transcribing audio with Whisper", "progress": 0.3})
        pieces, language = listen_by_stretch(payload["stretches"], seconds, language, hear, emit)
        return {"text": " ".join(piece["text"] for piece in pieces).strip(), "pieces": pieces, "language": language, "duration": seconds, "modelId": WHISPER_ID, "device": device, "hardware": _hardware(torch, device), "timing": transcription_timing(WHISPER_ID)}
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
    parser.add_argument("--request")
    args = parser.parse_args()
    protocol = sys.stdout
    def emit(value):
        protocol.write(json.dumps(value, ensure_ascii=False) + "\n")
        protocol.flush()
    # Package banners must not corrupt the parent's JSONL progress stream.
    with contextlib.redirect_stdout(sys.stderr):
        if not args.request:
            return serve(emit)
        payload = json.loads(Path(args.request).read_text("utf-8"))
        started = time.monotonic()
        if payload.get("operation") == "asr":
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
