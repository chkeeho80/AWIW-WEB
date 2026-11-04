import { t, getLocale } from './i18n.js';
import './locales/character-assets.js';
import './locales/character-studio.js';
import { createAssetNavigationPanel } from './asset-navigation-panel.js';
import { createProductionMediaPreview, productionPreviewMediaUrl } from './production-media-preview.js';
import { createWorkspaceLoading } from './workspace-loading.js';

const coreRoles = ['portrait','front','back','fullbody','fullbodyBack','profileLeft','profileRight'];
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const safeId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);

/** A read-only library over the same saved Character records used by the composer. */
export function createCharacterAssets({icon=()=>'',escapeHtml=escapeText,fetcher=(...args)=>fetch(...args)}={}) {
  const h=escapeHtml, text=(key,values)=>t('characterAssets.'+key,values);
  const navigation=createAssetNavigationPanel({key:'character-references',externalResize:true});
  let root=null,win=null,events=null,timer=null,searchTimer=null,listRead=null,detailRead=null;
  let items=[],total=0,query='',characterId='',payload=null,history=[],historyTotal=0,listBusy=false,detailBusy=false;
  let listEpoch=0,detailEpoch=0,listKey='',contentKey='',listError=false,detailError=false;
  const mediaById=new Map();
  const preview=createProductionMediaPreview({getRoot:()=>root,labels:key=>text({preview:'preview',close:'close',error:'mediaError'}[key])});
  const el=selector=>root?.querySelector(selector);
  const roleText=role=>{const key='characterStudio.role_'+role,label=t(key);return label===key?text('source'):label;};
  const dateText=value=>{const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleDateString(getLocale()==='ko'?'ko-KR':'en-US',{year:'numeric',month:'short',day:'numeric'}):'';};
  const button=(label,action,extra='')=>`<button type="button" class="button" data-ca-action="${action}" ${extra}>${h(label)}</button>`;
  function image(row,{large=false,alt=''}={}) {
    const url=productionPreviewMediaUrl(large?row?.mediaUrl||row?.thumbnailUrl:row?.thumbnailUrl||row?.mediaUrl);
    return url && row?.available!==false ? `<img src="${h(url)}" alt="${h(alt)}" loading="lazy" decoding="async">` : `<span class="ca-missing">${icon('image')}<span>${h(text('missing'))}</span></span>`;
  }
  function mediaCard(row,{role='',approved=false}={}) {
    if(!safeId(row?.assetId))return '';
    mediaById.set(row.assetId,row);
    const title=role?roleText(role):(row.roles||[]).map(roleText).join(' · ')||text('source');
    return `<article class="ca-media-card${approved?' is-approved':''}" data-ca-asset="${h(row.assetId)}">
      <button type="button" class="ca-image" data-ca-preview="${h(row.assetId)}" aria-label="${h(text('preview')+' · '+title)}">${image(row,{alt:title})}</button>
      <div class="ca-media-copy"><strong>${h(title)}</strong><span>${h(approved?text('current'):dateText(row.createdAt)||text('review'))}</span>${row.generated===false?`<small>${h(text('existingAsset'))}</small>`:''}</div>
      ${row.prompt?`<details class="ca-prompt"><summary>${h(text('settings'))}</summary><strong>${h(text('prompt'))}</strong><p>${h(row.prompt)}</p></details>`:''}</article>`;
  }
  function listCard(row,compact=false) {
    if(!safeId(row?.id))return '';
    return `<button type="button" class="${compact?'ca-character-row':'ca-character-card'}" data-ca-character="${h(row.id)}" aria-pressed="${row.id===characterId}">
      <span class="ca-character-image">${image(row.canonical,{alt:row.name||text('unnamed')})}</span>
      <span class="ca-character-copy"><strong>${h(row.name||text('unnamed'))}</strong><span>${h(text('approvedCount',{count:row.approvedCount||0}))}</span><small>${h(text('generatedCount',{count:row.generatedCount||0}))}</small></span></button>`;
  }
  function renderList() {
    if(!root)return;
    const key=JSON.stringify([items,characterId]);
    if(key!==listKey){listKey=key;el('[data-ca-characters]').innerHTML=items.map(row=>listCard(row,true)).join('');}
    el('[data-ca-list-feedback]').innerHTML=listError?`<p role="alert">${h(text('error'))}</p>${button(text('retry'),'refresh')}`:'';
    el('[data-ca-count]').textContent=text('count',{count:total});
    el('[data-ca-list-more]').hidden=listBusy||items.length>=total;
    el('[data-ca-list-refresh]').disabled=listBusy;
    if(!characterId)renderOverview();
  }
  function renderOverview() {
    const key=JSON.stringify(['overview',items,listError,listBusy]);if(key===contentKey)return;contentKey=key;
    mediaById.clear();
    el('[data-ca-content]').innerHTML=items.length?`<section class="ca-overview"><header class="ca-section-heading"><h2>${h(text('characters'))}</h2><span>${h(text('count',{count:total}))}</span></header><div class="ca-character-grid">${items.map(row=>listCard(row)).join('')}</div></section>`:`<div class="ca-empty"><span class="ca-empty-icon">${icon('image')}</span><h2>${h(text(listError?'error':query?'noMatches':'empty'))}</h2><p>${h(text('emptyHelp'))}</p>${listError?button(text('retry'),'refresh'):''}</div>`;
    if(listBusy&&!items.length)showLoading();
  }
  function showLoading() {
    const content=el('[data-ca-content]');if(content)content.replaceChildren(createWorkspaceLoading({document:root.ownerDocument,label:text('loading')}));
  }
  function renderDetail() {
    if(!payload||!root)return;
    const key=JSON.stringify([payload.character,payload.canonical,payload.approved,history,historyTotal,payload.generatedCount,payload.history?.generatedCount]);
    if(key===contentKey)return;
    contentKey=key;mediaById.clear();
    const character=payload.character,approved=Array.isArray(payload.approved)?payload.approved:[];
    const core=approved.filter(row=>coreRoles.includes(row.role)),extra=approved.filter(row=>!coreRoles.includes(row.role));
    if(payload.canonical?.assetId)mediaById.set(payload.canonical.assetId,payload.canonical);
    el('[data-ca-content]').innerHTML=`<header class="ca-character-heading">
      <button type="button" class="ca-baseline" data-ca-preview="${h(payload.canonical?.assetId||'')}" aria-label="${h(text('preview')+' · '+text('baseline'))}">${image(payload.canonical,{alt:text('baseline')})}</button>
      <div class="ca-title-copy"><span class="ca-eyebrow">${h(text(character.parentId?'parent':'baseline'))}</span><h2>${h(character.name||text('unnamed'))}</h2><p>${h(text('approvedCount',{count:approved.length}))} · ${h(text('generatedCount',{count:Number(payload.generatedCount??payload.history?.generatedCount)||0}))}</p></div>
      <a class="button" href="#composer/character-studio?characterId=${encodeURIComponent(character.id)}">${h(text('openComposer'))} ${icon('arrow-up-right')}</a></header>
      <p class="ca-read-error" data-ca-detail-error role="status" hidden></p>
      <section class="ca-approved"><header class="ca-section-heading"><h2>${h(text('approved'))}</h2><span>${core.length} / 7</span></header><p class="ca-hint">${h(text('approvedHelp'))}</p>
      ${core.length?`<div class="ca-reference-grid">${core.map(row=>mediaCard(row,{role:row.role,approved:true})).join('')}</div>`:`<p class="ca-hint">${h(text('noApproved'))}</p>`}
      ${extra.length?`<details class="ca-optional"><summary>${h(text('optional',{count:extra.length}))}</summary><div class="ca-reference-grid">${extra.map(row=>mediaCard(row,{role:row.role,approved:true})).join('')}</div></details>`:''}</section>
      <section class="ca-history"><header class="ca-section-heading"><h2>${h(text('history'))}</h2><span>${historyTotal}</span></header><p class="ca-hint">${h(text('historyHelp'))}</p>
      ${history.length?`<div class="ca-history-grid">${history.map(row=>mediaCard(row,{approved:approved.some(value=>value.assetId===row.assetId)})).join('')}</div>`:`<p class="ca-hint">${h(text('noHistory'))}</p>`}
      ${button(text('more'),'history-more',`data-ca-history-more${history.length>=historyTotal?' hidden':''}`)}</section>`;
    renderDetailError();
  }
  function renderDetailError(){const feedback=el('[data-ca-detail-error]');if(feedback){feedback.hidden=!detailError;feedback.textContent=detailError?text('error'):'';}}
  async function get(url,controller) {
    const timeout=setTimeout(()=>controller.abort(),15000);
    try{const response=await fetcher(url,{signal:controller.signal,headers:{Accept:'application/json'}});if(!response.ok)throw new Error('character-assets-read-failed');return await response.json();}
    finally{clearTimeout(timeout);}
  }
  async function loadList({append=false,quiet=false}={}) {
    if(!root||quiet&&listBusy)return;
    listRead?.abort();const controller=listRead=new AbortController(),epoch=++listEpoch;
    listBusy=true;listError=false;if(!quiet)renderList();
    try{const data=await get('/api/character-assets?'+new URLSearchParams({offset:String(append?items.length:0),limit:String(quiet?Math.min(120,Math.max(40,items.length)):40),q:query}),controller);
      if(!root||epoch!==listEpoch)return;
      const rows=(data.items||[]).filter(row=>safeId(row.id));
      items=[...new Map([...(append?items:[]),...rows].map(row=>[row.id,row])).values()];
      total=Number(data.total)||0;
    }catch{if(root&&epoch===listEpoch&&!controller.signal.aborted)listError=true;}
    finally{if(root&&epoch===listEpoch){listBusy=false;renderList();}}
  }
  async function loadDetail(id,{append=false,quiet=false}={}) {
    if(!safeId(id)||!root||quiet&&detailBusy)return;
    detailRead?.abort();const controller=detailRead=new AbortController(),epoch=++detailEpoch;
    detailBusy=true;detailError=false;
    if(!quiet&&!append){payload=null;history=[];historyTotal=0;contentKey='';showLoading();}
    try{let wanted=quiet?Math.max(60,history.length):60,rebase=false;const firstLimit=Math.min(120,wanted);
      const readPage=(offset,limit)=>get('/api/character-assets/'+encodeURIComponent(id)+'?'+new URLSearchParams({offset:String(offset),limit:String(limit)}),controller);
      let data=await readPage(append?history.length:0,firstLimit);
      if(!root||epoch!==detailEpoch||id!==characterId||!safeId(data.character?.id))return;
      if(append&&payload&&data.revision!==payload.revision){
        rebase=true;wanted=history.length+60;data=await readPage(0,Math.min(120,wanted));
        if(!root||epoch!==detailEpoch||id!==characterId||!safeId(data.character?.id))return;
      }
      const rows=Array.isArray(data.history?.items)?[...data.history.items]:[],nextTotal=Number(data.history?.total)||0;
      while((quiet||rebase)&&rows.length<Math.min(wanted,nextTotal)){
        const page=await readPage(rows.length,Math.min(120,wanted-rows.length));
        if(!root||epoch!==detailEpoch||id!==characterId)return;
        if(page.revision!==data.revision||page.character?.id!==data.character.id||!Array.isArray(page.history?.items)||!page.history.items.length)throw new Error('character-assets-snapshot-changed');
        rows.push(...page.history.items);
      }
      payload=data;history=[...new Map([...(append&&!rebase?history:[]),...rows].map(row=>[row.assetId,row])).values()];historyTotal=nextTotal;renderDetail();
    }catch{if(root&&epoch===detailEpoch&&!controller.signal.aborted){detailError=true;if(payload)renderDetailError();else{contentKey='';el('[data-ca-content]').innerHTML=`<div class="ca-empty"><h2>${h(text('error'))}</h2>${button(text('retry'),'retry-detail')}</div>`;}}}
    finally{if(root&&epoch===detailEpoch){detailBusy=false;const more=el('[data-ca-history-more]');if(more)more.disabled=false;}}
  }
  function readId(){const [route,search='']=win.location.hash.split('?');return route==='#assets/characters'?new URLSearchParams(search).get('character')||'':'';}
  function select(id,{write=true}={}) {
    if(id&&!safeId(id))return;
    if(id===characterId&&payload)return;
    preview.close();detailRead?.abort();detailEpoch++;characterId=id;payload=null;history=[];contentKey='';
    if(write){const hash='#assets/characters'+(id?'?'+new URLSearchParams({character:id}):'');if(hash!==win.location.hash)win.history.pushState(win.history.state,'',hash);}
    el('[data-ca-all]').hidden=!id;renderList();
    if(id)void loadDetail(id);else renderOverview();
  }
  function schedule(){clearTimeout(timer);if(!root)return;timer=setTimeout(async()=>{if(!root)return;if(root.ownerDocument.visibilityState!=='hidden'){await Promise.allSettled([loadList({quiet:true}),characterId?loadDetail(characterId,{quiet:true}):Promise.resolve()]);}schedule();},5000);}
  function mount(target) {
    unmount();root=target;win=target.ownerDocument.defaultView;events=new win.AbortController();const {signal}=events;
    items=[];total=0;query='';characterId='';payload=null;listKey=contentKey='';
    root.innerHTML=`<section class="character-assets"><header class="ca-heading studio-heading"><div><span class="studio-kicker">${h(text('kicker'))}</span><h1>${h(text('title'))}</h1></div><p>${h(text('description'))}</p></header>
      <div class="ca-layout" ${navigation.layoutAttributes()}>
      ${navigation.render({id:'ca-character-navigation',label:text('characters'),className:'ca-navigation',icon,escapeHtml:h,
        headerActions:`<button type="button" class="panel-header-toggle" data-ca-action="refresh" data-ca-list-refresh aria-label="${h(text('refresh'))}" title="${h(text('refresh'))}">${icon('refresh-cw')}</button>`,
        content:`<label class="ca-search"><span class="sr-only">${h(text('search'))}</span><input type="search" data-ca-search maxlength="200" placeholder="${h(text('search'))}"></label><button type="button" class="ca-all" data-ca-action="all" data-ca-all hidden>${icon('chevron-left')} ${h(text('all'))}</button><div data-ca-characters class="ca-character-list"></div><div data-ca-list-feedback class="ca-feedback"></div>`,
        actions:`<span data-ca-count class="ca-hint"></span>${button(text('more'),'list-more','data-ca-list-more hidden')}`})}
      ${navigation.renderResizeGap({id:'ca-character-navigation'})}<main class="ca-content" data-ca-content></main></div></section>`;
    navigation.mount(root,{signal});
    root.addEventListener('click',event=>{
      const target=event.target.closest('[data-ca-character],[data-ca-preview],[data-ca-action]');if(!target)return;
      if(target.hasAttribute('data-ca-character')){select(target.dataset.caCharacter);return;}
      if(target.hasAttribute('data-ca-preview')){const row=mediaById.get(target.dataset.caPreview);if(row)preview.open({...row,mediaType:'image',title:(row.roles||[]).map(roleText).join(' · ')||text('baseline')},{origin:target});return;}
      const action=target.dataset.caAction;
      if(action==='all')select('');
      else if(action==='refresh'){void loadList();if(characterId)void loadDetail(characterId,{quiet:true});}
      else if(action==='list-more')void loadList({append:true});
      else if(action==='retry-detail')void loadDetail(characterId);
      else if(action==='history-more'){target.disabled=true;void loadDetail(characterId,{append:true});}
    },{signal});
    root.addEventListener('input',event=>{if(!event.target.matches('[data-ca-search]'))return;query=event.target.value;clearTimeout(searchTimer);searchTimer=setTimeout(()=>void loadList(),250);},{signal});
    const onRoute=()=>{if(win.location.hash.split('?')[0]==='#assets/characters')select(readId(),{write:false});};
    win.addEventListener('hashchange',onRoute,{signal});win.addEventListener('popstate',onRoute,{signal});
    root.addEventListener('error',event=>{
      if(event.target.tagName!=='IMG'||!event.target.closest('.ca-character-image,.ca-image,.ca-baseline'))return;
      const fallback=root.ownerDocument.createElement('span');fallback.className='ca-missing';fallback.textContent=text('missing');event.target.replaceWith(fallback);
    },{capture:true,signal});
    const id=readId();void loadList();if(id)select(id,{write:false});schedule();
  }
  function unmount(){clearTimeout(timer);clearTimeout(searchTimer);listRead?.abort();detailRead?.abort();listEpoch++;detailEpoch++;preview.close();navigation.dispose();events?.abort();root=win=events=null;payload=null;mediaById.clear();listBusy=detailBusy=false;}
  return {mount,unmount};
}
