"""KSampler-compatible sampling. Its values stand in the workflow; a node left on auto takes the maker's for the model it gets."""

from __future__ import annotations

import copy
import math
import sys
from numbers import Integral, Real
from pathlib import Path
from typing import Any

try:
    from ..._awiw_core.preset_shelf import official_presets
except ImportError:  # Support direct component imports in tests and ComfyUI tools.
    from _awiw_core.preset_shelf import official_presets


NODE_ID = "Anythingwhatiwant_SamplerStudio"
RUNTIME_METADATA_KEY = "anythingwhatiwant_runtime_v1"
RUNTIME_SCHEMA_VERSION = 1
BUILTIN_ID = "builtin:comfy-default"
BUILTIN_NAME = "ComfyUI Default"
MAX_SEED = 0xFFFFFFFFFFFFFFFF
MODES = ("auto", "preset", "custom")
_RUNTIME_UNAVAILABLE_CHOICE = "__comfyui_runtime_unavailable__"
# The step schedules ComfyUI keeps in nodes of their own because they depend on the size of the picture, by their name here.
NODE_SCHEDULES = {
    "flux2": ("Flux2Scheduler", {}),
    "ideogram4": ("Ideogram4Scheduler", {"mu": 0.0, "std": 1.75, "alpha": 0.5}),
    "ideogram4_quality": ("Ideogram4Scheduler", {"mu": 0.0, "std": 1.5, "alpha": 0.5}),
    "ideogram4_turbo": ("Ideogram4Scheduler", {"mu": 0.5, "std": 1.75, "alpha": 0.5}),
    "ideogram4_6": ("Ideogram4Scheduler", {"mu": 1.25, "std": 2.25, "alpha": 0.25}),
}
# Ideogram 4 is made without words on its negative side, and at CFG 3 for the last part, in its official workflow.
IDEOGRAM4_SCHEDULES = ("ideogram4", "ideogram4_quality", "ideogram4_turbo")
IDEOGRAM4_ENDING = {"cfg": 3.0, "start_percent": 0.7, "end_percent": 1.0}



def _runtime_choices(attribute: str) -> tuple[str, ...]:
    try:
        import comfy.samplers

    except ImportError:
        # Keep schema introspection usable in standalone tooling and unit tests.
        # A real ComfyUI process always takes the live branch below.
        return (_RUNTIME_UNAVAILABLE_CHOICE,)
    try:
        values = getattr(comfy.samplers.KSampler, attribute)
    except AttributeError as error:
        raise RuntimeError("ComfyUI sampler choices are unavailable") from error
    result = tuple(str(value) for value in values if str(value))
    if not result:
        raise RuntimeError(f"ComfyUI returned no {attribute.lower()}")
    return result


def _runtime_samplers() -> tuple[str, ...]:
    return _runtime_choices("SAMPLERS")


def _runtime_schedulers() -> tuple[str, ...]:
    return (
        *_runtime_choices("SCHEDULERS"),
        *(name for name, (node, _) in NODE_SCHEDULES.items() if _comfy_node(node) is not None),
    )


def _comfy_node(name: str) -> Any:
    """One of ComfyUI's own nodes, or None where this ComfyUI does not have it."""

    return getattr(sys.modules.get("nodes"), "NODE_CLASS_MAPPINGS", {}).get(name)


def _builtin_record() -> dict[str, Any]:
    """Return a conservative starting point, not a vendor recommendation."""

    return {
        "id": BUILTIN_ID,
        "name": BUILTIN_NAME,
        "description": (
            "Conservative ComfyUI starting point. This is not a model-vendor "
            "recommendation."
        ),
        "settings": {
            "steps": 20,
            "cfg": 8.0,
            "sampler_name": _runtime_samplers()[0],
            "scheduler": _runtime_schedulers()[0],
            "denoise": 1.0,
        },
        "match": {"exact_sources": [], "families": []},
        "source_url": None,
        "notes": "Fallback values mirror the basic ComfyUI KSampler defaults.",
        "builtin": True,
    }


def _clean_optional_text(value: Any, field: str, maximum: int) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError(f"{field} must be text or null")
    cleaned = value.strip()
    if len(cleaned) > maximum:
        raise ValueError(f"{field} must be {maximum} characters or fewer")
    return cleaned or None


def _clean_integer(value: Any, field: str, minimum: int, maximum: int) -> int:
    if isinstance(value, bool) or not isinstance(value, Real):
        raise ValueError(f"{field} must be an integer")
    if isinstance(value, Integral):
        # Native seeds are uint64; a float round-trip would change valid integers.
        integer = int(value)
    else:
        number = float(value)
        if not math.isfinite(number) or not number.is_integer():
            raise ValueError(f"{field} must be an integer")
        integer = int(number)
    if not minimum <= integer <= maximum:
        raise ValueError(f"{field} must be between {minimum} and {maximum}")
    return integer


def _clean_number(value: Any, field: str, minimum: float, maximum: float) -> float:
    if isinstance(value, bool) or not isinstance(value, Real):
        raise ValueError(f"{field} must be a number")
    number = float(value)
    if not math.isfinite(number) or not minimum <= number <= maximum:
        raise ValueError(f"{field} must be between {minimum:g} and {maximum:g}")
    return number


def _clean_choice(value: Any, field: str, choices: tuple[str, ...]) -> str:
    if not isinstance(value, str) or value not in choices:
        raise ValueError(f"{field} is not available in this ComfyUI runtime")
    return value


def _normalize_settings(value: Any) -> dict[str, Any]:
    return {
        "steps": _clean_integer(value.get("steps"), "steps", 1, 10_000),
        "cfg": _clean_number(value.get("cfg"), "cfg", 0.0, 100.0),
        "sampler_name": _clean_choice(value.get("sampler_name"), "sampler_name", _runtime_samplers()),
        "scheduler": _clean_choice(value.get("scheduler"), "scheduler", _runtime_schedulers()),
        "denoise": _clean_number(value.get("denoise"), "denoise", 0.0, 1.0),
    }


def _library_snapshot() -> dict[str, Any]:
    """The makers' values this ComfyUI can sample with, as a node on auto or an old preset name finds them."""

    records = [_builtin_record()]
    for preset in official_presets():
        if "auto" not in preset:
            continue
        auto = preset["auto"]
        records.append({
            "id": auto["id"], "name": auto["name"], "description": auto["notes"], "builtin": True, "source_url": preset["source"],
            "settings": {"steps": preset["steps"], "cfg": float(preset["cfg"]), "sampler_name": preset["sampler"],
                         "scheduler": preset["scheduler"], "denoise": 1.0},
            "match": {"exact_sources": auto["sources"], "families": auto["families"]},
        })
    samplers, schedulers = _runtime_samplers(), _runtime_schedulers()
    return {"presets": [row for row in records
                        if row["settings"]["sampler_name"] in samplers and row["settings"]["scheduler"] in schedulers]}


def _record_by_name(records: list[dict[str, Any]], name: Any) -> dict[str, Any] | None:
    if not isinstance(name, str):
        return None
    key = name.strip().casefold()
    return next((record for record in records if record["name"].casefold() == key), None)


def _manual_settings(
    steps: Any, cfg: Any, sampler_name: Any, scheduler: Any, denoise: Any
) -> dict[str, Any]:
    return _normalize_settings(
        {
            "steps": steps,
            "cfg": cfg,
            "sampler_name": sampler_name,
            "scheduler": scheduler,
            "denoise": denoise,
        }
    )


def _relative_model_source(raw_path: str | Path, source_kind: str) -> str:
    """Prefer ComfyUI-root-relative identity, with basename as a safe fallback."""

    path = Path(str(raw_path))
    basename = path.name
    folder_names = {
        "checkpoint": ("checkpoints",),
        "diffusion_model": ("diffusion_models", "unet"),
    }.get(source_kind, ())
    try:
        import folder_paths

        getter = getattr(folder_paths, "get_folder_paths", None)
        if not callable(getter):
            return basename
        resolved_path = path.resolve()
        for folder_name in folder_names:
            try:
                roots = getter(folder_name)
            except (KeyError, OSError, TypeError, ValueError):
                continue
            if not isinstance(roots, (list, tuple)):
                continue
            for root in roots:
                try:
                    relative = resolved_path.relative_to(Path(root).resolve())
                except (OSError, TypeError, ValueError):
                    continue
                normalized = relative.as_posix().strip("/")
                if normalized and normalized != ".":
                    return normalized
    except (ImportError, OSError, TypeError, ValueError):
        pass
    return basename


def _model_descriptor(model: Any) -> dict[str, str | None]:
    family = None
    inner_model = getattr(model, "model", None)
    model_config = getattr(inner_model, "model_config", None)
    if model_config is not None:
        family = type(model_config).__name__
    elif inner_model is not None:
        family = type(inner_model).__name__
    if not family:
        family = type(model).__name__ if model is not None else "Unknown"

    source = None
    source_key = None
    initializer = getattr(model, "cached_patcher_init", None)
    if isinstance(initializer, tuple) and len(initializer) >= 2:
        factory, arguments = initializer[0], initializer[1]
        factory_name = getattr(factory, "__name__", "")
        source_kind = {
            "load_checkpoint_guess_config": "checkpoint",
            "load_checkpoint_guess_config_model_only": "checkpoint",
            "load_diffusion_model": "diffusion_model",
        }.get(factory_name)
        if source_kind and isinstance(arguments, (tuple, list)) and arguments:
            raw_path = arguments[0]
            if isinstance(raw_path, (str, Path)) and str(raw_path).strip():
                source = _relative_model_source(raw_path, source_kind)
                source_key = f"{source_kind}:{source.casefold()}"
    return {"source": source, "source_key": source_key, "family": family}


def _resolve_profile(
    *,
    mode: Any,
    preset: Any,
    manual: dict[str, Any],
    descriptor: dict[str, str | None],
    preview_enabled: bool,
) -> dict[str, Any]:
    if mode not in MODES:
        raise ValueError(f"mode must be one of: {', '.join(MODES)}")
    records = [] if mode == "custom" else _library_snapshot()["presets"]
    selected = None
    if mode == "custom":
        reason, status = "CUSTOM mode uses the node values", "custom"
    elif mode == "preset":
        selected = _record_by_name(records, preset)
        if selected is None:
            raise ValueError(f"Preset does not exist: {preset}")
        reason, status = f"PRESET mode selected {selected['name']}", "preset"
    else:
        source = str(descriptor["source"] or "").replace("\\", "/").casefold()
        names = {source, source.rsplit("/", 1)[-1], str(descriptor["source_key"] or "").casefold()} - {""}
        family = str(descriptor["family"] or "").casefold()

        def holds(record, key, wanted):
            return bool(wanted & {value.casefold() for value in record["match"][key]})

        selected = next((record for record in records if holds(record, "exact_sources", names)), None)
        reason, status = f"AUTO exact source matched {descriptor['source']}", "exact_source"
        if selected is None:
            selected = next((record for record in records if holds(record, "families", {family})), None)
            reason, status = f"AUTO runtime family matched {descriptor['family']}", "runtime_family"
        if selected is None:
            reason, status = "AUTO found no reliable match; using the node values", "fallback"

    settings = copy.deepcopy(selected["settings"] if selected else manual)
    return {
        "mode": mode,
        "profile": selected["name"] if selected else "Custom",
        "preset_id": selected["id"] if selected else None,
        "preset_name": selected["name"] if selected else None,
        "reason": reason,
        "status": status,
        "source": descriptor["source"],
        "source_key": descriptor["source_key"],
        "family": descriptor["family"],
        **settings,
        "preview_enabled": bool(preview_enabled),
    }


def resolve_effective_settings_for_model(
    model: Any,
    *,
    steps: Any,
    cfg: Any,
    sampler_name: Any,
    scheduler: Any,
    denoise: Any,
    preview_enabled: bool = False,
) -> dict[str, Any]:
    """Resolve Sampler Studio's AUTO recipe for another AWIW component.

    This is the deliberately small public seam used by components such as
    Image Refiner.  It keeps model-source matching and runtime availability in
    one place.  Callers remain responsible for deciding which fields are
    appropriate to inherit; an img2img consumer, for example, normally keeps
    its own denoise strength.
    """

    if not isinstance(preview_enabled, bool):
        raise ValueError("preview_enabled must be true or false")
    manual = _manual_settings(steps, cfg, sampler_name, scheduler, denoise)
    return _resolve_profile(
        mode="auto",
        preset=BUILTIN_NAME,
        manual=manual,
        descriptor=_model_descriptor(model),
        preview_enabled=preview_enabled,
    )


def _sampler_preview_callback(model: Any, steps: int):
    """Use native RGB previews when this node opts in to a default-off launch."""

    import comfy.utils
    import latent_preview

    method = latent_preview.args.preview_method
    method = getattr(method, "value", method)
    arguments = sys.argv[1:]
    explicitly_disabled = any(
        argument == "--preview-method=none"
        or (
            argument == "--preview-method"
            and index + 1 < len(arguments)
            and arguments[index + 1] == "none"
        )
        for index, argument in enumerate(arguments)
    )
    latent_format = model.model.latent_format
    factors = getattr(latent_format, "latent_rgb_factors", None)
    if method != "none" or explicitly_disabled or factors is None:
        return latent_preview.prepare_callback(model, steps)

    # Construct ComfyUI's previewer directly: changing its process-wide args
    # would also alter other nodes and the user's selected preview policy.
    previewer = latent_preview.Latent2RGBPreviewer(
        factors,
        getattr(latent_format, "latent_rgb_factors_bias", None),
        getattr(latent_format, "latent_rgb_factors_reshape", None),
    )
    progress = comfy.utils.ProgressBar(steps)

    def callback(step, x0, _x, total_steps):
        if getattr(x0, "is_nested", False):
            x0 = x0.tensors[0]
        preview = previewer.decode_latent_to_preview_image("JPEG", x0)
        progress.update_absolute(step + 1, total_steps, preview)

    return callback


def _node_schedule(model: Any, latent_image: Any, settings: dict[str, Any]) -> Any:
    """The sigmas of a schedule from NODE_SCHEDULES for a latent of this size; None for one KSampler knows itself."""

    if settings["scheduler"] not in NODE_SCHEDULES:
        return None
    import torch

    node, values = NODE_SCHEDULES[settings["scheduler"]]
    steps, denoise = settings["steps"], settings["denoise"]
    if denoise <= 0:
        return torch.FloatTensor([])
    pixels = model.model.latent_format.spacial_downscale_ratio
    height, width = (side * pixels for side in latent_image.shape[-2:])
    # A part of the way is the end of a longer one, as in KSampler.
    whole = steps if denoise > 0.9999 else int(steps / denoise)
    return _comfy_node(node).execute(steps=whole, width=width, height=height, **values).result[0][-(steps + 1):]


def sample_latent(
    model: Any,
    noise: Any,
    latent_image: Any,
    positive: Any,
    negative: Any,
    settings: dict[str, Any],
    seed: int,
    *,
    unconditional_model: Any = None,
    sigmas: Any = None,
    noise_mask: Any = None,
    callback: Any = None,
    disable_pbar: bool = False,
) -> Any:
    """KSampler's own path, with a schedule KSampler lacks or a second model for the negative side where they are asked for."""

    import comfy.sample

    if sigmas is None:
        sigmas = _node_schedule(model, latent_image, settings)
        if settings["scheduler"] in IDEOGRAM4_SCHEDULES:
            negative = _comfy_node("ConditioningZeroOut")().zero_out(positive)[0]
            model = _comfy_node("CFGOverride").execute(model, **IDEOGRAM4_ENDING).result[0]
    if unconditional_model is None:
        return comfy.sample.sample(
            model,
            noise,
            settings["steps"],
            settings["cfg"],
            settings["sampler_name"],
            settings["scheduler"],
            positive,
            negative,
            latent_image,
            denoise=settings["denoise"],
            disable_noise=False,
            start_step=None,
            last_step=None,
            force_full_denoise=False,
            noise_mask=noise_mask,
            sigmas=sigmas,
            callback=callback,
            disable_pbar=disable_pbar,
            seed=seed,
        )
    import comfy.model_management
    import comfy.samplers

    if sigmas is None:
        sigmas = comfy.samplers.KSampler(
            model,
            steps=settings["steps"],
            device=model.load_device,
            sampler=settings["sampler_name"],
            scheduler=settings["scheduler"],
            denoise=settings["denoise"],
            model_options=model.model_options,
        ).sigmas
    guider = _comfy_node("DualModelGuider").execute(
        model, positive, settings["cfg"], model_negative=unconditional_model, negative=negative
    ).result[0]
    samples = guider.sample(
        noise,
        latent_image,
        comfy.samplers.sampler_object(settings["sampler_name"]),
        sigmas,
        denoise_mask=noise_mask,
        callback=callback,
        disable_pbar=disable_pbar,
        seed=seed,
    )
    return samples.to(comfy.model_management.intermediate_device())


def _native_ksampler(
    model: Any,
    positive: Any,
    negative: Any,
    latent: dict[str, Any],
    seed: int,
    settings: dict[str, Any],
    preview_enabled: bool,
    unconditional_model: Any = None,
    sigmas: Any = None,
) -> dict[str, Any]:
    """Mirror ComfyUI's basic KSampler while making preview per-node."""

    import comfy.sample
    import comfy.utils

    latent_image = latent["samples"]
    latent_image = comfy.sample.fix_empty_latent_channels(
        model,
        latent_image,
        latent.get("downscale_ratio_spacial"),
        latent.get("downscale_ratio_temporal"),
    )
    batch_indices = latent.get("batch_index")
    noise = comfy.sample.prepare_noise(latent_image, seed, batch_indices)
    noise_mask = latent.get("noise_mask")

    steps = settings["steps"] if sigmas is None else max(len(sigmas) - 1, 1)

    if preview_enabled:
        callback = _sampler_preview_callback(model, steps)
    else:
        progress = comfy.utils.ProgressBar(steps)

        def callback(step, _x0, _x, total_steps):
            progress.update_absolute(step + 1, total_steps, None)

    samples = sample_latent(
        model,
        noise,
        latent_image,
        positive,
        negative,
        settings,
        seed,
        unconditional_model=unconditional_model,
        sigmas=sigmas,
        noise_mask=noise_mask,
        callback=callback,
        disable_pbar=not comfy.utils.PROGRESS_BAR_ENABLED,
    )
    output = latent.copy()
    output.pop("downscale_ratio_spacial", None)
    output.pop("downscale_ratio_temporal", None)
    output["samples"] = samples
    return output


def _record_sampler_runtime_metadata(
    extra_pnginfo: Any,
    unique_id: Any,
    effective: dict[str, Any],
    *,
    class_type: str = NODE_ID,
) -> None:
    if not isinstance(extra_pnginfo, dict) or unique_id is None:
        return
    node_id = str(unique_id).strip()
    if not node_id:
        return
    sidecar = extra_pnginfo.get(RUNTIME_METADATA_KEY)
    if not (
        isinstance(sidecar, dict)
        and sidecar.get("schema_version") == RUNTIME_SCHEMA_VERSION
        and isinstance(sidecar.get("nodes"), dict)
    ):
        sidecar = {"schema_version": RUNTIME_SCHEMA_VERSION, "nodes": {}}
        extra_pnginfo[RUNTIME_METADATA_KEY] = sidecar
    sidecar["nodes"][node_id] = {
        "kind": "sampler_studio",
        "class_type": class_type,
        "steps": effective["steps"],
        "cfg": effective["cfg"],
        "sampler_name": effective["sampler_name"],
        "scheduler": effective["scheduler"],
        "denoise": effective["denoise"],
        "preset_id": effective["preset_id"],
        "preset_name": effective["preset_name"],
        "model_source": effective["source"],
        "model_source_key": effective["source_key"],
        "model_family": effective["family"],
        "reason": effective["reason"],
        "seed": effective["seed"],
        "seed_source": effective["seed_source"],
    }


def _execute_sampler_studio(
    model: Any,
    positive: Any,
    negative: Any,
    latent_image: dict[str, Any],
    seed_value: Any,
    mode: Any,
    preset: Any,
    steps: Any,
    cfg: Any,
    sampler_name: Any,
    scheduler: Any,
    denoise: Any,
    preview_enabled: Any,
    extra_pnginfo: Any = None,
    unique_id: Any = None,
    seed: Any = None,
    unconditional_model: Any = None,
    sigmas: Any = None,
    *,
    preset_name: Any = None,
    concrete_preset: bool = False,
    class_type: str = NODE_ID,
) -> dict[str, Any]:
    local_seed = _clean_integer(seed_value, "seed_value", 0, MAX_SEED)
    actual_seed = _clean_integer(
        local_seed if seed is None else seed,
        "seed",
        0,
        MAX_SEED,
    )
    if not isinstance(preview_enabled, bool):
        raise ValueError("preview_enabled must be true or false")
    manual = _manual_settings(steps, cfg, sampler_name, scheduler, denoise)
    descriptor = _model_descriptor(model)
    if concrete_preset and mode == "preset":
        preset_id = _clean_optional_text(preset, "preset", 200)
        stored_name = _clean_optional_text(preset_name, "preset_name", 200)
        profile = stored_name or preset_id or "Stored preset"
        effective = {
            "mode": mode,
            "profile": profile,
            "preset_id": preset_id,
            "preset_name": stored_name or profile,
            "reason": f"PRESET mode uses serialized settings for {profile}",
            "status": "preset_snapshot",
            "source": descriptor["source"],
            "source_key": descriptor["source_key"],
            "family": descriptor["family"],
            **manual,
            "preview_enabled": preview_enabled,
        }
    else:
        lookup_name = preset_name if concrete_preset else preset
        effective = _resolve_profile(
            mode=mode,
            preset=lookup_name or BUILTIN_NAME,
            manual=manual,
            descriptor=descriptor,
            preview_enabled=preview_enabled,
        )
    effective = {
        **effective,
        "seed": actual_seed,
        "seed_source": "local" if seed is None else "linked",
    }
    output = _native_ksampler(
        model,
        positive,
        negative,
        latent_image,
        actual_seed,
        effective,
        preview_enabled,
        unconditional_model,
        sigmas,
    )
    _record_sampler_runtime_metadata(
        extra_pnginfo,
        unique_id,
        effective,
        class_type=class_type,
    )
    return {
        "ui": {
            "sampler_studio_effective": [effective],
            "sampler_studio_profile": [effective["profile"]],
            "sampler_studio_reason": [effective["reason"]],
            "sampler_studio_status": [effective["status"]],
            "sampler_studio_seed": [actual_seed],
            "sampler_studio_seed_source": [effective["seed_source"]],
        },
        "result": (output,),
    }


def _validate_sampler_inputs(
    mode: Any = None,
    preset: Any = None,
    steps: Any = None,
    cfg: Any = None,
    sampler_name: Any = None,
    scheduler: Any = None,
    denoise: Any = None,
    preview_enabled: Any = None,
    seed_value: Any = None,
    seed: Any = None,
    *,
    preset_name: Any = None,
    concrete_preset: bool = False,
    **_kwargs: Any,
) -> bool | str:
    try:
        if mode is not None and mode not in MODES:
            return f"mode must be one of: {', '.join(MODES)}"
        if seed_value is not None:
            _clean_integer(seed_value, "seed_value", 0, MAX_SEED)
        if seed is not None:
            _clean_integer(seed, "seed", 0, MAX_SEED)
        if all(
            value is not None
            for value in (steps, cfg, sampler_name, scheduler, denoise)
        ):
            _manual_settings(steps, cfg, sampler_name, scheduler, denoise)
        if preview_enabled is not None and not isinstance(preview_enabled, bool):
            return "preview_enabled must be true or false"
        if mode == "preset" and concrete_preset:
            _clean_optional_text(preset, "preset", 200)
            _clean_optional_text(preset_name, "preset_name", 200)
        elif mode == "preset":
            if _record_by_name(_library_snapshot()["presets"], preset) is None:
                return f"Preset does not exist: {preset}"
    except (RuntimeError, ValueError) as error:
        return str(error)
    return True

