import { t } from './i18n.js';
import './locales/ai-influencer.js';
import { createCharacterStudioStore, characterIsDeleted, CHARACTER_REFERENCE_ROLES, CHARACTER_BODY_REFERENCE_ROLES } from './character-studio-state.js';
import { newComposerEnvironment } from './composer-execution-environment.js';
import { createCharacterStudioApi } from './character-studio-api.js';
import { createCharacterStudioSync } from './character-studio-sync.js';
import { renderComposerIconButton } from './composer-controls.js';
import { createComposerWorkSession } from './composer-work-session.js';
import { createComposerHomePainter } from './composer-home-dom.js';
import { createWorkspaceLoading } from './workspace-loading.js';
import { renderDirectorStart, bindDirectorStartThumbnails } from './director-start.js';
import { createAiInfluencerChat } from './ai-influencer-chat.js';
import { INFLUENCER_PRESETS, INFLUENCER_RECIPE_ID, selectInfluencerReferences, buildInfluencerPrompt, buildInfluencerSettings } from './ai-influencer-settings.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key='awiw.ai-influencer.v1';
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const defaults=()=>({version:1,name:'',characterId:'',referenceRole:'portrait',includeBodyReferences:false,refImageSize:'match',preset:'talkWalk',location:'',action:'',dialogue:'',duration:'10',environmentId:'',recipeId:INFLUENCER_RECIPE_ID});
const image=row=>'/api/gallery/images/'+encodeURIComponent(row.assetId)+'/file';

export function influencerRecentWork(item){
  const assetId=item?.snapshot?.resultAssetId;
  return {...item,name:item?.snapshot?.draft?.name||item?.title,
    ...(identifier(assetId)?{preview:{type:'video',src:'/api/gallery/images/'+encodeURIComponent(assetId)+'/file',assetId},previewStatus:undefined}
      :{preview:undefined,thumbnailAssetId:undefined,thumbnailUrl:undefined,previewStatus:'no-result'})};
}

export function normalizeInfluencerDraft(row){
  const next=defaults();
  if(!row||row.version!==1||typeof row!=='object'||Array.isArray(row))throw new Error('Invalid saved AI Influencer draft.');
  for(const name of Object.keys(next)){
    if(name==='version')continue;
    if(name==='refImageSize'){if(row[name]!==undefined&&!['match','max'].includes(row[name]))throw new Error('Invalid reference size.');next[name]=row[name]||'match';continue;}
    if(name==='includeBodyReferences'){if(row[name]!==undefined&&typeof row[name]!=='boolean')throw new Error('Invalid reference selection.');next[name]=row[name]===true;continue;}
    if(typeof row[name]!=='string'||row[name].length>2000)throw new Error('Invalid scene field.');next[name]=row[name];
  }
  if(next.name.length>160||!INFLUENCER_PRESETS.some(item=>item.id===next.preset)||!CHARACTER_REFERENCE_ROLES.includes(next.referenceRole)||!['5','8','10'].includes(next.duration)||['characterId','environmentId','recipeId'].some(name=>next[name]&&!identifier(next[name])))throw new Error('Invalid saved scene.');
  buildInfluencerPrompt(next);next.recipeId=INFLUENCER_RECIPE_ID;return next;
}

/** Character casting and scene authoring reuse the existing Video Composer owner. */
export function createAiInfluencer({icon=()=>'',toast=()=>{},navigate=()=>{},openVideo,storage,workStore,chatOptions={},fetcher=(...args)=>fetch(...args),readOnly=globalThis.document?.querySelector('meta[name="awiw-character-preview"]')?.content==='read-only'}={}) {
  const tr=(name,values)=>t('aiInfluencer.'+name,values);
  if(storage===undefined){try{storage=globalThis.localStorage;}catch{storage=null;}}
  let draft=defaults(),expectedRaw=null,initialError='',storageError='',host,events,epoch=0,loading=false,submitting=false;
  let characters=[],environments=[],recipes=[],error='',works,snapshotExtras={},page,workbar,chatHost,chatVisible=true,mountReady=false,chatReload,characterSync,setupWorkId='',setupRead=0;
  const paintHome=createComposerHomePainter();
  const chat=createAiInfluencerChat({...chatOptions,fetcher,readOnly,beforeWrite:async({workId})=>{if(readOnly||busy()||!works||works.getActiveId()!==workId)throw Object.assign(new Error(tr('conflict')),{status:409});works.capture();await works.flush();if(works.getActiveId()!==workId||['pending','error'].includes(works.getSaveStatus().phase))throw new Error(tr('conflict'));},onChanged:()=>{if(!readOnly&&works&&host&&!chatReload)chatReload=works.recover().catch(cause=>{error=cause.message;status();}).finally(()=>{chatReload=null;});}});
  const characterConnection=()=>characterSync||(characterSync=createCharacterStudioSync({api:createCharacterStudioApi({fetcher}),localStore:createCharacterStudioStore({storage}),storage}));
  try{
    if(!storage?.getItem||!storage?.setItem)throw new Error(tr('storageError'));
    expectedRaw=storage.getItem(key);
    if(expectedRaw!==null){const row=JSON.parse(expectedRaw);if(!row||row.version!==1||typeof row!=='object'||Array.isArray(row))throw new Error(tr('storageError'));
      draft=normalizeInfluencerDraft(row);
    }
  }catch(cause){initialError=cause.message;storageError=initialError;}
  const current=()=>characters.find(row=>row.id===draft.characterId)||(!draft.characterId?characters[0]:undefined);
  const executionEnvironment=()=>newComposerEnvironment(environments,draft.environmentId).environmentId||'';
  const references=()=>selectInfluencerReferences(current(),draft);
  const reference=()=>references().find(row=>row.role===draft.referenceRole)||references()[0];
  const prompt=()=>buildInfluencerPrompt(draft,references());
  const recipe=()=>recipes.find(row=>row.id===draft.recipeId);
  const busy=()=>loading||submitting;
  const button=(action,label,{disabled=false,primary=false,iconName='',attrs=''}={})=>`<button type="button" class="button${primary?' primary':''}" data-ai-action="${action}"${disabled?' disabled':''} ${attrs}>${iconName?icon(iconName):''}<span>${esc(label)}</span></button>`;
  const toolbarButton=(action,label,iconName,{disabled=false}={})=>renderComposerIconButton({icon:iconName,label,disabled,className:'composer-control-bare',attributes:`data-ai-action="${action}"`});
  function persist(){
    if(initialError){status();return false;}
    try{works?.capture();storageError='';}catch(cause){storageError=cause.message;}status();return !storageError;
  }
  function status(){if(host?.isConnected){const node=host.querySelector('[data-ai-status]');if(node)node.textContent=storageError?tr('storageError')+' '+storageError:submitting?tr('busy'):loading?tr('loading'):readOnly?tr('readOnly'):t('aiInfluencerChat.saved');}}
  function workChanged(){
    if(!host||!mountReady)return;
    const active=works.getActiveId(),shown=page.dataset.workId||'';
    if(active!==shown||!works.hasCurrent())render();else{workbar.innerHTML=works.render({toolsHtml:workTools()});works.paint();updateChat();}
  }
  function workTools(){return toolbarButton('studio',tr('studio'),'image')+toolbarButton('copy',tr('copy'),'copy',{disabled:!works?.hasCurrent()})+toolbarButton('reset',tr('reset'),'rotate-ccw',{disabled:busy()||!works?.hasCurrent()})+toolbarButton('chat',t('aiInfluencerChat.'+(chatVisible?'hide':'show')),'message-square',{disabled:!works?.hasCurrent()})+(works?.renderSaveButton()||'');}
  function updateChat(){
    if(!chatHost||!works)return;
    if(!works.hasCurrent()){chat.update(null);chatHost.hidden=true;host.querySelector('.aii-body')?.classList.remove('aii-has-chat');return;}
    const active=works.getState().items.find(item=>item.id===works.getActiveId()&&!item.deletedAt);
    const ready=works.hasCurrent()&&active&&(readOnly||workStore&&works.isAcknowledged(active.id)&&!['error','loading','recovered'].includes(works.getSaveStatus().phase));
    chat.update(ready?{id:active.id,revision:works.getRevision(),name:active.title}:null);
    chatHost.hidden=!ready||!chatVisible;host.querySelector('.aii-body')?.classList.toggle('aii-has-chat',Boolean(ready&&chatVisible));
  }
  async function prepareWorks(){
    if(works)return;
    let legacyWorkId;
    if(expectedRaw&&!initialError){const hash=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(expectedRaw));legacyWorkId='influencer-legacy-'+[...new Uint8Array(hash)].map(value=>value.toString(16).padStart(2,'0')).join('');}
    works=createComposerWorkSession({kind:'ai-influencer',storage,store:readOnly?null:workStore,hasLegacyWork:Boolean(expectedRaw&&!initialError),legacyWorkId,legacyTitle:draft.name||tr('untitled'),
      getSnapshot:()=>({...snapshotExtras,draft:{...draft}}),
      applySnapshot:async value=>{const next=normalizeInfluencerDraft(value.draft);snapshotExtras={...value};delete snapshotExtras.draft;draft=next;setupWorkId='';render();if(host&&works.hasCurrent())await refresh();},
      createSnapshot:()=>({draft:{...defaults(),characterId:characters[0]?.id||'',environmentId:newComposerEnvironment(environments,draft.environmentId).environmentId||''}}),isBusy:busy,toast,onChange:workChanged});
  }
  async function loadCharacters({isCurrent=()=>true}={}){
    const result=await characterConnection().loadLatest({apply:false}),state=result.state||result;if(!isCurrent())return;
    characters=state.items.filter(row=>!characterIsDeleted(row)&&row.canonicalId&&row.candidates.some(candidate=>candidate.assetId===row.canonicalId));
  }
  async function api(path,body,{signal=events?.signal}={}){
    const response=await fetcher(path,{method:body===undefined?'GET':'POST',signal,headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await response.json();if(!response.ok)throw new Error(data.error?.message||tr('sourceError'));return data;
  }
  function render(){
    if(!host?.isConnected)return;
    const scroll=page?.querySelector('.aii-form-scroll')?.scrollTop||0,focused=host.ownerDocument.activeElement;
    const focusKey=focused?.dataset.aiField,selection=focused?.selectionStart,focusAction=focused?.dataset.aiAction,focusId=focused?.dataset.id;
    if(!page)return;
    if(!works||!mountReady){workbar.hidden=true;chatHost.hidden=true;if(!page.querySelector('.aii-entry-loading'))page.replaceChildren(createWorkspaceLoading({document:page.ownerDocument,label:t('shell.workspaceLoading'),className:'aii-entry-loading'}));return;}
    workbar.hidden=!works.hasCurrent();workbar.innerHTML=works.hasCurrent()?works.render({toolsHtml:workTools()}):'';
    host.querySelector('.ai-influencer').classList.toggle('aii-home',!works.hasCurrent());
    page.dataset.workId=works.getActiveId()||'';
    if(!works.hasCurrent()){
      paintHome(page,renderDirectorStart({kind:'ai-influencer',workActionPrefix:'ai',items:works.getRecentItems().map(influencerRecentWork),openAttributes:'data-work-action="open"',newAttributes:'data-work-action="new"',disabled:!works.canCreateWork(),statusHtml:initialError?esc(initialError):''}));
      works.paint();updateChat();return;
    }
    const selected=current(),rows=references(),row=reference(),chosen=recipe();
    page.innerHTML=`
      <header class="studio-heading aii-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">AI INFLUENCER</span></div><p>${esc(tr('description'))}</p></header>
      <div class="aii-workspace"><section class="aii-setup" aria-label="${esc(tr('scene'))}"><header class="aii-pane-heading"><div class="studio-workarea-heading"><span class="studio-workarea-kicker">CAST & SCENE</span><h2>${esc(tr('scene'))}</h2></div><span class="aii-format">9:16</span></header>
      <div class="aii-form-scroll"><label class="field"><span>${esc(tr('name'))}</span><input data-ai-field="name" maxlength="160" placeholder="${esc(tr('namePlaceholder'))}" value="${esc(draft.name)}"${busy()?' disabled':''}></label>
        <div class="aii-section-title"><h3>${esc(tr('cast'))}</h3>${button('refresh',tr('refresh'),{disabled:busy(),iconName:'refresh-cw'})}</div><p class="aii-help">${esc(tr('castHelp'))}</p>
        ${characters.length?`<div class="aii-cast" role="group" aria-label="${esc(tr('cast'))}">${characters.map(item=>{const row=item.candidates.find(row=>row.assetId===item.canonicalId);return `<button type="button" data-ai-action="character" data-id="${esc(item.id)}" aria-pressed="${item.id===draft.characterId}"${busy()?' disabled':''}><img src="${esc(image(row))}" alt=""><span>${esc(item.name||tr('untitled'))}</span></button>`;}).join('')}</div>`:`<div class="aii-empty-cast"><p>${esc(tr('emptyHelp'))}</p>${button('studio',tr('studio'),{iconName:'plus'})}</div>`}
        <label class="aii-body-toggle"><input type="checkbox" data-ai-field="includeBodyReferences"${draft.includeBodyReferences?' checked':''}${busy()?' disabled':''}><span><strong>${esc(tr('includeBodyReferences'))}</strong><small>${esc(tr('bodyReferencesHelp'))}</small></span></label>${draft.includeBodyReferences&&!rows.some(item=>CHARACTER_BODY_REFERENCE_ROLES.includes(item.role))?`<p class="aii-help" data-ai-body-empty>${esc(tr('bodyReferencesUnavailable'))}</p>`:''}
        <fieldset class="aii-presets"><legend>${esc(tr('sceneHelp'))}</legend><div>${INFLUENCER_PRESETS.map(item=>`<button type="button" data-ai-action="preset" data-id="${item.id}" aria-pressed="${draft.preset===item.id}"${busy()?' disabled':''}>${icon(item.icon)}<span>${esc(tr('preset_'+item.id))}</span></button>`).join('')}</div></fieldset>
        <label class="field"><span>${esc(tr('location'))}</span><textarea data-ai-field="location" rows="2" maxlength="500" placeholder="${esc(tr('locationPlaceholder'))}"${busy()?' disabled':''}>${esc(draft.location)}</textarea></label>
        <label class="field"><span>${esc(tr('action'))}</span><textarea data-ai-field="action" rows="3" maxlength="1600" placeholder="${esc(tr('actionPlaceholder'))}"${busy()?' disabled':''}>${esc(draft.action)}</textarea></label>
        <label class="field"><span>${esc(tr('dialogue'))}</span><textarea data-ai-field="dialogue" rows="2" maxlength="1200" placeholder="${esc(tr('dialoguePlaceholder'))}"${busy()?' disabled':''}>${esc(draft.dialogue)}</textarea><small>${esc(tr('audioHelp'))}</small></label>
        <details class="aii-production" open><summary>${esc(tr('production'))}</summary><div class="aii-format-row"><strong>${esc(tr('portrait'))}</strong><span>${esc(tr('format'))}</span></div><label class="field"><span>${esc(tr('duration'))}</span><select data-ai-field="duration"${busy()?' disabled':''}>${['5','8','10'].map(value=>`<option value="${value}"${draft.duration===value?' selected':''}>${esc(tr('seconds',{count:value}))}</option>`).join('')}</select></label>
        <label class="field"><span>${esc(tr('environment'))}</span><select data-ai-field="environmentId" disabled>${environments.length?environments.map(row=>`<option value="${esc(row.id)}"${row.id===executionEnvironment()?' selected':''}>${esc(row.name)}</option>`).join(''):`<option value="">${esc(tr('noEnvironment'))}</option>`}</select><small>${esc(tr('environmentHelp'))}</small></label>
        <label class="field"><span>${esc(tr('referenceSize'))}</span><select data-ai-field="refImageSize"${busy()?' disabled':''}>${['match','max'].map(value=>`<option value="${value}"${draft.refImageSize===value?' selected':''}>${esc(tr('referenceSize_'+value))}</option>`).join('')}</select><small>${esc(tr('referenceSizeHelp'))}</small></label>
        <label class="field"><span>${esc(tr('model'))}</span><select data-ai-field="recipeId"${busy()?' disabled':''}>${recipes.length?recipes.map(row=>`<option value="${esc(row.id)}"${row.id===draft.recipeId?' selected':''}${!row.available?' disabled':''}>${esc(row.name)}${row.available?'':' · '+esc(tr('unavailable'))}</option>`).join(''):`<option value="">${esc(tr('noModel'))}</option>`}</select></label></details>
        <details class="aii-prompt"><summary>${esc(tr('prompt'))}</summary><p data-ai-prompt>${esc(prompt())}</p></details>
      </div><footer class="aii-setup-footer"><p>${esc(tr('continueHelp'))}</p>${error?`<p class="aii-error" role="alert">${esc(error)}</p>`:''}${button('video',tr('continue'),{primary:true,iconName:'video',disabled:readOnly||busy()||Boolean(storageError)||!selected||!row||!chosen?.available||!openVideo})}</footer></section>
      <section class="aii-preview" aria-label="${esc(tr('preview'))}"><header class="aii-pane-heading"><div class="studio-workarea-heading"><span class="studio-workarea-kicker">CHARACTER IN MOTION</span><h2>${esc(selected?.name||tr('empty'))}</h2></div><span class="aii-format">${esc(tr('format'))}</span></header>
      <div class="aii-preview-scroll">${row?`<figure class="aii-portrait"><img src="${esc(image(row))}" alt="${esc(tr('role_'+row.role))}"><figcaption>${icon('image')}<span>${esc(tr('previewHelp'))}</span></figcaption></figure>`:`<div class="aii-empty">${icon('image')}<h3>${esc(tr('empty'))}</h3><p>${esc(tr('emptyHelp'))}</p>${button('studio',tr('studio'),{iconName:'plus'})}</div>`}
      ${selected?`<div class="aii-reference-selector"><div><h3>${esc(tr('reference'))} <span data-ai-reference-count>${esc(tr('referenceCount',{count:rows.length}))}</span></h3><p>${esc(tr('referenceHelp'))}</p></div><div data-ai-reference-list role="group" aria-label="${esc(tr('reference'))}">${rows.map((item,index)=>`<button type="button" data-ai-action="reference" data-id="${item.role}" data-reference-asset="${esc(item.assetId)}" aria-pressed="${item.assetId===row?.assetId}"${busy()?' disabled':''}><img src="${esc(image(item))}" alt=""><span class="aii-picture-label">Picture ${index+1}</span><span>${esc(tr('role_'+item.role))}</span></button>`).join('')}</div></div>`:''}</div></section></div>
      <footer class="aii-status"><span data-ai-status role="status" aria-live="polite"></span><span>${esc(tr('preset_'+draft.preset))} · 9:16 · ${esc(tr('seconds',{count:draft.duration}))}</span></footer>`;
    const pane=host.querySelector('.aii-form-scroll');pane.scrollTop=scroll;
    if(focusKey){const next=host.querySelector(`[data-ai-field="${focusKey}"]`);if(next&&!next.disabled){next.focus({preventScroll:true});if(Number.isInteger(selection)&&next.tagName!=='SELECT')next.setSelectionRange?.(selection,selection);}}
    else if(focusAction){const next=[...host.querySelectorAll('[data-ai-action]')].find(node=>!node.disabled&&node.dataset.aiAction===focusAction&&node.dataset.id===focusId);next?.focus({preventScroll:true});}
    works.paint();updateChat();status();
  }
  async function refresh(){
    if(!host||!works?.hasCurrent())return;
    const own=epoch,read=++setupRead,workId=works.getActiveId();
    const isCurrent=()=>own===epoch&&read===setupRead&&host&&works.hasCurrent()&&works.getActiveId()===workId;
    loading=true;error='';recipes=[];render();
    try{
      const [characterResult,environmentResult]=await Promise.allSettled([loadCharacters({isCurrent}),api('/api/comfy/environments')]);if(!isCurrent())return;
      if(characterResult.status==='rejected'){characters=[];error=tr('characterError')+' '+characterResult.reason.message;}
      if(environmentResult.status==='rejected')throw environmentResult.reason;
      const data=environmentResult.value;
      environments=data.items||[];
      const environmentId=executionEnvironment();
      if(!environments.some(row=>row.id===environmentId)){recipes=[];throw new Error(tr('noEnvironment'));}
      const catalog=await api('/api/comfy/environments/'+encodeURIComponent(environmentId)+'/video/catalog');if(!isCurrent())return;
      recipes=(catalog.recipes||[]).filter(row=>row.id===INFLUENCER_RECIPE_ID&&row.modes?.includes('reference'));
    }catch(cause){if(isCurrent())error=error||cause.message;}
    finally{if(isCurrent()){setupWorkId=workId;loading=false;render();}}
  }
  async function handoff(){
    if(readOnly||busy()||!openVideo)return;
    const own=epoch,signal=events?.signal,workId=works?.getActiveId();
    const mounted=()=>own===epoch&&host?.isConnected&&!signal?.aborted&&works?.getActiveId()===workId;
    submitting=true;error='';render();
    try{
      await loadCharacters({isCurrent:mounted});if(!mounted())return;const selected=current(),rows=references();
      if(!selected)throw new Error(tr('missingCharacter'));if(!rows.length)throw new Error(tr('missingReference'));
      const chosen=recipe(),scene={...draft,characterId:selected.id,environmentId:executionEnvironment(),referenceRole:reference()?.role||draft.referenceRole},characterId=selected.id;
      const selection=value=>JSON.stringify({canonicalId:value?.canonicalId,rows:selectInfluencerReferences(value,scene).map(row=>({assetId:row.assetId,role:row.role,canonicalId:row.canonicalId||''}))});
      const expectedSelection=selection(selected);
      const recheck=async()=>{
        if(!mounted())return false;
        if(initialError||storage.getItem(key)!==expectedRaw)throw new Error(tr('conflict'));
        const result=await characterConnection().loadLatest({apply:false});if(!mounted())return false;
        const fresh=(result.state||result).items.find(item=>item.id===characterId&&!characterIsDeleted(item));
        if(!fresh||selection(fresh)!==expectedSelection)throw new Error(tr('referencesChanged'));
        return true;
      };
      buildInfluencerSettings(chosen,scene,rows.map((_,index)=>'preflight-'+index),rows);if(!persist())return;
      submitting=true;error='';render();
      const sourceIds=[];
      for(const row of rows){
        if(!await recheck())return;
        const data=await api('/api/comfy/environments/'+encodeURIComponent(scene.environmentId)+'/video/sources',{assetId:row.assetId},{signal});
        if(!await recheck())return;
        const source=data.source||data;if(!identifier(source.id))throw new Error(tr('sourceError'));
        sourceIds.push(source.id);
      }
      const settings=buildInfluencerSettings(chosen,scene,sourceIds,rows);
      if(!await recheck())return;
      const accepted=await openVideo({environmentId:scene.environmentId,name:scene.name||selected.name||tr('untitled'),settings});
      if(accepted===false)throw new Error(tr('handoffDeclined'));
    }catch(cause){if(own===epoch&&host?.isConnected){error=cause.code?tr('error_'+cause.code.replace(/^INFLUENCER_/,'')):cause.message;toast(error,{kind:'error'});}}
    finally{if(own===epoch){submitting=false;render();}}
  }
  function mount(target,{restoreCurrent=false}={}){
    unmount();host=target;const Controller=host.ownerDocument.defaultView.AbortController;events=new Controller();const signal=events.signal;
    host.innerHTML='<div class="ai-influencer creation-workbench"><div data-ai-workbar></div><div class="aii-body"><aside data-ai-chat></aside><main data-ai-page></main></div></div>';
    page=host.querySelector('[data-ai-page]');workbar=host.querySelector('[data-ai-workbar]');chatHost=host.querySelector('[data-ai-chat]');chat.mount(chatHost);bindDirectorStartThumbnails(host,{signal});
    render();
    const parameters=new URLSearchParams((host.ownerDocument.defaultView.location.hash||'').split('?')[1]||'');
    const requestedCharacter=parameters.get('characterId'),requestedWork=parameters.get('work')||parameters.get('workId');
    host.addEventListener('click',event=>{const node=event.target.closest('[data-ai-action]');if(!node||node.disabled)return;const action=node.dataset.aiAction;
      if(action==='studio'){navigate('composer','character-studio');return;}
      if(action==='copy'){void host.ownerDocument.defaultView.navigator.clipboard.writeText(prompt()).then(()=>toast(tr('copied'))).catch(cause=>toast(cause.message,{kind:'error'}));return;}
      if(action==='chat'){chatVisible=!chatVisible;render();return;}
      if(busy())return;
      if(action==='open'){void works.openWork(node.dataset.aiProject).then(()=>render()).catch(cause=>toast(cause.message,{kind:'error'}));return;}
      if(action==='refresh'){void refresh();return;}
      if(action==='character'&&characters.some(row=>row.id===node.dataset.id)){draft.characterId=node.dataset.id;draft.referenceRole='portrait';}
      if(action==='reference'&&references().some(row=>row.role===node.dataset.id))draft.referenceRole=node.dataset.id;
      if(action==='preset'&&INFLUENCER_PRESETS.some(row=>row.id===node.dataset.id))draft.preset=node.dataset.id;
      if(action==='reset'){draft={...defaults(),characterId:draft.characterId,environmentId:draft.environmentId,recipeId:draft.recipeId};}
      if(action==='video'){void handoff();return;}persist();render();
    },{signal});
    host.addEventListener('input',event=>{const node=event.target;if(busy()||!node.matches('[data-ai-field]')||(node.tagName==='SELECT'||node.type==='checkbox'))return;draft[node.dataset.aiField]=node.value;persist();const prompt=host.querySelector('[data-ai-prompt]');if(prompt)prompt.textContent=buildInfluencerPrompt(draft,references());},{signal});
    host.addEventListener('change',event=>{const node=event.target;if(busy()||node.disabled||!node.matches('select[data-ai-field],input[type=checkbox][data-ai-field="includeBodyReferences"]'))return;if(node.type==='checkbox'){draft.includeBodyReferences=node.checked;if(!references().some(row=>row.role===draft.referenceRole))draft.referenceRole=references()[0]?.role||'portrait';}else draft[node.dataset.aiField]=node.value;persist();render();},{signal});
    const own=epoch;
    return prepareWorks().then(async()=>{if(own!==epoch||!host)return;await works.mount(host,{restoreCurrent});if(own!==epoch||!host)return;mountReady=true;render();
      if(!restoreCurrent&&identifier(requestedWork)){if(!await works.openWork(requestedWork))toast(tr('workUnavailable'),{kind:'error'});}
      else if(!restoreCurrent&&identifier(requestedCharacter)){await works.createWork({snapshot:{draft:{...defaults(),characterId:requestedCharacter,environmentId:newComposerEnvironment(environments,draft.environmentId).environmentId||''}},title:tr('untitled')});}
      else if(works.hasCurrent()&&setupWorkId!==works.getActiveId())await refresh();
      if(own!==epoch||!host)return;
      render();}).catch(cause=>{if(own===epoch&&host){error=cause.message;page.textContent=error;}});
  }
  function unmount(){epoch++;setupRead++;setupWorkId='';mountReady=false;chat.unmount();works?.unmount();events?.abort();loading=false;submitting=false;host=null;page=null;workbar=null;chatHost=null;}
  function showHome(){if(!host||busy())return false;if(works?.showHome()===false)return false;render();return true;}
  return {mount,unmount,showHome};
}
