"""Archive the actual model file selected by Model Studio; no weights or GPU.

The fixture loads canonical modules under an isolated package name, uses only
temporary catalogs/files, and compares archive provenance to Model Studio's
real catalog recovery rather than reproducing its matching implementation.
"""

from __future__ import annotations

import hashlib
import importlib.util
import os
import sys
from contextlib import ExitStack
from pathlib import Path
from tempfile import TemporaryDirectory
from types import ModuleType, SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch


PACK = Path(__file__).resolve().parents[1] / "resources/awiw-comfy-nodes"
PACKAGE = "awiw_archive_model_files_fixture"


def load_fixture_modules():
    """Avoid importing the pack entry point or using any real Comfy storage."""
    packages = {}
    for suffix, directory in [("", PACK), (".features", PACK / "features")]:
        module = ModuleType(PACKAGE + suffix)
        module.__path__ = [str(directory)]
        packages[module.__name__] = module
    with TemporaryDirectory(prefix="awiw-archive-import-") as directory:
        folders = ModuleType("folder_paths")
        folders.get_user_directory = lambda: directory
        folders.get_filename_list = lambda _category: []
        server = ModuleType("server")
        server.PromptServer = SimpleNamespace(instance=None)
        with patch.dict(sys.modules, {**packages, "folder_paths": folders, "server": server}):
            modules = []
            for name in ("GenerationArchive", "ModelStudio"):
                path = PACK / "features" / name / "__init__.py"
                spec = importlib.util.spec_from_file_location(
                    PACKAGE + ".features." + name, path,
                    submodule_search_locations=[str(path.parent)],
                )
                module = importlib.util.module_from_spec(spec)
                sys.modules[spec.name] = module
                with patch.object(sys, "dont_write_bytecode", True):
                    spec.loader.exec_module(module)
                modules.append(module)
            return tuple(modules)


ARCHIVE, MODEL_STUDIO = load_fixture_modules()


class ModelFilesBehaviorTests(TestCase):
    def setUp(self):
        self.patches = ExitStack()
        self.addCleanup(self.patches.close)
        self.directory = Path(self.patches.enter_context(
            TemporaryDirectory(prefix="awiw-archive-model-files-")
        ))
        self.catalogs = {"checkpoints": [], "diffusion_models": [], "unet": [], "loras": []}
        self.paths = {}
        self.lookups = []
        self.folder_paths = ModuleType("folder_paths")
        self.folder_paths.get_user_directory = lambda: str(self.directory / "user")
        self.folder_paths.get_filename_list = lambda category: list(self.catalogs.get(category, []))

        def full_path(category, name):
            self.lookups.append((category, name))
            path = self.paths.get((category, name))
            return str(path) if path is not None and path.is_file() else None

        self.folder_paths.get_full_path = full_path
        self.patches.enter_context(patch.dict(sys.modules, {"folder_paths": self.folder_paths}))
        self.patches.enter_context(patch.object(ARCHIVE, "_HASH_CACHE_DOCUMENTS", {}))

    def add_file(self, category, name, content=b"actual executed model bytes"):
        path = self.directory / category / Path(name.replace("\\", "/"))
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content)
        self.catalogs[category].append(name)
        self.paths[category, name] = path
        return path

    @staticmethod
    def studio_inputs(source_kind, requested):
        return {
            "source_kind": source_kind,
            "checkpoint_name": requested if source_kind == "checkpoint" else "unused.ckpt",
            "diffusion_name": requested if source_kind == "diffusion" else "unused.diffusion",
            "secondary_diffusion_name": "", "encoder_names": [], "vae_mode": "embedded",
        }

    def selected_name(self, source_kind, requested):
        result = MODEL_STUDIO._resolve_bundle_asset_names(self.studio_inputs(source_kind, requested))
        return result["diffusion_name" if source_kind == "diffusion" else "checkpoint_name"]

    def graph_record(self, class_type, inputs):
        prompt = {
            "loader": {"class_type": class_type, "inputs": inputs},
            "sampler": {"class_type": "KSampler", "inputs": {
                "model": ["loader", 0], "seed": 187, "steps": 8, "cfg": 1.0,
                "sampler_name": "euler", "scheduler": "simple", "denoise": 1.0,
                "positive": ["positive", 0], "negative": ["negative", 0],
                "latent_image": ["latent", 0],
            }},
            "positive": {"class_type": "CLIPTextEncode", "inputs": {"text": "a blue paper boat"}},
            "negative": {"class_type": "CLIPTextEncode", "inputs": {"text": ""}},
            "latent": {"class_type": "EmptyLatentImage", "inputs": {"width": 64, "height": 64}},
            "decode": {"class_type": "VAEDecode", "inputs": {"samples": ["sampler", 0]}},
            "archive": {"class_type": "Anythingwhatiwant_GenerationArchive", "inputs": {"images": ["decode", 0]}},
        }
        return ARCHIVE._extract_generation_record(
            prompt, archive_node_id="archive", primary_sampler_id="auto", width=64, height=64,
        )

    def studio_record(self, source_kind, requested):
        return self.graph_record("Anythingwhatiwant_ModelStudio", self.studio_inputs(source_kind, requested))

    def enrich(self, record):
        ARCHIVE._enrich_resource_hashes(record, self.folder_paths)
        return [item for item in record["resources"] if item["type"] == "model"]

    def assert_selected_hash(self, source_kind, requested, expected_name, expected_bytes):
        selected = self.selected_name(source_kind, requested)
        self.assertEqual(selected, expected_name)
        record = self.studio_record(source_kind, requested)
        field = record["fields"]["model"]
        self.assertEqual(field["value"], selected)
        self.assertEqual(field["source_input"], "diffusion_name" if source_kind == "diffusion" else "checkpoint_name")
        resources = self.enrich(record)
        self.assertEqual(len(resources), 1)
        self.assertEqual(resources[0]["filename"], selected)
        self.assertEqual(resources[0]["folder"], "diffusion_models" if source_kind == "diffusion" else "checkpoints")
        self.assertEqual(resources[0]["hashes"]["SHA256"], hashlib.sha256(expected_bytes).hexdigest())
        self.assertEqual(resources[0]["source_node_id"], "loader")
        return record

    def test_moved_diffusion_hash_matches_model_studio_current_selection(self):
        content = b"moved standalone diffusion"
        self.add_file("diffusion_models", "SSD/new/model.safetensors", content)
        self.assert_selected_hash("diffusion", "HDD/old/model.safetensors", "SSD/new/model.safetensors", content)

    def test_moved_checkpoint_hash_matches_model_studio_current_selection(self):
        content = b"moved complete checkpoint"
        self.add_file("checkpoints", "SSD/new/model.safetensors", content)
        self.assert_selected_hash("checkpoint", "HDD/old/model.safetensors", "SSD/new/model.safetensors", content)

    def test_slashes_case_and_surrounding_spaces_follow_native_catalog_recovery(self):
        content = b"normalized identity"
        self.add_file("diffusion_models", "Family/Sub/Model.safetensors", content)
        self.assert_selected_hash("diffusion", "  family\\\\sub\\Model.safetensors  ", "Family/Sub/Model.safetensors", content)

    def test_exact_catalog_path_wins_over_duplicate_basenames(self):
        content = b"selected duplicate"
        self.add_file("diffusion_models", "A/model.safetensors", content)
        self.add_file("diffusion_models", "B/model.safetensors", b"unselected duplicate")
        self.assert_selected_hash("diffusion", "A/model.safetensors", "A/model.safetensors", content)

    def test_ambiguous_moved_basename_has_warning_and_no_fabricated_model_hash(self):
        self.add_file("diffusion_models", "A/model.safetensors", b"first")
        self.add_file("diffusion_models", "B/model.safetensors", b"second")
        with self.assertRaisesRegex(ValueError, "ambiguous"):
            self.selected_name("diffusion", "old/model.safetensors")
        record = self.studio_record("diffusion", "old/model.safetensors")
        self.assertIsNone(record["fields"]["model"]["value"])
        self.assertEqual(record["fields"]["model"]["status"], ARCHIVE.AMBIGUOUS)
        self.assertEqual(self.enrich(record), [])
        self.assertEqual(record["status"], "partial")
        self.assertIn("ambiguous", " ".join(record["warnings"]).lower())

    def test_old_checkpoint_name_cannot_steal_recovered_diffusion_hash(self):
        content = b"actual newly moved diffusion"
        self.add_file("diffusion_models", "new/model.safetensors", content)
        self.add_file("checkpoints", "old/model.safetensors", b"different checkpoint with old name")
        self.assert_selected_hash("diffusion", "old/model.safetensors", "new/model.safetensors", content)
        self.assertFalse(any(category == "checkpoints" for category, _name in self.lookups))

    def test_known_diffusion_role_does_not_hash_checkpoint_when_model_missing(self):
        self.add_file("checkpoints", "missing.safetensors", b"not the executed model")
        record = self.studio_record("diffusion", "missing.safetensors")
        self.assertEqual(self.enrich(record), [])
        self.assertEqual(record["status"], "partial")
        self.assertTrue(record["warnings"])

    def test_known_checkpoint_role_does_not_hash_diffusion_when_checkpoint_missing(self):
        self.add_file("diffusion_models", "missing.safetensors", b"not the executed checkpoint")
        record = self.studio_record("checkpoint", "missing.safetensors")
        self.assertEqual(self.enrich(record), [])
        self.assertEqual(record["status"], "partial")
        self.assertTrue(record["warnings"])

    def test_native_unet_loader_old_name_is_not_recovered_by_archive(self):
        self.add_file("diffusion_models", "new/model.safetensors")
        record = self.graph_record("UNETLoader", {"unet_name": "old/model.safetensors"})
        self.assertEqual(record["fields"]["model"]["value"], "old/model.safetensors")
        self.assertEqual(self.enrich(record), [])
        self.assertTrue(record["warnings"])

    def test_native_checkpoint_loader_old_name_is_not_recovered_by_archive(self):
        self.add_file("checkpoints", "new/model.safetensors")
        record = self.graph_record("CheckpointLoaderSimple", {"ckpt_name": "old/model.safetensors"})
        self.assertEqual(record["fields"]["model"]["value"], "old/model.safetensors")
        self.assertEqual(self.enrich(record), [])
        self.assertTrue(record["warnings"])

    def test_unknown_role_retains_legacy_exact_folder_fallback(self):
        content = b"unknown-loader exact diffusion file"
        self.add_file("diffusion_models", "model.safetensors", content)
        record = {"status": "complete", "fields": {"model": {
            "value": "model.safetensors", "source_input": "third_party_filename", "source_node_id": "custom",
        }}, "loras": [], "warnings": []}
        resources = self.enrich(record)
        self.assertEqual(resources[0]["hashes"]["SHA256"], hashlib.sha256(content).hexdigest())

    def test_unknown_role_does_not_guess_a_moved_basename(self):
        self.add_file("diffusion_models", "new/model.safetensors")
        record = {"status": "complete", "fields": {"model": {
            "value": "old/model.safetensors", "source_input": "third_party_filename", "source_node_id": "custom",
        }}, "loras": [], "warnings": []}
        self.assertEqual(self.enrich(record), [])

    def test_recovered_file_replacement_invalidates_persistent_hash_cache(self):
        name = "new/model.safetensors"
        first = b"first model bytes"
        second = b"later model bytes"
        path = self.add_file("diffusion_models", name, first)
        self.assert_selected_hash("diffusion", "old/model.safetensors", name, first)
        stat = path.stat()
        path.write_bytes(second)
        os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 1_000_000_000))
        ARCHIVE._HASH_CACHE_DOCUMENTS.clear()
        self.assert_selected_hash("diffusion", "old/model.safetensors", name, second)

    def test_fresh_archive_reads_current_catalog_after_a_second_model_move(self):
        content = b"same weights at second physical location"
        first_name = "first/model.safetensors"
        first_path = self.add_file("diffusion_models", first_name, content)
        self.assert_selected_hash("diffusion", "old/model.safetensors", first_name, content)
        self.catalogs["diffusion_models"].remove(first_name)
        self.paths.pop(("diffusion_models", first_name))
        first_path.unlink()
        second_name = "second/model.safetensors"
        self.add_file("diffusion_models", second_name, content)
        self.assert_selected_hash("diffusion", "old/model.safetensors", second_name, content)


if __name__ == "__main__":
    main()
