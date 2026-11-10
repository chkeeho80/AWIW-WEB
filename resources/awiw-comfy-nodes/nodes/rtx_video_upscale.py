"""VIDEO-only, bounded-memory RTX VSR node."""
from __future__ import annotations

if __package__ == "nodes":
    from features.RTXVideoUpscale import QUALITIES, stream_upscale_video
else:
    from ..features.RTXVideoUpscale import QUALITIES, stream_upscale_video

NODE_ID = "Anythingwhatiwant_RTXVideoUpscale"
DISPLAY_NAME = "RTX Video Upscale"


def create_rtx_video_upscale(api):
    io = api.io

    class RTXVideoUpscale(io.ComfyNode):
        _awiw_native_v3 = True
        _awiw_component = "RTXVideoUpscale"

        @classmethod
        def define_schema(cls):
            return io.Schema(node_id=NODE_ID, display_name=DISPLAY_NAME,
                category="Anythingwhatiwant/Video", search_aliases=["rtx", "vsr", "video upscale", "4k"],
                description="Stream a file-backed SDR video through installed NVIDIA RTX VSR. Fits without cropping, adds black padding when needed, and returns a silent H.264 VIDEO. Audio is attached by AWIW's final assembly. No models are downloaded.",
                inputs=[io.Video.Input("video"),
                    io.Int.Input("width", default=3840, min=64, max=4096, step=8),
                    io.Int.Input("height", default=2160, min=64, max=4096, step=8),
                    io.Combo.Input("quality", options=list(QUALITIES), default="ULTRA"),
                    io.Float.Input("strength", default=1.0, min=0.0, max=1.0, step=0.01)],
                outputs=[io.Video.Output("video")])

        @classmethod
        def execute(cls, video, width, height, quality="ULTRA", strength=1.0):
            result, status = stream_upscale_video(video, width, height, quality, strength)
            return io.NodeOutput(result, ui={"upscale_studio_status": [status]})

    return RTXVideoUpscale


__all__ = ["NODE_ID", "DISPLAY_NAME", "create_rtx_video_upscale"]
