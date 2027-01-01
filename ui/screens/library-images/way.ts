// The way of one picture: what it was made from and how, what was made from it, and the works it was used in.
import {html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {thumbnail} from '../../data/library-media.ts';
import {memoryData} from '../../data/reminique.js';
import {address,kindName} from '../../parts/work-words.ts';

const STEPS:Record<string,[string,string]>={
  edit:['고치기','Edited'],resize:['크기 변경','Resized'],rotate:['회전','Rotated'],crop:['자르기','Cropped'],flip:['뒤집기','Flipped'],adjust:['톤 조정','Tone'],
  photo:['사진 보정','Photo adjustments'],stamp:['서명 추가','Signed'],hdr:['HDR 변환','HDR'],detail:['디테일 보정','Detail'],upscale:['키우기','Enlarged'],
  blend:['확대본 혼합','Blended'],sharpen:['선명하게','Sharpened'],grain:['필름 입자','Film grain'],lut:['LUT 적용','LUT'],color:['색 보정','Colour']
};
const MOST=3;
type Edit={role:'original'|'processed';peer:string;steps:string[];recorded?:boolean};
type Used={kind:string;id:string;title:string};
type Found={edits:Edit[];used:Used[];prompt?:string};
type Hooks={update:()=>void;show:(id:string)=>void;/** The picture it came from, large in place of this one, while it is pointed at. */look:(id:string)=>void};

export class PictureWay {
  private found?:Found;
  private id:string;
  private at:Hooks;
  constructor(id:string,at:Hooks){this.id=id;this.at=at;}
  async read(signal:AbortSignal){
    try{this.found=await memoryData.path(this.id,signal);if(!signal.aborted)this.at.update();}catch{/* The picture shows without its way. */}
  }
  /** The words of its own workflow, where the picture does not say them. */
  get words(){return this.found?.prompt||'';}

  private leg(edit:Edit){
    const names=edit.steps.map(step=>L(...(STEPS[step]||STEPS.edit)));
    return html`<div class="lt-leg"><span>${names.slice(0,2).join(' · ')}${names.length>2?' …':''}</span>${edit.recorded?nothing:html`<small>${L('설정이 이어져요','Settings match')}</small>`}</div>`;
  }
  private stop(edit:Edit,before:boolean){
    const look=(on:boolean)=>()=>{if(before)this.at.look(on?edit.peer:'');};
    return html`<button type="button" class="lt-stop" data-lt-way=${edit.peer} title=${L('누르면 이 그림으로 가요','Press to go to this picture')}
      @pointerenter=${look(true)} @pointerleave=${look(false)} @focus=${look(true)} @blur=${look(false)} @click=${()=>this.at.show(edit.peer)}>
      <img alt=${before?L('고치기 전','Before'):L('고친 그림','What was made of it')} loading="lazy" src=${thumbnail(edit.peer)}></button>`;
  }
  view(){
    const edits=[...new Map((this.found?.edits||[]).map(edit=>[edit.role+edit.peer,edit])).values()],used=this.found?.used||[];
    if(!edits.length&&!used.length)return nothing;
    const before=edits.filter(edit=>edit.role==='processed').slice(0,1),after=edits.filter(edit=>edit.role==='original'),rest=used.length-MOST;
    return html`<section class="lt-way-row"><h2><em>${L('이 그림의 길','The way of this picture')}</em></h2><div class="lt-way">
      ${before.map(edit=>html`${this.stop(edit,true)}${this.leg(edit)}`)}
      <div class="lt-stop is-me"><img alt="" src=${thumbnail(this.id)}></div>
      ${after.slice(0,MOST).map((edit,at)=>html`${at?nothing:this.leg(edit)}${this.stop(edit,false)}`)}${after.length>MOST?html`<small>+${after.length-MOST}</small>`:nothing}
      ${used.length?html`<div class="lt-leg is-used"><span>${L('쓰인 곳','Used in')}</span></div><div class="lt-used">${used.slice(0,MOST).map(work=>html`<a href=${address(work)}><b>${work.title}</b><span>${kindName(work.kind)}</span></a>`)}
        ${rest>0?html`<small>${L(`그리고 ${rest}곳 더`,`and ${rest} more`)}</small>`:nothing}</div>`:nothing}
    </div></section>`;
  }
}
