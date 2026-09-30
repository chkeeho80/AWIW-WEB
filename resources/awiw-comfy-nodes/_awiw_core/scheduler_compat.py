"""Small, optional ComfyUI scheduler compatibility registrations."""

from __future__ import annotations

from collections.abc import MutableMapping, MutableSequence
from functools import partial
from typing import Any


BETA57_NAME = "beta57"
BETA57_ALPHA = 0.5
BETA57_BETA = 0.7


def ensure_beta57_scheduler() -> bool:
    """Expose RES4LYF's beta57 schedule through ComfyUI core when it is absent.

    ComfyUI already owns the beta-distribution scheduler implementation.  The
    historical ``beta57`` preset is only the same core function with alpha 0.5
    and beta 0.7, so registering that preset here does not require RES4LYF.

    The registration is deliberately conditional.  If RES4LYF or another
    extension registered ``beta57`` first, its handler remains untouched.
    """

    try:
        from comfy import samplers
    except (ImportError, ModuleNotFoundError):
        return False

    beta_scheduler = getattr(samplers, "beta_scheduler", None)
    scheduler_handler = getattr(samplers, "SchedulerHandler", None)
    handlers = getattr(samplers, "SCHEDULER_HANDLERS", None)
    names = getattr(samplers, "SCHEDULER_NAMES", None)

    if (
        not callable(beta_scheduler)
        or not callable(scheduler_handler)
        or not isinstance(handlers, MutableMapping)
        or not isinstance(names, MutableSequence)
    ):
        return False

    new_handler: Any | None = None
    if BETA57_NAME not in handlers:
        new_handler = scheduler_handler(
            partial(
                beta_scheduler,
                alpha=BETA57_ALPHA,
                beta=BETA57_BETA,
            ),
            use_ms=True,
        )

    if new_handler is not None:
        handlers[BETA57_NAME] = new_handler
    if BETA57_NAME not in names:
        names.append(BETA57_NAME)

    # Current ComfyUI aliases this list to SCHEDULER_NAMES.  Keep a separate
    # mutable list in sync as well, so this remains safe across API revisions.
    ksampler = getattr(samplers, "KSampler", None)
    ksampler_names = getattr(ksampler, "SCHEDULERS", None)
    if (
        isinstance(ksampler_names, MutableSequence)
        and BETA57_NAME not in ksampler_names
    ):
        ksampler_names.append(BETA57_NAME)

    return BETA57_NAME in handlers and BETA57_NAME in names


__all__ = [
    "BETA57_ALPHA",
    "BETA57_BETA",
    "BETA57_NAME",
    "ensure_beta57_scheduler",
]
