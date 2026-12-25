import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {koEn as k,getLocale} from '../../../shared/i18n.js';
import {LANGUAGES,tr,voiceDirection,vs} from '../../../shared/voice-authoring.js';
import {dialWords} from '../../../shared/voice-direction.js';
import type {Purpose,VoiceSession} from '../../data/create-voice.ts';
import {choices} from '../../parts/choices.ts';
import {stageIcon} from '../../parts/create/stage.ts';
import {wordDial} from '../../parts/create/word-dial.ts';
import {personVoice,portrait} from './casting.ts';
import {face,type Sounds} from './strand.ts';
import type {Hearing} from './hearing.ts';
import type {ListenStage} from './listening.ts';

type Key=keyof VoiceSession['draft']['dial'];
type Host={find:()=>ShadowRoot;repaint:()=>void;opened:()=>void;wake:()=>void;sounds:Sounds;hearing:Hearing;ear:ListenStage;
  files:(purpose:Purpose)=>void;assets:(purpose:Purpose)=>void};
const NAMES:Record<Key,[string,string]>={age:['나이','Age'],who:['누가','Who'],voice:['목소리','Voice'],heart:['마음','Mood'],scene:['상황','Situation'],pace:['빠르기','Pace']};
const label=(id:string)=>tr(id).startsWith('composerVoice.')?id:tr(id);
const listenLanguages=(s:VoiceSession)=>{
  const known=((s.model as {languages?:(string|{id:string})[]}|undefined)?.languages||LANGUAGES).map(one=>typeof one==='string'?one:one.id).filter(Boolean);
  return [...new Set(['Auto',...known,s.draft.sttLanguage])];
};

// What reads on after the line: who says it and how, each word turned where it stands; the list of voices; or the
// direction in the person's own words.
export class VoiceWords{
  open:''|Key|'people'|'source'|'lang'='';
  private shown='';
  /** The direction is written, not turned. */
  private writing=false;
  /** What stands in the direction while the person is in it. */
  private typed?:string;
  private last='';
  private pressed?:Event;
  private waiting?:number;
  private host:Host;
  constructor(host:Host){this.host=host}
  clear(){clearTimeout(this.waiting);this.open=this.shown=this.last='';this.writing=false;this.typed=undefined}
  close=()=>{if(!this.open)return false;this.open='';this.host.hearing.stop();this.host.repaint();return true};
  private toggle=(name:typeof this.open)=>{
    if(this.open===name){this.close();return}
    this.open=name;this.host.opened();this.host.repaint();
  };

  // ---- the direction in the person's own words
  private directing(s:VoiceSession,e:Event){
    this.typed=(e.currentTarget as HTMLTextAreaElement).value;s.direct(this.typed,e.isTrusted);s.ctx.workControls.invalidate();
    clearTimeout(this.waiting);this.waiting=window.setTimeout(()=>void s.translate(),1400);
  }
  settle(s:VoiceSession){
    clearTimeout(this.waiting);if(this.typed===undefined)return;
    this.typed=undefined;this.host.repaint();
    if(s.draft.direction.trim())void s.translate();
  }
  private write(s:VoiceSession){
    this.writing=true;this.open='';if(this.last&&!s.draft.direction.trim())s.direct(this.last);
    this.host.wake();this.host.repaint();
    window.setTimeout(()=>{const field=this.host.find().querySelector<HTMLTextAreaElement>('.own');field?.focus();field?.setSelectionRange(field.value.length,field.value.length)});
  }
  private turnInstead(s:VoiceSession){this.last=s.draft.direction.trim();this.writing=false;this.typed=undefined;clearTimeout(this.waiting);if(s.draft.direction)s.direct('')}

  // ---- the sentence
  private dial(s:VoiceSession,key:Key,after=''){
    return html`<span class="phrase">${wordDial({key,label:k(...NAMES[key]),words:dialWords(key),now:s.draft.dial[key],open:this.open===key,disabled:s.submitting,
      turn:(to,e)=>s.turn(key,to,e),press:()=>this.toggle(key)})}${after?html`<span>${after}</span>`:nothing}</span>`;
  }
  sentence(s:VoiceSession){
    if(!s.tts)return html`<div class="sentence">${this.tongue(s)}</div>`;
    const voice=s.work.reference,own=!!s.draft.direction.trim(),person=s.character?s.cast.who():null,ko=getLocale()==='ko';
    const name=person?.name||(s.character?k('누구','Who'):voice?.name||k('새 목소리','New voices'));
    const who=html`<button type="button" class="who" data-voice-who aria-expanded=${this.open==='people'} title=${k('누가 말할지 고르기','Choose who speaks')} ?disabled=${s.busy} @click=${()=>this.toggle('people')}>
      ${person?portrait(person):face(this.host.sounds.get(s,voice?.url||''))}<b>${name}</b></button>`;
    if(s.character)return html`<div class="sentence">${who}<span class="phrase">${k('에게 영상 모델이 세 가지로 말하게 해 봐요','is given three voices by the video model')}</span>
      <span class="tools">${person?html`<button type="button" ?disabled=${s.busy} @click=${()=>s.cast.action('cast-pick','')}>${vs('castOther')}</button>`:nothing}
        <button type="button" data-voice-back ?disabled=${s.busy} @click=${()=>s.way('reader')}>${k('말하기로 돌아가기','Back to speaking')}</button></span></div>`;
    if(own||this.writing){
      const {words}=voiceDirection(s.work);
      return html`<div class="sentence" data-own>${who}<textarea class="own" data-voice-field="direction" rows="1" maxlength="1000" aria-label=${k('누가 어떻게 말하는지','Who speaks and how')} ?disabled=${s.submitting}
          placeholder=${voice?k('비워 두면 처음 말투 그대로예요','Left empty, it speaks just as recorded'):k('어떤 사람이 어떤 마음으로 말하나요?','Who is speaking, and in what mood?')}
          .value=${live(this.typed??(own?s.draft.direction:words))} @focus=${(e:Event)=>{this.host.wake();this.typed=(e.currentTarget as HTMLTextAreaElement).value}}
          @input=${(e:Event)=>this.directing(s,e)} @blur=${()=>this.settle(s)}></textarea>
        <span class="tools"><button type="button" data-voice-turn ?disabled=${s.submitting} @click=${()=>{this.turnInstead(s);this.host.repaint()}}>${k('낱말로 고르기','Turn words instead')}</button></span></div>`;
    }
    const same=voice&&s.draft.asRecorded,how=html`${this.dial(s,'heart',ko?'':',')}${this.dial(s,'scene',ko?'':',')}${this.dial(s,'pace',ko?' 말해요':'')}`;
    return html`<div class="sentence">${who}${same?html`<span class="phrase">${ko?'목소리로 ':'speaks '}<button type="button" class="flip" data-voice-flip title=${k('말투 바꾸기','Change the way of speaking')} ?disabled=${s.submitting}
          @click=${()=>{s.draft.asRecorded=false;s.change();this.toggle('heart')}}>${k('처음 말투 그대로','just as recorded')}</button>${ko?' 말해요':''}</span>`:
        voice?html`<span class="phrase">${k('목소리로','speaks')}</span>${how}`:
        html`<span class="phrase">·</span>${this.dial(s,'age')}${this.dial(s,'who',ko?'':' with a')}${this.dial(s,'voice',ko?' 목소리로':' voice,')}${how}`}
      <span class="tools">${voice&&!same?html`<button type="button" data-voice-same ?disabled=${s.submitting} @click=${()=>{this.open='';s.draft.asRecorded=true;s.change()}}>${k('처음 말투로','As recorded')}</button>`:nothing}
        <button type="button" data-voice-write ?disabled=${s.submitting} @click=${()=>this.write(s)}>${k('직접 적기','Write it myself')}</button></span></div>`;
  }
  private tongue(s:VoiceSession){
    const ids=listenLanguages(s),now=ids.indexOf(s.draft.sttLanguage),say=(id:string)=>id==='Auto'?k('어느 나라 말인지 알아서','whatever language it is'):k(label(id)+'로',label(id));
    return html`<span class="phrase">${k('','Listen in ')}${wordDial({key:'lang',label:tr('language'),words:ids.map(say),now,open:this.open==='lang',disabled:s.busy,
      turn:to=>{s.draft.sttLanguage=ids[to];s.change()},press:()=>this.toggle('lang')})}<span>${k(' 듣고, 들리는 그대로 적어요',', and write down what is said')}</span></span>`;
  }
  /** Transcribing has no line to write: the box says what it will do. */
  heading(s:VoiceSession){
    return html`<div class="prompt task"><button type="button" class="who" data-voice-source aria-expanded=${this.open==='source'} ?disabled=${s.busy} @click=${()=>this.toggle('source')}>
      ${face(this.host.sounds.get(s,s.work.source?.url||''),false)}<b>${s.work.source?k('이 소리를','This sound'):k('어떤 소리를','Which sound')}</b></button><span>${s.work.source?k('글로 옮겨요','becomes words'):k('글로 옮길까요?','shall become words?')}</span></div>`;
  }

  // ---- what unfolds above
  pane(s:VoiceSession){
    if(this.open)this.shown=this.open;
    return html`<div class="fold" ?data-open=${!!this.open} ?inert=${!this.open}><div>${this.shown==='people'?this.people(s):this.shown==='source'?this.sources(s):this.shown==='lang'?this.languages(s):this.shown?this.turned(s,this.shown as Key):nothing}</div></div>`;
  }
  private tray(title:string,content:unknown,extra:unknown=nothing){
    return html`<section class="tray"><header><strong>${title}</strong><i></i>${extra}<button type="button" class="shut" aria-label=${k('닫기','Close')} @click=${this.close}>×</button></header>${content}</section>`;
  }
  private turned(s:VoiceSession,key:Key){
    return this.tray(k(...NAMES[key]),html`<div @click=${{capture:true,handleEvent:(e:Event)=>{this.pressed=e}}}>
      ${choices({label:k(...NAMES[key]),value:String(s.draft.dial[key]),disabled:s.submitting,options:dialWords(key).map((word,i)=>({id:String(i),label:word})),onPick:id=>s.turn(key,Number(id),this.pressed!)})}</div>`);
  }
  private languages(s:VoiceSession){
    return this.tray(tr('language'),choices({label:tr('language'),value:s.draft.sttLanguage,disabled:s.busy,options:listenLanguages(s).map(id=>({id,label:label(id)})),
      onPick:id=>{s.draft.sttLanguage=id;s.change()}}));
  }
  private sources(s:VoiceSession){
    return this.tray(vs('listenTitle'),html`<div class="ways" @click=${()=>{this.open='';this.host.repaint()}}>${this.host.ear.ways(s)}</div>`,
      s.work.source?html`<button type="button" data-remove-source ?disabled=${s.busy} @click=${()=>{this.close();this.host.hearing.stop();s.remove('source')}}>${vs('listenRemove')}</button>`:nothing);
  }
  private people(s:VoiceSession){
    const {sounds,hearing,files,assets}=this.host,held=s.work.reference,pick=(run:()=>void)=>()=>{this.close();hearing.stop();if(s.character)s.way('reader');run()};
    const one=(id:string,name:string,about:string,on:boolean,choose:()=>void,url='')=>html`<article ?data-on=${on} data-voice-pick=${id}><button type="button" class="pick" aria-pressed=${on} ?disabled=${s.busy} @click=${pick(choose)}>
        ${face(sounds.get(s,url))}<span><b>${name}</b><span>${about}</span></span></button>
      ${url?html`<button type="button" class="try" aria-label=${k(`${name} 듣기`,`Listen to ${name}`)} aria-pressed=${hearing.playing==='voice:'+id} @click=${()=>hearing.toggle('voice:'+id,url)}>${stageIcon(hearing.playing==='voice:'+id?'pause':'play')}</button>`:nothing}</article>`;
    const quoted=(words='')=>words?'“'+words+'”':k('이 목소리로 계속 말해요','Goes on speaking');
    return this.tray(k('누가 말할까요?','Who speaks?'),html`<div class="voices">
        ${one('new',k('새 목소리','New voices'),k('적은 대로 네 사람을 만들어 골라요','Four people are made, and you choose'),!held&&!s.character,()=>s.hold(null))}
        ${held&&!s.voices.some(voice=>voice.id===held.id)?one('here',held.name,k('이 목소리로 말하는 중','Speaking now'),!s.character,()=>{},held.url):nothing}
        ${s.voices.map(voice=>one(voice.id,voice.name,quoted(voice.referenceText),!s.character&&voice.id===held?.id,()=>s.hold(voice),voice.url))}
        ${s.people.map(person=>one(person.id,person.name,k('캐릭터 · 영상에서 말한 목소리','Character · as in their videos'),false,()=>void s.speakAs(person.id),personVoice(person)))}</div>
      <div class="ways"><button type="button" data-voice-way="file" title=${k('녹음 속 목소리로 말해요. 1초에서 60초','Speaks with the voice in it. 1 to 60 seconds')} ?disabled=${s.busy} @click=${pick(()=>files('reference'))}>${stageIcon('upload')}${k('내 녹음 가져오기','Bring a recording')}</button>
        <button type="button" data-voice-way="asset" ?disabled=${s.busy} @click=${pick(()=>assets('reference'))}>${stageIcon('folder-open')}${k('자산에서 고르기','Choose from assets')}</button>
        <button type="button" data-voice-way="character" title=${k('영상 모델이 세 가지로 말해 봐요','The video model says it in three ways')} ?disabled=${s.busy} @click=${()=>{this.close();s.way('character')}}>${stageIcon('search')}${k('캐릭터 목소리 찾기',"Find a character's voice")}</button></div>`);
  }
}
