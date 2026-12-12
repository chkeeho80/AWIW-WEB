// Rectangles and pointer events use visual CSS pixels; portal positions and
// saved panel widths use the pre-zoom layout coordinate space.
export function readUiScale(view) {
  const scale=Number(view?.awiwUiScale?.snapshot?.().scale);
  return Number.isFinite(scale)&&scale>0?scale:1;
}

export function logicalRect(element, view=element?.ownerDocument?.defaultView) {
  const rect=element?.getBoundingClientRect?.()||{},scale=readUiScale(view);
  const finite=value=>Number.isFinite(value)?value:0;
  const left=finite(rect.left)/scale,top=finite(rect.top)/scale;
  const width=finite(rect.width)/scale,height=finite(rect.height)/scale;
  return {left,top,width,height,right:left+width,bottom:top+height,x:left,y:top};
}

export function logicalViewport(view) {
  const viewport=view?.visualViewport,scale=readUiScale(view);
  const width=viewport?.width||view?.innerWidth,height=viewport?.height||view?.innerHeight;
  return {left:(viewport?.offsetLeft||0)/scale,top:(viewport?.offsetTop||0)/scale,
    width:Number.isFinite(width)?width/scale:0,height:Number.isFinite(height)?height/scale:0};
}

// The zoom of the whole page (1, 1.25 or 1.5), for boxes measured anywhere in it.
export function pageZoom(view=globalThis) {
  return readUiScale(view);
}
