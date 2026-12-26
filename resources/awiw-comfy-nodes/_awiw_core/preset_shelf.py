"""The one shelf of model presets, read and written by these nodes and by the AWIW app.

A preset a person keeps is one JSON file in a folder both sides know, so neither can write over the other's list. The app's own
side of it is ``backend/model-presets.mjs``; the fields are the same there. The makers' presets are never written: their values
come from ``web/_awiw_core/official_presets.js`` and their files from Model Studio's profiles.
"""

from __future__ import annotations

import asyncio
import json
import math
import os
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

try:
    from .atomic_io import atomic_replace
    from .http import request_json_object
except ImportError:  # Direct imports used by tests and standalone tooling.
    from _awiw_core.atomic_io import atomic_replace
    from _awiw_core.http import request_json_object

API_BASE = "/anythingwhatiwant/presets"
LIMIT = 200
_ID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}")
_OFFICIAL = Path(__file__).resolve().parents[1] / "web/_awiw_core/official_presets.js"


def official_presets() -> list[dict[str, Any]]:
    text = _OFFICIAL.read_text(encoding="utf-8")
    return json.loads(text[text.index("[\n") : text.index("\n]") + 2])


def shelf_folder() -> Path:
    """The app's folder when AWIW started ComfyUI; ComfyUI's own user folder otherwise."""

    owned = os.environ.get("AWIW_PRESETS_DIR", "").strip()
    if owned:
        folder = Path(owned)
        if not folder.is_absolute():
            raise ValueError("AWIW_PRESETS_DIR must be an absolute path")
        return folder
    import folder_paths

    return Path(folder_paths.get_user_directory()) / "Anythingwhatiwant" / "Presets"


def _text(value: Any, field: str, maximum: int, *, required: bool = False) -> str:
    text = value.strip() if isinstance(value, str) else ""
    if (value is not None and not isinstance(value, str)) or len(text) > maximum or "\0" in text:
        raise ValueError(f"{field} must be text of up to {maximum} characters")
    if required and not text:
        raise ValueError(f"{field} must not be empty")
    return text


def _number(value: Any, field: str, low: float, high: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f"{field} must be a number from {low:g} to {high:g}")
    return value


def _lora(row: Any) -> dict[str, Any]:
    if not isinstance(row, dict):
        raise ValueError("Each LoRA must be an object")
    strength = _number(row.get("strengthModel", 1), "LoRA strength", -100, 100)
    kept = {"name": _text(row.get("name"), "LoRA name", 1000, required=True), "strengthModel": strength}
    if row.get("strengthClip") is not None:
        kept["strengthClip"] = _number(row["strengthClip"], "LoRA strength", -100, 100)
    return kept


def clean_preset(value: dict[str, Any]) -> dict[str, Any]:
    """The preset as it is kept. Files are only named: nothing here says whether they belong together. A text encoder, VAE, sampler
    or scheduler left empty is the one of the way it is made (``recipeId``)."""

    source = value.get("source")
    if source not in ("checkpoint", "diffusion"):
        raise ValueError("source must be checkpoint or diffusion")
    clips, loras, steps = value.get("clips") or [], value.get("loras") or [], value.get("steps")
    if not isinstance(clips, list) or len(clips) > 2 or not isinstance(loras, list) or len(loras) > 128:
        raise ValueError("A preset holds up to 2 text encoders and 128 LoRAs")
    if isinstance(steps, bool) or not isinstance(steps, int) or not 1 <= steps <= 1000:
        raise ValueError("steps must be a whole number from 1 to 1000")
    return {
        "kind": "image",
        "name": " ".join(_text(value.get("name"), "name", 60, required=True).split()),
        "recipeId": _text(value.get("recipeId"), "recipeId", 80),
        "source": source,
        "primary": _text(value.get("primary"), "model", 1000, required=True),
        "second": _text(value.get("second"), "second model", 1000),
        "clips": [_text(name, "text encoder", 1000, required=True) for name in clips],
        "clipType": _text(value.get("clipType"), "clip type", 80),
        "vae": _text(value.get("vae"), "VAE", 1000),
        "steps": steps,
        "cfg": _number(value.get("cfg"), "cfg", 0, 100),
        "sampler": _text(value.get("sampler"), "sampler", 64),
        "scheduler": _text(value.get("scheduler"), "scheduler", 64),
        "loras": [_lora(row) for row in loras],
    }


def _path(preset_id: Any) -> Path:
    if not isinstance(preset_id, str) or not _ID.fullmatch(preset_id):
        raise ValueError("That preset does not exist")
    return shelf_folder() / f"{preset_id}.json"


def own_presets() -> list[dict[str, Any]]:
    """What the person kept, newest first. A file that cannot be read is left where it is and out of the list."""

    rows = []
    folder = shelf_folder()
    for path in folder.glob("*.json") if folder.is_dir() else ():
        try:
            row = json.loads(path.read_text(encoding="utf-8"))
            if row.get("kind") == "image" and row.get("id") == path.stem:
                rows.append(row)
        except (OSError, ValueError, AttributeError):
            continue
    return sorted(rows, key=lambda row: str(row.get("createdAt", "")), reverse=True)


def keep_preset(value: dict[str, Any], preset_id: str | None = None) -> dict[str, Any]:
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    created = now
    if preset_id:
        try:
            created = json.loads(_path(preset_id).read_text(encoding="utf-8")).get("createdAt", now)
        except FileNotFoundError as error:
            raise ValueError("That preset does not exist any more") from error
    elif len(own_presets()) >= LIMIT:
        raise ValueError(f"Keep up to {LIMIT} presets")
    row = {"id": preset_id or str(uuid.uuid4()), **clean_preset(value), "createdAt": created, "updatedAt": now}
    path = _path(row["id"])
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_replace(path, (json.dumps(row, ensure_ascii=False, indent=1) + "\n").encode("utf-8"))
    return row


def forget_preset(preset_id: Any) -> None:
    try:
        _path(preset_id).unlink()
    except FileNotFoundError:
        pass  # Already forgotten on the other side.


def register_routes(profiles, checkpoints) -> bool:
    """``profiles`` tells which files each maker's preset loads here (Model Studio's snapshot), ``checkpoints``
    which checkpoints there are."""

    try:
        from aiohttp import web
        from server import PromptServer
    except ImportError:
        return False
    server = getattr(PromptServer, "instance", None)
    if server is None or getattr(server, "_awiw_preset_routes", False):
        return server is not None

    def listing() -> dict[str, Any]:
        found = {profile["id"]: profile for profile in profiles()}
        official = []
        for preset in official_presets():
            profile = found.get(preset["profile"])
            if profile is None:
                continue
            # A checkpoint family is known by its folder: any file of it is made the same way.
            files = profile["components"]["model"]["candidates"] if preset["group"] == "diffusion" else [
                name for name in checkpoints() if re.split(r"[\\/]", name)[0].upper() in preset["folders"] and re.search(r"[\\/]", name)
            ]
            official.append({**preset, "files": files, "ready": profile["status"] == "ready", "settings": profile["suggested_settings"]})
        return {"own": own_presets(), "official": official}

    async def answer(work):
        try:
            return web.json_response(await asyncio.to_thread(work))
        except (OSError, ValueError) as error:
            return web.json_response({"error": str(error)}, status=400)

    async def read(_request):
        return await answer(listing)

    async def keep(request):
        try:
            body = await request_json_object(request)
        except ValueError as error:
            return web.json_response({"error": str(error)}, status=400)
        return await answer(lambda: keep_preset(body, body.get("id")))

    async def forget(request):
        return await answer(lambda: forget_preset(request.match_info["id"]) or {"removed": request.match_info["id"]})

    server.routes.get(API_BASE)(read)
    server.routes.post(API_BASE)(keep)
    server.routes.delete(API_BASE + "/{id}")(forget)
    server._awiw_preset_routes = True
    return True
