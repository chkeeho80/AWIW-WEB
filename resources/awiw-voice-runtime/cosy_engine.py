"""Pinned official CosyVoice3 inference with isolated, documented I/O adapters.

No downloads, training objects, model changes, or experiment-folder imports.
The parent supplies only app-managed source and a private decoded reference WAV.
"""

from pathlib import Path

SOURCE_COMMIT = "074ca6dc9e80a2f424f1f74b48bdd7d3fea531cc"
MATCHA_COMMIT = "dd9105b34bf2be2230f4aa1e4769fb586a3c824e"


class CosyEngine:
    def __init__(self, config):
        self.config = config
        self.model = None

    def load(self):
        import io
        import os
        import sys
        import time
        source = Path(self.config["source_path"])
        folder = Path(self.config["model_path"])
        reference = Path(self.config["reference_path"])
        if not all(path.is_absolute() for path in (source, folder, reference)) or not source.is_dir() or not folder.is_dir() or not reference.is_file():
            raise ValueError("Use a complete app-managed CosyVoice runtime, model, and local reference.")
        os.environ.pop("onnx_path", None)  # optional training extractor
        sys.path.insert(0, str(source))
        sys.path.insert(0, str(source / "third_party/Matcha-TTS"))
        import torch
        import torchaudio
        import soundfile as sf
        import onnxruntime as ort
        import yaml
        from cosyvoice.cli import cosyvoice as implementation
        from cosyvoice.cli import frontend

        # Torchaudio 2.11's load() requires TorchCodec, even for WAV. Keep the
        # official mono averaging and resampling; replace only the WAV decoder.
        def load_reference(wav, target_sr, min_sr=16000):
            samples, rate = sf.read(str(wav), dtype="float32", always_2d=True)
            speech = torch.from_numpy(samples.T.copy()).mean(dim=0, keepdim=True)
            if rate != target_sr:
                if rate < min_sr:
                    raise ValueError("Reference sample rate must be at least 16 kHz.")
                speech = torchaudio.transforms.Resample(orig_freq=rate, new_freq=target_sr)(speech)
            return speech
        frontend.load_wav = load_reference

        # The released YAML also instantiates unused training GANs and data
        # processors. Omit those objects before import while preserving every
        # inference LLM/flow/HiFT parameter and primitive setting.
        original_loader = implementation.load_hyperpyyaml
        inference_keys = {"llm", "flow", "hift", "get_tokenizer", "feat_extractor"}
        skipped = []
        def inference_loader(stream, overrides=None, **kwargs):
            content = stream.read() if hasattr(stream, "read") else stream
            tree = yaml.compose(content)
            unused = {key.value for key, node in tree.value if isinstance(node, (yaml.MappingNode, yaml.SequenceNode)) and key.value not in inference_keys and not key.value.startswith("__set_seed")}
            unused |= {"mel_spec_transform1", "hifigan", "parquet_opener", "tokenize", "filter", "resample", "truncate", "compute_fbank", "compute_f0", "parse_embedding", "shuffle", "sort", "batch", "padding", "data_pipeline", "data_pipeline_gan", "train_conf", "train_conf_gan"}
            skipped[:] = sorted(unused)
            return original_loader(io.StringIO(content), overrides={**{key: None for key in unused}, **(overrides or {})}, **kwargs)
        implementation.load_hyperpyyaml = inference_loader
        use_cuda = self.config.get("device", "auto") != "cpu" and torch.cuda.is_available()
        started = time.monotonic()
        try:
            self.model = implementation.AutoModel(model_dir=str(folder), load_trt=False, load_vllm=False, fp16=use_cuda)
        finally:
            implementation.load_hyperpyyaml = original_loader
        self.voice_id = "awiw-local-reference"
        prompt = "You are a helpful assistant.<|endofprompt|>" + self.config["referenceText"]
        if not self.model.add_zero_shot_spk(prompt, str(reference), self.voice_id):
            raise ValueError("CosyVoice could not prepare the reference voice.")
        return {"device": "cuda:0" if use_cuda else "cpu", "sourceCommit": SOURCE_COMMIT, "matchaCommit": MATCHA_COMMIT, "loadSeconds": time.monotonic() - started, "autocast": "float16" if use_cuda else "disabled", "parameterDtypes": {name: sorted({str(parameter.dtype) for parameter in getattr(self.model.model, name).parameters()}) for name in ("llm", "flow", "hift")}, "onnxProviders": {"available": ort.get_available_providers(), "speaker": self.model.frontend.campplus_session.get_providers(), "speechTokenizer": self.model.frontend.speech_tokenizer_session.get_providers()}, "textFrontend": False, "skippedTrainingYamlKeys": skipped}

    def synthesize(self, text):
        import numpy as np
        import torch
        segments = []
        with torch.inference_mode():
            for result in self.model.inference_zero_shot(text, "", "", zero_shot_spk_id=self.voice_id, stream=False, speed=1.0, text_frontend=False):
                segments.append(result["tts_speech"].detach().float().cpu().numpy().reshape(-1))
        if not segments:
            raise ValueError("CosyVoice returned no audio.")
        waveform = np.concatenate(segments).astype(np.float32, copy=False)
        if waveform.ndim != 1 or not waveform.size or not np.isfinite(waveform).all():
            raise ValueError("CosyVoice returned invalid audio.")
        return waveform, int(self.model.sample_rate)
