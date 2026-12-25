// Keep the review, editor summary and actual upscaler on the input orientation.
export function videoUpscaleOutputSize({width,height},target='2x'){
  if(target!=='4k')return {width:width*2,height:height*2};
  if(height>width)return {width:2160,height:3840};
  return {width:3840,height:width===height?3840:2160};
}
