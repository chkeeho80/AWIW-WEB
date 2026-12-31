import {html,nothing} from 'lit';
import '../../parts/dialog/dialog.ts';
import {koEn as tr} from '../../../shared/i18n.js';
import {captionBreak,captionRoom,firstCaptions,lyricRows} from '../../../shared/caption-looks.js';
import {videoEditCaptionSrt} from '../../../shared/edit-video-state.js';
import {setSrt} from './rows.js';

/** Captions from the words of a song: the app listens and puts each line where it is sung. */
export class LyricsWindow {
  open=false;sung='';shown='';error='';which='film';said='';
  constructor(view){this.v=view}
  get w(){return this.v.w}
  /** The sounds of this film with a voice in them, by where their words may be found. */
  get sounds(){
    const w=this.w,{sound}=w.draft;
    return [...w.work.source.hasAudio?['film']:[],...sound?['added']:[]];
  }
  show(){
    const w=this.w,{sounds}=this;
    if(this.owner!==w.owner)Object.assign(this,{owner:w.owner,sung:'',shown:''});
    if(!sounds.includes(this.which)||w.draft.audio.muted&&w.draft.sound)this.which=sounds.at(-1);
    this.error='';this.open=true;this.v.stage.media?.pause();w.paint();
    void this.known();
  }
  source(){const {sound}=this.w.draft;return this.which==='added'&&sound?{id:sound.sourceId,by:sound.at-sound.start}:{id:this.w.work.sourceId,by:0}}
  /** A song from the library brings the words it was made with. */
  async known(){
    const {owner}=this,{id}=this.source();
    if(this.sung.trim())return;
    const words=await this.w.api.lyrics(id,undefined,owner.signal).then(row=>row.sung,()=>'');
    if(this.owner===owner&&this.source().id===id&&!this.sung.trim()&&words){this.sung=lyricRows(words).join('\n');this.w.paint()}
  }
  close(){this.busy?.abort();this.busy=null;this.open=false;this.w.paint()}
  async find(){
    const w=this.w,{owner,sung,shown}=this,{id,by}=this.source(),rows=lyricRows(sung).length,said=lyricRows(shown).length;
    this.error=!rows?tr('노래에서 부르는 말을 적어 주세요.','Write the words that are sung.'):
      said&&said!==rows?tr(`부르는 말은 ${rows}줄인데 화면에 쓸 말은 ${said}줄이에요. 줄 수를 맞춰 주세요.`,`${rows} lines are sung but ${said} are to be shown. They need as many lines.`):'';
    if(this.error)return w.paint();
    const busy=this.busy=new AbortController();w.paint();
    try{
      const found=await w.api.lyrics(id,{sung,shown},AbortSignal.any([busy.signal,owner.signal]));
      if(!w.owns(owner)||this.busy!==busy)return;
      const {output}=this.v.stage,{duration}=w.work.source,subs=w.draft.subtitles,room=captionRoom(subs.srt?subs:firstCaptions(subs,output),output.width);
      const cues=found.lines.map(line=>({start:Math.max(0,line.start+by),end:Math.min(duration,line.end+by),text:captionBreak(line.text,room)})).filter(cue=>cue.end-cue.start>.1);
      if(!cues.length)throw Error(tr('이 영상이 나오는 동안에는 그 줄들이 불리지 않아요.','None of these lines is sung while this film runs.'));
      setSrt(w,videoEditCaptionSrt(cues));
      this.open=false;this.v.stage.seek(cues[0].start);
      const lost=rows-cues.length,rough=found.lines.filter(line=>line.about).length;
      w.ctx.toast?.(tr(`${cues.length}줄을 노래에 맞춰 넣었어요.`,`${cues.length} lines are placed where they are sung.`)+(lost?tr(` ${lost}줄은 노래에서 찾지 못했어요.`,` ${lost} could not be found.`):'')+
        (rough?tr(` ${rough}줄은 어림한 시간이라 한번 봐 주세요.`,` ${rough} are about right; please check them.`):''));
    }catch(error){if(this.busy===busy&&error.name!=='AbortError')this.error=error.message}
    finally{if(this.busy===busy)this.busy=null;w.paint()}
  }
  view(){
    const w=this.w,{busy,sounds}=this,cues=this.v.stage.cues.length;
    const field=(key,label,note,hint)=>html`<label><span>${label}${note?html`<small>${note}</small>`:nothing}</span>
      <textarea spellcheck="false" ?autofocus=${key==='sung'} maxlength="20000" placeholder=${hint} ?disabled=${!!busy} .value=${this[key]} @input=${e=>{this[key]=e.target.value;if(this.error){this.error='';w.paint()}}}></textarea></label>`;
    const ear=(key,label)=>html`<button type="button" aria-pressed=${this.which===key} ?disabled=${!!busy} @click=${()=>{this.which=key;w.paint();void this.known()}}>${label}</button>`;
    return html`<awiw-dialog class="lyrics" size="wide" ?open=${this.open} .busy=${!!busy} heading=${tr('노래 가사로 넣기','Captions from the lyrics')} close-label=${tr('닫기','Close')} @awiw-close=${e=>{e.stopPropagation();this.close()}}>
      ${this.open?html`<p>${tr('노래를 듣고 줄마다 부르는 때를 찾아서 자막을 놓아요.','The app listens to the song and puts each line where it is sung.')}${cues?' '+tr(`지금 있는 자막 ${cues}개는 새 자막으로 바뀌어요.`,`The ${cues} captions there now are replaced.`):''}</p>
      ${sounds.length>1?html`<div class="ear">${ear('film',tr('영상 소리에서 듣기','Listen to the video'))}${ear('added',tr('넣은 소리에서 듣기','Listen to the added sound'))}</div>`:nothing}
      <div class="two">${field('sung',tr('노래에서 부르는 말','What is sung'),'',tr('한 줄이 자막 하나가 돼요','Each line becomes one caption'))}
        ${field('shown',tr('화면에 쓸 말','What is shown'),tr('비우면 부르는 말 그대로','Empty: the same words'),tr('번역을 넣을 때 같은 줄 수로 적어 주세요','For a translation, with as many lines'))}</div>
      <div class="end"><span role="status" ?data-error=${!!this.error}>${this.error||(busy?tr('노래를 듣고 있어요. 1분쯤 걸릴 수 있어요.','Listening to the song. This can take a minute.'):'')}</span>
        <button type="button" class="go" ?disabled=${!!busy} @click=${()=>this.find()}>${busy?tr('듣는 중','Listening'):tr('시간 맞춰 넣기','Place them in time')}</button></div>`:nothing}</awiw-dialog>`;
  }
}
