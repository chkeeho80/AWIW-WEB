import {getLocale} from '../shared/i18n.js';

export const imageLutName = item => (item?.name||item?.title||item?.id||'').replace(/\.cube$/i,'');

export function renderImageLutList({items=[],selectedId='',tr,escapeHtml}){
  const esc=escapeHtml;
  return `<button type="button" class="ipp-lut-row ipp-lut-none" data-ipp-lut-id="" aria-pressed="${!selectedId}"><span class="ipp-lut-empty-swatch"></span><span>${esc(tr('lutNone'))}</span></button>`+items.map(item=>{
    const date=item.createdAt&&Number.isFinite(Date.parse(item.createdAt))?new Intl.DateTimeFormat(getLocale()==='ko'?'ko-KR':'en-US',{month:'short',day:'numeric'}).format(new Date(item.createdAt)):'';
    return `<button type="button" class="ipp-lut-row" data-ipp-lut-id="${esc(item.id)}" aria-pressed="${item.id===selectedId}"><canvas width="64" height="26" data-ipp-lut-swatch="${esc(item.id)}" aria-label="${esc(tr('lutColorRamp'))}"></canvas><span class="ipp-lut-row-copy"><strong>${esc(imageLutName(item))}</strong><small>${esc(tr('lutGrid',{size:item.size}))}${date?' · '+esc(date):''}</small></span>${item.id===selectedId?`<span class="ipp-lut-active">${esc(tr('lutActive'))}</span>`:''}</button>`;
  }).join('');
}

export function paintImageLutRamp(canvas,samples,strength=1){
  if(!canvas)return;
  const context=canvas.getContext?.('2d');if(!context)return;
  context.clearRect(0,0,canvas.width,canvas.height);
  if(!Array.isArray(samples)||samples.length<2||samples.some(row=>!Array.isArray(row)||row.length!==3||row.some(v=>!Number.isFinite(v)||v<0||v>255)))return;
  const image=context.createImageData(canvas.width,canvas.height),amount=Math.max(0,Math.min(1,strength));
  for(let x=0;x<canvas.width;x++){
    const t=x/Math.max(1,canvas.width-1),index=t*(samples.length-1),low=Math.floor(index),high=Math.min(samples.length-1,low+1),fraction=index-low;
    for(let y=0;y<canvas.height;y++)for(let channel=0;channel<4;channel++)image.data[(y*canvas.width+x)*4+channel]=channel===3?255:255*t*(1-amount)+(samples[low][channel]*(1-fraction)+samples[high][channel]*fraction)*amount;
  }
  context.putImageData(image,0,0);
}
