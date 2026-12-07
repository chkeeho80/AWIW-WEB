import { t } from './i18n.js';
import { renderMusicLyrics } from './music-lyrics-editor.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { createComposerAiSetup } from './composer-ai-setup.js';

const tr = (key,values) => t(`composerMusic.${key}`,values);
const isActive = run => ['queued','running'].includes(run?.status);
const materialKeys = ['theme','keyphrase','mood','viewpoint','progression','repetition','language'];
const source = input => JSON.stringify([input?.style || '',input?.lyrics || '',...materialKeys.map(key=>input?.materials?.[key] || ''),...materialKeys.map(key=>input?.materials?.locks?.[key]===true),input?.styleLocked===true]);
const runLabel = run => run?.sourceIdea||run?.input?.sourceIdea?'aiSelectedIdeaRequest':run?.kind==='ideas'?'aiIdeas':run?.kind==='refine'?'aiRefine':'aiCandidates';
const hasDraftBrief = input => [input?.style,input?.direction,input?.materials?.theme,input?.materials?.keyphrase].some(value=>typeof value==='string'&&value.trim());
const ideaBundle = run => run?.kind==='ideas'||!!(run?.sourceIdea||run?.input?.sourceIdea);
const hasLyrics = candidate => typeof candidate?.lyrics==='string'&&!!candidate.lyrics.trim();

export function createMusicWritingAi({fetcher,escapeHtml:esc,getDraft,getAuthorSource=()=>'',applyDraft,undoDraft,canUndo,navigate,toast,pollMs=2000,onChange=()=>{}}) {
  let host,controller,timer,epoch=0,polling=false,runRead=0,applyAuthorization=0;
  // Raw editor content can change while its compiled generation style stays
  // equal. Keep that source locally; it is not part of the persisted AI input.
  const authorSources=new Map();
  const authorSource=()=>String(getAuthorSource()??'').replace(/\r\n?/g,'\n');
  const localSource=(draft=getDraft(),author=authorSource())=>JSON.stringify([source(draft),author]);
  const changedSource=(run,draft=getDraft())=>source(run.input)!==source(draft)||(authorSources.has(run.id)&&authorSources.get(run.id)!==authorSource());
  function rememberAuthorSource(run,author){if(!run?.id)return;authorSources.set(run.id,author);if(authorSources.size>64)authorSources.delete(authorSources.keys().next().value);}
  const state={runtime:null,runs:[],activeRun:null,run:null,loading:true,pending:false,uncertain:false,error:'',pollError:'',direction:'',confirmCandidate:'',confirmMode:'',autoApplyRun:'',autoApplyPending:false,autoApplySource:'',autoApplyChanged:false};
  const aiSetup=createComposerAiSetup({fetcher,toast,onClose:()=>refresh()});
  let ownedRunIds=null,selectedRunId='',postingSource='';
  let resultsHtml='',historyHtml='',runtimeHtml='';
  const button=(action,label,disabled=false,value='')=>`<button type="button" class="button" data-cm-ai-action="${action}" data-value="${esc(value)}"${disabled?' disabled':''}>${esc(label)}</button>`;
  const request=async(path,body)=>{
    const own=epoch,response=await fetcher('/api/music/ai'+path,{signal:controller?.signal,method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await response.json();
    if(own!==epoch)throw new DOMException('Music writing changed.','AbortError');
    if(!response.ok)throw Object.assign(new Error(data.error?.message||tr('aiConnectionError')),{statusCode:response.status});
    return data;
  };
  const runtimeReady=()=>state.runtime?.ready===true;
  const busy=()=>state.pending||state.uncertain||isActive(state.activeRun)||!!(state.loading&&selectedRunId);
  function rememberRun(run){if(!run?.id)return;ownedRunIds ??= [];if(!ownedRunIds.includes(run.id))ownedRunIds.push(run.id);selectedRunId=run.id;}
  const candidateReady=(candidate,kind=state.run?.kind)=>candidate?.status==='ready'&&typeof candidate.style==='string'&&candidate.style.trim()&&(kind==='ideas'?candidate.materials&&materialKeys.some(key=>typeof candidate.materials[key]==='string'&&candidate.materials[key].trim()):typeof candidate.lyrics==='string'&&candidate.lyrics.trim());
  const materialValue=(key,value)=>['theme','keyphrase'].includes(key)?value:tr(`${key}_${value}`);
  function ideaPreview(candidate){
    const materials=candidate.materials||{};
    return `<dl class="cm-ai-idea-materials">${materialKeys.filter(key=>materials[key]).map(key=>`<div><dt>${esc(tr(key))}</dt><dd>${esc(materialValue(key,materials[key]))}</dd></div>`).join('')}</dl><p class="cm-ai-style">${esc(candidate.style)}</p>${hasLyrics(candidate)?`<pre>${renderMusicLyrics(candidate.lyrics)}</pre>`:`<p class="cm-muted">${esc(tr('aiLegacyIdeaHelp'))}</p>`}`;
  }
  function candidateHtml(candidate,index){
    const ideas=ideaBundle(state.run),ready=candidateReady(candidate),legacy=ideas&&!hasLyrics(candidate),styleLocked=getDraft().styleLocked===true,approach=['scene','story','metaphor'].includes(candidate.approachId)?candidate.approachId:'';
    const confirmMessage=state.confirmMode==='idea'?'aiChangedIdea':state.confirmMode==='lyrics'?'aiChangedLyrics':'aiChanged';
    return `<article class="cm-ai-candidate" data-cm-ai-candidate="${esc(candidate.id)}"><div class="cm-heading"><strong>${esc(candidate.title||tr('aiCandidate',{number:index+1}))}</strong><span class="cm-muted">${esc(tr('aiCandidateStatus_'+candidate.status))}</span></div>${approach?`<span class="cm-tag cm-ai-approach">${esc(tr('aiApproach_'+approach))}</span>`:''}${ready?`${candidate.summary?`<p class="cm-muted">${esc(candidate.summary)}</p>`:''}<details${(state.run.candidates||[]).filter(item=>candidateReady(item)).length===1?' open':''}><summary>${tr(ideas?'aiIdeaPreview':'aiPreview')}</summary>${ideas?ideaPreview(candidate):`<p class="cm-ai-style">${esc(candidate.style)}</p><pre>${renderMusicLyrics(candidate.lyrics)}</pre>`}</details>${state.confirmCandidate===candidate.id?`<p class="cm-ai-warning" role="status">${tr(confirmMessage)}</p><div class="cm-actions">${button('confirm',tr(ideas?'aiApplyChangedIdea':'aiApplyChanged'),state.pending,candidate.id)}${button('keep',tr('aiKeepDraft'))}</div>`:`<div class="cm-actions">${ideas?button('apply-idea',tr('aiApplyIdea'),state.pending||legacy&&(busy()||!runtimeReady()),candidate.id):button('apply-lyrics',tr('aiApplyLyrics'),state.pending,candidate.id)+(styleLocked?'':button('apply',tr('aiApply'),state.pending,candidate.id))}</div>`}`:candidate.error?`<p class="cm-error">${esc(typeof candidate.error==='string'?candidate.error:candidate.error.message||tr('aiFailed'))}</p>`:''}</article>`;
  }
  function render(){
    return `<section class="cm-writing-ai" aria-label="${tr('aiWriting')}"><div class="cm-ai-toolbar"><h3><img class="icon" src="/public/icons/sparkles.svg" alt="">${tr('aiWriting')}</h3><span class="cm-ai-availability cm-muted" data-cm-ai-availability aria-live="polite"></span><details class="cm-ai-details" data-cm-ai-details><summary>${tr('aiMore')}</summary><div class="cm-ai-details-body"><div data-cm-ai-runtime></div><p class="cm-muted">${tr('aiReady')}</p><p class="cm-muted">${tr('aiHelp')}</p><div data-cm-ai-history></div></div></details></div><div class="cm-ai-talk"><div class="cm-ai-asked" data-cm-ai-asked></div><p class="cm-error" role="alert" data-cm-ai-error></p><div data-cm-ai-progress aria-live="polite"></div><div class="cm-ai-candidates" data-cm-ai-results data-empty="${esc(tr('aiIdeasHelp'))}"></div></div><div class="cm-ai-ask"><label class="field cm-ai-direction"><span>${tr('aiDirection')}</span><textarea data-cm-ai-direction rows="2" maxlength="2000" placeholder="${esc(tr('aiDirectionPlaceholder'))}">${esc(state.direction)}</textarea></label><div class="cm-actions cm-ai-asks">${button('ideas',tr('aiIdeas'))}${button('draft',tr('aiCandidates'))}${button('refine',tr('aiRefine'))}<button type="button" class="button cm-ai-undo" data-cm-ai-action="undo" data-value="" title="${esc(tr('aiUndo'))}"><img class="icon" src="/public/icons/undo-2.svg" alt=""><span>${esc(tr('aiUndo'))}</span></button></div></div></section>`;
  }
  function paint(){
    onChange();
    if(!host)return;
    const available=runtimeReady(),draft=getDraft(),runtime=state.loading?`<p class="cm-muted">${tr('aiChecking')}</p>`:available?`<div class="cm-actions"><span class="cm-tag">${tr('aiLocal')}</span>${button('setup',tr('aiSetup'),busy())}</div>`:`<div class="cm-ai-note"><p>${esc(state.runtime?.error || tr('aiNotReady'))}</p><div class="cm-actions">${button('setup',tr('aiSetup'))}${button('refresh',tr('aiRefresh'),state.pending)}</div></div>`;
    if(runtime!==runtimeHtml){host.querySelector('[data-cm-ai-runtime]').innerHTML=runtime;runtimeHtml=runtime;}
    const availability=host.querySelector('[data-cm-ai-availability]');availability.textContent=state.loading?tr('aiChecking'):available?'':tr('aiSetupNeeded');availability.hidden=available&&!state.loading;
    host.querySelector('[data-cm-ai-action=ideas]').disabled=busy()||!available;
    const draftButton=host.querySelector('[data-cm-ai-action=draft]'),hasBrief=hasDraftBrief({...draft,direction:state.direction});
    draftButton.disabled=busy()||!available||!hasBrief;
    if(hasBrief)draftButton.removeAttribute('title');else draftButton.title=tr('aiNeedsBrief');
    host.querySelector('[data-cm-ai-action=refine]').disabled=busy()||!available||!draft.lyrics.trim();
    host.querySelector('[data-cm-ai-action=undo]').disabled=!canUndo();
    host.querySelector('[data-cm-ai-error]').textContent=state.error||state.pollError;
    const working=state.activeRun;
    const progress=isActive(working)?`<div class="cm-ai-note"><span>${tr(working.sourceIdea||working.input?.sourceIdea?'aiLegacyIdeaWorking':working.kind==='ideas'?'aiWorkingIdeas':'aiWorking',{count:working.completedStages||0,total:working.totalStages|| (working.kind==='refine'||working.sourceIdea||working.input?.sourceIdea?1:3)})}</span>${button('cancel',tr('aiCancel'),state.pending,working.id)}</div>`:state.autoApplyPending?`<div class="cm-ai-note"><span>${tr('aiLegacyIdeaWorking',{count:0,total:1})}</span></div>`:'';
    const progressNode=host.querySelector('[data-cm-ai-progress]');if(progressNode.innerHTML!==progress)progressNode.innerHTML=progress;
    const history=state.runs.length?`<label class="field"><span>${tr('aiHistory')}</span><select data-cm-ai-history-select><option value="">${tr('aiChooseRequest')}</option>${state.runs.map(run=>`<option value="${esc(run.id)}"${run.id===state.run?.id?' selected':''}>${esc(new Date(run.createdAt).toLocaleString())} · ${esc(tr(runLabel(run)))} · ${esc(tr('aiStatus_'+run.status))}</option>`).join('')}</select></label>`:'';
    if(history!==historyHtml){host.querySelector('[data-cm-ai-history]').innerHTML=history;historyHtml=history;enhanceChoicePickers(host,{selector:'[data-cm-ai-history-select]',signal:controller.signal});}
    const askedRun=state.run||state.activeRun,askedDirection=typeof askedRun?.input?.direction==='string'?askedRun.input.direction.trim():'';
    const asked=askedRun?`<p><b>${esc(tr(runLabel(askedRun)))}</b>${askedDirection?`<span>${esc(askedDirection)}</span>`:''}</p>`:'';
    const askedNode=host.querySelector('[data-cm-ai-asked]');if(askedNode&&askedNode.innerHTML!==asked)askedNode.innerHTML=asked;
    const changed=state.run&&changedSource(state.run,draft);
    const results=state.run?`${state.run.error?`<p class="cm-error">${esc(typeof state.run.error==='string'?state.run.error:state.run.error.message||tr('aiFailed'))}</p>`:''}${(state.run.candidates||[]).map(candidateHtml).join('')}${changed&&(state.run.candidates||[]).some(candidate=>candidateReady(candidate))&&!state.confirmCandidate?`<p class="cm-muted">${tr('aiOlderSource')}</p>`:''}`:'';
    if(results!==resultsHtml){const expanded=new Set([...host.querySelectorAll('.cm-ai-candidate details[open]')].map(node=>node.parentElement.dataset.cmAiCandidate));host.querySelector('[data-cm-ai-results]').innerHTML=results;for(const article of host.querySelectorAll('.cm-ai-candidate'))if(expanded.has(article.dataset.cmAiCandidate))article.querySelector('details')?.setAttribute('open','');resultsHtml=results;}
  }
  function stopAutoApply(){applyAuthorization++;state.autoApplyRun='';state.autoApplyPending=false;state.autoApplySource='';state.autoApplyChanged=false;}
  function syncDraft(){if((state.autoApplyRun||state.autoApplyPending)&&localSource()!==state.autoApplySource)state.autoApplyChanged=true;if(state.confirmCandidate)state.confirmCandidate='';paint();}
  function applyCandidate(candidate,lyricsOnly=false){
    const current=getDraft(),bundle=ideaBundle(state.run);
    const value={style:lyricsOnly||current.styleLocked?current.style:candidate.style,lyrics:candidate.lyrics};
    if(bundle&&candidate.materials){
      const materials={...current.materials,locks:{...current.materials?.locks}};
      for(const key of materialKeys)if(materials.locks[key]!==true&&typeof candidate.materials[key]==='string')materials[key]=candidate.materials[key];
      value.materials=materials;
    }
    applyDraft(value);state.confirmCandidate='';toast(tr(bundle?'aiIdeaApplied':'aiApplied'));paint();
  }
  function finishAutoApply(run){
    if(!state.autoApplyRun||state.autoApplyRun!==run?.id||isActive(run))return;
    const changed=state.autoApplyChanged||changedSource(run),candidate=run.candidates?.find(item=>candidateReady(item,run.kind)&&hasLyrics(item));
    stopAutoApply();
    if(run.status!=='complete'||!candidate)return;
    state.run=run;
    if(changed){state.confirmCandidate=candidate.id;state.confirmMode='idea';paint();}
    else applyCandidate(candidate);
  }
  async function readRun(id,{history=false}={}){if(ownedRunIds && !ownedRunIds.includes(id))return;if(history)stopAutoApply();const token=++runRead,run=await request('/runs/'+encodeURIComponent(id));if(token===runRead){state.run=run.run||run;selectedRunId=id;state.confirmCandidate='';paint();}}
  async function refresh(){
    if(polling||!host)return;polling=true;const own=epoch;
    try{const status=await request('/status');state.runtime=status.runtime;
      // Only the initial legacy work imports the preexisting request history.
      if(ownedRunIds===null)ownedRunIds=[...new Set([...(status.runs||[]).map(run=>run.id),status.activeRun?.id].filter(id=>typeof id==='string'))];
      if(state.pending&&postingSource){const created=(status.runs||[]).find(run=>!ownedRunIds.includes(run.id)&&source(run.input)===postingSource);if(created){rememberRun(created);state.run=created;}}
      if(state.uncertain){const recovered=(status.runs||[]).find(run=>!ownedRunIds.includes(run.id)&&source(run.input)===(postingSource||source(getDraft())));if(recovered)rememberRun(recovered);state.uncertain=false;}
      state.runs=(status.runs||[]).filter(run=>ownedRunIds.includes(run.id));state.activeRun=ownedRunIds.includes(status.activeRun?.id)?status.activeRun:null;state.loading=false;
      if(state.activeRun?.id&&(!state.run||state.run.id===state.activeRun.id)){state.run=state.activeRun;}
      else if(state.run&&isActive(state.run))await readRun(state.run.id);
      else if(!state.run && selectedRunId)await readRun(selectedRunId);
      if(state.autoApplyRun){
        if(state.run?.id===state.autoApplyRun)finishAutoApply(state.run);
        else if(!isActive(state.runs.find(run=>run.id===state.autoApplyRun))){const result=await request('/runs/'+encodeURIComponent(state.autoApplyRun));finishAutoApply(result.run||result);}
      }
      state.pollError='';paint();
    }catch(error){if(error.name!=='AbortError'&&own===epoch){state.loading=false;state.pollError=error.message;paint();}}
    finally{if(own===epoch)polling=false;}
  }
  async function action(name,value){
    if(name==='setup'){aiSetup.open();return;}
    if(name==='refresh'){state.error='';return refresh();}
    if(name==='keep'){stopAutoApply();state.confirmCandidate='';paint();return;}
    if(name==='undo'){stopAutoApply();undoDraft();state.confirmCandidate='';paint();return;}
    if(name==='apply'||name==='apply-lyrics'||name==='apply-idea'||name==='confirm'){
      // Polling may expose a completed result before its creation POST returns.
      // Wait until that run's local author baseline is registered before apply.
      if(state.pending)return;
      const candidate=state.run?.candidates?.find(item=>item.id===value);if(!candidateReady(candidate||{}))return;
      const ideas=ideaBundle(state.run);if(ideas&&!['apply-idea','confirm'].includes(name)||!ideas&&name==='apply-idea')return;
      if(name==='confirm'&&state.confirmCandidate!==value)return;
      if(ideas&&!hasLyrics(candidate)){
        if(busy()||!runtimeReady())return;
        const draft=getDraft();
        if(inputTooLong(draft)){state.error=tr('aiInputLimit');paint();return;}
        const sourceIdea={runId:state.run.id,candidateId:candidate.id},author=authorSource(),baseline=localSource(draft,author);
        stopAutoApply();const authorization=applyAuthorization;state.autoApplyPending=true;state.autoApplySource=baseline;
        state.pending=true;postingSource=source(draft);state.error='';state.confirmCandidate='';paint();
        try{
          const result=await request('/runs',{kind:'draft',...draft,direction:state.direction,sourceIdea}),run=result.run||result;
          rememberRun(run);
          rememberAuthorSource(run,author);
          state.activeRun=run;state.runs=[run,...state.runs.filter(item=>item.id!==run.id)];
          if(authorization===applyAuthorization){state.run=run;state.autoApplyPending=false;state.autoApplyRun=run.id;state.autoApplyChanged=state.autoApplyChanged||localSource()!==baseline;finishAutoApply(run);}
          paint();
        }catch(error){if(error.name!=='AbortError')state.uncertain=!error.statusCode||error.statusCode>=500;throw error;}finally{if(authorization===applyAuthorization)state.autoApplyPending=false;state.pending=false;paint();}
        return;
      }
      if(name!=='confirm'&&changedSource(state.run)){state.confirmCandidate=value;state.confirmMode=ideas?'idea':name==='apply-lyrics'?'lyrics':'all';paint();return;}
      stopAutoApply();applyCandidate(candidate,name==='apply-lyrics'||(name==='confirm'&&state.confirmMode==='lyrics'));return;
    }
    if(name==='cancel'&&state.activeRun?.id===value){stopAutoApply();state.pending=true;paint();try{await request('/runs/'+encodeURIComponent(value)+'/cancel',{});await refresh();}finally{state.pending=false;paint();}return;}
    if(!['ideas','draft','refine'].includes(name)||busy()||!runtimeReady())return;
    // Keep the complete draft snapshot for changed-source protection. The
    // service uses materials for fresh ideas/drafts and lyrics for refinement.
    const draft=getDraft(),author=authorSource();const tooLong=inputTooLong(draft);
    if(name==='draft'&&!hasDraftBrief({...draft,direction:state.direction}))return;
    if(tooLong){state.error=tr('aiInputLimit');paint();return;}
    state.pending=true;postingSource=source(draft);state.error='';state.confirmCandidate='';paint();
    try{const result=await request('/runs',{kind:name,...draft,direction:state.direction}),run=result.run||result;rememberRun(run);rememberAuthorSource(run,author);state.run=run;state.activeRun=run;state.runs=[run,...state.runs.filter(item=>item.id!==run.id)];paint();}
    catch(error){if(error.name!=='AbortError')state.uncertain=!error.statusCode||error.statusCode>=500;throw error;}
    finally{state.pending=false;paint();}
  }
  function handleError(error){if(error.name!=='AbortError'&&host){state.error=error.message;paint();}}
  function inputTooLong(draft){return draft.style.length>4000||draft.lyrics.length>16000||(draft.materials?.theme||'').length>1200||(draft.materials?.keyphrase||'').length>400;}
  function unmount(){aiSetup.close({notify:false,restoreFocus:false});stopAutoApply();if(state.pending)state.uncertain=true;epoch++;controller?.abort();clearInterval(timer);polling=false;state.pending=false;host=null;runRead++;}
  function mount(element){unmount();host=element;controller=new AbortController();resultsHtml=historyHtml=runtimeHtml='';host.innerHTML=render();const signal=controller.signal;
    host.addEventListener('input',event=>{if(event.target.matches('[data-cm-ai-direction]')){state.direction=event.target.value;paint();}},{signal});
    host.addEventListener('click',event=>{const control=event.target.closest('[data-cm-ai-action]');if(control)void action(control.dataset.cmAiAction,control.dataset.value).catch(handleError);},{signal});
    host.addEventListener('change',event=>{if(event.target.matches('[data-cm-ai-history-select]')&&event.target.value)void readRun(event.target.value,{history:true}).catch(handleError);},{signal});
    paint();void refresh();timer=setInterval(()=>{if(host&&!host.ownerDocument.hidden)void refresh();},pollMs);timer.unref?.();
  }
  const snapshot=()=>({direction:state.direction,runIds:ownedRunIds===null?null:[...ownedRunIds],selectedRunId,uncertain:state.uncertain,requestSource:postingSource});
  function restore(value){
    const element=host;unmount();authorSources.clear();ownedRunIds=Array.isArray(value?.runIds)?value.runIds.filter(id=>typeof id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(id)):null;selectedRunId=typeof value?.selectedRunId==='string'&&ownedRunIds?.includes(value.selectedRunId)?value.selectedRunId:'';
    postingSource=typeof value?.requestSource==='string'?value.requestSource.slice(0,100000):'';
    Object.assign(state,{runs:[],activeRun:null,run:null,loading:true,pending:false,uncertain:value?.uncertain===true,error:'',pollError:'',direction:typeof value?.direction==='string'?value.direction.slice(0,2000):'',confirmCandidate:'',confirmMode:''});
    if(element)mount(element);
  }
  // The empty notebook starts the same actions the panel offers.
  const start=name=>{if(['draft','setup'].includes(name))void action(name).catch(handleError);};
  const status=()=>({error:state.error||state.pollError||'',loading:state.loading,ready:runtimeReady(),busy:busy(),started:!!(state.run||state.activeRun||state.pending||state.autoApplyPending||state.runs.length),canDraft:hasDraftBrief({...getDraft(),direction:state.direction})});
  return{mount,unmount,syncDraft,snapshot,restore,isBusy:busy,start,status};
}
