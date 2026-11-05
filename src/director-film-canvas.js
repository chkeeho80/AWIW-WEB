import {t} from './i18n.js';
import './locales/director-film-chat.js';
import {createProductionAssetsCanvas,layoutProductionGraph} from './production-assets-canvas.js';
import {createProductionMediaPreview} from './production-media-preview.js';
import {createWorkspaceLoading} from './workspace-loading.js';
import {renderVideoEditorLink,savedVideoMaterialAssetId} from './video-edit-entry.js';

const defaultTr=(key,values)=>t('directorFilmChat.'+key,values);
const text=value=>typeof value==='string'?value:'';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,200}$/.test(value);
const validTarget=value=>value&&typeof value.nodeId==='string'&&value.nodeId.length>0&&value.nodeId.length<=300&&/^[a-f0-9]{64}$/i.test(value.bindingDigest);
const kinds=new Set(['request','story','reference','shot','take','sound','assembly','result','evidence','review','decision']);
const inspectionKinds=new Set(['evidence','review','decision']);

// Keep previews on their existing local media owners, never arbitrary saved URLs.
export function directorCanvasMediaUrl(value){
  if(typeof value!=='string'||value.length>2048||!/^\/api\/(?:gallery|comfy|director|production-materials)\//.test(value)||/[\s\\\u0000-\u001f\u007f]/.test(value)||/%2f|%5c/i.test(value))return '';
  try{const parsed=new URL(value,'http://awiw.local');return parsed.origin==='http://awiw.local'&&!decodeURIComponent(value.split(/[?#]/)[0]).split('/').some(part=>part==='.'||part==='..')?value:'';}catch{return '';}
}

export function createDirectorFilmCanvas({fetcher=(...args)=>fetch(...args),onSelect=()=>{},readTimeoutMs=8000,readCanvas,translate=defaultTr,columnKinds,rowAlignments,showInspectionRecords=true,getNodeActions=()=>[],onNodeAction=()=>{},onData=()=>{}}={}){
  const tr=translate;
  let host,detailHost,refs={},events,reader,timeout,canvas,work=null,payload=null,graph=null,selection=null,epoch=0,sequence=0,busy=false,refreshAgain=false,error='',detailKey='',showInspection=false;
  const views=new Map(),cards=new Map();
  const preview=createProductionMediaPreview({getRoot:()=>host,labels:key=>tr({preview:'expandMedia',close:'closeMedia',error:'mediaError'}[key])});
  const h=escape;
  const kind=value=>tr(kinds.has(value)||columnKinds?.includes(value)?'kind_'+value:'kind_other');
  const actionsFor=item=>(getNodeActions(item)||[]).filter(action=>action&&/^[a-z][a-z0-9-]{0,39}$/.test(action.id)&&typeof action.label==='string').slice(0,4);
  const node=(tag,className='',value='')=>{const element=host.ownerDocument.createElement(tag);element.className=className;element.textContent=value;return element;};
  const button=(label,action)=>{const element=node('button','button',label);element.type='button';element.dataset.fmAction=action;return element;};
  const stopMedia=()=>{preview.close();for(const element of detailHost?.querySelectorAll('video,audio')||[]){element.pause();element.removeAttribute('src');element.load();}};
  function remember(){if(work&&payload)views.set(work.id,{view:canvas?.getView(),selection,showInspection});}
  function abortRead(){sequence++;reader?.abort();reader=null;clearTimeout(timeout);timeout=null;busy=false;refreshAgain=false;}
  function selectionState(){
    if(!selection)return null;const current=graph?.nodes.find(item=>item.id===selection.node.id);
    const stale=!current||!validTarget(current.chatTarget)||current.chatTarget.bindingDigest!==selection.node.chatTarget?.bindingDigest;
    return {projectId:work.id,target:selection.node.chatTarget,title:selection.node.title||kind(selection.node.kind),kind:selection.node.kind,stale};
  }
  function renderDetail(){
    if(!detailHost)return;const state=selectionState(),item=selection?.node,current=graph?.nodes.find(value=>value.id===item?.id),actions=item?actionsFor(current||item):[],key=JSON.stringify([item,state?.stale,actions]);if(detailKey===key)return;detailKey=key;stopMedia();
    if(!item){detailHost.innerHTML=`<p class="fm-hint">${h(tr('selectMaterial'))}</p>`;return;}
    const media=directorCanvasMediaUrl(item.mediaUrl),thumbnail=directorCanvasMediaUrl(item.thumbnailUrl),facts=(item.details?.facts||[]).filter(fact=>typeof fact?.label==='string'&&['string','number','boolean'].includes(typeof fact.value));
    let mediaMarkup='';if(item.mediaType==='video'&&media)mediaMarkup=`<video controls playsinline preload="none" src="${h(media)}"${thumbnail?` poster="${h(thumbnail)}"`:''} aria-label="${h(item.title)}"></video>`;else if(item.mediaType==='audio'&&media)mediaMarkup=`<audio controls preload="none" src="${h(media)}" aria-label="${h(item.title)}"></audio>`;else if(item.mediaType==='image'&&(media||thumbnail))mediaMarkup=`<button type="button" class="fm-image-preview" data-fm-action="expand" aria-label="${h(tr('expandMedia'))}"><img src="${h(media||thumbnail)}" alt="${h(item.title)}"></button>`;
    detailHost.innerHTML=`<header class="fm-detail-title"><span>${h(kind(item.kind))}</span><h3>${h(item.title||kind(item.kind))}</h3></header>${item.kind==='review'&&item.currentValidity==='not-revalidated'?`<p class="fm-hint">${h(tr('savedReviewUnverified'))}</p>`:''}${state?.stale?`<p class="fm-stale" role="status">${h(tr('selectionChanged'))}</p><button class="button" type="button" data-fm-action="select-current">${h(tr('selectCurrent'))}</button>`:''}${mediaMarkup?`<div class="fm-detail-media">${mediaMarkup}</div>`:''}<div class="fm-detail-actions">${actions.map(action=>`<button type="button" class="button${action.primary?' primary':''}" data-fm-node-action="${h(action.id)}"${action.disabled||state?.stale?' disabled':''}>${h(action.label)}</button>`).join('')}${mediaMarkup?`<button type="button" class="button" data-fm-action="expand">${h(tr('expandMedia'))}</button>`:''}<button type="button" class="button" data-fm-action="focus">${h(tr('focusMaterial'))}</button><button type="button" class="button" data-fm-action="open-chat">${h(tr('discussMaterial'))}</button></div>${item.summary?`<p class="fm-detail-summary">${h(item.summary)}</p>`:''}${text(item.details?.text)?`<div class="fm-detail-text">${h(item.details.text)}</div>`:''}${facts.length?`<dl>${facts.map(fact=>`<div><dt>${h(fact.label)}</dt><dd>${h(fact.value)}</dd></div>`).join('')}</dl>`:''}`;
    if(media&&!state?.stale)detailHost.querySelector('.fm-detail-actions')?.insertAdjacentHTML('beforeend',renderVideoEditorLink(savedVideoMaterialAssetId(item)));
  }
  function select(id,{focus=false}={}){
    const item=graph?.nodes.find(value=>value.id===id);if(!item||!validTarget(item.chatTarget))return;
    selection={node:structuredClone(item)};for(const [key,record]of cards)record.element.setAttribute('aria-pressed',String(key===id));renderDetail();if(focus)canvas.focusNode(item);remember();onSelect(selectionState());
  }
  function clearSelection(){selection=null;detailKey='';for(const record of cards.values())record.element.setAttribute('aria-pressed','false');renderDetail();remember();onSelect(null);}
  function projectGraph(){graph=layoutProductionGraph({nodes:payload.graph.nodes.filter(item=>showInspection||!inspectionKinds.has(item.kind)),edges:payload.graph.edges},{kinds:columnKinds,alignments:rowAlignments});}
  function renderGraph(){
    if(!host||!graph)return;
    const live=new Set(graph.nodes.map(item=>item.id));for(const[id,record]of cards)if(!live.has(id)){record.element.remove();cards.delete(id);}
    const byId=new Map(graph.nodes.map(item=>[item.id,item]));refs.edges.innerHTML=graph.edges.map(edge=>{const from=byId.get(edge.source),to=byId.get(edge.target),x=from.x+from.width,y=from.y+from.height/2,endX=to.x,endY=to.y+to.height/2,control=Math.max(32,Math.abs(endX-x)/2);return `<path d="M${x} ${y} C${x+control} ${y},${endX-control} ${endY},${endX} ${endY}"/>`;}).join('');
    refs.edges.setAttribute('width',graph.width);refs.edges.setAttribute('height',graph.height);refs.layer.style.width=graph.width+'px';refs.layer.style.height=graph.height+'px';
    refs.columns.replaceChildren(...graph.columns.map(column=>{const label=node('span','fm-column',kind(column.kind));label.style.left=column.x+'px';return label;}));
    for(const item of graph.nodes){let record=cards.get(item.id);if(!record){const element=node('button','fm-node');element.type='button';element.dataset.fmNode=item.id;record={element,signature:''};cards.set(item.id,record);refs.nodes.append(element);}const element=record.element,signature=JSON.stringify(item);element.style.cssText=`left:${item.x}px;top:${item.y}px;width:${item.width}px;height:${item.height}px`;element.setAttribute('aria-pressed',String(selection?.node.id===item.id));element.disabled=!validTarget(item.chatTarget);
      if(signature!==record.signature){const thumbnail=directorCanvasMediaUrl(item.thumbnailUrl);element.innerHTML=`<span class="fm-node-top">${h(kind(item.kind))}<i data-status="${h(text(item.status))}" aria-hidden="true"></i></span><span class="fm-node-body">${thumbnail?`<img src="${h(thumbnail)}" alt="" loading="lazy">`:''}<span><strong>${h(item.title||kind(item.kind))}</strong><small>${h(item.summary||'')}</small></span></span>`;record.signature=signature;}
    }
    refs.empty.hidden=Boolean(graph.nodes.length);refs.inspection.setAttribute('aria-pressed',String(showInspection));canvas.setBounds(graph);renderDetail();if(selection)onSelect(selectionState());
  }
  async function refresh(){
    if(!host||!work||work.deletedAt)return;if(busy){refreshAgain=true;return;}
    const own=epoch,id=work.id,serial=++sequence;reader=new host.ownerDocument.defaultView.AbortController();const controller=reader;let expired=false;busy=true;renderStatus();
    timeout=setTimeout(()=>{expired=true;controller.abort();},readTimeoutMs);
    try{let value;if(readCanvas)value=await readCanvas(id,{signal:controller.signal});else{const response=await fetcher('/api/director/projects/'+encodeURIComponent(id)+'/canvas',{signal:controller.signal,headers:{'X-AWIW-Request':'1'}});value=await response.json();if(!response.ok)throw new Error(value?.error?.message||tr('canvasError'));}if(!host||own!==epoch||serial!==sequence||work?.id!==id)return;const idValue=value?.workId||value?.work?.id||value?.projectId,revision=value?.work?.revision??value?.revision;if(idValue!==id||!Number.isSafeInteger(revision)||!Array.isArray(value.graph?.nodes)||!Array.isArray(value.graph.edges))throw new Error(tr('canvasError'));error='';const changed=!payload||value.version!==payload.version||JSON.stringify(value.graph)!==JSON.stringify(payload.graph),firstView=!views.get(id)?.view;payload=value;if(changed){projectGraph();renderGraph();if(firstView){canvas.fit();remember();}}onData(value);}
    catch(failure){if(host&&own===epoch&&serial===sequence&&(failure.name!=='AbortError'||expired))error=expired?tr('canvasTimeout'):failure.message;}
    finally{if(host&&own===epoch&&serial===sequence){clearTimeout(timeout);timeout=null;reader=null;busy=false;renderStatus();if(refreshAgain){refreshAgain=false;void refresh();}}}
  }
  function renderStatus(){if(!host)return;refs.refresh.disabled=busy;refs.notice.textContent=error;refs.notice.hidden=!error;refs.loading.hidden=Boolean(payload)||!busy;refs.empty.hidden=busy||Boolean(graph?.nodes.length);host.setAttribute('aria-busy',String(busy));}
  function update(project){
    if(!host)return;const next=validId(project?.id)?{id:project.id,revision:project.revision,deletedAt:project.deletedAt}:null;
    if(work?.id===next?.id&&work?.deletedAt===next?.deletedAt){const changed=work?.revision!==next?.revision;work=next;if(changed){abortRead();void refresh();}return;}
    remember();abortRead();epoch++;stopMedia();work=next;payload=null;graph=null;cards.clear();refs.nodes.replaceChildren();refs.edges.replaceChildren();refs.columns.replaceChildren();selection=work?views.get(work.id)?.selection||null:null;showInspection=Boolean(work&&views.get(work.id)?.showInspection);refs.inspection.setAttribute('aria-pressed',String(showInspection));detailKey='';error='';refs.empty.hidden=false;renderDetail();onSelect(null);if(work){const saved=views.get(work.id)?.view;canvas.setView(saved||{x:28,y:28,scale:1});if(!work.deletedAt)void refresh();}renderStatus();
  }
  function unmount(){remember();abortRead();epoch++;stopMedia();events?.abort();canvas?.dispose();host=null;detailHost=null;refs={};work=null;payload=null;graph=null;cards.clear();selection=null;detailKey='';}
  function mount(element,{details}={}){
    unmount();host=element;detailHost=details;events=new host.ownerDocument.defaultView.AbortController();host.classList.add('director-film-canvas');const toolbar=node('div','fm-toolbar');refs.refresh=button(tr('refreshMap'),'refresh');const minus=button('−','zoom-out'),plus=button('+','zoom-in'),fit=button(tr('fitMap'),'fit'),reset=button(tr('resetMap'),'reset');refs.inspection=button(tr('inspectionRecords'),'inspection-records');refs.inspection.hidden=!showInspectionRecords;refs.inspection.setAttribute('aria-pressed','false');minus.setAttribute('aria-label',tr('zoomOut'));plus.setAttribute('aria-label',tr('zoomIn'));refs.zoom=node('output','fm-zoom','100%');toolbar.append(refs.refresh,refs.inspection,minus,refs.zoom,plus,fit,reset);refs.notice=node('p','fm-notice');refs.notice.setAttribute('role','status');refs.viewport=node('div','fm-viewport');refs.viewport.tabIndex=0;refs.viewport.setAttribute('role','region');refs.viewport.setAttribute('aria-label',tr('mapTitle'));refs.layer=node('div','fm-layer');refs.edges=host.ownerDocument.createElementNS('http://www.w3.org/2000/svg','svg');refs.edges.classList.add('fm-edges');refs.edges.setAttribute('aria-hidden','true');refs.columns=node('div','fm-columns');refs.nodes=node('div','fm-nodes');refs.layer.append(refs.edges,refs.columns,refs.nodes);refs.empty=node('p','fm-empty',tr('emptyMap'));refs.loading=createWorkspaceLoading({document:host.ownerDocument,label:tr('canvasLoading'),className:'fm-loading'});refs.loading.hidden=true;refs.viewport.append(refs.layer,refs.empty,refs.loading);const help=node('p','fm-map-help',tr('mapHelp'));host.replaceChildren(toolbar,refs.notice,refs.viewport,help);
    canvas=createProductionAssetsCanvas({getViewport:()=>refs.viewport,getLayer:()=>refs.layer,onChange:view=>{if(refs.zoom)refs.zoom.textContent=Math.round(view.scale*100)+'%';if(work&&payload)views.set(work.id,{view,selection,showInspection});}});canvas.mount();
    const onClick=event=>{const actionNode=event.target.closest('[data-fm-node-action]');if(actionNode){const item=graph?.nodes.find(value=>value.id===selection?.node.id),action=actionNode.dataset.fmNodeAction;if(item&&!actionNode.disabled&&!selectionState()?.stale&&actionsFor(item).some(value=>value.id===action&&!value.disabled))void Promise.resolve().then(()=>onNodeAction(action,structuredClone(item))).catch(failure=>{if(host){error=failure.message;renderStatus();}});return;}const card=event.target.closest('[data-fm-node]');if(card&&!card.disabled){select(card.dataset.fmNode);return;}const action=event.target.closest('[data-fm-action]')?.dataset.fmAction;if(action==='refresh')void refresh();else if(action==='zoom-in')canvas.zoomBy(1.2);else if(action==='zoom-out')canvas.zoomBy(1/1.2);else if(action==='fit')canvas.fit();else if(action==='reset')canvas.reset();else if(action==='inspection-records'&&payload){showInspection=!showInspection;if(!showInspection&&inspectionKinds.has(selection?.node.kind))clearSelection();projectGraph();renderGraph();remember();}else if(action==='focus')canvas.focusNode(graph?.nodes.find(item=>item.id===selection?.node.id));else if(action==='select-current')select(selection?.node.id);else if(action==='expand'&&selection)preview.open(selection.node,{origin:event.target.closest('[data-fm-action]'),inlineMedia:detailHost?.querySelector('video,audio')});else if(action==='open-chat')onSelect({...selectionState(),openChat:true});};host.addEventListener('click',onClick,{signal:events.signal});detailHost?.addEventListener('click',onClick,{signal:events.signal});renderDetail();renderStatus();
  }
  return {mount,update,refresh,unmount,clearSelection,selectNode:select,refreshActions:renderDetail,getSelection:selectionState,pauseMedia(){preview.close();for(const element of detailHost?.querySelectorAll('video,audio')||[])element.pause();}};
}
