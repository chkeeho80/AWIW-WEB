"""Small native node connecting AWIW model selections to external H3 Relay."""

import folder_paths
import importlib
import json
import nodes
from comfy_api.latest import ComfyExtension, io
from .sequence import configure_sequence
from .endpoint import accepted_video_tail, exact_delivery


class AWIWH3RelaySequenceConfigure(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="AWIWH3RelaySequenceConfigure",
            display_name="AWIW H3 Relay model selection",
            category="AWIW/integrations",
            inputs=[
                io.Custom("H3_RELAY_SEQUENCE").Input("sequence"),
                io.String.Input("run_name"),
                io.Combo.Input("clip_name", options=folder_paths.get_filename_list("text_encoders")),
                io.Combo.Input("vae_name", options=folder_paths.get_filename_list("vae")),
                io.Combo.Input("audio_vae_name", options=folder_paths.get_filename_list("vae")),
                io.Combo.Input("clip_device", options=["default", "cpu"]),
                io.Int.Input("width", min=32, max=2048, step=32),
                io.Int.Input("height", min=32, max=2048, step=32),
            ],
            outputs=[io.Custom("H3_RELAY_SEQUENCE").Output("sequence")],
        )

    @classmethod
    def execute(cls, sequence, run_name, clip_name, vae_name, audio_vae_name, clip_device,
                width, height):
        for role, name in (("text_encoders", clip_name), ("vae", vae_name), ("vae", audio_vae_name)):
            folder_paths.get_full_path_or_raise(role, name)
        return io.NodeOutput(configure_sequence(sequence, run_name, clip_name, vae_name,
                                               audio_vae_name, width, height, clip_device))


class AWIWH3RelayAcceptedVideoContext(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="AWIWH3RelayAcceptedVideoContext",
            display_name="AWIW H3 Relay accepted take endpoint",
            category="AWIW/integrations",
            inputs=[
                io.Custom("H3_RELAY_SEQUENCE").Input("sequence"),
                io.Video.Input("video"),
                io.Int.Input("end_frame", min=18, max=3600),
                io.String.Input("prompt"),
                io.Int.Input("seed", min=0, max=18446744073709551615),
                io.Int.Input("raw_frames", min=124, max=362, step=17),
                io.Int.Input("h3_steps", min=1, max=100),
            ],
            outputs=[io.Custom("H3_CHAIN_STATE").Output("state")],
        )

    @classmethod
    def execute(cls, sequence, video, end_frame, prompt, seed, raw_frames, h3_steps):
        # Resolve the installed external implementation through its registered
        # node, rather than assuming a Python package name for custom_nodes.
        registered = nodes.NODE_CLASS_MAPPINGS.get("H3RelayInternalChainContext")
        if registered is None:
            raise ValueError("Install the verified H3 Relay continuation runtime.")
        context = importlib.import_module(registered.__module__)
        sequence = context._steer_sequence(sequence)
        if sequence.get("segments"):
            raise ValueError("Displayed-end continuation starts an independent sequence.")
        components = video.get_components()
        frames, audio, receipt = accepted_video_tail(
            components.images, components.frame_rate, end_frame, components.audio,
            int(sequence["width"]), int(sequence["height"]))
        plan = context._normalize_plan(
            plan_json=json.dumps({"shots": [{"id": "accepted-end-continuation",
                "prompt": prompt, "seed": str(seed), "length": raw_frames,
                "steps": h3_steps}]}),
            run_name=str(sequence["run_name"]), width=int(sequence["width"]),
            height=int(sequence["height"]), context_length=18, encode_mode="video",
            anchor_mode="head", crop="disabled", audio_mode="generated_audio",
            audio_context_length=18, default_duration_seconds=raw_frames / 24,
            default_steps=h3_steps, base_seed=0, segment_crf=18,
            generation_fingerprint=str(sequence["generation_fingerprint"]),
            video_blend_frames=0, continuation_mode="sliding_history")
        external = {"version": 1, "base_plan_hash": plan["plan_hash"],
                    "context_frames": frames, "context_audio": audio}
        external["context_hash"] = context._fingerprint(context._external_context_contract(external))
        plan = context._plan_with_external_context(plan, external)
        state = context._initial_state(plan, 1, 1, external_context=external)
        state["awiw_accepted_endpoint"] = receipt
        return io.NodeOutput(state)


class AWIWH3RelayExactDelivery(io.ComfyNode):
    @classmethod
    def define_schema(cls):
        return io.Schema(
            node_id="AWIWH3RelayExactDelivery",
            display_name="AWIW H3 Relay exact shot delivery",
            category="AWIW/integrations",
            inputs=[io.Image.Input("images"), io.Int.Input("frame_count", min=1, max=362),
                    io.Audio.Input("audio", optional=True)],
            outputs=[io.Image.Output("images"), io.Audio.Output("audio")],
        )

    @classmethod
    def execute(cls, images, frame_count, audio=None):
        return io.NodeOutput(*exact_delivery(images, frame_count, audio))


class Extension(ComfyExtension):
    async def get_node_list(self):
        return [AWIWH3RelaySequenceConfigure, AWIWH3RelayAcceptedVideoContext,
                AWIWH3RelayExactDelivery]


async def comfy_entrypoint():
    return Extension()
