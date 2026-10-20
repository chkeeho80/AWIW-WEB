"""AWIW's bounded bridge to pinned ACE-Step repaint implementations."""

from .bridge import (
    AWIWACEStep15EditBridge,
    AWIWACEStep15RepaintTextEncode,
    AWIWACEStep15SpliceAudio,
)

NODE_CLASS_MAPPINGS = {
    "AWIWACEStep15EditBridge": AWIWACEStep15EditBridge,
    "AWIWACEStep15RepaintTextEncode": AWIWACEStep15RepaintTextEncode,
    "AWIWACEStep15SpliceAudio": AWIWACEStep15SpliceAudio,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "AWIWACEStep15EditBridge": "AWIW ACE 1.5 · Repaint / ending extension",
    "AWIWACEStep15RepaintTextEncode": "AWIW ACE 1.5 · Repaint instructions",
    "AWIWACEStep15SpliceAudio": "AWIW ACE 1.5 · Preserve original audio",
}
