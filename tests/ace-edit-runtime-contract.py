"""CPU-only contracts: no model weights, sampling, inference, GPU or HTTP."""

import importlib.util
import json
import os
from pathlib import Path
import sys
import types
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
RESOURCE = ROOT / "resources" / "awiw-ace-edit-nodes"
COMFY = Path(os.environ.get("AWIW_TEST_COMFY_ROOT", ROOT / "runtimes" / "native" / "ComfyUI")).resolve()
sys.path.insert(0, str(COMFY))
sys.argv = [sys.argv[0], "--cpu"]

spec = importlib.util.spec_from_file_location("awiw_ace_edit_contract", RESOURCE / "__init__.py", submodule_search_locations=[str(RESOURCE)])
package = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = package
spec.loader.exec_module(package)
bridge = sys.modules[spec.name + ".bridge"]
import torch


class FakePatcher:
    def __init__(self):
        self.model_options = {}
        self.wrapper = None
    def is_dynamic(self):
        return False
    def set_model_unet_function_wrapper(self, wrapper):
        self.wrapper = wrapper


class Contracts(unittest.TestCase):
    def test_01_import_does_not_load_or_patch_native_ace(self):
        self.assertNotIn(spec.name + ".vendor.ryan.patches", sys.modules)
        self.assertEqual(len(package.NODE_CLASS_MAPPINGS), 3)
        for node in package.NODE_CLASS_MAPPINGS.values():
            self.assertIn(bridge.PROFILE, node.DESCRIPTION)

    def test_02_actual_upstream_guider_extends_context_and_injects_native_masks(self):
        source = torch.randn(1, 64, 250)
        patcher = FakePatcher()
        guider, result = bridge.AWIWACEStep15EditBridge().prepare(patcher, [], [], {"samples": source}, 1, 5, 8, 15)
        self.assertEqual(tuple(result["samples"].shape), (1, 64, 375))
        self.assertTrue(torch.equal(result["samples"][..., :250], source))
        self.assertTrue(torch.equal(guider.chunk_masks[..., :200], torch.zeros_like(source[..., :200])))
        self.assertTrue(torch.equal(guider.chunk_masks[..., 200:], torch.ones_like(guider.chunk_masks[..., 200:])))
        # Upstream puts trained silence (not zeros) into the generated source context.
        self.assertGreater(torch.count_nonzero(guider.src_latents[..., 200:]).item(), 0)
        guider._apply_model_wrapper()
        captured = {}
        def apply_model(x, timestep, **kwargs):
            captured.update(kwargs)
            return x
        patcher.wrapper(apply_model, {"input": result["samples"], "timestep": torch.tensor([1.0]), "c": {}})
        self.assertTrue(torch.equal(captured["src_latents"], guider.src_latents))
        self.assertTrue(torch.equal(captured["chunk_masks"], guider.chunk_masks))
        self.assertEqual(captured["is_covers"].item(), 0)

    def test_03_patched_forward_keeps_source_context_instead_of_cover_hints(self):
        from comfy.ldm.ace.ace_step15 import AceStepConditionGenerationModel
        from awiw_ace_edit_contract.vendor.ryan.patches import _create_patched_ace_step15_forward
        from awiw_ace_edit_contract.vendor.ryan import patches
        source = torch.randn(1, 64, 50)
        mask = torch.zeros_like(source)
        captured = {}
        fake = types.SimpleNamespace()
        fake.encoder = lambda *args: (torch.zeros(1, 1, 2), None)
        fake.tokenizer = types.SimpleNamespace(tokenize=lambda reference: (torch.full_like(reference, 123.0), None))
        fake.detokenizer = lambda hints: hints
        fake.prepare_condition = types.MethodType(AceStepConditionGenerationModel.prepare_condition, fake)
        def decode(**kwargs):
            captured.update(kwargs)
            return kwargs["hidden_states"]
        fake.decoder = decode
        forward = _create_patched_ace_step15_forward(lambda *args: None)
        output = forward(fake, source, torch.ones(1), torch.zeros(1, 1, 2), lyric_embed=torch.zeros(1, 1, 2), refer_audio=source, src_latents=source, chunk_masks=mask, is_covers=torch.zeros(1, dtype=torch.long))
        context = captured["context_latents"]
        self.assertTrue(torch.equal(context[..., :64], source.movedim(-1, -2)))
        self.assertTrue(torch.equal(context[..., 64:], mask.movedim(-1, -2)))
        self.assertEqual(tuple(output.shape), tuple(source.shape))

    def test_04_repaint_task_prompt_disables_lm_codes(self):
        class FakeClip:
            def tokenize(self, text, **kwargs):
                self.arguments = kwargs
                return {"lm_metadata": {"generate_audio_codes": True}, "task_type": kwargs["task_type"]}
            def encode_from_tokens_scheduled(self, tokens):
                self.tokens = tokens
                return [[torch.zeros(1), {}]]
        clip = FakeClip()
        bridge.AWIWACEStep15RepaintTextEncode().encode(clip, "style", "lyrics", 7, 120, 15, "4", "ko", "C major", 2, .85, .9, 0, 0)
        self.assertEqual(clip.arguments["task_type"], "repaint")
        self.assertFalse(clip.arguments["generate_audio_codes"])
        self.assertFalse(clip.tokens["lm_metadata"]["generate_audio_codes"])

    def test_05_official_splice_preserves_outside_and_keeps_generated_tail(self):
        rate = 100
        source = torch.arange(1000, dtype=torch.float32).reshape(1, 1, -1) / 2000
        generated = torch.full((1, 1, 1500), -.25)
        result = bridge.AWIWACEStep15SpliceAudio().splice({"waveform": source, "sample_rate": rate}, {"waveform": generated, "sample_rate": rate}, 8, 15, 0, 15)[0]["waveform"]
        self.assertTrue(torch.equal(result[..., :800], source[..., :800]))
        self.assertTrue(torch.equal(result[..., 800:], generated[..., 800:]))
        self.assertEqual(result.shape[-1], 1500)

    def test_06_middle_splice_preserves_both_original_sides(self):
        source = torch.randn(1, 2, 1000)
        generated = torch.randn(1, 2, 1000)
        result = bridge.AWIWACEStep15SpliceAudio().splice({"waveform": source, "sample_rate": 100}, {"waveform": generated, "sample_rate": 100}, 3, 6, 0, 10)[0]["waveform"]
        self.assertTrue(torch.equal(result[..., :300], source[..., :300]))
        self.assertTrue(torch.equal(result[..., 300:600], generated[..., 300:600]))
        self.assertTrue(torch.equal(result[..., 600:], source[..., 600:]))

    def test_07_no_hidden_crossfade_missing_music_or_degenerate_interval(self):
        audio = {"waveform": torch.zeros(1, 2, 1000), "sample_rate": 100}
        splice = bridge.AWIWACEStep15SpliceAudio()
        with self.assertRaises(ValueError): splice.splice(audio, audio, 2, 3, .01, 10)
        with self.assertRaises(ValueError): splice.splice(audio, audio, 2, 3, 0, 15)
        with self.assertRaises(ValueError): splice.splice(audio, audio, 3, 3, 0, 10)

    def test_08_calibration_stays_outside_model_assets_and_sources_match_pins(self):
        from awiw_ace_edit_contract.vendor.ryan.ace_step_utils import get_silence_latent_path
        self.assertEqual(Path(get_silence_latent_path()), RESOURCE / "data" / "silence_latent.pt")
        import hashlib
        provenance = json.loads((RESOURCE / "provenance.json").read_text())
        for item in provenance["files"]:
            data = (RESOURCE / item["path"]).read_bytes()
            self.assertEqual(hashlib.sha256(data).hexdigest(), item["sha256"])
        calibration = provenance["calibration"]
        data = (RESOURCE / "data" / calibration["name"]).read_bytes()
        self.assertEqual(hashlib.sha256(data).hexdigest(), calibration["sha256"])

    def test_09_pinned_task_tokenizer_preserves_normal_text_generation(self):
        from awiw_ace_edit_contract.vendor.ryan.patches import _create_patched_tokenizer
        original = {"lm_metadata": {"generate_audio_codes": True}, "original": "retained"}
        tokenizer = types.SimpleNamespace()
        wrapped = _create_patched_tokenizer(lambda *args, **kwargs: original.copy())
        result = wrapped(tokenizer, "ordinary music", task_type="text2music")
        self.assertTrue(result["lm_metadata"]["generate_audio_codes"])
        self.assertEqual(result["original"], "retained")

    def test_10_pinned_task_tokenizer_uses_official_repaint_instruction(self):
        from awiw_ace_edit_contract.vendor.ryan.patches import _create_patched_tokenizer
        prompts = []
        class Encoder:
            def tokenize_with_weights(self, text, *args, **kwargs):
                prompts.append(text)
                return text
        tokenizer = types.SimpleNamespace(qwen3_06b=Encoder())
        wrapped = _create_patched_tokenizer(lambda *args, **kwargs: {"lm_metadata": {"generate_audio_codes": False}})
        result = wrapped(tokenizer, "new outro", task_type="repaint", lyrics="[Outro]", language="ko", bpm=120, duration=15, keyscale="C major", timesignature=4)
        self.assertEqual(result["task_type"], "repaint")
        self.assertIn("Repaint the mask area based on the given conditions:", result["qwen3_06b"])

    def test_11_schema_marker_disappears_for_missing_or_corrupt_calibration(self):
        node = bridge.AWIWACEStep15EditBridge
        with mock.patch.object(bridge, "CALIBRATION_PATH", RESOURCE / "data" / "missing-internal-fixture.pt"):
            node.INPUT_TYPES()
            self.assertNotIn(bridge.PROFILE, node.DESCRIPTION)
            self.assertIn("missing", node.DESCRIPTION)
        with mock.patch.object(Path, "read_bytes", return_value=b"corrupt"):
            node.INPUT_TYPES()
            self.assertNotIn(bridge.PROFILE, node.DESCRIPTION)
            self.assertIn("hash", node.DESCRIPTION)
        node.INPUT_TYPES()
        self.assertIn(bridge.PROFILE, node.DESCRIPTION)

    def test_12_schema_and_cached_execution_reject_missing_dependency(self):
        node = bridge.AWIWACEStep15SpliceAudio
        audio = {"waveform": torch.zeros(1, 2, 1000), "sample_rate": 100}
        with mock.patch.object(bridge, "import_module", side_effect=ImportError("missing dependency")):
            node.INPUT_TYPES()
            self.assertNotIn(bridge.PROFILE, node.DESCRIPTION)
            with self.assertRaises(RuntimeError): node().splice(audio, audio, 2, 4, 0, 10)
        node.INPUT_TYPES()
        self.assertIn(bridge.PROFILE, node.DESCRIPTION)


if __name__ == "__main__":
    unittest.main(argv=[sys.argv[0]], verbosity=2)
