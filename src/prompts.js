import { t, getLocale } from './i18n.js';
import './locales/prompts.js';
import { createPromptAi } from './prompt-ai.js';
import { createPromptReferences } from './prompt-reference.js';
import { createAssetNavigationPanel, renderAssetNavigationActions } from './asset-navigation-panel.js';
import { renderComposerExecution, paintComposerExecution } from './composer-execution.js';
import { renderComposerIconButton } from './composer-controls.js';
import { ARCHIVE_SCOPES, isArchiveId, renderArchiveCard, renderArchiveStage, renderArchiveTabs } from './prompt-archive.js';
import { renderComposerWorkbar, workText } from './composer-work-session.js';
import { renderSavedWorkRow } from './composer-workbar.js';
import { describeSavedWork, savedWorkMatches } from './composer-work-summary.js';
import { ARCHIVED_PROMPT_WORK_LIMIT, normalizePromptWorkMetadata, promptWorkRecord, promptWorkDeleted, updatePromptWorkRecord, promptWorkTimestamp } from './prompt-work-records.js';
import { renderComposerStart, composerStartText } from './composer-start.js';
import { renderComposerRecentWorks, bindComposerRecentThumbnails } from './composer-recent.js';
import { bindComposerSplitters } from './composer-regions.js';
import { mergePromptOpenWork, samePromptCollection } from './prompt-open-work-merge.js';
import { detachDraftReference, SUBJECT_REPLACEMENT_LIMIT, RETAINED_DRAFT_LIMIT } from './prompts-core.js';
import { MATERIAL_CATEGORIES, MATERIAL_CATALOG, RANDOM_HISTORY_LIMIT, materialIllustration, materialIdentity, normalizeRandomizer, randomMaterials } from './prompts-materials.js';
import { createDraft, draftOutput, composeDraftOutput, draftAiInput, draftNeedsRemix, draftSourceSignature, openReferenceDraft, addDraftMaterial, updateDraftMaterial, toggleDraftMaterial, removeDraftMaterial, finalizeDraft, finalIsStale, reconcileEnabledPrompt, renderPrompt, rebuildPrompt, insertMaterial, replaceDraftChannel, draftHasContent, openImportedDraft, activateRetainedDraft, switchFormat, weightText, uid } from './prompts-core.js';
const tr = (key, values) => t(`prompts.${key}`, values);
const recoveryKey = 'awiw.prompts.recovery.v1', archiveKey = 'awiw.prompts.conflict-copy.v1', migrationKey = 'awiw.prompts.migrated.v1';
const materialsPreferenceKey = 'awiw.prompts.materials.collapsed';
const workTabsKey = 'awiw.prompts.work-tabs.v1';
const readStored = key => { try { return JSON.parse(localStorage.getItem(key)); } catch { return null; } };
const writeStored = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; } };
const exportDocument = state => ({ format: 'awiw-prompts', schema_version: 1, exported_at: new Date().toISOString(), state });

export function createPrompts({ icon, escapeHtml, toast, navigate, openSource, openComfyPrompt, openImagePrompt }) {
  const e = value => escapeHtml(String(value ?? ''));
  const storedTabs=readStored(workTabsKey);
  let activeWorkId=typeof storedTabs?.activeId==='string'?storedTabs.activeId:uid();
  let draftWorkCreated=Boolean(typeof storedTabs?.activeId==='string'&&storedTabs.activeId),workClosed=storedTabs?.empty===true;
  if(!activeWorkId)activeWorkId=uid();
  let entryHome=true,entryHandoff=false;
  let entryNeedsNew=false,entryRestore=false,entryWorkId='',entryInitialized=false,transientWork=false,transientBefore=null;
  const hasRetainedWork=()=>draftWorkCreated&&!workClosed&&!promptWorkDeleted(collection,'draft',activeWorkId);
  const hasCurrentWork=()=>!entryHome&&hasRetainedWork();
  const transientCapacityBlocked=()=>transientWork&&collection.retainedDrafts.length>RETAINED_DRAFT_LIMIT;
  let workOrder=Array.isArray(storedTabs?.order)?storedTabs.order.filter(id=>typeof id==='string'):[];
  const closedWorkIds=new Set(Array.isArray(storedTabs?.closedIds)?storedTabs.closedIds.filter(id=>typeof id==='string'):[]);
  const permanentSavedDeletes=new Set();
  const savedNavigation = createAssetNavigationPanel({ key: 'prompts', externalResize: true });
  const ui = { leaf: 'prompt', material: 'styles', query: '', group: 'all', format: 'all', favorites: false, savedSource:'all',generatedRead:null,archiveScope:'made',archiveOpen:null,archiveRun:null, limit: 48, target: 'positive', position: 'end', strength: 'blend', board: '', selected: new Set(), undo: [], redo: [], editor: null, confirm: null, preview: null, randomHistory: false, randomFavorites: false, unitChannel: 'positive', unitLimit: 80, editView: 'text', composeView: 'edit', materialsOpen: readStored(materialsPreferenceKey)!==true, draftTextHeight: '', disclosures: {}, workPicker:false, workQuery:'', workName:null, saveDetails:false };
  let collection = { draft: createDraft(), retainedDrafts: [], archivedDrafts:[],workMetadata:normalizePromptWorkMetadata(), library: [], saved: [], boards: [], favorites: [], randomizer:normalizeRandomizer() }, catalog = { styles: [], colors: [], ...MATERIAL_CATALOG };
  let root, listeners, splitters, loading = true, initialized = false, bootPromise, revision = 0, dirty = false, savePromise, timer, saveError = '', conflicted = false, recovery = null, pendingAssets = [], sendingToComfy = false, notificationEpoch = 0;
  let workListRequest=null,workListSequence=0,workListLoading=false,workListError='',workListRemote=null,committedState=null,saveFailureStatus=0,pendingReferenceImage=null;
  let archiveCounts={},archiveDetail=null,archiveDetailError='',archiveAudio=null;
  // The automatic record reads as prompts with their runs; manual prompts,
  // favorites and Trash keep their own lists.
  const archiveMode=()=>ui.leaf==='saved'&&!ui.favorites&&['all','generated'].includes(ui.savedSource);
  const archiveKo=()=>getLocale()==='ko';
  let generatedItems=[],generatedTotal=0,generatedTotalAll=0,generatedBusy=false,generatedError='',generatedRequest=null,generatedSequence=0,generatedTimer=null,generatedSearchTimer=null;
  const references = createPromptReferences({ getReference:()=>hasCurrentWork()?collection.draft.reference:null, applyReference:(value,context)=>{
    if(value===null){mutateDraft(()=>detachDraftReference(collection.draft));return true;}
    try {
      const next=openReferenceDraft(collection,value,context);
      if(next!==collection){adoptWorkCollection(next);ui.undo=[];ui.redo=[];ui.selected.clear();changed();}else if(!hasCurrentWork()){draftWorkCreated=true;entryHome=false;workClosed=false;closedWorkIds.delete(activeWorkId);changed();}
      ui.composeView='edit';ui.editView='text';ui.leaf='prompt';refresh();return true;
    } catch(error){toast(error.code==='draft_limit'?tr('draftLimit'):error.message);return false;}
  }, toast });
  const promptAi = createPromptAi({ getDraft: () => ({ ...draftAiInput(collection.draft), subjectReplacement: collection.draft.subjectReplacement || '', negative: '' }), setSubjectReplacement, openCandidate: value => { ui.composeView = 'edit'; ui.editView = 'text'; return openHandoff(value); }, applyRefinement: (value,context) => {
    if(context?.input?.sourceSignature&&context.input.sourceSignature!==draftSourceSignature(collection.draft))throw new Error(tr('remixSourceChanged'));
    mutateDraft(()=>{finalizeDraft(collection.draft,{text:value.positive,authoring_format:value.authoring_format||collection.draft.authoring_format});ui.composeView='output';});return true;
  }, onExecutionChange:paintExecution, toast });
  async function api(route, body, method = body ? 'POST' : 'GET',options={}) {
    const response = await fetch(`/api/prompts/${route}`, { method,...options, ...(body ? { headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error?.message || data.message || response.statusText), { status: response.status });
    return data;
  }
  async function loadGenerated({append=false,quiet=false}={}){
    if(!root||ui.leaf!=='saved')return;
    if(quiet&&ui.archiveOpen){scheduleGeneratedRefresh();return;}
    generatedRequest?.abort();const request=generatedRequest=new AbortController(),sequence=++generatedSequence,query=ui.query,trashed=ui.savedSource==='trash',archive=archiveMode(),scope=ui.archiveScope;
    if(!quiet){generatedBusy=true;generatedError='';refresh();}
    try{
      const params=new URLSearchParams({q:query,trashed:String(trashed),offset:String(append?generatedItems.length:0),limit:String(append?48:Math.max(48,Math.min(generatedItems.length,100)))});
      if(archive)params.set('scope',scope);
      const value=await api((archive?'generated-groups?':'generated?')+params,undefined,'GET',{signal:request.signal});
      if(request.signal.aborted||sequence!==generatedSequence||!root||ui.leaf!=='saved'||query!==ui.query||trashed!==(ui.savedSource==='trash')||archive!==archiveMode()||scope!==ui.archiveScope)return;
      if(archive&&value.counts&&typeof value.counts==='object'){const next=Object.fromEntries(ARCHIVE_SCOPES.map(name=>[name,Number(value.counts[name])||0]));if(JSON.stringify(next)!==JSON.stringify(archiveCounts)){archiveCounts=next;if(quiet)refresh();}}
      const rows=Array.isArray(value.items)?value.items.filter(row=>/^generated_[a-f0-9]{64}$/.test(row?.id||'')):[];
      const next=append?[...new Map([...generatedItems,...rows].map(row=>[row.id,row])).values()]:rows,total=Math.max(next.length,Number(value.total)||0);
      const changed=JSON.stringify(next)!==JSON.stringify(generatedItems)||total!==generatedTotal||generatedBusy||Boolean(generatedError);
      generatedItems=next;generatedTotal=total;if(!query&&!trashed&&!archive)generatedTotalAll=total;generatedBusy=false;generatedError='';
      if(changed)refresh();
    }catch(error){if(request.signal.aborted||sequence!==generatedSequence)return;generatedBusy=false;generatedError=error.message;refresh();}
    finally{if(generatedRequest===request){generatedRequest=null;scheduleGeneratedRefresh();}}
  }
  function scheduleGeneratedRefresh(){clearTimeout(generatedTimer);if(root&&ui.leaf==='saved'&&!generatedError)generatedTimer=setTimeout(()=>{if(!document.hidden)void loadGenerated({quiet:true});else scheduleGeneratedRefresh();},5000);}
  async function openArchive(id,run=null){
    if(!isArchiveId(id))return;
    const context=notificationContext();ui.archiveOpen=id;ui.archiveRun=run;archiveDetailError='';if(archiveDetail?.item?.id!==id)archiveDetail=null;refresh();
    try{const value=await api('generated/'+encodeURIComponent(id)+'/runs');if(!notificationCurrent(context)||ui.archiveOpen!==id)return;archiveDetail=value;}
    catch(error){if(ui.archiveOpen!==id)return;archiveDetailError=error.message;}
    refresh();root?.querySelector('[data-focus="archive-close"]')?.focus({preventScroll:true});
  }
  function closeArchive(){
    const id=ui.archiveOpen;ui.archiveOpen=null;ui.archiveRun=null;archiveDetail=null;archiveDetailError='';refresh();
    root?.querySelector(`[data-focus="archive-open-${id}"]`)?.focus({preventScroll:true});
  }
  function playArchive(url){
    if(typeof url!=='string'||!url.startsWith('/api/'))return;
    if(archiveAudio?.dataset.src===url&&!archiveAudio.paused){archiveAudio.pause();return;}
    archiveAudio?.pause();archiveAudio=new Audio(url);archiveAudio.dataset.src=url;void archiveAudio.play().catch(error=>toast(error.message,{kind:'error'}));
  }
  async function readGenerated(id){
    if(!/^generated_[a-f0-9]{64}$/.test(id||''))return null;const value=await api('generated/'+encodeURIComponent(id));
    if(value.item?.id!==id||typeof value.item.positive!=='string')throw new Error(tr('generatedFailed'));return value.item;
  }
  async function changeGenerated(id,operation){
    await api('generated/'+encodeURIComponent(id)+(operation==='delete'?'':'/'+operation),{},operation==='delete'?'DELETE':'POST');
    ui.generatedRead=null;if(ui.archiveOpen===id){ui.archiveOpen=null;archiveDetail=null;}if(operation==='trash')generatedTotalAll=Math.max(0,generatedTotalAll-1);else if(operation==='restore')generatedTotalAll++;
    await loadGenerated();
  }
  function persistWorkTabs(){
    if(transientWork)return;
    const ids=[...(draftWorkCreated?[activeWorkId]:[]),...(collection.retainedDrafts||[]).map(item=>item.id)];
    workOrder=[...workOrder.filter(id=>ids.includes(id)),...ids.filter(id=>!workOrder.includes(id))];
    for(const id of closedWorkIds)if(!ids.includes(id))closedWorkIds.delete(id);
    if(hasRetainedWork())closedWorkIds.delete(activeWorkId);else if(draftWorkCreated)closedWorkIds.add(activeWorkId);
    writeStored(workTabsKey,{activeId:draftWorkCreated?activeWorkId:'',order:workOrder,closedIds:[...closedWorkIds],empty:!hasRetainedWork()});
  }
  function durableCollection(){
    if(!transientWork||!transientBefore)return collection;
    const state=structuredClone(collection);state.draft=structuredClone(transientBefore.draft);state.retainedDrafts=state.retainedDrafts.filter(row=>row.id!==transientBefore.activeId);state.workMetadata.currentId=transientBefore.created?transientBefore.activeId:null;return state;
  }
  function discardTransient(){
    if(!transientWork||!transientBefore)return;
    const before=transientBefore;collection.draft=before.draft;collection.retainedDrafts=collection.retainedDrafts.filter(row=>row.id!==before.activeId);activeWorkId=before.activeId;draftWorkCreated=before.created;workClosed=before.closed;transientWork=false;transientBefore=null;
  }
  function backup() { persistWorkTabs();writeStored(recoveryKey, { revision, dirty, state: durableCollection(), permanentSavedDeletes:[...permanentSavedDeletes],updated_at: new Date().toISOString() }); }
  function recordWork(saveKind='auto',type='draft',id=activeWorkId){
    if(type==='draft'&&id===activeWorkId&&transientCapacityBlocked())return false;
    if(type==='draft'&&id===activeWorkId){transientWork=false;transientBefore=null;}
    if(type==='draft')collection.workMetadata.currentId=activeWorkId;
    updatePromptWorkRecord(collection,type,id,{saveKind,updated_at:promptWorkTimestamp(collection)});
  }
  function adoptWorkCollection(next){
    entryHome=false;
    if(next===collection)return;
    const previous=collection,wasTransient=transientWork,previousIds=new Set(previous.retainedDrafts.map(item=>item.id));transientWork=false;transientBefore=null;
    const selected=previous.retainedDrafts.find(item=>!next.retainedDrafts.some(row=>row.id===item.id));
    const parked=next.retainedDrafts.find(item=>!previousIds.has(item.id));
    if(parked)parked.id=activeWorkId;
    else if(draftWorkCreated&&!wasTransient){if(next.retainedDrafts.length>=RETAINED_DRAFT_LIMIT)throw Object.assign(new Error(tr('draftLimit')),{code:'draft_limit'});next.retainedDrafts.push({id:activeWorkId,draft:structuredClone(previous.draft)});}
    activeWorkId=selected?.id||uid();draftWorkCreated=true;workClosed=false;closedWorkIds.delete(activeWorkId);collection=next;
    collection.workMetadata.currentId=activeWorkId;
    if(!collection.workMetadata.rows.some(row=>row.type==='draft'&&row.id===activeWorkId))recordWork();
  }
  function activateWorkDraft(id){
    if(promptWorkDeleted(collection,'draft',id))return;
    if(id===activeWorkId){if(draftWorkCreated&&!hasCurrentWork()){entryHome=false;workClosed=false;closedWorkIds.delete(id);changed();go('prompt');ui.workPicker=false;refresh();}return;}
    adoptWorkCollection(activateRetainedDraft(collection,id));
    ui.undo=[];ui.redo=[];ui.selected.clear();ui.composeView='edit';ui.editView='text';ui.workPicker=false;changed();go('prompt');
  }
  function openNewWork(draft=createDraft()){
    const before=transientWork?transientBefore:null,retained=before?collection.retainedDrafts.filter(row=>row.id!==before.activeId):collection.retainedDrafts;
    if(draftHasContent(draft)&&(before?before.created||draftHasContent(before.draft):draftWorkCreated||draftHasContent(collection.draft))&&retained.length>=RETAINED_DRAFT_LIMIT){toast(tr('draftLimit'));return false;}
    discardTransient();
    const previous={draft:structuredClone(collection.draft),activeId:activeWorkId,created:draftWorkCreated,closed:workClosed};
    if(draftWorkCreated||draftHasContent(collection.draft))collection.retainedDrafts.push({id:activeWorkId,draft:structuredClone(collection.draft)});
    collection.draft=draft;activeWorkId=uid();draftWorkCreated=true;entryHome=false;workClosed=false;workOrder.push(activeWorkId);ui.undo=[];ui.redo=[];ui.selected.clear();ui.composeView='edit';ui.editView='text';ui.workPicker=false;
    if(draftHasContent(draft)){recordWork();changed();}else{transientWork=true;transientBefore=previous;}go('prompt');return true;
  }
  function closeWorkDraft(id){
    const win=root?.ownerDocument?.defaultView,hash=win?.location.hash||'',query=new URLSearchParams(hash.split('?')[1]||'');
    if(query.get('work')===id){query.delete('work');win.history.replaceState(win.history.state,'',hash.split('?')[0]+(query.size?'?'+query:''));}
    if(id===activeWorkId&&transientWork){const closing=activeWorkId;discardTransient();workOrder=workOrder.filter(value=>value!==closing);ui.undo=[];ui.redo=[];ui.selected.clear();if(!hasRetainedWork()||closedWorkIds.has(activeWorkId))openNewWork();refresh();return;}
    if(id!==activeWorkId){if(collection.retainedDrafts.some(item=>item.id===id))closedWorkIds.add(id);persistWorkTabs();refresh();return;}
    const next=collection.retainedDrafts.find(item=>!closedWorkIds.has(item.id)&&!promptWorkDeleted(collection,'draft',item.id));
    if(next){const closing=activeWorkId;activateWorkDraft(next.id);closedWorkIds.add(closing);persistWorkTabs();refresh();}
    else {workClosed=true;closedWorkIds.add(activeWorkId);notificationEpoch++;ui.undo=[];ui.redo=[];ui.selected.clear();references.close();persistWorkTabs();openNewWork();refresh();}
  }
  function deleteWork(type,id){
    if(promptAi.execution().active||sendingToComfy){toast(workText('busy'));return;}
    if(promptWorkDeleted(collection,type,id))return;
    if(type==='saved'){
      if(!collection.saved.some(row=>row.id===id))return;
      updatePromptWorkRecord(collection,type,id,{deleted_at:promptWorkTimestamp(collection)});changed();refresh();return;
    }
    const current=id===activeWorkId&&draftWorkCreated,row=current?{id,draft:collection.draft}:collection.retainedDrafts.find(row=>row.id===id);
    if(!row)return;
    if(collection.archivedDrafts.length>=ARCHIVED_PROMPT_WORK_LIMIT){toast(tr('archiveLimit'));return;}
    collection.archivedDrafts.push({id,draft:structuredClone(row.draft)});collection.retainedDrafts=collection.retainedDrafts.filter(row=>row.id!==id);
    updatePromptWorkRecord(collection,'draft',id,{deleted_at:promptWorkTimestamp(collection)});closedWorkIds.add(id);notificationEpoch++;
    if(current){
      const next=collection.retainedDrafts.find(row=>!closedWorkIds.has(row.id)&&!promptWorkDeleted(collection,'draft',row.id));
      collection.draft=createDraft();draftWorkCreated=false;workClosed=true;collection.workMetadata.currentId=null;ui.undo=[];ui.redo=[];ui.selected.clear();references.close();
      if(next)activateWorkDraft(next.id);
    }
    changed();refresh();
  }
  function status() { return saveError || conflicted ? [saveError ? tr('failed', { error: saveError }) : '', conflicted ? tr('conflict') : ''].filter(Boolean).join('\n') : transientCapacityBlocked()?tr('draftLimit'):dirty || savePromise ? tr('saving') : transientWork ? tr('transientDraft') : tr('local'); }
  function saveWarning() { return saveError || conflicted ? `${iconButton('save-details',tr('saveAttention'),'circle-alert','','composer-save-warning is-error',false,'aria-haspopup="dialog"')}<span class="sr-only" role="alert">${e(status())}</span>` : ''; }
  function updateStatus() {
    const message=status(), failed=Boolean(saveError || conflicted);
    root?.querySelectorAll('[data-p-status]').forEach(node => {
      node.dataset.state=failed?'error':dirty || savePromise?'saving':transientWork?'idle':'saved';
      node.setAttribute('aria-busy',String(!failed && Boolean(dirty || savePromise)));
      node.title=workText('save')+' · '+message; node.dataset.composerTooltip=node.title;
    });
    root?.querySelectorAll('[data-p-save-warning]').forEach(slot => {
      const warningMessage=failed?message:'';
      if(slot.dataset.message!==warningMessage){slot.innerHTML=saveWarning();slot.dataset.message=warningMessage;}
      const control=slot.querySelector('[data-p-action="save-details"]');
      if(control){control.title=message;control.dataset.composerTooltip=message;}
    });
    paintExecution();
  }
  function paintExecution(view=promptAi.execution()) {
    const dock=root?.querySelector('[data-p-execution]'); if(!dock)return;
    dock.hidden=!hasCurrentWork();if(!hasCurrentWork())return;
    const isFinal=ui.composeView==='output', draft=collection.draft;
    const text=isFinal?draft.final?.text||'':composeDraftOutput(draft).positive;
    const idleDetail=tr('textLength',{count:Array.from(text).length})+' · '+tr('selectedCount',{count:(draft.materials||[]).filter(item=>item.enabled).length});
    paintComposerExecution(dock,{...view,title:view.active ? view.title : view.state==='failed' ? tr('executionFailed') : idleDetail,detail:view.active||view.state==='failed'?view.detail:'',progressLabel:tr('aiProgress')});
    const cancel=dock.querySelector('[data-p-execution-cancel]'); cancel.hidden=!view.active; cancel.disabled=!view.canCancel; cancel.dataset.pAiAction=view.cancelAction || 'cancel'; cancel.dataset.pAiValue=view.runId;
    for(const control of dock.querySelectorAll('[data-p-action=finalize]'))control.disabled=view.active || !composeDraftOutput(draft).positive.trim();
  }
  function changed() {if(draftWorkCreated&&!promptWorkDeleted(collection,'draft',activeWorkId))collection.workMetadata.currentId=activeWorkId; dirty = true; backup(); clearTimeout(timer); timer = setTimeout(() => void flush(), 550); updateStatus(); }
  async function flush() {
    clearTimeout(timer);
    if (!initialized || conflicted) return false;
    if (savePromise) return savePromise;
    if (!dirty) return true;
    savePromise = (async () => {
      try {
        while (dirty) {
          const state = structuredClone(durableCollection()), sendingRevision = revision,assetDeletes=[...permanentSavedDeletes]; dirty = false;
          try { const result = await api('state', { revision: sendingRevision, state,...(assetDeletes.length?{permanentSavedDeletes:assetDeletes}:{}) }, 'PUT'); revision = result.revision;committedState=structuredClone(result.state||state); saveError = '';saveFailureStatus=0;for(const id of assetDeletes)permanentSavedDeletes.delete(id); }
          catch (error) { dirty = true; saveError = error.message;saveFailureStatus=error.status||0; conflicted = error.status === 409; backup(); refresh(); return false; }
          backup();
        }
        return true;
      } finally { savePromise = null; updateStatus(); }
    })();
    return savePromise;
  }
  async function boot() {
    if (bootPromise) return bootPromise;
    bootPromise = (async () => {
      loading = true; saveError = '';
      try {
        const [stored, resources] = await Promise.all([api('state'), api('catalog')]);
        catalog = {...MATERIAL_CATALOG,...resources}; collection = stored.state; revision = stored.revision;committedState=structuredClone(stored.state);
        recovery = readStored(archiveKey);
        const kept = readStored(recoveryKey);
        if (kept?.dirty && kept.state) {
          if (kept.revision === revision) { collection = kept.state; dirty = true;for(const id of kept.permanentSavedDeletes||[])if(typeof id==='string')permanentSavedDeletes.add(id); }
          else { recovery = kept; writeStored(archiveKey, kept); }
        }
        if (!readStored(migrationKey)) {
          const prefix = 'awiw.prototype.v2.prompt.', draft = readStored(prefix + 'draft') || readStored('awiw.prototype.prompt');
          const old = { draft: draft || {}, boards: readStored(prefix + 'boards') || [], library: readStored(prefix + 'library') || [], saved: readStored(prefix + 'saved') || [] };
          if (draft || old.boards.length || old.library.length || old.saved.length) {
            if (dirty) { initialized = true; if (!(await flush())) throw new Error(saveError); }
            const imported = await api('import', { document: { format: 'awiw-browser-prompts-v2', state: old }, token: 'browser-v2-' + await digest(JSON.stringify(old)) });
            collection = imported.state; revision = imported.revision;committedState=structuredClone(imported.state);
          }
          writeStored(migrationKey, true); // Old prototype keys remain untouched.
        }
        collection.retainedDrafts ||= [];
        collection.archivedDrafts ||= [];
        collection.workMetadata=normalizePromptWorkMetadata(collection.workMetadata);
        if(collection.workMetadata.currentId)activeWorkId=collection.workMetadata.currentId;
        if(collection.archivedDrafts.some(row=>row.id===activeWorkId)||promptWorkDeleted(collection,'draft',activeWorkId)){draftWorkCreated=false;workClosed=true;}
        collection.randomizer ||= normalizeRandomizer();
        if(!draftWorkCreated&&draftHasContent(collection.draft))draftWorkCreated=true;
        initialized = true; loading = false; backup();
        for (const value of pendingAssets.splice(0)) openHandoff(value);
        applyEntry();
        refresh(); if(ui.leaf==='saved')void loadGenerated(); if (dirty) void flush();
      } catch (error) { loading = false; saveError = error.message; refresh(); }
      finally { bootPromise = null; }
    })();
    return bootPromise;
  }
  async function digest(value) { const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return [...new Uint8Array(bytes)].map(v => v.toString(16).padStart(2, '0')).join(''); }
  async function refreshWorkList(){
    workListRequest?.abort();const request=new AbortController(),sequence=++workListSequence,owner=root,epoch=notificationEpoch;
    workListRequest=request;workListLoading=true;workListError='';workListRemote=null;refresh();
    const currentRequest=()=>root===owner&&owner?.isConnected&&epoch===notificationEpoch&&sequence===workListSequence&&ui.workPicker&&!request.signal.aborted;
    try{
      if(savePromise)await savePromise;
      if(!currentRequest())return;
      const stored=await api('state',undefined,'GET',{signal:request.signal});
      // Typing can start an autosave while the GET is pending. Let that write
      // settle before comparing revisions or deciding whether edits conflict.
      if(savePromise)await savePromise;
      if(!currentRequest())return;
      if(!Number.isSafeInteger(stored?.revision)||!stored.state||!Array.isArray(stored.state.saved)||!Array.isArray(stored.state.retainedDrafts))throw new Error(tr('workListUnavailable'));
      if(stored.revision<=revision)return;
      const remote=structuredClone(stored.state);remote.archivedDrafts||=[];remote.workMetadata=normalizePromptWorkMetadata(remote.workMetadata);
      // A newer collection revision must never be attached to an older dirty
      // collection: its next autosave would silently replace the other writer.
      let next;
      try{
        next=mergePromptOpenWork({baseline:committedState,local:durableCollection(),remote,activeId:transientWork?transientBefore.activeId:activeWorkId,hasCurrentWork:transientWork?transientBefore.created:draftWorkCreated});
      }catch(error){
        if(error.code!=='PROMPT_OPEN_CONFLICT')throw error;
        workListRemote=remote;conflicted=true;dirty=true;clearTimeout(timer);backup();return;
      }
      if(transientWork){const draft=collection.draft;transientBefore={...transientBefore,draft:structuredClone(next.draft)};collection=next;if(transientBefore.created&&!collection.retainedDrafts.some(row=>row.id===transientBefore.activeId))collection.retainedDrafts.push({id:transientBefore.activeId,draft:structuredClone(next.draft)});collection.draft=draft;}else collection=next;
      revision=stored.revision;committedState=remote;dirty=!samePromptCollection(durableCollection(),remote);conflicted=false;if(saveFailureStatus===409){saveError='';saveFailureStatus=0;}backup();
      if(dirty){clearTimeout(timer);timer=setTimeout(()=>void flush(),550);}
    }catch(error){if(currentRequest()&&error.name!=='AbortError')workListError=error.message;}
    finally{if(currentRequest()){workListLoading=false;workListRequest=null;refresh();}}
  }
  function current() { return collection.draft.variants[collection.draft.authoring_format]; }
  function history() { ui.undo.push(structuredClone(collection.draft)); if (ui.undo.length > 60) ui.undo.shift(); ui.redo = []; }
  function syncHistoryButtons() { for(const key of ['undo','redo']){const control=root?.querySelector(`[data-p-action="${key}"]`);if(control)control.disabled=!ui[key].length;} }
  function setSubjectReplacement(value) {
    if(!hasCurrentWork()||transientCapacityBlocked())return;
    const next=String(value ?? '').slice(0,SUBJECT_REPLACEMENT_LIMIT);
    if(next===(collection.draft.subjectReplacement || ''))return;
    history();collection.draft.subjectReplacement=next;recordWork();changed();syncHistoryButtons();
    const field=root?.querySelector('[data-p-subject-replacement]');
    if(field && field.value!==next)field.value=next;
    const clear=root?.querySelector('[data-p-action="clear-subject-replacement"]');if(clear)clear.disabled=!next;
    const summary=root?.querySelector('[data-p-subject-summary]');if(summary)summary.textContent=subjectReplacementSummary();
    for(const control of root?.querySelectorAll('[data-p-action="finalize"]') || [])control.textContent=tr(draftNeedsRemix(collection.draft)?(ui.composeView==='output' && collection.draft.final?'remixAgain':'remixWithAi'):(ui.composeView==='output' && collection.draft.final?'updateFinal':'useAsFinal'));
    promptAi.syncDraft({subjectChanged:true});
  }
  function syncSendButtons() {
    root?.querySelectorAll('[data-p-action="send-final"], [data-p-action="saved-send"], [data-p-action="image-final"], [data-p-action="saved-image"]').forEach(control => {
      const item = ['saved-send','saved-image'].includes(control.dataset.pAction) ? find('saved', control.dataset.pValue) : collection.draft;
      control.disabled = sendingToComfy || !item?.final?.text?.trim();
    });
  }
  async function sendFinalToComfy(item, destination = openComfyPrompt) {
    if (sendingToComfy || typeof destination !== 'function' || typeof item?.final?.text !== 'string' || !item.final.text.trim()) return;
    const payload = { text: item.final.text, negativePrompt: draftOutput(item).negative, name: item.title || tr('untitled') }, sourceRoot = root, sourceLeaf = ui.leaf;
    sendingToComfy = true; syncSendButtons();
    try {
      backup();
      if (!(await flush()) || root !== sourceRoot || ui.leaf !== sourceLeaf) return;
      await destination(payload);
    } finally { sendingToComfy = false; syncSendButtons(); }
  }
  function mutateDraft(fn) { if(!hasCurrentWork()||transientCapacityBlocked())return false;history(); fn();recordWork(); ui.selected.clear(); changed(); refresh();return true; }
  function refresh() {
    if (!root?.isConnected) return;
    const active = root.contains(document.activeElement) ? document.activeElement : null;
    const focusKey = active?.dataset.focus, selection = active && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
    const navigationFocused = active?.hasAttribute?.('data-asset-navigation-toggle');
    const navigationScroll = root.querySelector('.asset-navigation-content')?.scrollTop;
    const draftText=root.querySelector('[data-p-scroll="draft-text"]');if(draftText?.style.height)ui.draftTextHeight=draftText.style.height;
    const scrolls = [...root.querySelectorAll('[data-p-scroll]')].map(node => [node.dataset.pScroll, node.scrollTop, node.scrollLeft]);
    for (const detail of root.querySelectorAll('[data-p-disclosure]')) ui.disclosures[detail.dataset.pDisclosure] = detail.open;
    const media=root.querySelector('[data-pa-media]');
    root.innerHTML = render(ui.leaf);
    const nextMedia=root.querySelector('[data-pa-media]');if(media&&nextMedia&&media.dataset.paMedia&&media.dataset.paMedia===nextMedia.dataset.paMedia)nextMedia.replaceWith(media);
    const composition=root.querySelector('[data-writing-layout="v2"] .p-composition-materials'),execution=root.querySelector('[data-p-execution]');
    if(composition&&execution)composition.append(execution);
    bindRoot(root, ui.leaf);
    for (const node of root.querySelectorAll('[data-p-scroll]')) { const saved = scrolls.find(([key]) => key === node.dataset.pScroll); if (saved) { node.scrollTop = saved[1]; node.scrollLeft = saved[2]; } }
    const navigationContent = root.querySelector('.asset-navigation-content');
    if (navigationContent && navigationScroll !== undefined) navigationContent.scrollTop = navigationScroll;
    if (focusKey) { const field = [...root.querySelectorAll('[data-focus]')].find(node => node.dataset.focus === focusKey); field?.focus({ preventScroll: true }); if (selection) try { field?.setSelectionRange(...selection); } catch {} }
    else if (navigationFocused) root.querySelector('[data-asset-navigation-toggle]:not([hidden])')?.focus({ preventScroll: true });
    const nextDraftText=root.querySelector('[data-p-scroll="draft-text"]');if(nextDraftText){if(ui.draftTextHeight)nextDraftText.style.height=ui.draftTextHeight;const saved=scrolls.find(([key])=>key==='draft-text');if(saved)nextDraftText.scrollTop=saved[1];}
  }
  const button = (action, label, value = '', extra = '', disabled = false) => `<button type="button" class="button ${extra}" data-p-action="${e(action)}" data-p-value="${e(value)}" ${disabled ? 'disabled' : ''}>${label}</button>`;
  const iconButton = (action, label, iconName, value = '', extra = '', disabled = false, attributes = '') => renderComposerIconButton({ icon:iconName, label, className:extra, disabled, attributes:`data-p-action="${e(action)}" data-p-value="${e(value)}" data-focus="${e(action+'-'+value)}" ${attributes}` });
  const empty = message => `<div class="empty-state"><p>${e(message)}</p></div>`;
  const formatLabel = format => tr(format === 'tags' ? 'tags' : 'natural');
  function go(leaf) { ui.query = ''; ui.limit = 48; ui.leaf = leaf === 'saved' ? 'saved' : 'prompt'; refresh(); }
  function favoriteButton(item, kind) { const active = MATERIAL_CATEGORIES.includes(kind) ? collection.favorites.includes(item.id) : item.favorite; return button('favorite', active ? '★' : '☆', `${kind}:${item.id}`, 'small-button').replace('<button ', `<button aria-pressed="${active}" aria-label="${e(tr(active ? 'unfavorite' : 'favorite'))}" `); }
  function matches(item) {
    const output = item.variants ? { ...composeDraftOutput(item), positive: savedText(item) } : item;
    const search = [item.name, item.title, item.group, item.description, item.text, item.content, output.positive, output.negative, ...(typeof item.tags?.[0] === 'string' && item.authoring_format ? item.tags : [])].join(' ').toLocaleLowerCase();
    const format=item.variants&&savedShowsFinal(item)?item.final.authoring_format:item.authoring_format;
    return search.includes(ui.query.toLocaleLowerCase()) && (!ui.favorites || collection.favorites.includes(item.id) || item.favorite) && (!format || ui.format === 'all' || format === ui.format);
  }
  function searchTools({ groups = false, formats = false, materials = false } = {}) {
    if(materials)return `<div class="p-material-search"><div class="p-material-search-row"><label class="search-field">${icon('search')}<input type="search" data-p-field="query" data-focus="query" value="${e(ui.query)}" placeholder="${e(tr('search'))}" aria-label="${e(tr('search'))}"></label>${iconButton('material-favorites',tr('favorites'),'star','','p-material-favorites',false,`aria-pressed="${ui.favorites}"`)}</div>${groups?`<select data-p-field="group" aria-label="${e(tr('allGroups'))}"><option value="all">${tr('allGroups')}</option>${[...new Set(catalog.styles.map(item=>item.group))].map(group=>`<option${group===ui.group?' selected':''}>${e(group)}</option>`).join('')}</select>`:''}</div>`;
    return `<div class="library-tools"><label class="search-field">${icon('search')}<input type="search" data-p-field="query" data-focus="query" value="${e(ui.query)}" placeholder="${e(tr('search'))}" aria-label="${e(tr('search'))}"></label>${groups ? `<select data-p-field="group" aria-label="${e(tr('allGroups'))}"><option value="all">${tr('allGroups')}</option>${[...new Set(catalog.styles.map(s => s.group))].map(group => `<option ${group === ui.group ? 'selected' : ''}>${e(group)}</option>`).join('')}</select>` : ''}${formats ? `<select data-p-field="format" aria-label="${e(tr('format'))}">${[['all', tr('allFormats')], ['natural', tr('natural')], ['tags', tr('tags')]].map(([key, label]) => `<option value="${key}" ${ui.format === key ? 'selected' : ''}>${label}</option>`).join('')}</select>` : ''}<label class="p-check"><input type="checkbox" data-p-field="favorites" ${ui.favorites ? 'checked' : ''}>${tr('favorites')}</label></div>`;
  }
  function targetControls() { return `<div class="prompt-v2-toolbar"><label class="sort-control">${tr('target')} <select data-p-field="target">${['positive','negative'].map(channel => `<option value="${channel}" ${ui.target === channel ? 'selected' : ''}>${tr(channel)}</option>`).join('')}</select></label><label class="sort-control">${tr('position')} <select data-p-field="position">${['start','end'].map(position => `<option value="${position}" ${ui.position === position ? 'selected' : ''}>${tr(position)}</option>`).join('')}</select></label></div>`; }
  function styleText(style) { return style[collection.draft.authoring_format].join(collection.draft.authoring_format === 'tags' ? ', ' : '\n'); }
  function colorText(color) { return color.strengths[ui.strength][collection.draft.authoring_format].join(collection.draft.authoring_format === 'tags' ? ', ' : '\n'); }
  function strengthControl() { return `<label class="sort-control">${tr('influence')} <select data-p-field="strength">${['hint','blend','theme'].map(strength => `<option value="${strength}" ${ui.strength === strength ? 'selected' : ''}>${tr(strength)}</option>`).join('')}</select></label>`; }
  function materialName(item) {return document.documentElement?.lang==='ko'&&item.nameKo?item.nameKo:item.name;}
  function materialPanel() {
    const selected=collection.draft.materials||[],kind=MATERIAL_CATEGORIES.includes(ui.material)?ui.material:'styles',randomizer=collection.randomizer;
    const items=(catalog[kind]||[]).filter(matches).filter(item=>kind!=='styles'||ui.group==='all'||item.group===ui.group);
    const rail=iconButton('toggle-materials',tr(materialsShown()?'hideMaterials':'showMaterials'),'chevron-right','','composer-region-rail',false,`aria-controls="p-materials" aria-expanded="${materialsShown()}" aria-pressed="${materialsShown()}"`).replace('</button>',`<span>${e(tr('materials'))}</span></button>`);
    return `<div class="p-materials-slot">${rail}<aside id="p-materials" class="materials-panel" aria-label="${e(tr('materials'))}">
      <header class="p-material-heading composer-panel-header"><div class="p-material-heading-label studio-workarea-heading"><span class="studio-kicker studio-workarea-kicker">${tr('studioMaterialsKicker')}</span><h2>${tr('materials')}</h2></div><div class="prompt-v2-toolbar">${button('randomize',icon('shuffle')+tr('shuffleOnce'),'','p-shuffle-once').replace('<button ',`<button title="${e(tr('shuffleOnceHelp'))}" `)}${iconButton('random-history',tr('randomHistory')+' · '+randomizer.history.length,'history','','composer-control-bare')}${iconButton('toggle-materials',tr(materialsShown()?'hideMaterials':'showMaterials'),'chevron-left','','composer-region-collapse panel-header-toggle',false,`aria-controls="p-materials" aria-expanded="${materialsShown()}" aria-pressed="${materialsShown()}"`)}</div></header>
      <div class="p-material-browser-head"><div class="p-material-kinds" aria-describedby="p-material-kind-help">${MATERIAL_CATEGORIES.map(key=>button('material',tr(key),key,`small-button ${kind===key?'primary':''}`).replace('<button ',`<button aria-pressed="${kind===key}" title="${e(tr(key==='styles'?'oneStyle':'oneMaterial'))}" `)).join('')}</div><span class="sr-only" id="p-material-kind-help">${tr('materialRule')}</span>${searchTools({groups:kind==='styles',materials:true})}</div>
      <div class="p-material-catalog" data-p-scroll="materials"><div class="p-material-grid" data-material-kind="${kind}">${items.slice(0,ui.limit).map(item=>{const chosen=selected.find(s=>s.sourceType===kind&&s.sourceId===item.id),illustration=materialIllustration(item);return `<article class="p-material-card ${chosen?'is-selected':''}"><button type="button" class="p-material-select" data-p-action="material-toggle" data-p-value="${kind}:${e(item.id)}" aria-pressed="${!!chosen}" aria-label="${e(tr(chosen?'remove':'add')+' · '+materialName(item))}">${item.preview?`<img src="${e(item.preview)}" alt="" loading="lazy">`:illustration||((item.colors||[]).length?`<span class="p-material-swatches">${item.colors.map(hex=>`<span style="background:${e(hex)}"></span>`).join('')}</span>`:`<span class="p-material-text-example">${e(item.text)}</span>`)}<span class="p-material-card-name">${e(materialName(item))}</span><span class="p-material-selection-mark" aria-hidden="true">${chosen?'✓':'+'}</span></button><div class="p-material-card-tools">${button('preview',tr('preview'),`${kind}:${item.id}`,'small-button')}${favoriteButton(item,kind)}</div></article>`;}).join('')||empty(tr('noMatches'))}</div>${items.length>ui.limit?button('more',tr('more'),'','small-button'):''}</div>
    </aside></div>`;
  }
  function randomHistoryDialog() {
    const state=collection.randomizer,history=state.history.filter(item=>!ui.randomFavorites||item.favorite);
    return `<dialog class="about-dialog p-dialog p-random-dialog" data-p-dialog><div class="panel-title"><h2>${tr('randomHistory')}</h2>${button('cancel',tr('close'),'','small-button')}</div><p class="muted small">${tr('randomHelp')}</p><div class="p-random-controls"><label class="p-check"><input type="checkbox" data-p-random-exclude ${state.excludePrevious?'checked':''}>${tr('excludePrevious')}</label><label class="p-check"><input type="checkbox" data-p-field="randomFavorites" ${ui.randomFavorites?'checked':''}>${tr('favorites')}</label></div><details class="p-shuffle-locks"><summary>${tr('shuffleLocks')}</summary><p class="muted small">${tr('shuffleLockHelp')}</p><div>${MATERIAL_CATEGORIES.map(key=>`<label class="p-check"><input type="checkbox" data-p-random-lock="${key}" ${state.locks.includes(key)?'checked':''}>${tr(key)}</label>`).join('')}</div></details><div class="p-random-entries">${[...history].reverse().map(item=>`<article><div><strong>${e(item.materials.find(m=>m.sourceType==='styles')?.name||tr('noStyle'))}</strong><p>${e(item.materials.filter(m=>m.enabled&&m.sourceType!=='styles').map(m=>m.name).join(' · '))}</p><small class="muted">${e(new Date(item.createdAt).toLocaleString())}</small></div><div class="prompt-v2-toolbar">${button('random-favorite',item.favorite?'★':'☆',item.id,'small-button').replace('<button ',`<button aria-pressed="${item.favorite}" aria-label="${e(tr(item.favorite?'unfavorite':'favorite'))}" `)}${button('random-restore',tr('restoreCombination'),item.id,'small-button')}</div></article>`).join('')||empty(tr('emptyRandomHistory'))}</div><div class="p-random-footer"><p class="muted small">${tr('randomCount',{count:state.history.length,limit:RANDOM_HISTORY_LIMIT})}</p><div class="prompt-v2-toolbar">${button('export',tr('export'),'','small-button')}${button('random-clear',tr('clearRandomHistory'),'','small-button',!state.history.length)}</div></div></dialog>`;
  }
  function unitBoard() {
    const channel = 'positive', parsed = current()[channel], selected = parsed.units.filter(unit => ui.selected.has(unit.id));
    return `<section class="output-panel p-unit-panel"><div class="panel-title"><h2>${tr('units')}</h2></div><div class="prompt-v2-toolbar">${button('unit-new', tr('newUnit'), channel, 'small-button')}${button('unit-select-all', selected.length === parsed.units.length && selected.length ? tr('clearSelection') : tr('selectAll'), '', 'small-button')}${button('clean', tr('clean'), channel, 'small-button', !parsed.units.length)}${collection.draft.authoring_format === 'tags' && parsed.units.some(u => u.kind === 'raw') ? button('split', tr('split'), channel, 'small-button') : ''}</div>${selected.length ? `<div class="prompt-v2-toolbar">${button('unit-copy', tr('copySelected'), channel, 'small-button')}${button('unit-enable', tr('enableSelected'), channel, 'small-button')}${button('unit-disable', tr('disableSelected'), channel, 'small-button')}${button('unit-delete-selected', tr('deleteSelected'), channel, 'small-button')}</div>` : ''}<div class="p-units">${parsed.units.slice(0, ui.unitLimit).map((unit, index) => `<article class="p-unit ${!unit.enabled ? 'is-disabled' : ''} ${ui.selected.has(unit.id) ? 'is-selected' : ''}" draggable="true" data-p-unit="${e(unit.id)}"><div class="p-unit-top"><input type="checkbox" data-p-select="${e(unit.id)}" ${ui.selected.has(unit.id) ? 'checked' : ''} aria-label="${e(tr('select'))} ${index + 1}"><span class="muted small">${unit.kind === 'raw' ? tr('raw') : index + 1}</span>${unit.provenance ? `<span class="p-provenance" title="${e(unit.provenance.name)}">${e(unit.provenance.name || unit.provenance.sourceType)}${unit.text !== unit.provenance.insertedText ? ` · ${tr('modified')}` : ''}</span>` : ''}<label class="p-check p-unit-enable"><input type="checkbox" data-p-enabled="${e(unit.id)}" ${unit.enabled ? 'checked' : ''}>${tr('enabled')}</label></div><p>${e(unit.text)}</p><div class="prompt-v2-toolbar">${button('unit-edit', tr('edit'), unit.id, 'small-button')}${button('unit-up', '↑', unit.id, 'small-button', index === 0).replace('<button ', `<button aria-label="${e(tr('up'))}" `)}${button('unit-down', '↓', unit.id, 'small-button', index === parsed.units.length - 1).replace('<button ', `<button aria-label="${e(tr('down'))}" `)}${unit.kind === 'tag' ? button('weight-down', '−', unit.id, 'small-button').replace('<button ', `<button aria-label="${e(tr('weightDown'))}" `) + button('weight-up', '+', unit.id, 'small-button').replace('<button ', `<button aria-label="${e(tr('weightUp'))}" `) : ''}${button('unit-delete', tr('remove'), unit.id, 'small-button')}</div></article>`).join('')}</div>${parsed.units.length > ui.unitLimit ? button('more-units', tr('more')) : ''}<p class="muted small">${tr('unitCount', { count: parsed.units.length })}</p>${parsed.diagnostics.map(key => `<p class="p-notice">${tr(key)}</p>`).join('')}</section>`;
  }
  function draftDeck() {
    persistWorkTabs();
    const drafts=[...(draftWorkCreated?[{id:activeWorkId,draft:collection.draft}]:[]),...collection.retainedDrafts],tabs=workOrder.filter(id=>!closedWorkIds.has(id)&&!promptWorkDeleted(collection,'draft',id)).map(id=>drafts.find(item=>item.id===id)).filter(Boolean);
    const tools=`<div class="p-work-quick">${iconButton('undo',tr('undo'),'undo-2','','',!ui.undo.length)}${iconButton('redo',tr('redo'),'redo-2','','',!ui.redo.length)}</div>${iconButton('analyze-reference',tr('analyzeReference'),'image')}<div class="p-ai-toolbar" data-p-ai-toolbar>${renderComposerIconButton({icon:'history',label:t('promptAi.candidates'),attributes:'data-p-ai-action="show-results"'})}</div><details class="p-work-more" data-p-disclosure="work-menu"${disclosureOpen('work-menu')}><summary>${icon('menu')}<span>${e(workText('more'))}</span></summary><div>${iconButton('go',tr('promptAssets'),'folder','saved')}${iconButton('rename-work',tr('renameWork'),'pencil')}${iconButton('duplicate-work',tr('duplicateWork'),'copy')}${renderComposerIconButton({icon:'sliders-horizontal',label:t('promptAi.settings'),attributes:'data-p-ai-action="settings"'})}${iconButton('import',tr('import'),'upload')}${iconButton('export',tr('export'),'download')}</div></details><input type="file" data-p-import accept="application/json,.json" hidden>`;
    return renderComposerWorkbar({kind:'prompt',tabs:tabs.map(item=>({id:item.id,title:item.draft.title||tr('untitled')})),activeId:hasCurrentWork()?activeWorkId:'',newAttributes:'data-p-action="new" data-focus="new-work"',openAttributes:'data-p-action="open-work" data-focus="open-work" aria-haspopup="dialog"',tabAttributes:id=>`data-p-action="activate-draft" data-p-value="${e(id)}" data-focus="work-tab-${e(id)}"`,closeAttributes:id=>`data-p-action="close-draft" data-p-value="${e(id)}"`,titleLabel:tr('openDrafts'),toolsHtml:hasCurrentWork()?tools:''}).replace('class="composer-work-tabs"','class="composer-work-tabs" data-p-scroll="drafts"');
  }
  function sourcePanel() {
    const snapshot = collection.draft.sourceSnapshot;
    if (!snapshot) return '';
    return `<details class="p-source-snapshot" data-p-disclosure="source"${disclosureOpen('source')}><summary data-focus="source-summary">${tr('sourceSnapshot')}${snapshot.source?`<span>${e(shortSummary(snapshot.source))}</span>`:''}</summary><p class="muted small">${tr('sourceSnapshotHelp')}</p>${['positive','negative'].filter(channel => snapshot[channel]).map(channel => `<h3>${tr(channel)}</h3><pre>${e(snapshot[channel])}</pre>`).join('')}${snapshot.reference && openSource ? button('open-source', tr('returnSource'), '', 'small-button') : ''}</details>`;
  }
  const disclosureOpen = key => ui.disclosures[key] ? ' open' : '';
  const shortSummary = value => String(value || '').trim().replace(/\s+/g,' ').slice(0,90) + (String(value || '').trim().replace(/\s+/g,' ').length > 90 ? '…' : '');
  const subjectReplacementSummary = () => collection.draft.subjectReplacement?.trim() ? shortSummary(collection.draft.subjectReplacement) : tr('optional');
  function editingSummary() {
    const off = current().positive.units.filter(unit => !unit.enabled).length;
    return [formatLabel(collection.draft.authoring_format), tr(ui.editView==='blocks'?'units':'textView'), off?tr('disabledBlocks',{count:off}):''].filter(Boolean).join(' · ');
  }
  function editingOptions(pressed) {
    return `<details class="p-editing-options" data-p-disclosure="editing"${disclosureOpen('editing')}><summary data-focus="editing-summary">${tr('advancedEditing')}<span>${e(editingSummary())}</span></summary><div class="p-draft-format"><label class="p-draft-format-label">${tr('draftFormat')} <select data-p-draft-format data-focus="draft-format" aria-label="${e(tr('draftFormat'))}" title="${e(tr('formatSwitchHint'))}">${['natural','tags'].map(format=>`<option value="${format}" ${format===collection.draft.authoring_format?'selected':''}>${formatLabel(format)}</option>`).join('')}</select></label><div class="prompt-v2-toolbar">${pressed('edit-view',tr('textView'),'text',ui.editView==='text')}${pressed('edit-view',tr('units'),'blocks',ui.editView==='blocks')}</div></div><p>${tr('sourceHint')}</p></details>`;
  }
  function selectedMaterialsPanel() {
    const materials=collection.draft.materials||[],active=materials.filter(item=>item.enabled),randomizer=collection.randomizer;
    return `<aside class="p-composition-materials p-selected-materials" data-p-scroll="selected" aria-labelledby="p-composition-title"><header class="p-composition-heading"><h2 id="p-composition-title">${tr('selectedMaterials')}</h2><span class="p-composition-count" data-active="${active.length}">${e(tr('activeMaterials',{active:active.length,total:materials.length}))}</span></header>${materials.length&&!active.length?`<p class="p-composition-status">${tr('materialsPaused')}</p>`:''}<div class="p-selected-material-chips">${materials.length?materials.map(item=>`<article class="p-selected-material ${item.enabled?'':'is-disabled'} ${item.sourceType==='colors'?'has-influence':''}"><label class="p-check"><input type="checkbox" data-p-material-enabled="${e(item.id)}" data-focus="material-enabled-${e(item.id)}" ${item.enabled?'checked':''}><span><small>${tr(item.sourceType)}</small><span class="p-composition-material-name" title="${e(item.name)}">${e(item.name)}</span></span></label><div class="p-composition-material-tools">${button('material-lock',tr(randomizer.locks.includes(item.sourceType)?'shuffleLocked':'shuffleUnlocked'),item.sourceType,'p-composition-lock').replace('<button ',`<button data-focus="material-lock-${e(item.sourceType)}" title="${e(tr('shuffleLockHelp'))}" aria-label="${e(tr('shuffleLockHelp')+' · '+tr(item.sourceType))}" aria-pressed="${randomizer.locks.includes(item.sourceType)}" `)}${iconButton('material-remove',tr('remove')+' · '+item.name,'x',item.id,'p-composition-remove')}</div>${item.sourceType==='colors'?`<label class="p-composition-influence"><span>${tr('influence')}</span><select data-p-material-strength="${e(item.id)}" data-focus="material-strength-${e(item.id)}" aria-label="${e(item.name+' · '+tr('influence'))}">${['hint','blend','theme'].map(value=>`<option value="${value}" ${item.strength===value?'selected':''}>${tr(value)}</option>`).join('')}</select></label>`:''}</article>`).join(''):`<p class="p-composition-empty">${tr('selectMaterialHint')}</p>`}</div>${subjectReplacementPanel()}<div class="p-composition-ai-settings">${button('ai-settings',icon('sliders-horizontal')+t('promptAi.settings'),'','small-button')}</div></aside>`;
  }
  function subjectReplacementPanel() {
    const value=collection.draft.subjectReplacement || '';
    return `<details class="p-subject-options" data-p-disclosure="subject"${disclosureOpen('subject')}><summary data-focus="subject-summary">${tr('subjectReplacement')}<span data-p-subject-summary>${e(subjectReplacementSummary())}</span></summary><section class="p-subject-replacement" aria-labelledby="p-subject-replacement-label"><div><label id="p-subject-replacement-label" for="p-subject-replacement">${tr('subjectReplacement')}</label>${button('clear-subject-replacement',tr('clearSubjectReplacement'),'','small-button',!value)}</div><textarea id="p-subject-replacement" data-p-subject-replacement data-focus="subject-replacement" rows="2" maxlength="${SUBJECT_REPLACEMENT_LIMIT}" placeholder="${e(tr('subjectReplacementPlaceholder'))}" aria-describedby="p-subject-replacement-help">${e(value)}</textarea><p id="p-subject-replacement-help">${tr('subjectReplacementHelp')}</p></section></details>`;
  }
  function outputPanel() {
    const draft=collection.draft, final=draft.final;
    return `<section class="p-final-body" data-p-scroll="output">${final ? `${finalIsStale(draft)?`<p class="p-notice" role="status">${tr('finalStale')}</p>`:''}<label class="prompt-field"><span>${tr('finalPrompt')} · ${formatLabel(final.authoring_format)}</span><textarea data-p-final data-focus="final" rows="12" maxlength="262144" spellcheck="false">${e(final.text)}</textarea></label>` : `<div class="p-final-empty"><h3>${tr('finalEmptyTitle')}</h3><p>${tr('finalEmptyHelp')}</p>${button('finalize',tr(draftNeedsRemix(draft)?'remixWithAi':'useAsFinal'),'','primary',!composeDraftOutput(draft).positive.trim())}</div>`}</section>`;
  }
  const materialsShown = () => ui.materialsOpen;
  function materialDivider() {
    const shown=materialsShown();
    return `<div class="composer-region-divider panel-resize-gap p-material-divider" data-p-material-divider><div class="composer-region-resize" data-p-materials-resize role="separator" tabindex="${shown?'0':'-1'}" aria-orientation="vertical" aria-label="${e(tr('resizeMaterials'))}" aria-controls="p-materials" aria-disabled="${!shown}"></div></div>`;
  }
  function compose() {
    const draft=collection.draft, isFinal=ui.composeView==='output', output=composeDraftOutput(draft);
    const pressed=(action,label,value,active,extra='')=>button(action,label,value,`small-button ${active?'primary':''} ${extra}`).replace('<button ',`<button data-focus="${action}-${value}" aria-pressed="${active}" `);
    return `<section class="p-compose" data-writing-layout="v2" data-p-compose>
      ${draftDeck()}
      <header class="studio-heading p-studio-heading"><div><span class="studio-kicker">${tr('studioKicker')}</span><h1>${tr('studioTitle')}</h1></div><p>${tr('studioHelp')}</p></header>
      ${transientCapacityBlocked()?`<p class="p-notice" role="status" id="p-capacity-help">${e(tr('draftLimit'))}</p>`:''}
      <div class="p-compose-body" data-p-scroll="compose"${transientCapacityBlocked()?' inert aria-disabled="true" aria-describedby="p-capacity-help"':''}>

      <div class="p-compose-grid" data-compose-view="${ui.composeView}" data-materials="${materialsShown()?'open':'closed'}">
        ${materialPanel()}
        ${materialDivider()}
        <section class="editor-panel p-compose-editor" aria-label="${e(tr('draftEditor'))}">
          <div class="p-editor-workarea" data-p-scroll="workarea"><div class="p-editor-writing studio-workarea-card" data-p-scroll="writing">
          <div class="p-editor-header"><div class="p-editor-identity"><span class="studio-kicker studio-workarea-kicker">${tr('studioWriting')}</span><input class="prompt-v2-title" data-p-draft="title" data-focus="title" value="${e(draft.title)}" maxlength="160" placeholder="${e(tr('promptTitle'))}" aria-label="${e(tr('title'))}"></div>
            <div class="p-editor-controls"><div class="p-compose-tabs" role="tablist" aria-label="${e(tr('draftAndFinal'))}">${[['edit','draftTab'],['output','finalTab']].map(([key,label])=>button('compose-view',tr(label),key,`small-button ${ui.composeView===key?'primary':''}`).replace('<button ',`<button role="tab" id="p-tab-${key}" aria-controls="p-compose-pane" aria-selected="${ui.composeView===key}" tabindex="${ui.composeView===key?'0':'-1'}" data-focus="compose-view-${key}" `)).join('')}</div>${isFinal?'':promptAi.renderDraftTools()}</div>
          </div>
<div class="p-compose-assistance">${promptAi.render({collapsed:true})}</div>
            <div id="p-compose-pane" role="tabpanel" aria-labelledby="p-tab-${ui.composeView}" class="p-active-pane">
              ${isFinal?outputPanel():`<div class="p-draft-body" data-p-scroll="editor">${sourcePanel()}${ui.editView==='blocks'?unitBoard():`<label class="prompt-field p-main-draft"><span>${tr('draftText')}</span><textarea id="p-positive" data-p-source="positive" data-focus="positive" data-p-scroll="draft-text" rows="9" maxlength="262144" spellcheck="false" placeholder="${e(tr('draftPlaceholder'))}">${e(renderPrompt(current().positive))}</textarea></label>`}<section class="p-draft-tools" aria-label="${e(tr('draftTools'))}">${editingOptions(pressed)}${(draft.materials||[]).some(m=>m.enabled)?`<details class="p-combination-preview" data-p-disclosure="combination"${disclosureOpen('combination')}><summary data-focus="combination-summary">${tr('combinedPreview')}</summary><pre>${e(output.positive)}</pre></details>`:''}</section></div>`}
            </div>
          </div>${selectedMaterialsPanel()}</div>

        </section>
      </div>
      </div>
      ${renderComposerExecution({label:tr('composeActions'),attributes:'data-p-execution',actions:`<button type="button" class="button" data-p-ai-action="cancel" data-p-execution-cancel hidden>${tr('cancel')}</button><div class="p-editor-actions"><span class="composer-save-warning-slot" data-p-save-warning>${saveWarning()}</span>${iconButton('copy-current',tr(isFinal?'copyFinal':'copyDraft'),'copy','','',isFinal?!draft.final:!draftOutput(draft).positive.trim())}${iconButton('save-current',workText('save'),'save','','',isFinal?!draft.final:!output.positive.trim(),'data-p-status aria-busy="false"')}${isFinal && typeof openImagePrompt === 'function' ? button('image-final',tr('createImage'),'','primary small-button',sendingToComfy || !draft.final?.text?.trim()) : ''}${isFinal && typeof openComfyPrompt === 'function' ? iconButton('send-final',tr('sendToComfy'),'workflow','','',sendingToComfy || !draft.final?.text?.trim()) : ''}${!isFinal?button('finalize',tr(draftNeedsRemix(draft)?'remixWithAi':'useAsFinal'),'','primary small-button',!output.positive.trim()):draft.final?button('finalize',tr(draftNeedsRemix(draft)?'remixAgain':'updateFinal'),'','small-button',!output.positive.trim()):''}</div>`})}
    </section>`;
  }
  const savedShowsFinal = item => (item.savedView || (item.final ? 'final' : 'draft')) === 'final' && !!item.final;
  const savedText = item => savedShowsFinal(item) ? item.final.text : draftOutput(item).positive;
  function savedCard(item) {
    const isFinal=savedShowsFinal(item),format=isFinal?item.final.authoring_format:item.authoring_format;
    const text=savedText(item),negative=draftOutput(item).negative,tags=Array.isArray(item.tags)?item.tags:[];
    const disclosure='saved-text-'+item.id;
    return `<article class="prompt-v2-card p-saved-card" data-p-saved="${e(item.id)}">
      <div class="p-card-heading"><div><div class="p-saved-card-labels"><span class="p-saved-kind ${isFinal?'is-final':'is-draft'}">${tr(isFinal?'finalTab':'draftTab')}</span><span class="p-saved-format">${formatLabel(format)}</span></div><h3>${e(item.title||tr('untitled'))}</h3></div>${favoriteButton(item,'saved')}</div>
      <div class="p-saved-card-text"><p class="prompt-v2-preview p-clamp">${e(text)}</p><details class="p-saved-reader" data-p-disclosure="${e(disclosure)}"${disclosureOpen(disclosure)}><summary data-focus="${e(disclosure)}">${tr('readPrompt')}${icon('chevron-down')}</summary><div class="p-saved-reader-content" data-p-scroll="${e(disclosure)}"><h4>${tr('positive')}</h4><pre>${e(text)}</pre>${negative?`<h4>${tr('negative')}</h4><pre>${e(negative)}</pre>`:''}</div></details></div>
      <div class="p-saved-card-meta"><span>${tr('selectedCount',{count:(item.materials||[]).length})}</span>${tags.length?`<div class="p-keywords">${tags.map(tag=>`<span>${e(tag)}</span>`).join('')}</div>`:''}</div>
      <div class="p-saved-card-actions">${button('saved-open',icon('pencil')+tr('open'),item.id,'small-button p-saved-open')}${button('saved-copy',icon('copy')+tr('copy'),item.id,'small-button',!text.trim())}${isFinal&&typeof openImagePrompt==='function'?button('saved-image',icon('image')+tr('createImage'),item.id,'small-button p-saved-image',sendingToComfy||!item.final.text?.trim()):''}</div>
      <div class="p-saved-card-tools">${button('saved-details',icon('pencil')+tr('assetDetails'),item.id,'small-button p-saved-metadata')}<span>${isFinal&&typeof openComfyPrompt==='function'?iconButton('saved-send',tr('sendToComfy'),'workflow',item.id,'p-saved-tool',sendingToComfy||!item.final.text?.trim()):''}${iconButton('delete',tr('remove'),'trash-2','saved:'+item.id,'p-saved-tool danger')}</span></div>
    </article>`;
  }
  function generatedCard(item){
    const kind=tr('generatedKind_'+item.kind),date=new Date(item.createdAt),created=Number.isFinite(date.getTime())?date.toLocaleString(getLocale()==='ko'?'ko-KR':'en-US'):'';
    return `<article class="prompt-v2-card p-saved-card p-generated-card" data-p-generated="${e(item.id)}"><div class="p-card-heading"><div><div class="p-saved-card-labels"><span class="p-saved-kind is-final">${e(tr('generatedPrompt'))}</span><span class="p-saved-format">${e(kind)}</span></div><h3>${e(item.title||tr('untitled'))}</h3></div></div><div class="p-saved-card-text"><p class="prompt-v2-preview p-clamp">${e(item.positive)}</p></div><div class="p-generated-origin"><span>${e(created)}</span>${item.model?`<span title="${e(item.model)}">${e(item.model)}</span>`:''}</div><div class="p-saved-card-actions">${button('generated-read',icon('circle-info')+tr('readPrompt'),item.id,'small-button')}${button('generated-copy',icon('copy')+tr('copy'),item.id,'small-button')}${button('generated-open',icon('pencil')+tr('open'),item.id,'small-button')}</div><div class="p-saved-card-tools">${item.deletedAt?button('generated-restore',tr('generatedRestore'),item.id,'small-button'):''}${iconButton(item.deletedAt?'generated-delete':'generated-trash',tr(item.deletedAt?'generatedPermanentDelete':'generatedTrash'),'trash-2',item.id,'p-saved-tool danger')}</div></article>`;
  }
  function archiveResults(){
    const ko=archiveKo();
    if(ui.archiveOpen)return renderArchiveStage({detail:archiveDetail,selected:ui.archiveRun,ko,esc:e,icon,error:archiveDetailError});
    const scopeLabel=ko?'같은 프롬프트는 하나로 묶고 몇 번 만들었는지 표시해요':'The same words are one prompt, with how many times they were run';
    return `<div class="parch-controls"><label class="search-field">${icon('search')}<input type="search" data-p-field="query" data-focus="query" value="${e(ui.query)}" placeholder="${e(ko?'프롬프트, 모델, 만든 곳 검색':'Search words, models or where it was made')}" aria-label="${e(tr('search'))}"></label>${renderArchiveTabs({scope:ui.archiveScope,counts:archiveCounts,ko,esc:e})}</div>
      <div class="p-saved-scroll asset-library-scroll parch-scroll" data-p-scroll="saved-results">${generatedError?`<p class="p-notice" role="alert">${e(generatedError)} ${button('generated-refresh',tr('retry'))}</p>`:''}<div class="parch-grid">${generatedItems.map(item=>renderArchiveCard(item,{esc:e,icon,ko})).join('')||(generatedBusy?empty(tr('loading')):empty(ui.query.trim()?tr('noMatches'):tr('generatedEmpty')))}</div>${generatedItems.length<generatedTotal?`<div class="parch-more">${button('more',ko?'더 보기':'Show more','','',generatedBusy)}</div>`:''}</div>
      <footer class="asset-list-footer"><p class="results-meta" role="status" aria-live="polite" title="${e(scopeLabel)}">${e(ko?`프롬프트 ${generatedTotal.toLocaleString()}개`:`${generatedTotal.toLocaleString()} prompts`)}</p><div class="asset-list-pagination">${button('generated-refresh',tr('refreshArchive'),'','small-button',generatedBusy)}</div></footer>`;
  }
  function browse() {
    const manual=['generated','trash'].includes(ui.savedSource)?[]:collection.saved.filter(matches),automatic=ui.savedSource==='manual'||ui.favorites||ui.format==='tags'?[]:generatedItems;
    const items=[...manual.map(item=>({item,type:'manual',date:item.updated_at||''})),...automatic.map(item=>({item,type:'generated',date:item.createdAt||''}))].sort((a,b)=>b.date.localeCompare(a.date));
    const total=manual.length+(ui.savedSource==='manual'||ui.favorites||ui.format==='tags'?0:generatedTotal),selectedScope=ui.favorites?'favorites':ui.savedSource;
    const emptyKey=ui.query.trim()||ui.favorites||ui.format!=='all'?'noMatches':ui.savedSource==='trash'?'generatedTrashEmpty':ui.savedSource==='generated'?'generatedEmpty':ui.savedSource==='manual'?'emptySaved':'emptyAllSaved';
    const navigationItem = (value, label, count) => `<button type="button" class="p-saved-scope${selectedScope===value ? ' is-active' : ''}" data-asset-navigation-item data-p-action="saved-scope" data-p-value="${value}" data-focus="saved-scope-${value}" aria-pressed="${selectedScope===value}"><span>${e(label)}</span><span>${count}</span></button>`;
    const archived=Object.values(archiveCounts).length?archiveCounts.made+archiveCounts.edit:generatedTotalAll;
    const content = `<nav aria-label="${e(tr('promptAssets'))}">${navigationItem('all', archiveKo()?'생성 기록':'Generation record', archived)}${navigationItem('manual',tr('manualPrompts'),collection.saved.length)}${navigationItem('favorites', tr('favorites'), collection.saved.filter(item => item.favorite || collection.favorites.includes(item.id)).length)}</nav><p class="p-saved-navigation-help">${tr('generatedHelp')}</p><button type="button" class="p-saved-scope" data-asset-navigation-item data-p-action="saved-scope" data-p-value="trash" aria-pressed="${selectedScope==='trash'}">${icon('trash-2')}<span>${e(tr('generatedTrash'))}</span></button>`;
    const actions = renderAssetNavigationActions({
      primary: button('go', tr('openComposer'), 'prompt', 'small-button'),
      tools: `${button('import', tr('import'), '', 'small-button')}${button('export', tr('export'), '', 'small-button')}`,
      accessory: '<input type="file" data-p-import accept="application/json,.json" hidden>',
    });
    return `<header class="studio-prompts-heading"><div><span class="studio-kicker">${tr('libraryKicker')}</span><h1>${tr('libraryHeading')}</h1></div><p>${tr('libraryIntro')}</p></header><section class="p-saved-workspace" ${savedNavigation.layoutAttributes()}>
      ${savedNavigation.render({ id: 'prompts-navigation', label: tr('promptAssets'), content, actions, icon, escapeHtml: e })}
      ${savedNavigation.renderResizeGap({id:'prompts-navigation'})}
      <div class="p-saved-results" data-asset-list-region="prompts">
        ${archiveMode()?'':`<div class="asset-browse-controls"><div class="asset-library-toolbar"><label class="search-field">${icon('search')}<input type="search" data-p-field="query" data-focus="query" value="${e(ui.query)}" placeholder="${e(tr('search'))}" aria-label="${e(tr('search'))}"></label></div><div class="asset-library-filters"><label><span>${tr('format')}</span><select data-p-field="format" data-focus="saved-format" aria-label="${e(tr('format'))}">${[['all', tr('allFormats')], ['natural', tr('natural')], ['tags', tr('tags')]].map(([key, label]) => `<option value="${key}" ${ui.format === key ? 'selected' : ''}>${label}</option>`).join('')}</select></label></div></div>`}
        ${archiveMode()?archiveResults():`<div class="p-saved-scroll asset-library-scroll" data-p-scroll="saved-results">${generatedError?`<p class="p-notice" role="alert">${e(generatedError)} ${button('generated-refresh',tr('retry'))}</p>`:''}<div class="prompt-v2-grid">${items.slice(0,ui.limit).map(row=>row.type==='generated'?generatedCard(row.item):savedCard(row.item)).join('')||(generatedBusy?empty(tr('loading')):empty(tr(emptyKey)))}</div></div>
        <footer class="asset-list-footer"><p class="results-meta" role="status" aria-live="polite">${tr('results', { count: total })}</p><div class="asset-list-pagination">${button('generated-refresh',tr('refreshArchive'),'','small-button',generatedBusy)}${total>ui.limit?button('more', tr('more'),'','',generatedBusy):''}</div></footer>`}
      </div>
    </section>`;
  }
  function find(kind, id) { return kind === 'scratch' ? collection.boards.flatMap(b => b.cards).find(c => c.id === id) : (catalog[kind] || collection[kind] || []).find(item => item.id === id); }
  function findValue(value) { const colon = value.indexOf(':'); const kind = value.slice(0, colon), id = value.slice(colon + 1); return { kind, item: find(kind, id) }; }
  function dialog() {
    const confirm = ui.confirm, ed = ui.editor, preview = ui.preview;
    if(ui.generatedRead){const item=ui.generatedRead;return `<dialog class="about-dialog p-dialog p-generated-dialog" data-p-dialog><div class="panel-title"><h2>${e(item.title)}</h2>${iconButton('cancel',tr('close'),'x')}</div><p class="p-notice">${e(tr('generatedExact'))}</p>${(item.channels||[]).map(channel=>`<section><h3>${e(tr('generatedChannel_'+channel.name))}</h3><pre>${e(channel.text)}</pre></section>`).join('')}<div class="p-generated-output-links">${(item.outputs||[]).map(output=>output.assetId?`<a class="button" href="#assets/${output.mediaType==='audio'?'music':output.mediaType==='video'?'videos':'images'}?asset=${encodeURIComponent(output.assetId)}">${icon(output.mediaType==='audio'?'music':output.mediaType==='video'?'video':'image')}${e(output.filename||tr('generatedOutput'))}</a>`:`<a class="button" href="${e(output.url)}" target="_blank" rel="noopener">${icon('arrow-up-right')}${e(output.filename||tr('generatedOutput'))}</a>`).join('')}</div><div class="dialog-actions">${button('generated-copy',tr('copy'),item.id)}${button('generated-open',tr('openComposer'),item.id,'primary')}</div></dialog>`;}
    if(ui.saveDetails && (saveError || conflicted))return `<dialog class="about-dialog p-dialog composer-work-dialog" data-p-dialog aria-labelledby="p-save-error-title"><div class="panel-title"><h2 id="p-save-error-title">${tr('saveAttention')}</h2>${iconButton('cancel',tr('close'),'x')}</div>${saveError?`<pre class="composer-save-error-detail" data-p-save-error-detail>${e(tr('failed',{error:saveError}))}</pre>`:''}${conflicted?`<p>${tr('conflict')}</p>`:''}<div class="dialog-actions">${button('export',tr('exportRecovery'))}${button(conflicted?'merge-current':'retry',tr(conflicted?'recover':'retry'),'','primary')}</div></dialog>`;
    if(ui.workPicker){
      const source=workListRemote||collection,query=ui.workQuery.toLocaleLowerCase(),busy=promptAi.execution().active||sendingToComfy||Boolean(workListRemote);
      const currentId=workListRemote?source.workMetadata.currentId:draftWorkCreated&&!transientWork?activeWorkId:null;
      const drafts=[...(currentId?[{id:currentId,draft:source.draft}]:[]),...source.retainedDrafts];
      const savedDescription=(row,type)=>{
        const record=type==='draft'?row.draft:row,isFinal=savedShowsFinal(record);
        const text=isFinal?record.final.text:record.variants?composeDraftOutput(record).positive:record.positive||record.text||'';
        return {title:record.title,snapshot:{text,authoring_format:isFinal?record.final.authoring_format:record.authoring_format,savedView:isFinal?'final':'draft'}};
      };
      const matches=(row,type)=>!promptWorkDeleted(source,type,row.id)&&savedWorkMatches('prompt',savedDescription(row,type),query);
      const draftRows=drafts.filter(row=>matches(row,'draft')),savedRows=source.saved.filter(row=>matches(row,'saved'));
      const rowMarkup=(row,type)=>{
        const record=promptWorkRecord(source,type,row.id),stamp=record.updated_at||(type==='saved'?row.updated_at:'');
        return renderSavedWorkRow({id:type+':'+row.id,title:type==='draft'?row.draft.title:row.title,description:describeSavedWork('prompt',savedDescription(row,type)),saveKind:record.saveKind,date:stamp?new Date(stamp).toLocaleString(getLocale()):'',disabled:busy,detail:tr(type==='draft'?'workingDrafts':'promptAssets'),openAttributes:`data-p-action="${type==='draft'?'activate-draft':'saved-open'}" data-p-value="${e(row.id)}"`,deleteAttributes:`data-p-action="delete-work" data-p-value="${e(type+':'+row.id)}"`});
      };
      const rows=[...draftRows.map(row=>({row,type:'draft'})),...savedRows.map(row=>({row,type:'saved'}))].sort((a,b)=>{const stamp=value=>{const record=promptWorkRecord(source,value.type,value.row.id);return record.updated_at||value.row.updated_at||'';};return stamp(b).localeCompare(stamp(a));});
      const notice=workListLoading?`<p role="status" data-p-work-list-loading>${tr('loading')}</p>`:workListError?`<p role="alert" data-p-work-list-error>${e(workListError)}</p>${button('open-work',tr('retry'))}`:workListRemote?`<p role="alert" data-p-work-list-conflict>${tr('conflict')}</p><div class="dialog-actions">${button('export',tr('exportRecovery'))}${button('merge-current',tr('recover'))}</div>`:'';
      return `<dialog class="about-dialog p-dialog composer-work-dialog composer-saved-work-dialog" data-p-dialog aria-labelledby="p-open-work-title"><div class="composer-saved-work-body"><header><h2 id="p-open-work-title">${e(workText('open'))}</h2>${iconButton('cancel',workText('cancel'),'x')}</header><label class="composer-saved-work-search">${icon('search')}<input type="search" data-p-work-query data-focus="work-query" value="${e(ui.workQuery)}" placeholder="${e(workText('search'))}" aria-label="${e(workText('search'))}" autofocus></label>${notice}<div class="composer-work-dialog-list">${rows.map(({row,type})=>rowMarkup(row,type)).join('')||`<p class="composer-saved-work-empty">${e(workText(query?'noMatches':'empty'))}</p>`}</div></div></dialog>`;
    }
    if(ui.workName!==null)return `<dialog class="about-dialog p-dialog composer-work-dialog" data-p-dialog aria-labelledby="p-work-name-title"><h2 id="p-work-name-title">${tr('renameWork')}</h2><label class="prompt-field">${tr('title')}<input data-p-work-name maxlength="160" value="${e(ui.workName)}" autofocus></label><div class="dialog-actions">${button('cancel',tr('cancel'))}${button('confirm-work-name',tr('save'),'','primary')}</div></dialog>`;
    if(ui.randomHistory)return randomHistoryDialog();
    if (confirm) return `<dialog class="about-dialog p-dialog" data-p-dialog><h2>${e(confirm.title)}</h2><p>${e(confirm.message)}</p><div class="dialog-actions">${button('cancel', tr('cancel'))}${button('confirm', tr('confirm'), '', 'primary')}</div></dialog>`;
    if (ed?.kind === 'saved-details') return `<dialog class="about-dialog p-dialog p-saved-details-dialog" data-p-dialog aria-labelledby="p-saved-details-title"><div class="panel-title"><h2 id="p-saved-details-title">${tr('assetDetails')}</h2>${iconButton('cancel',tr('close'),'x')}</div><p class="muted small">${tr('assetDetailsHelp')}</p><label class="prompt-field">${tr('title')}<input data-p-edit="title" value="${e(ed.title)}" maxlength="160" autofocus></label><label class="prompt-field">${tr('keywords')}<input data-p-edit="tags" value="${e(ed.tags || '')}" maxlength="2000"></label><div class="dialog-actions">${button('cancel',tr('cancel'))}${button('editor-save',tr('save'),'','primary')}</div></dialog>`;
    if (ed) return `<dialog class="about-dialog p-dialog" data-p-dialog><h2>${tr(ed.kind === 'board' ? 'board' : ed.kind === 'scratch' ? 'card' : ed.kind === 'unit' ? 'edit' : ed.kind === 'saved' ? 'saved' : 'library')}</h2>${ed.kind !== 'unit' ? `<label class="prompt-field">${tr('title')}<input data-p-edit="title" value="${e(ed.title)}" maxlength="160" autofocus></label>` : ''}${ed.kind !== 'board' ? `<label class="prompt-field">${tr('content')}<textarea data-p-edit="content" rows="8" maxlength="262144">${e(ed.content)}</textarea></label>` : ''}${['library','scratch'].includes(ed.kind) ? `<label class="sort-control">${tr('format')} <select data-p-edit="authoring_format">${['natural','tags'].map(format => `<option value="${format}" ${ed.authoring_format === format ? 'selected' : ''}>${tr(format)}</option>`).join('')}</select></label>` : ''}${['library','scratch','saved'].includes(ed.kind) ? `<label class="prompt-field">${tr('keywords')}<input data-p-edit="tags" value="${e(ed.tags || '')}" maxlength="2000"></label>` : ''}${ed.kind === 'saved' ? `<label class="prompt-field">${tr('negative')}<textarea data-p-edit="negative" rows="4">${e(ed.negative)}</textarea></label>` : ''}${ed.kind === 'scratch' ? `<div class="prompt-v2-toolbar"><label>${tr('moveBoard')} <select data-p-edit="board">${collection.boards.map(b => `<option value="${e(b.id)}" ${b.id === ed.board ? 'selected' : ''}>${e(b.name)}</option>`).join('')}</select></label><label>${tr('cardColor')} <select data-p-edit="color">${['sand','rose','sage','sky','violet','slate'].map(color => `<option ${ed.color === color ? 'selected' : ''}>${color}</option>`).join('')}</select></label></div>` : ''}<div class="dialog-actions">${button('cancel', tr('cancel'))}${button('editor-save', tr('save'), '', 'primary')}</div></dialog>`;
    if (preview) {
      const { kind, item } = preview, text = kind === 'styles' ? styleText(item) : kind === 'colors' ? colorText(item) : item.text || item.content;
      const incompatible = ['library','scratch'].includes(kind) && item.authoring_format !== collection.draft.authoring_format;
      return `<dialog class="about-dialog p-dialog p-preview-dialog" data-p-dialog><div class="panel-title"><h2>${e(item.name || item.title)}</h2>${favoriteButton(item, kind)}</div>${item.preview ? `<img class="p-preview-image" src="${e(item.preview)}" alt="${e(item.name)}">` : ''}${kind === 'colors' ? strengthControl() : ''}<p class="prompt-v2-preview">${e(text)}</p>${incompatible ? `<p class="p-notice">${tr('formatMismatch')}</p>` : ''}<div class="dialog-actions">${button('cancel', tr('close'))}${['library','scratch'].includes(kind) ? button('replace-item', tr('replaceSelectedChannel'), `${kind}:${item.id}`, '', incompatible) : ''}${button('material-toggle', tr((collection.draft.materials||[]).some(m=>m.sourceType===kind&&m.sourceId===item.id)?'remove':'add'), `${kind}:${item.id}`, 'primary', incompatible)}</div></dialog>`;
    }
    return '';
  }
  function render(nextLeaf = ui.leaf) {
    if (nextLeaf) ui.leaf = nextLeaf === 'saved' ? 'saved' : 'prompt';
    if (loading || !initialized) return `<div class="prompt-v2">${empty(loading ? tr('loading') : saveError)}${!loading ? button('retry', tr('retry')) : ''}</div>`;
    return `<div class="prompt-v2 p-workspace${ui.leaf==='saved'?' p-library-workspace':''}">${saveError ? `<div class="prompt-v2-toolbar">${ui.leaf==='saved'?`<span class="composer-save-warning-slot" data-p-save-warning>${saveWarning()}</span>`:''}${button(conflicted ? 'merge-current' : 'retry', tr(conflicted ? 'recover' : 'retry'))}${button('export', tr('exportRecovery'))}</div>` : ''}${recovery ? `<aside class="p-notice"><p>${tr('recovery')}</p><div class="prompt-v2-toolbar">${button('recover', tr('recover'))}${button('export-recovery', tr('exportRecovery'))}${button('dismiss-recovery', tr('dismissRecovery'))}</div></aside>` : ''}${ui.leaf === 'prompt' ? hasCurrentWork()?compose():startPage() : browse()}${dialog()}</div>`;
  }
  function recentPromptWorks(){
    const drafts=[...(draftWorkCreated?[{id:activeWorkId,draft:collection.draft}]:[]),...collection.retainedDrafts];
    return [...drafts.map(row=>({...row,type:'draft',title:row.draft.title})),...collection.saved.map(row=>({...row,type:'saved'}))].map((row,index)=>{
      const record=promptWorkRecord(collection,row.type,row.id);
      const value=row.draft||row,output=value.variants?draftOutput(value):value,text=[output.positive||output.final?.text||output.text,output.negative].filter(Boolean).join('\n');
      return {...row,workId:row.id,id:'prompt_recent_'+index,title:row.title||tr('untitled'),updatedAt:record.updated_at||row.updated_at||row.created_at,deletedAt:record.deleted_at,...(text?{preview:{type:'text',text}}:{})};
    });
  }
  function startPage(){return `<div class="p-empty-workspace">${draftDeck()}${renderComposerStart({kind:'prompt',openAttributes:'data-p-action="open-work" aria-haspopup="dialog"',choices:[{label:composerStartText('writePrompt'),description:composerStartText('writePromptHelp'),icon:'pencil',attributes:'data-p-action="new"'},{label:composerStartText('imagePrompt'),description:composerStartText('imagePromptHelp'),icon:'image',attributes:'data-p-action="analyze-reference"'}],contentHtml:renderComposerRecentWorks({kind:'prompt',items:recentPromptWorks(),icon:'file-text',attributesFor:row=>`data-p-action="${row.type==='draft'?'activate-draft':'saved-open'}" data-p-value="${e(row.workId)}"`})})}</div>`;}
  function ask(title, message, apply, values = {}) { ui.preview = null; ui.editor = null; ui.confirm = { title: tr(title, values), message: tr(message, values), apply }; refresh(); }
  function replaceDraft(draft) {
    const apply = () => { mutateDraft(() => { collection.draft = structuredClone(draft); ui.composeView='edit'; ui.editView='text'; }); go('prompt'); };
    if (draftHasContent(collection.draft)) ask('replaceTitle', 'replaceHelp', apply); else apply();
  }
  function openHandoff(value) {
    if(transientCapacityBlocked()){toast(tr('draftLimit'),{kind:'error'});return false;}
    entryNeedsNew=false;entryWorkId='';
    try {
      const next = openImportedDraft(collection, value);
      if (next !== collection) { adoptWorkCollection(next); ui.undo = []; ui.redo = []; ui.selected.clear(); ui.composeView = 'edit'; ui.editView = 'text'; changed(); }
      else if(!hasCurrentWork()){draftWorkCreated=true;entryHome=false;workClosed=false;closedWorkIds.delete(activeWorkId);changed();}
      ui.leaf = 'prompt'; refresh(); return true;
    } catch (error) { toast(error.code === 'draft_limit' ? tr('draftLimit') : error.message); return false; }
  }
  function replaceItem(kind, item) {
    if (!item) return;
    if (item.authoring_format !== collection.draft.authoring_format) { toast(tr('formatMismatch')); return; }
    const channel = ui.target, text = item.text ?? item.content, active = current()[channel];
    const apply = () => { mutateDraft(() => { collection.draft = replaceDraftChannel(collection.draft, text, { channel, authoringFormat: item.authoring_format, sourceType: kind, sourceId: item.id, name: item.title }); }); go('prompt'); };
    if (active.units.length || active.boundaries.some(Boolean)) ask('replaceChannelTitle', 'replaceChannelHelp', apply, { channel: tr(channel) }); else { ui.preview = null; apply(); }
  }
  function addItem(kind, item) {
    if (!item) return;
    if (MATERIAL_CATEGORIES.includes(kind)) {
      const text=kind==='styles'?styleText(item):kind==='colors'?colorText(item):(item[collection.draft.authoring_format]||[item.text]).join(collection.draft.authoring_format==='tags'?', ':'\n');
      ui.preview=null;
      mutateDraft(()=>{collection.draft=addDraftMaterial(collection.draft,{sourceType:kind,sourceId:item.id,name:item.name,text,authoring_format:collection.draft.authoring_format,enabled:true,...(kind==='colors'?{strength:ui.strength}:{})});});
      return;
    }
    if (['library','scratch','saved'].includes(kind) && item.authoring_format !== collection.draft.authoring_format) { toast(tr('formatMismatch')); return; }
    const value = kind === 'styles' ? styleText(item) : kind === 'colors' ? colorText(item) : kind === 'saved' ? draftOutput(item)[ui.target] : item.text || item.content;
    if (!value) return; ui.preview = null;
    mutateDraft(() => { current()[ui.target] = insertMaterial(current()[ui.target], value, { position: ui.position, sourceType: kind, sourceId: item.id, name: item.name || item.title }); });
  }
  const notificationContext = () => ({ root, epoch: notificationEpoch, workId: activeWorkId, leaf: ui.leaf });
  const notificationCurrent = context => root === context.root && context.root?.isConnected && notificationEpoch === context.epoch && activeWorkId === context.workId && ui.leaf === context.leaf;
  async function copy(value) {
    const context = notificationContext();
    try { await navigator.clipboard.writeText(value); if (notificationCurrent(context)) toast(tr('copied'), { kind: 'success' }); }
    catch { if (notificationCurrent(context)) toast(tr('copyFailed'), { kind: 'error' }); }
  }
  async function saveManually() {
    const context = notificationContext(), saved = await flush();
    if (notificationCurrent(context)) toast(saved ? tr('savedNotice') : saveError ? tr('failed', { error: saveError }) : tr('conflict'), { kind: saved ? 'success' : 'error' });
    return saved;
  }
  const combined = output => [output.positive, output.negative ? `Negative prompt: ${output.negative}` : ''].filter(Boolean).join('\n\n');
  function download(document, name = 'awiw-prompts.json') {
    const link = window.document.createElement('a'), url = URL.createObjectURL(new Blob([JSON.stringify(document, null, 2)], { type: 'application/json' }));
    link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  function openEditor(kind, item = {}) {
    const output = kind === 'saved' && item.variants ? draftOutput(item) : item;
    ui.editor = { kind, id: item.id, title: item.title || '', content: item.text ?? item.content ?? output.positive ?? '', negative: output.negative || '', authoring_format: item.authoring_format || collection.draft.authoring_format, color: item.color || 'sand', board: collection.boards.find(b => b.cards.some(c => c.id === item.id))?.id || ui.board, tags: (item.tags || []).join(', ') }; refresh();
  }
  async function saveEditor() {
    const ed = ui.editor;
    if (!ed || (ed.kind !== 'unit' && !ed.title.trim()) || (!['board','saved-details'].includes(ed.kind) && !ed.content.trim() && !(ed.kind === 'saved' && ed.negative.trim()))) { toast(tr('required'), { kind: 'error' }); return; }
    const keywords = [...new Set((ed.tags || '').split(',').map(v => v.trim()).filter(Boolean))];
    if (keywords.length > 64 || keywords.some(tag => tag.length > 80)) { toast(tr('required'), { kind: 'error' }); return; }
    if (ed.kind === 'board') { const existing = collection.boards.find(b => b.id === ed.id); if (existing) existing.name = ed.title.trim(); else { const board = { id: uid(), name: ed.title.trim(), cards: [] }; collection.boards.push(board); ui.board = board.id; } }
    if (ed.kind === 'unit') { if(!hasCurrentWork())return;history(); const unit = current()[ui.unitChannel].units.find(unit => unit.id === ed.id); if (unit) {unit.text = ed.content;recordWork();} }
    if (ed.kind === 'library' || ed.kind === 'scratch') {
      const existing = find(ed.kind, ed.id), value = { id: ed.id || uid(), title: ed.title.trim(), authoring_format: ed.authoring_format, tags: keywords, favorite: existing?.favorite || false, updated_at: new Date().toISOString() };
      if (ed.kind === 'library') { value.text = ed.content; if (existing) Object.assign(existing, value); else collection.library.unshift(value); }
      else { const board = collection.boards.find(b => b.id === ed.board); if (!board) return; for (const b of collection.boards) b.cards = b.cards.filter(c => c.id !== ed.id); board.cards.unshift({ ...value, content: ed.content, color: ed.color }); ui.board = board.id; }
    }
    if (ed.kind === 'saved-details') {
      const existing = find('saved', ed.id); if (!existing) return;
      existing.title = ed.title.trim(); existing.tags = keywords; existing.updated_at = new Date().toISOString();
    }
    if (ed.kind === 'saved') {
      const existing = find('saved', ed.id); if (!existing) return;
      existing.title = ed.title.trim(); existing.tags = keywords; existing.updated_at = new Date().toISOString(); const variant = existing.variants[existing.authoring_format];
      if (renderPrompt(variant.positive) !== ed.content) variant.positive = reconcileEnabledPrompt(variant.positive, ed.content);
      if (renderPrompt(variant.negative) !== ed.negative) variant.negative = reconcileEnabledPrompt(variant.negative, ed.negative);
    }
    ui.editor = null; changed(); refresh(); await saveManually();
  }
  async function importDocument(document, token) {
    const result = await api('import', { document, ...(token ? { token } : {}) });
    const previousId=activeWorkId;
    collection = result.state;committedState=structuredClone(result.state);workListRemote=null;collection.archivedDrafts ||= [];collection.workMetadata=normalizePromptWorkMetadata(collection.workMetadata);if(collection.workMetadata.currentId)activeWorkId=collection.workMetadata.currentId;if(collection.archivedDrafts.some(row=>row.id===activeWorkId)||promptWorkDeleted(collection,'draft',activeWorkId)){draftWorkCreated=false;workClosed=true;}else if(collection.workMetadata.currentId&&activeWorkId!==previousId){draftWorkCreated=true;workClosed=false;closedWorkIds.delete(activeWorkId);}revision = result.revision; dirty = false; conflicted = false; saveError = '';saveFailureStatus=0; recovery = null; writeStored(archiveKey, null); ui.undo = []; ui.redo = []; ui.saveDetails=false;
    if(permanentSavedDeletes.size){collection.saved=collection.saved.filter(row=>!permanentSavedDeletes.has(row.id));collection.workMetadata.rows=collection.workMetadata.rows.filter(row=>row.type!=='saved'||!permanentSavedDeletes.has(row.id));changed();}else backup();refresh();
    toast(tr(result.alreadyImported ? 'alreadyImported' : 'imported', { count: result.imported }), { kind: result.alreadyImported ? 'info' : 'success' });
  }
  function syncMaterials() {
    const shown=materialsShown(), grid=root?.querySelector('.p-compose-grid'), panel=root?.querySelector('#p-materials');
    if (!grid) { refresh(); return; }
    const focused=document.activeElement;
    const focusLeavesMaterials=(!shown&&panel?.contains(focused))||(shown&&focused?.classList.contains('composer-region-rail'));
    grid.dataset.materials=shown?'open':'closed';
    for(const control of root?.querySelectorAll('[data-p-action="toggle-materials"]') || []) {
      const label=tr(shown?'hideMaterials':'showMaterials');
      control.setAttribute('aria-pressed',String(shown));control.setAttribute('aria-expanded',String(shown));control.setAttribute('aria-label',label);control.setAttribute('title',label);control.dataset.composerTooltip=label;
      if(control.classList.contains('composer-region-collapse'))control.querySelector('img')?.setAttribute('src',`/public/icons/${shown?'chevron-left':'chevron-right'}.svg`);
    }
    if(focusLeavesMaterials){
      const target=grid.querySelector(shown?'.p-material-heading .panel-header-toggle':'.p-materials-slot > .composer-region-rail');
      target?.focus({preventScroll:true});
    }
    splitters?.refresh();
  }
  function revealEditingField(field) {
    let detail = field?.closest?.('details[data-p-disclosure]');
    while (detail) { detail.open = true; ui.disclosures[detail.dataset.pDisclosure] = true; detail = detail.parentElement?.closest?.('details[data-p-disclosure]'); }
    field?.focus?.({preventScroll:true});
  }
  async function saveCurrent() {
    const draft=collection.draft, text=ui.composeView==='output'?draft.final?.text:composeDraftOutput(draft).positive;
    if (!text?.trim()) {toast(tr('writeFirst'), { kind: 'error' });return;}
    const existing=collection.saved.find(item=>item.id===draft.savedId&&!promptWorkDeleted(collection,'saved',item.id)), id=existing?.id||uid();
    draft.savedId=id;draft.savedView=ui.composeView==='output'?'final':'draft';
    const record={...structuredClone(draft),id,title:draft.title.trim()||tr('untitled'),tags:existing?.tags||[],favorite:existing?.favorite||false,updated_at:new Date().toISOString()};
    if(existing)Object.assign(existing,record);else collection.saved.unshift(record);
    const context=notificationContext(),source=JSON.stringify(draft);
    changed();refresh();const saved=await saveManually();
    if(saved){
      if(collection.saved.some(row=>row.id===id)&&!promptWorkDeleted(collection,'saved',id))recordWork('manual','saved',id);
      if(notificationCurrent(context)&&hasCurrentWork()&&JSON.stringify(collection.draft)===source)recordWork('manual');
      changed();await flush();refresh();
    }
  }
  async function action(action, value) {
    if(transientCapacityBlocked()&&ui.leaf==='prompt'&&!['new','close-draft','activate-draft','open-work','delete-work','cancel','retry','export','save-details','export-recovery','dismiss-recovery'].includes(action)){toast(tr('draftLimit'),{kind:'error'});return;}
    if(['new','close-draft','activate-draft','duplicate-work','rename-work','saved-open','delete-work'].includes(action)&&(promptAi.execution().active||sendingToComfy)){toast(workText('busy'));return;}
    if(!hasCurrentWork()&&['rename-work','duplicate-work','undo','redo','finalize','save-current','copy-current'].includes(action))return;
    if(action==='save-details'){if(saveError || conflicted){ui.saveDetails=true;refresh();}return;}
    if(action==='open-work'){ui.workPicker=true;ui.workQuery='';await refreshWorkList();return;}
    if(ui.workPicker&&workListRemote&&['activate-draft','saved-open','delete-work'].includes(action))return;
    if(action==='delete-work'){const split=value.indexOf(':'),type=value.slice(0,split),id=value.slice(split+1);if(['draft','saved'].includes(type))deleteWork(type,id);return;}
    if(action==='rename-work'){ui.workName=collection.draft.title;refresh();return;}
    if(action==='confirm-work-name'){const title=ui.workName?.trim();if(!title){toast(tr('required'), { kind: 'error' });return;}ui.workName=null;if(!hasCurrentWork())return;history();collection.draft.title=title;recordWork(promptWorkRecord(collection,'draft',activeWorkId).saveKind);changed();refresh();await saveManually();return;}
    if(action==='duplicate-work'){const draft=structuredClone(collection.draft);draft.title=tr('workCopy',{title:draft.title||tr('untitled')}).slice(0,160);draft.savedId=null;openNewWork(draft);return;}
    if(action==='clear-subject-replacement'){setSubjectReplacement('');revealEditingField(root?.querySelector('[data-p-subject-replacement]'));return;}
    if(action==='analyze-reference'){references.open();return;}
    if(action==='material-favorites'){ui.favorites=!ui.favorites;ui.limit=48;refresh();return;}
    if(action==='ai-settings'){promptAi.openSettings();return;}
    if(action==='random-history'){ui.randomHistory=true;refresh();return;}
    if(action==='random-clear'){ui.randomHistory=false;ask('clearHistoryTitle','clearHistoryHelp',()=>{collection.randomizer.history=[];changed();refresh();});return;}
    if(action==='material-lock'){
      if(!MATERIAL_CATEGORIES.includes(value))return;
      const state=collection.randomizer;state.locks=state.locks.includes(value)?state.locks.filter(key=>key!==value):[...state.locks,value];changed();refresh();return;
    }
    if(action==='randomize'){
      const state=collection.randomizer;
      if(state.history.length>=RANDOM_HISTORY_LIMIT){toast(tr('randomHistoryFull'));return;}
      let materials;
      try{materials=randomMaterials({catalog,current:collection.draft.materials,locks:state.locks,history:state.history,excludePrevious:state.excludePrevious,format:collection.draft.authoring_format,strength:ui.strength});}
      catch(error){toast(error.code==='random_exhausted'?tr('randomExhausted'):error.message);return;}
      mutateDraft(()=>{collection.draft.materials=materials;state.history.push({id:uid(),createdAt:new Date().toISOString(),materials:structuredClone(materials),key:materialIdentity(materials),favorite:false});});return;
    }
    if(action==='random-restore'){
      const record=collection.randomizer.history.find(item=>item.id===value);if(!record)return;
      ui.randomHistory=false;mutateDraft(()=>{collection.draft.materials=structuredClone(record.materials);});return;
    }
    if(action==='random-favorite'){
      const record=collection.randomizer.history.find(item=>item.id===value);if(record){record.favorite=!record.favorite;changed();refresh();}return;
    }
    if (action === 'edit-view' && ['text','blocks'].includes(value)) { ui.editView = value; refresh(); return; }
    if (action === 'compose-view' && ['edit','output'].includes(value)) { ui.composeView = value; refresh(); return; }
    if (action === 'toggle-materials') { ui.materialsOpen = !materialsShown(); writeStored(materialsPreferenceKey,!ui.materialsOpen); syncMaterials(); return; }
    if (action === 'go') { go(value); if(ui.leaf==='saved')navigate?.('assets','prompts');else navigate?.('composer','prompt'); return; }
    if (action === 'saved-scope' && ui.leaf === 'saved') { ui.favorites = value === 'favorites';ui.savedSource=['manual','generated','trash'].includes(value)?value:'all'; ui.limit = 48;ui.archiveOpen=null;archiveDetail=null;generatedItems=[];generatedTotal=0; refresh();void loadGenerated(); return; }
    if(action==='generated-refresh'){void loadGenerated();return;}
    if(action==='archive-scope'&&ARCHIVE_SCOPES.includes(value)){if(ui.archiveScope!==value){ui.archiveScope=value;generatedItems=[];generatedTotal=0;ui.archiveOpen=null;archiveDetail=null;const scroll=root?.querySelector('[data-p-scroll="saved-results"]');if(scroll)scroll.scrollTop=0;void loadGenerated();}return;}
    if(action==='archive-open'){await openArchive(value);return;}
    if(action==='archive-run'){if(archiveDetail?.runs?.some(row=>row.id===value)){ui.archiveRun=value;refresh();}return;}
    if(action==='archive-close'){closeArchive();return;}
    if(action==='archive-play'){playArchive(value);return;}
    if(['generated-trash','generated-restore','generated-delete'].includes(action)){
      const operation=action.slice('generated-'.length);if(operation==='restore'){await changeGenerated(value,operation);return;}
      ui.generatedRead=null;ui.confirm={title:tr(operation==='delete'?'generatedPermanentDelete':'generatedTrash'),message:tr(operation==='delete'?'generatedDeleteConfirm':'generatedTrashConfirm'),apply:async()=>{try{await changeGenerated(value,operation);}catch(error){toast(error.message,{kind:'error'});}}};refresh();return;
    }
    if(['generated-read','generated-copy','generated-open'].includes(action)){
      const context=notificationContext(),item=await readGenerated(value);if(!item||!notificationCurrent(context))return;
      if(action==='generated-read'){ui.generatedRead=item;refresh();}
      else if(action==='generated-copy')await copy(item.positive+(item.negative?'\n\n'+tr('negative')+'\n'+item.negative:''));
      else {ui.generatedRead=null;openNewWork(createDraft({title:item.title,positive:item.positive,negative:item.negative,source:tr('generatedPrompt')+' · '+item.title}));navigate?.('composer','prompt');}
      return;
    }
    if (action === 'retry') { ui.saveDetails=false; if (initialized) { saveError = ''; updateStatus(); await saveManually(); refresh(); } else await boot(); return; }
    if (action === 'material') { ui.material = value; ui.query='';ui.group='all';ui.limit=48;refresh(); }
    if (action === 'material-toggle') {const {kind,item}=findValue(value);if(!item)return;const existing=(collection.draft.materials||[]).find(m=>m.sourceType===kind&&m.sourceId===item.id);ui.preview=null;if(existing)mutateDraft(()=>{collection.draft=removeDraftMaterial(collection.draft,existing.id);});else addItem(kind,item);return;}
    if (action === 'material-remove') {mutateDraft(()=>{collection.draft=removeDraftMaterial(collection.draft,value);});return;}
    if (action === 'material-up') {mutateDraft(()=>{const list=collection.draft.materials||[],index=list.findIndex(m=>m.id===value);if(index>0)[list[index-1],list[index]]=[list[index],list[index-1]];});return;}
    if (action === 'finalize') {if(draftNeedsRemix(collection.draft)){await promptAi.openRemix();return;}mutateDraft(()=>{collection.draft=finalizeDraft(collection.draft);ui.composeView='output';});return;}
    if (action === 'copy-current') {const text=ui.composeView==='output'?collection.draft.final?.text||'':draftOutput(collection.draft).positive;if(text.trim())await copy(text);return;}
    if (action === 'save-current' || action === 'save-prompt') {await saveCurrent();return;}
    if (action === 'saved-details') { const item=find('saved',value);if(item)openEditor('saved-details',item);return; }
    if (action === 'saved-copy') {const item=find('saved',value),text=item?savedText(item):'';if(text.trim())await copy(text);return;}
    if (action === 'image-final') {if(ui.leaf==='prompt' && ui.composeView==='output')await sendFinalToComfy(collection.draft, openImagePrompt);return;}
    if (action === 'saved-image') {const item=find('saved',value);if(ui.leaf==='saved' && item && savedShowsFinal(item))await sendFinalToComfy(item, openImagePrompt);return;}
    if (action === 'send-final') {if(ui.leaf==='prompt' && ui.composeView==='output')await sendFinalToComfy(collection.draft);return;}
    if (action === 'saved-send') {const item=find('saved',value);if(ui.leaf==='saved' && item && savedShowsFinal(item))await sendFinalToComfy(item);return;}
    if (action === 'more') { ui.limit += 48; refresh();if(ui.leaf==='saved'&&generatedItems.length<generatedTotal)void loadGenerated({append:true}); }
    if (action === 'more-units') { ui.unitLimit += 80; refresh(); }
    if (action === 'preview') { ui.preview = findValue(value); refresh(); }
    if (action === 'add') { const { kind, item } = findValue(value); addItem(kind, item); }
    if (action === 'replace-item') { const { kind, item } = findValue(value); replaceItem(kind, item); }
    if (action === 'activate-draft') {activateWorkDraft(value);return;}
    if (action === 'close-draft') {closeWorkDraft(value);return;}
    if (action === 'open-source' && collection.draft.sourceSnapshot?.reference) openSource?.(collection.draft.sourceSnapshot.reference);
    if (action === 'authoring-format') mutateDraft(() => {
      switchFormat(collection.draft,value);
      for(const material of collection.draft.materials||[]){const item=find(material.sourceType,material.sourceId);if(item){const values=material.sourceType==='colors'?item.strengths[material.strength||'blend'][value]:item[value];if(values)updateDraftMaterial(collection.draft,material.id,{text:values.join(value==='tags'?', ':'\n'),authoring_format:value});}}
    });
    if (action === 'new') {openNewWork();return;}
    if (action === 'undo' || action === 'redo') { const from = ui[action], to = ui[action === 'undo' ? 'redo' : 'undo']; if (from.length) { to.push(structuredClone(collection.draft)); collection.draft = from.pop();recordWork(); ui.selected.clear(); changed(); refresh(); } }
    if (action === 'copy-output') { const output = draftOutput(collection.draft); await copy(value === 'both' ? combined(output) : output[value]); }

    if (action === 'save-output') { const text = draftOutput(collection.draft)[value]; if (!text.trim()) { toast(tr('writeFirst'), { kind: 'error' }); return; } openEditor('library', { title: collection.draft.title, text, authoring_format: collection.draft.authoring_format }); }
    if (action === 'saved-open') {
      const fromLibrary=ui.leaf==='saved';
      const item=find('saved',value); if(!item)return;
      if(ui.workPicker&&promptWorkDeleted(collection,'saved',item.id))return;
      if(collection.draft.savedId!==item.id){
        const retained=collection.retainedDrafts.find(entry=>entry.draft.savedId===item.id);
        if(retained)adoptWorkCollection(activateRetainedDraft(collection,retained.id));
        else {
          if(draftHasContent(collection.draft)){
            if(collection.retainedDrafts.length>=RETAINED_DRAFT_LIMIT){toast(tr('draftLimit'));return;}
            collection.retainedDrafts.push({id:activeWorkId,draft:structuredClone(collection.draft)});
          }
          collection.draft={...structuredClone(item),savedId:item.id};
          activeWorkId=uid();
          recordWork();
        }
        ui.undo=[];ui.redo=[];ui.selected.clear();ui.composeView=savedShowsFinal(collection.draft)?'output':'edit';changed();
      }
      draftWorkCreated=true;entryHome=false;entryHandoff=fromLibrary;workClosed=false;ui.workPicker=false;closedWorkIds.delete(activeWorkId);go('prompt');if(fromLibrary)navigate?.('composer','prompt');return;
    }
    if (action === 'new-phrase') openEditor('library');
    if (action === 'new-card') openEditor('scratch');
    if (action === 'new-board') openEditor('board');
    if (action === 'board') { ui.board = value; ui.query = ''; refresh(); }
    if (action === 'rename-board') { const board = collection.boards.find(b => b.id === ui.board); if (board) openEditor('board', { id: board.id, title: board.name }); }
    if (action === 'delete-board') ask('deleteTitle', 'deleteBoardHelp', () => { collection.boards = collection.boards.filter(b => b.id !== ui.board); changed(); refresh(); });
    if (action === 'edit') { const { kind, item } = findValue(value); if (item) openEditor(kind, item); }
    if (action === 'delete') ask('deleteTitle', 'deleteHelp', () => { const { kind, item } = findValue(value);if(!item)return; if (kind === 'scratch') collection.boards.forEach(b => { b.cards = b.cards.filter(c => c.id !== item.id); }); else collection[kind] = collection[kind].filter(c => c.id !== item.id);if(kind==='saved'){permanentSavedDeletes.add(item.id);collection.workMetadata.rows=collection.workMetadata.rows.filter(row=>row.type!=='saved'||row.id!==item.id);} changed(); refresh(); });
    if (action === 'favorite') { const { kind, item } = findValue(value); if (MATERIAL_CATEGORIES.includes(kind)) collection.favorites = collection.favorites.includes(item.id) ? collection.favorites.filter(id => id !== item.id) : [...collection.favorites, item.id]; else item.favorite = !item.favorite; changed(); refresh(); }
    if (action === 'clean') ask('cleanTitle', 'cleanHelp', () => mutateDraft(() => { current()[value] = rebuildPrompt(current()[value], current()[value].units, { clean: true }); }));
    if (action === 'split') mutateDraft(() => { current()[value] = reconcileEnabledPrompt(current()[value], renderPrompt(current()[value]), { reparse: true }); });
    if (action === 'unit-new') { ui.unitChannel = value; openEditor('unit', { id: '', content: '' }); }
    if (action === 'unit-edit') { const unit = current()[ui.unitChannel].units.find(u => u.id === value); if (unit) openEditor('unit', { id: unit.id, content: unit.text }); }
    if (action === 'unit-select-all') { const units = current()[ui.unitChannel].units; ui.selected = ui.selected.size === units.length ? new Set() : new Set(units.map(u => u.id)); refresh(); }
    if (action === 'unit-copy' || action === 'unit-save') { const text = renderPrompt(current()[value], { selected: [...ui.selected] }); if (action === 'unit-copy') await copy(text); else openEditor('library', { text, authoring_format: collection.draft.authoring_format }); }
    if (['unit-up','unit-down','unit-delete','weight-up','weight-down','unit-enable','unit-disable','unit-delete-selected'].includes(action)) mutateDraft(() => {
      const parsed = current()[ui.unitChannel], units = [...parsed.units], index = units.findIndex(u => u.id === value);
      if (action === 'unit-up' && index > 0) [units[index - 1], units[index]] = [units[index], units[index - 1]];
      if (action === 'unit-down' && index >= 0 && index < units.length - 1) [units[index + 1], units[index]] = [units[index], units[index + 1]];
      if (action === 'unit-delete' && index >= 0) units.splice(index, 1);
      if (action.startsWith('weight') && index >= 0) units[index].text = weightText(units[index].text, action === 'weight-up' ? 0.1 : -0.1);
      if (action === 'unit-enable' || action === 'unit-disable') units.filter(u => ui.selected.has(u.id)).forEach(u => { u.enabled = action === 'unit-enable'; });
      current()[ui.unitChannel] = rebuildPrompt(parsed, action === 'unit-delete-selected' ? units.filter(u => !ui.selected.has(u.id)) : units);
    });
    if (action === 'editor-save') { if (ui.editor?.kind === 'unit' && !ui.editor.id) { const text = ui.editor.content; if (!text.trim()) return; ui.editor = null; mutateDraft(() => { current()[ui.unitChannel] = insertMaterial(current()[ui.unitChannel], text, { sourceType: 'text' }); }); await saveManually(); } else await saveEditor(); }
    if (action === 'cancel') {workListRequest?.abort();workListRequest=null;workListSequence++;workListLoading=false;workListRemote=null; ui.editor = null; ui.preview = null; ui.confirm = null;ui.generatedRead=null; ui.randomHistory=false;ui.workPicker=false;ui.workName=null;ui.saveDetails=false; refresh(); }
    if (action === 'confirm') { const apply = ui.confirm?.apply; ui.confirm = null; apply?.(); }
    if (action === 'export') { await flush(); download(exportDocument(collection)); }
    if (action === 'import') root.querySelector('[data-p-import]')?.click();
    if (action === 'merge-current' || action === 'recover') {
      if (action === 'recover' && dirty && !(await flush())) throw new Error(tr('conflict'));
      const value = action === 'recover' ? recovery?.state : collection;
      if (value) { await savePromise; await importDocument(exportDocument(value)); }
    }
    if (action === 'export-recovery' && recovery) download(exportDocument(recovery.state), 'awiw-prompt-recovery.json');
    if (action === 'dismiss-recovery') { recovery = null; writeStored(archiveKey, null); backup(); refresh(); }
  }
  function applyEntry(){
    if(!initialized||ui.leaf!=='prompt')return;
    if(entryWorkId){const id=entryWorkId;entryWorkId='';entryNeedsNew=false;activateWorkDraft(id);if(hasCurrentWork())entryInitialized=true;return;}
    if(entryNeedsNew&&!pendingAssets.length&&!pendingReferenceImage){entryNeedsNew=false;if(openNewWork())entryInitialized=true;}
    else if(entryRestore&&hasRetainedWork()){entryHome=false;entryInitialized=true;refresh();}
    else if(hasCurrentWork())entryInitialized=true;
  }
  function mount(element, nextLeaf = ui.leaf, {restoreCurrent=false}={}) { notificationEpoch++;const handoff=entryHandoff||pendingAssets.length||pendingReferenceImage,requested=new URLSearchParams((element.ownerDocument?.defaultView?.location?.hash||globalThis.window?.location?.hash||'').split('?')[1]||'').get('work');entryWorkId=!handoff&&nextLeaf!=='saved'&&/^[A-Za-z0-9_-]{1,200}$/.test(requested||'')?requested:'';entryRestore=restoreCurrent&&entryInitialized;entryNeedsNew=nextLeaf!=='saved'&&!entryRestore&&!handoff&&!entryWorkId;if(handoff)entryNeedsNew=false;entryHandoff=false;element.innerHTML=render(nextLeaf);bindRoot(element, nextLeaf);applyEntry();if(initialized&&ui.leaf==='saved')void loadGenerated(); }
  function bindRoot(element, nextLeaf = ui.leaf) {
    splitters?.dispose(); splitters=null;
    root = element; if (nextLeaf) ui.leaf = nextLeaf === 'saved' ? 'saved' : 'prompt';
    listeners?.abort(); listeners = new AbortController(); const options = { signal: listeners.signal };
    bindComposerRecentThumbnails(root,options);
    if (ui.leaf === 'saved') savedNavigation.mount(root, options);
    if (!initialized && !bootPromise) void boot();
    root.addEventListener('toggle', event => { const detail=event.target; if(detail.dataset?.pDisclosure && root?.contains(detail))ui.disclosures[detail.dataset.pDisclosure]=detail.open; }, {...options,capture:true});
    root.addEventListener('invalid', event => revealEditingField(event.target), {...options,capture:true});
    root.addEventListener('error', event => { const image=event.target; if(image?.matches?.('img[data-pa-face]')){ image.dataset.failed='true'; image.closest('.parch-card')?.setAttribute('data-no-face','true'); } }, {...options,capture:true});
    root.addEventListener('keydown', event => { const play=event.target.closest?.('.parch-face-play'); if(play&&(event.key==='Enter'||event.key===' ')){ event.preventDefault(); event.stopPropagation(); playArchive(play.dataset.pValue); } if(event.key==='Escape'&&ui.archiveOpen&&!root.querySelector('dialog[open]')){ event.preventDefault(); closeArchive(); } }, options);
    root.addEventListener('input', event => {
      const target = event.target;
      if(transientCapacityBlocked()&&target.closest('.p-compose-body'))return;
      try {
        if('pWorkQuery' in target.dataset){ui.workQuery=target.value;refresh();return;}
        if('pWorkName' in target.dataset){ui.workName=target.value;return;}
        if (target.dataset.pEdit && ui.editor) { ui.editor[target.dataset.pEdit] = target.value; return; }
        if ('pSubjectReplacement' in target.dataset) { setSubjectReplacement(target.value); return; }
        if (target.dataset.pDraft&&hasCurrentWork()) { history(); collection.draft[target.dataset.pDraft] = target.value;recordWork(); changed(); refresh(); }
        if (target.dataset.pSource&&hasCurrentWork()) { const parsed = reconcileEnabledPrompt(current()[target.dataset.pSource], target.value); history(); current()[target.dataset.pSource] = parsed;recordWork(); changed(); refresh(); }
        if ('pFinal' in target.dataset && collection.draft.final&&hasCurrentWork()) {history();collection.draft.final.text=target.value;recordWork();changed();syncHistoryButtons();syncSendButtons();}
        if (target.dataset.pField === 'query') { ui.query = target.value; ui.limit = 48;if(ui.leaf==='saved'){generatedRequest?.abort();generatedSequence++;generatedItems=[];generatedTotal=0;generatedBusy=true;clearTimeout(generatedSearchTimer);generatedSearchTimer=setTimeout(()=>void loadGenerated(),250);}refresh(); }
      } catch (error) { toast(error.message, { kind: 'error' }); }
    }, options);
    root.addEventListener('change', async event => {
      const target = event.target;
      if(transientCapacityBlocked()&&target.closest('.p-compose-body'))return;
      try {
        if('pRandomExclude' in target.dataset){collection.randomizer.excludePrevious=target.checked;changed();return;}
        if(target.dataset.pRandomLock){await action('material-lock',target.dataset.pRandomLock);return;}
        if (target.dataset.pField && target.dataset.pField !== 'query') { ui[target.dataset.pField] = target.type === 'checkbox' ? target.checked : target.value; ui.limit = 48; if (target.dataset.pField === 'unitChannel') ui.selected.clear(); refresh(); }
        if (target.dataset.pEdit && ui.editor) ui.editor[target.dataset.pEdit] = target.value;
        if (target.dataset.pSelect) { target.checked ? ui.selected.add(target.dataset.pSelect) : ui.selected.delete(target.dataset.pSelect); refresh(); }
        if (target.dataset.pEnabled) mutateDraft(() => { const unit = current()[ui.unitChannel].units.find(u => u.id === target.dataset.pEnabled); if (unit) unit.enabled = target.checked; });
        if (target.dataset.pMaterialEnabled) mutateDraft(()=>{collection.draft=toggleDraftMaterial(collection.draft,target.dataset.pMaterialEnabled,target.checked);});
        if (target.dataset.pMaterialStrength) {const selected=(collection.draft.materials||[]).find(m=>m.id===target.dataset.pMaterialStrength),item=selected&&find('colors',selected.sourceId);if(item)mutateDraft(()=>{collection.draft=updateDraftMaterial(collection.draft,selected.id,{strength:target.value,text:item.strengths[target.value][collection.draft.authoring_format].join(collection.draft.authoring_format==='tags'?', ':'\n')});});}
        if ('pDraftFormat' in target.dataset) await action('authoring-format',target.value);
        if (target.matches('[data-p-import]') && target.files[0]) { const file = target.files[0]; if (file.size > 12 * 1024 * 1024) throw new Error('Import files must be smaller than 12 MiB.'); if (!(await flush())) throw new Error(tr('conflict')); await importDocument(JSON.parse(await file.text())); }
      } catch (error) { toast(error.message, { kind: 'error' }); }
    }, options);
    root.addEventListener('click', event => { const control = event.target.closest('[data-p-action]');const menu=root.querySelector('.p-work-more');if(menu?.open&&(!menu.contains(event.target)||control||event.target.closest('[data-p-ai-action]'))){menu.open=false;ui.disclosures['work-menu']=false;}if (control && root.contains(control)) void action(control.dataset.pAction, control.dataset.pValue).catch(error => toast(error.message, { kind: 'error' })); }, options);
    root.addEventListener('keydown', event => {
      if(event.key==='Escape'){const menu=root.querySelector('.p-work-more[open]');if(menu){menu.open=false;ui.disclosures['work-menu']=false;menu.querySelector('summary').focus();event.preventDefault();return;}}
      if(event.target.closest?.('.composer-work-tabs')&&['ArrowLeft','ArrowRight','Home','End','Delete'].includes(event.key)){
        const tabs=[...root.querySelectorAll('.composer-work-tab-button')],index=tabs.indexOf(event.target);if(index<0)return;event.preventDefault();
        if(event.key==='Delete'){if(!promptAi.execution().active&&!sendingToComfy)closeWorkDraft(event.target.dataset.pValue);return;}
        const next=tabs[event.key==='Home'?0:event.key==='End'?tabs.length-1:(index+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length]?.dataset.pValue;
        if(next){activateWorkDraft(next);root.querySelector(`[data-focus="work-tab-${next}"]`)?.focus();}return;
      }
      if(event.target.closest?.('[role="tablist"]')&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){event.preventDefault();const next=event.key==='Home'?'edit':event.key==='End'?'output':ui.composeView==='edit'?'output':'edit';ui.composeView=next;refresh();root?.querySelector(`[data-focus="compose-view-${next}"]`)?.focus();return;}
      if (ui.leaf !== 'prompt' || !(event.ctrlKey || event.metaKey) || ui.editor || ui.confirm || ui.preview || ui.workPicker || ui.workName!==null || ui.saveDetails || event.target.closest?.('[data-p-ai-dialog]')) return;
      if (event.key.toLowerCase() === 's') { event.preventDefault(); void action('save-prompt').catch(error => toast(error.message, { kind: 'error' })); }
      if (event.key.toLowerCase() === 'z' && (event.shiftKey || !event.target.matches('input,textarea'))) { event.preventDefault(); void action(event.shiftKey ? 'redo' : 'undo').catch(error => toast(error.message, { kind: 'error' })); }
    }, options);
    let dragged = '';
    root.addEventListener('dragstart', event => { const unit = event.target.closest('[data-p-unit]'); if (unit) { dragged = unit.dataset.pUnit; event.dataTransfer.setData('text/plain', dragged); event.dataTransfer.effectAllowed = 'move'; } }, options);
    root.addEventListener('dragover', event => { if (dragged && event.target.closest('[data-p-unit]')) { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; } }, options);
    root.addEventListener('drop', event => {
      const target = event.target.closest('[data-p-unit]'); if (!target || !dragged) return; event.preventDefault(); const from = dragged; dragged = '';
      if (from === target.dataset.pUnit) return;
      mutateDraft(() => { const parsed = current()[ui.unitChannel], selected = ui.selected.has(from) ? ui.selected : new Set([from]); const moving = parsed.units.filter(u => selected.has(u.id)), rest = parsed.units.filter(u => !selected.has(u.id)), index = rest.findIndex(u => u.id === target.dataset.pUnit); if (index >= 0) { rest.splice(index, 0, ...moving); current()[ui.unitChannel] = rebuildPrompt(parsed, rest); } });
    }, options);
    const modal = root.querySelector('[data-p-dialog]');
    root.querySelector('.p-main-draft > span')?.classList.add('sr-only');
    const workbench=root.querySelector('.p-compose-grid');
    if(workbench)splitters=bindComposerSplitters(workbench,{key:'prompt',splitters:[{selector:'[data-p-materials-resize]',panel:'.p-materials-slot',variable:'--p-materials-width',min:300,maxRatio:.7,direction:1,isCollapsed:()=>!materialsShown()}]});
    if (ui.leaf === 'prompt') {if(hasCurrentWork())promptAi.mount(root);else promptAi.unmount();} else {promptAi.unmount();references.close();}
    if(transientCapacityBlocked())for(const control of root.querySelectorAll('.p-compose-body input,.p-compose-body textarea,.p-compose-body select,.p-compose-body button,[data-p-execution] button'))control.disabled=true;
    if(initialized&&ui.leaf==='prompt'&&pendingReferenceImage&&root.isConnected){const asset=pendingReferenceImage;pendingReferenceImage=null;void references.open({asset});}
    if (modal && root.isConnected) { modal.showModal(); modal.addEventListener('cancel', () => { ui.confirm = null; ui.editor = null; ui.preview = null;ui.generatedRead=null; ui.randomHistory=false;ui.workPicker=false;ui.workName=null;ui.saveDetails=false; }, options); }
    updateStatus();
    window.addEventListener('beforeunload', event => { if (dirty) { backup(); event.preventDefault(); event.returnValue = ''; } }, options);
    scheduleGeneratedRefresh();
    window.addEventListener('focus',()=>{if(ui.leaf==='saved')void loadGenerated({quiet:true});},options);
  }
  function unmount() { notificationEpoch++;generatedRequest?.abort();generatedRequest=null;generatedSequence++;clearTimeout(generatedTimer);clearTimeout(generatedSearchTimer);workListRequest?.abort();workListRequest=null;workListSequence++;workListLoading=false;workListError='';workListRemote=null; splitters?.dispose(); splitters=null; listeners?.abort(); promptAi.unmount(); references.close(); root = null; if (dirty) void flush(); }
  function openFromAsset({ positive = '', negative = '', source = '', title = '', authoring_format = 'natural', sourceReference = null }) {
    if(initialized&&transientCapacityBlocked()){toast(tr('draftLimit'),{kind:'error'});return false;}
    if (!positive.trim() && !negative.trim()) { toast(tr('sourceEmpty')); return false; }
    entryHome=false;entryHandoff=true;entryNeedsNew=false;entryWorkId='';
    const value = { positive, negative, source: String(source).slice(0, 1000), title: String(title || source).slice(0, 160), authoring_format, sourceReference };
    if (!initialized) { pendingAssets.push(value); void boot(); } else openHandoff(value);
    navigate('composer', 'prompt'); ui.leaf = 'prompt';
  }
  function openReferenceImage(value){
    if(initialized&&transientCapacityBlocked()){toast(tr('draftLimit'),{kind:'error'});return false;}
    if(typeof value?.assetId!=='string'||!value.assetId)return false;
    entryHome=false;entryHandoff=true;entryNeedsNew=false;entryWorkId='';pendingReferenceImage={assetId:value.assetId,name:value.name||''};ui.leaf='prompt';navigate('composer','prompt');return true;
  }
  return { render, mount, unmount, openFromAsset, openReferenceImage };
}
