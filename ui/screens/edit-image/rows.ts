import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {styleMap} from 'lit/directives/style-map.js';
import {koEn as tr} from '../../../shared/i18n.js';
import {imageAdjustmentFields} from '../../../shared/image-adjustment-fields.js';
import {imagePostprocessingCropRatios} from '../../../shared/image-crop.js';
import {presetLabels} from '../../../shared/image-resize.js';
import {signatureDefaults} from '../../../shared/signature-shape.js';
import {dragWord} from './drag-word.ts';
import {lookGroups} from './looks.ts';
import type {EditImage} from './index.ts';

export const signed=(value:number)=>value>0?'+'+value:value<0?'−'+-value:'0';
const word=(label:unknown,on:boolean,run:()=>void,note:unknown=nothing)=>html`<button type="button" aria-pressed=${on} @click=${run}>${label}${note===nothing?nothing:html`<u>${note}</u>`}</button>`;
const gap=html`<i class="gap"></i>`;

/** The words of the tool in hand, over the names of the tools. */
export function rows(v:EditImage):unknown{return ({tune,filter,crop,resize,signature} as Record<string,(v:EditImage)=>unknown>)[v.tool]?.(v)}

function tune(v:EditImage){
  return imageAdjustmentFields.map(field=>{
    const value=v.photo!.adjustment(field.key);
    return html`<button type="button" class="tone" data-key=${field.key} aria-pressed=${field.key===v.field} style=${styleMap({'--v':String(value)})}
      @click=${()=>{v.field=field.key;v.requestUpdate()}} @dblclick=${()=>v.setTone(0,field.key)}
      @wheel=${{passive:false,handleEvent:(e:WheelEvent)=>{e.preventDefault();v.setTone(value-Math.sign(e.deltaY)*2,field.key)}}}
      @keydown=${(e:KeyboardEvent)=>{const way=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(way){e.preventDefault();v.setTone(value+way,field.key)}}}>${v.toneName(field)}${value?html`<u>${signed(value)}</u>`:nothing}</button>`;
  });
}
function filter(v:EditImage){
  const lut=v.group==='lut';
  return html`${lookGroups().map(group=>word(group.label,group.id===v.group,()=>v.gather(group.id)))}${gap}
    ${word('LUT',lut,()=>v.gather('lut'))}
    ${lut?word(tr('LUT 가져오기','Import a LUT'),false,()=>v.file('lut')):nothing}
    ${v.open&&v.chosenLook?dragWord({label:tr('강도','Intensity') as string,value:Math.round(v.strength()*100),min:0,max:100,rest:100,change:value=>void v.strength(value/100)}):nothing}`;
}
function crop(v:EditImage){
  const photo=v.photo!,{crop}=photo;if(!crop)return nothing;
  return html`${imagePostprocessingCropRatios.map(row=>word(tr(row.ko||row.id,row.en||row.id),crop.ratio===row.id,()=>{photo.cropMode(true);photo.transform({preset:row})}))}${gap}
    ${dragWord({label:tr('수평','Straighten') as string,value:crop.straighten,min:-45,max:45,step:.1,show:value=>value.toFixed(1)+'°',change:angle=>photo.transform({angle})})}
    ${word(tr('돌리기','Turn'),false,()=>photo.transform({turn:90}))}
    ${word(tr('좌우 뒤집기','Flip'),crop.flipX,()=>photo.transform({axis:'isFlippedX'}))}${word(tr('위아래 뒤집기','Flip upside down'),crop.flipY,()=>photo.transform({axis:'isFlippedY'}))}
    ${crop.view==='crop'?nothing:word(tr('틀 다시 보기','Back to the frame'),false,()=>photo.cropMode(true))}`;
}
function resize(v:EditImage){
  const {w}=v,photo=v.photo!,b=w.basic,size=photo.dimensions,set=(key:string|undefined,value?:unknown)=>{try{photo.resize(key,value)}catch(e){w.report(e)}};
  const format=(id:string,label:string)=>word(label,b.outputFormat===id,()=>{b.outputFormat=id;w.touch();if(id==='hdr-avif')void w.checkHdr()});
  const field=(key:'width'|'height',label:string)=>html`<input type="number" inputmode="numeric" name=${key} aria-label=${label} min="1" .value=${live(String(photo.size![key]))} @change=${(e:Event)=>set(key,(e.target as HTMLInputElement).valueAsNumber)}>`;
  return html`${Object.entries(presetLabels as Record<string,string[]>).filter(([id])=>id!=='custom').map(([id,[en,ko]])=>word(tr(ko,en),size.selectedPreset===id,()=>set(id)))}
    <span class="size">${field('width',tr('폭','Width') as string)} × ${field('height',tr('높이','Height') as string)}</span>
    ${word(tr('비율 유지','Keep the ratio'),size.linked,()=>set('locked',!size.linked))}${gap}
    ${format('png','PNG')}${format('jpeg','JPEG')}${format('webp','WEBP')}${format('hdr-avif','HDR')}
    ${b.outputFormat!=='hdr-avif'?nothing:w.hdrStatus?.available?html`${dragWord({label:tr('밝기','Brightness') as string,value:b.targetNits,min:100,max:2000,step:50,rest:1000,show:value=>value+' nits',change:targetNits=>{b.targetNits=targetNits;w.touch()}})}
      <label class="size">${tr('배경','Background')}<input type="color" .value=${b.hdrBackground} @input=${(e:Event)=>{b.hdrBackground=(e.target as HTMLInputElement).value;w.touch()}}></label>`:
      html`<span class="fine">${w.hdrStatus?w.hdrStatus.reason||tr('HDR로 저장할 수 없어요','HDR is unavailable'):tr('확인하는 중','Checking')}</span>`}`;
}
function signature(v:EditImage){
  const {w}=v,b=w.basic,s={...signatureDefaults(),...b.signature},set=(patch:object)=>{b.signature={...s,...patch};w.touch()},chosen=w.stamps.find((row:{id:string})=>row.id===s.id);
  const tones=['auto','light','dark'],tone=tones.indexOf(s.tone);
  return html`${word(tr('없음','None'),!chosen,()=>{b.signature=null;w.touch()})}
    ${w.stamps.map((row:{id:string;url:string;name:string;kind:string})=>html`<button type="button" class="mark" data-kind=${row.kind} aria-pressed=${row.id===s.id} title=${row.name} @click=${()=>set({id:row.id})}><img src=${row.url} alt=${row.name}></button>`)}
    ${word(tr('서명함','Signature box'),false,()=>v.openSignatures())}
    ${chosen?html`${gap}${word(tr(['색 자동','밝게','어둡게'][tone],['Auto colour','Light','Dark'][tone]),tone>0,()=>set({tone:tones[(tone+1)%3]}))}
      ${word(tr('외곽선','Outline'),!!s.halo,()=>set({halo:!s.halo}))}
      ${dragWord({label:tr('크기','Size') as string,value:s.size,min:4,max:40,rest:signatureDefaults().size,change:size=>set({size})})}
      ${dragWord({label:tr('진하기','Opacity') as string,value:s.opacity,min:10,max:100,rest:signatureDefaults().opacity,change:opacity=>set({opacity})})}`:nothing}`;
}
