import { t } from './i18n.js';
import './locales/ai-influencer.js';
import { createCharacterStudioStore } from './character-studio-state.js';
import { newComposerEnvironment } from './composer-execution-environment.js';
import { INFLUENCER_PRESETS, buildInfluencerPrompt, buildInfluencerSettings } from './ai-influencer-settings.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const key='awiw.ai-influencer.v1';
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const defaults=()=>({version:1,name:'',characterId:'',referenceRole:'front',preset:'talkWalk',location:'',action:'',dialogue:'',duration:'8',environmentId:'',recipeId:''});
const image=row=>'/api/gallery/images/'+encodeURIComponent(row.assetId)+'/file';

/** Character casting and scene authoring reuse the existing Video Composer owner. */
export function createAiInfluencer({icon=()=>'',toast=()=>{},navigate=()=>{},openVideo,storage,fetcher=(...args)=>fetch(...args),readOnly=globalThis.document?.querySelector('meta[name="awiw-character-preview"]')?.content==='read-only'}={}) {
  const tr=(name,values)=>t('aiInfluencer.'+name,values);
  if(storage===undefined){try{storage=globalThis.localStorage;}catch{storage=null;}}
  let draft=defaults(),expectedRaw=null,initialError='',storageError='',host,events,epoch=0,loading=false,submitting=false;
  let characters=[],environments=[],recipes=[],error='';
  const characterStore=createCharacterStudioStore({storage});
  try{
    if(!storage?.getItem||!storage?.setItem)throw new Error(tr('storageError'));
    expectedRaw=storage.getItem(key);
    if(expectedRaw!==null){const row=JSON.parse(expectedRaw),next=defaults();if(!row||row.version!==1||typeof row!=='object'||Array.isArray(row))throw new Error(tr('storageError'));
      for(const name of Object.keys(next)){if(name==='version')continue;if(typeof row[name]!=='string'||row[name].length>2000)throw new Error(tr('storageError'));next[name]=row[name];}
      if(next.name.length>160||!INFLUENCER_PRESETS.some(row=>row.id===next.preset)||!['front','left','right','fullbody'].includes(next.referenceRole)||!['5','8','10'].includes(next.duration)||['characterId','environmentId','recipeId'].some(name=>next[name]&&!identifier(next[name])))throw new Error(tr('storageError'));buildInfluencerPrompt(next);draft=next;
    }
  }catch(cause){initialError=cause.message;storageError=initialError;}
  const current=()=>characters.find(row=>row.id===draft.characterId);
  const references=()=>{
    const selected=current();if(!selected)return [];
    const front=selected.candidates.find(row=>row.assetId===selected.canonicalId);
    return ['front','left','right','fullbody'].flatMap(role=>{const row=role==='front'?front:selected.references[role];return row&&(role==='front'||row.approved===true)?[{...row,role}]:[];});
  };
  const reference=()=>references().find(row=>row.role===draft.referenceRole);
  const recipe=()=>recipes.find(row=>row.id===draft.recipeId);
  const busy=()=>loading||submitting;
  const button=(action,label,{disabled=false,primary=false,iconName='',attrs=''}={})=>`<button type="button" class="button${primary?' primary':''}" data-ai-action="${action}"${disabled?' disabled':''} ${attrs}>${iconName?icon(iconName):''}<span>${esc(label)}</span></button>`;
  function persist(){
    if(initialError){status();return false;}
    try{if(storage.getItem(key)!==expectedRaw)throw new Error(tr('conflict'));const raw=JSON.stringify(draft);storage.setItem(key,raw);expectedRaw=raw;storageError='';}
    catch(cause){storageError=cause.message;}status();return !storageError;
  }
  function status(){if(host?.isConnected){const node=host.querySelector('[data-ai-status]');if(node)node.textContent=storageError?tr('storageError')+' '+storageError:submitting?tr('busy'):loading?tr('loading'):readOnly?tr('readOnly'):tr('saved');}}
  function loadCharacters(){
    const state=characterStore.load();characters=state.items.filter(row=>row.canonicalId&&row.candidates.some(candidate=>candidate.assetId===row.canonicalId));
    if(!draft.characterId&&characters.length)draft.characterId=characters[0].id;
  }
  async function api(path,body){
    const response=await fetcher(path,{method:body===undefined?'GET':'POST',signal:events?.signal,headers:body===undefined?{Accept:'application/json'}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const data=await response.json();if(!response.ok)throw new Error(data.error?.message||tr('sourceError'));return data;
  }
  function render(){
    if(!host?.isConnected)return;
    const scroll=host.querySelector('.aii-form-scroll')?.scrollTop||0,focused=host.ownerDocument.activeElement;
    const focusKey=focused?.dataset.aiField,selection=focused?.selectionStart,focusAction=focused?.dataset.aiAction,focusId=focused?.dataset.id;
    const selected=current(),row=reference(),chosen=recipe();
    host.innerHTML=`<div class="ai-influencer creation-workbench"><div class="aii-workbar">${button('studio',tr('studio'),{iconName:'image'})}<span data-ai-work-name>${esc(draft.name||tr('untitled'))}</span>${button('copy',tr('copy'),{iconName:'copy'})}${button('reset',tr('reset'),{disabled:busy(),iconName:'rotate-ccw'})}</div>
      <header class="studio-heading aii-heading"><div><h1>${esc(tr('title'))}</h1><span class="studio-kicker">AI INFLUENCER</span></div><p>${esc(tr('description'))}</p></header>
      <div class="aii-workspace"><section class="aii-setup" aria-label="${esc(tr('scene'))}"><header class="aii-pane-heading"><div class="studio-workarea-heading"><span class="studio-workarea-kicker">CAST & SCENE</span><h2>${esc(tr('scene'))}</h2></div><span class="aii-format">9:16</span></header>
      <div class="aii-form-scroll"><label class="field"><span>${esc(tr('name'))}</span><input data-ai-field="name" maxlength="160" placeholder="${esc(tr('namePlaceholder'))}" value="${esc(draft.name)}"${busy()?' disabled':''}></label>
        <div class="aii-section-title"><h3>${esc(tr('cast'))}</h3>${button('refresh',tr('refresh'),{disabled:busy(),iconName:'refresh-cw'})}</div><p class="aii-help">${esc(tr('castHelp'))}</p>
        ${characters.length?`<div class="aii-cast" role="group" aria-label="${esc(tr('cast'))}">${characters.map(item=>{const row=item.candidates.find(row=>row.assetId===item.canonicalId);return `<button type="button" data-ai-action="character" data-id="${esc(item.id)}" aria-pressed="${item.id===draft.characterId}"${busy()?' disabled':''}><img src="${esc(image(row))}" alt=""><span>${esc(item.name||tr('untitled'))}</span></button>`;}).join('')}</div>`:`<div class="aii-empty-cast"><p>${esc(tr('emptyHelp'))}</p>${button('studio',tr('studio'),{iconName:'plus'})}</div>`}
        <fieldset class="aii-presets"><legend>${esc(tr('sceneHelp'))}</legend><div>${INFLUENCER_PRESETS.map(item=>`<button type="button" data-ai-action="preset" data-id="${item.id}" aria-pressed="${draft.preset===item.id}"${busy()?' disabled':''}>${icon(item.icon)}<span>${esc(tr('preset_'+item.id))}</span></button>`).join('')}</div></fieldset>
        <label class="field"><span>${esc(tr('location'))}</span><textarea data-ai-field="location" rows="2" maxlength="500" placeholder="${esc(tr('locationPlaceholder'))}"${busy()?' disabled':''}>${esc(draft.location)}</textarea></label>
        <label class="field"><span>${esc(tr('action'))}</span><textarea data-ai-field="action" rows="3" maxlength="1600" placeholder="${esc(tr('actionPlaceholder'))}"${busy()?' disabled':''}>${esc(draft.action)}</textarea></label>
        <label class="field"><span>${esc(tr('dialogue'))}</span><textarea data-ai-field="dialogue" rows="2" maxlength="1200" placeholder="${esc(tr('dialoguePlaceholder'))}"${busy()?' disabled':''}>${esc(draft.dialogue)}</textarea><small>${esc(tr('audioHelp'))}</small></label>
        <details class="aii-production" open><summary>${esc(tr('production'))}</summary><div class="aii-format-row"><strong>${esc(tr('portrait'))}</strong><span>${esc(tr('format'))}</span></div><label class="field"><span>${esc(tr('duration'))}</span><select data-ai-field="duration"${busy()?' disabled':''}>${['5','8','10'].map(value=>`<option value="${value}"${draft.duration===value?' selected':''}>${esc(tr('seconds',{count:value}))}</option>`).join('')}</select></label>
        <label class="field"><span>${esc(tr('environment'))}</span><select data-ai-field="environmentId" disabled>${environments.length?environments.map(row=>`<option value="${esc(row.id)}"${row.id===draft.environmentId?' selected':''}>${esc(row.name)}</option>`).join(''):`<option value="">${esc(tr('noEnvironment'))}</option>`}</select><small>${esc(tr('environmentHelp'))}</small></label>
        <label class="field"><span>${esc(tr('model'))}</span><select data-ai-field="recipeId"${busy()?' disabled':''}>${recipes.length?recipes.map(row=>`<option value="${esc(row.id)}"${row.id===draft.recipeId?' selected':''}${!row.available?' disabled':''}>${esc(row.name)}${row.available?'':' · '+esc(tr('unavailable'))}</option>`).join(''):`<option value="">${esc(tr('noModel'))}</option>`}</select></label></details>
        <details class="aii-prompt"><summary>${esc(tr('prompt'))}</summary><p data-ai-prompt>${esc(buildInfluencerPrompt(draft))}</p></details>
      </div><footer class="aii-setup-footer"><p>${esc(tr('continueHelp'))}</p>${error?`<p class="aii-error" role="alert">${esc(error)}</p>`:''}${button('video',tr('continue'),{primary:true,iconName:'video',disabled:readOnly||busy()||Boolean(storageError)||!selected||!row||!chosen?.available||!openVideo})}</footer></section>
      <section class="aii-preview" aria-label="${esc(tr('preview'))}"><header class="aii-pane-heading"><div class="studio-workarea-heading"><span class="studio-workarea-kicker">CHARACTER IN MOTION</span><h2>${esc(selected?.name||tr('empty'))}</h2></div><span class="aii-format">${esc(tr('format'))}</span></header>
      <div class="aii-preview-scroll">${row?`<figure class="aii-portrait"><img src="${esc(image(row))}" alt="${esc(tr('role_'+row.role))}"><figcaption>${icon('image')}<span>${esc(tr('previewHelp'))}</span></figcaption></figure>`:`<div class="aii-empty">${icon('image')}<h3>${esc(tr('empty'))}</h3><p>${esc(tr('emptyHelp'))}</p>${button('studio',tr('studio'),{iconName:'plus'})}</div>`}
      ${selected?`<div class="aii-reference-selector"><div><h3>${esc(tr('reference'))}</h3><p>${esc(tr('referenceHelp'))}</p></div><div role="group" aria-label="${esc(tr('reference'))}">${references().map(row=>`<button type="button" data-ai-action="reference" data-id="${row.role}" aria-pressed="${row.role===draft.referenceRole}"${busy()?' disabled':''}><img src="${esc(image(row))}" alt=""><span>${esc(tr('role_'+row.role))}</span></button>`).join('')}</div></div>`:''}</div></section></div>
      <footer class="aii-status"><span data-ai-status role="status" aria-live="polite"></span><span>${esc(tr('preset_'+draft.preset))} · 9:16 · ${esc(tr('seconds',{count:draft.duration}))}</span></footer></div>`;
    const pane=host.querySelector('.aii-form-scroll');pane.scrollTop=scroll;
    if(focusKey){const next=host.querySelector(`[data-ai-field="${focusKey}"]`);if(next&&!next.disabled){next.focus({preventScroll:true});if(Number.isInteger(selection)&&next.tagName!=='SELECT')next.setSelectionRange?.(selection,selection);}}
    else if(focusAction){const next=[...host.querySelectorAll('[data-ai-action]')].find(node=>!node.disabled&&node.dataset.aiAction===focusAction&&node.dataset.id===focusId);next?.focus({preventScroll:true});}
    status();
  }
  async function refresh(){
    const own=++epoch;loading=true;error='';recipes=[];
    try{loadCharacters();}catch(cause){characters=[];error=tr('characterError')+' '+cause.message;}
    render();
    try{
      const data=await api('/api/comfy/environments');if(own!==epoch||!host)return;
      environments=data.items||[];
      draft.environmentId=newComposerEnvironment(environments,draft.environmentId).environmentId||'';
      if(!environments.some(row=>row.id===draft.environmentId)){recipes=[];throw new Error(tr('noEnvironment'));}
      const catalog=await api('/api/comfy/environments/'+encodeURIComponent(draft.environmentId)+'/video/catalog');if(own!==epoch||!host)return;
      recipes=(catalog.recipes||[]).filter(row=>row.modes?.includes('image'));
      if(!recipes.some(row=>row.id===draft.recipeId))draft.recipeId=(recipes.find(row=>row.id==='ltx23'&&row.available)||recipes.find(row=>row.available)||recipes[0])?.id||'';
      if(!reference())draft.referenceRole='front';persist();
    }catch(cause){if(own===epoch)error=error||cause.message;}
    finally{if(own===epoch){loading=false;render();}}
  }
  async function handoff(){
    if(readOnly||busy()||!openVideo)return;
    const own=epoch;
    try{
      loadCharacters();const selected=current(),row=reference();if(!selected)throw new Error(tr('missingCharacter'));if(!row)throw new Error(tr('missingReference'));
      const chosen=recipe();buildInfluencerSettings(chosen,draft,'source-validation');if(!persist())return;
      submitting=true;error='';render();
      const data=await api('/api/comfy/environments/'+encodeURIComponent(draft.environmentId)+'/video/sources',{assetId:row.assetId});
      if(own!==epoch||!host)return;
      const source=data.source||data;if(!identifier(source.id))throw new Error(tr('sourceError'));
      if(!Number.isSafeInteger(source.width)||!Number.isSafeInteger(source.height)||source.width<=0||source.height<=0)throw new Error(tr('sourceDimensions'));
      if(source.width*16!==source.height*9)throw new Error(tr('sourceAspect'));
      const settings=buildInfluencerSettings(chosen,draft,source.id);
      const accepted=await openVideo({environmentId:draft.environmentId,name:draft.name||selected.name||tr('untitled'),settings});
      if(accepted===false)throw new Error(tr('handoffDeclined'));
    }catch(cause){if(own===epoch){error=cause.code?tr('error_'+cause.code.replace(/^INFLUENCER_/,'')):cause.message;toast(error,{kind:'error'});}}
    finally{if(own===epoch){submitting=false;render();}}
  }
  function mount(target){
    unmount();host=target;events=new AbortController();const signal=events.signal;
    const requested=new URLSearchParams((host.ownerDocument.defaultView.location.hash||'').split('?')[1]||'').get('characterId');
    if(identifier(requested))draft.characterId=requested;
    host.addEventListener('click',event=>{const node=event.target.closest('[data-ai-action]');if(!node||node.disabled)return;const action=node.dataset.aiAction;
      if(action==='studio'){navigate('composer','character-studio');return;}
      if(action==='copy'){void host.ownerDocument.defaultView.navigator.clipboard.writeText(buildInfluencerPrompt(draft)).then(()=>toast(tr('copied'))).catch(cause=>toast(cause.message,{kind:'error'}));return;}
      if(busy())return;
      if(action==='refresh'){void refresh();return;}
      if(action==='character'&&characters.some(row=>row.id===node.dataset.id)){draft.characterId=node.dataset.id;draft.referenceRole='front';}
      if(action==='reference'&&references().some(row=>row.role===node.dataset.id))draft.referenceRole=node.dataset.id;
      if(action==='preset'&&INFLUENCER_PRESETS.some(row=>row.id===node.dataset.id))draft.preset=node.dataset.id;
      if(action==='reset'){draft={...defaults(),characterId:draft.characterId,environmentId:draft.environmentId,recipeId:draft.recipeId};}
      if(action==='video'){void handoff();return;}persist();render();
    },{signal});
    host.addEventListener('input',event=>{const node=event.target;if(busy()||!node.matches('[data-ai-field]')||node.tagName==='SELECT')return;draft[node.dataset.aiField]=node.value;persist();const prompt=host.querySelector('[data-ai-prompt]');if(prompt)prompt.textContent=buildInfluencerPrompt(draft);if(node.dataset.aiField==='name')host.querySelector('[data-ai-work-name]').textContent=draft.name||tr('untitled');},{signal});
    host.addEventListener('change',event=>{const node=event.target;if(busy()||node.disabled||!node.matches('select[data-ai-field]'))return;draft[node.dataset.aiField]=node.value;persist();render();},{signal});
    void refresh();
  }
  function unmount(){epoch++;events?.abort();loading=false;submitting=false;host=null;}
  return {mount,unmount};
}
