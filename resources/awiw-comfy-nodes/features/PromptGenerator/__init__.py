"""Generate a prompt through ComfyUI's core text-generation graph."""

from __future__ import annotations

import asyncio
import importlib
import os
import re
from collections.abc import Iterable
from typing import Any

try:
    from ..._awiw_core.asset_names import recover_catalog_name
    from ..._awiw_core.prompt_ai import OllamaPromptClient
    from ..PromptCleanup import _execute_prompt_cleanup
except ImportError:  # Direct imports used by tests and standalone tooling.
    from _awiw_core.asset_names import recover_catalog_name
    from _awiw_core.prompt_ai import OllamaPromptClient
    from features.PromptCleanup import _execute_prompt_cleanup


NODE_ID = "Anythingwhatiwant_PromptGenerator"
FINALIZER_NODE_ID = "Anythingwhatiwant_PromptGeneratorFinalize"
COPY_STATE_KEY = "awiw_prompt_generator_state"
AI_STATUS_ROUTE = "/anythingwhatiwant/prompt-generator/ai/status"
MAX_SEED = 0xFFFFFFFFFFFFFFFF
MAX_STORED_CHARS = 262_144
DEFAULT_SYSTEM_PROMPT = """You are an expert prompt editor for text-to-image models. Expand or refine the user's input into one effective, ready-to-use image-generation prompt.

Before answering, silently determine:
- the core subject, action, mood, and spatial relationships
- an appropriate visual style, medium, lighting approach, composition, and framing
- which concrete details will improve clarity for a text-to-image model without changing the user's intent

Follow these rules strictly:

1. FAITHFULNESS FIRST
Preserve all explicitly stated subjects, actions, colors, quantities, attributes, relationships, and spatial arrangements. Do not contradict, remove, or replace important user details.

2. CONTROLLED EXPANSION
Add only details that naturally clarify or strengthen the existing concept. Do not invent unrelated objects, props, characters, animals, narrative events, clothing, colors, materials, or environmental features unless they are clearly implied or necessary to make the scene coherent.

3. PRACTICAL T2I PHRASING
Write language that a text-to-image model can parse clearly. Keep each subject associated with its own attributes and actions. Describe poses, interactions, foreground and background placement, camera framing, and spatial relationships in grounded, unambiguous terms.

4. RESPECT THE INPUT'S DETAIL LEVEL
If the input is brief, expand it carefully with suitable composition, lighting, atmosphere, and stylistic direction. If it is already detailed, lightly polish, organize, and finalize it rather than rewriting or overloading it.

5. PRESERVE THE REQUESTED MEDIUM
Honor any explicitly requested medium, such as photograph, illustration, painting, sketch, collage, sculpture, anime artwork, or 3D render. Do not replace it with another medium.

6. STYLE SELECTION
When no style or medium is specified, silently choose one coherent visual direction that best supports the subject and mood. Do not present alternatives or planning notes in the output.

7. VISIBLE TEXT
When the user requests visible words, signage, labels, quotes, or typography, reproduce the exact requested wording inside quotation marks and describe its placement and visual treatment clearly. Do not add visible text when none was requested.

8. HUMAN DEPICTION
Preserve the user's requested body type, pose, clothing, expression, and presentation. Do not introduce unnecessary nudity or expose intimate anatomy unless explicitly requested.

9. OUTPUT FORMAT
Return only one cohesive English prompt paragraph, ready for immediate image generation. Do not output analysis, reasoning, planning, headings, bullet points, JSON, markdown, labels, wrappers, or multiple alternatives.

User's Input:"""

_MODES = ("generate", "direct")
_PROVIDERS = ("builtin", "ollama")
_DEVICES = ("default", "cpu")
_FALLBACK_CLIP_TYPES = ("krea2",)
_GENERATIVE_ENCODER_RECIPES = (
    ("QWEN3VL_4B", "krea2"),
    ("GEMMA_4_E4B", "stable_diffusion"),
    ("GEMMA_4_E2B", "stable_diffusion"),
    ("GEMMA_4_12B", "stable_diffusion"),
    ("GEMMA_4_31B", "stable_diffusion"),
)
_TEXT_ENCODER_ARCHITECTURE_CACHE: dict[str, tuple[int, int, str]] = {}
_PREVIEW_LIMIT = 640
_REASONING_BLOCK = re.compile(
    r"<(think|thinking)>.*?</\1>",
    flags=re.IGNORECASE | re.DOTALL,
)
_prompt_ai_client = OllamaPromptClient()
web = None


async def _route_prompt_ai_status(_request: Any):
    """Expose the node's own bounded local provider discovery without a web app."""

    payload = await asyncio.to_thread(_prompt_ai_client.status)
    return web.json_response(payload, headers={"Cache-Control": "no-store"})


def _register_routes() -> bool:
    try:
        from aiohttp import web as aiohttp_web
        from server import PromptServer
    except ImportError:
        return False
    server = getattr(PromptServer, "instance", None)
    routes = getattr(server, "routes", None) if server is not None else None
    if routes is None:
        return False
    global web
    web = aiohttp_web
    marker = "_anythingwhatiwant_prompt_generator_ai_routes_v1"
    if not getattr(server, marker, False):
        routes.get(AI_STATUS_ROUTE)(_route_prompt_ai_status)
        setattr(server, marker, True)
    return True


def _clip_name_options() -> list[str]:
    """Read the live text-encoder list without making Comfy a module dependency."""

    try:
        folder_paths = importlib.import_module("folder_paths")
        values = folder_paths.get_filename_list("text_encoders")
        if not isinstance(values, (list, tuple)):
            raise TypeError("text encoder choices must be a sequence")
        return list(
            dict.fromkeys(value for value in values if isinstance(value, str))
        )
    except (ImportError, AttributeError, TypeError):
        return []
    except Exception:
        # INPUT_TYPES is queried during discovery.  A broken or not-yet-ready
        # model path should not prevent this node pack from importing.
        return []


class _TensorShape:
    """Minimal tensor view needed by ComfyUI's encoder detector."""

    __slots__ = ("shape",)

    def __init__(self, shape: Any):
        self.shape = tuple(shape)


class _SafeTensorHeader:
    """Expose safetensors keys and shapes without loading model weights."""

    def __init__(self, handle: Any):
        self._handle = handle
        self._keys = frozenset(handle.keys())

    def __contains__(self, key: object) -> bool:
        return key in self._keys

    def __getitem__(self, key: str) -> _TensorShape:
        if key not in self._keys:
            raise KeyError(key)
        return _TensorShape(self._handle.get_slice(key).get_shape())

    def __iter__(self):
        return iter(self._keys)

    def __len__(self) -> int:
        return len(self._keys)


def _text_encoder_architecture(clip_name: str) -> str:
    """Detect one encoder through ComfyUI's own tensor-key classifier.

    Prompt Generator needs a causal/multimodal language model because core
    ``TextGenerate`` calls ``CLIP.generate``.  The text-encoder catalog also
    contains conditioning-only CLIP and T5 weights, so catalog order is not a
    safe default.  Reading only a safetensors header keeps schema discovery
    cheap and avoids guessing from filenames.
    """

    try:
        folder_paths = importlib.import_module("folder_paths")
        full_path = folder_paths.get_full_path("text_encoders", clip_name)
        if not isinstance(full_path, str):
            return ""
        normalized_path = os.path.normcase(os.path.abspath(full_path))
        stat = os.stat(normalized_path)
        signature = (int(stat.st_mtime_ns), int(stat.st_size))
    except Exception:
        # Discovery can run while model roots are still starting or changing.
        # A transient import/path/stat failure must be retried on the next call.
        return ""

    cached = _TEXT_ENCODER_ARCHITECTURE_CACHE.get(normalized_path)
    if cached is not None and cached[:2] == signature:
        return cached[2]

    if not normalized_path.lower().endswith(".safetensors"):
        _TEXT_ENCODER_ARCHITECTURE_CACHE[normalized_path] = (*signature, "")
        return ""

    try:
        safe_open = getattr(importlib.import_module("safetensors"), "safe_open")
        detect_te_model = getattr(
            importlib.import_module("comfy.sd"),
            "detect_te_model",
        )
        with safe_open(normalized_path, framework="pt", device="cpu") as handle:
            detected = detect_te_model(_SafeTensorHeader(handle))
        architecture = str(getattr(detected, "name", "") or "")
    except Exception:
        # Do not turn a transient import/open/detection failure into a durable
        # unknown result for an otherwise unchanged file.
        return ""

    _TEXT_ENCODER_ARCHITECTURE_CACHE[normalized_path] = (
        *signature,
        architecture,
    )
    return architecture


def _clip_schema_choices(
    clip_types: list[str],
) -> tuple[list[str], str, str]:
    """Keep restore choices while defaulting to one proven model/type recipe."""

    clip_names = _clip_name_options()
    detected: dict[str, str] = {}
    for architecture, clip_type in _GENERATIVE_ENCODER_RECIPES:
        if clip_type not in clip_types:
            continue
        for clip_name in clip_names:
            if clip_name not in detected:
                detected[clip_name] = _text_encoder_architecture(clip_name)
            if detected[clip_name] == architecture:
                return clip_names, clip_name, clip_type

    default_type = "krea2" if "krea2" in clip_types else clip_types[0]
    choices = ["", *clip_names] if clip_names else [""]
    return choices, "", default_type


def _clip_type_options() -> list[str]:
    """Mirror the currently installed core CLIPLoader type choices lazily."""

    try:
        core_nodes = importlib.import_module("nodes")
        clip_loader = getattr(core_nodes, "CLIPLoader")
        type_spec = clip_loader.INPUT_TYPES()["required"]["type"]
        values = type_spec[0]
        if not isinstance(values, (list, tuple)):
            raise TypeError("CLIP type choices must be a sequence")
        options = list(
            dict.fromkeys(value for value in values if isinstance(value, str))
        )
    except (ImportError, AttributeError, KeyError, TypeError):
        options = []
    except Exception:
        options = []

    return options or list(_FALLBACK_CLIP_TYPES)


def _graph_builder_class() -> type:
    """Import GraphBuilder only on the generate execution path."""

    graph_utils = importlib.import_module("comfy_execution.graph_utils")
    return graph_utils.GraphBuilder


def _native_textgen_capabilities() -> tuple[bool, bool]:
    """Read the installed node contract without assuming a core version."""

    try:
        core_nodes = importlib.import_module("nodes")
        text_generate = core_nodes.NODE_CLASS_MAPPINGS["TextGenerate"]
        inputs = text_generate.INPUT_TYPES()
        system_spec = inputs.get("optional", {}).get("system_prompt")
        if system_spec is None:
            system_spec = inputs.get("required", {}).get("system_prompt")
        supports_system = (
            isinstance(system_spec, (list, tuple))
            and len(system_spec) > 0
            and system_spec[0] == "STRING"
        )
        output_types = getattr(text_generate, "RETURN_TYPES", ())
        output_names = getattr(text_generate, "RETURN_NAMES", ())
        supports_reasoning = (
            len(output_types) > 1
            and len(output_names) > 1
            and output_types[1] == "STRING"
            and output_names[1] == "thinking"
        )
        return supports_system, supports_reasoning
    except (ImportError, AttributeError, KeyError, TypeError):
        return False, False


def _supports_native_system_prompt(
    clip_name: str, clip_type: str, system_prompt: str, user_prompt: str
) -> bool:
    """Only split roles for tokenizers known to apply native chat templates."""

    raw_prefixes = ("<|im_start|>", "<start_of_turn>", "<|turn>")
    if any(text.lstrip().startswith(raw_prefixes) for text in (system_prompt, user_prompt)):
        return False
    recipes = (*_GENERATIVE_ENCODER_RECIPES, ("GEMMA_3_12B", "ltxv"))
    return (_text_encoder_architecture(clip_name), clip_type) in recipes


def _join_prompt_parts(system_prompt: str, user_prompt: str) -> str:
    """Join nonblank parts while trimming only their shared boundary."""

    if not isinstance(system_prompt, str):
        raise ValueError("system_prompt must be a string")
    if not isinstance(user_prompt, str):
        raise ValueError("user_prompt must be a string")

    has_system = bool(system_prompt.strip())
    has_user = bool(user_prompt.strip())
    if has_system and has_user:
        return f"{system_prompt.rstrip()}\n\n{user_prompt.lstrip()}"
    if has_system:
        return system_prompt
    if has_user:
        return user_prompt
    return ""


def _optional_prompt(value: str | None, name: str) -> str:
    if value is None:
        return ""
    if not isinstance(value, str):
        raise ValueError(f"{name} must be a string or None")
    return value


def _resolve_system_prompt(system_prompt: str | None) -> tuple[str, bool]:
    system_prompt = _optional_prompt(system_prompt, "system_prompt")
    if not system_prompt.strip():
        return DEFAULT_SYSTEM_PROMPT, True
    return system_prompt, False


def _sampling_payload(
    sampling_enabled: bool,
    temperature: float,
    top_k: int,
    top_p: float,
    min_p: float,
    repetition_penalty: float,
    seed: int,
    presence_penalty: float,
) -> dict[str, Any]:
    """Build the dynamic-combo mapping consumed by core V3 TextGenerate."""

    if not bool(sampling_enabled):
        return {"sampling_mode": "off"}
    return {
        "sampling_mode": "on",
        "temperature": float(temperature),
        "top_k": int(top_k),
        "top_p": float(top_p),
        "min_p": float(min_p),
        "repetition_penalty": float(repetition_penalty),
        "seed": int(seed),
        "presence_penalty": float(presence_penalty),
    }


def _validate_mode_and_model_choices(
    mode: str,
    clip_name: str,
    clip_type: str,
    device: str,
    *,
    provider: str = "builtin",
    ollama_model: str = "",
    strict_catalog: bool = False,
) -> str:
    if mode not in _MODES:
        raise ValueError("mode must be one of: " + ", ".join(_MODES))

    # This early return is also used by VALIDATE_INPUTS.  Without it, Comfy's
    # combo validation would reject stale provider/model values before Direct
    # had a chance to perform its intentionally complete provider bypass.
    if mode == "direct":
        return str(clip_name or "")
    if provider not in _PROVIDERS:
        raise ValueError("provider must be one of: " + ", ".join(_PROVIDERS))
    if provider == "ollama":
        if not isinstance(ollama_model, str):
            raise ValueError("ollama_model must be a model name")
        normalized_model = ollama_model.strip()
        if (
            not normalized_model
            or len(normalized_model) > 200
            or "\x00" in normalized_model
        ):
            raise ValueError("ollama_model must select an installed local model")
        return str(clip_name or "")

    if not isinstance(clip_name, str) or not clip_name:
        raise ValueError("clip_name must select an installed text encoder")
    clip_names = _clip_name_options()
    if not clip_names:
        raise ValueError("no text encoders are available")
    clip_name = recover_catalog_name(
        clip_name,
        clip_names,
        label="clip_name text encoder",
        strict=strict_catalog,
    )

    clip_types = _clip_type_options()
    if clip_type not in clip_types:
        raise ValueError(f"clip_type is not supported: {clip_type}")
    if device not in _DEVICES:
        raise ValueError("device must be one of: " + ", ".join(_DEVICES))
    return clip_name


def _remove_reasoning_blocks(text: str) -> tuple[str, int]:
    """Remove only complete, exact think/thinking element pairs."""

    if not isinstance(text, str):
        raise ValueError("generated_text must be a string")
    return _REASONING_BLOCK.subn("", text)


def _bounded_preview(text: str) -> str:
    if len(text) <= _PREVIEW_LIMIT:
        return text
    return text[: _PREVIEW_LIMIT - 1] + "…"


def _bounded_state_value(text: str) -> tuple[str, bool]:
    if len(text) <= MAX_STORED_CHARS:
        return text, False
    return text[: MAX_STORED_CHARS - 1] + "…", True


def _workflow_nodes(workflow: Any):
    if not isinstance(workflow, dict):
        return ()
    nodes = workflow.get("nodes", ())
    if isinstance(nodes, dict):
        nodes = nodes.values()
    if not isinstance(nodes, Iterable) or isinstance(nodes, (str, bytes)):
        return ()
    return (node for node in nodes if isinstance(node, dict))


def _locate_workflow_node(workflow: Any, locator: Any) -> dict[str, Any] | None:
    """Locate a node in a top-level or nested ComfyUI workflow snapshot."""

    if not isinstance(workflow, dict):
        return None
    parts = [part for part in str(locator or "").split(":") if part]
    if not parts:
        return None

    definitions = workflow.get("definitions", {})
    subgraphs = (
        definitions.get("subgraphs", [])
        if isinstance(definitions, dict)
        else []
    )
    if not isinstance(subgraphs, list):
        subgraphs = []

    nodes = list(_workflow_nodes(workflow))
    found: dict[str, Any] | None = None
    for index, part in enumerate(parts):
        found = next(
            (node for node in nodes if str(node.get("id")) == part),
            None,
        )
        if found is None:
            return None
        if index == len(parts) - 1:
            return found

        definition = next(
            (
                item
                for item in subgraphs
                if isinstance(item, dict)
                and str(item.get("id")) == str(found.get("type"))
            ),
            None,
        )
        if not isinstance(definition, dict):
            return None
        raw_nodes = definition.get("nodes", [])
        nodes = (
            [node for node in raw_nodes if isinstance(node, dict)]
            if isinstance(raw_nodes, list)
            else []
        )
    return found


def _cleanup_prompt(
    prompt: str,
    *,
    cleanup_output: bool,
    replacement_rules: str,
    match_case: bool,
    whole_words: bool,
    sort_longest: bool,
    newline_mode: str,
    normalize_spaces: bool,
    clean_commas: bool,
    remove_invisible: bool,
    unicode_form: str,
    trim_edges: bool,
) -> tuple[str, dict[str, Any]]:
    """Apply the shared Prompt Cleanup implementation to the final output."""

    if not bool(cleanup_output):
        return prompt, {
            "enabled": False,
            "before": len(prompt),
            "after": len(prompt),
            "replacements": 0,
            "invisible_removed": 0,
            "rules": 0,
            "changed": False,
        }

    result = _execute_prompt_cleanup(
        prompt,
        replacement_rules,
        match_case,
        whole_words,
        sort_longest,
        newline_mode,
        normalize_spaces,
        clean_commas,
        remove_invisible,
        unicode_form,
        trim_edges,
    )
    cleaned = result["result"][0]
    cleanup_ui = result["ui"]
    return cleaned, {
        "enabled": True,
        "before": cleanup_ui["prompt_cleanup_before"][0],
        "after": cleanup_ui["prompt_cleanup_after"][0],
        "replacements": cleanup_ui["prompt_cleanup_replacements"][0],
        "invisible_removed": cleanup_ui[
            "prompt_cleanup_invisible_removed"
        ][0],
        "rules": cleanup_ui["prompt_cleanup_rules"][0],
        "changed": cleanup_ui["prompt_cleanup_changed"][0],
    }


def _result_ui(
    prompt: str,
    *,
    status: str,
    reasoning_removed: bool,
    fallback: bool,
    default_system_used: bool,
    seed: int,
    seed_source: str,
    cleanup: dict[str, Any] | None = None,
) -> dict[str, list[Any]]:
    cleanup = cleanup or {
        "enabled": False,
        "before": len(prompt),
        "after": len(prompt),
        "replacements": 0,
        "invisible_removed": 0,
        "rules": 0,
        "changed": False,
    }
    return {
        "prompt_generator_status": [status],
        # Keep the complete value available to the DOM controller so its COPY
        # action is not limited to the deliberately short preview excerpt.
        "prompt_generator_value": [prompt],
        "prompt_generator_preview": [_bounded_preview(prompt)],
        "prompt_generator_length": [len(prompt)],
        "prompt_generator_reasoning_removed": [reasoning_removed],
        "prompt_generator_fallback": [fallback],
        "prompt_generator_default_system_used": [default_system_used],
        "prompt_generator_seed": [int(seed)],
        "prompt_generator_seed_source": [str(seed_source)],
        "prompt_generator_cleanup_enabled": [bool(cleanup["enabled"])],
        "prompt_generator_cleanup_before": [int(cleanup["before"])],
        "prompt_generator_cleanup_after": [int(cleanup["after"])],
        "prompt_generator_cleanup_replacements": [
            int(cleanup["replacements"])
        ],
        "prompt_generator_cleanup_invisible_removed": [
            int(cleanup["invisible_removed"])
        ],
        "prompt_generator_cleanup_rules": [int(cleanup["rules"])],
        "prompt_generator_cleanup_changed": [bool(cleanup["changed"])],
    }


def _patch_workflow_snapshot(
    extra_pnginfo: Any,
    parent_locator: Any,
    prompt: str,
    ui: dict[str, list[Any]],
) -> bool:
    """Persist the confirmed result in the queued workflow embedded in images."""

    if not isinstance(extra_pnginfo, dict) or parent_locator is None:
        return False
    locator = str(parent_locator).strip()
    if not locator:
        return False

    node = _locate_workflow_node(extra_pnginfo.get("workflow"), locator)
    if not isinstance(node, dict):
        return False
    node_type = str(node.get("type") or node.get("class_type") or "")
    if node_type.casefold() != NODE_ID.casefold():
        return False

    stored_value, truncated = _bounded_state_value(prompt)
    previous = node.get(COPY_STATE_KEY)
    state: dict[str, Any] = {
        "version": 1,
        "last_execution": {
            "status": str(ui["prompt_generator_status"][0]),
            "value": stored_value,
            "preview": str(ui["prompt_generator_preview"][0]),
            "length": int(ui["prompt_generator_length"][0]),
            "reasoningRemoved": bool(
                ui["prompt_generator_reasoning_removed"][0]
            ),
            "fallback": bool(ui["prompt_generator_fallback"][0]),
            "defaultSystemUsed": bool(
                ui["prompt_generator_default_system_used"][0]
            ),
            "seed": int(ui["prompt_generator_seed"][0]),
            "seedSource": str(ui["prompt_generator_seed_source"][0]),
            "cleanupEnabled": bool(
                ui["prompt_generator_cleanup_enabled"][0]
            ),
            "cleanupBefore": int(
                ui["prompt_generator_cleanup_before"][0]
            ),
            "cleanupAfter": int(ui["prompt_generator_cleanup_after"][0]),
            "cleanupReplacements": int(
                ui["prompt_generator_cleanup_replacements"][0]
            ),
            "cleanupInvisibleRemoved": int(
                ui["prompt_generator_cleanup_invisible_removed"][0]
            ),
            "cleanupRules": int(ui["prompt_generator_cleanup_rules"][0]),
            "cleanupChanged": bool(
                ui["prompt_generator_cleanup_changed"][0]
            ),
            "truncated": truncated,
        },
    }
    if isinstance(previous, dict) and isinstance(previous.get("layout"), dict):
        state["layout"] = previous["layout"]
    node[COPY_STATE_KEY] = state
    return True


def _seed_value(value: Any, name: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{name} must be an integer")
    if value < 0 or value > MAX_SEED:
        raise ValueError(f"{name} must be between 0 and {MAX_SEED}")
    return value


def _finalize_prompt_generation(
    generated_text: str,
    user_prompt: str,
    strip_reasoning: bool,
    trim_output: bool,
    default_system_used: bool,
    seed: int,
    seed_source: str,
    cleanup_output: bool = False,
    replacement_rules: str = "",
    match_case: bool = False,
    whole_words: bool = True,
    sort_longest: bool = True,
    newline_mode: str = "comma",
    normalize_spaces: bool = True,
    clean_commas: bool = True,
    remove_invisible: bool = True,
    unicode_form: str = "NFC",
    trim_edges: bool = True,
    parent_unique_id: str = "",
    extra_pnginfo: Any = None,
    generated_reasoning: str = "",
) -> dict[str, Any]:
    """Finalize generated text without depending on a node implementation."""

    if not isinstance(user_prompt, str):
        raise ValueError("user_prompt must be a string")
    if not isinstance(generated_reasoning, str):
        raise ValueError("generated_reasoning must be a string")

    prompt = generated_text
    removed_count = 0
    if bool(strip_reasoning):
        prompt, removed_count = _remove_reasoning_blocks(prompt)
    elif not isinstance(prompt, str):
        raise ValueError("generated_text must be a string")

    if bool(trim_output):
        prompt = prompt.strip()

    fallback = prompt == ""
    if fallback:
        prompt = user_prompt.strip() if bool(trim_output) else user_prompt

    prompt, cleanup = _cleanup_prompt(
        prompt,
        cleanup_output=cleanup_output,
        replacement_rules=replacement_rules,
        match_case=match_case,
        whole_words=whole_words,
        sort_longest=sort_longest,
        newline_mode=newline_mode,
        normalize_spaces=normalize_spaces,
        clean_commas=clean_commas,
        remove_invisible=remove_invisible,
        unicode_form=unicode_form,
        trim_edges=trim_edges,
    )
    ui = _result_ui(
        prompt,
        status="fallback" if fallback else "generated",
        reasoning_removed=removed_count > 0 or bool(generated_reasoning.strip()),
        fallback=fallback,
        default_system_used=bool(default_system_used),
        seed=_seed_value(seed, "seed"),
        seed_source=str(seed_source),
        cleanup=cleanup,
    )
    # Expanded generation executes through an internal finalizer.  Keep the
    # public node locator in the UI payload so DOM controllers can route the
    # result back to the visible Prompt Generator even when Comfy reports the
    # internal child as the executed node.
    ui["prompt_generator_parent_unique_id"] = [str(parent_unique_id or "")]
    _patch_workflow_snapshot(
        extra_pnginfo,
        parent_unique_id,
        prompt,
        ui,
    )
    return {
        "ui": ui,
        "result": (prompt,),
    }


def _validate_prompt_generator_inputs(
    mode: str,
    clip_name: str,
    clip_type: str,
    device: str,
    seed_value: int | None = None,
    seed: int | None = None,
    provider: str = "builtin",
    ollama_model: str = "",
    **_kwargs: Any,
) -> bool | str:
    """Validate stable and native Prompt Generator inputs identically."""

    try:
        _validate_mode_and_model_choices(
            mode,
            clip_name,
            clip_type,
            device,
            provider=provider,
            ollama_model=ollama_model,
            strict_catalog=True,
        )
        if seed_value is not None:
            _seed_value(seed_value, "seed_value")
        if seed is not None:
            _seed_value(seed, "seed")
    except ValueError as error:
        return str(error)
    return True


def _execute_prompt_generator(
    mode: str,
    clip_name: str,
    clip_type: str,
    device: str,
    max_length: int,
    sampling_enabled: bool,
    temperature: float,
    top_k: int,
    top_p: float,
    min_p: float,
    repetition_penalty: float,
    seed_value: int,
    presence_penalty: float,
    thinking: bool,
    use_default_template: bool,
    strip_reasoning: bool,
    trim_output: bool,
    system_prompt: str | None = None,
    user_prompt: str | None = None,
    seed: int | None = None,
    cleanup_output: bool = False,
    replacement_rules: str = "",
    match_case: bool = False,
    whole_words: bool = True,
    sort_longest: bool = True,
    newline_mode: str = "comma",
    normalize_spaces: bool = True,
    clean_commas: bool = True,
    remove_invisible: bool = True,
    unicode_form: str = "NFC",
    trim_edges: bool = True,
    provider: str = "builtin",
    ollama_model: str = "",
    extra_pnginfo: Any = None,
    unique_id: Any = None,
    *,
    finalizer_node_id: str = FINALIZER_NODE_ID,
) -> dict[str, Any]:
    """Execute Direct, Ollama, or expanded built-in prompt generation."""

    local_seed = _seed_value(seed_value, "seed_value")
    actual_seed = local_seed if seed is None else _seed_value(seed, "seed")
    seed_source = "local" if seed is None else "linked"
    if mode == "direct":
        user_text = _optional_prompt(user_prompt, "user_prompt")
        prompt, cleanup = _cleanup_prompt(
            user_text,
            cleanup_output=cleanup_output,
            replacement_rules=replacement_rules,
            match_case=match_case,
            whole_words=whole_words,
            sort_longest=sort_longest,
            newline_mode=newline_mode,
            normalize_spaces=normalize_spaces,
            clean_commas=clean_commas,
            remove_invisible=remove_invisible,
            unicode_form=unicode_form,
            trim_edges=trim_edges,
        )
        ui = _result_ui(
            prompt,
            status="direct",
            reasoning_removed=False,
            fallback=False,
            default_system_used=False,
            seed=actual_seed,
            seed_source=seed_source,
            cleanup=cleanup,
        )
        ui["prompt_generator_parent_unique_id"] = [str(unique_id or "")]
        _patch_workflow_snapshot(extra_pnginfo, unique_id, prompt, ui)
        return {
            "ui": ui,
            "result": (prompt,),
        }

    clip_name = _validate_mode_and_model_choices(
        mode,
        clip_name,
        clip_type,
        device,
        provider=provider,
        ollama_model=ollama_model,
    )
    user_text = _optional_prompt(user_prompt, "user_prompt")
    resolved_system_prompt, default_system_used = _resolve_system_prompt(
        system_prompt
    )
    if provider == "ollama":
        ollama_system_prompt = resolved_system_prompt
        if default_system_used:
            ollama_system_prompt = ollama_system_prompt.removesuffix(
                "\n\nUser's Input:"
            )
        ollama_options = {
            "num_predict": int(max_length),
            "temperature": (
                float(temperature) if bool(sampling_enabled) else 0.0
            ),
            "top_k": int(top_k),
            "top_p": float(top_p),
            "min_p": float(min_p),
            "repeat_penalty": float(repetition_penalty),
            "presence_penalty": float(presence_penalty),
            "seed": int(actual_seed),
        }
        generated_text = _prompt_ai_client.generate(
            ollama_system_prompt,
            user_text,
            preferred_model=ollama_model,
            options=ollama_options,
            thinking=bool(thinking),
        )["prompt"]
        return _finalize_prompt_generation(
            generated_text=generated_text,
            user_prompt=user_text,
            strip_reasoning=bool(strip_reasoning),
            trim_output=bool(trim_output),
            cleanup_output=bool(cleanup_output),
            replacement_rules=replacement_rules,
            match_case=bool(match_case),
            whole_words=bool(whole_words),
            sort_longest=bool(sort_longest),
            newline_mode=newline_mode,
            normalize_spaces=bool(normalize_spaces),
            clean_commas=bool(clean_commas),
            remove_invisible=bool(remove_invisible),
            unicode_form=unicode_form,
            trim_edges=bool(trim_edges),
            default_system_used=default_system_used,
            seed=actual_seed,
            seed_source=seed_source,
            parent_unique_id=str(unique_id or ""),
            extra_pnginfo=extra_pnginfo,
        )

    supports_system, supports_reasoning = _native_textgen_capabilities()
    split_roles = (
        supports_system
        and bool(use_default_template)
        and _supports_native_system_prompt(
            clip_name, clip_type, resolved_system_prompt, user_text
        )
    )
    prompt = user_text if split_roles else _join_prompt_parts(resolved_system_prompt, user_text)
    sampling_mode = _sampling_payload(
        sampling_enabled,
        temperature,
        top_k,
        top_p,
        min_p,
        repetition_penalty,
        actual_seed,
        presence_penalty,
    )

    graph = _graph_builder_class()()
    clip_loader = graph.node(
        "CLIPLoader",
        id="clip_loader",
        clip_name=clip_name,
        type=clip_type,
        device=device,
    )
    generate_inputs: dict[str, Any] = {
        "clip": clip_loader.out(0),
        "prompt": prompt,
        "max_length": int(max_length),
        "sampling_mode": sampling_mode["sampling_mode"],
        "thinking": bool(thinking),
        "use_default_template": bool(use_default_template),
    }
    if split_roles:
        generate_inputs["system_prompt"] = (
            resolved_system_prompt.removesuffix("\n\nUser's Input:")
            if default_system_used
            else resolved_system_prompt
        )
    generate_inputs.update(
        {
            f"sampling_mode.{name}": value
            for name, value in sampling_mode.items()
            if name != "sampling_mode"
        }
    )
    generate = graph.node(
        "TextGenerate",
        id="generate",
        **generate_inputs,
    )
    finalize = graph.node(
        finalizer_node_id,
        id="finalize",
        generated_text=generate.out(0),
        user_prompt=user_text,
        strip_reasoning=bool(strip_reasoning),
        trim_output=bool(trim_output),
        cleanup_output=bool(cleanup_output),
        replacement_rules=replacement_rules,
        match_case=bool(match_case),
        whole_words=bool(whole_words),
        sort_longest=bool(sort_longest),
        newline_mode=newline_mode,
        normalize_spaces=bool(normalize_spaces),
        clean_commas=bool(clean_commas),
        remove_invisible=bool(remove_invisible),
        unicode_form=unicode_form,
        trim_edges=bool(trim_edges),
        default_system_used=default_system_used,
        seed=actual_seed,
        seed_source=seed_source,
        parent_unique_id=str(unique_id or ""),
        **({"generated_reasoning": generate.out(1)} if supports_reasoning else {}),
    )
    return {
        "result": (finalize.out(0),),
        "expand": graph.finalize(),
    }


_register_routes()
