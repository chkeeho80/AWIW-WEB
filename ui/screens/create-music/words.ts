import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {koEn as k} from '../../../shared/i18n.js';
import {musicText as tr,musicClock,musicWhen} from '../../../shared/music-authoring.js';
import {musicStyles,musicStyleName} from '../../../shared/music-writing-materials.js';
import {wordDial} from '../../parts/create/word-dial.ts';
import {stageText as st} from '../../parts/create/settings-deck.ts';
import {openLocalAi,localAiLabel} from '../../parts/local-ai/window.ts';
import type {MusicSession} from '../../data/create-music.ts';
import {sungLines} from './plan.ts';

type Host={s:MusicSession;repaint:()=>void;opened:()=>void;notebook:()=>boolean;toNotebook:(on:boolean)=>void;openShelf:()=>void};
type Row=[id:string,ko:string,en:string];
const SINGER:Row[]=[['preset','누군가','by anyone'],['female','여자가','by a woman'],['male','남자가','by a man'],['duet','두 사람이','by two people'],['mixedDuet','남녀가 함께','by a woman and a man']];
const TONGUE:Row[]=[['ko','한국어로','in Korean,'],['en','영어로','in English,'],['mixed','두 언어로','in both,']];
const MOOD:Row[]=[['','자유롭게','freely'],['tender','다정하게','tenderly'],['hopeful','희망차게','hopefully'],['wistful','그리운 듯','wistfully'],['defiant','당당하게','defiantly'],['calm','담담하게','calmly']];

/** What reads on after the story: how it sounds, who sings it, in what language and mood, how long; and the lyrics unfolded from it. */
export class MusicWords{
  open=false;
  private host:Host;
  constructor(host:Host){this.host=host}
  close=()=>{if(!this.open)return false;this.open=false;this.host.repaint();return true};
  private show(){this.open=true;this.host.opened();this.host.repaint()}
  setUp=async()=>{
    const {s}=this.host,a=s.writing;
    try{await openLocalAi(s.signal);if(a===s.writing&&!s.signal.aborted)await a.refresh()}catch(e){s.fail(e)}
  };
  /** The first lyrics go straight into the notebook; the others wait here. */
  write=()=>{
    const a=this.host.s.writing;
    if(!a.ready){void this.setUp();return}
    this.show();void a.start('draft');
  };
  private dial(key:string,label:string,rows:Row[],now:string,byHand:boolean,turn:(id:string,e?:Event)=>void,after=''){
    const at=Math.max(0,rows.findIndex(row=>row[0]===now));
    return html`<span class="phrase" ?data-free=${!byHand}>${wordDial({key,label,words:rows.map(row=>k(row[1],row[2])),now:at,open:false,disabled:this.host.s.sending,
      turn:(to,e)=>turn(rows[to][0],e),press:()=>turn(rows[(at+1)%rows.length][0])})}${after?html`<span>${after}</span>`:nothing}</span>`;
  }
  sentence(){
    const {s}=this.host,w=s.work,m=w.materials,d=s.draft,own=w.sound.preset==='custom'&&!!d.style.trim();
    const styles:Row[]=[['','어떤','Any sound'],...musicStyles.map(x=>[x.id,musicStyleName(x),musicStyleName(x)] as Row),...(own||s.described?[['custom','따로 적은','A sound in words'] as Row]:[])];
    const seconds=Math.round(d.maxDuration),most=s.recipe?.limits?.maxDuration?.max??Infinity,least=s.recipe?.limits?.maxDuration?.min??0;
    const times:Row[]=[['0','가사 길이만큼','as long as the lyrics'],...[1,2,3,4].filter(n=>n*60<=most&&n*60>=least).map(n=>[String(n*60),n+'분쯤','about '+n+' min'] as Row)];
    if(!w.durationAuto&&!times.some(row=>row[0]===String(seconds)))times.push([String(seconds),musicClock(seconds),musicClock(seconds)]);
    const tongues:Row[]=m.language?TONGUE:[['','편한 말로','in any language,'],...TONGUE];
    return html`<div class="sentence">
      ${this.dial('style',tr('style'),styles,own?'custom':w.sound.preset==='custom'?'':w.sound.preset,w.styleLocked,id=>s.preset(id),k(' 느낌으로,',', sung'))}
      ${this.dial('singer',tr('sound_vocalist'),SINGER,w.sound.vocalist,!!w.sound.locks.vocalist,id=>s.pickSound('vocalist',id))}
      ${this.dial('tongue',tr('language'),tongues,m.language,!!m.locks.language,id=>s.pickMaterial('language',id))}
      ${this.dial('mood',tr('mood'),MOOD,m.mood,!!m.locks.mood,id=>s.pickMaterial('mood',id),k(' 부르는 노래,',','))}
      ${s.editing?nothing:this.dial('length',k('길이','Length'),times,w.durationAuto?'0':String(seconds),!w.durationAuto,(id,e)=>s.length(Number(id),e))}
      <button class="mix" title=${k('섞어 보기: 직접 고른 말은 그대로 둬요','Mix: the words you chose stay')} aria-label=${k('섞어 보기','Mix')} ?disabled=${s.sending} @click=${()=>s.mix()}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7h3c5 0 6 10 11 10h4M3 17h3c2 0 3.300-1.600 4.500-3.500M13.500 9.500C14.600 8 15.700 7 17 7h4M18 4l3 3-3 3M18 14l3 3-3 3"/></svg></button>
      ${this.tools()}</div>`;
  }
  private tools(){
    const {s,notebook,toNotebook,openShelf}=this.host,a=s.writing,written=!!s.draft.lyrics.trim(),open=notebook();
    const choosing=!!a.run?.candidates?.some(c=>a.usable(c)),closed=a.ready&&!a.canStart||!a.asked;
    return html`<span class="tools">
      ${a.canUndo?html`<button data-undo @click=${()=>a.revert()}>${k('되돌리기','Undo')}</button>`:nothing}
      <button data-cm-action="stories" @click=${openShelf}>${k('이야기','Stories')}</button>
      ${open?html`<button @click=${()=>toNotebook(false)}>${k('가사 접기','Fold up')}</button>`:html`<button data-cm-action="lyrics" @click=${()=>toNotebook(true)}>${written?k('가사 보기','Lyrics'):k('직접 쓰기','Write them')}</button>`}
      ${a.active?html`<button class="working" @click=${()=>void a.cancel().catch(s.fail)}><span>${k('쓰는 중…','Writing…')}</span> ${k('멈추기','Stop')}</button>`:
        written||choosing?html`<button data-cm-action="choose-lyrics" aria-expanded=${this.open} @click=${()=>this.open?this.close():this.show()}>${choosing?k('가사 고르기','Choose lyrics'):k('가사 다듬기','Refine')}</button>`:
        html`<button class="next" data-write="draft" ?disabled=${closed||a.ready&&!a.canDraft} @click=${this.write}>${k('가사 맡기기','Have them written')}</button>`}</span>`;
  }
  pane(){return html`<div class="fold" ?data-open=${this.open}><div>${keyed(this.host.s.work,this.lyrics())}</div></div>`}
  private lyrics(){
    const {s}=this.host,a=s.writing,run=a.run,own=s.draft.lyrics.trim(),past=a.runs.filter(row=>row.kind!=='ideas'),closed=!a.canStart;
    const say=(e:KeyboardEvent)=>{
      const words=a.record.direction.trim();
      if(e.key!=='Enter'||e.isComposing||!words||closed)return;
      a.record.direction='';void a.start(own?'refine':'draft',undefined,words);
    };
    return html`<section class="tray" data-lyrics><header><strong>${run?.candidates?.length?k('가사 고르기','Choose lyrics'):own?k('가사 다듬기','Refine the lyrics'):k('가사 맡기기','Have the lyrics written')}</strong>
        <small>${run?a.credit(run):a.writerName}</small>
        ${past.length>1?html`<select aria-label=${tr('aiHistory')} @change=${(e:Event)=>a.history((e.target as HTMLSelectElement).value).catch(s.fail)}>
          ${past.map(row=>html`<option value=${row.id} ?selected=${row.id===run?.id}>${row.kind==='refine'?k('다듬은 가사','Refined'):k('새 가사','New lyrics')} · ${tr('aiStatus_'+row.status)} · ${musicWhen(row.createdAt,st)}</option>`)}</select>`:nothing}<i></i>
        ${a.active||a.pending?html`<span role="status">${a.progress}</span>${a.active?html`<button @click=${()=>void a.cancel().catch(s.fail)}>${k('멈추기','Stop')}</button>`:nothing}`:
          a.asked&&!a.ready?html`<button @click=${this.setUp}>${localAiLabel()}</button>`:
          html`<button data-write="again" ?disabled=${closed||!a.canDraft&&!a.record.direction.trim()} @click=${()=>{const words=a.record.direction;a.record.direction='';void a.start('draft',undefined,words)}}>${run?k('다시 받기','Write others'):k('새로 받기','Write new ones')}</button>`}
        <button class="shut" aria-label=${k('닫기','Close')} @click=${this.close}>×</button></header>
      <input class="say" data-direction maxlength="2000" aria-label=${k('고칠 점','What to change')} placeholder=${own?k('고칠 점을 적고 Enter. 예: 후렴을 더 밝게','What to change, then Enter: a brighter chorus'):k('바라는 점을 적고 Enter','What you have in mind, then Enter')}
        .value=${live(a.record.direction)} ?disabled=${a.executing} @input=${(e:Event)=>{a.record.direction=(e.target as HTMLInputElement).value;s.save(true)}} @keydown=${say}>
      <div class="tips">${run?.candidates?.map((c,i)=>a.usable(c)?html`<article style="--n:${i}"><button aria-pressed=${!!own&&c.lyrics?.trim()===own} ?disabled=${s.executing||a.pending} title=${c.lyrics||''} @click=${()=>{
            if(a.touched&&!confirm(k('지금 가사를 이 가사로 바꿀까요?','Replace your lyrics with these?')))return;
            if(a.apply(c,true))this.host.toNotebook(true);
          }}><b>${c.title}</b><span>${c.summary}</span><q>${sungLines(c.lyrics)[0]}</q></button></article>`:c.error?html`<article><p role="status">${c.error}</p></article>`:nothing)}</div>
    </section>`;
  }
  /** What the writer has to say when it could not answer. */
  get trouble(){
    const a=this.host.s.writing,failed=this.open&&a.run?.status==='failed'?a.run.error:'';
    return a.error||a.limit||(a.foreign?k('다른 작업에서 가사를 쓰고 있어요. 끝나면 쓸 수 있어요.','Lyrics are being written for another work. Wait for it to finish.'):'')||
      (a.record.uncertain&&!a.pending?k('작사 요청이 접수됐는지 확인하고 있어요. 계속 이러면 다시 확인을 눌러 주세요.','Checking whether the writing request arrived. If this stays, press Check again.'):'')||
      (typeof failed==='string'?failed:failed?.message)||'';
  }
}
