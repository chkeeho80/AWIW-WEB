"""Speech dependencies are imported only in this short-lived worker."""

import argparse
import contextlib
import json
import random
import sys
from pathlib import Path

try:
    from .contract import MAX_SECONDS, SAMPLE_RATE, model_complete, validate_script
except ImportError:
    from contract import MAX_SECONDS, SAMPLE_RATE, model_complete, validate_script


def synthesize(payload, output, emit, *, tts_factory=None):
    script = validate_script(json.dumps(payload["script"], ensure_ascii=False), payload["language"], payload["seed"])
    model_path = Path(payload["model_path"])
    if not model_path.is_absolute() or not model_complete(model_path):
        raise ValueError("The worker requires a complete local 1.7B CustomVoice model.")
    # Libraries sometimes print startup banners. Keep stdout a JSON-only stream.
    with contextlib.redirect_stdout(sys.stderr):
        import numpy as np
        import torch
        if tts_factory is None:
            from qwen_tts import Qwen3TTSModel
            tts_factory = Qwen3TTSModel
        random.seed(payload["seed"])
        np.random.seed(payload["seed"] % 2**32)
        torch.manual_seed(payload["seed"])
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(payload["seed"])
        emit({"event": "loading", "completed": 0, "total": len(script["lines"])})
        device = "cuda:0" if torch.cuda.is_available() else "cpu"
        model = tts_factory.from_pretrained(str(model_path), local_files_only=True, device_map=device, dtype=torch.bfloat16, attn_implementation="sdpa")
        cast = {role["id"]: role for role in script["cast"]}
        segments, samples_count = [], 0
        reserved_pauses = sum(round(line["pause"] * SAMPLE_RATE) for line in script["lines"])
        with torch.inference_mode():
            for index, line in enumerate(script["lines"]):
                role = cast[line["castId"]]
                remaining = MAX_SECONDS - (samples_count + reserved_pauses) / SAMPLE_RATE
                token_limit = min(8192, int(remaining * 12.5))
                if token_limit < 2:
                    raise ValueError("Radio dialogue exceeds the 600-second limit. Shorten the script.")
                # Only dialogue is spoken. Notes, display names and role labels
                # never enter the speech text or the delivery instruction.
                instruct = "\n".join(value for value in (role["instruct"], line.get("instruct", "")) if value)
                waveforms, rate = model.generate_custom_voice(text=line["text"], speaker=role["speaker"], language=payload["language"], instruct=instruct, non_streaming_mode=True, max_new_tokens=token_limit)
                if rate != SAMPLE_RATE or not isinstance(waveforms, list) or len(waveforms) != 1:
                    raise ValueError("CustomVoice returned unsupported audio.")
                waveform = np.asarray(waveforms[0], dtype=np.float32)
                if waveform.ndim != 1 or not waveform.size or not np.isfinite(waveform).all():
                    raise ValueError("CustomVoice returned empty or invalid mono audio.")
                if waveform.size / SAMPLE_RATE >= token_limit / 12.5 - 0.16:
                    raise ValueError("A dialogue line reached its audio token limit. Shorten that line or script; the app will not silently save cut-off speech.")
                pause_samples = round(line["pause"] * SAMPLE_RATE)
                reserved_pauses -= pause_samples
                samples_count += waveform.size + pause_samples
                if samples_count + reserved_pauses > MAX_SECONDS * SAMPLE_RATE:
                    raise ValueError("Radio dialogue exceeds the 600-second limit. Shorten the script.")
                segments.append(waveform)
                if pause_samples:
                    segments.append(np.zeros(pause_samples, dtype=np.float32))
                emit({"event": "line", "completed": index+1, "total": len(script["lines"]), "line_id": line["id"], "cast_id": role["id"]})
        combined = np.concatenate(segments).astype(np.float32, copy=False)
        # Save only after the entire script succeeds. The parent owns temp cleanup.
        np.save(output, combined, allow_pickle=False)
        emit({"event": "complete", "sample_rate": SAMPLE_RATE, "samples": int(combined.size)})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--request", required=True)
    parser.add_argument("--output", required=True)
    args = parser.parse_args()
    payload = json.loads(Path(args.request).read_text(encoding="utf-8"))
    protocol = sys.stdout
    def emit(message):
        protocol.write(json.dumps(message, ensure_ascii=False) + "\n")
        protocol.flush()
    synthesize(payload, Path(args.output), emit)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr, flush=True)
        raise SystemExit(1)
