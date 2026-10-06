"""Exercise actual node path resolvers without loading GPU node dependencies."""
import ast
import importlib.util
import os
from pathlib import Path
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1] / "resources" / "awiw-comfy-nodes"
spec = importlib.util.spec_from_file_location("storage_migration", ROOT / "_awiw_core" / "storage_migration.py")
storage = importlib.util.module_from_spec(spec)
spec.loader.exec_module(storage)


class StorageOwnership(unittest.TestCase):
    def setUp(self):
        self.previous = os.environ.get("AWIW_NODE_DATA_DIR")
        scratch = ROOT.parents[1] / ".development" / "test-data"
        scratch.mkdir(parents=True, exist_ok=True)
        self.temp = tempfile.TemporaryDirectory(prefix="awiw-storage-", dir=scratch)
        self.owned = Path(self.temp.name) / "AWIW" / "node-data"
        os.environ["AWIW_NODE_DATA_DIR"] = str(self.owned)

    def tearDown(self):
        if self.previous is None:
            os.environ.pop("AWIW_NODE_DATA_DIR", None)
        else:
            os.environ["AWIW_NODE_DATA_DIR"] = self.previous
        self.temp.cleanup()

    def test_all_writable_node_resolvers_survive_external_comfy_replacement(self):
        for feature, function, suffix in [
            ("ModelStudio", "_default_library_path", "model_presets.json"),
            ("SamplerStudio", "_default_library_path", "sampler_presets.json"),
            ("PromptCardLibrary", "_default_library_path", "prompt_boards.json"),
            ("ResolutionStudio", "_default_preset_path", "presets.json"),
            ("GenerationArchive", "_hash_cache_path", "model_hash_cache.json"),
        ]:
            tree = ast.parse((ROOT / "features" / feature / "__init__.py").read_text(encoding="utf-8"))
            node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == function)
            scope = {"Path": Path, "Any": object, "awiw_storage_path": storage.awiw_storage_path}
            exec(compile(ast.Module(body=[node], type_ignores=[]), feature, "exec"), scope)
            value = scope[function](object()) if feature == "GenerationArchive" else scope[function]()
            self.assertEqual(value, self.owned / feature / suffix)
            value.parent.mkdir(parents=True, exist_ok=True)
            value.write_text('{"saved":"preserved"}', encoding="utf-8")
            self.assertEqual(scope[function](object()) if feature == "GenerationArchive" else scope[function](), value)
            self.assertEqual(value.read_text(), '{"saved":"preserved"}')

    def test_standalone_launch_and_invalid_override(self):
        os.environ.pop("AWIW_NODE_DATA_DIR")
        self.assertIsNone(storage.awiw_storage_path("ModelStudio"))
        os.environ["AWIW_NODE_DATA_DIR"] = "relative/path"
        with self.assertRaises(ValueError):
            storage.awiw_storage_path("ModelStudio")
        os.environ["AWIW_NODE_DATA_DIR"] = str(self.owned)
        with self.assertRaises(ValueError):
            storage.awiw_storage_path("..", "outside")


if __name__ == "__main__":
    unittest.main()
