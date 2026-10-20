import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from contract import ASR_LANGUAGES, COSY_ID, TTS_SMALL_ID, audio_duration, cosy_request, model_complete, reference_duration, transcription_duration, tts_request
from worker import _device
import worker


class VoiceContractTests(unittest.TestCase):
    def test_tts_preserves_spoken_text_separate_from_direction(self):
        request = tts_request({"text": "안녕하세요. 오늘도 반가워요.", "instruction": "차분하게", "language": "Korean", "voice": "sohee", "seed": 17})
        self.assertEqual(request["text"], "안녕하세요. 오늘도 반가워요.")
        self.assertEqual(request["instruction"], "차분하게")

    def test_rejects_unbounded_or_unsupported_tts_input(self):
        for changes in ({"text": ""}, {"text": "가" * 3001}, {"seed": True}, {"seed": -1}, {"voice": "unknown"}, {"language": "invented"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                tts_request({"text": "안녕", **changes})

    def test_duration_bound_is_not_silent_truncation(self):
        self.assertEqual(audio_duration(600 * 16000, 16000), 600)
        for frames, rate in ((600 * 16000 + 1, 16000), (0, 16000), (1, 0)):
            with self.assertRaises(ValueError):
                audio_duration(frames, rate)

    def test_partial_model_is_never_ready(self):
        with tempfile.TemporaryDirectory() as directory:
            (Path(directory) / "config.json").write_text('{"model_type":"qwen3_asr"}', encoding="utf-8")
            (Path(directory) / "model.safetensors").write_text('version https://git-lfs.github.com/spec/v1', encoding="utf-8")
            self.assertFalse(model_complete(directory, "asr"))
            self.assertFalse(model_complete(directory, "tts"))

    def test_auto_and_korean_are_available_for_asr(self):
        self.assertIn("Auto", ASR_LANGUAGES)
        self.assertIn("Korean", ASR_LANGUAGES)

    def test_cpu_fallback_does_not_require_cuda(self):
        class FakeTorch:
            float32 = "float32"
            float16 = "float16"
            bfloat16 = "bfloat16"
            class cuda:
                @staticmethod
                def is_available():
                    return False
        self.assertEqual(_device(FakeTorch), ("cpu", "float32"))
        self.assertEqual(_device(FakeTorch, "cpu"), ("cpu", "float32"))

    def test_small_qwen_keeps_preset_and_rejects_unsupported_direction(self):
        result = tts_request({"text": "안녕하세요", "modelId": TTS_SMALL_ID, "voice": "sohee"})
        self.assertEqual(result["modelId"], TTS_SMALL_ID)
        self.assertEqual(result["voice"], "sohee")
        with self.assertRaisesRegex(ValueError, "does not support"):
            tts_request({"text": "안녕하세요", "modelId": TTS_SMALL_ID, "instruction": "차분하게"})

    def test_cosy_requires_exact_reference_text_and_no_preset_or_direction(self):
        base = {"text": "새로운 문장", "modelId": COSY_ID, "referenceText": "참조 음성에 실제로 녹음된 문장", "language": "Korean"}
        self.assertEqual(cosy_request(base)["referenceText"], base["referenceText"])
        for changes in ({"referenceText": ""}, {"voice": "sohee"}, {"instruction": "차분하게"}, {"language": "Portuguese"}, {"seed": True}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                cosy_request({**base, **changes})

    def test_reference_bounds_reject_instead_of_truncate(self):
        self.assertEqual(reference_duration(3 * 24000, 24000, 1), 3)
        self.assertEqual(reference_duration(30 * 24000, 24000, 1), 30)
        for frames, rate, channels in ((71999, 24000, 1), (720001, 24000, 1), (3 * 16000, 16000, 1), (3 * 24000, 24000, 2)):
            with self.subTest(frames=frames, rate=rate, channels=channels), self.assertRaises(ValueError):
                reference_duration(frames, rate, channels)

    def test_automatic_reference_transcription_uses_reference_bounds_only(self):
        for seconds in (3, 10, 30):
            self.assertEqual(transcription_duration(seconds * 16000, 16000, "reference"), seconds)
        for frames in (47999, 480001, 600 * 16000):
            with self.subTest(frames=frames), self.assertRaisesRegex(ValueError, "3–30 seconds"):
                transcription_duration(frames, 16000, "reference")
        self.assertEqual(transcription_duration(600 * 16000, 16000), 600)
        self.assertEqual(transcription_duration(1 * 16000, 16000), 1)

    def test_both_asr_workers_reject_reference_header_before_audio_or_model_load(self):
        with tempfile.TemporaryDirectory() as directory:
            source = Path(directory) / "reference.wav"
            source.write_bytes(b"fixture, no decoder needed")
            payload = {"model_path": directory, "input_path": str(source), "purpose": "reference", "language": "Auto"}
            # Neither stub exposes decoding or model functions. A worker that
            # loads samples/models before checking the header would fail here.
            for infer in (worker.transcribe, worker.transcribe_whisper):
                for frames in (47999, 480001):
                    soundfile = SimpleNamespace(info=lambda _source: SimpleNamespace(frames=frames, samplerate=16000))
                    with self.subTest(engine=infer.__name__, frames=frames), patch.object(worker, "model_complete", return_value=True), patch.dict("sys.modules", {"numpy": SimpleNamespace(), "soundfile": soundfile}):
                        with self.assertRaisesRegex(ValueError, "3–30 seconds"):
                            infer(payload, lambda event: self.fail("No model progress before reference validation"))


if __name__ == "__main__":
    unittest.main()
