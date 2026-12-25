import {html,nothing} from 'lit';
import {repeat} from 'lit/directives/repeat.js';
import {styleMap} from 'lit/directives/style-map.js';
import {koEn as k,getLocale} from '../../../shared/i18n.js';
import {active,clock,hasSavedResult,phase,resultModel,tr,vs} from '../../../shared/voice-authoring.js';
import {VOICE_STARTS,dialOf,DIAL_KEYS,startName,startSound,voiceParts} from '../../../shared/voice-direction.js';
import {runAudio,type VoiceRun,type VoiceSession} from '../../data/create-voice.ts';
import {motionReduced} from '../../parts/base.ts';
import {stageIcon} from '../../parts/create/stage.ts';
import type {MenuOption} from '../../parts/word-menu/word-menu.ts';
import '../../parts/word-menu/word-menu.ts';
import {ink,letterTimes,plain,Strand,type One,type Row,type Sound,type Sounds} from './strand.ts';
import type {Hearing} from './hearing.ts';

type Dial=VoiceSession['draft']['dial'];
type Lane={id:string;url:string;text:string;job?:VoiceRun;number:number};
type Act=(at:number,part:number,time:number)=>number[];
type Host={find:()=>ShadowRoot;repaint:()=>void;write:(over?:boolean)=>void;sounds:Sounds;hearing:Hearing};

// How a direction looks on the letters: weight and spacing for each voice, movement for each feeling ([down, turn, size]).
const LOOK=[[250,.03],[820,-.03],[900,.05],[620,-.045],[380,.015],[520,0],[430,.01],[560,-.01],[180,.03],[280,.025],[480,0],[760,0]];
const scatter=(i:number)=>{const x=Math.sin(i*127.1)*43758.5;return x-Math.floor(x)-.5};
const {sin,abs,max,min}=Math;
const ACT:Act[]=[
  (_,p,t)=>[sin(t*1.1+p*3)*.012],(_,p,t)=>[sin(t*1.5-p*5)*.05],(_,p,t)=>[p*p*.2+sin(t*.9)*.02*p,p*3],(_,__,t)=>[0,-5+sin(t*.7)],
  (_,p,t)=>[(.5-abs(p-.5))*.2-.05+sin(t*1.3+p*2)*.02,(p-.5)*-9],(i,_,t)=>[-max(0,sin(t*4.4-i*.9))*.13,scatter(i)*10],
  (i,_,t)=>[-abs(sin(t*6-i*.55))*.17,scatter(i)*8],(i,p,t)=>[sin(t*1.2+i)*.012,0,1-p*.34],(i,_,t)=>[sin(t*38+i*9)*.012,sin(t*31+i*5)*.8],
  (i,p,t)=>[sin(t*17+i*4)*.018+scatter(i)*.09+p*.05,scatter(i+3)*7],(i,p,t)=>[sin(t*11+i*4)*.016+max(0,p-.4)*.16,scatter(i)*5],
  (i,_,t)=>[sin(t*46+i*13)*.022,sin(t*41+i*7)*2.2,.93]];
const TEMPO=[.6,.75,1,1,.8,1.5];
/** One full turn of the wheel or this many pixels of the hand bring the next name. */
const APART=215,FIRST=440,HAND=230;

// The line, moving the way it will be said, over one ribbon of sound. The voices to begin with ride the ribbon; when
// voices are made, the ribbon parts into one for each.
export class VoiceStage{
  private host:Host;
  private strand=new Strand();
  private parts:string[]=[];
  private part=0;
  private before=0;
  private chars:HTMLElement[]=[];
  private drawn='';
  private lanes:Lane[]=[];
  private one?:Sound;
  private over='';
  private frame=0;
  // the names on the ribbon: where it stands, and where it is going
  private at?:number;
  private aim=0;
  private hand?:{x:number;at:number;moved:boolean};
  private landing?:number;
  private language?:'ko'|'en';
  constructor(host:Host){this.host=host}
  /** The voices to begin with speak Korean or English; it follows the language of the app until it is chosen. */
  get examples(){return this.language||(getLocale()==='ko'?'ko':'en')}
  set examples(language){this.language=language;this.at=undefined;this.host.repaint()}
  clear(){cancelAnimationFrame(this.frame);clearTimeout(this.landing);this.frame=0;this.lanes=[];this.drawn='';this.part=0;this.at=undefined}
  private get starts(){return VOICE_STARTS.map((start,i)=>({start,i})).filter(({start})=>this.examples==='ko'||start.textEn)}

  // ---- the names on the ribbon
  private seat(by:number){const n=this.starts.length;return ((by%n)+n*1.5)%n-n/2}
  private choose(s:VoiceSession,seat:number,e?:Event){
    const n=this.starts.length,at=((Math.round(seat)%n)+n)%n,now=this.at??0;
    this.aim=now+this.seat(at-now);
    if(this.starts[at].i===s.draft.start&&!s.draft.direction)return at;
    this.host.hearing.stop();this.part=0;s.begin(this.starts[at].i,this.examples,e);return at;
  }
  private riders(s:VoiceSession){
    const land=(e:Event)=>{const moved=this.hand?.moved;this.hand=undefined;if(moved)this.choose(s,this.aim,e)};
    return html`<div class="riders" role="group" aria-label=${k('시작할 목소리','Voices to begin with')}
      @wheel=${{passive:false,handleEvent:(e:WheelEvent)=>{
        e.preventDefault();if(s.submitting)return;this.aim+=Math.sign(e.deltaY)*.9;clearTimeout(this.landing);
        this.landing=window.setTimeout(()=>this.choose(s,this.aim,e),260);this.wake(s);
      }}}
      @pointerdown=${(e:PointerEvent)=>{if(!s.submitting)this.hand={x:e.clientX,at:this.at??0,moved:false}}}
      @pointermove=${(e:PointerEvent)=>{
        const hand=this.hand;if(!hand||!e.buttons)return;
        const by=e.clientX-hand.x;if(abs(by)>6)hand.moved=true;
        if(hand.moved){this.at=this.aim=hand.at-by/HAND;this.wake(s)}
      }} @pointerup=${land} @pointerleave=${land}
      @keydown=${(e:KeyboardEvent)=>{const by={ArrowLeft:-1,ArrowRight:1}[e.key];if(!by||s.submitting)return;e.preventDefault();
        const at=this.choose(s,Math.round(this.aim)+by,e);(e.currentTarget as HTMLElement).querySelectorAll('button')[at]?.focus({preventScroll:true})}}>
      ${this.starts.map(({start,i},seat)=>html`<button type="button" data-start=${i} aria-pressed=${s.draft.start===i&&!s.draft.direction} ?disabled=${s.submitting}
        style=${styleMap({fontWeight:String(LOOK[start.dial.voice][0]),letterSpacing:LOOK[start.dial.voice][1]+'em'})}
        @click=${(e:Event)=>this.choose(s,seat,e)}>${startName(i)}</button>`)}</div>`;
  }
  private ride(s:VoiceSession,W:number,u:number,time:number,still:boolean){
    const riders=this.host.find().querySelectorAll<HTMLElement>('.riders>button');if(!riders.length)return false;
    if(this.at===undefined)this.at=this.aim=max(0,this.starts.findIndex(({i})=>i===s.draft.start));
    if(!this.hand)this.at=still||abs(this.aim-this.at)<.002?this.aim:this.at+(this.aim-this.at)*this.strand.pace(.1);
    riders.forEach((name,seat)=>{
      const by=this.seat(seat-this.at!),away=abs(by),x=W/2+Math.sign(by)*(away<1?away*FIRST:FIRST+(away-1)*APART)*u,near=max(0,1-away);
      const {dial}=this.starts[seat].start,[down=0,turn=0]=still?[]:ACT[dial.heart](seat,.5,time*TEMPO[dial.pace]);
      const y=this.strand.height-(near*118+(1-near)*(seat%2?34:96))*u+Strand.wave(x,u,time)*(1-near);
      name.style.transform=`translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) translateY(${(down*20).toFixed(1)}px) rotate(${(turn*.4).toFixed(2)}deg)`;
      name.style.visibility=x<-100||x>W+100?'hidden':'';
      name.tabIndex=x>W*.2&&x<W*.8?0:-1; // The arrow keys reach the names that fade out at the sides.
    });
    return this.at!==this.aim;
  }

  // ---- the voices that were made
  private lane(s:VoiceSession,lane:Lane,at:number,rows:number,keep:(job:VoiceRun)=>void,show:(job:VoiceRun)=>void){
    const {job}=lane,{sounds,hearing}=this.host,sound=sounds.get(s,lane.url),on=hearing.playing===lane.id;
    const error=typeof job?.error==='string'?job.error:job?.error?.message;
    const heard=this.lanes.flatMap(one=>{const known=one.job&&sounds.get(s,one.url);return known?[{id:one.id,pitch:known.pitch}]:[]}).sort((a,b)=>a.pitch-b.pitch);
    const apart=!s.work.reference&&heard.length>2&&heard.at(-1)!.pitch/heard[0].pitch>1.08;
    const note=!job?k('원본','Original'):active(job)?'':job.status!=='complete'?error||phase(job):
      apart&&heard[0].id===lane.id?k('낮은 톤','Lower'):apart&&heard.at(-1)!.id===lane.id?k('높은 톤','Higher'):'';
    const words=!job||job.status!=='complete'?nothing:html`<span class="does">
      ${!s.peek?html`<button type="button" data-save ?disabled=${s.saving} @click=${()=>hasSavedResult(job)?show(job):s.saveResult(job)}
        title=${hasSavedResult(job)?tr('showAsset'):''}>${hasSavedResult(job)?tr('saved'):k('저장','Save')}</button>`:nothing}
      ${!s.work.reference&&!job.referenceSource?html`<button type="button" class="use" ?disabled=${s.uploading||s.submitting} @click=${()=>keep(job)}>${k('이 목소리로 계속','Go on with this voice')}</button>`:nothing}
      ${this.more(s,job,lane)}</span>`;
    const height=min(118,452/rows);
    return html`<div class="lane" data-run=${lane.id} data-status=${job?.status||'complete'} ?data-on=${on}
      style=${styleMap({'--lane':sound?ink(sound.tone):'','--tall':String(height),'--from':String(258+(452-height*this.lanes.length)/2+height*at)})}
      @pointerenter=${()=>{this.over=lane.id}} @pointerleave=${()=>{this.over=''}}>
      <button type="button" class="hear" aria-pressed=${on} ?disabled=${!lane.url}
        aria-label=${on?k('멈추기','Pause'):job?k(`${lane.number}번 듣기`,`Listen to ${lane.number}`):k('원본 듣기','Listen to the original')}
        @click=${(e:MouseEvent)=>{
          const line=(e.currentTarget as HTMLElement).parentElement!.querySelector('i')!.getBoundingClientRect(),all=this.longest(s);
          hearing.press(lane.id,lane.url,lane.text,e.detail&&sound?(e.clientX-line.left)/line.width*all/sound.duration:-1);
        }} @keydown=${(e:KeyboardEvent)=>hearing.step(e,lane.id)}></button>
      <b>${job?lane.number:nothing}<small title=${error||''}>${note}</small></b><i></i>${words}</div>`;
  }
  private more(s:VoiceSession,job:VoiceRun,lane:Lane){
    const v=job.settings||{},options:MenuOption[]=[
      {id:'download',label:vs('downloadWav')},
      {id:'again',label:tr('reuse'),disabled:s.busy},
    ];
    const pick=(e:CustomEvent<{value:string}>)=>{
      if(e.detail.value==='again'){this.host.hearing.stop();return s.reuse(job)}
      const name=(s.work.resultName.trim()||(v.text||'').slice(0,40)||'voice').replace(/[\\/:*?"<>|\n]+/g,' ').trim()+' '+lane.number+'.wav';
      Object.assign(document.createElement('a'),{href:lane.url,download:name}).click();
    };
    const facts=[resultModel(job)+(v.lora?' · '+v.lora:''),v.directionWords||v.direction||'',v.direction&&v.direction!==v.directionWords?v.direction:'',
      tr('seed')+' '+(v.seed??0)+(job.result?.duration?' · '+clock(job.result.duration):'')].filter(Boolean);
    return html`<awiw-word-menu quiet label="⋯" value="" title=${k('더 보기','More')} .options=${options} @awiw-pick=${pick}>
      <div slot="help">${facts.map(fact=>html`<p>${fact}</p>`)}</div></awiw-word-menu>`;
  }
  /** Under the ribbon: what can be heard or done next. */
  private under(s:VoiceSession,runs:VoiceRun[],plan:{url:string;text:string}){
    const {hearing}=this.host,back=()=>{hearing.stop();s.toPlan()},peek=s.peek;
    if(!runs.length)return html`<div class="hearit">${plan.url?html`<button type="button" data-hear @click=${()=>hearing.toggle('plan',plan.url,plan.text)}>
        ${stageIcon(hearing.playing==='plan'?'pause':'play')}${hearing.playing==='plan'?k('멈추기','Stop'):s.work.reference?k('이 목소리 듣기','Listen to this voice'):k('이런 느낌이에요, 들어 보기','It sounds like this. Listen')}</button>`:
        s.work.reference?nothing:html`<span>${k('만들면 이 말투로 네 사람이 말해 봐요','Four people will say it this way')}</span>`}
      ${s.work.reference?nothing:html`<button type="button" data-mix ?disabled=${s.submitting} @click=${()=>{hearing.stop();s.mix()}}>${k('마음대로 섞기','Surprise me')}</button>`}</div>`;
    if(peek){
      const v=peek.settings||{},who=peek.referenceSource?.name;
      const how=v.directionWords||v.direction||v.instruction||(v.referenceSourceId?k('처음 말투 그대로','Just as recorded'):`${(v.voice||'').replaceAll('_',' ').replace(/\b[a-z]/g,c=>c.toUpperCase())} · ${resultModel(peek)}`);
      return html`<div class="after"><span title=${how}>${who?html`<b>${who}</b> `:nothing}${how}</span>
        <button type="button" data-peek="use" @click=${()=>{hearing.stop();s.reuse(peek)}}>${k('이 설정으로 새로 만들기','Start again from these settings')}</button>
        <button type="button" data-peek="back" @click=${back}>${k('쓰던 대사로 돌아가기','Back to my line')}</button></div>`;
    }
    const done=runs.filter(job=>!active(job)).length,now=runs.find(job=>job.status==='running')||runs.find(active);
    if(now)return html`<div class="after" role="status"><b>${now.phase&&now.phase!=='generating'||now.status==='queued'?phase(now):k(`${done+1}번째 목소리가 말하는 중`,`Voice ${done+1} is speaking`)}</b>
      <span>${s.work.reference?k('같은 목소리로 여러 번 말해 봐요','The same voice says it more than once'):k('같은 대사를 여러 사람이 말해 봐요','Different people say the same line')}</span></div>`;
    return html`<div class="after"><button type="button" data-plan @click=${back}>${s.work.reference?k('다른 말 시키기','Have it say something else'):k('다른 목소리 찾기','Look for other voices')}</button></div>`;
  }

  view(s:VoiceSession,keep:(job:VoiceRun)=>void,show:(job:VoiceRun)=>void){
    const {sounds,hearing}=this.host,runs=s.lanes,held=runs.length?runs[0].referenceSource:s.work.reference,d=s.draft;
    const recorded=held?.url?{id:'original',url:held.url,text:(held.id===s.work.reference?.id&&d.referenceText)||held.referenceText||'',number:0}:undefined;
    this.lanes=runs.length?[...recorded?[recorded]:[],...runs.map((job,i)=>({id:job.id,url:runAudio(job),text:job.settings?.text||'',job,number:i+1}))]:[];
    const start=d.start>=0&&!d.direction?VOICE_STARTS[d.start]:undefined;
    const plan=recorded||{url:start?startSound(d.start,this.examples):'',text:start?this.examples==='ko'?start.textKo:start.textEn:''};
    this.one=sounds.get(s,plan.url);
    if(hearing.playing==='plan'?runs.length||!plan.url:runs.length&&!this.lanes.some(lane=>lane.id===hearing.playing))queueMicrotask(hearing.stop);
    const rows=max(this.lanes.length,3);
    return html`<div class="stage" data-state=${runs.length?'voices':'plan'} ?data-some=${this.lanes.some(lane=>lane.id===hearing.playing)}><canvas aria-hidden="true"></canvas>
      <div class="spoken" title=${hearing.playing?vs('subsEstimate'):nothing} @click=${()=>{if(!s.peek)this.host.write()}}><div class="say"></div>
        <nav class="parts">${this.parts.length>1?this.parts.map((_,i)=>html`<button type="button" aria-current=${i===this.part}
          aria-label=${k(`${i+1}번째 부분`,`Part ${i+1}`)} @click=${(e:Event)=>{e.stopPropagation();this.part=i;this.host.repaint()}}></button>`):nothing}</nav></div>
      ${runs.length||held?nothing:this.riders(s)}
      ${repeat(this.lanes,lane=>lane.id,(lane,i)=>this.lane(s,lane,i,rows,keep,show))}
      ${this.under(s,runs,plan)}</div>`;
  }
  /** After the screen has drawn: the letters, the colour of the room and the clock that moves it all. */
  updated(s:VoiceSession,main:HTMLElement|null){
    const now=s.draft.start;
    if(!this.hand&&this.at!==undefined&&now>=0){const seat=this.starts.findIndex(({i})=>i===now),n=this.starts.length;if(seat>=0&&((Math.round(this.aim)%n)+n)%n!==seat)this.aim=this.at+this.seat(seat-this.at)}
    this.letters(s);this.look(s,main);this.wake(s);
  }
  private wake(s:VoiceSession){if(!this.frame)this.frame=requestAnimationFrame(now=>this.tick(s,now))}
  private letters(s:VoiceSession){
    const say=this.host.find().querySelector<HTMLElement>('.say');if(!say)return;
    const text=(this.host.hearing.text||s.peek?.settings?.text||s.draft.text).trim();
    this.parts=voiceParts(text);this.part=min(this.part,max(0,this.parts.length-1));
    const words=this.parts[this.part]||'',key=text+'\n'+this.part;
    this.before=plain(this.parts.slice(0,this.part).join(''));
    say.dataset.long=String(words.length<18?0:words.length<34?1:words.length<64?2:3);
    if(this.drawn===key&&say.childNodes.length)return;
    const parts=this.host.find().querySelectorAll('.parts button').length;
    this.drawn=key;this.chars=[];say.toggleAttribute('data-empty',!words);say.replaceChildren();
    if(!words)say.textContent=k('무슨 말을 할까요?','What shall they say?');
    for(const word of words.split(' ').filter(Boolean)){
      const box=document.createElement('span');
      for(const char of word){const one=document.createElement('i');one.textContent=char;box.append(one);this.chars.push(one)}
      say.append(box,' ');
    }
    if(parts!==(this.parts.length>1?this.parts.length:0))this.host.repaint();
  }
  /** The direction the letters and the light are drawn with; nothing when only the recording says how. */
  private near(s:VoiceSession):Dial|null{
    const d=s.draft,own=d.direction.trim();
    if(s.peek)return dialOf(s.peek.settings?.direction||'',!!s.peek.referenceSource) as Dial|null;
    if(s.work.reference&&d.asRecorded&&!own)return null;
    return own?d.english?.look?{...d.dial,...d.english.look}:null:d.dial;
  }
  private look(s:VoiceSession,main:HTMLElement|null){
    const near=this.near(s),say=this.host.find().querySelector<HTMLElement>('.say'),[weight,space]=near?LOOK[near.voice]:[500,0];
    if(say){say.style.letterSpacing=space+'em';say.style.fontWeight=String(weight)}
    const {hearing,sounds}=this.host,heard=this.lanes.find(lane=>lane.id===hearing.playing),sound=heard?sounds.get(s,heard.url):this.one||(this.lanes.length?sounds.get(s,this.lanes.at(-1)!.url):undefined);
    main?.style.setProperty('--voice-tint',near?`var(--voice-heart-${near.heart})`:sound?ink(sound.tone):'var(--voice-plain)');
    main?.style.setProperty('--voice-glow',sound?ink(sound.tone):'var(--voice-tint)');
  }
  /** The number keys play the voices; 0 is the original. */
  key(key:string){
    const lane=/^\d$/.test(key)?this.lanes.find(one=>one.number===+key):undefined;
    if(!lane?.url)return false;
    this.part=0;this.host.hearing.toggle(lane.id,lane.url,lane.text);
    return true;
  }
  private longest(s:VoiceSession){return max(1,...this.lanes.map(lane=>this.host.sounds.get(s,lane.url)?.duration||0))}
  private tick(s:VoiceSession,now:number){
    this.frame=0;
    const root=this.host.find(),say=root.querySelector<HTMLElement>('.say'),canvas=root.querySelector<HTMLCanvasElement>('.stage>canvas'),still=motionReduced();
    if(!say||!canvas||s.signal.aborted)return;
    const {hearing,sounds}=this.host,at=hearing.at,lane=this.lanes.find(one=>one.id===hearing.playing),plan=hearing.playing==='plan';
    const W=canvas.offsetWidth,u=min(W/1560,canvas.offsetHeight/780),near=this.near(s),all=this.longest(s);
    const rows:Row[]=[];
    for(const box of root.querySelectorAll<HTMLElement>('.lane')){
      const one=this.lanes.find(row=>row.id===box.dataset.run),line=box.querySelector('i')!;if(!one)continue;
      const sound=sounds.get(s,one.url);
      rows.push({id:one.id,sound,waiting:!sound&&(!!one.url||active(one.job)),live:hearing.playing===one.id,over:this.over===one.id,left:box.offsetLeft+line.offsetLeft,
        width:line.offsetWidth*(sound?sound.duration/all:1),middle:box.offsetTop+box.offsetHeight/2,tall:box.offsetHeight});
    }
    const one:One={sound:this.one,tone:[.85,.1,75],middle:530*u,wide:640*u,thick:36*u,live:plan};
    const drawing=this.strand.draw(canvas,one,rows,now,at,still),growing=this.ride(s,W,u,now/1000,still)||drawing;
    const sound=lane?sounds.get(s,lane.url):plan?this.one:undefined,when=sound&&hearing.text?letterTimes(sound,hearing.text):null,point=sound?at*sound.points.length:0;
    if(when&&this.parts.length>1){
      let part=0;for(let n=0;part<this.parts.length-1;part++){n+=plain(this.parts[part]);if(point<when[min(when.length-1,n)]-1)break}
      if(part!==this.part){this.part=part;this.host.repaint()}
    }
    const act=ACT[near?.heart??0],time=now/1000*(near?TEMPO[near.pace]:.7);
    this.chars.forEach((char,i)=>{
      let [y=0,turn=0,size=1]=still?[]:act(i,this.chars.length>1?i/(this.chars.length-1):0,time);
      const mark=when?.[min(when.length-1,this.before+i)];
      if(mark!==undefined&&sound){
        const hz=sound.points[mark]?.[0],past=point-mark;
        if(!still){y=y*.4-(hz?max(-.5,min(.5,Math.log2(hz/sound.pitch)))*.55:0)*min(1,max(0,past/4+1));size*=1+Math.exp(-past*past/40)*.1}
        char.toggleAttribute('data-ahead',past<=-1);
      }else char.removeAttribute('data-ahead');
      char.style.transform=still?'':`translateY(${y.toFixed(4)}em) rotate(${turn.toFixed(2)}deg) scale(${size.toFixed(3)})`;
    });
    if(!still||hearing.playing||growing)this.wake(s);
  }
}
/** What to call a voice that is kept: the start it came from, or the opening of the direction. */
export function voiceName(s:VoiceSession,job:VoiceRun){
  const v=job.settings||{},dial=dialOf(v.direction||''),same=(one:Dial)=>!!dial&&(DIAL_KEYS as (keyof Dial)[]).every(key=>one[key]===(dial as Dial)[key]);
  const own=dial?'':v.directionWords||v.direction||'',name=startName(VOICE_STARTS.findIndex(one=>same(one.dial as Dial)))||(own.length>14?own.slice(0,14).trim()+'…':own)||k('섞은 목소리','Mixed voice');
  let result=name;for(let n=2;s.voices.some(voice=>voice.name===result);n++)result=name+' '+n;
  return result;
}
