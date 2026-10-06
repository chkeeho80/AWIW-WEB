"""One isolated process per drama, with cancellation checked by ComfyUI."""

import json
import os
import queue
import subprocess
import tempfile
import threading
import time
from contextlib import contextmanager
from pathlib import Path

from .contract import LANGUAGES, MAX_SECONDS, SAMPLE_RATE, SETUP_PLACEHOLDER, installed_models, resolve_model, runtime_python, validate_script


def _stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)


@contextmanager
def _worker_directory(temp_root=None):
    temporary = tempfile.TemporaryDirectory(prefix="awiw-radio-", dir=temp_root)
    try:
        yield temporary.name
    finally:
        # A stopped Windows child can briefly leave its stderr file share-locked.
        # Retry only this worker's cleanup for at most one second; other failures
        # and a persistent lock stay visible to the caller.
        for attempt in range(21):
            try:
                temporary.cleanup()
                break
            except PermissionError as error:
                if getattr(error, "winerror", None) != 32 or attempt == 20:
                    raise
                time.sleep(0.05)


def run_worker(python, worker, payload, *, interrupt, progress=None, temp_root=None):
    """Return CPU samples after the child exits; never leave its model resident."""
    import numpy as np
    messages = queue.Queue()
    with _worker_directory(temp_root) as temporary:
        directory = Path(temporary)
        request, output, errors = directory / "request.json", directory / "audio.npy", directory / "stderr.log"
        request.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
        environment = {**os.environ, "HF_HUB_OFFLINE": "1", "TRANSFORMERS_OFFLINE": "1", "HF_HUB_DISABLE_TELEMETRY": "1", "PYTHONDONTWRITEBYTECODE": "1", "PYTHONUNBUFFERED": "1", "TOKENIZERS_PARALLELISM": "false"}
        process = None
        reader = None
        with errors.open("wb") as stderr:
            try:
                interrupt()
                process = subprocess.Popen([str(python), "-B", str(worker), "--request", str(request), "--output", str(output)], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=stderr, env=environment, shell=False, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
                def read_messages():
                    try:
                        while line := process.stdout.readline(65537):
                            if len(line) > 65536:
                                messages.put(ValueError("Radio worker returned an oversized progress message."))
                                return
                            try:
                                message = json.loads(line)
                                if not isinstance(message, dict):
                                    raise ValueError("Radio progress must be an object.")
                                messages.put(message)
                            except (ValueError, UnicodeError) as error:
                                messages.put(ValueError("Radio worker returned invalid progress data."))
                                return
                    finally:
                        messages.put(None)
                reader = threading.Thread(target=read_messages, name="awiw-radio-progress", daemon=True)
                reader.start()
                finished, reader_done = False, False
                while process.poll() is None or not reader_done:
                    interrupt()
                    try:
                        message = messages.get(timeout=0.1)
                    except queue.Empty:
                        continue
                    if message is None:
                        reader_done = True
                    elif isinstance(message, Exception):
                        raise message
                    elif message.get("event") == "complete":
                        if message.get("sample_rate") != SAMPLE_RATE:
                            raise ValueError("Radio worker returned an unsupported sample rate.")
                        finished = True
                    elif message.get("event") in {"loading", "line"}:
                        if progress:
                            progress(message)
                    else:
                        raise ValueError("Radio worker returned an unknown progress event.")
                if process.returncode != 0 or not finished:
                    stderr.flush()
                    with errors.open("rb") as stream:
                        stream.seek(max(0, errors.stat().st_size - 4000))
                        detail = stream.read().decode("utf-8", errors="replace").strip()
                    raise RuntimeError("Radio speech failed. " + (detail or "The worker did not finish the audio."))
                if not output.is_file() or output.stat().st_size > SAMPLE_RATE * MAX_SECONDS * 4 + 65536:
                    raise ValueError("Radio worker output exceeds the supported audio limit.")
                samples = np.load(output, allow_pickle=False)
                if samples.ndim != 1 or not 0 < samples.size <= SAMPLE_RATE * MAX_SECONDS or samples.dtype != np.float32 or not np.isfinite(samples).all():
                    raise ValueError("Radio worker output must be finite mono float32 audio within 600 seconds.")
                return samples.copy(), SAMPLE_RATE
            finally:
                if process is not None:
                    _stop(process)
                    if reader is not None:
                        reader.join(timeout=5)
                    if process.stdout is not None:
                        process.stdout.close()


def create_speech_node(io):
    class AWIWRadioSpeech(io.ComfyNode):
        @classmethod
        def define_schema(cls):
            import folder_paths
            names = list(installed_models(folder_paths)) or [SETUP_PLACEHOLDER]
            return io.Schema(node_id="AWIWRadioSpeech", display_name="AWIW Radio Speech", category="Anythingwhatiwant/Audio/Radio", description="Generate a local cast reading in one isolated Qwen3-TTS worker. Models are released when the drama finishes.", inputs=[
                io.Combo.Input("model", options=names, default=names[0]),
                io.Combo.Input("language", options=list(LANGUAGES), default="Korean"),
                io.String.Input("script_json", default='{"cast":[],"lines":[]}', multiline=True, dynamic_prompts=False),
                io.Int.Input("seed", default=0, min=0, max=2**63-1, control_after_generate=True),
            ], outputs=[io.Audio.Output()])

        @classmethod
        def execute(cls, model, language, script_json, seed):
            import folder_paths
            import torch
            from comfy import model_management
            from comfy.utils import ProgressBar
            script = validate_script(script_json, language, seed)
            path = resolve_model(model, folder_paths)
            # The external worker has its own CUDA allocator, outside Comfy's
            # model cache. The serial native queue makes this boundary safe.
            if torch.cuda.is_available():
                model_management.throw_exception_if_processing_interrupted()
                model_management.unload_all_models()
                model_management.soft_empty_cache()
            progress = ProgressBar(len(script["lines"]))
            def update(message):
                value = message.get("completed", 0)
                if type(value) is not int or not 0 <= value <= len(script["lines"]):
                    raise ValueError("Radio worker returned invalid line progress.")
                progress.update_absolute(value)
            samples, rate = run_worker(runtime_python(folder_paths.base_path), Path(__file__).with_name("worker.py"), {"model_path": str(path), "language": language, "seed": seed, "script": script}, interrupt=model_management.throw_exception_if_processing_interrupted, progress=update)
            return io.NodeOutput({"waveform": torch.from_numpy(samples).unsqueeze(0).unsqueeze(0), "sample_rate": rate})
    return AWIWRadioSpeech
