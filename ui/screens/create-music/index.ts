import {ModelPicker} from '../../parts/create/model-picker.ts';
import {chooseAudio} from '../../data/audio-assets.ts';
import '../../parts/create/comfy-off.ts';
import {engineDown} from '../../../shared/comfy-engine.js';
import {workGestures} from '../../data/creation-context.ts';
import {html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {AudioCreationScreen} from '../../parts/create/audio-screen.ts';
import {keyed} from 'lit/directives/keyed.js';
import {base,motionReduced} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {createStyles,stageIcon,tiltStage} from '../../parts/create/stage.ts';
import {stageText as st} from '../../parts/create/settings-deck.ts';
import {boxStyles,followLight} from '../../parts/create/composer-box.ts';
import {ComposerRest,restStyles} from '../../parts/create/composer-rest.ts';
import {sentenceStyles} from '../../parts/create/sentence.ts';
import {settingsRowStyles} from '../../parts/create/settings-rows.ts';
import {trayStyles} from '../../parts/create/tray.ts';
import {fitDials,wordDialStyles} from '../../parts/create/word-dial.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {railResult,railStyles} from '../../parts/create/recent.ts';
import {audioWaveform,waveStyles} from '../../parts/create/waveform.ts';
import {createCreationSession,mountCreationScreen} from '../../../shared/creation-session.js';
import {workText} from '../../../shared/creation-text.js';
import {describeSavedWork} from '../../../shared/composer-work-summary.js';
import {musicText as tr,musicClock,musicSongTitle,musicWhen,musicSections,musicNowLine,musicFile} from '../../../shared/music-authoring.js';
import {mountMusicLyricsEditor} from '../../../shared/music-lyrics-editor.js';
import {musicRecipeName} from '../../../shared/music-engine-drafts.js';
import {koEn as k} from '../../../shared/i18n.js';
import {preparingWords,sentWords} from '../../parts/create/sent-words.ts';
import {workForResult} from '../../data/creation-jobs.ts';
import {MusicSession,storageKey,type MusicContext,type MusicWork,type Incoming} from '../../data/create-music.ts';
import {musicSettings,chips} from './settings.ts';
import {notebook} from './notebook.ts';
import {SongPlan} from './plan.ts';
import {MusicWords} from './words.ts';
import {musicStylesheet} from './styles.ts';

type Rail=MusicSession['jobs'][number];
// A take's mark: five bars whose heights come from its id.
function musicBars(id:string){
  let hash=2166136261;for(const char of id)hash=Math.imul(hash^char.charCodeAt(0),16777619);
  const rows=Array.from({length:5},()=>{hash=Math.imul(hash^hash>>>13,2654435761);return .3+(hash>>>0)%71/100});
  const top=Math.max(...rows);return rows.map(value=>value/top);
}
function jobStatus(job:Rail){
  const p=job.progress,node=p?.node;
  const stage=job.stage?.id||(typeof p?.stage==='string'?p.stage:p?.stage?.kind||p?.stage?.id);
  const title=stage&&['queued','loading','planning','music-tokens','encoding','preparing-sampling','sampling','decoding','saving','preparing','running'].includes(stage)
    ?tr('stage_'+stage):tr(job.status);
  const name=node?.label||p?.currentNode?.title||p?.nodeTitle||p?.nodeName;
  const steps=node?.max&&node.value!=null?tr('stepCount',{value:node.value,max:node.max}):'';
  const start=Date.parse(job.startedAt||job.createdAt||'');
  const elapsed=Number.isFinite(start)&&['running','queued'].includes(job.status)?musicClock((Date.now()-start)/1000):'';
  return [title,elapsed,name?tr('runningNode',{node:name}):'',steps].filter(Boolean).join(' · ');
}
function recorded(job:Rail,other=false){
  const duration=musicFile(job)?.duration;
  return [other&&job.settings?musicRecipeName(job.settings.recipeId):'',duration?musicClock(duration):'',musicWhen(job.createdAt,st)].filter(Boolean).join(' · ')||tr(job.status);
}
const icons={
  play:'M7 4v16l13-8z',pause:'M8 5v14M16 5v14'
};
const icon=(name:keyof typeof icons)=>html`<svg width="20" height="20" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d=${icons[name]} /></svg>`;
const busy=(job?:Rail)=>!!job&&['queued','pending','running'].includes(job.status);

class CreateMusic extends AudioCreationScreen<MusicSession> {
  protected readonly storageKey=storageKey;
  static styles=[base,controls,createStyles,settingsRowStyles,workStyles,waveStyles,railStyles,restStyles,boxStyles,wordDialStyles,sentenceStyles,trayStyles,musicStylesheet];
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('music',row));
  private editor?:ReturnType<typeof mountMusicLyricsEditor>;
  private models=new ModelPicker(()=>this.requestUpdate());
  private result?:ReturnType<typeof audioWaveform>;
  private source?:ReturnType<typeof audioWaveform>;
  private rest=new ComposerRest(()=>this.requestUpdate());
  private plan!:SongPlan;
  private words!:MusicWords;
  /** The lyrics are open in place of the record. */
  private writing=false;
  /** The record and what the next song is about, though a take is there to hear. */
  private planning=false;
  /** The list of stories, though one is chosen. */
  private shelf=false;
  private playing=false;
  private playingAudio?:HTMLAudioElement;
  private get lyrics(){return this.root.querySelector<HTMLTextAreaElement>('[data-cm-field=lyrics]')!}
  private get job(){return this.s.peek||this.s.selected}
  async start(ctx:MusicContext,restoreCurrent=false){
    const initial:Partial<MusicWork>=this.startAudio(ctx.storage);
    const paint=()=>this.requestUpdate(),s=this.s=new MusicSession(ctx,initial,paint,this.save);
    const lyrics=()=>this.notebook(true);
    this.plan=new SongPlan({s,repaint:paint,toNotebook:lyrics,write:()=>this.words.write(),setUp:()=>void this.words.setUp(),
      openShelf:()=>this.stories(),leaveShelf:()=>{this.shelf=false;this.requestUpdate()}});
    this.words=new MusicWords({s,repaint:paint,opened:()=>{this.deck.open=false;this.rest.wake()},notebook:()=>this.writing,toNotebook:on=>this.notebook(on),openShelf:()=>this.stories()});
    const opts={kind:'music',storage:ctx.storage,store:ctx.workStore,controls:ctx.workControls,toast:ctx.toast,paint,
      ...workGestures(ctx,()=>s.work,{show:this.menu.showOffer,prepare:(field,value)=>s.prepareSetting(field,value)}),
      hasLegacyWork:!!initial.draft,
      deferEmptyWork:true,saveSettingsOnlyDraft:false,
      hasAuthoredContent:(v:MusicWork)=>!!(v.draft?.lyrics?.trim()||v.materials?.theme?.trim()||v.materials?.keyphrase?.trim()||v.generationUncertain||v.writingAi?.uncertain||v.jobIds?.length||v.draft?.sourceAssetId||v.writingAi?.runIds?.length),
      getSnapshot:()=>s.work,createSnapshot:()=>s.fresh(),duplicateSnapshot:(v:MusicWork)=>s.duplicate(v),
      applySnapshot:(v:MusicWork)=>{
        this.clear();this.toStage();this.plan.clear();this.words.open=false;this.recentRail.fold();this.deck.open=false;this.rest.settle(this.root);
        s.install(v);if(this.started)return this.refresh();
      },
      isBusy:()=>this.started&&this.session.hasCurrent()&&(s.busy||s.writing.busy||s.loading&&s.work.jobIds.length>0),
      onLastClose:()=>this.session.createWork({transient:true})};
    this.session=createCreationSession(opts);
    this.root.addEventListener('play',e=>this.play(e),{capture:true,signal:this.lifetime.signal});
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;
      if(e.key!=='Escape'||e.isComposing||this.root.querySelector('dialog[open],:popover-open'))return;
      if(this.words.close())return;
      if(this.deck.open)this.deck.close();
      else if(this.writing||this.shelf||this.planning){this.toStage();this.requestUpdate()}
      else if(s.peek)void s.inspect('');
    },{signal:this.lifetime.signal});
    await mountCreationScreen(this.session,this.root,restoreCurrent,this.lifetime.signal);
    if(!this.isConnected)return;
    this.started=true;ctx.watch?.(()=>{if(!s.busy)void s.refresh()},this.lifetime.signal);
    await this.refresh();await this.updateComplete;
  }
  private async refresh(){
    await Promise.all([this.s.refresh(),this.s.writing.refresh()]);
  }
  private pause(){
    for(const audio of this.root.querySelectorAll('audio'))audio.pause();
    this.playing=false;
  }
  protected clear(){
    this.pause();this.editor?.dispose();this.editor=undefined;
    this.result?.dispose();this.result=undefined;this.source?.dispose();this.source=undefined;
    this.root.querySelector<HTMLDialogElement>('[data-pick]')?.close();
  }
  async openAsset(value:Incoming){
    const s=this.s;
    if(!this.started||!this.isConnected||!value?.settings||this.session.blocked()||!s.reuse(value))return false;
    s.ctx.workControls.fresh();this.pause();this.toStage();await s.refresh();return true;
  }
  private toStage(){this.writing=this.planning=this.shelf=false}
  private notebook(open:boolean){
    this.pause();this.writing=open;this.deck.open=false;this.rest.wake();this.requestUpdate();
    if(open)void this.updateComplete.then(()=>this.lyrics?.focus({preventScroll:true}));
  }
  private stories(){
    this.pause();this.writing=false;this.planning=this.shelf=true;this.deck.open=false;this.words.open=false;this.rest.wake();this.requestUpdate();
  }
  private section(name:string){
    const field=this.lyrics,start=field.selectionStart,end=field.selectionEnd,before=field.value.slice(0,start);
    const insert=(before&&!before.endsWith('\n\n')?before.endsWith('\n')?'\n':'\n\n':'')+'['+name+']\n';
    if(this.s.sending||field.value.length-(end-start)+insert.length>field.maxLength)return;
    field.setRangeText(insert,start,end,'end');this.editor?.pen();this.s.draft.lyrics=field.value;this.s.change();
    field.focus({preventScroll:true});
  }
  protected willUpdate(){
    // The settings and the lyrics unfold in the same place: what was opened last stays.
    if(this.deck?.open&&this.words?.open)this.words.open=false;
  }
  protected updated(){
    fitDials(this.root);
    const s=this.s;if(!s||!this.isConnected||!this.started)return;
    if(this.playingAudio&&!this.playingAudio.isConnected){
      this.playingAudio.pause();this.playingAudio=undefined;
      if(this.playing){this.playing=false;this.requestUpdate()}
    }
    if(!this.editor&&this.lyrics){
      const options={textarea:this.lyrics,highlight:this.root.querySelector<HTMLElement>('.ink'),notebook:this.root.querySelector<HTMLElement>('.paper'),
        isMotionReduced:motionReduced,storage:s.ctx.storage,signal:s.signal};
      this.editor=mountMusicLyricsEditor(options);
    }
    this.editor?.sync();
    this.source??=audioWaveform(this.root,'source',s.waveform,tr,range=>{
      if(!s.editing||!s.source||s.sending)return;
      s.draft.repaintingStart=range.start;s.draft.repaintingEnd=range.end;s.change();
    });
    this.source.update({assetId:s.editing?s.source?.assetId:'',revision:s.source?.revision,audio:this.root.querySelector('audio[data-source]'),
      sourceDuration:s.source?.duration,totalDuration:s.draft.maxDuration,range:{start:s.draft.repaintingStart,end:s.draft.repaintingEnd},editable:!s.sending&&!s.sourceLoading});
    const job=this.job,file=musicFile(job),reg=job?.assetRegistrations?.[job.files?.indexOf(file)??-1];
    this.result??=audioWaveform(this.root,'result',s.waveform,tr);
    this.result.update({assetId:reg?.status==='complete'?reg.assetId:'',revision:reg?.revision,audio:this.root.querySelector('audio[data-result]'),sourceDuration:file?.duration});
    if(!this.deck.open)this.root.querySelector<HTMLAudioElement>('audio[data-source]')?.pause();
  }
  private play(e:Event){
    for(const el of this.root.querySelectorAll('audio'))if(el!==e.target)el.pause();
    this.playingAudio=e.target as HTMLAudioElement;
    this.playing=this.playingAudio.hasAttribute('data-result');this.requestUpdate();
  }
  private now(e:Event){
    const a=e.currentTarget as HTMLAudioElement,label=this.root.querySelector('[data-line]');
    if(!label||!a.duration||!a.isConnected)return;
    const point=musicNowLine(musicSections(this.job?.settings?.lyrics),a.currentTime/a.duration,st);
    const section=label.querySelector('b')!,line=label.querySelector('span')!;
    section.textContent=point.line?point.label:point.label?'— '+point.label+' —':'';
    if(line.textContent!==point.line){
      line.textContent=point.line;
      if(!motionReduced())line.animate([{opacity:0,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:240});
    }
    const at=a.currentTime/a.duration;
    for(const mark of this.root.querySelectorAll<HTMLElement>('[data-start]')){
      mark.toggleAttribute('data-current',at>=Number(mark.dataset.start)&&at<Number(mark.dataset.end));
    }
  }
  private player(job:Rail){
    const s=this.s,f=musicFile(job),d=job.settings;
    const registration=f?job.assetRegistrations?.[job.files?.indexOf(f)??-1]:undefined;
    const sections=musicSections(d?.lyrics);
    const control=this.playing?'pause':'play';
    return html`<article class="player">
      <h2>${musicSongTitle(d)||job.name||tr('result')}</h2><p>${d?.style}</p>
      ${f?html`<small>${recorded(job,true)}</small>
        ${sections.length?html`<div class="marks" title=${st('sectionsEstimate')}>
          ${sections.map(section=>html`<span title=${section.name} data-start=${section.start} data-end=${section.end}
            style=${'left:'+section.start*100+'%;width:'+(section.end-section.start)*100+'%'}>${section.name||'♪'}</span>`)}
        </div>`:nothing}
        <div data-wave="result"></div>
        <div class="transport">
          <button data-cm-play aria-label=${st(control)} @click=${async()=>{
            const audio=this.root.querySelector<HTMLAudioElement>('audio[data-result]');
            if(!audio)return;
            if(!audio.paused){audio.pause();return}
            try{await audio.play()}catch{if(audio.isConnected&&!audio.error)s.ctx.toast(tr('playbackError'))}
          }}>${icon(control)}</button>
          <div data-line title=${st('sectionsEstimate')}><b>${sections.length?'— '+st('intro')+' —':''}</b><span></span></div>
          <input type="range" min="0" max="1" step=".01" value="1" aria-label=${k('음량','Volume')}
            @input=${(e:Event)=>{const player=this.root.querySelector<HTMLAudioElement>('audio[data-result]');if(player)player.volume=(e.target as HTMLInputElement).valueAsNumber}}>
        </div>
        <audio data-result aria-label=${tr('result')} preload="metadata" src=${f.url} @timeupdate=${this.now}
          @error=${(e:Event)=>{if((e.target as HTMLElement).isConnected)s.ctx.toast(tr('playbackError'))}}
          @pause=${(e:Event)=>{if((e.target as HTMLElement).isConnected){this.playing=false;this.requestUpdate()}}}></audio>
        `:html`<p role="status">${jobStatus(job)}</p>
        ${Number.isFinite(job.progress?.percent)?html`<progress max="100" value=${job.progress!.percent}></progress>`:nothing}`}
      ${job.error||registration?.status==='failed'?html`<p role="alert">${job.error||tr('assetNotLinked',{error:registration?.error||''})}</p>`:nothing}
      ${s.peek?html`<div class="actions"><button @click=${()=>s.inspect('')}>${st('peekClose')}</button>
        ${d?html`<button @click=${()=>this.openAsset({settings:d})}>${st('peekTake')}</button>`:nothing}</div>`:nothing}
      ${d?html`<details><summary>${tr('recordSettings')}</summary>
        <p>${tr('recordSettingsHelp')}</p>
        <dl>
          <dt>${tr('musicEngine')}</dt><dd>${musicRecipeName(d.recipeId)} · ${d.checkpoint||'—'}</dd>
          <dt>${tr('seed')} / ${tr('steps')}</dt><dd>${d.seed??'—'} / ${d.steps??'—'}</dd>
          <dt>${tr(d.recipeId==='ace-step-1.5'?'durationAce':'duration')}</dt><dd>${d.maxDuration??'—'}</dd>
          ${d.recipeId==='ace-step-1.5'?html`<dt>BPM / ${tr('ace_language')}</dt><dd>${d.bpm} / ${d.language}</dd>
            <dt>${tr('ace_keyscale')} / ${tr('ace_timesignature')}</dt><dd>${d.keyscale||'—'} / ${d.timesignature||'—'}</dd>`:nothing}
          <dt>${tr('style')}</dt><dd>${d.style}${sentWords(d,d.style)}</dd>
          ${d.folder?html`<dt>${tr('folder')}</dt><dd>${d.folder}</dd>`:nothing}
        </dl>${d.taskType==='repaint'?html`<p>${tr('taskRepaint')} · ${d.sourceAssetId} · ${d.repaintingStart} – ${d.repaintingEnd}s</p>`:nothing}
        <p>${d.lyrics||tr('instrumentalRecord')}</p></details>`:nothing}
    </article>`;
  }

  /** What can be done with the chosen take, as one column of icons on the right. */
  private actions(job?:Rail){
    const s=this.s,f=job&&musicFile(job),d=job?.settings;
    const act=(name:string,label:string,run:()=>unknown)=>html`<button title=${label} aria-label=${label} ?disabled=${s.busy} @click=${run}>${stageIcon(name)}</button>`;
    return html`<aside class="beside-take">
      <button title=${k('음악 자산 열기','Open music in the Library')} aria-label=${k('음악 자산 열기','Open music in the Library')} @click=${()=>s.ctx.navigate?.('assets','music')}>${stageIcon('folder-open')}</button>
      ${!job||s.peek?nothing:html`<hr>
        ${f?html`<a title=${tr('download')} aria-label=${tr('download')} download=${f.filename} href=${f.url}>${stageIcon('download')}</a>
          ${act('folder',tr('showAsset'),()=>s.asset().catch(s.fail))}
          ${d?.recipeId==='ace-step-1.5'?act('pencil',tr('editAudio'),()=>s.asset(true).then(()=>{if(this.isConnected&&s.editing)return this.deck.show('repaint')}).catch(s.fail)):nothing}`:nothing}
        ${d?act('copy-check',tr('reuse'),()=>this.openAsset({settings:d})):nothing}
        ${s.ctx.openWorkflow&&(job.graph||job.prompt)?act('workflow',tr('workflow'),()=>s.ctx.openWorkflow!({name:job.name||tr('title'),
          environmentId:s.owner(job.promptId),workflow:job.graph||job.prompt,format:job.graph?'comfy-ui':'comfy-api'})):nothing}`}
    </aside>`;
  }

  private async recent(id:string){
    if(this.session.blocked())return;
    const s=this.s;
    const owner=workForResult(this.session.list(''),id,s.work.environmentId);
    if(!owner)return s.inspect(id);
    if(!await this.session.openWork(owner.id)||!this.isConnected||this.session.getActiveId()!==owner.id)return;
    this.toStage();await s.choose(id);
  }
  private async locate(field:string){
    if(!field)return this.refresh();
    if(field==='lyrics')return this.notebook(true);
    await this.deck.show();
    const target=this.root.querySelector<HTMLElement>(field==='source'?'[data-cm-action=pick-source]':':is([data-cm-field="'+field+'"],[data-ci-field="'+field+'"])');
    const details=target?.closest('details');if(details)details.open=true;
    target?.focus();
  }
  private history(){
    const s=this.s;
    const row=(item:Rail,other=false)=>{
      const name=other?musicSongTitle(item.settings)||item.name||tr('record'):st('take',{number:s.work.jobIds.indexOf(item.promptId)+1})+' · '+musicRecipeName(item.settings?.recipeId);
      return {id:item.promptId,title:name,name,detail:musicFile(item)?recorded(item,other):tr(item.status),pressed:this.job?.promptId===item.promptId,disabled:other&&s.busy,
        open:()=>{this.pause();this.toStage();void (other?this.recent(item.promptId):s.choose(item.promptId)).catch(s.fail)},
        art:html`<i class="mark" ?data-busy=${busy(item)}>${musicBars(item.promptId).map(h=>html`<i style=${'height:'+h*18+'px'}></i>`)}</i>`};
    };
    return html`<aside class="rail" aria-label=${tr('history')}>
      ${s.jobs.length?html`<p class="rail-title">${tr('history')}</p>`:nothing}${s.jobs.map(item=>railResult(row(item)))}
      ${this.recentRail.view(s.others.map(item=>row(item,true)))}
    </aside>`;
  }
  private async pick(){
    const s=this.s;
    try{
      const sound=await chooseAudio(s,{assetsTitle:tr('chooseSource'),search:tr('searchSource'),choose:tr('useSource'),empty:tr('sourceEmpty'),loading:tr('sourceLoading')});
      if(sound&&s===this.s)await s.resolve(sound.id,true);
    }catch(e){s.fail(e)}
  }
  private async submit(){
    const invalid=this.root.querySelector<HTMLInputElement>('.settings-pane input:invalid');
    if(invalid){await this.deck.show();invalid.closest('details')?.setAttribute('open','');invalid.reportValidity();return}
    const s=this.s,work=s.work,before=work.selectedJobId;
    this.words.open=this.deck.open=false;this.toStage();this.plan.clear();this.rest.settle(this.root);
    await s.generate();
    if(work===s.work&&before!==work.selectedJobId){this.toStage();this.requestUpdate()}
  }
  private stage(){
    const s=this.s,job=this.job,listing=this.shelf||!s.work.materials.theme.trim()&&!s.draft.lyrics.trim();
    const making=!this.planning&&!s.peek&&(s.sending||busy(job)),label=musicRecipeName((this.planning?undefined:job?.settings?.recipeId)||s.draft.recipeId);
    if(!making&&job&&!this.planning)return html`<div class="album" data-take>${keyed(job.promptId,this.player(job))}</div>`;
    // A work with takes says nothing until they are read. It is not an empty one.
    if(!making&&!this.planning&&s.loading&&s.work.jobIds.length)return nothing;
    return html`<div class="album">${this.plan.record(label,!making&&listing)}${making?this.plan.making(s.translating?preparingWords():s.sending||!job?tr('submitting'):jobStatus(job),s.sending?undefined:job?.progress?.percent):this.plan.beside(listing)}</div>`;
  }
  /** What stands in the way, said under the words. That the lyrics are still missing is said by the stage. */
  private notice(prep:{title?:string;detail?:string}|null|undefined,quiet:boolean){
    const s=this.s,a=s.writing,wrong=s.error||s.historyError||s.sourceError||this.words.trouble||(s.storageError?tr('storageError'):'')||[prep?.title,prep?.detail].filter(Boolean).join(' · ');
    const field=wrong?'':s.requirement?.field||'';
    const say=wrong||(quiet||s.loading||s.busy||field==='lyrics'||field==='style'&&!s.draft.lyrics.trim()?'':field==='style'?k('어떤 느낌의 노래인지 정해 주세요. 문장의 첫 말을 돌리면 돼요.','Say how it sounds: turn the first words of the sentence.'):s.reason);
    const launcher=!s.recipe?.ready&&!quiet,again=!!a.error||a.foreign||a.record.uncertain&&!a.pending;
    return say||launcher||s.work.generationUncertain&&!s.sending?html`<div class="notice" role="status"><span title=${say}>${say}</span>
      ${say&&field==='style'?html`<button data-cm-action="mix" @click=${()=>s.mix()}>${k('알아서 고르기','Choose for me')}</button>`:say&&field?html`<button @click=${()=>this.locate(field)}>${k('고치러 가기','Go and set it')}</button>`:nothing}
      ${again?html`<button @click=${()=>void a.refresh(true)}>${k('다시 확인','Check again')}</button>`:nothing}
      ${s.work.generationUncertain&&!s.sending?html`<button ?disabled=${s.loading} @click=${()=>s.reconnect()}>${tr('reconnect')}</button>`:nothing}
      ${launcher?html`<button @click=${()=>s.ctx.navigate?.('comfy','launcher?returnTo=composer%2Fmusic')}>${tr('launcher')}</button>`:nothing}</div>`:nothing;
  }
  private dock(){
    const s=this.s,w=s.work,quiet=!s.asked||engineDown(w.environmentId),prep=!quiet&&!s.environments.length?s.ctx.preparation?.(s.builtin):null;
    const unavailable=!this.started||!this.session.hasCurrent(),made=!!this.job;
    const resting=this.rest.resting((made||s.sending)&&!this.planning&&!this.writing&&!this.deck.open&&!this.words.open);
    return html`<section class="dock" data-sf-composer @pointermove=${followLight} ?data-resting=${resting}>
      ${this.deck.fold(keyed(w,musicSettings(s,()=>this.pick(),this.models)))}${this.words.pane()}
      <div class="ask"><textarea data-work-writing data-cm-material="theme" rows="1" class="prompt" maxlength="2000" @focus=${this.rest.wake} aria-label=${k('노래 이야기','What the song is about')} ?readonly=${s.sending}
          placeholder=${k('어떤 이야기를 담을까요?','What is the song about?')} .value=${live(w.materials.theme)} @input=${(e:Event)=>s.note('theme',(e.target as HTMLTextAreaElement).value)}></textarea>
        ${s.running?html`<button class="stop" ?disabled=${s.canceling} @click=${()=>s.stop().catch(s.fail)}>${k('멈추기','Stop')}</button>`:
          html`<button class="run" data-cm-action="generate" title=${quiet?'':s.reason} ?disabled=${unavailable||this.session.transitioning()||!s.canGenerate} @click=${this.submit}>${s.sending?tr('submitting'):resting?k('한 번 더','One more'):k('만들기','Make it')}</button>`}</div>
      ${this.words.sentence()}
      ${this.notice(prep,quiet)}
      ${this.deck.line(chips(s,()=>this.notebook(true)),html`<button type="button" class="keep" ?disabled=${unavailable||this.session.blocked()} @click=${()=>this.session.save().catch(s.fail)}>${workText('save')}</button>`)}
    </section>`;
  }
  private fold=(e:Event)=>{
    if((e.target as Element).closest('button,a,input,textarea,summary,.paper'))return;
    if(this.deck.open)this.deck.close();this.words.close();this.rest.settle(this.root);
  };
  protected render(){
    const s=this.s;if(!s||!this.session)return nothing;
    if(!this.started)return html`<p role="status">${k('음악 작업을 불러오는 중…','Loading music work…')}</p>`;
    return html`<main data-tint=${!this.writing&&this.plan.tint||s.work.sound.preset}>
      ${this.menu.view(this.session,true,false,'music')}
      <section class="studio" @pointermove=${tiltStage} @pointerleave=${tiltStage} @click=${this.fold}>
        ${this.writing?nothing:html`${this.stage()}${this.history()}${this.actions(this.job)}`}
        ${notebook(s,this.writing,name=>this.section(name))}
      </section>
      ${this.dock()}
      <awiw-comfy-off .engine=${s.work.environmentId} .launcher=${()=>s.ctx.navigate?.('comfy','launcher?returnTo=composer%2Fmusic')}></awiw-comfy-off>
    </main>`;
  }
}

customElements.define('awiw-create-music',CreateMusic);
export function mount(host:HTMLElement,context:MusicContext,options:{restoreCurrent?:boolean}={}){
  const screen=new CreateMusic();host.replaceChildren(screen);
  const ready=screen.start(context,options.restoreCurrent);
  return {ready,unmount:()=>screen.remove(),openAsset:async(value:Incoming)=>{await ready;return screen.openAsset(value)}};
}
