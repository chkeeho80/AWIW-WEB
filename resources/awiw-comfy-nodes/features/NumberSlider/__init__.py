"""A compact numeric source with switchable type and value mode."""

from __future__ import annotations

import math
from decimal import Decimal, InvalidOperation, ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP
from numbers import Real
from typing import Any


NODE_ID = "Anythingwhatiwant_NumberSlider"
RUNTIME_METADATA_KEY = "anythingwhatiwant_runtime_v1"
RUNTIME_SCHEMA_VERSION = 1
MAX_ABS_VALUE = 1.0e9
MAX_PRECISION = 4
MAX_STEP = 1.0e6


def _decimal(value: Real) -> Decimal:
    """Build a predictable decimal from values arriving through ComfyUI."""

    try:
        result = Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError) as error:
        raise ValueError(f"value must be a finite number: {value!r}") from error
    if not result.is_finite():
        raise ValueError(f"value must be a finite number: {value!r}")
    return result


def _whole_number(value: Real) -> int:
    """Round halves away from zero, matching an intuitive numeric control."""

    number = _decimal(value)
    return int(number.to_integral_value(rounding=ROUND_HALF_UP))


def _precision_value(value: Real) -> int:
    if isinstance(value, bool) or not isinstance(value, Real):
        raise ValueError("precision must be an integer")
    numeric = float(value)
    if not math.isfinite(numeric) or not numeric.is_integer():
        raise ValueError("precision must be an integer")
    precision = int(numeric)
    if not 0 <= precision <= MAX_PRECISION:
        raise ValueError(f"precision must be between 0 and {MAX_PRECISION}")
    return precision


def _integer_limits(minimum: Real, maximum: Real) -> tuple[int, int]:
    low = int(_decimal(minimum).to_integral_value(rounding=ROUND_CEILING))
    high = int(_decimal(maximum).to_integral_value(rounding=ROUND_FLOOR))
    if low > high:
        raise ValueError("the selected range contains no integer")
    return low, high


def _decimal_ticks(
    minimum: Real,
    maximum: Real,
    precision: int,
) -> tuple[int, int, Decimal]:
    scale = Decimal(10) ** precision
    low_tick = int((_decimal(minimum) * scale).to_integral_value(rounding=ROUND_CEILING))
    high_tick = int((_decimal(maximum) * scale).to_integral_value(rounding=ROUND_FLOOR))
    if low_tick > high_tick:
        raise ValueError(
            f"the selected range contains no value at precision {precision}"
        )
    return low_tick, high_tick, scale


def _fixed_integer(value: Real, minimum: Real, maximum: Real) -> int:
    low, high = _integer_limits(minimum, maximum)
    return min(high, max(low, _whole_number(value)))


def _fixed_float(
    value: Real,
    minimum: Real,
    maximum: Real,
    precision: int,
) -> float:
    low_tick, high_tick, scale = _decimal_ticks(minimum, maximum, precision)
    rounded_tick = int(
        (_decimal(value) * scale).to_integral_value(rounding=ROUND_HALF_UP)
    )
    bounded_tick = min(high_tick, max(low_tick, rounded_tick))
    return float(Decimal(bounded_tick) / scale)


def _record_runtime_value(
    extra_pnginfo: Any,
    *,
    unique_id: Any,
    number: int | float,
    is_int: bool,
    class_type: str = NODE_ID,
) -> None:
    """Publish one validated draw for downstream metadata consumers."""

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
        sidecar = {
            "schema_version": RUNTIME_SCHEMA_VERSION,
            "nodes": {},
        }
        extra_pnginfo[RUNTIME_METADATA_KEY] = sidecar

    sidecar["nodes"][node_id] = {
        "kind": "number_slider",
        "class_type": class_type,
        "value": number,
        "is_int": bool(is_int),
        "was_randomized": True,
    }


def _validate_inputs(
    is_int: bool | None,
    randomize: bool | None,
    value: Real | None,
    min_value: Real | None,
    max_value: Real | None,
    precision: Real | None,
    step: Real | None,
) -> bool | str:
    """Validate literals while deferring comparisons that depend on links."""

    del randomize  # Its boolean value needs no cross-field validation.

    try:
        if value is not None:
            _decimal(value)
        if min_value is not None:
            _decimal(min_value)
        if max_value is not None:
            _decimal(max_value)
        if step is not None and _decimal(step) <= 0:
            return "step must be greater than zero"

        digits = _precision_value(precision) if precision is not None else None

        if min_value is not None and max_value is not None:
            if _decimal(min_value) > _decimal(max_value):
                return "min_value must be less than or equal to max_value"

            if is_int is True:
                _integer_limits(min_value, max_value)
            elif is_int is False and digits is not None:
                _decimal_ticks(min_value, max_value, digits)
    except ValueError as error:
        return str(error)

    return True
