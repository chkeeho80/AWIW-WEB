// How large an enlarged picture becomes: 4K makes the long edge 3840, 2x doubles both. One rule for the server and the screens.
const LONG_4K=3840,MAX_PIXELS=40_000_000,MAX_SCALE=8;
export const ENLARGE_TARGETS=['2x','4k'];
export const DEFAULT_WAY='seedvr2';
export const isEnlarge=value=>ENLARGE_TARGETS.includes(value?.target)&&typeof value.way==='string'&&value.way.length>0&&value.way.length<=512;

/** Whether a picture or video is 4K already. */
export const is4k=({width=0,height=0})=>Math.max(width,height)>=LONG_4K;

/** The frame of a larger video: 4K is a whole 4K frame, 2x doubles both. */
export const largerFrame=({width,height},target)=>target==='4k'?height>width?{width:2160,height:LONG_4K}:{width:LONG_4K,height:height===width?LONG_4K:2160}:{width:width*2,height:height*2};
/** The part of a video that fills the 4K frame: a shape close to 16:9 (1344 x 768) loses a narrow strip at two edges, at most 4 %, so no black is left beside it. One further off keeps its whole picture, with black beside it. */
export function filledPart({width,height},target){
  const whole={width,height},long=Math.max(width,height),short=Math.min(width,height),steps=Math.min(Math.floor(long/32),Math.floor(short/18)),part=[steps*32,steps*18];
  // (Steps of 32 x 18 are exactly 16:9 with even sides; under 30 of them the enlarging would pass four times.)
  if(target!=='4k'||long===short||steps<30||part[0]<long*.96||part[1]<short*.96)return whole;
  return height>width?{width:part[1],height:part[0]}:{width:part[0],height:part[1]};
}
/** How large a video becomes. Null where it is that large already or would become too large. */
export function largerVideoSize({width,height},target,most=4096){
  const size=largerFrame({width,height},target);
  const scale=Math.min(size.width/width,size.height/height);return scale>1&&scale<=4&&Math.max(size.width,size.height)<=most?size:null;
}

/** The size and how many times larger, or null when the picture is that large already or would become too large. */
export function enlargedSize({width,height},target){
  const long=Math.max(width,height),scale=target==='4k'?Math.min(MAX_SCALE,LONG_4K/long):2;
  const size={width:Math.round(width*scale),height:Math.round(height*scale),scale};
  return scale>1&&size.width*size.height<=MAX_PIXELS?size:null;
}
