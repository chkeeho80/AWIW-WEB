"""Native ComfyUI V3 node for Number Slider."""

from __future__ import annotations

import random
from decimal import Decimal
from numbers import Real
from typing import Any

if __package__ == "nodes":
    from features.NumberSlider import (
        MAX_ABS_VALUE,
        MAX_PRECISION,
        MAX_STEP,
        _decimal_ticks,
        _fixed_float,
        _fixed_integer,
        _integer_limits,
        _precision_value,
        _record_runtime_value,
        _validate_inputs,
    )
else:
    from ..features.NumberSlider import (
        MAX_ABS_VALUE,
        MAX_PRECISION,
        MAX_STEP,
        _decimal_ticks,
        _fixed_float,
        _fixed_integer,
        _integer_limits,
        _precision_value,
        _record_runtime_value,
        _validate_inputs,
    )


NODE_ID = "Anythingwhatiwant_NumberSlider"
DISPLAY_NAME = "Number Slider"


def _hidden_value(node_class: type, name: str) -> Any:
    holder = getattr(node_class, "hidden", None)
    return getattr(holder, name, None) if holder is not None else None


def _resolved_number(
    is_int: bool,
    randomize: bool,
    value: Real,
    min_value: Real,
    max_value: Real,
    precision: Real,
    step: Real,
) -> tuple[int | float, str]:
    validation = _validate_inputs(
        is_int,
        randomize,
        value,
        min_value,
        max_value,
        precision,
        step,
    )
    if validation is not True:
        raise ValueError(validation)

    if is_int:
        low, high = _integer_limits(min_value, max_value)
        number: int | float = (
            random.randint(low, high)
            if randomize
            else _fixed_integer(value, min_value, max_value)
        )
        return number, "INT"

    digits = _precision_value(precision)
    low_tick, high_tick, scale = _decimal_ticks(min_value, max_value, digits)
    number = (
        float(Decimal(random.randint(low_tick, high_tick)) / scale)
        if randomize
        else _fixed_float(value, min_value, max_value, digits)
    )
    return number, "FLOAT"


def create_number_slider(api: Any) -> type:
    """Create the direct ``io.ComfyNode`` Number Slider class."""

    io = api.io

    class NumberSlider(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "NumberSlider"

        @classmethod
        def define_schema(cls):
            return io.Schema(
                node_id=NODE_ID,
                display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Values",
                description=(
                    "Numeric source. Emits a fixed value "
                    "or a uniformly drawn backend value as FLOAT or INT."
                ),
                inputs=[
                    io.Boolean.Input(
                        "is_int",
                        display_name="Integer output",
                        default=False,
                        label_on="INT",
                        label_off="FLOAT",
                        socketless=True,
                    ),
                    io.Boolean.Input(
                        "randomize",
                        display_name="Random each run",
                        default=False,
                        label_on="RANDOM",
                        label_off="FIXED",
                        socketless=True,
                    ),
                    io.Float.Input(
                        "value",
                        display_name="Value",
                        default=0.5,
                        min=-MAX_ABS_VALUE,
                        max=MAX_ABS_VALUE,
                        step=0.0001,
                        socketless=True,
                    ),
                    io.Float.Input(
                        "min_value",
                        display_name="Minimum",
                        default=0.0,
                        min=-MAX_ABS_VALUE,
                        max=MAX_ABS_VALUE,
                        step=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "max_value",
                        display_name="Maximum",
                        default=1.0,
                        min=-MAX_ABS_VALUE,
                        max=MAX_ABS_VALUE,
                        step=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Int.Input(
                        "precision",
                        display_name="Decimal precision",
                        default=2,
                        min=0,
                        max=MAX_PRECISION,
                        step=1,
                        socketless=True,
                        advanced=True,
                    ),
                    io.Float.Input(
                        "step",
                        display_name="UI step",
                        default=0.01,
                        min=0.0001,
                        max=MAX_STEP,
                        step=0.01,
                        socketless=True,
                        advanced=True,
                    ),
                ],
                outputs=[io.Custom("FLOAT,INT").Output("number")],
                hidden=[io.Hidden.extra_pnginfo, io.Hidden.unique_id],
            )

        @classmethod
        def validate_inputs(
            cls,
            is_int=None,
            randomize=None,
            value=None,
            min_value=None,
            max_value=None,
            precision=None,
            step=None,
            **_kwargs,
        ):
            return _validate_inputs(
                is_int,
                randomize,
                value,
                min_value,
                max_value,
                precision,
                step,
            )

        @classmethod
        def fingerprint_inputs(cls, randomize=False, **_kwargs):
            return float("nan") if randomize else 0

        @classmethod
        def execute(
            cls,
            is_int=False,
            randomize=False,
            value=0.5,
            min_value=0.0,
            max_value=1.0,
            precision=2,
            step=0.01,
        ):
            number, output_type = _resolved_number(
                is_int,
                randomize,
                value,
                min_value,
                max_value,
                precision,
                step,
            )
            if randomize:
                _record_runtime_value(
                    _hidden_value(cls, "extra_pnginfo"),
                    unique_id=_hidden_value(cls, "unique_id"),
                    number=number,
                    is_int=bool(is_int),
                    class_type=NODE_ID,
                )
            return io.NodeOutput(
                number,
                ui={
                    "number_slider_value": [number],
                    "number_slider_type": [output_type],
                    "number_slider_random": [bool(randomize)],
                },
            )

    NumberSlider.__name__ = "NumberSlider"
    NumberSlider.__qualname__ = "NumberSlider"
    return NumberSlider


__all__ = [
    "DISPLAY_NAME",
    "NODE_ID",
    "create_number_slider",
]
