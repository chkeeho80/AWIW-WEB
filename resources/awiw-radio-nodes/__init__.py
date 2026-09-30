"""Optional AWIW Radio nodes; no speech packages or weights load at startup."""

from importlib import import_module

__version__ = "0.1.0"
_extension = None


async def comfy_entrypoint():
    global _extension
    if _extension is None:
        api = import_module("comfy_api.latest")
        io = getattr(api, "io", None) or api.IO
        from .speech_node import create_speech_node
        from .mix_node import create_mix_node

        class RadioExtension(api.ComfyExtension):
            async def get_node_list(self):
                return [create_speech_node(io), create_mix_node(io)]

        _extension = RadioExtension()
    return _extension


__all__ = ["comfy_entrypoint", "__version__"]
