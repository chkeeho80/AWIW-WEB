"""Bounded local-Ollama prompt generation used by AWIW nodes.

The browser never talks to Ollama directly.  This client keeps the provider on
the loopback interface, applies short request limits, and returns only the
generated prompt text needed by the node runtime.
"""

from __future__ import annotations

import json
from typing import Any, Callable
from urllib import error as urllib_error
from urllib import request as urllib_request


OLLAMA_BASE_URL = "http://127.0.0.1:11434"
OLLAMA_STATUS_TIMEOUT_SECONDS = 3.0
OLLAMA_GENERATE_TIMEOUT_SECONDS = 120.0
OLLAMA_STATUS_MAX_BYTES = 1 * 1024 * 1024
OLLAMA_GENERATE_MAX_BYTES = 2 * 1024 * 1024
PROMPT_AI_MAX_INPUT_CHARS = 12_000
PROMPT_AI_MAX_OUTPUT_CHARS = 24_000

_MODE_SYSTEM_PROMPTS = {
    "rephrase": (
        "Rewrite the supplied text as one clear, production-ready English "
        "text-to-image prompt. Preserve every subject, action, relationship, "
        "style, camera, lighting, mood, color, and composition detail. Improve "
        "wording and ordering without adding a new concept. Return only the "
        "rewritten prompt as one paragraph, with no heading, quotes, markdown, "
        "analysis, or explanation."
    ),
    "expand": (
        "Expand the supplied text into one cohesive, production-ready English "
        "text-to-image prompt. Preserve every existing subject, action, "
        "relationship, style, camera, lighting, mood, color, and composition "
        "detail. Add only compatible visual specificity that improves image "
        "generation; do not replace the central idea. Return only the expanded "
        "prompt as one paragraph, with no heading, quotes, markdown, analysis, "
        "or explanation."
    ),
    "adapt": (
        "Rewrite the supplied SOURCE PROMPT as one cohesive, production-ready "
        "English text-to-image prompt. Treat it as reference material, not text "
        "to append verbatim. Preserve its useful subject and composition details "
        "unless the CHANGE REQUEST explicitly replaces them. Integrate the "
        "provided VISUAL CONSTRAINTS naturally, resolve duplicates and conflicts, "
        "and omit instructions or metadata that are not part of the final image "
        "description. Return only the rewritten prompt as one paragraph, with no "
        "heading, quotes, markdown, analysis, or explanation."
    ),
}


class PromptAIError(RuntimeError):
    """A user-presentable local AI provider failure."""

    def __init__(self, message: str, *, code: str = "prompt_ai_error") -> None:
        super().__init__(message)
        self.code = code


class _NoRedirectHandler(urllib_request.HTTPRedirectHandler):
    """Keep the fixed loopback request from following provider redirects."""

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # noqa: ANN001
        return None


def _model_name(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    text = value.strip()
    if not text or len(text) > 200 or "\x00" in text:
        return ""
    return text


def _clean_generated_prompt(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    text = value.strip()
    if text.startswith("```") and text.endswith("```"):
        lines = text.splitlines()
        if len(lines) >= 3:
            text = "\n".join(lines[1:-1]).strip()
    for prefix in (
        "Rephrased prompt:",
        "Expanded prompt:",
        "Adapted prompt:",
        "Prompt:",
        "Result:",
    ):
        if text.casefold().startswith(prefix.casefold()):
            text = text[len(prefix) :].strip()
            break
    if len(text) > PROMPT_AI_MAX_OUTPUT_CHARS:
        raise PromptAIError(
            "Ollama returned a prompt that is too long.",
            code="prompt_ai_output_too_large",
        )
    return text


class OllamaPromptClient:
    """Minimal non-streaming client for a local Ollama server."""

    def __init__(
        self,
        *,
        opener: Callable[..., Any] | None = None,
        base_url: str = OLLAMA_BASE_URL,
    ) -> None:
        self._opener = opener or urllib_request.build_opener(_NoRedirectHandler()).open
        self.base_url = base_url.rstrip("/")

    def _json(
        self,
        path: str,
        *,
        payload: dict[str, Any] | None = None,
        timeout: float,
        max_bytes: int,
    ) -> dict[str, Any]:
        data = None
        headers = {"Accept": "application/json"}
        method = "GET"
        if payload is not None:
            data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            headers["Content-Type"] = "application/json"
            method = "POST"
        request = urllib_request.Request(
            f"{self.base_url}{path}",
            data=data,
            headers=headers,
            method=method,
        )
        response = None
        try:
            response = self._opener(request, timeout=timeout)
            body = response.read(max_bytes + 1)
            if len(body) > max_bytes:
                raise PromptAIError(
                    "Ollama returned more data than Prompt Studio can accept.",
                    code="prompt_ai_response_too_large",
                )
            result = json.loads(body.decode("utf-8"))
        except PromptAIError:
            raise
        except urllib_error.HTTPError as error:
            try:
                detail = json.loads(error.read(64 * 1024).decode("utf-8"))
                message = str(detail.get("error") or "").strip()
            except Exception:
                message = ""
            raise PromptAIError(
                message or f"Ollama request failed ({error.code}).",
                code="prompt_ai_provider_error",
            ) from error
        except (urllib_error.URLError, TimeoutError, OSError) as error:
            raise PromptAIError(
                "Local Ollama is not reachable at 127.0.0.1:11434.",
                code="prompt_ai_unavailable",
            ) from error
        except (UnicodeError, json.JSONDecodeError, ValueError, TypeError) as error:
            raise PromptAIError(
                "Ollama returned an invalid response.",
                code="prompt_ai_invalid_response",
            ) from error
        finally:
            close = getattr(response, "close", None)
            if callable(close):
                close()
        if not isinstance(result, dict):
            raise PromptAIError(
                "Ollama returned an invalid response.",
                code="prompt_ai_invalid_response",
            )
        if isinstance(result.get("error"), str) and result["error"].strip():
            raise PromptAIError(
                result["error"].strip(),
                code="prompt_ai_provider_error",
            )
        return result

    def list_models(self) -> list[str]:
        payload = self._json(
            "/api/tags",
            timeout=OLLAMA_STATUS_TIMEOUT_SECONDS,
            max_bytes=OLLAMA_STATUS_MAX_BYTES,
        )
        models: list[str] = []
        seen: set[str] = set()
        for entry in payload.get("models") or []:
            if not isinstance(entry, dict):
                continue
            name = _model_name(entry.get("model") or entry.get("name"))
            key = name.casefold()
            if name and key not in seen:
                seen.add(key)
                models.append(name)
        return models

    def status(self, preferred_model: str = "") -> dict[str, Any]:
        preferred = _model_name(preferred_model)
        try:
            models = self.list_models()
        except PromptAIError as error:
            return {
                "provider": "ollama",
                "available": False,
                "model": preferred,
                "models": [],
                "error": str(error),
                "error_code": error.code,
            }
        selected = next(
            (model for model in models if model.casefold() == preferred.casefold()),
            models[0] if models else "",
        )
        warning = ""
        if preferred and selected and selected.casefold() != preferred.casefold():
            warning = (
                f"Configured model “{preferred}” is not installed; "
                f"using “{selected}”."
            )
        return {
            "provider": "ollama",
            "available": bool(selected),
            "model": selected,
            "models": models,
            "configured_model": preferred,
            "warning": warning,
            "error": "" if selected else "Ollama is running, but no local models are installed.",
            "error_code": "" if selected else "prompt_ai_no_models",
        }

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        *,
        preferred_model: str = "",
        options: dict[str, Any] | None = None,
        thinking: bool = False,
    ) -> dict[str, Any]:
        """Generate one prompt from caller-owned system and user messages.

        Prompt Generator uses this lower-level entry point while Prompt Studio
        continues to use :meth:`transform` with its curated action prompts.
        The provider remains fixed to the local loopback Ollama service and the
        same request/response bounds apply to both callers.
        """

        if not isinstance(system_prompt, str) or not isinstance(user_prompt, str):
            raise PromptAIError(
                "Ollama system_prompt and user_prompt must be strings.",
                code="prompt_ai_invalid_prompt",
            )
        system = system_prompt.strip()
        user = user_prompt.strip()
        if len(system) + len(user) > PROMPT_AI_MAX_INPUT_CHARS:
            raise PromptAIError(
                "The combined Ollama system and user prompts are too long.",
                code="prompt_ai_input_too_large",
            )
        if options is not None and not isinstance(options, dict):
            raise PromptAIError(
                "Ollama generation options must be an object.",
                code="prompt_ai_invalid_prompt",
            )

        status = self.status(preferred_model)
        if not status["available"]:
            raise PromptAIError(
                status["error"],
                code=status["error_code"] or "prompt_ai_unavailable",
            )
        preferred = preferred_model.strip()
        if preferred and status.get("warning"):
            raise PromptAIError(
                (
                    f'The selected Ollama model "{preferred}" is not installed. '
                    "Refresh the model list and choose an installed local model."
                ),
                code="prompt_ai_model_not_installed",
            )
        model = status["model"]
        payload: dict[str, Any] = {
            "model": model,
            "prompt": user,
            "system": system,
            "stream": False,
            "options": dict(options or {}),
        }
        if bool(thinking):
            payload["think"] = True
        result = self._json(
            "/api/generate",
            payload=payload,
            timeout=OLLAMA_GENERATE_TIMEOUT_SECONDS,
            max_bytes=OLLAMA_GENERATE_MAX_BYTES,
        )
        generated = _clean_generated_prompt(result.get("response"))
        if not generated:
            raise PromptAIError(
                "Ollama returned an empty prompt.",
                code="prompt_ai_empty_response",
            )
        return {
            "provider": "ollama",
            "model": model,
            "prompt": generated,
        }

    def transform(
        self,
        mode: str,
        prompt: str,
        *,
        preferred_model: str = "",
        change_request: str = "",
        constraints: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        normalized_mode = str(mode or "").strip().casefold()
        if normalized_mode not in _MODE_SYSTEM_PROMPTS:
            raise PromptAIError(
                "Unsupported AI prompt action.",
                code="prompt_ai_invalid_mode",
            )
        if not isinstance(prompt, str):
            raise PromptAIError(
                "Preview text must be a string.",
                code="prompt_ai_invalid_prompt",
            )
        source = prompt.strip()
        if not source:
            raise PromptAIError(
                "Generate a Preview before using AI tools.",
                code="prompt_ai_empty_prompt",
            )
        change = ""
        visual_constraints: list[str] = []
        if normalized_mode == "adapt":
            if not isinstance(change_request, str):
                raise PromptAIError(
                    "Change Request must be a string.",
                    code="prompt_ai_invalid_prompt",
                )
            change = change_request.strip()
            if constraints is not None and not isinstance(constraints, dict):
                raise PromptAIError(
                    "Visual constraints must be an object.",
                    code="prompt_ai_invalid_prompt",
                )
            constraint_source = constraints or {}
            style_pack = constraint_source.get("style_pack", "")
            color_weather = constraint_source.get("color_weather", "")
            categories = constraint_source.get("categories", [])
            if not isinstance(style_pack, str) or not isinstance(color_weather, str):
                raise PromptAIError(
                    "Visual constraints must contain text values.",
                    code="prompt_ai_invalid_prompt",
                )
            if not isinstance(categories, list) or any(
                not isinstance(item, str) for item in categories
            ):
                raise PromptAIError(
                    "Category constraints must be a list of strings.",
                    code="prompt_ai_invalid_prompt",
                )
            if style_pack.strip():
                visual_constraints.append(f"Style Pack: {style_pack.strip()}")
            visual_constraints.extend(
                f"Category: {item.strip()}"
                for item in categories[:24]
                if item.strip()
            )
            if color_weather.strip():
                visual_constraints.append(
                    f"Color Weather: {color_weather.strip()}"
                )
            source = "\n\n".join(
                part
                for part in (
                    f"SOURCE PROMPT:\n{source}",
                    f"CHANGE REQUEST:\n{change}" if change else "",
                    (
                        "VISUAL CONSTRAINTS:\n"
                        + "\n".join(f"- {item}" for item in visual_constraints)
                    ) if visual_constraints else "",
                )
                if part
            )
        if len(source) > PROMPT_AI_MAX_INPUT_CHARS:
            raise PromptAIError(
                "The prompt source and its constraints are too long for the AI prompt tool.",
                code="prompt_ai_input_too_large",
            )
        status = self.status(preferred_model)
        if not status["available"]:
            raise PromptAIError(
                status["error"],
                code=status["error_code"] or "prompt_ai_unavailable",
            )
        model = status["model"]
        result = self._json(
            "/api/generate",
            payload={
                "model": model,
                "prompt": source,
                "system": _MODE_SYSTEM_PROMPTS[normalized_mode],
                "stream": False,
                "options": {
                    "temperature": (
                        0.35 if normalized_mode == "rephrase"
                        else 0.45 if normalized_mode == "adapt"
                        else 0.55
                    ),
                },
            },
            timeout=OLLAMA_GENERATE_TIMEOUT_SECONDS,
            max_bytes=OLLAMA_GENERATE_MAX_BYTES,
        )
        generated = _clean_generated_prompt(result.get("response"))
        if not generated:
            raise PromptAIError(
                "Ollama returned an empty prompt.",
                code="prompt_ai_empty_response",
            )
        return {
            "provider": "ollama",
            "model": model,
            "mode": normalized_mode,
            "prompt": generated,
        }


__all__ = [
    "OLLAMA_BASE_URL",
    "OLLAMA_GENERATE_MAX_BYTES",
    "OLLAMA_GENERATE_TIMEOUT_SECONDS",
    "OLLAMA_STATUS_MAX_BYTES",
    "OLLAMA_STATUS_TIMEOUT_SECONDS",
    "OllamaPromptClient",
    "PROMPT_AI_MAX_INPUT_CHARS",
    "PROMPT_AI_MAX_OUTPUT_CHARS",
    "PromptAIError",
]
