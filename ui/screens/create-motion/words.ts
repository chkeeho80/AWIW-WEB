import {html,nothing} from 'lit';
import {koEn as k} from '../../../shared/i18n.js';
import {motionText as tr} from '../../../shared/locales/composer-motion.js';
import {clock,estimateSeconds,estimateSwapSeconds} from '../../../shared/motion-authoring.js';
import {activeMotion} from '../../../shared/motion-project.js';
import {stageIcon} from '../../parts/create/stage.ts';
import {wordDial} from '../../parts/create/word-dial.ts';
import {modelChip,type LineChip} from '../../parts/create/settings-deck.ts';
import type {MotionSession,Role,InputMethod} from '../../data/create-motion.ts';

type Pick=(role:Role,method:InputMethod)=>void;
type Row=[id:string,ko:string,en:string];
export const WAYS:Record<Role,InputMethod[]>={ref:['search','assets','computer'],base:['assets','computer']};
export const glyph={search:'search',assets:'folder-open',computer:'upload'};
export const wayName=(method:InputMethod)=>tr({search:'findOutside',assets:'stAssets',computer:'stComputer'}[method]);
const WAY:Row[]=[['scail','따라 해요','follows'],['swap','대신 나와요','steps into']];
const SHAPE:Row[]=[['portrait','세로 화면에','Upright,'],['landscape','가로 화면에','Wide,']];
const PACE:Record<string,Row[]>={quality:[['fast','빠르게','made quickly,'],['quality','공들여','made with care,']],
  swapPace:[['detail','꼼꼼하게','made with care,'],['fast','빠르게','made quickly,']]};

/** The composer's sentence: this person follows this movement; how it is made reads on under it. */
export class MotionWords{
  /** The input whose ways in are unfolded above the sentence. */
  open:Role|''='';
  private shown:Role='ref';
  private s:MotionSession;
  private opened:()=>void;
  private pick:Pick;
  constructor(s:MotionSession,opened:()=>void,pick:Pick){this.s=s;this.opened=opened;this.pick=pick}
  close=()=>{if(!this.open)return false;this.open='';this.s.update();return true};
  show=(role:Role)=>{
    const v=this.s.state;
    if(this.open===role){this.close();return}
    this.open=this.shown=role;
    // The inputs stand on the stage while they are chosen; the takes stay in the rail.
    if(v.job){v.bench=true;v.showSteps=false}
    this.opened();this.s.update();
  };
  private dial(key:string,label:string,rows:Row[],now:string,usual:string|undefined,turn:(id:string)=>void,after=''){
    const at=Math.max(0,rows.findIndex(row=>row[0]===now));
    return html`<span class="phrase" ?data-free=${now===usual}>${wordDial({key,label,words:rows.map(row=>k(row[1],row[2])),now:at,open:false,disabled:this.s.locked,
      turn:to=>turn(rows[to][0]),press:()=>turn(rows[(at+1)%rows.length][0])})}${after?html`<span>${after}</span>`:nothing}</span>`;
  }
  private slot(role:Role){
    const s=this.s,p=s.project,v=s.state,item=v[role],swap=p.swapOn();
    const word=v.uploading===role?tr('uploading'):role==='base'?item?k('이 사람이','This person'):k('누가','Someone'):
      swap?item?k('이 영상 속에서','this video'):k('어떤 영상 속에서','a video'):item?k('이 동작을','this movement'):k('어떤 동작을','a movement');
    return html`<button class="slot" data-slot=${role} ?data-hole=${!item} aria-expanded=${this.open===role} title=${item?.name||nothing} ?disabled=${s.locked||!v.env}
      @click=${()=>this.show(role)}><span class="pic">${!item?'+':role==='base'?html`<img src=${item.url} alt="">`:
        html`<video muted .muted=${true} playsinline preload="metadata" src=${item.url+'#t='+v.draft.start}></video>`}</span>${word}</button>`;
  }
  say(){
    const p=this.s.project,way=this.dial('way',k('방식','Way'),WAY,this.s.state.draft.engine,undefined,id=>p.segment('engine',id));
    return html`<div class="say">${this.slot('base')}${k(true,false)?html`${this.slot('ref')}${way}`:html`${way}${this.slot('ref')}`}</div>`;
  }
  sentence(){
    const s=this.s,p=s.project,d=s.state.draft,swap=p.swapOn(),field=swap?'swapPace':'quality';
    const lengths=p.lengths().map(n=>[String(n),n+'초 동안,',n+' s long,'] as Row);
    return html`<div class="sentence">
      ${swap?nothing:this.dial('shape',k('모양','Shape'),SHAPE,d.orientation,'portrait',id=>p.segment('orientation',id))}
      ${this.dial('length',tr('length'),lengths,String(d.seconds),swap?'8':'3.4',id=>p.number('seconds',Number(id)))}
      ${this.dial('pace',k('만들기','Making'),PACE[field],d[field]||'detail',PACE[field][0][0],id=>p.segment(field,id),k(' 만들고,',''))}
      ${this.dial('sound',k('소리','Sound'),swap?[['on','원래 소리 그대로','with its own sound'],['','소리 없이','without sound']]:[['','소리 없이','without sound'],['on','영상 소리도 넣어서','with the video’s sound']],
        d.options.sound?'on':'',swap?'on':'',id=>{d.options.sound=!!id;s.changed()})}</div>`;
  }
  /** Where the person or the movement comes from. */
  tray(){
    const s=this.s,swap=s.project.swapOn(),role=this.open||this.shown,ref=role==='ref';
    const help={search:k('무료 영상 사이트에서 춤과 동작을 찾아요','Dances and movements on free video sites'),
      assets:ref?k('만들었거나 모아 둔 영상','Videos you made or kept'):k('만들었거나 모아 둔 그림','Pictures you made or kept'),
      computer:k('파일을 골라요. 무대에 끌어다 놓아도 돼요','Choose a file, or drop it on the stage')};
    return html`<div class="fold" ?data-open=${!!this.open}><div><section class="tray" ?inert=${!this.open}><header>
        <strong>${tr(ref?swap?'refEmptySwap':'refEmpty':swap?'basePerson':'baseEmpty')}</strong><span>${tr(ref?swap?'refEmptySwapHelp':'refEmptyHelp':swap?'baseEmptySwapHelp':'baseEmptyHelp')}</span><i></i>
        ${s.state[role]?html`<button data-act=${'remove-'+role} ?disabled=${s.locked} @click=${()=>{this.open='';s.project.remove(role)}}>${tr('remove')}</button>`:nothing}
        <button class="shut" aria-label=${tr('close')} @click=${this.close}>×</button></header>
      <div class="tips">${WAYS[role].map((method,i)=>html`<article style="--n:${i}"><button data-pick=${role} data-tab=${method} ?disabled=${s.locked||!s.state.env}
        @click=${()=>{this.open='';this.pick(role,method)}}><b>${stageIcon(glyph[method])} ${wayName(method)}</b><span>${help[method]}</span></button></article>`)}</div></section></div></div>`;
  }
  chips():LineChip[]{
    const p=this.s.project,v=this.s.state,d=v.draft,swap=p.swapOn(),cat=p.wayCat(),busy=v.takes.some(activeMotion);
    const time=clock(swap?estimateSwapSeconds(d.seconds,d.swapPace):estimateSeconds(d.seconds,d.quality));
    return [{section:'model',body:modelChip(swap?'H3 Ref2VA':'SCAIL-2',cat?!!cat.ready:undefined,v.env)},
      {section:'size',body:swap?d.options.frame?tr('oCloser'):k('영상 크기 그대로','The video’s own size'):d.width+' × '+d.height},
      ...busy?[]:[{section:'length',body:k(`약 ${time} 걸려요`,`About ${time}`)}]];
  }
}
