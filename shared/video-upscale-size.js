// Keep the review, editor summary and actual upscaler on the input orientation.
export function videoUpscaleOutputSize({width,height},target='2x'){
  if(target!=='4k')return {width:width*2,height:height*2};
  if(height>width)return {width:2160,height:3840};
  return {width:3840,height:width===height?3840:2160};
}

export const videoDimensions = info => Number.isSafeInteger(info?.width) && info.width > 0 && Number.isSafeInteger(info?.height) && info.height > 0 ? { width: info.width, height: info.height } : null;

export function videoUpscaleIssue(engine, clips, outputTarget, tr) {
  const limits = engine?.limits || {};
  if (!(limits.targetModes || engine?.targetModes || ['2x']).includes(outputTarget)) return tr('outputUnavailable');
  for (const clip of clips) {
    if (Number.isFinite(limits.maxFps) && Number(clip.sourceInfo?.fps) > limits.maxFps)
      return tr('tooFast', { name: clip.name || clip.sourceInfo?.filename || tr('selectedVideo'), fps: clip.sourceInfo.fps, maxFps: limits.maxFps });
    const size = videoDimensions(clip.sourceInfo); if (!size) continue;
    const {width,height} = videoUpscaleOutputSize(size,outputTarget), name = clip.name || clip.sourceInfo?.filename || tr('selectedVideo');
    if (size.width * size.height > 4194304) return tr('inputTooLarge', { name });
    if (outputTarget === '4k') {
      const scale = Math.min(width / size.width, height / size.height);
      if (scale < 1 || scale > 4) return tr('rtx4kScale', { name });
    }
    if (engine?.id === 'rtx-vsr' && outputTarget === '2x' && (width % 8 || height % 8)) return tr('rtxAlignment', { name, ...size });
    if (Number.isFinite(limits.maxSide) && Math.max(width, height) > limits.maxSide || Number.isFinite(limits.maxPixels) && width * height > limits.maxPixels)
      return tr('tooLarge', { name, width, height });
  }
  return '';
}
