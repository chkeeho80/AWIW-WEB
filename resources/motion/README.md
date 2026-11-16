# Motion · H3 character swap graph

`h3-character-swap-api.json` is the ComfyUI API graph of the "character swap" route from
[chemny/minimax-h3-dance-replica](https://github.com/chemny/minimax-h3-dance-replica) (MIT License, © 2026 Neo Chen),
taken unchanged at commit `bdf2af2`. AWIW fills in the model file names, inputs, seed and length at run time
(`backend/comfy-motion-swap.mjs`), the same way that project does.

It runs on ComfyUI's own MiniMax H3 and SAM 3.1 nodes plus the
[H3 Relay](https://github.com/akatz-ai/h3-relay) custom nodes, which are installed in ComfyUI, not bundled here.
Model weights keep their own licenses (see Model Hub bundle `h3-character-swap`).
