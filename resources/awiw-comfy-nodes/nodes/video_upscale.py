"""VIDEO in, larger VIDEO out, with one of three engines."""
from __future__ import annotations

if __package__ == "nodes":
    from features.UpscaleStudio import COLOR_CORRECTION_METHODS, MAX_SEED, _core_model_options, _core_vae_options, _expand_upscale_studio
    from features.VideoUpscale import QUALITIES, SIZES, relay_files, stream_upscale_video
else:
    from ..features.UpscaleStudio import COLOR_CORRECTION_METHODS, MAX_SEED, _core_model_options, _core_vae_options, _expand_upscale_studio
    from ..features.VideoUpscale import QUALITIES, SIZES, relay_files, stream_upscale_video

# The ID of the time when RTX was its only engine: saved workflows carry it.
NODE_ID = "Anythingwhatiwant_RTXVideoUpscale"
DISPLAY_NAME = "Upscale Video"
ENGINES = {"relayvsr": ("2x", "4k", "4x"), "rtx-vsr": ("2x", "4k", "custom"), "seedvr2": ("2x",)}


def create_video_upscale(api):
    io = api.io

    def row(kind, name, **options):
        return kind.Input(name, optional=True, socketless=True, **options)

    class VideoUpscale(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "VideoUpscale"

        @classmethod
        def define_schema(cls):
            models, vaes = _core_model_options(), _core_vae_options()
            return io.Schema(node_id=NODE_ID, display_name=DISPLAY_NAME, enable_expand=True,
                category="Anythingwhatiwant/Video", search_aliases=["rtx", "vsr", "relayvsr", "seedvr2", "video upscale", "4k"],
                description="Enlarge a video with RelayVSR, NVIDIA RTX VSR or SeedVR2. Frame rate and sound stay as they are; nothing is cropped. Models are never downloaded automatically.",
                inputs=[io.Video.Input("video"),
                    io.Int.Input("width", default=3840, min=64, max=4096, step=8),
                    io.Int.Input("height", default=2160, min=64, max=4096, step=8),
                    io.Combo.Input("quality", options=list(QUALITIES), default="ULTRA"),
                    io.Float.Input("strength", default=1.0, min=0.0, max=1.0, step=0.01),
                    row(io.Combo, "engine", options=list(ENGINES), default="relayvsr",
                        extra_dict={"relay_factors": [factor for factor in (2, 4) if None not in relay_files(factor)]}),
                    row(io.Combo, "size", options=list(SIZES), default="2x"),
                    row(io.Float, "detail", default=0.6, min=0.0, max=1.0, step=0.01,
                        tooltip="How much of the detail RelayVSR draws is kept. High values can make skin bumpy."),
                    row(io.Combo, "core_model", options=models, default=models[0]),
                    row(io.Combo, "core_vae", options=vaes, default=vaes[0]),
                    row(io.Combo, "color_correction", options=list(COLOR_CORRECTION_METHODS), default="lab"),
                    row(io.Int, "tile_size", default=512, min=0, max=4096, step=64, tooltip="0 = ComfyUI decides."),
                    row(io.Int, "video_chunk_frames", default=0, min=0, max=129, tooltip="0 = the whole clip together. Otherwise 5, 9, 13, … 129."),
                    row(io.Int, "seed_value", default=0, min=0, max=MAX_SEED)],
                outputs=[io.Video.Output("video")])

        # A call that names no engine comes from the time when RTX was the only one.
        @classmethod
        def execute(cls, video, width=3840, height=2160, quality="ULTRA", strength=1.0, engine="rtx-vsr", size="custom", detail=0.6,
                    core_model=None, core_vae=None, color_correction="lab", tile_size=512, video_chunk_frames=0, seed_value=0):
            if size not in ENGINES.get(engine, ()):
                raise ValueError(f"{engine} does not make this size. Choose one of: {', '.join(ENGINES.get(engine, ENGINES))}.")
            if engine == "seedvr2":
                made = _expand_upscale_studio(video=video, core_model=core_model, core_vae=core_vae, scale_mode="2x", max_edge=0,
                    color_correction=color_correction, tile_size=tile_size, video_chunk_frames=video_chunk_frames, seed_value=seed_value)
                return io.NodeOutput(made["result"][1], ui=made["ui"], expand=made["expand"])
            result, status = stream_upscale_video(video, engine=engine, size=size, width=width, height=height,
                quality=quality, strength=strength, detail=detail)
            return io.NodeOutput(result, ui={"upscale_studio_status": [status]})

    return VideoUpscale


__all__ = ["NODE_ID", "DISPLAY_NAME", "ENGINES", "create_video_upscale"]
