"""Generation Archive model/guider provenance, using canonical source and no weights."""

import importlib.util
import sys
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch

# Keep extension modules loaded across the isolated feature imports. Reloading
# NumPy after restoring sys.modules can leave its native state inconsistent.
import numpy
from PIL import Image

PACK = Path(__file__).resolve().parents[1] / "resources/awiw-comfy-nodes"
PACKAGE = "awiw_archive_provenance_fixture"
ARCHIVE_ID = "Anythingwhatiwant_GenerationArchive"
STUDIO_ID = "Anythingwhatiwant_ModelStudio"
MAX_SEED = 0xFFFFFFFFFFFFFFFF


def canonical_features():
    """Suppress import-time native registration/migration and restore global imports."""
    previous_path = sys.path[:]
    previous_bytecode = sys.dont_write_bytecode
    try:
        sys.path.insert(0, str(PACK))
        sys.dont_write_bytecode = True
        with patch.dict(sys.modules, {
            "folder_paths": None, "nodes": None, "server": None,
            "comfy": None, "comfy.sd": None,
        }):
            for suffix, directory in (("", PACK), (".features", PACK / "features")):
                package = ModuleType(PACKAGE + suffix)
                package.__path__ = [str(directory)]
                sys.modules[package.__name__] = package
            modules = []
            for component in ("GenerationArchive", "ModelStudio"):
                directory = PACK / "features" / component
                spec = importlib.util.spec_from_file_location(
                    PACKAGE + ".features." + component, directory / "__init__.py",
                    submodule_search_locations=[str(directory)],
                )
                module = importlib.util.module_from_spec(spec)
                sys.modules[spec.name] = module
                spec.loader.exec_module(module)
                modules.append(module)
            return tuple(modules)
    finally:
        sys.path[:] = previous_path
        sys.dont_write_bytecode = previous_bytecode


ARCHIVE, MODEL_STUDIO = canonical_features()


def node(class_type, **inputs):
    return {"class_type": class_type, "inputs": inputs}


def basic_prompt():
    return {
        "1": node("CheckpointLoaderSimple", ckpt_name="selected/checkpoint.safetensors"),
        "2": node("CLIPTextEncode", text="a quiet moonlit forest", clip=["1", 1]),
        "3": node("CLIPTextEncode", text="blurry, watermark", clip=["1", 1]),
        "4": node("EmptyLatentImage", width=512, height=768, batch_size=1),
        "5": node(
            "KSampler", model=["1", 0], positive=["2", 0], negative=["3", 0],
            latent_image=["4", 0], seed=MAX_SEED, steps=20, cfg=3.5,
            sampler_name="euler", scheduler="simple", denoise=1.0,
        ),
        "6": node("VAEDecode", samples=["5", 0], vae=["1", 2]),
        "99": node(ARCHIVE_ID, images=["6", 0]),
    }


def studio_prompt(output=0, *, source_kind="diffusion", secondary="selected/secondary.safetensors"):
    prompt = basic_prompt()
    prompt["1"] = node(
        STUDIO_ID, source_kind=source_kind,
        checkpoint_name="selected/checkpoint.safetensors",
        diffusion_name="selected/primary.safetensors",
        secondary_diffusion_name=secondary,
    )
    prompt["5"]["inputs"]["model"] = ["1", output]
    return prompt


def custom_prompt(guider="CFGGuider"):
    prompt = basic_prompt()
    prompt.update({
        "10": node("RandomNoise", noise_seed=MAX_SEED),
        "11": node(guider, model=["1", 0], positive=["2", 0]),
        "12": node("KSamplerSelect", sampler_name="euler"),
        "13": node(
            "BasicScheduler", model=["1", 0], scheduler="simple", steps=20, denoise=1.0,
        ),
    })
    if guider == "BasicGuider":
        prompt["11"]["inputs"]["conditioning"] = prompt["11"]["inputs"].pop("positive")
    else:
        prompt["11"]["inputs"].update(negative=["3", 0], cfg=3.5)
    prompt["5"] = node(
        "SamplerCustomAdvanced", noise=["10", 0], guider=["11", 0],
        sampler=["12", 0], sigmas=["13", 0], latent_image=["4", 0],
    )
    return prompt


def extract(prompt, **options):
    return ARCHIVE._extract_generation_record(
        prompt, archive_node_id="99", primary_sampler_id="auto",
        width=512, height=768, **options,
    )


def bundle_settings(**changes):
    return {
        "source_kind": "diffusion", "checkpoint_name": "selected/checkpoint.safetensors",
        "diffusion_name": "selected/primary.safetensors", "secondary_diffusion_name": "",
        "weight_dtype": "default", "clip_mode": "single", "clip_type": "stable_diffusion",
        "clip_name1": "encoder.safetensors", "clip_device": "default",
        "vae_mode": "external", "vae_name": "vae.safetensors", **changes,
    }


class ArchiveModelProvenanceTests(TestCase):
    def assert_model(self, prompt, filename, source_input):
        record = extract(prompt)
        model = record["fields"]["model"]
        self.assertEqual(record["status"], "complete", record["warnings"])
        self.assertEqual(model["value"], filename)
        self.assertEqual(model["source_input"], source_input)
        self.assertEqual(model["source_node_id"], "1")
        self.assertEqual(model["status"], ARCHIVE.RESOLVED_UPSTREAM)
        self.assertEqual(record["fields"]["seed"]["value"], MAX_SEED)
        self.assertIn("Seed: " + str(MAX_SEED), ARCHIVE._build_parameters(record))
        return record

    def test_primary_model_output_ignores_selected_secondary_and_inactive_checkpoint(self):
        self.assert_model(studio_prompt(0), "selected/primary.safetensors", "diffusion_name")

    def test_secondary_model_output_reports_the_distinct_loaded_file(self):
        self.assert_model(studio_prompt(3), "selected/secondary.safetensors", "secondary_diffusion_name")

    def test_unset_secondary_output_follows_the_actual_runtime_primary_fallback(self):
        primary, clip, vae = object(), object(), object()
        loaders = SimpleNamespace(
            UNETLoader=lambda: SimpleNamespace(load_unet=lambda *_args: (primary,)),
            CLIPLoader=lambda: SimpleNamespace(load_clip=lambda *_args, **_kwargs: (clip,)),
            VAELoader=lambda: SimpleNamespace(load_vae=lambda *_args: (vae,)),
        )
        with patch.dict(sys.modules, {"nodes": loaders}):
            runtime = MODEL_STUDIO._load_bundle(bundle_settings())
        self.assertIs(runtime[0], primary)
        self.assertIs(runtime[3], runtime[0])
        self.assert_model(studio_prompt(3, secondary=""), "selected/primary.safetensors", "diffusion_name")

    def test_secondary_whitespace_and_empty_catalog_tokens_follow_runtime_primary_fallback(self):
        primary, clip, vae = object(), object(), object()
        calls = []

        def load_unet(name, dtype):
            calls.append((name, dtype))
            return (primary,)

        loaders = SimpleNamespace(
            UNETLoader=lambda: SimpleNamespace(load_unet=load_unet),
            CLIPLoader=lambda: SimpleNamespace(load_clip=lambda *_args, **_kwargs: (clip,)),
            VAELoader=lambda: SimpleNamespace(load_vae=lambda *_args: (vae,)),
        )
        for raw in ("   ", *sorted(MODEL_STUDIO.SENTINELS)):
            with self.subTest(secondary=raw):
                with patch.dict(sys.modules, {"nodes": None}):
                    normalized = MODEL_STUDIO._normalize_bundle(bundle_settings(secondary_diffusion_name=raw))
                self.assertEqual(normalized["secondary_diffusion_name"], "")
                calls.clear()
                with patch.dict(sys.modules, {"nodes": loaders}):
                    runtime = MODEL_STUDIO._load_bundle(normalized)
                self.assertIs(runtime[3], runtime[0])
                self.assertEqual(calls, [("selected/primary.safetensors", "default")])
                self.assert_model(
                    studio_prompt(3, secondary=raw), "selected/primary.safetensors", "diffusion_name",
                )

    def test_primary_whitespace_and_empty_catalog_tokens_never_become_resolved_models(self):
        for kind, field in (("diffusion", "diffusion_name"), ("checkpoint", "checkpoint_name")):
            for raw in ("   ", *sorted(MODEL_STUDIO.SENTINELS)):
                for output in (0, 3):
                    with self.subTest(source=kind, primary=raw, output=output):
                        prompt = studio_prompt(output, source_kind=kind, secondary="")
                        prompt["1"]["inputs"][field] = raw
                        record = extract(prompt)
                        model = record["fields"]["model"]
                        self.assertEqual(record["status"], "partial")
                        self.assertIsNone(model["value"])
                        self.assertEqual(model["status"], ARCHIVE.UNRESOLVED_RUNTIME)
                        self.assertEqual(model["source_input"], field)

    def test_checkpoint_outputs_ignore_inactive_diffusion_settings(self):
        for output in (0, 3):
            with self.subTest(output=output):
                self.assert_model(
                    studio_prompt(output, source_kind="checkpoint", secondary=""),
                    "selected/checkpoint.safetensors", "checkpoint_name",
                )

    def test_secondary_model_identity_survives_a_lora_loader(self):
        prompt = studio_prompt(3)
        prompt["7"] = node(
            "LoraLoader", model=["1", 3], clip=["1", 1],
            lora_name="loras/forest.safetensors", strength_model=0.65, strength_clip=0.25,
        )
        prompt["5"]["inputs"]["model"] = ["7", 0]
        record = self.assert_model(prompt, "selected/secondary.safetensors", "secondary_diffusion_name")
        self.assertEqual(record["loras"], [{
            "node_id": "7", "name": "loras/forest.safetensors",
            "strength_model": 0.65, "strength_clip": 0.25,
        }])

    def test_primary_model_identity_survives_a_lora_studio_stack(self):
        prompt = studio_prompt(0)
        prompt["7"] = node(
            "Anythingwhatiwant_LoRAStudio", model=["1", 0], clip=["1", 1],
            lora_stack_json='{"version":1,"rows":[{"name":"forest.safetensors",'
                            '"strength_model":0.5,"strength_clip":0.0,"enabled":true}]}',
        )
        prompt["5"]["inputs"]["model"] = ["7", 0]
        record = self.assert_model(prompt, "selected/primary.safetensors", "diffusion_name")
        self.assertEqual(record["loras"][0]["name"], "forest.safetensors")
        self.assertEqual(record["loras"][0]["strength_model"], 0.5)

    def test_model_cycle_does_not_borrow_an_unrelated_loader(self):
        prompt = basic_prompt()
        prompt["7"] = node("ModelPassthrough", model=["7", 0])
        prompt["5"]["inputs"]["model"] = ["7", 0]
        record = extract(prompt)
        self.assertEqual(record["status"], "partial")
        self.assertIsNone(record["fields"]["model"]["value"])
        self.assertEqual(record["fields"]["model"]["status"], ARCHIVE.UNRESOLVED_RUNTIME)


class ArchiveGuiderProvenanceTests(TestCase):
    def test_cfg_guider_resolves_model_prompts_and_complete_sampling_record(self):
        record = extract(custom_prompt())
        self.assertEqual(record["status"], "complete", record["warnings"])
        self.assertEqual(record["primary_sampler"]["node_id"], "5")
        self.assertEqual(record["fields"]["model"]["value"], "selected/checkpoint.safetensors")
        self.assertEqual(record["fields"]["positive_prompt"]["value"], "a quiet moonlit forest")
        self.assertEqual(record["fields"]["negative_prompt"]["value"], "blurry, watermark")
        for name, expected in {
            "seed": MAX_SEED, "steps": 20, "cfg": 3.5, "sampler": "euler",
            "scheduler": "simple", "denoise": 1.0,
        }.items():
            with self.subTest(field=name):
                self.assertEqual(record["fields"][name]["value"], expected)

    def test_basic_guider_resolves_available_inputs_without_inventing_a_negative_prompt(self):
        record = extract(custom_prompt("BasicGuider"))
        self.assertEqual(record["fields"]["model"]["value"], "selected/checkpoint.safetensors")
        self.assertEqual(record["fields"]["positive_prompt"]["value"], "a quiet moonlit forest")
        self.assertEqual(record["fields"]["negative_prompt"]["value"], "")

    def test_native_dual_model_guider_uses_explicit_conditional_model_for_primary_identity(self):
        prompt = custom_prompt("DualModelGuider")
        prompt["7"] = node("UNETLoader", unet_name="secondary/unconditional.safetensors")
        prompt["11"]["inputs"]["model_negative"] = ["7", 0]
        record = extract(prompt)
        self.assertEqual(record["fields"]["model"]["value"], "selected/checkpoint.safetensors")
        self.assertEqual(record["fields"]["positive_prompt"]["value"], "a quiet moonlit forest")
        self.assertEqual(record["fields"]["negative_prompt"]["value"], "blurry, watermark")

    def test_unknown_dual_model_guider_is_not_silently_labelled_with_either_model(self):
        prompt = custom_prompt("UnknownDualGuider")
        prompt["7"] = node("UNETLoader", unet_name="other/model.safetensors")
        prompt["11"]["inputs"].pop("model")
        prompt["11"]["inputs"].update(model_a=["1", 0], model_b=["7", 0])
        record = extract(prompt)
        self.assertEqual(record["status"], "partial")
        self.assertIsNone(record["fields"]["model"]["value"])
        self.assertIn(record["fields"]["model"]["status"], {
            ARCHIVE.AMBIGUOUS, ARCHIVE.UNRESOLVED_RUNTIME, ARCHIVE.MISSING,
        })

    def test_malformed_guider_links_do_not_guess_from_the_scheduler_model(self):
        for reference in (None, "11", ["missing", 0], ["11", "0"], ["11", True]):
            with self.subTest(reference=reference):
                prompt = custom_prompt()
                prompt["5"]["inputs"]["guider"] = reference
                record = extract(prompt)
                self.assertEqual(record["status"], "partial")
                self.assertIsNone(record["fields"]["model"]["value"])
                self.assertIsNone(record["fields"]["positive_prompt"]["value"])

    def test_guider_cycle_terminates_without_guessing_unrelated_conditioning(self):
        prompt = custom_prompt()
        prompt["11"] = node("GuiderBridge", guider=["11", 0])
        record = extract(prompt)
        self.assertEqual(record["status"], "partial")
        self.assertIsNone(record["fields"]["model"]["value"])
        self.assertIsNone(record["fields"]["positive_prompt"]["value"])

    def test_explicit_prompt_override_remains_authoritative_with_a_guider(self):
        record = extract(custom_prompt(), positive_override="exact executed prompt", negative_override="")
        self.assertEqual(record["fields"]["positive_prompt"]["value"], "exact executed prompt")
        self.assertEqual(record["fields"]["positive_prompt"]["status"], ARCHIVE.RESOLVED_OVERRIDE)
        self.assertEqual(record["fields"]["negative_prompt"]["value"], "")
        self.assertEqual(record["fields"]["negative_prompt"]["status"], ARCHIVE.RESOLVED_OVERRIDE)


class ImportIsolationTests(TestCase):
    def test_loading_canonical_features_restores_mock_modules_and_python_search_path(self):
        marker = ModuleType("folder_paths")
        with patch.dict(sys.modules, {"folder_paths": marker}):
            path_before = sys.path[:]
            modules_before = dict(sys.modules)
            bytecode_before = sys.dont_write_bytecode
            archive, studio = canonical_features()
            self.assertEqual(sys.path, path_before)
            self.assertEqual(sys.dont_write_bytecode, bytecode_before)
            self.assertEqual(set(sys.modules), set(modules_before))
            self.assertTrue(all(sys.modules[name] is value for name, value in modules_before.items()))
            self.assertEqual(Path(archive.__file__).resolve(), (PACK / "features/GenerationArchive/__init__.py").resolve())
            self.assertEqual(Path(studio.__file__).resolve(), (PACK / "features/ModelStudio/__init__.py").resolve())


if __name__ == "__main__":
    main()
