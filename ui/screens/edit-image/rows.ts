import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as tr} from '../../../shared/i18n.js';
import {imageAdjustmentFields} from '../../../shared/image-adjustment-fields.js';
import {imagePostprocessingCropRatios} from '../../../shared/image-crop.js';
import {presetLabels} from '../../../shared/image-resize.js';
import {colourWell,dragWord,gap,signatureWords,toneWord,word} from '../../parts/edit/words.ts';
import {lookGroups} from './looks.ts';
import type {EditImage} from './index.ts';


/** The words of the tool in hand, over the names of the tools. */
export function rows(v:EditImage):unknown{return ({tune,filter,crop,resize,signature} as Record<string,(v:EditImage)=>unknown>)[v.tool]?.(v)}

const tune=(v:EditImage)=>imageAdjustmentFields.map(field=>toneWord({key:field.key,label:v.toneName(field),value:v.photo!.adjustment(field.key),on:field.key===v.field,
  pick:()=>{v.field=field.key;v.requestUpdate()},change:value=>v.setTone(value,field.key)}));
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
      ${colourWell(tr('배경','Background'),b.hdrBackground,value=>{b.hdrBackground=value;w.touch()})}`:
      html`<span class="fine">${w.hdrStatus?w.hdrStatus.reason||tr('HDR로 저장할 수 없어요','HDR is unavailable'):tr('확인하는 중','Checking')}</span>`}`;
}
const signature=(v:EditImage)=>signatureWords(v.w.stamps,v.w.basic.signature,state=>{v.w.basic.signature=state;v.w.touch()},()=>v.openSignatures());
