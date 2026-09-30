"""Canonical ComfyUI node contracts shared by V1 and V3 registrations.

The workflow file does not care which Python registration API created a node.
It cares about stable node IDs, widget/input order, and output indices.  This
module converts both legacy ``INPUT_TYPES`` classes and V3 ``GET_SCHEMA``
classes into that single persisted-workflow shape.

The module deliberately does not import ``comfy_api``.  It can therefore run
in lightweight contract tests as well as inside ComfyUI.
"""

from __future__ import annotations

from enum import Enum
from typing import Any, Mapping


class NodeContractError(ValueError):
    """Raised when a node surface cannot satisfy the workflow contract."""


def _type_token(value: Any) -> str:
    if isinstance(value, Enum):
        value = value.value
    elif not isinstance(value, str):
        enum_value = getattr(value, "value", None)
        if isinstance(enum_value, str):
            value = enum_value
    if isinstance(value, str):
        return value
    raise NodeContractError(f"unsupported ComfyUI type token: {value!r}")


def normalize_input_type(spec: Any) -> Any:
    """Return the contract representation for a V1-compatible input spec."""

    if isinstance(spec, str) or isinstance(spec, Enum):
        raw_type = spec
    elif isinstance(spec, (list, tuple)) and spec:
        raw_type = spec[0]
    else:
        raise NodeContractError(f"invalid ComfyUI input specification: {spec!r}")

    if isinstance(raw_type, (list, tuple)):
        return {"combo": list(raw_type)}
    return _type_token(raw_type)


def input_options(spec: Any) -> dict[str, Any]:
    if isinstance(spec, (list, tuple)) and len(spec) > 1:
        options = spec[1]
        if isinstance(options, Mapping):
            return dict(options)
    return {}


def _flag_enabled(options: Mapping[str, Any], name: str) -> bool:
    value = options.get(name)
    # V3 ControlAfterGenerate may be a string Enum (for example "randomize")
    # rather than the legacy boolean True.
    return value is not None and value is not False


def _input_contract(input_schema: Mapping[str, Any]) -> dict[str, Any]:
    result: dict[str, Any] = {
        "required": {},
        "optional": {},
        "hidden": {},
        "socketless": [],
        "force_input": [],
        "control_after_generate": [],
    }
    for section in ("required", "optional", "hidden"):
        values = input_schema.get(section, {})
        if not hasattr(values, "keys"):
            raise NodeContractError(f"{section} inputs must be a mapping")
        result[section] = {
            name: normalize_input_type(values[name])
            for name in values
        }

    for section in ("required", "optional"):
        values = input_schema.get(section, {})
        for name in values:
            options = input_options(values[name])
            if _flag_enabled(options, "socketless"):
                result["socketless"].append(name)
            if _flag_enabled(options, "forceInput"):
                result["force_input"].append(name)
            if _flag_enabled(options, "control_after_generate"):
                result["control_after_generate"].append(name)
    return result


def _schema_v1_info(node_class: type) -> tuple[Any, Any]:
    """Return ``(v3_schema, v1_compat_info)`` for a V3 node class."""

    get_schema = getattr(node_class, "GET_SCHEMA", None)
    if not callable(get_schema):
        raise NodeContractError(f"{node_class!r} does not define GET_SCHEMA")
    schema = get_schema()
    get_v1_info = getattr(schema, "get_v1_info", None)
    if not callable(get_v1_info):
        raise NodeContractError(
            f"{node_class.__name__}.GET_SCHEMA() does not provide get_v1_info"
        )
    return schema, get_v1_info(node_class)


def node_id_from_v3_class(node_class: type) -> str:
    get_schema = getattr(node_class, "GET_SCHEMA", None)
    if not callable(get_schema):
        raise NodeContractError(f"{node_class!r} does not define GET_SCHEMA")
    node_id = getattr(get_schema(), "node_id", None)
    if not isinstance(node_id, str) or not node_id.strip():
        raise NodeContractError(
            f"{node_class.__name__}.GET_SCHEMA() has no valid node_id"
        )
    return node_id


def canonical_node_contract(
    node_id: str,
    node_class: type,
    *,
    display_name: str | None = None,
    api: str = "auto",
) -> dict[str, Any]:
    """Convert a V1 or V3 node class to the persisted-workflow contract shape."""

    if api not in {"auto", "v1", "v3"}:
        raise NodeContractError(f"unknown node API {api!r}")
    use_v3 = api == "v3" or (
        api == "auto" and callable(getattr(node_class, "GET_SCHEMA", None))
    )

    if use_v3:
        schema, info = _schema_v1_info(node_class)
        resolved_id = getattr(schema, "node_id", None)
        if resolved_id != node_id:
            raise NodeContractError(
                f"registered node ID {node_id!r} does not match V3 schema "
                f"node_id {resolved_id!r}"
            )
        input_schema = getattr(info, "input")
        output_types = [_type_token(value) for value in getattr(info, "output")]
        output_names = list(getattr(info, "output_name"))
        resolved_display = getattr(info, "display_name", None)
        category = getattr(info, "category")
        output_node = bool(getattr(info, "output_node", False))
    else:
        get_inputs = getattr(node_class, "INPUT_TYPES", None)
        if not callable(get_inputs):
            raise NodeContractError(
                f"legacy node {node_id!r} does not define INPUT_TYPES"
            )
        input_schema = get_inputs()
        output_types = [
            _type_token(value)
            for value in getattr(node_class, "RETURN_TYPES", ())
        ]
        output_names = list(getattr(node_class, "RETURN_NAMES", ()))
        resolved_display = display_name
        category = getattr(node_class, "CATEGORY", None)
        output_node = bool(getattr(node_class, "OUTPUT_NODE", False))

    if not isinstance(input_schema, Mapping):
        raise NodeContractError(f"{node_id!r} input schema must be a mapping")
    if not isinstance(category, str):
        raise NodeContractError(f"{node_id!r} category must be a string")

    return {
        "id": node_id,
        "display_name": resolved_display,
        "inputs": _input_contract(input_schema),
        # List order is the persisted link index contract.
        "outputs": {"types": output_types, "names": output_names},
        "category": category,
        "output_node": output_node,
    }


def _matches_dynamic_combo(actual: Any, expected: Mapping[str, Any]) -> bool:
    if not isinstance(actual, Mapping):
        return False
    choices = actual.get("combo")
    if not isinstance(choices, list) or not choices:
        return False
    if expected.get("value_type") != "STRING":
        return False
    if not all(isinstance(choice, str) for choice in choices):
        return False
    return all(choice in choices for choice in expected.get("required_choices", []))


def workflow_contract_mismatches(
    actual: Mapping[str, Any],
    expected: Mapping[str, Any],
) -> list[str]:
    """Describe ID/order/type changes that would alter saved workflows."""

    mismatches: list[str] = []
    for field in ("id", "display_name", "category", "output_node"):
        if actual.get(field) != expected.get(field):
            mismatches.append(
                f"{field}: expected {expected.get(field)!r}, got {actual.get(field)!r}"
            )

    expected_inputs = expected["inputs"]
    actual_inputs = actual["inputs"]
    for section in ("required", "optional", "hidden"):
        expected_values = expected_inputs.get(section, {})
        actual_values = actual_inputs.get(section, {})
        if list(actual_values) != list(expected_values):
            mismatches.append(
                f"{section} input order: expected {list(expected_values)!r}, "
                f"got {list(actual_values)!r}"
            )
            continue
        for name, expected_type in expected_values.items():
            actual_type = actual_values[name]
            if (
                isinstance(expected_type, Mapping)
                and expected_type.get("combo") == "dynamic"
            ):
                if not _matches_dynamic_combo(actual_type, expected_type):
                    mismatches.append(
                        f"{section}.{name}: dynamic combo contract not satisfied"
                    )
            elif actual_type != expected_type:
                mismatches.append(
                    f"{section}.{name}: expected {expected_type!r}, "
                    f"got {actual_type!r}"
                )

    for flag in ("socketless", "force_input", "control_after_generate"):
        expected_flags = list(expected_inputs.get(flag, []))
        actual_flags = list(actual_inputs.get(flag, []))
        if actual_flags != expected_flags:
            mismatches.append(
                f"{flag}: expected {expected_flags!r}, got {actual_flags!r}"
            )

    expected_outputs = expected["outputs"]
    actual_outputs = actual["outputs"]
    for field in ("types", "names"):
        if list(actual_outputs.get(field, [])) != list(expected_outputs.get(field, [])):
            mismatches.append(
                f"output {field}/index order: expected "
                f"{expected_outputs.get(field, [])!r}, got "
                f"{actual_outputs.get(field, [])!r}"
            )
    return mismatches


def assert_workflow_contract(
    actual: Mapping[str, Any],
    expected: Mapping[str, Any],
) -> None:
    mismatches = workflow_contract_mismatches(actual, expected)
    if mismatches:
        node_id = expected.get("id", actual.get("id", "<unknown>"))
        raise NodeContractError(
            f"workflow contract mismatch for {node_id!r}: " + "; ".join(mismatches)
        )


__all__ = [
    "NodeContractError",
    "assert_workflow_contract",
    "canonical_node_contract",
    "input_options",
    "node_id_from_v3_class",
    "normalize_input_type",
    "workflow_contract_mismatches",
]
