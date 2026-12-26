"""Draw the same small picture at many ratios of two or three models.

The models are loaded once. ComfyUI loads the first one with its LoRAs and keeps
its own copy of every weight (each is given an empty patch for that); between two
pictures only the weights on the device are written anew. Nothing is mixed into
the LoRAs, and ComfyUI puts the model back from its own copy afterwards.
"""
from __future__ import annotations

import os
from pathlib import Path
import re

try:
    from ..SamplerStudio import sample_latent
except ImportError:  # Loaded by itself in tests.
    from features.SamplerStudio import sample_latent

PARTS = 10
MAX_CELLS = 66
STEP_ASIDE = 2**30
FOLDER = "awiw-model-blend"
INNER = "diffusion_model."


def parse_cells(text, models):
    """'5-3-2,10-0-0' as shares; every cell once, each making ten parts."""
    cells = []
    for word in str(text).split(","):
        if not re.fullmatch(r"\d{1,2}(-\d{1,2}){%d}" % (models - 1), word.strip()):
            raise ValueError("Write each ratio as parts of ten, one for every model.")
        cell = tuple(int(part) for part in word.strip().split("-"))
        if sum(cell) != PARTS:
            raise ValueError("The parts of a ratio must make ten.")
        cells.append(cell)
    if len(cells) > MAX_CELLS or len(set(cells)) != len(cells):
        raise ValueError("Give each ratio once.")
    return cells


def valid_run(run):
    if not re.fullmatch(r"[A-Za-z0-9-]{8,64}", str(run)):
        raise ValueError("Use a plain run name.")
    return str(run)


class BlendedModel:
    """The loaded model whose weights stand at one ratio at a time."""

    def __init__(self, model, others):
        import comfy.model_management as management

        self.management = management
        own = model.model_state_dict(INNER)
        self.sources = []
        for other in others:
            weights = other.model_state_dict(INNER)
            if weights.keys() != own.keys() or any(weights[key].shape != own[key].shape for key in own):
                raise ValueError("These models are not of the same family and cannot be mixed.")
            self.sources.append(weights)
        if any(type(weight).__name__ == "QuantizedTensor" for rows in (own, *self.sources) for weight in rows.values()):
            raise ValueError("A model saved in a light 8-bit form cannot be mixed. Choose its full file.")
        self.keys = [key for key in own if own[key].is_floating_point()]
        self.model = model.clone(disable_dynamic=True)
        self.loras = {key: list(rows) for key, rows in self.model.patches.items()}
        self.model.add_patches({key: (own[key].new_zeros(()),) for key in self.keys}, 0.0)
        self.tables = None

    def _weights(self):
        import comfy.utils

        return {key: comfy.utils.get_attr(self.model.model, key) for key in self.keys}

    def _prepare(self, weights):
        """Every model as it is in its file, on the graphics card as far as there is room."""
        import torch

        size = sum(weight.nbytes for weight in weights.values())
        device = self.model.load_device
        room = self.management.get_free_memory(device) - self.management.extra_reserved_memory() - self.management.minimum_inference_memory()
        place = device if room > size * (1 + len(self.sources)) else torch.device("cpu")
        clean = {key: self.model.backup[key].weight for key in self.keys}
        self.tables = [{key: rows[key].to(place, copy=True) for key in self.keys} for rows in (clean, *self.sources)]

    def stand_at(self, cell):
        """Load the model if ComfyUI has put it away meanwhile, and write the ratio into it.

        The numbers are those of ModelMergeSimple, one after the other and before the LoRAs, by ComfyUI's own calculation:
        rounded in another way, the same seed draws other things.
        """
        import comfy.float
        import comfy.lora
        import comfy.utils

        self.management.load_models_gpu([self.model], force_full_load=True)
        while not self.whole:
            self.give_way()
            self.management.load_models_gpu([self.model], force_full_load=True)
        weights = self._weights()
        if self.tables is None:
            self._prepare(weights)
        kept, merges = cell[0], []
        for rows, share in zip(self.tables[1:], cell[1:]):
            if share:
                ratio = kept / (kept + share)
                kept += share
                merges.append((rows, 1.0 - ratio, ratio))
        first = self.tables[0]
        for key, weight in weights.items():
            patches = [(part, (rows[key],), ratio, None, None) for rows, part, ratio in merges] + self.loras.get(key, [])
            if patches:
                mixed = first[key].to(weight.device, self.management.lora_compute_dtype(weight.device), copy=True)
                mixed = comfy.lora.calculate_weight(patches, mixed, key)
                weight.copy_(comfy.float.stochastic_rounding(mixed, weight.dtype, seed=comfy.utils.string_to_seed(key)))
            else:
                weight.copy_(first[key])

    @property
    def whole(self):
        """A model ComfyUI keeps partly off the card is read from its own copy there, not from the ratio."""
        return not self.model.model.model_lowvram

    def give_way(self):
        """Something else took the room meanwhile: a part of the tables waits in ordinary memory from here on."""
        moved = 0
        for rows in reversed(self.tables or ()):
            for key, row in rows.items():
                if row.device.type != "cpu" and moved < STEP_ASIDE:
                    rows[key] = row.to("cpu")
                    moved += row.nbytes
        if not moved:
            raise RuntimeError("There is not enough free graphics memory to mix these models.")
        self.management.soft_empty_cache()

    def leave(self):
        """What stands on the device is no ratio of anyone's: ComfyUI takes it back to its own copy."""
        self.tables = None
        self.management.unload_model_and_clones(self.model)


def draw_cells(model, others, positive, negative, vae, latent, cells, run, seed, steps, cfg, sampler_name, scheduler, *, folder=None):
    """Draw every cell in turn; each is a file as soon as it is ready, and the progress counts the files."""
    import comfy.model_management
    import comfy.sample
    import comfy.utils
    from PIL import Image

    if folder is None:
        import folder_paths
        folder = Path(folder_paths.get_temp_directory()) / FOLDER / valid_run(run)
    folder.mkdir(parents=True, exist_ok=True)
    samples = comfy.sample.fix_empty_latent_channels(
        model, latent["samples"], latent.get("downscale_ratio_spacial"), latent.get("downscale_ratio_temporal"))
    noise = comfy.sample.prepare_noise(samples, seed)
    settings = {"steps": steps, "cfg": cfg, "sampler_name": sampler_name, "scheduler": scheduler, "denoise": 1.0}
    progress, blended = comfy.utils.ProgressBar(len(cells)), BlendedModel(model, others)

    def draw(cell):
        blended.stand_at(cell)
        return sample_latent(blended.model, noise, samples, positive, negative, settings, seed, disable_pbar=True)

    try:
        for index, cell in enumerate(cells):
            comfy.model_management.throw_exception_if_processing_interrupted()
            drawn = draw(cell)
            while not blended.whole:
                blended.give_way()
                drawn = draw(cell)
            image = vae.decode(drawn)
            picture = image.reshape(-1, *image.shape[-3:])[0].mul(255).round().clamp(0, 255).byte().cpu().numpy()
            file = folder / ("-".join(str(share) for share in cell) + ".jpg")
            part = file.with_suffix(".part")
            Image.fromarray(picture).save(part, "JPEG", quality=88)
            os.replace(part, file)
            progress.update_absolute(index + 1, len(cells))
    finally:
        blended.leave()
    return len(cells)
