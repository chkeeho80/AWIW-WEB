"""Native TextGenerate contracts and Prompt Generator finalization; no weights."""

import importlib.util
import inspect
import sys
from contextlib import ExitStack
from pathlib import Path
from types import ModuleType, SimpleNamespace
from unittest import TestCase, main
from unittest.mock import patch

sys.dont_write_bytecode = True
PACK = Path(__file__).resolve().parents[1] / "resources/awiw-comfy-nodes"
PACKAGE = "awiw_prompt_textgen_fixture"
sys.path.insert(0, str(PACK))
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


FEATURE = load(".features.PromptGenerator", PACK / "features/PromptGenerator/__init__.py", True)
NODE = load(".nodes.prompt_generator", PACK / "nodes/prompt_generator.py")


def field(kind):
    return SimpleNamespace(
        Input=lambda name, **options: SimpleNamespace(name=name, kind=kind, options=options),
        Output=lambda name, **options: SimpleNamespace(name=name, kind=kind, options=options),
    )


API = SimpleNamespace(io=SimpleNamespace(
    ComfyNode=type("ComfyNode", (), {}), String=field("STRING"), Combo=field("COMBO"),
    Boolean=field("BOOLEAN"), Float=field("FLOAT"), Int=field("INT"),
    Hidden=SimpleNamespace(extra_pnginfo="extra_pnginfo", unique_id="unique_id"),
    Schema=lambda **values: SimpleNamespace(**values),
    NodeOutput=lambda *values, **options: SimpleNamespace(result=values, **options),
))
GENERATOR = NODE.create_prompt_generator(API)
FINALIZER = NODE.create_prompt_generator_finalizer(API)
OLD_FINALIZER_INPUTS = [
    "generated_text", "user_prompt", "strip_reasoning", "trim_output", "cleanup_output",
    "replacement_rules", "match_case", "whole_words", "sort_longest", "newline_mode",
    "normalize_spaces", "clean_commas", "remove_invisible", "unicode_form", "trim_edges",
    "default_system_used", "seed", "seed_source", "parent_unique_id",
]
PUBLIC_INPUTS = [
    "mode", "clip_name", "clip_type", "device", "max_length", "sampling_enabled",
    "temperature", "top_k", "top_p", "min_p", "repetition_penalty", "seed_value",
    "presence_penalty", "thinking", "use_default_template", "strip_reasoning", "trim_output",
    "cleanup_output", "replacement_rules", "match_case", "whole_words", "sort_longest",
    "newline_mode", "normalize_spaces", "clean_commas", "remove_invisible", "unicode_form",
    "trim_edges", "provider", "ollama_model", "system_prompt", "user_prompt", "seed",
]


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


class NativeTextGenerateTests(TestCase):
    def setUp(self):
        self.patches = ExitStack()
        self.addCleanup(self.patches.close)
        self.graph = RecordingGraph()
        self.graph_factory = self.patches.enter_context(
            patch.object(FEATURE, "_graph_builder_class", return_value=lambda: self.graph)
        )
        self.patches.enter_context(patch.object(FEATURE, "_clip_name_options", return_value=["native/qwen.safetensors"]))
        self.patches.enter_context(patch.object(FEATURE, "_clip_type_options", return_value=["krea2"]))
        self.patches.enter_context(patch.object(FEATURE, "_text_encoder_architecture", return_value="QWEN3VL_4B"))

    def arguments(self, **changes):
        return {
            "mode": "generate", "clip_name": "native/qwen.safetensors", "clip_type": "krea2",
            "device": "cpu", "max_length": 256, "sampling_enabled": True, "temperature": 0.7,
            "top_k": 64, "top_p": 0.95, "min_p": 0.05, "repetition_penalty": 1.05,
            "seed_value": 91, "presence_penalty": 0.2, "thinking": True,
            "use_default_template": True, "strip_reasoning": True, "trim_output": True,
            "system_prompt": "  Keep the image details.\n\n  ", "user_prompt": "  고양이\nunder soft light  ",
            "unique_id": "7", **changes,
        }

    def finalize(self, generated_text="  finished image prompt  ", **changes):
        return FEATURE._finalize_prompt_generation(
            **{"generated_text": generated_text, "user_prompt": "  original image prompt  ",
               "strip_reasoning": True, "trim_output": True, "default_system_used": False,
               "seed": 91, "seed_source": "local", **changes}
        )

    def execute(self, capabilities=(True, True), **changes):
        with patch.object(FEATURE, "_native_textgen_capabilities", return_value=capabilities):
            return FEATURE._execute_prompt_generator(**self.arguments(**changes))

    def test_current_native_schema_separates_roles_and_preserves_user_and_custom_system_text(self):
        args = self.arguments()
        result = self.execute()
        expanded = result["expand"]
        self.assertEqual(list(expanded), ["clip_loader", "generate", "finalize"])
        generation = expanded["generate"]["inputs"]
        self.assertEqual(generation["prompt"], args["user_prompt"])
        self.assertEqual(generation["system_prompt"], args["system_prompt"])
        self.assertEqual(generation["clip"], ["clip_loader", 0])
        self.assertEqual(generation["sampling_mode.seed"], 91)
        self.assertEqual(generation["sampling_mode.temperature"], 0.7)
        self.assertTrue(generation["use_default_template"])
        self.assertTrue(generation["thinking"])
        finalization = expanded["finalize"]["inputs"]
        self.assertEqual(finalization["generated_text"], ["generate", 0])
        self.assertEqual(finalization["generated_reasoning"], ["generate", 1])
        self.assertEqual(finalization["user_prompt"], args["user_prompt"])
        self.assertEqual(finalization["parent_unique_id"], "7")
        self.assertEqual(result["result"], (["finalize", 0],))

    def test_default_system_removes_only_its_trailing_legacy_user_marker(self):
        for system in (None, "", " \n "):
            with self.subTest(system=system):
                self.graph.records.clear()
                expanded = self.execute(system_prompt=system)["expand"]
                native_system = expanded["generate"]["inputs"]["system_prompt"]
                self.assertEqual(native_system, FEATURE.DEFAULT_SYSTEM_PROMPT.removesuffix("\n\nUser's Input:"))
                self.assertTrue(expanded["finalize"]["inputs"]["default_system_used"])
        self.graph.records.clear()
        custom = "Custom rules\n\nUser's Input:"
        self.assertEqual(self.execute(system_prompt=custom)["expand"]["generate"]["inputs"]["system_prompt"], custom)

    def test_raw_template_keeps_existing_joined_prompt_and_does_not_send_separate_system(self):
        args = self.arguments(use_default_template=False)
        generation = self.execute(use_default_template=False)["expand"]["generate"]["inputs"]
        self.assertEqual(generation["prompt"], args["system_prompt"].rstrip() + "\n\n" + args["user_prompt"].lstrip())
        self.assertFalse(generation["use_default_template"])
        self.assertFalse(generation.get("system_prompt", ""))
        self.graph.records.clear()
        default_generation = self.execute(use_default_template=False, system_prompt=None)["expand"]["generate"]["inputs"]
        self.assertEqual(default_generation["prompt"], FEATURE.DEFAULT_SYSTEM_PROMPT + "\n\n" + args["user_prompt"].lstrip())

    def test_legacy_schema_combines_roles_and_never_connects_unavailable_output_one(self):
        args = self.arguments()
        expanded = self.execute(capabilities=(False, False))["expand"]
        generation = expanded["generate"]["inputs"]
        self.assertEqual(generation["prompt"], args["system_prompt"].rstrip() + "\n\n" + args["user_prompt"].lstrip())
        self.assertNotIn("system_prompt", generation)
        self.assertEqual(expanded["finalize"]["inputs"]["generated_text"], ["generate", 0])
        self.assertNotIn("generated_reasoning", expanded["finalize"]["inputs"])
        self.graph.records.clear()
        legacy_default = self.execute(capabilities=(False, False), system_prompt=None)["expand"]["generate"]["inputs"]
        self.assertEqual(legacy_default["prompt"], FEATURE.DEFAULT_SYSTEM_PROMPT + "\n\n" + args["user_prompt"].lstrip())

    def test_role_and_reasoning_capabilities_are_independent(self):
        modern_single = self.execute(capabilities=(True, False))["expand"]
        self.assertEqual(modern_single["generate"]["inputs"]["system_prompt"], self.arguments()["system_prompt"])
        self.assertNotIn("generated_reasoning", modern_single["finalize"]["inputs"])
        self.graph.records.clear()
        old_split = self.execute(capabilities=(False, True))["expand"]
        self.assertNotIn("system_prompt", old_split["generate"]["inputs"])
        self.assertEqual(old_split["finalize"]["inputs"]["generated_reasoning"], ["generate", 1])

    def test_unsupported_encoder_architecture_keeps_combined_prompt(self):
        for architecture in ("", "T5_XXL", "QWEN3_8B"):
            with self.subTest(architecture=architecture):
                self.graph.records.clear()
                with patch.object(FEATURE, "_text_encoder_architecture", return_value=architecture):
                    generation = self.execute()["expand"]["generate"]["inputs"]
                args = self.arguments()
                self.assertEqual(generation["prompt"], args["system_prompt"].rstrip() + "\n\n" + args["user_prompt"].lstrip())
                self.assertNotIn("system_prompt", generation)

    def test_matching_encoder_architecture_and_clip_type_are_both_required_for_role_support(self):
        with patch.object(FEATURE, "_clip_type_options", return_value=["krea2", "stable_diffusion", "ltxv"]):
            for architecture, clip_type, supported in (
                ("QWEN3VL_4B", "krea2", True),
                ("QWEN3VL_4B", "stable_diffusion", False),
                ("GEMMA_4_E4B", "stable_diffusion", True),
                ("GEMMA_4_E4B", "krea2", False),
                ("GEMMA_3_12B", "ltxv", True),
                ("GEMMA_3_12B", "stable_diffusion", False),
            ):
                with self.subTest(architecture=architecture, clip_type=clip_type):
                    self.graph.records.clear()
                    with patch.object(FEATURE, "_text_encoder_architecture", return_value=architecture):
                        generation = self.execute(clip_type=clip_type)["expand"]["generate"]["inputs"]
                    self.assertEqual("system_prompt" in generation, supported)

    def test_raw_chat_markers_in_either_prompt_retain_the_existing_combined_payload(self):
        for marker in ("<|im_start|>", "<start_of_turn>", "<|turn>"):
            for key in ("system_prompt", "user_prompt"):
                with self.subTest(marker=marker, prompt=key):
                    self.graph.records.clear()
                    changes = {key: " \n " + marker + "raw chat payload"}
                    args = self.arguments(**changes)
                    generation = self.execute(**changes)["expand"]["generate"]["inputs"]
                    self.assertEqual(generation["prompt"], args["system_prompt"].rstrip() + "\n\n" + args["user_prompt"].lstrip())
                    self.assertNotIn("system_prompt", generation)
                    self.assertTrue(generation["use_default_template"])

    def test_expanded_graph_finalizer_returns_output_zero_and_tracks_output_one_without_leaking_it(self):
        expanded = self.execute(strip_reasoning=False, seed=123)["expand"]
        arguments = dict(expanded["finalize"]["inputs"])
        generated = ["  final prompt from native output zero  ", "secret thought from native output one"]
        for name in ("generated_text", "generated_reasoning"):
            reference = arguments[name]
            self.assertEqual(reference[0], "generate")
            arguments[name] = generated[reference[1]]
        result = FINALIZER.execute(**arguments)
        self.assertEqual(result.result, ("final prompt from native output zero",))
        self.assertTrue(result.ui["prompt_generator_reasoning_removed"][0])
        self.assertEqual(result.ui["prompt_generator_seed"], [123])
        self.assertEqual(result.ui["prompt_generator_seed_source"], ["linked"])
        self.assertNotIn("secret thought", str(result))

    def test_native_capabilities_follow_registered_legacy_and_current_input_output_schemas(self):
        class ModernNative:
            RETURN_TYPES = ("STRING", "STRING")
            RETURN_NAMES = ("generated_text", "thinking")

            @classmethod
            def INPUT_TYPES(cls):
                return {"required": {"prompt": ("STRING",)}, "optional": {"system_prompt": ("STRING",)}}

        class LegacyNative:
            RETURN_TYPES = ("STRING",)
            RETURN_NAMES = ("generated_text",)

            @classmethod
            def INPUT_TYPES(cls):
                return {"required": {"prompt": ("STRING",)}}

        registry = ModuleType("nodes")
        for native, expected in ((ModernNative, (True, True)), (LegacyNative, (False, False))):
            with self.subTest(native=native.__name__):
                registry.NODE_CLASS_MAPPINGS = {"TextGenerate": native}
                with patch.dict(sys.modules, {"nodes": registry}):
                    self.assertEqual(FEATURE._native_textgen_capabilities(), expected)
        registry.NODE_CLASS_MAPPINGS = {}
        with patch.dict(sys.modules, {"nodes": registry}):
            self.assertEqual(FEATURE._native_textgen_capabilities(), (False, False))

    def test_native_capability_detection_does_not_mislabel_an_unrelated_second_output(self):
        class OtherSecondOutput:
            RETURN_TYPES = ("STRING", "STRING")
            RETURN_NAMES = ("generated_text", "metadata")

            @classmethod
            def INPUT_TYPES(cls):
                return {"required": {"prompt": ("STRING",), "system_prompt": ("STRING",)}}

        registry = ModuleType("nodes")
        registry.NODE_CLASS_MAPPINGS = {"TextGenerate": OtherSecondOutput}
        with patch.dict(sys.modules, {"nodes": registry}):
            self.assertEqual(FEATURE._native_textgen_capabilities(), (True, False))
            OtherSecondOutput.RETURN_TYPES = ("STRING", "INT")
            OtherSecondOutput.RETURN_NAMES = ("generated_text", "thinking")
            self.assertEqual(FEATURE._native_textgen_capabilities(), (True, False))

    def test_internal_reasoning_input_is_optional_and_appended_without_reordering_old_inputs(self):
        schema = FINALIZER.define_schema()
        self.assertEqual([item.name for item in schema.inputs], [*OLD_FINALIZER_INPUTS, "generated_reasoning"])
        reasoning = schema.inputs[-1]
        self.assertEqual(reasoning.kind, "STRING")
        self.assertTrue(reasoning.options.get("optional"))
        self.assertEqual(reasoning.options.get("default"), "")
        parameters = inspect.signature(FEATURE._finalize_prompt_generation).parameters
        self.assertEqual(list(parameters)[-1], "generated_reasoning")
        self.assertEqual(parameters["generated_reasoning"].default, "")

    def test_public_schema_preserves_its_widgets_sockets_and_single_prompt_output(self):
        with patch.object(NODE, "_clip_type_options", return_value=["krea2"]), \
                patch.object(NODE, "_clip_schema_choices", return_value=(["native/qwen.safetensors"], "native/qwen.safetensors", "krea2")):
            schema = GENERATOR.define_schema()
        self.assertEqual([item.name for item in schema.inputs], PUBLIC_INPUTS)
        self.assertEqual([item.name for item in schema.outputs], ["prompt"])
        self.assertEqual([item.name for item in FINALIZER.define_schema().outputs], ["prompt"])

    def test_separate_native_thinking_never_becomes_final_text_with_either_strip_setting(self):
        for strip in (False, True):
            with self.subTest(strip_reasoning=strip):
                result = self.finalize(generated_reasoning="private native thinking", strip_reasoning=strip)
                self.assertEqual(result["result"], ("finished image prompt",))
                self.assertEqual(result["ui"]["prompt_generator_value"], ["finished image prompt"])
                self.assertTrue(result["ui"]["prompt_generator_reasoning_removed"][0])
                self.assertNotIn("private", str(result))

    def test_empty_native_thinking_does_not_claim_reasoning_removal(self):
        for reasoning in ("", "  \n  "):
            with self.subTest(reasoning=reasoning):
                result = self.finalize(generated_reasoning=reasoning)
                self.assertFalse(result["ui"]["prompt_generator_reasoning_removed"][0])

    def test_existing_inline_reasoning_strip_and_preserve_behavior_is_retained(self):
        text = "<think>legacy thought</think>\n  real image prompt  "
        stripped = self.finalize(text)
        self.assertEqual(stripped["result"], ("real image prompt",))
        self.assertTrue(stripped["ui"]["prompt_generator_reasoning_removed"][0])
        kept = self.finalize(text, strip_reasoning=False)
        self.assertEqual(kept["result"], (text.strip(),))
        self.assertFalse(kept["ui"]["prompt_generator_reasoning_removed"][0])
        separate = self.finalize(text, strip_reasoning=False, generated_reasoning="native channel thought")
        self.assertEqual(separate["result"], (text.strip(),))
        self.assertTrue(separate["ui"]["prompt_generator_reasoning_removed"][0])
        self.assertNotIn("native channel thought", str(separate))

    def test_reasoning_only_native_result_falls_back_to_user_prompt_and_does_not_leak_thinking(self):
        result = self.finalize(" \n ", generated_reasoning="reasoning only")
        self.assertEqual(result["result"], ("original image prompt",))
        self.assertEqual(result["ui"]["prompt_generator_status"], ["fallback"])
        self.assertTrue(result["ui"]["prompt_generator_reasoning_removed"][0])

    def test_legacy_finalizer_calls_without_native_reasoning_remain_valid(self):
        result = FEATURE._finalize_prompt_generation(" old call ", "user", True, True, False, 9, "linked")
        self.assertEqual(result["result"], ("old call",))
        self.assertEqual(result["ui"]["prompt_generator_seed"], [9])
        self.assertEqual(result["ui"]["prompt_generator_seed_source"], ["linked"])

    def test_finalizer_cleanup_still_runs_on_generated_text_only(self):
        result = self.finalize("  cat\nsoft light  ", generated_reasoning="dog", cleanup_output=True)
        self.assertEqual(result["result"], ("cat, soft light",))
        self.assertTrue(result["ui"]["prompt_generator_cleanup_enabled"][0])
        self.assertNotIn("dog", str(result))

    def test_direct_mode_preserves_user_text_and_bypasses_models_graph_and_ollama(self):
        args = self.arguments(mode="direct", clip_name="removed", clip_type="obsolete", provider="removed",
                              user_prompt="  exact direct\ntext  ", system_prompt=object(), trim_output=True)
        with patch.object(FEATURE, "_validate_mode_and_model_choices", side_effect=AssertionError("Direct model bypass")), \
                patch.object(FEATURE._prompt_ai_client, "generate", side_effect=AssertionError("Direct provider bypass")):
            result = FEATURE._execute_prompt_generator(**args)
        self.assertEqual(result["result"], (args["user_prompt"],))
        self.assertEqual(result["ui"]["prompt_generator_status"], ["direct"])
        self.graph_factory.assert_not_called()

    def test_ollama_default_system_and_user_remain_separate_and_skip_native_graph(self):
        args = self.arguments(provider="ollama", ollama_model="qwen-local", system_prompt=None, sampling_enabled=False)
        with patch.object(FEATURE._prompt_ai_client, "generate", return_value={"prompt": "<think>legacy thought</think> final image"}) as generate:
            result = FEATURE._execute_prompt_generator(**args)
        self.assertEqual(generate.call_args.args, (FEATURE.DEFAULT_SYSTEM_PROMPT.removesuffix("\n\nUser's Input:"), args["user_prompt"]))
        self.assertEqual(generate.call_args.kwargs["preferred_model"], "qwen-local")
        self.assertEqual(generate.call_args.kwargs["options"]["temperature"], 0)
        self.assertEqual(generate.call_args.kwargs["options"]["seed"], 91)
        self.assertTrue(generate.call_args.kwargs["thinking"])
        self.assertEqual(result["result"], ("final image",))
        self.graph_factory.assert_not_called()


if __name__ == "__main__":
    main()
