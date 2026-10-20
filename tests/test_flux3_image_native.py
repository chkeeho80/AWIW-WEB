"""CPU-only FLUX.3 bundle, sampler and latent contracts; no model loading."""

import importlib.util
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch

sys.dont_write_bytecode = True
PACK = Path(__file__).resolve().parents[1] / "resources/awiw-comfy-nodes"
sys.path.insert(0, str(PACK))


def component(name):
    spec = importlib.util.spec_from_file_location(
        f"awiw_flux3_fixture_{name}", PACK / "features" / name / "__init__.py"
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


MODEL = component("ModelStudio")
LATENT = component("EmptyLatentStudio")
SAMPLER = component("SamplerStudio")
PROFILE = next(spec for spec in MODEL.BUILTIN_PROFILE_SPECS if spec["id"] == "builtin:flux3-image-klein")


class Flux3NativeTests(TestCase):
    def inventory(self, model="flux3-image-klein-int8-convrot.safetensors"):
        return {"diffusion_models": [model], "text_encoders": ["qwen3vl_4b_bf16.safetensors"],
                "vae": ["flux2-vae.safetensors"]}

    def profile(self, assets):
        with patch.object(importlib.util, "find_spec", return_value=SimpleNamespace()):
            return MODEL._profile_snapshot(PROFILE, assets)

    def test_exact_distilled_files_use_native_flux3_and_existing_encoder_vae(self):
        for filename in ("flux3-image-klein-int8-convrot.safetensors", "flux3-image-klein-bf16.safetensors", "flux3-image-klein-nvfp4.safetensors"):
            with self.subTest(filename=filename):
                profile = self.profile(self.inventory(f"installed\\{filename}"))
                self.assertEqual(profile["status"], "ready")
                self.assertEqual(profile["suggested_settings"]["clip_type"], "flux3")
                self.assertEqual(profile["suggested_settings"]["encoder_names"], ["qwen3vl_4b_bf16.safetensors"])
                self.assertEqual(profile["suggested_settings"]["vae_name"], "flux2-vae.safetensors")
        self.assertIn("flux3", MODEL.SINGLE_CLIP_TYPES)
        for filename in ("flux3-image-klein-base-int8-convrot.safetensors", "my-flux3-image-klein-int8-convrot.safetensors", "flux3_image_klein_sd_int8_convrot.safetensors"):
            self.assertEqual(self.profile(self.inventory(filename))["status"], "missing")

    def test_int8_preference_does_not_hide_duplicate_copies_or_wrong_encoder(self):
        assets = self.inventory()
        assets["diffusion_models"].append("flux3-image-klein-bf16.safetensors")
        assets["text_encoders"].append("qwen3vl_4b_int8_convrot.safetensors")
        profile = self.profile(assets)
        self.assertEqual(profile["components"]["model"]["resolved"], "flux3-image-klein-int8-convrot.safetensors")
        self.assertEqual(profile["suggested_settings"]["encoder_names"], ["qwen3vl_4b_int8_convrot.safetensors"])
        assets["diffusion_models"].append("duplicate/flux3-image-klein-int8-convrot.safetensors")
        self.assertEqual(self.profile(assets)["status"], "ambiguous")
        assets = self.inventory()
        assets["text_encoders"] = ["qwen_3_8b.safetensors", "qwen3vl_8b_int8_convrot.safetensors"]
        self.assertEqual(self.profile(assets)["status"], "missing")

    def test_old_runtime_is_unavailable_and_family_does_not_fall_back_to_flux1(self):
        with patch.object(importlib.util, "find_spec", return_value=None):
            profile = MODEL._profile_snapshot(PROFILE, self.inventory())
        self.assertEqual(profile["status"], "unsupported_runtime")
        self.assertIsNone(profile["suggested_settings"])
        self.assertEqual(MODEL._family_hint({"source_kind": "diffusion", "diffusion_name": "custom-name.safetensors", "clip_type": "flux3"}, "manual", ""), ("Flux.3", "manual"))

    def test_explicit_flux2_latent_matches_native_128_channels_and_spatial_ratio(self):
        with patch.object(LATENT, "_zeros", return_value="allocated-by-test") as zeros:
            result = LATENT._create_empty_latent(mode="manual", family="flux2", manual_width=1536, manual_height=896)
        zeros.assert_called_once_with((1, 128, 56, 96))
        self.assertEqual(result["result"][0]["downscale_ratio_spacial"], 16)

    def test_sampler_exact_sources_exclude_base_and_keep_official_full_schedule(self):
        spec = next(item for item in SAMPLER.OFFICIAL_BUILTIN_SPECS if item["id"] == "builtin:comfyui-official-flux3-image-klein")
        self.assertEqual(spec["settings"], {"steps": 16, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0})
        self.assertEqual(spec["match"]["families"], [])
        self.assertNotIn("flux3-image-klein-base-int8-convrot.safetensors", spec["match"]["exact_sources"])
        self.assertTrue(spec["source_url"].endswith("image_flux3_klein_distilled_t2i.json"))


if __name__ == "__main__":
    main()
