import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {koEn as k} from '../../../shared/i18n.js';
import {VIDEO_CAMERAS} from '../../../shared/video-cameras.js';
import {wordDial} from '../../parts/create/word-dial.ts';
import {openLocalAi,localAiLabel} from '../../parts/local-ai/window.ts';
import type {VideoIdeas} from '../../data/video-ideas.ts';
import type {VideoSession} from '../../data/create-video.ts';
import type {VideoSettings} from './settings.ts';
import type {VideoMedia} from './media.ts';

type Pane=''|'pictures'|'ideas';
type Host={s:VideoSession;ideas:VideoIdeas;settings:VideoSettings;media:VideoMedia;repaint:()=>void;showSettings:()=>void;opened:()=>void};
const input=(e:Event)=>(e.target as HTMLInputElement).value;
/** What reads on after the person's words: how long, how the camera moves, with sound or not; and what unfolds from them. */
export class VideoWords{
  open:Pane='';
  // The last one stays while the box folds.
  private shown:Pane='';
  private sending=false;
  private fixing='';
  private host:Host;
  constructor(host:Host){this.host=host}
  clear(){this.open='';this.shown='';this.sending=false;this.fixing=''}
  close=()=>{if(!this.open)return false;this.open='';this.host.repaint();return true};
  toggle(pane:Pane){
    if(this.open===pane){this.close();return}
    this.open=this.shown=pane;this.host.opened();this.host.repaint();
    if(pane==='pictures')void this.host.media.open();
    if(pane==='ideas')void this.look().catch(this.host.s.fail);
  }
  /** Asking for ideas is the press itself: with something to go on and an AI that can answer, the first three are asked for at once. */
  private async look(){
    const {ideas,s}=this.host;
    await ideas.refresh();
    if(this.open==='ideas'&&!ideas.ideas.length&&!ideas.busy&&ideas.ready&&(s.draft.mode!=='text'||s.draft.prompt.trim()))await ideas.generate('ideas',ideas.row?.idea||'');
  }
  pane(){
    return html`<div class="fold" ?data-open=${!!this.open}><div>${this.shown==='pictures'?this.host.media.tray(this.close):this.shown==='ideas'?keyed(this.host.s.work,this.tips()):nothing}</div></div>`;
  }
  sentence(){
    const {s,settings}=this.host,d=s.draft,closed=!s.canEdit(),plan=s.plan;
    const {min,max}=settings.seconds(s),seconds=Array.from({length:Math.max(1,Math.floor(max)-Math.ceil(min)+1)},(_,i)=>Math.ceil(min)+i);
    const cameras=[...(plan?[]:['']),...Object.keys(VIDEO_CAMERAS)] as (keyof typeof VIDEO_CAMERAS|'')[];
    const turn=(id:string)=>{s.work.camera=id;s.changed()},now=Math.max(0,cameras.indexOf(s.camera as keyof typeof VIDEO_CAMERAS));
    const sound=s.recipe?.audioSupport?.available||d.generateAudio;
    return html`<div class="sentence">
      ${s.recipe?html`<span class="phrase">${wordDial({key:'seconds',label:k('길이','Length'),words:seconds.map(n=>k(n+'초',n===1?'1 second':n+' seconds')),open:false,disabled:closed,
        now:Math.min(seconds.length-1,Math.max(0,Math.round(d.frames/d.fps)-seconds[0])),turn:(to,e)=>settings.length(s,seconds[to],e),press:this.host.showSettings})}<span>${k(' 동안,',' long,')}</span></span>`:nothing}
      <span class="phrase"><span>${k('카메라는 ','camera ')}</span>${wordDial({key:'camera',label:k('카메라','Camera'),open:false,disabled:closed,now,
        words:cameras.map(id=>id?k(...VIDEO_CAMERAS[id].word as [string,string]):k('맡기고','up to the model')),turn:to=>turn(cameras[to]),press:()=>turn(cameras[(now+1)%cameras.length])})}${sound?html`<span>,</span>`:nothing}</span>
      ${sound?html`<span class="phrase">${wordDial({key:'sound',label:k('소리','Sound'),open:false,disabled:closed,now:d.generateAudio?0:1,
        words:[k('소리도 함께','with sound'),k('소리 없이','silent')],turn:(to,e)=>settings.sound(s,!to,e),press:()=>settings.sound(s,!d.generateAudio)})}</span>`:nothing}
      ${this.tools()}</div>`;
  }
  private tools(){
    const {s,ideas}=this.host,plan=s.plan,closed=!s.canEdit();
    return html`<span class="tools">
      ${plan?html`<button @click=${()=>{this.sending=!this.sending;this.host.repaint()}}>${this.sending?k('보낼 글 접기','Hide what is sent'):k('보낼 글 보기','See what is sent')}</button>`:html`
        ${ideas.canUndo&&!closed?html`<button @click=${()=>ideas.apply()}>${k('되돌리기','Undo')}</button>`:nothing}
        <button aria-expanded=${this.open==='ideas'} ?disabled=${closed} @click=${()=>this.toggle('ideas')}>${k('아이디어','Ideas')}</button>`}
      ${s.working&&!plan?html`<button class="working" @click=${()=>s.cancel()}><span>${k('푸는 중…','Splitting…')}</span> ${k('멈추기','Stop')}</button>`:
        plan?html`<button ?disabled=${closed||s.working} @click=${()=>s.gather()}>${k('한 문장으로','One sentence again')}</button>`:
        html`<button class="unfold" ?disabled=${closed||!s.draft.prompt.trim()} @click=${()=>void s.motion(s.words).catch(s.fail)}>${k('동작으로 풀기','Split into moves')}</button>`}</span>`;
  }
  /** The three moves on a line as long as the video; a light passes over it in the real time. */
  moves(){
    const {s}=this.host,plan=s.plan;
    if(!plan?.moves?.length)return nothing;
    const closed=s.working||!s.canEdit(),total=s.draft.frames/s.draft.fps,times=plan.times||[],n=(v:number)=>String(+v.toFixed(1));
    return html`<div class="beats" style=${`--secs:${total}s`} ?data-busy=${s.working}><div class="pass"></div>${plan.moves.map((move,i)=>{const [from,to]=times[i]||[i,i+1];
      return html`<div class="beat" style=${`--n:${i};flex:${to-from} 1 0`}><small>${n(from)}–${n(to)}${k('초',' s')}</small>
        <textarea rows="1" maxlength="600" aria-label=${k('동작 ','Move ')+(i+1)} title=${move.en} ?disabled=${closed} .value=${live(move.ko||move.en)}
          @keydown=${(e:KeyboardEvent)=>{if(e.isComposing)return;const field=e.target as HTMLTextAreaElement;
            if(e.key==='Escape'){field.value=move.ko||move.en;e.stopPropagation()}else if(e.key==='Enter'){e.preventDefault();field.blur()}}}
          @change=${(e:Event)=>void s.motion(input(e),i).catch(s.fail)}></textarea></div>`})}</div>
      ${this.sending?html`<p class="sent">${s.sent}</p>`:nothing}`;
  }
  private tips(){
    const {ideas:ai,s}=this.host,idea=ai.row?.idea||'',own=s.draft.prompt.trim();
    const take=(row:(typeof ai.ideas)[number])=>{
      if(ai.changed(row)&&!confirm(k('요청 뒤 내용이 바뀌었어요. 지금 글을 바꿀까요?','Replace the text changed since this request?')))return;
      ai.apply(row,true);this.close();
    };
    return html`<section class="tray" data-ideas><header><strong>${k('영상 아이디어','Video ideas')}</strong>
        ${ai.options.some(m=>ai.compatible(m))?html`<select aria-label="AI" ?disabled=${ai.busy} @change=${(e:Event)=>ai.select(input(e))}>
          ${ai.options.map(m=>html`<option value=${m.id} ?selected=${m.id===ai.selected} ?disabled=${!ai.compatible(m)}>${m.name||m.id}</option>`)}</select>`:nothing}
        ${s.draft.mode==='text'?nothing:html`<label class="switch soft"><input type="checkbox" role="switch" ?disabled=${ai.busy} .checked=${live(!!ai.row?.usePrompt)}
          @change=${(e:Event)=>ai.edit(idea,(e.target as HTMLInputElement).checked)}>${k('적은 글도 함께','Use my words too')}</label>`}<i></i>
        ${ai.foreign?html`<span>${k('다른 작업에서 AI를 쓰고 있어요','AI is in use by another work')}</span>`:ai.busy?html`<span>${k('떠올리는 중…','Thinking…')}</span><button @click=${()=>ai.cancel()}>${k('멈추기','Stop')}</button>`:
          ai.needsSetup?html`<button @click=${async()=>{
            const {signal}=s;
            try{await openLocalAi(signal);if(!signal.aborted)await ai.refresh()}catch(error){s.fail(error)}
          }}>${localAiLabel()}</button>`:html`
          <button ?disabled=${!ai.ready} @click=${()=>ai.generate('prompt',idea)}>${k('글 하나로 써 받기','Write it as one text')}</button>
          <button ?disabled=${!ai.ready} @click=${()=>ai.generate('ideas',idea)}>${ai.ideas.length?k('다시 받기','Three more'):k('세 가지 받기','Three ideas')}</button>`}
        <button class="shut" aria-label=${k('닫기','Close')} @click=${this.close}>×</button></header>
      <input class="say" maxlength="2000" aria-label=${k('바라는 점','What you have in mind')} placeholder=${k('바라는 점이 있으면 적어 주세요','Say what you have in mind, if anything')} .value=${live(idea)}
        ?disabled=${ai.busy} @input=${(e:Event)=>ai.edit(input(e),!!ai.row?.usePrompt)}>
      <div class="tips" ?data-busy=${ai.busy}>
        ${ai.recovered?html`<article><button @click=${()=>{ai.useRecovered();this.close()}}><b>${k('이전 제안','Earlier suggestion')}</b>${ai.recovered}</button></article>`:nothing}
        ${ai.ideas.map((row,i)=>keyed(row,html`<article style=${`--n:${i}`}><button title=${[row.prompt,...(row.beats||[]).map(b=>b.description)].join('\n')} ?disabled=${!s.canEdit()||ai.busy} @click=${()=>take(row)}><b>${row.title}</b><span>${row.summary||row.prompt}</span></button>
          <small>${ai.credit(row)} ${ai.revisable(row)&&ai.ready&&!ai.changed(row)?html`<button class="fix" ?disabled=${ai.busy} @click=${()=>{this.fixing=this.fixing===row.id?'':row.id;this.host.repaint()}}>${k('고쳐 받기','Ask for a change')}</button>`:nothing}</small>
          ${this.fixing===row.id?html`<input class="say" maxlength="2000" aria-label=${k('고칠 점','Change')} placeholder=${k('고칠 점을 적고 Enter','What to change, then Enter')} ?disabled=${ai.busy}
            @keydown=${(e:KeyboardEvent)=>{const words=input(e).trim();if(e.key==='Enter'&&!e.isComposing&&words){this.fixing='';void ai.generate('revision',words,row)}}}>`:nothing}</article>`))}
        ${ai.ideas.length||ai.busy||ai.recovered?nothing:html`<p>${ai.ready?s.draft.mode==='text'&&!own&&!idea?k('바라는 점이나 장면을 한 줄 적으면 세 가지로 풀어 줘요','Write a line above or in the box, and it becomes three ideas'):'':ai.error?'':k('쓸 수 있는 AI와 그림을 확인해 주세요','Check the available AI and the pictures')}</p>`}
      </div>
      ${ai.error?html`<p role="alert">${ai.error} <button @click=${()=>void ai.refresh().catch(s.fail)}>${k('다시 확인','Check again')}</button></p>`:nothing}</section>`;
  }
}
