import { getLocale, t } from './i18n.js';
import './locales/image-edit-guidance.js';
import { renderComposerIconButton } from './composer-controls.js';

const tr = (key, values) => t('imageEditGuidance.' + key, values);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const methods = ['remove','modify','add','canny','pose','depth','grayscale','hed','lineart','mlsd','scribble'];
const active = run => ['queued','running'].includes(run?.status);
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,199}$/.test(value);

// Analysis owns no mask or edit instruction. Source/model revisions prevent a
// late result from another image from changing the current editor.
export function createImageEditGuidance({ fetcher, notify = () => {}, pollMs = 1200 } = {}) {
  let context = {}, key = '', revision = 0, attached = false, status = null, modelId = '', run = null;
  let state = 'idle', error = '', notice = '', selected = '', timer, getController, pendingStart = null, started = false, autoQueued = null;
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
  const available = method => ['remove','modify','add'].includes(method) ? context.catalog?.editing?.available === true
    : methods.includes(method) && context.catalog?.editing?.nativeGuidedGeneration?.available === true && context.catalog?.structureGuide?.modes?.some(row=>row.mode===method&&(row.available===true||row.importAvailable===true))
      || method === 'canny' && context.catalog?.editing?.nativeInpaint?.available === true && context.catalog?.structureGuide?.available === true && context.catalog.structureGuide.mode === 'canny';
  const methodReadiness = method => {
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
    const response = await fetcher(base(env) + suffix, { method: body === undefined ? 'GET' : 'POST', signal,
      headers: body === undefined ? {} : {'Content-Type':'application/json','X-AWIW-Request':'1'}, ...(body === undefined ? {} : {body:JSON.stringify(body)}) });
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
    entry.task=task;retirements.add(task);const done=()=>{retirements.delete(task);entry.task=null;};task.then(done,done);return task;
  }
  function invalidate(cancelPrevious = true) {
    const oldRun = run, oldEnv = context.environmentId;
    revision++; clearTimeout(timer); getController?.abort(); run = null; selected = ''; notice = ''; error = ''; state = 'idle'; autoQueued = null;
    // Keep a quick POST admission alive until its ID arrives, then cancel it
    // when obsolete. Aborting before admission would lose ownership of the run.
    if(cancelPrevious)void retire(oldEnv, oldRun).catch(() => {});
  }
  async function loadStatus(auto = false) {
    if (!context.environmentId || !context.source || !attached) return;
    const own = revision, env = context.environmentId; state = 'loading'; error = ''; notify();
    getController?.abort(); getController = new AbortController();
    try {
      if(auto&&pendingStart)await pendingStart.catch(()=>{});
      await Promise.all([...ownedRuns.values()].map(item=>retire(item.env,item.value)));
      if(!current(own))return;
      const next = await request(env, '/status', undefined, getController.signal);
      if (!current(own)) return;
      status = next;
      if (!status.models?.some(model => model.id === modelId)) modelId = next.analysisModelId || status.models?.find(model => model.available && model.canAnalyze)?.id || '';
      state = 'idle'; notify();
      if (auto && next.available && next.analysisModelId===modelId && !selectedModel()?.experimental && selectedModel()?.available && selectedModel()?.canAnalyze && !context.blocked) {
        if(pendingStart)autoQueued=revision;else await analyze(false);
      }
    } catch (issue) {
      if (current(own) && issue.name !== 'AbortError') { status = null; state = 'failed'; error = tr('unavailable'); notify(); }
    }
  }
  function update(next) {
    attached = true;
    const nextKey = next.source ? `${next.environmentId}:${next.source.id}:${getLocale()}` : '';
    if (key !== nextKey) { invalidate(); key = nextKey; status = null; started = false; }
    context = next;
    if(selected && (['remove','modify','add'].includes(selected)?next.generationMode==='guided'||next.operation!==selected:next.generationMode==='guided'?next.guideMode!==selected:next.engine!=='native-inpaint'||next.operation!=='modify'||!next.guideEnabled))selected='';
    if (nextKey && !started && !next.blocked && next.catalog) { started = true; void loadStatus(true); }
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
    if (refresh) await loadStatus(false);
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
    finally { if (pendingStart === task) pendingStart = null; if(autoQueued===revision&&attached){autoQueued=null;void loadStatus(true);} }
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
    const control = renderComposerIconButton({icon:busy?'x':'rotate-ccw',label:tr(busy?'cancel':analysis?'reanalyze':'analyze'),disabled:state==='loading'||(!busy&&(context.blocked||!model?.available||!model?.canAnalyze)),attributes:`data-ie-action="${busy?'cancel-guidance':'analyze-guidance'}"`});
    const help = method => `<div class="ie-guidance-help-row" data-ie-guidance-method="${method}"><dt>${esc(tr(method+'Title'))}${readinessLabel(method)}</dt><dd>${esc(tr(method+'Help'))}</dd></div>`;
    return `<section class="ie-guidance" data-ie-guidance-state="${state}" data-ie-guidance-run="${esc(run?.id||'')}" data-ie-guidance-source="${esc(context.source.id)}" aria-label="${esc(tr('title'))}"><div class="ie-guidance-heading"><h3>${esc(tr('title'))}</h3>${control}</div>
      <p class="ie-guidance-summary" role="status">${esc(busy?tr(state==='loading'?'loading':'analyzing'):analysis?analysis.summary:notice||tr('intro'))}</p>
      ${error?`<p class="ie-guidance-error" role="status">${esc(error)}</p>`:''}
      ${!busy&&!analysis&&!error&&status?.code?`<p class="ie-guidance-note" role="status">${esc(tr('error_'+status.code)===('imageEditGuidance.error_'+status.code)?status.reason||tr('unavailable'):tr('error_'+status.code))}</p>`:''}
      ${analysis?`<div class="ie-guidance-recommendations">${analysis.recommendations.map(item=>`<article data-ie-guidance-method="${item.method}"><div><h4>${esc(tr(item.method+'Title'))}</h4>${readinessLabel(item.method)}<p>${esc(item.reason)}</p></div>${available(item.method)?`<button type="button" class="button" data-ie-action="use-guidance" data-value="${item.method}" aria-pressed="${selected===item.method}" ${context.blocked?'disabled':''}>${esc(tr(selected===item.method?'selected':'use'))}</button>`:''}<p class="ie-guidance-effect">${esc(tr(item.method+'Help'))}</p></article>`).join('')}</div>${analysis.cautions?.length?`<p class="ie-guidance-caution">${analysis.cautions.map(esc).join(' · ')}</p>`:''}`:''}
      ${notice&&analysis?`<p class="ie-guidance-note" role="status">${esc(notice)}</p>`:''}
      <details class="ie-guidance-model" data-ie-disclosure="guidance-model"><summary>${esc(tr('modelOptions'))}${model?` · ${esc(model.name)}`:''}</summary><label class="field"><span>${esc(tr('model'))}</span><select data-ie-field="guidanceModel" ${context.blocked||state==='loading'?'disabled':''}>${(status?.groups||[{models:status?.models||[]}]).map(group=>`<optgroup label="${esc(group.label||'Local AI')}">${(group.models||[]).map(item=>`<option value="${esc(item.id)}" ${item.id===modelId?'selected':''}>${esc(item.name||item.id)}${item.experimental?' · '+esc(tr('experimental')):''}</option>`).join('')}</optgroup>`).join('')}</select></label><p>${esc(model?.reason||(!model?tr('noModel'):tr(context.generationMode==='guided'?'manualGuided':'manual')))}</p><button type="button" class="button" data-ie-action="refresh-guidance" ${busy?'disabled':''}>${esc(tr('refresh'))}</button></details>
      <details class="ie-guidance-tools" data-ie-disclosure="guidance-tools"><summary>${esc(tr('allHelp'))}</summary><dl>${methods.map(help).join('')}</dl></details>
    </section>`;
  }
  function deactivate() { attached = false; invalidate(); key=''; status=null; started=false; }
  return { update, markup, analyze, cancel, chooseModel, chooseMethod, deactivate, refresh:()=>loadStatus(false),
    stopForGeneration:()=>state==='analyzing'||active(run)||pendingStart||ownedRuns.size?cancel():Promise.resolve(), snapshot:()=>({state,sourceId:context.source?.id,modelId,selected,run:run?structuredClone(run):null}) };
}
