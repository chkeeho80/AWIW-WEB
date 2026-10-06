"""Native checkpoint loading with replaced components; no weights or GPU."""

import importlib.util
import sys
from contextlib import ExitStack
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch

sys.dont_write_bytecode = True
PACK = Path(__file__).resolve().parents[1] / "resources/awiw-comfy-nodes"
sys.path.insert(0, str(PACK))
SPEC = importlib.util.spec_from_file_location(
    "awiw_model_loading_fixture", PACK / "features/ModelStudio/__init__.py"
)
MODEL_STUDIO = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = MODEL_STUDIO
SPEC.loader.exec_module(MODEL_STUDIO)


class NativeLoadingTests(TestCase):
    def setUp(self):
        self.patches = ExitStack()
        self.addCleanup(self.patches.close)
        self.calls = []
        # Native patcher identities must pass through without cloning, casting,
        # changing device or removing their disk-backed reload factories.
        self.model = SimpleNamespace(cached_patcher_init=("native-checkpoint",))
        self.embedded_clip = object()
        self.embedded_vae = object()
        self.external_clip = object()
        self.external_vae = object()
        self.secondary_model = object()

        def simple_checkpoint(name):
            self.calls.append(("simple", name))
            return self.model, self.embedded_clip, self.embedded_vae

        def native_checkpoint(path, *, output_clip=True, output_vae=True,
                              embedding_directory=None):
            self.calls.append(("native", path, output_clip, output_vae,
                               embedding_directory))
            return (self.model,
                    self.embedded_clip if output_clip else None,
                    self.embedded_vae if output_vae else None,
                    None)

        def clip(name, type="stable_diffusion", device="default"):
            self.calls.append(("clip", name, type, device))
            return (self.external_clip,)

        def dual_clip(name1, name2, type, device="default"):
            self.calls.append(("dual_clip", name1, name2, type, device))
            return (self.external_clip,)

        def vae(name):
            self.calls.append(("vae", name))
            return (self.external_vae,)

        def unet(name, dtype):
            self.calls.append(("unet", name, dtype))
            return (self.secondary_model if name == "secondary.safetensors"
                    else self.model,)

        self.nodes = SimpleNamespace(
            CheckpointLoaderSimple=lambda: SimpleNamespace(load_checkpoint=simple_checkpoint),
            CLIPLoader=lambda: SimpleNamespace(load_clip=clip),
            DualCLIPLoader=lambda: SimpleNamespace(load_clip=dual_clip),
            VAELoader=lambda: SimpleNamespace(load_vae=vae),
            UNETLoader=lambda: SimpleNamespace(load_unet=unet),
        )
        self.comfy = ModuleType("comfy")
        self.comfy.__path__ = []
        self.sd = ModuleType("comfy.sd")
        self.sd.load_checkpoint_guess_config = native_checkpoint
        self.comfy.sd = self.sd
        self.folders = ModuleType("folder_paths")

        def resolve(category, name):
            self.calls.append(("resolve", category, name))
            return "registered-extra-model-root/" + name

        def embeddings(category):
            self.calls.append(("folders", category))
            return ["registered-embeddings", "extra-embeddings"]

        self.folders.get_full_path_or_raise = resolve
        self.folders.get_folder_paths = embeddings
        self.patches.enter_context(patch.dict(sys.modules, {
            "nodes": self.nodes, "comfy": self.comfy, "comfy.sd": self.sd,
            "folder_paths": self.folders,
        }))

    def settings(self, **changes):
        return {
            "source_kind": "checkpoint",
            "checkpoint_name": "nested\\selected.safetensors",
            "diffusion_name": "official_int8_convrot.safetensors",
            "secondary_diffusion_name": "",
            "weight_dtype": "default",
            "clip_mode": "embedded", "clip_type": "stable_diffusion",
            "clip_name1": "encoder1.safetensors", "clip_name2": "encoder2.safetensors",
            "clip_device": "default", "vae_mode": "embedded",
            "vae_name": "external.safetensors", **changes,
        }

    def native_call(self):
        return next(call for call in self.calls if call[0] == "native")

    def assert_no_simple_load(self):
        self.assertFalse(any(call[0] == "simple" for call in self.calls))

    def test_all_embedded_retains_native_simple_loader_without_dependency_probing(self):
        with patch.dict(sys.modules, {"comfy": None, "comfy.sd": None,
                                      "folder_paths": None}):
            result = MODEL_STUDIO._load_bundle(self.settings())
        self.assertEqual(self.calls, [("simple", "nested\\selected.safetensors")])
        self.assertEqual(result, (self.model, self.embedded_clip, self.embedded_vae, self.model))

    def test_external_clip_omits_embedded_clip_and_keeps_native_vae(self):
        result = MODEL_STUDIO._load_bundle(self.settings(clip_mode="single", clip_device="cpu"))
        self.assertEqual(self.native_call()[2:4], (False, True))
        self.assertEqual(result, (self.model, self.external_clip, self.embedded_vae, self.model))
        self.assertIn(("clip", "encoder1.safetensors", "stable_diffusion", "cpu"), self.calls)
        self.assert_no_simple_load()

    def test_external_vae_omits_embedded_vae_and_keeps_native_clip(self):
        result = MODEL_STUDIO._load_bundle(self.settings(vae_mode="external"))
        self.assertEqual(self.native_call()[2:4], (True, False))
        self.assertEqual(result, (self.model, self.embedded_clip, self.external_vae, self.model))
        self.assertIn(("vae", "external.safetensors"), self.calls)
        self.assert_no_simple_load()

    def test_external_dual_clip_and_vae_omit_both_embedded_components(self):
        result = MODEL_STUDIO._load_bundle(self.settings(
            clip_mode="dual", clip_type="sdxl", clip_device="cpu", vae_mode="external"))
        self.assertEqual(self.native_call()[2:4], (False, False))
        self.assertEqual(result, (self.model, self.external_clip, self.external_vae, self.model))
        self.assertIn(("dual_clip", "encoder1.safetensors", "encoder2.safetensors", "sdxl", "cpu"), self.calls)
        self.assert_no_simple_load()

    def test_registered_extra_model_paths_and_embedding_directories_are_used(self):
        MODEL_STUDIO._load_bundle(self.settings(vae_mode="external"))
        self.assertEqual(self.calls[:3], [
            ("resolve", "checkpoints", "nested\\selected.safetensors"),
            ("folders", "embeddings"),
            ("native", "registered-extra-model-root/nested\\selected.safetensors", True,
             False, ["registered-embeddings", "extra-embeddings"]),
        ])

    def test_missing_native_module_falls_back_to_simple_loader(self):
        with patch.dict(sys.modules, {"comfy": None, "comfy.sd": None}):
            result = MODEL_STUDIO._load_bundle(self.settings(vae_mode="external"))
        self.assertEqual(result[2], self.external_vae)
        self.assertEqual(self.calls[0], ("simple", "nested\\selected.safetensors"))

    def test_missing_native_service_falls_back_without_partial_path_work(self):
        del self.sd.load_checkpoint_guess_config
        MODEL_STUDIO._load_bundle(self.settings(clip_mode="single"))
        self.assertEqual(self.calls[0][0], "simple")
        self.assertFalse(any(call[0] in ("resolve", "native") for call in self.calls))

    def test_missing_native_path_api_falls_back_to_simple_loader(self):
        for missing in ("get_full_path_or_raise", "get_folder_paths"):
            with self.subTest(missing=missing), patch.object(self.folders, missing, None):
                self.calls.clear()
                MODEL_STUDIO._load_bundle(self.settings(vae_mode="external"))
                self.assertEqual(self.calls[0][0], "simple")

    def test_native_service_without_component_flags_falls_back_to_simple_loader(self):
        self.sd.load_checkpoint_guess_config = lambda path: self.fail("Incompatible service called")
        MODEL_STUDIO._load_bundle(self.settings(vae_mode="external"))
        self.assertEqual(self.calls[0][0], "simple")

    def test_positional_only_flags_are_not_called_as_keywords(self):
        def incompatible(path, output_clip, output_vae, embedding_directory, /):
            self.fail("Positional-only service called as keywords")
        self.sd.load_checkpoint_guess_config = incompatible
        MODEL_STUDIO._load_bundle(self.settings(vae_mode="external"))
        self.assertEqual(self.calls[0][0], "simple")

    def test_native_path_failure_is_not_hidden_or_retried(self):
        def missing(*args):
            raise FileNotFoundError("Registered checkpoint moved")
        self.folders.get_full_path_or_raise = missing
        with self.assertRaisesRegex(FileNotFoundError, "checkpoint moved"):
            MODEL_STUDIO._load_bundle(self.settings(vae_mode="external"))
        self.assertEqual(self.calls, [])

    def test_native_model_failure_is_not_hidden_or_loaded_a_second_time(self):
        def failed(*args, **kwargs):
            self.calls.append(("native_failure",))
            raise RuntimeError("Native quantized model is unsupported")
        self.sd.load_checkpoint_guess_config = failed
        with self.assertRaisesRegex(RuntimeError, "quantized model is unsupported"):
            MODEL_STUDIO._load_bundle(self.settings(clip_mode="single"))
        self.assertEqual(self.calls[-1], ("native_failure",))
        self.assert_no_simple_load()
        self.assertFalse(any(call[0] == "clip" for call in self.calls))

    def test_malformed_native_result_is_validated_before_external_loading(self):
        for response in (None, (), (self.model,), (self.model, self.embedded_clip)):
            with self.subTest(response=response):
                self.calls.clear()
                self.sd.load_checkpoint_guess_config = lambda *args, **kwargs: response
                with self.assertRaisesRegex(ValueError, "did not return MODEL, CLIP, and VAE"):
                    MODEL_STUDIO._load_bundle(self.settings(vae_mode="external"))
                self.assertFalse(any(call[0] == "vae" for call in self.calls))

    def test_missing_required_native_objects_are_rejected(self):
        for mode, response, error in [
            (self.settings(vae_mode="external"), (None, self.embedded_clip, None, None), "Checkpoint MODEL"),
            (self.settings(vae_mode="external"), (self.model, None, None, None), "Embedded CLIP"),
            (self.settings(clip_mode="single"), (self.model, None, None, None), "Embedded VAE"),
        ]:
            with self.subTest(error=error):
                self.sd.load_checkpoint_guess_config = lambda *args, **kwargs: response
                with self.assertRaisesRegex(ValueError, error):
                    MODEL_STUDIO._load_bundle(mode)

    def test_checkpoint_precision_and_native_reload_factory_are_left_untouched(self):
        for dtype in ("default", "fp8_e4m3fn", "fp8_e4m3fn_fast", "fp8_e5m2"):
            with self.subTest(dtype=dtype):
                self.calls.clear()
                result = MODEL_STUDIO._load_bundle(self.settings(vae_mode="external", weight_dtype=dtype))
                self.assertIs(result[0], self.model)
                self.assertEqual(self.model.cached_patcher_init, ("native-checkpoint",))
                self.assertEqual(self.native_call()[2:4], (True, False))

    def test_diffusion_precision_secondary_model_and_outputs_remain_native(self):
        for dtype in ("default", "fp8_e4m3fn", "fp8_e4m3fn_fast", "fp8_e5m2"):
            with self.subTest(dtype=dtype):
                self.calls.clear()
                result = MODEL_STUDIO._load_bundle(self.settings(
                    source_kind="diffusion", weight_dtype=dtype, clip_mode="single",
                    clip_type="qwen_image", vae_mode="external",
                    secondary_diffusion_name="secondary.safetensors"))
                self.assertEqual(self.calls[:2], [
                    ("unet", "official_int8_convrot.safetensors", dtype),
                    ("unet", "secondary.safetensors", dtype),
                ])
                self.assertEqual(result, (self.model, self.external_clip, self.external_vae, self.secondary_model))
                self.assert_no_simple_load()
                self.assertFalse(any(call[0] == "native" for call in self.calls))


if __name__ == "__main__":
    main()
