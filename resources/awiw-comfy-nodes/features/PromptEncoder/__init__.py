"""Encode positive and negative prompts through one compact ComfyUI node."""

from __future__ import annotations

from typing import Any


NEGATIVE_MODES = ("normal", "zero_out")


def _zero_conditioning(conditioning):
    """Mirror ComfyUI's ConditioningZeroOut without importing torch eagerly."""

    import torch

    zeroed = []
    for entry in conditioning:
        metadata = entry[1].copy()
        pooled_output = metadata.get("pooled_output")
        if pooled_output is not None:
            metadata["pooled_output"] = torch.zeros_like(pooled_output)
        conditioning_lyrics = metadata.get("conditioning_lyrics")
        if conditioning_lyrics is not None:
            metadata["conditioning_lyrics"] = torch.zeros_like(conditioning_lyrics)
        zeroed.append([torch.zeros_like(entry[0]), metadata])
    return zeroed


def _join_prompt_parts(primary: str, addition: str) -> str:
    """Join a positive prompt and LoRA prompt without unstable comma runs."""

    primary = str(primary)
    addition = str(addition)
    if not addition.strip():
        # Preserve the old node's exact text semantics when no LoRA fragment is
        # present (including intentional leading/trailing whitespace).
        return primary
    if not primary.strip():
        return addition.strip()

    # LoRA Studio already emits a comma-delimited trigger/tag fragment.  Keep
    # its contents intact while avoiding `..., , ...` at the join boundary.
    primary = primary.rstrip()
    addition = addition.strip().lstrip(" ,")
    if not addition:
        return primary
    separator = " " if primary.endswith((",", ";", ":")) else ", "
    return f"{primary}{separator}{addition}"


def _execute_prompt_encoder(
    clip: Any,
    positive_prompt: str,
    negative_prompt: str,
    negative_mode: str,
    generator_enabled: bool = True,
    positive_in: str | None = None,
    negative_in: str | None = None,
    lora_prompt: str | None = None,
    lora_prompt_enabled: bool = True,
) -> dict[str, Any]:
    """Run the shared prompt encode service for stable and native V3 nodes."""

    if clip is None:
        raise RuntimeError(
            "ERROR: clip input is invalid: None\n\n"
            "If the clip is from a checkpoint loader node your checkpoint "
            "does not contain a valid clip or text encoder model."
        )
    if negative_mode not in NEGATIVE_MODES:
        raise ValueError(
            f"negative_mode must be one of: {', '.join(NEGATIVE_MODES)}"
        )

    positive_body = positive_prompt if positive_in is None else positive_in
    negative_text = negative_prompt if negative_in is None else negative_in
    if not isinstance(lora_prompt_enabled, bool):
        raise ValueError("lora_prompt_enabled must be true or false")
    # Disabling the text contribution leaves the LoRA-patched CLIP/model path
    # intact. Metadata restoration must not tokenize extra tags or triggers.
    lora_text = "" if lora_prompt is None or not lora_prompt_enabled else lora_prompt
    positive_text = _join_prompt_parts(positive_body, lora_text)

    # Match native TextEncodeQwenImage21's text-only path. Identify the actual
    # tokenizer (including subclasses), never a filename or user preset label.
    # Earlier Qwen and every other encoder retain their original tokenization.
    tokenizer = getattr(clip, "tokenizer", None)
    qwen21 = any(cls.__name__ == "QwenImage21Tokenizer" for cls in type(tokenizer).__mro__)
    token_options = {"images": [], "keep_vision": True, "prevent_empty_text": True} if qwen21 else {}
    positive_tokens = clip.tokenize(positive_text, **token_options)
    positive = clip.encode_from_tokens_scheduled(positive_tokens)
    negative_tokens = clip.tokenize(negative_text, **token_options)
    negative = clip.encode_from_tokens_scheduled(negative_tokens)
    if negative_mode == "zero_out":
        negative = _zero_conditioning(negative)

    return {
        "ui": {
            "prompt_encoder_effective": [
                {
                    "positive_text": positive_text,
                    "positive_body": positive_body,
                    "lora_prompt": lora_text,
                    "negative_text": negative_text,
                    "generator_enabled": bool(generator_enabled),
                    "lora_prompt_enabled": lora_prompt_enabled,
                }
            ]
        },
        "result": (positive, negative, positive_text, negative_text),
    }
