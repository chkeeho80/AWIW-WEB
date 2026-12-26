"""Small pictures of one prompt at many ratios of two or three models."""
from __future__ import annotations

if __package__ == "nodes":
    from features.ModelBlendCells import draw_cells, parse_cells, valid_run
    from features.SamplerStudio import _runtime_samplers, _runtime_schedulers
else:
    from ..features.ModelBlendCells import draw_cells, parse_cells, valid_run
    from ..features.SamplerStudio import _runtime_samplers, _runtime_schedulers

NODE_ID = "Anythingwhatiwant_ModelBlendCells"
DISPLAY_NAME = "Model Blend Cells"


def create_model_blend_cells(api):
    io = api.io

    class ModelBlendCells(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "ModelBlendCells"

        @classmethod
        def define_schema(cls):
            return io.Schema(node_id=NODE_ID, display_name=DISPLAY_NAME, category="_internal/Anythingwhatiwant",
                is_output_node=True, is_dev_only=True, not_idempotent=True,
                description="Used by AWIW's Create screen: loads two or three models of one family once and draws the same small picture at each given ratio into ComfyUI's temporary folder. No model file is written.",
                inputs=[io.Model.Input("model"), io.Model.Input("model_2"), io.Model.Input("model_3", optional=True),
                    io.Conditioning.Input("positive"), io.Conditioning.Input("negative"), io.Vae.Input("vae"), io.Latent.Input("latent_image"),
                    io.String.Input("cells", default="5-5"), io.String.Input("run", default=""),
                    io.Int.Input("seed", default=0, min=0, max=0xffffffffffffffff, control_after_generate=False),
                    io.Int.Input("steps", default=16, min=1, max=1000),
                    io.Float.Input("cfg", default=1.0, min=0.0, max=100.0, step=0.1),
                    io.Combo.Input("sampler_name", options=list(_runtime_samplers())),
                    io.Combo.Input("scheduler", options=list(_runtime_schedulers()))],
                outputs=[])

        @classmethod
        def execute(cls, model, model_2, positive, negative, vae, latent_image, cells, run, seed, steps, cfg, sampler_name, scheduler, model_3=None):
            others = [other for other in (model_2, model_3) if other is not None]
            drawn = draw_cells(model, others, positive, negative, vae, latent_image, parse_cells(cells, 1 + len(others)), valid_run(run),
                seed, steps, cfg, sampler_name, scheduler)
            return io.NodeOutput(ui={"model_blend_cells": [drawn]})

    return ModelBlendCells


__all__ = ["NODE_ID", "DISPLAY_NAME", "create_model_blend_cells"]
