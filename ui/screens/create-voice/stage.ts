import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {repeat} from 'lit/directives/repeat.js';
import {styleMap} from 'lit/directives/style-map.js';
import {koEn as k,getLocale} from '../../../shared/i18n.js';
import {active,clock,hasSavedResult,phase,resultModel,tr,vs} from '../../../shared/voice-authoring.js';
import {VOICE_STARTS,dialOf,dialWords,DIAL_KEYS,startName,voiceParts} from '../../../shared/voice-direction.js';
import {runAudio,type VoiceRun,type VoiceSession} from '../../data/create-voice.ts';
import {motionReduced} from '../../parts/base.ts';
import {zoomOf} from '../../parts/side-menu.ts';
import type {MenuOption} from '../../parts/word-menu/word-menu.ts';
import '../../parts/word-menu/word-menu.ts';

type Dial=VoiceSession['draft']['dial'];
type Key=keyof Dial;
type Sound=NonNullable<Awaited<ReturnType<VoiceSession['shape']>>>;
type Lane={id:string;url:string;text:string;job?:VoiceRun;number:number};
type Drawn=Sound&{color:string;born:number;shape:number[][];letters?:number[];of?:string};
type Act=(at:number,part:number,time:number)=>number[];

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
const SIZES=[96,80,62,46],SMALL=[70,62,46,34];
// Low voices are warm, high ones cool.
const pitchColor=(hz:number)=>{const high=min(1,max(0,Math.log2(hz/80)/2.1));return `oklch(${.8+high*.03} ${.14-high*.02} ${((430-high*210)%360).toFixed(0)})`};
const plain=(text:string)=>text.replace(/\s/g,'').length;

// The line, drawn the way it will be said; the sentence that says who speaks and how; and the voices that came of it.
export class VoiceStage{
  private find:()=>ShadowRoot;
  private repaint:()=>void;
  private write:()=>void;
  private open:Key|''='';
  private hover:Dial|null=null;
  private near:Dial|null=null;
  private last='';
  private parts:string[]=[];
  private part=0;
  private before=0;
  private chars:HTMLElement[]=[];
  private drawn='';
  private sounds=new Map<string,Drawn>();
  private asked=new Set<string>();
  private lanes:Lane[]=[];
  private playing='';
  private over='';
  private frame=0;
  private turnedAt=0;
  examples:'ko'|'en'=getLocale()==='ko'?'ko':'en';
  constructor(find:()=>ShadowRoot,repaint:()=>void,write:()=>void){this.find=find;this.repaint=repaint;this.write=write}
  clear(){
    this.stop();cancelAnimationFrame(this.frame);this.frame=0;
    this.open='';this.hover=null;this.last='';this.lanes=[];this.drawn='';this.part=0;
  }
  private get root(){return this.find()}
  private get audio(){return this.root.querySelector<HTMLAudioElement>('audio[data-take]')}

  // ---- who speaks and how
  private dial(s:VoiceSession,key:Key){
    const now=s.draft.dial[key],words=dialWords(key),turn=(to:number,e:Event)=>{if(to!==now&&words[to]){this.hover=null;s.turn(key,to,e)}};
    let from:number|undefined,moved=false;
    return html`<div class="dial" data-dial=${key} ?data-open=${this.open===key}
      @wheel=${{passive:false,handleEvent:(e:WheelEvent)=>{e.preventDefault();if(e.timeStamp-this.turnedAt<90)return;this.turnedAt=e.timeStamp;turn(now+Math.sign(e.deltaY),e)}}}
      @keydown=${(e:KeyboardEvent)=>{const step={ArrowUp:-1,ArrowDown:1}[e.key];if(!step)return;
        e.preventDefault();const box=e.currentTarget as HTMLElement;turn(now+step,e);
        requestAnimationFrame(()=>box.querySelector<HTMLElement>('[data-away="0"]')?.focus())}}
      @pointerdown=${(e:PointerEvent)=>{from=e.clientY;moved=false}}
      @pointermove=${(e:PointerEvent)=>{
        if(from===undefined||!e.buttons){from=undefined;return}
        const by=e.clientY-from;if(abs(by)>(e.currentTarget as HTMLElement).offsetHeight*.8){moved=true;from=e.clientY;turn(s.draft.dial[key]-Math.sign(by),e)}
      }}>
      ${words.map((word,i)=>html`<button type="button" data-away=${min(3,abs(i-now))} style=${styleMap({'--away':String(i-now)})}
        tabindex=${i===now?0:-1} aria-expanded=${i===now?String(this.open===key):nothing}
        @click=${(e:Event)=>{if(moved)return;if(i!==now)turn(i,e);else{this.open=this.open===key?'':key;this.repaint()}}}>${word}</button>`)}
    </div>`;
  }
  private sentence(s:VoiceSession){
    if(s.peek){
      const v=s.peek.settings||{},who=s.peek.referenceSource?.name;
      return html`${who?html`<div class="turn"><b>${who}</b></div>`:nothing}
        <div class="own">${v.directionWords||v.direction||v.instruction||(v.referenceSourceId?k('처음 말투 그대로','Just as recorded'):`${(v.voice||'').replaceAll('_',' ').replace(/\b[a-z]/g,c=>c.toUpperCase())} · ${resultModel(s.peek)}`)}</div>`;
    }
    const voice=s.work.reference,own=s.draft.direction.trim(),dial=(key:Key)=>this.dial(s,key),ko=getLocale()==='ko';
    const how=html`${dial('heart')} ${dial('scene')} ${dial('pace')} ${ko?html`<span>말해요</span>`:nothing}`;
    const name=voice&&html`<b>${voice.name}</b>`;
    if(own)return html`${voice?html`<div class="turn"><span>${ko?name:html`In the voice of ${name}`}${ko?' 목소리로':''}</span></div>`:nothing}
      <div class="own" @click=${()=>this.root.querySelector<HTMLElement>('.how')?.focus()}>${own}</div>`;
    if(voice&&s.draft.asRecorded)return html`<div class="turn">${ko?html`${name}<span>목소리로</span>`:html`<span>In the voice of</span>${name}`}
      <button type="button" class="flip" title=${k('말투 바꾸기','Change the way of speaking')} ?disabled=${s.submitting}
        @click=${()=>{s.draft.asRecorded=false;this.open='heart';s.change()}}>${k('처음 말투 그대로','just as recorded')}</button>${ko?html`<span>말해요</span>`:nothing}</div>`;
    if(voice)return html`<div class="turn">${ko?html`${name}<span>목소리로</span>`:html`<span>In the voice of</span>${name}`}</div><div class="turn">${how}</div>`;
    return html`<div class="turn">${ko?html`${dial('age')} ${dial('who')} ${dial('voice')} <span>목소리로</span>`:
      html`${dial('age')} ${dial('who')} <span>with a</span> ${dial('voice')} <span>voice</span>`}</div><div class="turn">${how}</div>`;
  }
  private picks(s:VoiceSession){
    const d=s.draft,own=d.direction.trim(),en=this.examples==='en';
    const one=(label:string,i:number,on:boolean,press:(e:Event)=>void,over?:Dial)=>html`<button type="button" style=${styleMap({'--i':String(i)})}
      aria-pressed=${on} ?disabled=${s.submitting} @click=${press}
      @pointerenter=${()=>{if(over){this.hover=over;this.look(s)}}} @pointerleave=${()=>{this.hover=null;this.look(s)}}>${label}</button>`;
    if(s.peek){
      const job=s.peek;
      return html`${one(k('이 설정으로 새로 만들기','Start again from these settings'),0,false,()=>{this.stop();s.reuse(job)})}
        ${one(k('쓰던 대사로 돌아가기','Back to my line'),1,false,()=>{this.stop();s.peek=undefined;s.paint()})}`;
    }
    const open=this.open;
    if(open&&!own)return dialWords(open).map((word,i)=>one(word,i,d.dial[open]===i,e=>s.turn(open,i,e),{...d.dial,[open]:i}));
    if(own)this.last=own;
    const mine=this.last?one(k('내가 적은 디렉션','My own direction'),0,!!own,()=>{if(!own){s.direct(this.last);void s.translate()}}):nothing;
    if(s.work.reference){
      const way=(same:boolean)=>()=>{this.open=same?'':'heart';if(own)s.direct('');d.asRecorded=same;s.change()};
      return html`${one(k('처음 말투 그대로','Just as recorded'),0,!own&&d.asRecorded,way(true))}${one(k('말투 고르기','Choose a way'),1,!own&&!d.asRecorded,way(false))}${mine}`;
    }
    return html`${mine}${VOICE_STARTS.map((start,i)=>en&&!start.textEn?nothing:one(startName(i),i,!own&&d.start===i,e=>{
      this.stop();this.open='';this.part=0;s.begin(i,this.examples,e);
    },start.dial as Dial))}${one(k('마음대로 섞기','Surprise me'),VOICE_STARTS.length+1,false,()=>{this.stop();this.open='';s.mix()})}`;
  }

  // ---- the voices
  private sound(s:VoiceSession,lane:Lane){
    if(!lane.url||this.asked.has(lane.url))return;
    this.asked.add(lane.url);
    void s.shape(lane.url).then(found=>{
      if(!found){this.asked.delete(lane.url);return}
      let height=0,loud=0;
      let shape=found.points.map(([hz,level]:number[])=>{
        height+=((hz?max(-.7,min(.7,Math.log2(hz/found.pitch))):height*.8)-height)*.5;loud+=((hz?level:0)-loud)*.55;return [height,loud];
      });
      for(let n=0;n<3;n++)shape=shape.map((q:number[],i:number,all:number[][])=>{const a=all[i-1]||q,b=all[i+1]||q;return [(a[0]+2*q[0]+b[0])/4,(a[1]+2*q[1]+b[1])/4]});
      this.sounds.set(lane.url,{...found,shape,color:pitchColor(found.pitch),born:performance.now()});this.repaint();
    });
  }
  private lane(s:VoiceSession,lane:Lane,at:number,rows:number,keep:(job:VoiceRun)=>void,show:(job:VoiceRun)=>void){
    const {job}=lane,sound=this.sounds.get(lane.url),on=this.playing===lane.id;
    const error=typeof job?.error==='string'?job.error:job?.error?.message;
    const heard=this.lanes.flatMap(one=>one.job&&this.sounds.get(one.url)?[{id:one.id,pitch:this.sounds.get(one.url)!.pitch}]:[]).sort((a,b)=>a.pitch-b.pitch);
    const apart=!s.work.reference&&heard.length>2&&heard.at(-1)!.pitch/heard[0].pitch>1.08;
    const note=!job?k('원본','Original'):active(job)?phase(job):job.status!=='complete'?error||phase(job):
      apart&&heard[0].id===lane.id?k('낮은 톤','Lower'):apart&&heard.at(-1)!.id===lane.id?k('높은 톤','Higher'):'';
    const words=!job||job.status!=='complete'?nothing:html`<span class="does">
      ${!s.peek?html`<button type="button" data-save ?disabled=${s.saving} @click=${()=>hasSavedResult(job)?show(job):s.saveResult(job)}
        title=${hasSavedResult(job)?tr('showAsset'):''}>${hasSavedResult(job)?tr('saved'):k('저장','Save')}</button>`:nothing}
      ${!s.work.reference?html`<button type="button" class="use" ?disabled=${s.uploading||s.submitting} @click=${()=>keep(job)}>${k('이 목소리로 계속','Go on with this voice')}</button>`:nothing}
      ${this.more(s,job,lane)}</span>`;
    return html`<div class="lane" data-run=${lane.id} data-status=${job?.status||'complete'} ?data-on=${on} ?data-ready=${!!sound}
      style=${styleMap({'--lane':sound?.color||'',height:100/rows+'%',top:100/rows*(at+(rows-this.lanes.length)/2)+'%'})}
      @pointerenter=${()=>{this.over=lane.id}} @pointerleave=${()=>{this.over=''}}>
      <button type="button" class="hear" aria-pressed=${on} ?disabled=${!lane.url}
        aria-label=${on?k('멈추기','Pause'):job?k(`${lane.number}번 듣기`,`Listen to ${lane.number}`):k('원본 듣기','Listen to the original')}
        @click=${(e:MouseEvent)=>this.press(s,lane,e)}
        @keydown=${(e:KeyboardEvent)=>{const step={ArrowLeft:-1,ArrowRight:1}[e.key],audio=this.audio;if(step&&on&&audio){e.preventDefault();audio.currentTime+=step}}}></button>
      <b>${job?lane.number:nothing}<small title=${error||''}>${note}</small></b><i></i>${words}</div>`;
  }
  private more(s:VoiceSession,job:VoiceRun,lane:Lane){
    const v=job.settings||{},options:MenuOption[]=[
      {id:'download',label:vs('downloadWav')},
      {id:'again',label:tr('reuse'),disabled:s.busy},
    ];
    const pick=(e:CustomEvent<{value:string}>)=>{
      if(e.detail.value==='again'){this.stop();return s.reuse(job)}
      const name=(s.work.resultName.trim()||(v.text||'').slice(0,40)||'voice').replace(/[\\/:*?"<>|\n]+/g,' ').trim()+' '+lane.number+'.wav';
      Object.assign(document.createElement('a'),{href:lane.url,download:name}).click();
    };
    const facts=[resultModel(job)+(v.lora?' · '+v.lora:''),v.directionWords||v.direction||'',v.direction&&v.direction!==v.directionWords?v.direction:'',
      tr('seed')+' '+(v.seed??0)+(job.result?.duration?' · '+clock(job.result.duration):'')].filter(Boolean);
    return html`<awiw-word-menu quiet label="⋯" value="" title=${k('더 보기','More')} .options=${options} @awiw-pick=${pick}>
      <div slot="help">${facts.map(fact=>html`<p>${fact}</p>`)}</div></awiw-word-menu>`;
  }

  view(s:VoiceSession,keep:(job:VoiceRun)=>void,show:(job:VoiceRun)=>void){
    const runs=s.lanes,shownVoice=runs.length?runs[0].referenceSource:s.work.reference;
    this.lanes=[
      ...shownVoice?.url?[{id:'original',url:shownVoice.url,text:(shownVoice.id===s.work.reference?.id&&s.draft.referenceText)||shownVoice.referenceText||'',number:0}]:[],
      ...runs.map((job,i)=>({id:job.id,url:runAudio(job),text:job.settings?.text||'',job,number:i+1})),
    ];
    for(const lane of this.lanes)this.sound(s,lane);
    if(this.playing&&!this.lanes.some(lane=>lane.id===this.playing))this.stop();
    const voices=this.lanes.length>0,rows=max(this.lanes.length,3);
    return html`<div class="speak" data-state=${voices?'voices':'write'}>
      <div class="line" @click=${()=>{if(!s.peek)this.write()}}><div class="say"></div>
        <nav class="parts">${this.parts.length>1?this.parts.map((_,i)=>html`<button type="button" aria-current=${i===this.part}
          aria-label=${k(`${i+1}번째 부분`,`Part ${i+1}`)} @click=${(e:Event)=>{e.stopPropagation();this.part=i;this.repaint()}}></button>`):nothing}</nav></div>
      <div class="dials">${this.sentence(s)}</div>
      ${voices?html`<div class="field" ?data-some=${!!this.playing} title=${this.playing?vs('subsEstimate'):''}><canvas></canvas>
        ${repeat(this.lanes,lane=>lane.id,(lane,i)=>this.lane(s,lane,i,rows,keep,show))}
        <audio data-take preload="auto" .muted=${live(false)} @ended=${()=>this.stop()} @error=${()=>{if(this.playing){this.stop();s.fail(Error(tr('playbackError')))}}}></audio></div>`:nothing}
      <div class="picks" role="group" aria-label=${k('시작할 목소리','Voices to begin with')}>${this.picks(s)}</div>
    </div>`;
  }
  /** After the screen has drawn: the letters, the widths of the turned words and the clock that moves them. */
  updated(s:VoiceSession,main:HTMLElement|null){
    this.letters(s);this.look(s,main);
    for(const dial of this.root.querySelectorAll<HTMLElement>('.dial')){
      const now=dial.querySelector<HTMLElement>('[data-away="0"]');if(!now)continue;
      for(const near of dial.querySelectorAll<HTMLElement>('[data-away="1"]'))near.toggleAttribute('data-wide',near.offsetWidth*.72>now.offsetWidth+8);
      dial.style.width=now.offsetWidth+'px';
    }
    if(!this.frame)this.frame=requestAnimationFrame(now=>this.tick(s,now));
  }
  private letters(s:VoiceSession){
    const say=this.root.querySelector<HTMLElement>('.say');if(!say)return;
    const lane=this.lanes.find(one=>one.id===this.playing),text=(lane?.text||s.peek?.settings?.text||s.draft.text).trim();
    this.parts=voiceParts(text);this.part=min(this.part,max(0,this.parts.length-1));
    const words=this.parts[this.part]||'',key=text+'\n'+this.part;
    this.before=plain(this.parts.slice(0,this.part).join(''));
    const step=words.length<18?0:words.length<34?1:words.length<64?2:3;
    say.style.setProperty('--say',`var(--font-size-voice-${(this.lanes.length?SMALL:SIZES)[step]})`);
    if(this.drawn===key&&say.childNodes.length)return;
    const parts=this.root.querySelectorAll('.parts button').length;
    this.drawn=key;this.chars=[];say.toggleAttribute('data-empty',!words);say.replaceChildren();
    if(!words)say.textContent=k('무슨 말을 할까요?','What shall they say?');
    for(const word of words.split(' ').filter(Boolean)){
      const box=document.createElement('span');
      for(const char of word){const one=document.createElement('i');one.textContent=char;box.append(one);this.chars.push(one)}
      say.append(box,' ');
    }
    if(parts!==(this.parts.length>1?this.parts.length:0))this.repaint();
  }
  private look(s:VoiceSession,main=this.root.querySelector<HTMLElement>('main')){
    const d=s.draft,own=d.direction.trim(),voice=s.peek?s.peek.referenceSource:s.work.reference,say=this.root.querySelector<HTMLElement>('.say');
    const near=this.near=this.hover||(s.peek?dialOf(s.peek.settings?.direction||'',!!voice) as Dial|null:voice&&d.asRecorded?null:own?d.english?.look?{...d.dial,...d.english.look}:null:d.dial);
    const [weight,space]=near?LOOK[near.voice]:[500,0];
    if(say){say.style.letterSpacing=space+'em';say.style.fontWeight=String(weight)}
    const lane=this.lanes.find(one=>one.id===(this.playing||(near?'':s.peek?this.lanes.at(-1)?.id:voice?'original':''))),sound=lane&&this.sounds.get(lane.url);
    main?.style.setProperty('--voice-tint',sound?.color||(near?`var(--voice-heart-${near.heart})`:'var(--voice-plain)'));
  }

  // ---- hearing them
  private press(s:VoiceSession,lane:Lane,e:MouseEvent){
    const audio=this.audio,sound=this.sounds.get(lane.url);if(!audio)return;
    if(this.playing!==lane.id)return this.play(s,lane);
    // On the voice itself a press goes to that moment; beside it, or from the keyboard, it stops.
    const line=(e.currentTarget as HTMLElement).parentElement!.querySelector('i')!.getBoundingClientRect(),longest=this.longest();
    const at=(e.clientX-line.left)/line.width*longest;
    if(sound&&e.detail&&at>=0&&at<=sound.duration){audio.currentTime=at;if(audio.paused)void audio.play()}else this.stop();
  }
  private play(s:VoiceSession,lane:Lane){
    const audio=this.audio;if(!audio||!lane.url)return;
    this.playing=lane.id;this.part=0;audio.src=lane.url;
    audio.play().catch(e=>{if((e as Error).name!=='AbortError'){this.stop();s.fail(Error(tr('playbackError')))}});this.repaint();
  }
  stop=()=>{
    if(!this.playing)return;
    this.playing='';this.audio?.pause();this.repaint();
  };
  /** The number keys play the voices; 0 is the original. */
  key(s:VoiceSession,key:string){
    const lane=/^\d$/.test(key)?this.lanes.find(one=>one.number===+key):undefined;
    if(!lane?.url)return false;
    if(this.playing===lane.id)this.stop();else this.play(s,lane);
    return true;
  }
  private longest(){return max(1,...this.lanes.map(lane=>this.sounds.get(lane.url)?.duration||0))}
  // Where each letter is in the sound, by how much voice has passed: an estimate, not a word timing.
  private timing(sound:Drawn,text:string){
    if(sound.letters&&sound.of===text)return sound.letters;
    const voiced=sound.points.map(point=>point[1]>.12?point[1]:0),all=voiced.reduce((a,b)=>a+b,0),count=plain(text),out:number[]=[];
    for(let i=0,j=0,passed=0;i<count;i++){while(j<voiced.length-1&&passed+voiced[j]<all*(i+.5)/count)passed+=voiced[j++];out.push(j)}
    sound.of=text;return sound.letters=out;
  }
  private tick(s:VoiceSession,now:number){
    this.frame=0;
    const say=this.root.querySelector<HTMLElement>('.say'),still=motionReduced();
    if(!say||s.signal.aborted)return;
    const lane=this.lanes.find(one=>one.id===this.playing),sound=lane&&this.sounds.get(lane.url),audio=this.audio;
    const at=sound&&audio?audio.currentTime/(audio.duration||sound.duration)*sound.points.length:0,letters=sound&&lane.text?this.timing(sound,lane.text):null;
    if(letters&&this.parts.length>1){
      let part=0;for(let n=0;part<this.parts.length-1;part++){n+=plain(this.parts[part]);if(at<letters[min(letters.length-1,n)]-1)break}
      if(part!==this.part){this.part=part;this.repaint()}
    }
    const act=ACT[this.near?.heart??0],time=now/1000*(this.near?TEMPO[this.near.pace]:.7);
    this.chars.forEach((char,i)=>{
      let [y=0,turn=0,size=1]=still?[]:act(i,this.chars.length>1?i/(this.chars.length-1):0,time);
      const when=letters?.[min(letters.length-1,this.before+i)];
      if(when!==undefined&&sound){
        const hz=sound.points[when]?.[0],past=at-when;
        if(!still){y=y*.4-(hz?max(-.5,min(.5,Math.log2(hz/sound.pitch)))*.55:0)*min(1,max(0,past/4+1));size*=1+Math.exp(-past*past/40)*.1}
        char.toggleAttribute('data-ahead',past<=-1);
      }else char.removeAttribute('data-ahead');
      char.style.transform=still?'':`translateY(${y.toFixed(4)}em) rotate(${turn.toFixed(2)}deg) scale(${size.toFixed(3)})`;
    });
    const growing=this.voices(now,at);
    if(!still||sound||growing)this.frame=requestAnimationFrame(next=>this.tick(s,next));
  }
  private voices(now:number,at:number){
    const canvas=this.root.querySelector<HTMLCanvasElement>('.field canvas'),pen=canvas?.getContext('2d');if(!canvas||!pen)return false;
    const scale=min(2,devicePixelRatio)*zoomOf(canvas),wide=Math.round(canvas.offsetWidth*scale),tall=Math.round(canvas.offsetHeight*scale);
    if(canvas.width!==wide||canvas.height!==tall){canvas.width=wide;canvas.height=tall}
    pen.setTransform(scale,0,0,scale,0,0);pen.clearRect(0,0,canvas.offsetWidth,canvas.offsetHeight);
    const u=canvas.offsetWidth/1560,longest=this.longest(),still=motionReduced();let growing=false;
    for(const row of this.root.querySelectorAll<HTMLElement>('.lane')){
      const lane=this.lanes.find(one=>one.id===row.dataset.run),line=row.querySelector('i')!,sound=lane&&this.sounds.get(lane.url);if(!lane)continue;
      const left=line.offsetLeft,width=line.offsetWidth,tallLane=row.offsetHeight,middle=row.offsetTop+tallLane/2;
      if(!sound){
        if(!lane.url&&!active(lane.job))continue;
        growing=true;const centre=left+width*(.5+.42*sin(still?0:now/900+lane.number)),glow=pen.createLinearGradient(centre-260*u,0,centre+260*u,0);
        glow.addColorStop(0,'transparent');glow.addColorStop(.5,getComputedStyle(row).getPropertyValue('--voice-tint'));glow.addColorStop(1,'transparent');
        pen.strokeStyle=glow;pen.globalAlpha=.55;pen.lineWidth=1.5*u;pen.beginPath();
        for(let x=0;x<=width;x+=8)pen.lineTo(left+x,middle+(still?0:sin(x/70+now/260+lane.number*2)*5*u));
        pen.stroke();pen.globalAlpha=1;continue;
      }
      const count=sound.points.length,step=width*sound.duration/longest/count,age=still?1:min(1,(now-sound.born)/900),upto=count*(1-(1-age)**3);
      const live=this.playing===lane.id,near=this.over===lane.id,strength=live||near?1:this.playing?.3:.8;
      if(age<1)growing=true;
      const body=(end:number,alpha:number,blur:number)=>{
        if(end<2)return;
        pen.globalAlpha=alpha*strength;pen.fillStyle=sound.color;pen.filter=blur?`blur(${blur*u}px)`:'none';pen.beginPath();
        const top:number[][]=[],under:number[][]=[];
        for(let i=0;i<end;i++){const [y,loud]=sound.shape[i],x=left+i*step,centre=middle-y*tallLane*.62,half=.6+loud*tallLane*.17;top.push([x,centre-half]);under.push([x,centre+half])}
        const along=(points:number[][])=>points.forEach((p,i)=>{const next=points[i+1]||p;pen.quadraticCurveTo(p[0],p[1],(p[0]+next[0])/2,(p[1]+next[1])/2)});
        pen.moveTo(top[0][0],top[0][1]);along(top);along(under.reverse());pen.fill();
      };
      if(live){
        const spoken=min(upto,at),i=min(count-1,Math.floor(at)),[y,loud]=sound.shape[i];
        body(upto,.25,0);body(spoken,.5,16);body(spoken,1,0);
        pen.globalAlpha=1;pen.fillStyle=getComputedStyle(row).color;pen.filter=`blur(${2*u}px)`;pen.beginPath();pen.arc(left+i*step,middle-y*tallLane*.62,(4+loud*7)*u,0,7);pen.fill();
      }else{body(upto,.35,12);body(upto,.85,0)}
      pen.filter='none';pen.globalAlpha=1;
    }
    return growing;
  }
}
/** What to call a voice that is kept: the start it came from, or the opening of the direction. */
export function voiceName(s:VoiceSession,job:VoiceRun){
  const v=job.settings||{},dial=dialOf(v.direction||''),same=(one:Dial)=>!!dial&&(DIAL_KEYS as (keyof Dial)[]).every(key=>one[key]===(dial as Dial)[key]);
  const own=dial?'':v.directionWords||v.direction||'',name=startName(VOICE_STARTS.findIndex(one=>same(one.dial as Dial)))||(own.length>14?own.slice(0,14).trim()+'…':own)||k('섞은 목소리','Mixed voice');
  let result=name;for(let n=2;s.voices.some(voice=>voice.name===result);n++)result=name+' '+n;
  return result;
}
