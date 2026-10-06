"""Sampler preview policy and native callback forwarding, without a GPU."""

import importlib.util
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest import TestCase, main
from unittest.mock import Mock, patch

sys.dont_write_bytecode = True
PACK = Path(__file__).resolve().parents[1] / "resources/awiw-comfy-nodes"
sys.path.insert(0, str(PACK))
SPEC = importlib.util.spec_from_file_location(
    "awiw_sampler_preview_fixture", PACK / "features/SamplerStudio/__init__.py"
)
SAMPLER = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = SAMPLER
SPEC.loader.exec_module(SAMPLER)


class SamplerPreviewPolicyTests(TestCase):
    def setUp(self):
        self.updates = []
        self.factors = [[0.1, 0.2, 0.3]]
        self.bias = [0.01, 0.02, 0.03]
        self.reshape = lambda value: value
        self.model = SimpleNamespace(model=SimpleNamespace(latent_format=SimpleNamespace(
            latent_rgb_factors=self.factors, latent_rgb_factors_bias=self.bias,
            latent_rgb_factors_reshape=self.reshape,
        )))
        self.x0 = SimpleNamespace(is_nested=False)
        self.preview_tuple = ("JPEG", object(), 512)
        self.mode = SimpleNamespace(value="none")
        self.preview = ModuleType("latent_preview")
        self.preview.args = SimpleNamespace(preview_method=self.mode)
        self.decoder = Mock(return_value=self.preview_tuple)
        self.preview.Latent2RGBPreviewer = Mock(return_value=SimpleNamespace(
            decode_latent_to_preview_image=self.decoder,
        ))
        self.utils = ModuleType("comfy.utils")
        self.utils.PROGRESS_BAR_ENABLED = True

        def progress_bar(total):
            return SimpleNamespace(update_absolute=lambda *args: self.updates.append(args))

        self.utils.ProgressBar = Mock(side_effect=progress_bar)

        def native_callback(_model, steps):
            progress = self.utils.ProgressBar(steps)
            return lambda step, _x0, _x, total: progress.update_absolute(step + 1, total, None)

        self.preview.prepare_callback = Mock(side_effect=native_callback)
        self.sample = ModuleType("comfy.sample")
        self.sample.fix_empty_latent_channels = Mock(side_effect=lambda _model, latent, *_ratios: latent)
        self.noise = object()
        self.sample.prepare_noise = Mock(return_value=self.noise)
        self.samples = object()

        def sample(*_args, **kwargs):
            kwargs["callback"](0, self.x0, object(), 8)
            return self.samples

        self.sample.sample = Mock(side_effect=sample)
        self.comfy = ModuleType("comfy")
        self.comfy.sample = self.sample
        self.comfy.utils = self.utils
        modules = {"comfy": self.comfy, "comfy.sample": self.sample,
                   "comfy.utils": self.utils, "latent_preview": self.preview,
                   "torch": ModuleType("torch")}
        self.modules = patch.dict(sys.modules, modules)
        self.modules.start()
        self.addCleanup(self.modules.stop)
        self.argv = patch.object(sys, "argv", ["main.py"])
        self.argv.start()
        self.addCleanup(self.argv.stop)

    def execute(self, preview_enabled=True):
        latent = {"samples": object(), "batch_index": [3], "noise_mask": object(),
                  "downscale_ratio_spacial": 8, "downscale_ratio_temporal": 4,
                  "keep": "metadata"}
        settings = {"steps": 8, "cfg": 1.25, "sampler_name": "euler",
                    "scheduler": "simple", "denoise": 0.75}
        result = SAMPLER._native_ksampler(
            self.model, ["positive"], ["negative"], latent, 2**53 + 1,
            settings, preview_enabled,
        )
        return latent, result

    def test_default_off_launch_emits_native_rgb_preview_without_changing_global_policy(self):
        self.execute()
        self.preview.Latent2RGBPreviewer.assert_called_once_with(self.factors, self.bias, self.reshape)
        self.decoder.assert_called_once_with("JPEG", self.x0)
        self.assertEqual(self.updates, [(1, 8, self.preview_tuple)])
        self.preview.prepare_callback.assert_not_called()
        self.assertIs(self.preview.args.preview_method, self.mode)

    def test_explicitly_disabled_launch_respects_both_cli_spellings(self):
        for arguments in (["main.py", "--preview-method", "none"],
                          ["main.py", "--preview-method=none"]):
            with self.subTest(arguments=arguments), patch.object(sys, "argv", arguments):
                self.updates.clear()
                self.execute()
                self.assertEqual(self.updates, [(1, 8, None)])
        self.assertEqual(self.preview.prepare_callback.call_count, 2)
        self.preview.Latent2RGBPreviewer.assert_not_called()

    def test_disabled_node_reports_progress_without_a_preview(self):
        self.execute(preview_enabled=False)
        self.assertEqual(self.updates, [(1, 8, None)])
        self.preview.prepare_callback.assert_not_called()
        self.preview.Latent2RGBPreviewer.assert_not_called()

    def test_native_enabled_methods_keep_their_own_callback(self):
        for method in ("auto", "latent2rgb", "taesd"):
            with self.subTest(method=method):
                self.preview.args.preview_method = SimpleNamespace(value=method)
                SAMPLER._sampler_preview_callback(self.model, 8)
        self.assertEqual(self.preview.prepare_callback.call_count, 3)
        self.preview.Latent2RGBPreviewer.assert_not_called()

    def test_nested_latent_uses_its_first_tensor_for_preview(self):
        first = object()
        self.x0 = SimpleNamespace(is_nested=True, tensors=[first, object()])
        self.execute()
        self.decoder.assert_called_once_with("JPEG", first)

    def test_missing_rgb_factors_uses_native_progress_without_preview(self):
        for latent_format in (SimpleNamespace(latent_rgb_factors=None), SimpleNamespace()):
            with self.subTest(latent_format=latent_format):
                self.model.model.latent_format = latent_format
                self.updates.clear()
                self.execute()
                self.assertEqual(self.updates, [(1, 8, None)])
        self.preview.Latent2RGBPreviewer.assert_not_called()

    def test_optional_native_rgb_parameters_may_be_absent(self):
        self.model.model.latent_format = SimpleNamespace(latent_rgb_factors=self.factors)
        self.execute()
        self.preview.Latent2RGBPreviewer.assert_called_once_with(self.factors, None, None)

    def test_preview_fallback_preserves_sampling_inputs_and_latent_metadata(self):
        latent, result = self.execute()
        arguments, keywords = self.sample.sample.call_args
        self.assertEqual(arguments, (self.model, self.noise, 8, 1.25, "euler", "simple",
                                     ["positive"], ["negative"], latent["samples"]))
        self.assertEqual(keywords["seed"], 2**53 + 1)
        self.assertEqual(keywords["denoise"], 0.75)
        self.assertIs(keywords["noise_mask"], latent["noise_mask"])
        self.sample.prepare_noise.assert_called_once_with(latent["samples"], 2**53 + 1, [3])
        self.assertIs(result["samples"], self.samples)
        self.assertEqual(result["keep"], "metadata")
        self.assertNotIn("downscale_ratio_spacial", result)
        self.assertNotIn("downscale_ratio_temporal", result)
        self.assertIn("downscale_ratio_spacial", latent)


if __name__ == "__main__":
    main()
