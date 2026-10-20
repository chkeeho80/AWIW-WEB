// Native settings describe the sampler grid. Exact Relay delivery records the
// saved frame count separately; trims and QA must use that physical length.
export function videoTakeDuration(take) {
  if (take?.relay?.engine === 'h3-relay' && take.relay.exactDelivery === true && take.relay.fps === 24
    && Number.isSafeInteger(take.relay.expectedDeliveredFrames) && take.relay.expectedDeliveredFrames > 0) return take.relay.expectedDeliveredFrames / 24;
  const { frames, fps } = take?.settings || {};
  return Number.isFinite(frames) && Number.isFinite(fps) && fps > 0 ? frames / fps : undefined;
}
