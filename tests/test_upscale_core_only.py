"""Native Upscale Studio compatibility with fake graphs; no weights or GPU."""

import importlib.util
import json
import sys
from contextlib import ExitStack
from pathlib import Path
from types import ModuleType, SimpleNamespace
from tempfile import TemporaryDirectory
from unittest import TestCase, main
from unittest.mock import patch

sys.dont_write_bytecode = True
PACK = Path(__file__).resolve().parents[1] / "resources/awiw-comfy-nodes"
PACKAGE = "awiw_upscale_cpu_fixture"
BEFORE_IMPORT = set(sys.modules)

# Import only the assigned feature/node, bypassing pack registration and routes.
for suffix, directory in [("", PACK), (".features", PACK / "features"), (".nodes", PACK / "nodes")]:
    package = ModuleType(PACKAGE + suffix)
    package.__path__ = [str(directory)]
    sys.modules[package.__name__] = package


def load(suffix, path, package=False):
    spec = importlib.util.spec_from_file_location(
        PACKAGE + suffix, path,
        submodule_search_locations=[str(path.parent)] if package else None,
    )
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


FEATURE = load(".features.UpscaleStudio", PACK / "features/UpscaleStudio/__init__.py", True)
NODE = load(".nodes.upscale_studio", PACK / "nodes/upscale_studio.py")
IMPORTS = set(sys.modules) - BEFORE_IMPORT
WIDGETS = [
    "core_model", "core_vae", "scale_mode", "custom_scale", "max_edge", "steps",
    "cfg", "sampler_name", "scheduler", "color_correction", "tile_size", "tile_overlap", "seed_value",
]


def field(kind):
    return SimpleNamespace(
        Input=lambda name, **options: SimpleNamespace(name=name, kind=kind, options=options),
        Output=lambda name, **options: SimpleNamespace(name=name, kind=kind, options=options),
    )


API = SimpleNamespace(io=SimpleNamespace(
    ComfyNode=type("ComfyNode", (), {}), Image=field("IMAGE"), Combo=field("COMBO"),
    Float=field("FLOAT"), Int=field("INT"),
    Schema=lambda **values: SimpleNamespace(**values),
    NodeOutput=lambda *values, **options: SimpleNamespace(result=values, **options),
))
UPSCALER = NODE.create_upscale_studio(API)


class RecordingGraph:
    def __init__(self):
        self.records = {}

    def node(self, class_type, *, id, **inputs):
        if id in self.records:
            raise AssertionError("Duplicate expanded graph ID: " + id)
        self.records[id] = {"class_type": class_type, "inputs": inputs}
        return SimpleNamespace(out=lambda index: [id, index])

    def finalize(self):
        return self.records


class UnreadLegacyValue:
    def __str__(self):
        raise AssertionError("Obsolete external settings must never be inspected")

    def __bool__(self):
        raise AssertionError("Obsolete external settings must never be inspected")


class NativeUpscaleTests(TestCase):
    def setUp(self):
        self.patches = ExitStack()
        self.addCleanup(self.patches.close)
        self.graph = RecordingGraph()
        self.capability = self.patches.enter_context(patch.object(FEATURE, "_core_capability", return_value=(True, "native ready")))
        self.graph_factory = self.patches.enter_context(patch.object(FEATURE, "_graph_builder_class", return_value=lambda: self.graph))
        self.dtype = self.patches.enter_context(patch.object(FEATURE, "_core_weight_dtype_decision", return_value={
            "weight_dtype": "fp8_e4m3fn", "checkpoint_dtype": "F8_E4M3", "reason": "native fixture policy",
        }))
        self.patches.enter_context(patch.object(FEATURE, "_core_attention_backend", return_value="SDPA · ComfyUI global"))

    def arguments(self, **changes):
        return {
            "image": SimpleNamespace(ndim=4, shape=(1, 1536, 1024, 3)),
            "core_model": "native/seedvr2_7b_fp16.safetensors", "core_vae": "native/ema_vae_fp16.safetensors",
            "scale_mode": "4x", "custom_scale": 4, "max_edge": 2048, "steps": 7, "cfg": 3.5,
            "sampler_name": "dpmpp_2m", "scheduler": "karras", "color_correction": "wavelet",
            "tile_size": 512, "tile_overlap": 64, "seed_value": 777, **changes,
        }

    def test_import_has_no_comfy_torch_server_or_external_engine_side_effects(self):
        unexpected = {name for name in IMPORTS if name.split(".", 1)[0] in {"torch", "comfy", "comfy_execution", "server", "folder_paths", "sageattention"}}
        self.assertEqual(unexpected, set())

    def test_schema_has_exact_native_widgets_and_preserves_image_and_optional_seed_sockets(self):
        categories = []

        def installed(category):
            categories.append(category)
            return ["seedvr2_7b_fp16.safetensors"] if category == "diffusion_models" else ["ema_vae_fp16.safetensors"]

        with patch.object(FEATURE, "_installed_options", side_effect=installed), \
                patch.object(FEATURE, "_sampler_options", return_value=(["euler"], ["simple"])), \
                patch.object(FEATURE.Path, "rglob", side_effect=AssertionError("No extension folder scan")):
            schema = UPSCALER.define_schema()
        self.assertEqual(categories, ["diffusion_models", "vae"])
        widgets = [item for item in schema.inputs if item.options.get("socketless")]
        self.assertEqual([item.name for item in widgets], WIDGETS)
        self.assertEqual([item.name for item in schema.inputs], ["image", *WIDGETS, "seed"])
        by_name = {item.name: item.options for item in schema.inputs}
        self.assertEqual(by_name["image"]["extra_dict"], {"forceInput": True})
        self.assertTrue(by_name["seed"]["force_input"])
        self.assertTrue(by_name["seed"]["optional"])
        self.assertTrue(by_name["seed_value"]["optional"])
        self.assertEqual(by_name["seed"]["max"], 0xFFFFFFFFFFFFFFFF)
        self.assertEqual(by_name["tile_size"]["default"], 0)
        self.assertEqual(by_name["tile_size"]["min"], 0)
        self.assertEqual([item.name for item in schema.outputs], ["image"])
        self.assertTrue(schema.enable_expand)

    def test_native_inventory_does_not_offer_external_gguf_or_unrelated_models(self):
        files = {
            "diffusion_models": ["seedvr2_7b_fp16.safetensors", "seedvr2_3b.gguf", "other.safetensors"],
            "vae": ["ema_vae_fp16.safetensors", "seedvr2_vae.gguf", "other.safetensors"],
        }
        with patch.object(FEATURE, "_installed_options", side_effect=lambda category: files[category]):
            self.assertEqual(FEATURE._core_model_options(), ["seedvr2_7b_fp16.safetensors"])
            self.assertEqual(FEATURE._core_vae_options(), ["ema_vae_fp16.safetensors"])

    def test_legacy_auto_and_core_ignore_obsolete_settings_and_build_identical_native_graphs(self):
        obsolete = {key: UnreadLegacyValue() for key in ["external_model", "external_vae", "external_device", "external_offload_device", "cache_model", "blocks_to_swap", "attention_mode"]}
        expected = None
        for backend in [None, "auto", "core", " AUTO "]:
            with self.subTest(backend=backend):
                self.graph.records.clear()
                result = UPSCALER.execute(**self.arguments(backend=backend, **obsolete))
                graph = result.expand.copy()
                if expected is None:
                    expected = graph
                self.assertEqual(graph, expected)
                self.assertEqual(result.ui["upscale_studio_status"][0]["backend"], "core")
                self.assertNotIn("SeedVR2VideoUpscaler", [item["class_type"] for item in graph.values()])

    def test_explicit_external_and_migration_sentinels_fail_before_models_or_graph_creation(self):
        for changes in [
            {"backend": "external"}, {"backend": " EXTERNAL "},
            {"core_model": FEATURE.REMOVED_EXTERNAL_SELECTION}, {"core_vae": FEATURE.REMOVED_EXTERNAL_SELECTION},
        ]:
            with self.subTest(changes=changes), self.assertRaisesRegex(ValueError, "External SeedVR2 was removed.*Select an installed native"):
                UPSCALER.execute(**self.arguments(image=object(), **changes))
        self.capability.assert_not_called()
        self.dtype.assert_not_called()
        self.graph_factory.assert_not_called()

    def test_external_nodes_alone_never_replace_missing_native_capabilities(self):
        external = {name: object() for name in ["SeedVR2LoadDiTModel", "SeedVR2LoadVAEModel", "SeedVR2VideoUpscaler"]}
        with patch.object(FEATURE, "_core_capability", wraps=ORIGINAL_CAPABILITY), \
                patch.object(FEATURE, "_runtime_node_mappings", return_value=external), \
                patch.object(FEATURE, "_core_model_options", return_value=[self.arguments()["core_model"]]), \
                patch.object(FEATURE, "_core_vae_options", return_value=[self.arguments()["core_vae"]]):
            for backend in [None, "auto", "core"]:
                with self.subTest(backend=backend), self.assertRaisesRegex(RuntimeError, "native SeedVR2 backend is unavailable.*missing native nodes"):
                    UPSCALER.execute(**self.arguments(backend=backend))
        self.dtype.assert_not_called()
        self.graph_factory.assert_not_called()

    def test_single_graph_keeps_capped_scale_sampler_tile_and_zero_seed_override(self):
        result = UPSCALER.execute(**self.arguments(seed=0))
        graph = result.expand
        sampler = graph["core_sampler"]["inputs"]
        self.assertEqual(sampler["seed"], 0)
        self.assertEqual([sampler[key] for key in ["steps", "cfg", "sampler_name", "scheduler", "denoise"]], [7, 3.5, "dpmpp_2m", "karras", 1.0])
        self.assertEqual(graph["core_resize"]["inputs"]["scale_by"], 2048 / 1536)
        self.assertEqual(graph["core_model_loader"]["inputs"]["weight_dtype"], "fp8_e4m3fn")
        for name in ["core_encode", "core_decode"]:
            self.assertEqual(graph[name]["inputs"]["tile_size"], 512)
            self.assertEqual(graph[name]["inputs"]["overlap"], 64)
            self.assertEqual(graph[name]["inputs"]["temporal_size"], 4096)
            self.assertEqual(graph[name]["inputs"]["temporal_overlap"], 8)
        self.assertEqual(graph["core_postprocess"]["inputs"]["color_correction_method"], "wavelet")
        self.assertEqual(result.result, (["core_postprocess", 0],))
        status = result.ui["upscale_studio_status"][0]
        self.assertEqual(status["target_size"], "1364 x 2048")
        self.assertEqual(status["vae_mode"], "tiled")
        self.assertEqual(status["status"], "prepared")
        self.assertEqual(status["backend_seed"], 0)
        self.assertEqual(status["seed_source"], "linked")

    def test_image_batch_preserves_source_order_shared_loaders_and_full_uint64_seed(self):
        seed = 9223372036854775817
        result = UPSCALER.execute(**self.arguments(image=SimpleNamespace(ndim=4, shape=(3, 16, 24, 3)), seed_value=seed))
        graph = result.expand
        self.assertEqual(sum(item["class_type"] == "UNETLoader" for item in graph.values()), 1)
        self.assertEqual(sum(item["class_type"] == "VAELoader" for item in graph.values()), 1)
        selected = [item["inputs"] for item in graph.values() if item["class_type"] == "ImageFromBatch"]
        self.assertEqual([item["batch_index"] for item in selected], [0, 1, 2])
        self.assertEqual([item["length"] for item in selected], [1, 1, 1])
        self.assertEqual([item["inputs"]["seed"] for item in graph.values() if item["class_type"] == "KSampler"], [seed] * 3)
        self.assertEqual(graph["core_batch_1_merge"]["inputs"], {"image1": ["core_batch_0_core_postprocess", 0], "image2": ["core_batch_1_core_postprocess", 0]})
        self.assertEqual(graph["core_batch_2_merge"]["inputs"], {"image1": ["core_batch_1_merge", 0], "image2": ["core_batch_2_core_postprocess", 0]})
        self.assertEqual(result.result, (["core_batch_2_merge", 0],))
        self.assertEqual(result.ui["upscale_studio_status"][0]["backend_seed"], seed)

    def test_invalid_controls_fail_before_graph_building(self):
        for changes in [
            {"image": object()}, {"image": SimpleNamespace(ndim=4, shape=(0, 16, 24, 3))},
            {"scale_mode": "custom", "custom_scale": float("nan")}, {"tile_size": 32},
            {"tile_overlap": 512}, {"tile_size": -1}, {"max_edge": 1},
            {"tile_size": 0, "tile_overlap": -1},
            {"color_correction": "unsupported"}, {"backend": "invalid"},
        ]:
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                UPSCALER.execute(**self.arguments(**changes))
        with self.assertRaisesRegex(TypeError, "Unsupported Upscale Studio input"):
            UPSCALER.execute(**self.arguments(new_unknown_control=True))
        self.graph_factory.assert_not_called()

    def test_auto_vae_uses_native_memory_handling_without_forwarding_manual_tile_controls(self):
        result = UPSCALER.execute(**self.arguments(tile_size=0, tile_overlap=128))
        graph = result.expand
        self.assertEqual(graph["core_encode"], {
            "class_type": "VAEEncode", "inputs": {"pixels": ["core_preprocess", 0], "vae": ["core_vae_loader", 0]},
        })
        self.assertEqual(graph["core_decode"], {
            "class_type": "VAEDecode", "inputs": {"samples": ["core_sampler", 0], "vae": ["core_vae_loader", 0]},
        })
        self.assertEqual(result.ui["upscale_studio_status"][0]["vae_mode"], "auto")
        self.capability.assert_called_once_with(self.arguments()["core_model"], self.arguments()["core_vae"], 0)

    def test_auto_batch_preserves_independent_images_and_shared_loaders(self):
        result = UPSCALER.execute(**self.arguments(tile_size=0, image=SimpleNamespace(ndim=4, shape=(2, 21, 33, 3))))
        graph = result.expand
        self.assertEqual(sum(item["class_type"] == "VAEEncode" for item in graph.values()), 2)
        self.assertEqual(sum(item["class_type"] == "VAEDecode" for item in graph.values()), 2)
        self.assertEqual(sum(item["class_type"] == "UNETLoader" for item in graph.values()), 1)
        self.assertEqual(sum(item["class_type"] == "VAELoader" for item in graph.values()), 1)
        selected = [item["inputs"] for item in graph.values() if item["class_type"] == "ImageFromBatch"]
        self.assertEqual([item["batch_index"] for item in selected], [0, 1])

    def test_capabilities_require_only_the_selected_vae_mode(self):
        common = {name: object() for name in FEATURE.CORE_NODE_IDS}
        models = [self.arguments()["core_model"]]
        vaes = [self.arguments()["core_vae"]]
        with patch.object(FEATURE, "_core_model_options", return_value=models), \
                patch.object(FEATURE, "_core_vae_options", return_value=vaes):
            for mode, present, missing in [(0, FEATURE.CORE_AUTO_VAE_NODE_IDS, FEATURE.CORE_TILED_VAE_NODE_IDS),
                                           (1024, FEATURE.CORE_TILED_VAE_NODE_IDS, FEATURE.CORE_AUTO_VAE_NODE_IDS)]:
                with self.subTest(mode=mode), patch.object(FEATURE, "_runtime_node_mappings", return_value={**common, **dict.fromkeys(present, object())}):
                    self.assertTrue(ORIGINAL_CAPABILITY(models[0], vaes[0], mode)[0])
                    ready, reason = ORIGINAL_CAPABILITY(models[0], vaes[0], 1024 if mode == 0 else 0)
                    self.assertFalse(ready)
                    for name in missing:
                        self.assertIn(name, reason)


ORIGINAL_CAPABILITY = FEATURE._core_capability


class NativePrecisionTests(TestCase):
    def checkpoint(self, directory, filename, tensors):
        offset = 0
        header = {"__metadata__": {"format": "pt"}}
        for name, dtype, size in tensors:
            element_size = 2 if dtype == "BF16" else 1
            header[name] = {"dtype": dtype, "shape": [size // element_size], "data_offsets": [offset, offset + size]}
            offset += size
        content = json.dumps(header).encode("utf-8")
        path = Path(directory) / filename
        path.write_bytes(len(content).to_bytes(8, "little") + content + bytes(offset))
        return path

    def decision(self, path, flags=(), options=None):
        with patch.object(FEATURE, "_core_model_path", return_value=path), \
                patch.object(FEATURE, "_global_unet_precision_flags", return_value=flags), \
                patch.object(FEATURE, "_runtime_input_options", return_value=options or ["default", "fp8_e4m3fn", "fp8_e4m3fn_fast", "fp8_e5m2"]), \
                patch.object(FEATURE, "_supports_core_fp8_compute", return_value=True):
            return FEATURE._core_weight_dtype_decision(path.name)

    def test_new_int8_and_bf16_checkpoints_keep_native_loader_precision_even_with_fp8_filenames(self):
        with TemporaryDirectory(prefix="awiw-native-precision-") as directory:
            for dtype in ["I8", "BF16"]:
                with self.subTest(dtype=dtype):
                    path = self.checkpoint(directory, "seedvr2_fp8.safetensors", [("diffusion_model.weight", dtype, 2000)])
                    result = self.decision(path)
                    self.assertEqual(result["weight_dtype"], "default")
                    self.assertEqual(result["checkpoint_dtype"], dtype)

    def test_fp8_with_quantization_scales_is_not_misidentified_as_native_fp8_storage(self):
        with TemporaryDirectory(prefix="awiw-native-precision-") as directory:
            path = self.checkpoint(directory, "seedvr2.safetensors", [
                ("diffusion_model.weight", "F8_E4M3", 2000), ("diffusion_model.weight_scale", "BF16", 4),
            ])
            self.assertIsNone(FEATURE._safetensors_majority_dtype(path))
            self.assertEqual(self.decision(path)["weight_dtype"], "default")

    def test_verified_fp8_uses_compatible_storage_without_enabling_the_distinct_fast_path(self):
        with TemporaryDirectory(prefix="awiw-native-precision-") as directory:
            path = self.checkpoint(directory, "seedvr2.safetensors", [
                ("diffusion_model.weight", "F8_E4M3", 2000), ("positive_conditioning", "BF16", 4),
            ])
            self.assertEqual(self.decision(path)["weight_dtype"], "fp8_e4m3fn")
            self.assertEqual(self.decision(path, options=["default", "fp8_e4m3fn_fast"])["weight_dtype"], "default")

    def test_explicit_precision_and_unsupported_devices_remain_authoritative(self):
        with TemporaryDirectory(prefix="awiw-native-precision-") as directory:
            path = self.checkpoint(directory, "seedvr2.safetensors", [("diffusion_model.weight", "F8_E4M3", 2000)])
            for flags in [("force_fp32",), ("fp16_unet",), ("fp8_e5m2_unet",)]:
                with self.subTest(flags=flags):
                    self.assertEqual(self.decision(path, flags)["weight_dtype"], "default")
            # Device support is checked before the dtype choice, without GPU work.
            with patch.object(FEATURE, "_core_model_path", return_value=path), \
                    patch.object(FEATURE, "_global_unet_precision_flags", return_value=()), \
                    patch.object(FEATURE, "_runtime_input_options", return_value=["default", "fp8_e4m3fn"]), \
                    patch.object(FEATURE, "_supports_core_fp8_compute", return_value=False):
                self.assertEqual(FEATURE._core_weight_dtype_decision(path.name)["weight_dtype"], "default")

if __name__ == "__main__":
    main()
