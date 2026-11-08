import {t} from './i18n.js';
import './locales/ai-influencer-create.js';
import './locales/director-film-chat.js';
import {createProductionAssetsCanvas} from './production-assets-canvas.js';
import {createProductionMediaPreview,productionPreviewMediaUrl} from './production-media-preview.js';
import {createWorkspaceLoading} from './workspace-loading.js';
import {logicalRect} from './ui-geometry.js';

const text=value=>typeof value==='string'?value:'';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
const validTarget=value=>value&&validId(value.nodeId)&&/^[a-f0-9]{64}$/i.test(value.bindingDigest);
const coreRoles=['portrait','front','back','fullbody','fullbodyBack','profileLeft','profileRight'];
const optionalRoles=['bodyFront','bodyBack'];
const columnOrder=['request','character','reference','scene','result'];
const defaultTr=(key,values)=>{const name='aiInfluencerCreate.'+key,value=t(name,values);return value===name?t('directorFilmChat.'+key,values):value;};
const localMedia=productionPreviewMediaUrl;

/** Coordinates are presentation only. Every selectable node and edge remains
 * the exact public owner record, including failed requests with no media. */
export function layoutInfluencerAiGraph(input={}){
  const seen=new Set(),source=(Array.isArray(input.nodes)?input.nodes:[]).slice(0,800).filter(item=>{if(!item||typeof item.id!=='string'||!item.id||seen.has(item.id))return false;seen.add(item.id);return true;}),byId=new Map(source.map(item=>[item.id,item])),edges=(Array.isArray(input.edges)?input.edges:[]).filter(edge=>edge&&byId.has(edge.source)&&byId.has(edge.target));
  const neighbors=id=>edges.flatMap(edge=>edge.source===id?[byId.get(edge.target)]:edge.target===id?[byId.get(edge.source)]:[]);
  const columnFor=item=>item.kind==='request'?'request':['candidate','selected-character'].includes(item.kind)?'character':item.kind==='reference'?'reference':item.kind==='scene'?'scene':['video-take','result'].includes(item.kind)?'result':item.kind==='material'&&neighbors(item.id).some(node=>node.kind==='reference')?'reference':item.kind==='material'&&neighbors(item.id).some(node=>['candidate','selected-character'].includes(node.kind))?'character':'request';
  const groups=new Map(columnOrder.map(key=>[key,source.filter(item=>columnFor(item)===key)])),nodes=[],referenceGroups=[],resultGroups=[],presentation=new Map();let height=340;
  const add=(item,x,y,width,nodeHeight,extra={})=>{nodes.push({...item,x,y,width,height:nodeHeight});presentation.set(item.id,extra);return y+nodeHeight+10;};
  for(const [index,column] of columnOrder.entries()){
    const x=18+index*176,items=groups.get(column);let y=52;
    if(column==='reference'){
      const sets=new Map();for(const item of items.filter(item=>item.kind==='reference')){const id=text(item.provenance?.characterId)||'unbound';if(!sets.has(id))sets.set(id,[]);sets.get(id).push(item);}
      for(const [characterId,references] of sets){
        const selected=source.find(item=>item.kind==='selected-character'&&item.provenance?.characterId===characterId),core=references.filter(item=>!optionalRoles.includes(item.provenance?.role)).sort((a,b)=>(coreRoles.indexOf(a.provenance?.role)+1||99)-(coreRoles.indexOf(b.provenance?.role)+1||99)),optional=references.filter(item=>optionalRoles.includes(item.provenance?.role));
        const start=y,coreY=y+48;core.forEach((item,position)=>add(item,x+8+(position%4)*34,coreY+Math.floor(position/4)*68,30,60,{compactReference:true}));
        const optionalY=coreY+Math.ceil(core.length/4)*68+(optional.length?24:0);optional.forEach((item,position)=>add(item,x+8+(position%4)*34,optionalY+Math.floor(position/4)*68,30,60,{compactReference:true}));
        const groupHeight=Math.max(90,optionalY+Math.ceil(optional.length/4)*68-start+8);referenceGroups.push({characterId,title:selected?.title||'',x,y:start,width:152,height:groupHeight,coreIds:core.map(item=>item.id),optionalIds:optional.map(item=>item.id),optionalY:optionalY-start-22});y+=groupHeight+14;
      }
      for(const item of items.filter(item=>item.kind!=='reference'))y=add(item,x,y,152,localMedia(item.thumbnailUrl)?176:90);
    }else if(column==='result'){
      const consumed=new Set();for(const item of items){if(consumed.has(item.id))continue;
        const result=item.kind==='video-take'?items.find(other=>other.kind==='result'&&!consumed.has(other.id)&&edges.some(edge=>edge.source===item.id&&edge.target===other.id)&&item.assetId&&item.assetId===other.assetId&&item.provenance?.requestId&&item.provenance.requestId===other.provenance?.requestId):null;
        if(result){const start=y;consumed.add(item.id);consumed.add(result.id);y=add(item,x+6,y+6,140,42,{hideDuplicateMedia:true});y=add(result,x+6,y-4,140,218);resultGroups.push({ids:[item.id,result.id],x,y:start,width:152,height:y-start-4});y+=10;}
        else{consumed.add(item.id);y=add(item,x,y,152,localMedia(item.thumbnailUrl)?228:90);}
      }
    }else{
      for(const item of items){const portrait=column==='character'&&localMedia(item.thumbnailUrl),compact=item.kind==='candidate'&&item.status!=='selected';y=add(item,x,y,152,compact?74:portrait?208:localMedia(item.thumbnailUrl)?170:90);}
    }
    height=Math.max(height,y+20);
  }
  return {nodes,edges,columns:columnOrder.map((kind,index)=>({kind,x:18+index*176})),referenceGroups,resultGroups,presentation,width:910,height};
}

export function createInfluencerAiCanvas({fetcher=(...args)=>fetch(...args),readCanvas,translate=defaultTr,onSelect=()=>{},onData=()=>{},getNodeActions=()=>[],onNodeAction=()=>{},readTimeoutMs=8000}={}){
  const tr=translate,h=escape,views=new Map(),cards=new Map();let host,detailHost,events,canvas,refs={},work=null,payload=null,graph=null,selection=null,tab='summary',detailKey='',epoch=0,sequence=0,reader,timer,busy=false,again=false,error='';
  const preview=createProductionMediaPreview({getRoot:()=>host,labels:key=>tr({preview:'expandMedia',close:'closeMedia',error:'mediaError'}[key])});
  const node=(tag,className='',value='')=>{const element=host.ownerDocument.createElement(tag);element.className=className;element.textContent=value;return element;};
  const actionButton=(label,action)=>{const element=node('button','button',label);element.type='button';element.dataset.aiicAction=action;return element;};
  const titleFor=item=>item.kind==='reference'&&[...coreRoles,...optionalRoles].includes(item.provenance?.role)?tr('role_'+item.provenance.role):item.title==='Short-video scene'?tr('kind_scene'):item.title||tr('kind_'+item.kind);
  const statusFor=item=>item.kind==='reference'&&['approved','unreviewed','stale','rejected'].includes(item.approval)?tr('referenceApproval_'+item.approval):['complete','completed','saved','available','selected','reused'].includes(item.status)?tr('statusSaved'):['pending','queued','prepared','preparing'].includes(item.status)?tr('statusQueued'):['running','submitting','stopping'].includes(item.status)?tr('statusRunning'):item.status==='failed'?tr('statusFailed'):item.status==='planned'?tr('referencePlanned'):tr('statusRecorded');
  const actionsFor=item=>(getNodeActions(item)||[]).filter(action=>action&&/^[a-z][a-z0-9-]{0,39}$/.test(action.id)&&typeof action.label==='string').slice(0,6);
  const ownerNode=id=>payload?.graph?.nodes.find(item=>item.id===id);
  const adjacent=ids=>new Set((payload?.graph?.edges||[]).flatMap(edge=>ids.has(edge.source)?[edge.target]:ids.has(edge.target)?[edge.source]:[]));
  function getSelection(){
    if(!work||!selection)return null;const current=ownerNode(selection.id),stale=!current||!validTarget(current.chatTarget)||current.chatTarget.bindingDigest!==selection.chatTarget?.bindingDigest||Number.isSafeInteger(work.revision)&&(!payload||payload.revision<work.revision);
    return {projectId:work.id,workId:work.id,revision:payload?.revision,target:selection.chatTarget,title:titleFor(selection),kind:selection.kind,stale};
  }
  function remember(){if(work&&payload)views.set(work.id,{view:canvas?.getView(),selection});}
  function abortRead(){sequence++;reader?.abort();reader=null;clearTimeout(timer);timer=null;busy=false;again=false;}
  function stopMedia(){preview.close();for(const element of detailHost?.querySelectorAll('video,audio')||[]){element.pause();element.removeAttribute('src');element.load();}}
  function paintSelection(){
    if(!graph)return;const linked=adjacent(new Set(selection?[selection.id]:[]));for(const [id,record] of cards){record.element.setAttribute('aria-pressed',String(id===selection?.id));record.element.classList.toggle('is-linked',linked.has(id));}
    for(const path of refs.edges.querySelectorAll('path'))path.classList.toggle('is-linked',path.dataset.source===selection?.id||path.dataset.target===selection?.id);
    for(const group of refs.groups.querySelectorAll('[data-aiic-reference-group]')){const ids=graph.referenceGroups[Number(group.dataset.aiicReferenceGroup)]?.coreIds.concat(graph.referenceGroups[Number(group.dataset.aiicReferenceGroup)]?.optionalIds||[])||[];group.classList.toggle('is-linked',ids.some(id=>id===selection?.id||linked.has(id)));}
  }
  function referenceContext(item){
    const all=payload?.graph?.nodes||[],neighbors=adjacent(new Set([item.id])),characterIds=new Set([item.provenance?.characterId,...all.filter(other=>neighbors.has(other.id)).map(other=>other.provenance?.characterId)].filter(Boolean));
    if(!characterIds.size)for(const character of all.filter(other=>other.kind==='selected-character'&&other.status==='selected'))if(character.provenance?.characterId)characterIds.add(character.provenance.characterId);
    return all.filter(other=>other.kind==='reference'&&(neighbors.has(other.id)||characterIds.has(other.provenance?.characterId)));
  }
  function renderDetail(){
    if(!detailHost)return;const state=getSelection(),item=selection,current=item?ownerNode(item.id):null,actions=item?actionsFor(current||item):[],key=JSON.stringify([item,state,actions,tab,payload?.version||payload?.graphRevision]);if(key===detailKey)return;detailKey=key;
    const mediaKey=item?JSON.stringify([item.id,item.mediaType,item.mediaUrl,item.thumbnailUrl]):'',retainedMedia=mediaKey===detailHost.dataset.aiicMediaKey?detailHost.querySelector('.aiic-detail-media'):null;if(!retainedMedia)stopMedia();detailHost.dataset.aiicMediaKey=mediaKey;
    if(!item){detailHost.innerHTML=`<p class="aiic-detail-empty">${h(tr('selectMaterial'))}</p>`;return;}
    const media=localMedia(item.mediaUrl),thumbnail=localMedia(item.thumbnailUrl),references=referenceContext(item),neighbors=adjacent(new Set([item.id])),history=(payload?.graph?.nodes||[]).filter(other=>other.id!==item.id&&(neighbors.has(other.id)||item.provenance?.requestId&&other.provenance?.requestId===item.provenance.requestId)),facts=(item.details?.facts||[]).filter(fact=>typeof fact?.label==='string'&&['string','number','boolean'].includes(typeof fact.value));
    const related=other=>`<button type="button" class="aiic-related${other.id===item.id?' is-selected':''}" data-aiic-related="${h(other.id)}"${validTarget(other.chatTarget)?'':' disabled'}>${localMedia(other.thumbnailUrl)?`<img src="${h(localMedia(other.thumbnailUrl))}" alt="">`:''}<span><strong>${h(titleFor(other))}</strong><small>${h(statusFor(other))}</small></span></button>`;
    let mediaMarkup='';if(item.mediaType==='video'&&media)mediaMarkup=`<video controls playsinline preload="metadata" src="${h(media)}"${thumbnail?` poster="${h(thumbnail)}"`:''} aria-label="${h(titleFor(item))}"></video>`;else if(item.mediaType==='audio'&&media)mediaMarkup=`<audio controls preload="none" src="${h(media)}" aria-label="${h(titleFor(item))}"></audio>`;else if(item.mediaType==='image'&&(media||thumbnail))mediaMarkup=`<button type="button" data-aiic-action="expand" aria-label="${h(tr('expandMedia'))}"><img src="${h(media||thumbnail)}" alt="${h(titleFor(item))}"></button>`;
    const summaryFacts=facts.filter(fact=>!/^[a-f0-9]{8}-[a-f0-9-]{27,}$|^[a-f0-9]{64}$/i.test(String(fact.value)));
    const summary=`${item.summary?`<p class="aiic-detail-summary">${h(item.summary)}</p>`:''}${summaryFacts.length?`<dl class="aiic-detail-facts">${summaryFacts.map(fact=>`<div><dt>${h(fact.label)}</dt><dd>${h(fact.value)}</dd></div>`).join('')}</dl>`:''}${text(item.details?.text)?`<details class="aiic-detail-text"><summary>${h(tr('recordedText'))}</summary><div>${h(item.details.text)}</div></details>`:''}`;
    const contents=tab==='summary'?summary:tab==='references'?`<p class="aiic-context-label">${h(tr('referenceContext'))}</p><div class="aiic-related-references">${references.map(related).join('')||`<p>${h(tr('noLinkedReferences'))}</p>`}</div>`:`<div class="aiic-related-history">${history.map(related).join('')||`<p>${h(tr('noLinkedHistory'))}</p>`}</div><dl class="aiic-detail-facts"><div><dt>${h(tr('recordedStatus'))}</dt><dd>${h(item.status||'')}</dd></div>${Object.entries(item.provenance||{}).filter(([,value])=>['string','number','boolean'].includes(typeof value)).map(([label,value])=>`<div><dt>${h(label)}</dt><dd>${h(value)}</dd></div>`).join('')}</dl>`;
    detailHost.innerHTML=`<div class="aiic-detail-scroll"><div class="aiic-detail-hero">${mediaMarkup?`<div class="aiic-detail-media">${mediaMarkup}</div>`:''}<header class="aiic-detail-heading"><h3>${h(titleFor(item))}</h3><span>${h(tr('kind_'+item.kind))}</span><span class="aiic-detail-status" data-status="${h(item.status)}" data-approval="${h(item.approval||'')}">${h(statusFor(item))}</span></header></div>${state?.stale?`<div class="aiic-stale" role="status"><p>${h(tr('selectionChanged'))}</p><button type="button" class="button" data-aiic-action="select-current">${h(tr('selectCurrent'))}</button></div>`:''}<nav class="aiic-detail-tabs" role="tablist" aria-label="${h(tr('details'))}">${['summary','references','history'].map(value=>`<button class="button" type="button" role="tab" data-aiic-tab="${value}" aria-selected="${tab===value}" tabindex="${tab===value?0:-1}">${h(tr('detail_'+value))}${value==='references'&&references.length?` <span>${references.length}</span>`:''}</button>`).join('')}</nav><section class="aiic-detail-content" data-aiic-tab-panel="${tab}">${contents}</section></div><div class="aiic-detail-actions"><button type="button" class="button aiic-discuss-primary" data-aiic-action="discuss"${state?.stale?' disabled':''}>${h(tr('discussMaterial'))}</button>${actions.map(action=>`<button type="button" class="button${action.primary?' primary':''}" data-aiic-node-action="${h(action.id)}"${action.disabled||state?.stale?' disabled':''}>${h(action.label)}</button>`).join('')}${mediaMarkup?`<button type="button" class="button" data-aiic-action="expand">${h(tr('expandMedia'))}</button>`:''}</div>`;
    if(retainedMedia)detailHost.querySelector('.aiic-detail-media')?.replaceWith(retainedMedia);
  }
  function selectNode(id,{focus=false}={}){
    const item=ownerNode(id);if(!item||!validTarget(item.chatTarget))return;if(selection?.id!==id)tab='summary';selection=structuredClone(item);paintSelection();renderDetail();if(focus)canvas.focusNode(graph.nodes.find(other=>other.id===id));remember();onSelect(getSelection());
  }
  function clearSelection(){selection=null;detailKey='';paintSelection();renderDetail();remember();onSelect(null);}
  function renderGraph(){
    const live=new Set(graph.nodes.map(item=>item.id));for(const[id,record]of cards)if(!live.has(id)){record.element.remove();cards.delete(id);}
    refs.layer.style.width=graph.width+'px';refs.layer.style.height=graph.height+'px';refs.edges.setAttribute('width',graph.width);refs.edges.setAttribute('height',graph.height);const byId=new Map(graph.nodes.map(item=>[item.id,item]));
    refs.edges.innerHTML=graph.edges.map(edge=>{const from=byId.get(edge.source),to=byId.get(edge.target),x=from.x+from.width,y=from.y+from.height/2,endX=to.x,endY=to.y+to.height/2,c=Math.max(28,Math.abs(endX-x)/2);return `<path data-source="${h(edge.source)}" data-target="${h(edge.target)}" d="M${x} ${y} C${x+c} ${y},${endX-c} ${endY},${endX} ${endY}"/>`;}).join('');
    refs.columns.replaceChildren(...graph.columns.map(column=>{const label=node('span','aiic-column',tr('mapColumn_'+column.kind));label.style.left=column.x+'px';return label;}));
    refs.groups.innerHTML=graph.referenceGroups.map((group,index)=>{const references=group.coreIds.map(ownerNode),approved=references.filter(item=>item?.approval==='approved').length;return `<section class="aiic-reference-group" data-aiic-reference-group="${index}" style="left:${group.x}px;top:${group.y}px;width:${group.width}px;height:${group.height}px"><header><strong>${h(group.title||tr('coreReferences'))}</strong><span>${h(tr('referenceApprovalCount',{approved,total:references.length}))}</span></header>${group.optionalIds.length?`<span class="aiic-optional-heading" style="top:${group.optionalY}px">${h(tr('optionalReferences'))}</span>`:''}</section>`;}).join('')+graph.resultGroups.map(group=>`<div class="aiic-result-group" style="left:${group.x}px;top:${group.y}px;width:${group.width}px;height:${group.height}px"></div>`).join('');
    for(const item of graph.nodes){let record=cards.get(item.id);if(!record){const element=node('button','aiic-node');element.type='button';element.dataset.aiicNode=item.id;record={element,signature:''};cards.set(item.id,record);refs.nodes.append(element);}const element=record.element,mode=graph.presentation.get(item.id)||{},signature=JSON.stringify([item,mode]);element.style.cssText=`left:${item.x}px;top:${item.y}px;width:${item.width}px;height:${item.height}px`;element.disabled=!validTarget(item.chatTarget);element.dataset.kind=text(item.kind);element.dataset.status=text(item.status);element.dataset.approval=text(item.approval);element.dataset.selected=String(Boolean(item.selected||item.status==='selected'));element.classList.toggle('aiic-reference',Boolean(mode.compactReference));element.classList.toggle('aiic-request-receipt',Boolean(mode.hideDuplicateMedia));element.classList.toggle('is-inactive',['candidate','selected-character'].includes(item.kind)&&item.status!=='selected');element.title=titleFor(item)+' · '+statusFor(item);element.setAttribute('aria-label',element.title);
      if(signature!==record.signature){const thumbnail=!mode.hideDuplicateMedia&&localMedia(item.thumbnailUrl);element.innerHTML=`${thumbnail?`<img class="aiic-card-preview" src="${h(thumbnail)}" alt="" loading="lazy">`:mode.compactReference?'<span class="aiic-reference-placeholder" aria-hidden="true"></span>':''}<span class="aiic-card-title"><strong>${h(titleFor(item))}</strong><i class="aiic-card-status" data-status="${h(item.status)}" aria-hidden="true"></i></span>${!mode.compactReference?`<span class="aiic-card-summary">${h(statusFor(item))}</span>`:''}`;record.signature=signature;}
    }
    canvas.setBounds(graph);paintSelection();renderDetail();refs.empty.hidden=Boolean(graph.nodes.length);if(selection)onSelect(getSelection());
  }
  function renderStatus(){if(!host)return;refs.refresh.disabled=busy;refs.notice.textContent=error;refs.notice.hidden=!error;refs.loading.hidden=Boolean(payload)||!busy;refs.empty.hidden=busy||Boolean(graph?.nodes.length);host.setAttribute('aria-busy',String(busy));}
  async function refresh(){
    if(!host||!work||work.deletedAt||work.draft)return;if(busy){again=true;return;}const own=epoch,id=work.id,serial=++sequence,controller=new host.ownerDocument.defaultView.AbortController();reader=controller;let expired=false;busy=true;renderStatus();timer=setTimeout(()=>{expired=true;controller.abort();},readTimeoutMs);
    try{
      const operation=readCanvas?readCanvas(id,{signal:controller.signal}):(async()=>{const response=await fetcher('/api/ai-influencer/works/'+encodeURIComponent(id)+'/canvas',{signal:controller.signal,headers:{'X-AWIW-Request':'1'}}),value=await response.json();if(!response.ok)throw new Error(value?.error?.message||tr('canvasError'));return value;})();
      const value=await Promise.race([operation,new Promise((resolve,reject)=>controller.signal.addEventListener('abort',()=>reject(new DOMException('Aborted','AbortError')),{once:true}))]);
      if(!host||own!==epoch||serial!==sequence||work?.id!==id)return;const returnedId=value?.workId||value?.work?.id||value?.projectId,revision=value?.work?.revision??value?.revision;
      if(returnedId!==id||!Number.isSafeInteger(revision)||revision<0||Number.isSafeInteger(work.revision)&&revision<work.revision||!Array.isArray(value.graph?.nodes)||!Array.isArray(value.graph.edges))throw new Error(tr('canvasError'));
      error='';const changed=!payload||value.version!==payload.version||value.graphRevision!==payload.graphRevision||JSON.stringify(value.graph)!==JSON.stringify(payload.graph),firstView=!views.get(id)?.view;payload={...value,revision};work={...work,revision};const current=selection&&ownerNode(selection.id);if(current&&validTarget(current.chatTarget)&&current.chatTarget.bindingDigest===selection.chatTarget?.bindingDigest)selection=structuredClone(current);if(changed){graph=layoutInfluencerAiGraph(value.graph);renderGraph();if(firstView){const width=logicalRect(refs.viewport).width||refs.viewport.clientWidth||960;canvas.setView({x:12,y:12,scale:Math.max(.2,Math.min(1,(width-32)/graph.width))});}remember();}else{renderDetail();if(selection)onSelect(getSelection());}onData(value);
    }catch(failure){if(host&&own===epoch&&serial===sequence&&(failure.name!=='AbortError'||expired))error=expired?tr('canvasTimeout'):failure.message;}
    finally{if(host&&own===epoch&&serial===sequence){clearTimeout(timer);timer=null;reader=null;busy=false;renderStatus();if(again){again=false;void refresh();}}}
  }
  function update(value){
    if(!host)return;const next=validId(value?.id)?{id:value.id,revision:value.revision,deletedAt:value.deletedAt,draft:value.draft}:null;
    if(work?.id===next?.id&&work?.deletedAt===next?.deletedAt&&work?.draft===next?.draft){const changed=work?.revision!==next?.revision;work=next;if(changed){abortRead();renderDetail();if(selection)onSelect(getSelection());void refresh();}return;}
    remember();abortRead();epoch++;stopMedia();work=next;payload=null;graph=null;cards.clear();refs.nodes.replaceChildren();refs.edges.replaceChildren();refs.groups.replaceChildren();refs.columns.replaceChildren();selection=work?views.get(work.id)?.selection||null:null;detailKey='';tab='summary';error='';renderDetail();onSelect(null);canvas.setView(work?views.get(work.id)?.view||{x:12,y:12,scale:1}:{x:12,y:12,scale:1});renderStatus();if(work&&!work.deletedAt&&!work.draft)void refresh();
  }
  function unmount(){remember();abortRead();epoch++;stopMedia();events?.abort();canvas?.dispose();host=null;detailHost=null;refs={};work=null;payload=null;graph=null;selection=null;cards.clear();detailKey='';}
  function mount(element,{details}={}){
    unmount();host=element;detailHost=details;events=new host.ownerDocument.defaultView.AbortController();host.classList.add('aiic-canvas');detailHost?.classList.add('aiic-detail');const toolbar=node('div','aiic-toolbar');
    const tool=(label,action,icon)=>{const button=actionButton(label,action);button.title=label;button.setAttribute('aria-label',label);button.classList.add('aiic-tool');if(icon)button.innerHTML=`<img class="icon" src="/public/icons/${icon}.svg" alt="">`;return button;};refs.refresh=tool(tr('refreshMap'),'refresh','refresh-cw');refs.zoom=node('output','aiic-zoom','100%');toolbar.append(node('h2','aiic-map-title',tr('mapTitle')),tool(tr('fitMap'),'fit','scan'),tool('−','zoom-out'),refs.zoom,tool('+','zoom-in'),refs.refresh,tool(tr('resetMap'),'reset','rotate-ccw'));toolbar.querySelector('[data-aiic-action=zoom-in]').setAttribute('aria-label',tr('zoomIn'));toolbar.querySelector('[data-aiic-action=zoom-out]').setAttribute('aria-label',tr('zoomOut'));
    refs.notice=node('p','aiic-notice');refs.notice.setAttribute('role','status');refs.viewport=node('div','aiic-viewport');refs.viewport.tabIndex=0;refs.viewport.setAttribute('role','region');refs.viewport.setAttribute('aria-label',tr('mapTitle'));refs.layer=node('div','aiic-layer');refs.edges=host.ownerDocument.createElementNS('http://www.w3.org/2000/svg','svg');refs.edges.classList.add('aiic-edges');refs.edges.setAttribute('aria-hidden','true');refs.columns=node('div','aiic-columns');refs.groups=node('div','aiic-groups');refs.nodes=node('div','aiic-nodes');refs.layer.append(refs.edges,refs.columns,refs.groups,refs.nodes);refs.empty=node('p','aiic-empty',tr('emptyMap'));refs.loading=createWorkspaceLoading({document:host.ownerDocument,label:tr('canvasLoading'),className:'aiic-loading'});refs.loading.hidden=true;refs.viewport.append(refs.layer,refs.empty,refs.loading);host.replaceChildren(toolbar,refs.notice,refs.viewport);
    canvas=createProductionAssetsCanvas({getViewport:()=>refs.viewport,getLayer:()=>refs.layer,alignTop:true,onChange:view=>{if(refs.zoom)refs.zoom.textContent=Math.round(view.scale*100)+'%';if(work&&payload)views.set(work.id,{view,selection});}});canvas.mount();
    const onClick=event=>{
      const tabButton=event.target.closest('[data-aiic-tab]');if(tabButton){tab=tabButton.dataset.aiicTab;renderDetail();return;}
      const selected=event.target.closest('[data-aiic-node],[data-aiic-related]');if(selected&&!selected.disabled){selectNode(selected.dataset.aiicNode||selected.dataset.aiicRelated);return;}
      const custom=event.target.closest('[data-aiic-node-action]');if(custom){const item=ownerNode(selection?.id),action=custom.dataset.aiicNodeAction,state=getSelection();if(item&&!custom.disabled&&!state?.stale&&validTarget(item.chatTarget)&&actionsFor(item).some(value=>value.id===action&&!value.disabled)){const own=epoch;void Promise.resolve().then(()=>{const current=getSelection();if(host&&own===epoch&&!current?.stale&&current?.revision===state.revision&&current?.target.nodeId===state.target.nodeId&&current?.target.bindingDigest===state.target.bindingDigest&&actionsFor(ownerNode(item.id)||item).some(value=>value.id===action&&!value.disabled))return onNodeAction(action,structuredClone(item));}).catch(failure=>{if(host&&own===epoch){error=failure.message;renderStatus();}});}return;}
      const origin=event.target.closest('[data-aiic-action]'),action=origin?.dataset.aiicAction;if(action==='refresh')void refresh();else if(action==='fit')canvas.fit();else if(action==='reset')canvas.reset();else if(action==='zoom-in')canvas.zoomBy(1.2);else if(action==='zoom-out')canvas.zoomBy(1/1.2);else if(action==='select-current')selectNode(selection?.id);else if(action==='discuss'&&!getSelection()?.stale)onSelect({...getSelection(),openChat:true});else if(action==='expand'&&selection)preview.open(selection,{origin,inlineMedia:detailHost?.querySelector('video,audio')});
    };host.addEventListener('click',onClick,{signal:events.signal});detailHost?.addEventListener('click',onClick,{signal:events.signal});detailHost?.addEventListener('keydown',event=>{if(!event.target.closest('[data-aiic-tab]'))return;const tabs=['summary','references','history'],index=tabs.indexOf(tab),next=event.key==='Home'?0:event.key==='End'?2:event.key==='ArrowRight'?(index+1)%3:event.key==='ArrowLeft'?(index+2)%3:-1;if(next<0)return;event.preventDefault();tab=tabs[next];renderDetail();detailHost.querySelector('[data-aiic-tab="'+tab+'"]')?.focus();},{signal:events.signal});renderDetail();renderStatus();
  }
  return {mount,update,refresh,unmount,clearSelection,selectNode,refreshActions:()=>{detailKey='';renderDetail();},getSelection};
}
