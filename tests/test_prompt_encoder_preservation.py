"""No-model regression checks for restored prompt conditioning."""

import importlib.util
from pathlib import Path
import unittest


MODULE = Path(__file__).resolve().parents[1] / "resources/awiw-comfy-nodes/features/PromptEncoder/__init__.py"
SPEC = importlib.util.spec_from_file_location("awiw_prompt_encoder_under_test", MODULE)
ENCODER = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(ENCODER)


class RecordingClip:
    def __init__(self):
        self.texts = []

    def tokenize(self, text):
        self.texts.append(text)
        return text

    def encode_from_tokens_scheduled(self, tokens):
        return {"encoded_text": tokens}


class PromptPreservationTests(unittest.TestCase):
    def test_disabled_lora_words_and_tags_never_reach_conditioning(self):
        clip = RecordingClip()
        positive = "  original prompt 한글\nwith whitespace  "
        payload = ENCODER._execute_prompt_encoder(
            clip, positive, "negative", "normal", lora_prompt="sidecar trigger, <lora:ink:0.75>",
            lora_prompt_enabled=False,
        )
        self.assertEqual(clip.texts, [positive, "negative"])
        self.assertEqual(payload["result"][0], {"encoded_text": positive})
        self.assertEqual(payload["result"][2:], (positive, "negative"))
        self.assertEqual(payload["ui"]["prompt_encoder_effective"][0]["lora_prompt"], "")

    def test_default_keeps_existing_workflow_lora_prompt_behavior(self):
        clip = RecordingClip()
        payload = ENCODER._execute_prompt_encoder(
            clip, "original", "negative", "normal", lora_prompt="trigger, <lora:ink:1>",
        )
        self.assertEqual(clip.texts[0], "original, trigger, <lora:ink:1>")
        self.assertTrue(payload["ui"]["prompt_encoder_effective"][0]["lora_prompt_enabled"])

    def test_external_positive_text_remains_authoritative_when_lora_prompt_is_disabled(self):
        clip = RecordingClip()
        payload = ENCODER._execute_prompt_encoder(
            clip, "local", "negative", "normal", positive_in="restored source", negative_in="source negative",
            lora_prompt="<lora:ink:1>", lora_prompt_enabled=False,
        )
        self.assertEqual(clip.texts, ["restored source", "source negative"])
        self.assertEqual(payload["result"][2:], ("restored source", "source negative"))

    def test_invalid_flag_is_rejected_before_tokenization(self):
        clip = RecordingClip()
        with self.assertRaises(ValueError):
            ENCODER._execute_prompt_encoder(clip, "", "", "normal", lora_prompt_enabled="false")
        self.assertEqual(clip.texts, [])


if __name__ == "__main__":
    unittest.main()
