import {ModelPicker,modelButtonStyles} from '../../parts/create/model-picker.ts';
import {chooseAudio} from '../../data/audio-assets.ts';
import '../../parts/create/comfy-off.ts';
import {engineDown} from '../../../shared/comfy-engine.js';
import {workGestures} from '../../data/creation-context.ts';
import {html,nothing} from 'lit';
import {AudioCreationScreen} from '../../parts/create/audio-screen.ts';
import {keyed} from 'lit/directives/keyed.js';
import {base,motionReduced} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {createStyles,stageIcon,tiltStage} from '../../parts/create/stage.ts';
import {deckStyles,readiness,stageText as st} from '../../parts/create/settings-deck.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {railResult,railStyles} from '../../parts/create/recent.ts';
import {audioWaveform,waveStyles} from '../../parts/create/waveform.ts';
import {createCreationSession,mountCreationScreen} from '../../../shared/creation-session.js';
import {describeSavedWork} from '../../../shared/composer-work-summary.js';
import {musicText as tr,musicClock,musicSongTitle,musicWhen,musicSections,musicNowLine,musicFile} from '../../../shared/music-authoring.js';
import {musicStyles,musicStyleName} from '../../../shared/music-writing-materials.js';
import {mountMusicLyricsEditor} from '../../../shared/music-lyrics-editor.js';
import {musicRecipeName} from '../../../shared/music-engine-drafts.js';
import {koEn as k} from '../../../shared/i18n.js';
import {workForResult} from '../../data/creation-jobs.ts';
import {MusicSession,storageKey,type MusicContext,type MusicWork,type Incoming} from '../../data/create-music.ts';
import {musicSettings,chips,note,shuffle} from './settings.ts';
import {Notebook} from './notebook.ts';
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
  play:'M7 4v16l13-8z',pause:'M8 5v14M16 5v14',
  listen:'M9 18V5l12-2v13M9 9l12-2M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0M21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  lyrics:'M3 21 16 8M6 18V11L14 3A5 5 0 0 1 21 10L13 18ZM11 13H18',
  shuffle:'M3 6h3c5 0 7 12 12 12h3l-3-3m0 6 3-3M3 18h3c2 0 3-2 4-3m4-6c1-2 2-3 4-3h3l-3-3m0 6 3-3',
  save:'M4 3h12l5 5v13H4zM8 3v6h8V3M8 21v-8h9v8'
};
const icon=(name:keyof typeof icons)=>html`<svg width="20" height="20" aria-hidden="true" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d=${icons[name]} /></svg>`;
const colors=['synth','ballad','rock','dream'];

class CreateMusic extends AudioCreationScreen<MusicSession> {
  protected readonly storageKey=storageKey;
  static styles=[base,controls,...modelButtonStyles,createStyles,deckStyles,workStyles,waveStyles,railStyles,musicStylesheet];
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('music',row));
  private editor?:ReturnType<typeof mountMusicLyricsEditor>;
  private models=new ModelPicker(()=>this.requestUpdate());
  private book=new Notebook();
  private result?:ReturnType<typeof audioWaveform>;
  private source?:ReturnType<typeof audioWaveform>;
  private face?:'listen'|'lyrics';
  private playing=false;
  private playingAudio?:HTMLAudioElement;
  private get lyrics(){return this.root.querySelector<HTMLTextAreaElement>('[data-cm-field=lyrics]')!}
  private get listening(){return (this.face||(this.s.jobs.length||!this.s.draft.lyrics.trim()?'listen':'lyrics'))==='listen'}
  private get job(){return this.s.peek||this.s.selected}
  async start(ctx:MusicContext,restoreCurrent=false){
    const initial:Partial<MusicWork>=this.startAudio(ctx.storage);
    const paint=()=>this.requestUpdate(),s=this.s=new MusicSession(ctx,initial,paint,this.save);
    const opts={kind:'music',storage:ctx.storage,store:ctx.workStore,controls:ctx.workControls,toast:ctx.toast,paint,
      ...workGestures(ctx,()=>s.work,{show:this.menu.showOffer,prepare:(field,value)=>s.prepareSetting(field,value)}),
      hasLegacyWork:!!initial.draft,
      deferEmptyWork:true,saveSettingsOnlyDraft:false,
      hasAuthoredContent:(v:MusicWork)=>!!(v.draft?.lyrics?.trim()||v.materials?.theme?.trim()||v.materials?.keyphrase?.trim()||v.generationUncertain||v.writingAi?.uncertain||v.jobIds?.length||v.draft?.sourceAssetId||v.writingAi?.runIds?.length),
      getSnapshot:()=>s.work,createSnapshot:()=>s.fresh(),duplicateSnapshot:(v:MusicWork)=>s.duplicate(v),
      applySnapshot:(v:MusicWork)=>{
        this.clear();this.face=undefined;this.recentRail.fold();this.deck.open=false;
        s.install(v);if(this.started)return this.refresh();
      },
      isBusy:()=>this.started&&this.session.hasCurrent()&&(s.busy||s.writing.busy||s.loading&&s.work.jobIds.length>0),
      onLastClose:()=>this.session.createWork({transient:true})};
    this.session=createCreationSession(opts);
    this.root.addEventListener('play',e=>this.play(e),{capture:true,signal:this.lifetime.signal});
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;
      if(e.key!=='Escape'||e.isComposing||this.root.querySelector('dialog[open],:popover-open'))return;
      if(this.deck.open)this.deck.close();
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
    s.ctx.workControls.fresh();this.pause();this.face=undefined;await s.refresh();return true;
  }
  private tab(face:'listen'|'lyrics'){
    this.pause();this.face=face;this.deck.open=false;this.requestUpdate();
    if(face==='lyrics')void this.updateComplete.then(()=>this.lyrics?.focus({preventScroll:true}));
  }
  private section(name:string){
    const field=this.lyrics,start=field.selectionStart,end=field.selectionEnd,before=field.value.slice(0,start);
    const insert=(before&&!before.endsWith('\n\n')?before.endsWith('\n')?'\n':'\n\n':'')+'['+name+']\n';
    if(this.s.sending||field.value.length-(end-start)+insert.length>field.maxLength)return;
    field.setRangeText(insert,start,end,'end');this.editor?.pen();this.s.draft.lyrics=field.value;this.s.change();
    field.focus({preventScroll:true});
  }
  protected updated(){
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
  private sound='';
  private record(){
    return html`<div class="turntable" data-lean data-tint=${this.sound||nothing} ?data-spinning=${!!this.s.running||this.s.sending} aria-hidden="true">
      <div class="vinyl"><i class="gleam"></i><i class="sheen"></i><div class="label">${musicRecipeName(this.job?.settings?.recipeId||this.s.draft.recipeId)}</div></div>
      <svg class="arm" viewBox="0 0 60 200"><circle cx="30" cy="13" r="12"/><circle cx="30" cy="13" r="5"/>
        <path d="M30 14L48 122Q50 136 39 162" fill="none" stroke="currentColor" stroke-width="3"/><rect x="29" y="160" width="17" height="27" rx="3" transform="rotate(20 37 164)"/></svg>
    </div>`;
  }
  private welcome(){
    const s=this.s,d=s.draft;
    return html`<div class="welcome"><h1>${st('songHelloTitle')}</h1><p>${st('songHelloHelp')}</p>
      ${(['lyrics','shuffle'] as const).map(key=>html`<button class="start" data-cm-action=${key==='lyrics'?'write':'random-song'}
        @click=${()=>{if(key==='shuffle')shuffle(s,'both');this.tab('lyrics')}}>
        ${icon(key)}<b>${st(key==='lyrics'?'songHelloLyrics':'songHelloIdea')}</b>
        <small>${st(key==='lyrics'?'songHelloLyricsHelp':'songHelloIdeaHelp')}</small></button>`)}
      <div class="ideas">${colors.map(id=>html`<button data-tint=${id} ?disabled=${s.work.styleLocked}
        aria-pressed=${s.work.sound.preset===id}
        @pointerenter=${()=>{this.sound=id;this.requestUpdate()}} @pointerleave=${()=>{this.sound='';this.requestUpdate()}} @click=${()=>s.preset(id)}>
        <i></i>${musicStyleName(musicStyles.find(item=>item.id===id))}</button>`)}</div>
      <footer>${[musicRecipeName(d.recipeId),readiness(s.asked?!!s.recipe?.ready:undefined,s.work.environmentId)].filter(Boolean).join(' · ')}　 ${st('upTo',{time:musicClock(d.maxDuration)})}</footer>
    </div>`;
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
          <dt>${tr('style')}</dt><dd>${d.style}</dd>
          ${d.folder?html`<dt>${tr('folder')}</dt><dd>${d.folder}</dd>`:nothing}
        </dl>${d.taskType==='repaint'?html`<p>${tr('taskRepaint')} · ${d.sourceAssetId} · ${d.repaintingStart} – ${d.repaintingEnd}s</p>`:nothing}
        <p>${d.lyrics||tr('instrumentalRecord')}</p></details>`:nothing}
    </article>`;
  }

  /** What can be done with the chosen take, as one column of icons on the right. */
  private tools(job?:Rail){
    const s=this.s,f=job&&musicFile(job),d=job?.settings;
    const act=(name:string,label:string,run:()=>unknown)=>html`<button title=${label} aria-label=${label} ?disabled=${s.busy} @click=${run}>${stageIcon(name)}</button>`;
    return html`<aside class="tools">
      <button title=${k('음악 자산 열기','Open music in the Library')} aria-label=${k('음악 자산 열기','Open music in the Library')} @click=${()=>s.ctx.navigate?.('assets','music')}>${stageIcon('folder-open')}</button>
      ${!job||s.peek?nothing:html`<hr>
        ${f?html`<a title=${tr('download')} aria-label=${tr('download')} download=${f.filename} href=${f.url}>${stageIcon('download')}</a>
          ${act('folder',tr('showAsset'),()=>s.asset().catch(s.fail))}
          ${d?.recipeId==='ace-step-1.5'?act('pencil',tr('editAudio'),()=>s.asset(true).then(()=>{if(this.isConnected&&s.editing)return this.deck.show('advanced')}).catch(s.fail)):nothing}`:nothing}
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
    this.face='listen';await s.choose(id);
  }
  private async locate(field:string){
    if(!field)return this.refresh();
    if(field==='lyrics')return this.tab('lyrics');
    await this.deck.show();
    const sel=field==='source'?'[data-cm-action=pick-source]':(field==='language'?'[data-section=advanced] ':'')+'[data-cm-field="'+field+'"]';
    const target=this.root.querySelector<HTMLElement>(sel);
    const details=target?.closest('details');if(details)details.open=true;
    target?.focus();
  }
  private history(){
    const s=this.s;
    const row=(item:Rail,other=false)=>{
      const name=other?musicSongTitle(item.settings)||item.name||tr('record'):st('take',{number:s.work.jobIds.indexOf(item.promptId)+1})+' · '+musicRecipeName(item.settings?.recipeId);
      return {id:item.promptId,title:name,name,detail:musicFile(item)?recorded(item,other):tr(item.status),pressed:this.job?.promptId===item.promptId,disabled:other&&s.busy,
        open:()=>{this.pause();void (other?this.recent(item.promptId):s.choose(item.promptId)).catch(s.fail)},
        art:html`<i class="mark" ?data-busy=${['queued','pending','running'].includes(item.status)}>${musicBars(item.promptId).map(h=>html`<i style=${'height:'+h*18+'px'}></i>`)}</i>`};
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
    const invalid=this.root.querySelector<HTMLInputElement>('.settings :invalid');
    if(invalid){await this.deck.show();invalid.reportValidity();return}
    const s=this.s,work=s.work,before=work.selectedJobId;
    await s.generate();
    if(work===s.work&&before!==work.selectedJobId)this.tab('listen');
  }
  private dock(){
    const s=this.s,w=s.work,p=!s.environments.length?s.ctx.preparation?.(s.builtin):null;
    const quiet=!s.asked||engineDown(w.environmentId);
    const operation=s.running?jobStatus(s.running):s.sending?tr('submitting'):'';
    const status=s.error||s.historyError||s.sourceError||operation||(s.storageError?tr('storageError'):quiet?'':(p?[p.title,p.detail].filter(Boolean).join(' '):'')||s.reason||tr('ready'));
    const field=s.error||s.historyError||s.storageError?'':s.requirement?.field||'';
    const unavailable=!this.started||!this.session.hasCurrent();
    return html`<div class="dock" ?data-expanded=${this.deck.open}>
      ${this.deck.controls(chips(s),keyed(w,musicSettings(s,()=>this.pick(),this.models)))}
      ${note(s,'theme')}
      <footer class="buttons">
        <button class="status" title=${field?status:status+' · '+tr('refresh')} ?disabled=${s.loading||s.busy} @click=${()=>this.locate(field)}>${status}</button>
        <button class="save" title=${k('저장','Save')} aria-label=${k('저장','Save')} ?disabled=${unavailable||this.session.blocked()} @click=${()=>this.session.save().catch(s.fail)}>${icon('save')}</button>
        ${!s.recipe?.ready&&!quiet?html`<button class="launcher" @click=${()=>s.ctx.navigate?.('comfy','launcher?returnTo=composer%2Fmusic')}>${tr('launcher')}</button>`:nothing}
        ${s.running?html`<button class="run" ?disabled=${s.canceling} @click=${()=>s.stop().catch(s.fail)}>${tr('stop')}</button>`:
          w.generationUncertain&&!s.sending?html`<button class="run" ?disabled=${s.loading} @click=${()=>s.reconnect()}>${tr('reconnect')}</button>`:
          html`<button class="run" data-cm-action="generate" title=${s.reason||tr('generate')}
            ?disabled=${unavailable||this.session.transitioning()||!s.canGenerate}
            @click=${this.submit}>${tr(s.sending?'submitting':'generate')}</button>`}
      </footer>
    </div>`;
  }
  protected render(){
    const s=this.s;if(!s||!this.session)return nothing;
    if(!this.started)return html`<p role="status">${k('음악 작업을 불러오는 중…','Loading music work…')}</p>`;
    const job=this.job;
    return html`<main data-tint=${s.work.sound.preset}>
      ${this.menu.view(this.session,true,false,'music')}
      <section class="studio">
        <nav class="faces" aria-label=${st('faces')}>
          ${(['listen','lyrics'] as const).map(face=>html`<button data-cm-face-tab=${face} aria-pressed=${this.listening===(face==='listen')}
             @click=${()=>this.tab(face)}>${icon(face)}${st(face==='listen'?'listen':'lyricsFace')}</button>`)}
        </nav>
        <section class="listening" @pointermove=${tiltStage} @pointerleave=${tiltStage} ?hidden=${!this.listening}>
          <div class="album" ?data-finished=${!!(job&&musicFile(job))}>${job&&musicFile(job)?nothing:this.record()}${job?keyed(job.promptId,this.player(job)):this.welcome()}</div>
          ${this.history()}${this.tools(job)}
        </section>
        <section class="lyrics" ?hidden=${this.listening}>${this.book.render(s,name=>this.section(name))}</section>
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
