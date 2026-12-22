const finite = Number.isFinite;
const positive = value => finite(value) && value > 0;
const size = value => value && positive(value.width) && positive(value.height) ? {width:value.width,height:value.height} : null;
const close = (a,b) => Math.abs(a-b) < .001;
function geometry(source,designState) {
  const original=size(source);
  if(!original)return {original:null,cropped:null,cropChanged:false,rotation:0,flipX:false,flipY:false};
  const adjustments=designState?.adjustments||{},crop=adjustments.crop,shown=size(designState?.shownImageDimensions)||original;
  const cut=crop?.noEffect!==true&&size(crop);
  // Native QO converts preview crop coordinates to integer source pixels
  // before JO computes the rotated bounds.
  const cropped=cut?{width:Math.max(1,Math.round(cut.width/shown.width*original.width)),height:Math.max(1,Math.round(cut.height/shown.height*original.height))}:original;
  const cropChanged=Boolean(cut&&(!close(cut.width,shown.width)||!close(cut.height,shown.height)||(finite(crop.x)&&!close(crop.x,0))||(finite(crop.y)&&!close(crop.y,0))));
  const rotation=finite(adjustments.rotation)?((adjustments.rotation%360)+360)%360:0;
  return {original,cropped,cropChanged,rotation,flipX:adjustments.isFlippedX===true,flipY:adjustments.isFlippedY===true};
}

// Native crop coordinates are in shown-image space. Rebase them to source
// pixels, then apply the native output rotation/resize order. A measured output
// size may be supplied by an already captured canvas, without recapturing it.
export function imagePostprocessingOutputDimensions({source,designState,outputDimensions}={}) {
  const measured=size(outputDimensions);
  if(measured)return {width:Math.round(measured.width),height:Math.round(measured.height)};
  const {cropped,rotation}=geometry(source,designState);
  if(!cropped)return null;
  const radians=rotation*Math.PI/180,cosine=Math.abs(Math.cos(radians)),sine=Math.abs(Math.sin(radians));
  // Match pinned Filerobot JO: each contribution is rounded independently,
  // rather than rounding their sum (which can differ by one source pixel).
  const rotated={width:Math.round(cropped.width*cosine)+Math.round(cropped.height*sine),height:Math.round(cropped.width*sine)+Math.round(cropped.height*cosine)};
  const resize=designState?.resize||{};
  return {width:Math.max(1,Math.round(positive(resize.width)?resize.width:rotated.width)),height:Math.max(1,Math.round(positive(resize.height)?resize.height:rotated.height))};
}
export { finite, positive, close, geometry };
