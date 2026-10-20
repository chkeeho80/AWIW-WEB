# H3 Relay integration bridge

This adapter preserves AWIW's selected text encoder, video VAE, audio VAE and
text-encoding device when calling the external H3 Relay node pack. Each attempt
uses an independent sequence branch so a rejected take cannot replace accepted
history. Continuations must use a different run name. Model components and canvas
dimensions cannot change within accepted history; the bridge verifies the
requested canvas before rendering so output metadata matches the actual video.

The integration targets H3 Relay commit
`924dfa94c280278abcd4bd62ebaae96fe4b10c7a`. The installer changes four model-loader
inputs in the external GPL-3.0 source. H3 Relay's original license and notices
remain in its installation. See https://github.com/akatz-ai/h3-relay.

The original checkpoint-based compiler remains available for controlled
experiments. Director delivery uses a separate displayed-end contract: upload
the selected accepted take at exactly 24 fps, provide its exclusive displayed
end frame, and request its authored delivered frame count. The bridge takes
frames `[end - 18, end)` and the same PCM sample interval, then re-encodes them
through Relay's existing sliding-history implementation. It does not resume
from the later padded checkpoint, inject a static reopening guide, or modify
the predecessor. Person Remover and its removal LoRA are not part of this bridge.

The sampler window reserves the 18-frame history before rounding to H3's
`17k + 5` frame grid. Repeated context is removed by Relay's own Loop Trim; AWIW
then trims only surplus tail frames and aligned PCM to the authored length.
Ten delivered seconds use 260 raw frames on continuation, rather than 243 raw
frames that yield only 9.375 seconds. Initial delivery supports 96–360 frames;
continuation supports 96–344 frames. Longer requests are not silently clamped.
Capability inspection requires both endpoint and exact-delivery nodes before
the Director path can use this contract.

Delivery currently supports MP4 only; other requested formats are rejected.
Silent delivery omits the output soundtrack. A silent accepted take can provide
visual history without inventing an audio history; soundtrack-bearing takes
must provide PCM reaching their displayed endpoint. Both memory modes use
Relay's standard VAE decoding;
the lower-memory mode currently changes only text encoding to the CPU.
