import { getLocale, t } from '../shared/i18n.js';
import './locales/image-edit-guidance.js';
import { renderComposerIconButton } from './composer-controls.js';
import { escapeHtml } from '../shared/html-escape.js';
import { appRequestInit } from '../shared/app-request.js';

const tr = (key, values) => t('imageEditGuidance.' + key, values);
const esc = escapeHtml;
const methods = ['remove','modify','add','canny','pose','depth','grayscale','hed','lineart','mlsd','scribble'];
const active = run => ['queued','running'].includes(run?.status);
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/.test(value);

// Analysis owns no mask or edit instruction. Source/model revisions prevent a
// late result from another image from changing the current editor.
export function createImageEditGuidance({ fetcher, notify = () => {}, pollMs = 1200 } = {}) {
  let context = {}, key = '', revision = 0, attached = false, status = null, modelId = '', run = null;
  let state = 'idle', error = '', notice = '', selected = '', timer, getController, pendingStart = null, started = false;
  const retirements = new Set();
  const ownedRuns = new Map();
  const base = env => `/api/comfy/environments/${encodeURIComponent(env)}/image/edit/guidance`;
  const current = own => attached && own === revision;
  const selectedModel = () => status?.models?.find(model => model.id === modelId);
  const bound = value => value?.input?.environmentId === context.environmentId && value?.input?.sourceId === context.source?.id
    && value.input.modelId === modelId && value.input.language === getLocale()
    && value.source?.id === context.source?.id && value.source?.environmentId === context.environmentId
    && /^[a-f0-9]{64}$/.test(value.source.sha256 || '')
    && value.source.width === context.source.width && value.source.height === context.source.height;
  const recommendationScopeReady = () => !['flux3-reference-edit','moss-reference-edit'].includes(context.engine);
  const available = method => recommendationScopeReady() && (['remove','modify','add'].includes(method) ? context.catalog?.editing?.available === true
    : methods.includes(method) && context.catalog?.editing?.nativeGuidedGeneration?.available === true && context.catalog?.structureGuide?.modes?.some(row=>row.mode===method&&(row.available===true||row.importAvailable===true))
      || method === 'canny' && context.catalog?.editing?.nativeInpaint?.available === true && context.catalog?.structureGuide?.available === true && context.catalog.structureGuide.mode === 'canny');
  const methodReadiness = method => {
    if (!recommendationScopeReady()) return 'engine';
    if (['remove','modify','add'].includes(method)) return available(method) ? '' : 'unavailable';
    if (!available(method)) return 'unavailable';
    const capability=context.catalog?.structureGuide?.modes?.find(row=>row.mode===method)||(method==='canny'?context.catalog?.structureGuide:null);
    return capability?.available===true ? 'extract' : capability?.extractor || ['missing_model','missing_node','schema_incompatible','incompatible_node'].includes(capability?.reasonCode) ? 'setup' : 'import';
  };
  const readinessLabel = method => {
    const readiness=methodReadiness(method);
    return readiness ? `<small class="ie-guidance-availability" data-ie-guidance-readiness="${readiness}">${esc(tr('readiness_'+readiness))}</small>` : '';
  };
  async function request(env, suffix, body, signal) {
    const response = await fetcher(base(env) + suffix, appRequestInit(body, { signal }));
    const data = await response.json();
    if (!response.ok) {
      const code = data.error?.code || '', localized = tr('error_' + code);
      throw Object.assign(new Error(localized === 'imageEditGuidance.error_' + code ? data.error?.message || tr('failed') : localized), {code,statusCode:response.status});
    }
    return data;
  }
  async function cancelRun(env, value) {
    if (!env || !identifier(value?.id) || !active(value)) return;
    return (await request(env, '/runs/' + encodeURIComponent(value.id) + '/cancel', {})).run;
  }
  function retire(env, value) {
    if(!active(value))return Promise.resolve();
    const key=env+':'+value.id,entry=ownedRuns.get(key)||{env,value,task:null};
    if(entry.task)return entry.task;
    ownedRuns.set(key,entry);
    const task=(async()=>{
      try{
        let next=await cancelRun(env,value);
        for(let i=0;active(next)&&i<40;i++){
          await new Promise(resolve=>setTimeout(resolve,150));
          next=(await request(env,'/runs/'+encodeURIComponent(value.id))).run;
        }
        if(active(next))throw new Error(tr('error_edit_guidance_busy'));
        ownedRuns.delete(key);
      }catch(issue){
        if(issue.code==='edit_guidance_run_not_found'){ownedRuns.delete(key);return;}
        throw issue;
      }
    })();
    entry.task=task;retirements.add(task);const done=()=>{retirements.delete(task);entry.task=null;if(attached)notify();};task.then(done,done);return task;
  }
  function invalidate(cancelPrevious = true) {
    const oldRun = run, oldEnv = context.environmentId;
    revision++; clearTimeout(timer); getController?.abort(); run = null; selected = ''; notice = ''; error = ''; state = 'idle';
    // Keep a quick POST admission alive until its ID arrives, then cancel it
    // when obsolete. Aborting before admission would lose ownership of the run.
    if(cancelPrevious)void retire(oldEnv, oldRun).catch(() => {});
  }
  async function loadStatus() {
    if (!context.environmentId || !context.source || !attached || active(run)) return;
    const own = revision, env = context.environmentId; state = 'loading'; error = ''; notify();
    getController?.abort(); getController = new AbortController();
    try {
      if(pendingStart)await pendingStart.catch(()=>{});
      await Promise.all([...ownedRuns.values()].map(item=>retire(item.env,item.value)));
      if(!current(own))return;
      const next = await request(env, '/status', undefined, getController.signal);
      if (!current(own)) return;
      status = next;
      if (!status.models?.some(model => model.id === modelId)) modelId = next.analysisModelId || status.models?.find(model => model.available && model.canAnalyze)?.id || '';
      // Availability checks never admit inference. Keep an already accepted,
      // source-bound report visible while refreshing its model availability.
      state = run?.status==='complete'&&bound(run)?'complete':'idle'; notify();
    } catch (issue) {
      if (current(own) && issue.name !== 'AbortError') { status = null; state = 'failed'; error = tr('unavailable'); notify(); }
    }
  }
  function update(next) {
    attached = true;
    const nextKey = next.source ? `${next.environmentId}:${next.source.id}:${getLocale()}` : '';
    if (key !== nextKey) { invalidate(); key = nextKey; status = null; started = false; }
    context = next;
    if(selected&&!available(selected)){selected='';notice='';}
    if(selected && (['remove','modify','add'].includes(selected)?next.generationMode==='guided'||next.operation!==selected:next.generationMode==='guided'?next.guideMode!==selected:next.engine!=='native-inpaint'||next.operation!=='modify'||!next.guideEnabled))selected='';
    if (nextKey && !started && !next.blocked && next.catalog) { started = true; void loadStatus(); }
  }
  function accept(value) {
    if (!identifier(value?.id) || !bound(value)) throw new Error(tr('failed'));
    run = value;
    if (active(value)) state = 'analyzing';
    else if (value.status === 'complete' && value.analysis && typeof value.analysis.summary === 'string'
      && Array.isArray(value.analysis.recommendations) && value.analysis.recommendations.length >= 2 && value.analysis.recommendations.length <= 3
      && new Set(value.analysis.recommendations.map(item=>item.method)).size===value.analysis.recommendations.length
      && value.analysis.recommendations.every(item => methods.includes(item.method) && typeof item.reason === 'string')) state = 'complete';
    else if (value.status === 'canceled') { state = 'idle'; notice = tr('canceled'); }
    else { state = 'failed'; const translated=tr('error_'+value.errorCode);error=translated===('imageEditGuidance.error_'+value.errorCode)?value.error?String(value.error).slice(0,1200):tr('failed'):translated; }
    notify();
  }
  async function poll(own = revision) {
    if (!current(own) || !active(run)) return;
    const id = run.id, env = context.environmentId;
    getController = new AbortController();
    try {
      const data = await request(env, '/runs/' + encodeURIComponent(id), undefined, getController.signal);
      if (!current(own) || run?.id !== id) return;
      accept(data.run);
      if (active(run)) { timer = setTimeout(() => { void poll(own); }, pollMs); timer.unref?.(); }
    } catch (issue) { if (current(own) && issue.name !== 'AbortError') { state = 'failed'; error = tr('failed'); notify(); } }
  }
  async function analyze(refresh = true) {
    if (context.blocked || active(run) || pendingStart || !context.source || !attached) return;
    const statusRevision=revision,sourceKey=key,chosenModel=modelId;
    if (refresh) await loadStatus();
    if(!current(statusRevision)||key!==sourceKey||modelId!==chosenModel||active(run)||pendingStart)return;
    if (!attached || context.blocked || (!status?.available&&status?.code!=='edit_guidance_model_unavailable') || !selectedModel()?.available || !selectedModel()?.canAnalyze) { notify(); return; }
    const own = ++revision, env = context.environmentId, body = { sourceId:context.source.id, modelId, language:getLocale() };
    clearTimeout(timer); run = null; state = 'analyzing'; error = ''; notice = ''; selected = ''; notify();
    const task = request(env, '/analyze', body); pendingStart = task;
    try {
      const data = await task;
      if (!current(own)) { await retire(env, data.run); return; }
      accept(data.run); if (active(run)) void poll(own);
    } catch (issue) { if (current(own) && issue.name !== 'AbortError') { state = 'failed'; error = issue.message || tr('failed'); notify(); } }
    finally { if (pendingStart === task) pendingStart = null; if(attached)notify(); }
  }
  async function cancel() {
    const value = run, env = context.environmentId, admission = pendingStart;
    invalidate(false); const own=revision;state = 'idle'; notice = tr('canceled'); notify();
    try {
      if (admission) { const data = await admission; await retire(env,data.run); }
      await retire(env,value);await Promise.all([...ownedRuns.values()].map(item=>retire(item.env,item.value)));
    } catch (issue) { if(current(own)){error = issue.message || tr('failed'); notify();}throw issue; }
  }
  function chooseModel(value) {
    if (context.blocked || !status?.models?.some(model => model.id === value)) return;
    invalidate(); modelId = value; notify();
  }
  function chooseMethod(method) {
    if (context.blocked || state !== 'complete' || !bound(run) || !run.analysis.recommendations.some(item => item.method === method) || !available(method)) return false;
    selected = method; notice = tr(['remove','modify','add'].includes(method)?method==='remove'?'removeApplied':'applied':context.catalog?.editing?.nativeGuidedGeneration?.available?methodReadiness(method)==='extract'?'guidedApplied':methodReadiness(method)==='setup'?'guidedSetupApplied':'guidedImportApplied':'cannyApplied'); notify(); return true;
  }
  function markup() {
    if (!context.source) return '';
    const busy = state === 'loading' || state === 'analyzing', analysis = state === 'complete' && bound(run) ? run.analysis : null, model = selectedModel();
    const disabled=state==='loading'||!busy&&(context.blocked||pendingStart||retirements.size||!model?.available||!model?.canAnalyze);
    const control = `<button type="button" class="button ie-guidance-analyze" data-ie-action="${busy?'cancel-guidance':'analyze-guidance'}"${disabled?' disabled':''}>${esc(tr(busy?'cancel':analysis?'reanalyze':'analyze'))}</button>`;
    const refresh=renderComposerIconButton({icon:'refresh-cw',label:tr('refresh'),disabled:busy||context.blocked||Boolean(pendingStart)||retirements.size>0,attributes:'data-ie-action="refresh-guidance"'});
    const helpButton=renderComposerIconButton({icon:'circle-info',label:tr('allHelp'),attributes:'data-ie-action="open-dialog" data-value="guidance-help"'});
    const resultButton=analysis?renderComposerIconButton({icon:'circle-info',label:tr('resultsTitle'),attributes:'data-ie-action="open-dialog" data-value="guidance-results"'}):'';
    const chip=item=>{
      const label=tr(item.method+'Title'),readiness=methodReadiness(item.method),description=[item.reason,readiness?tr('readiness_'+readiness):''].filter(Boolean).join(' · '),attributes=`data-ie-guidance-method="${item.method}" data-ie-guidance-readiness="${readiness}" title="${esc(description)}" aria-label="${esc(label+': '+description)}"`;
      return available(item.method)?`<button type="button" class="button ie-guidance-chip" data-ie-action="use-guidance" data-value="${item.method}" aria-pressed="${selected===item.method}" ${attributes}${context.blocked?' disabled':''}>${esc(label)}</button>`:`<span class="ie-guidance-chip is-unavailable" ${attributes}>${esc(label)}</span>`;
    };
    const cautions=Array.isArray(analysis?.cautions)?analysis.cautions.filter(item=>typeof item==='string'):[];
    return `<section class="ie-guidance" data-ie-guidance-state="${state}" data-ie-guidance-run="${esc(run?.id||'')}" data-ie-guidance-source="${esc(context.source.id)}" aria-label="${esc(tr('title'))}"><div class="ie-guidance-heading"><h3>${esc(tr('title'))}</h3><div class="ie-guidance-heading-actions">${resultButton}${control}</div></div>
      <div class="ie-guidance-model-row"><select data-ie-field="guidanceModel" aria-label="${esc(tr('model'))}" ${context.blocked||state==='loading'?'disabled':''}>${(status?.groups||[{models:status?.models||[]}]).map(group=>`<optgroup label="${esc(group.label||'Local AI')}">${(group.models||[]).map(item=>`<option value="${esc(item.id)}" ${item.id===modelId?'selected':''}>${esc(item.name||item.id)}${item.experimental?' · '+esc(tr('experimental')):''}</option>`).join('')}</optgroup>`).join('')}</select>${refresh}${helpButton}</div>
      ${busy||analysis||notice?`<p class="ie-guidance-summary" role="status">${esc(busy?tr(state==='loading'?'loading':'analyzing'):analysis?analysis.summary:notice)}</p>`:''}
      ${error?`<p class="ie-guidance-error" role="status">${esc(error)}</p>`:''}
      ${!busy&&!analysis&&!error&&status?.code?`<p class="ie-guidance-note" role="status">${esc(tr('error_'+status.code)===('imageEditGuidance.error_'+status.code)?status.reason||tr('unavailable'):tr('error_'+status.code))}</p>`:''}
      ${analysis?`<div class="ie-guidance-recommendations">${analysis.recommendations.map(chip).join('')}</div>`:''}
      ${analysis&&!recommendationScopeReady()?`<p class="ie-guidance-note" data-ie-guidance-scope>${esc(tr('scopeHelp'))}</p>`:''}
      ${notice&&analysis?`<p class="ie-guidance-note" role="status">${esc(notice)}</p>`:''}
      ${analysis?`<dialog class="ie-dialog ie-guidance-results-dialog" data-ie-dialog="guidance-results" aria-labelledby="ie-guidance-results-title"><header class="ie-dialog-heading"><h3 id="ie-guidance-results-title">${esc(tr('resultsTitle'))}</h3>${renderComposerIconButton({icon:'x',label:tr('closeResults'),attributes:'data-ie-action="close-dialog" data-value="guidance-results"'})}</header><p class="ie-guidance-result-summary">${esc(analysis.summary)}</p><div class="ie-guidance-result-recommendations">${analysis.recommendations.map(item=>`<article data-ie-guidance-method="${item.method}"><h4>${esc(tr(item.method+'Title'))}${readinessLabel(item.method)}</h4><p>${esc(item.reason)}</p></article>`).join('')}</div>${cautions.length?`<section class="ie-guidance-result-cautions"><h4>${esc(tr('cautionsTitle'))}</h4><ul>${cautions.map(item=>`<li>${esc(item)}</li>`).join('')}</ul></section>`:''}</dialog>`:''}
    </section>`;
  }
  // The help is its own top-level window: the editor opens it from the 'what' step heading and from the ideas window,
  // over whatever is open, so it is reachable even when the ideas window is never shown.
  function helpMarkup() {
    const model = selectedModel();
    const help = method => `<div class="ie-guidance-help-row" data-ie-guidance-method="${method}"><dt>${esc(tr(method+'Title'))}${readinessLabel(method)}</dt><dd>${esc(tr(method+'Help'))}</dd></div>`;
    return `<dialog class="ie-dialog ie-guidance-help-dialog" data-ie-dialog="guidance-help" data-ie-dialog-layer="over" aria-labelledby="ie-guidance-help-title"><header class="ie-dialog-heading"><h3 id="ie-guidance-help-title">${esc(tr('allHelp'))}</h3>${renderComposerIconButton({icon:'x',label:tr('close'),attributes:'data-ie-action="close-dialog" data-value="guidance-help"'})}</header><p>${esc(tr('intro'))}</p><p class="ie-guidance-model-advice">${esc(model?.reason||(!model?tr('noModel'):tr(context.generationMode==='guided'?'manualGuided':'manual')))}</p><dl>${methods.map(help).join('')}</dl></dialog>`;
  }
  function deactivate() { attached = false; invalidate(); key=''; status=null; started=false; }
  return { update, markup, helpMarkup, analyze, cancel, chooseModel, chooseMethod, deactivate, refresh:()=>loadStatus(),
    stopForGeneration:()=>state==='analyzing'||active(run)||pendingStart||ownedRuns.size?cancel():Promise.resolve(), snapshot:()=>({state,sourceId:context.source?.id,modelId,selected,run:run?structuredClone(run):null}) };
}
