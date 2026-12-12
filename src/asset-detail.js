import {getLocale} from './i18n.js';
import {isMotionReduced} from './motion.js';
import {createAssetDetailRegions} from './asset-detail-regions.js';
import {pageZoom} from './ui-geometry.js';
export {createAssetDetailRegions} from './asset-detail-regions.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label=(en,ko)=>getLocale()==='ko'?ko:en;
export const assetDetailScrollSelectors=['.gallery-audio-stage-body','.asset-detail-visual-body','.asset-detail-content-body','.asset-detail-related-content','.asset-detail-visual','.asset-detail-content','.asset-detail-related','.asset-detail-grid'];

const detailNodeKey=node=>{
  if(node.nodeType!==1)return '';
  for(const name of ['data-asset-media-key','data-g-expansion','data-model-card'])if(node.hasAttribute(name))return name+':'+node.getAttribute(name);
  if(node.matches('details.model-metadata-item')){
    const summary=node.querySelector('summary');
    return 'metadata:'+([...summary?.childNodes||[]].filter(child=>child.nodeType===3).map(child=>child.nodeValue).join('').trim()||summary?.textContent||'');
  }
  if(node.hasAttribute('data-g-preview-original'))return 'hero:'+JSON.stringify(['asset','thumbnail','original','revision'].map(name=>node.getAttribute('data-g-preview-'+name)||''));
  if(node.tagName==='IMG')return 'image:'+node.getAttribute('src')+':'+(node.getAttribute('srcset')||'');
  if(node.matches('.asset-related-card')){
    const action=node.querySelector('[data-g-action][data-value],[data-m-action][data-value]');
    if(action)return 'related:'+action.getAttribute('data-value');
  }
  if(node.id)return 'id:'+node.id;
  for(const name of ['data-m-action','data-g-action'])if(node.hasAttribute(name))return name+':'+node.getAttribute(name)+':'+(node.getAttribute('data-value')||'');
  return '';
};
const sameDetailNode=(before,next)=>before.nodeType===next.nodeType&&(before.nodeType!==1||before.tagName===next.tagName&&detailNodeKey(before)===detailNodeKey(next)&&(detailNodeKey(before)||(!before.classList.length&&!next.classList.length||before.classList[0]===next.classList[0])));

/** Reconcile a detail subtree without detaching its scrolling panes or decoded media. */
export function patchAssetDetailContent(current,next){
  if(current?.nodeType!==1||next?.nodeType!==1||!sameDetailNode(current,next))return false;
  const nextImageKeys=new Set([...next.querySelectorAll('img')].map(detailNodeKey));
  const failedImageKeys=new Set([...current.querySelectorAll('img[hidden]')].map(detailNodeKey).filter(key=>nextImageKeys.has(key)));
  function patch(before,after){
    if(before.nodeType!==1){if(before.nodeValue!==after.nodeValue)before.nodeValue=after.nodeValue;return;}
    // Native players own their live src, playback controls and poster state.
    if(before.hasAttribute('data-asset-media-key'))return;
    if(before.outerHTML===after.outerHTML)return;
    const regionChrome=before.matches('[data-asset-detail],.asset-detail-grid,[data-asset-region]');
    const readyHero=before.hasAttribute('data-g-preview-original')&&before.getAttribute('data-g-preview-ready')===before.getAttribute('data-g-preview-original');
    const runtimeClasses=['asset-motion-destination','shell-scroll-active','is-scrolling','shell-balanced-scroll','shell-balanced-scroll-outset'].filter(name=>before.classList.contains(name));
    // Same-asset refreshes retain measured scroll spacing without keeping stale source styles.
    if(before.classList.contains('shell-balanced-scroll'))for(const name of ['--shell-scroll-inset','--shell-scrollbar-size','--shell-scroll-outset']){
      const value=before.style.getPropertyValue(name);
      if(value)after.style.setProperty(name,value,before.style.getPropertyPriority(name));
    }
    const failedImage=before.tagName==='IMG'?before:before.matches('.asset-related-placeholder,.gallery-image-error')?before.parentElement?.querySelector('img[hidden]'):null;
    const failedPreview=failedImage&&failedImageKeys.has(detailNodeKey(failedImage));
    const runtimeAttribute=name=>name==='open'&&before.tagName==='DETAILS'||regionChrome&&(name==='style'||name==='data-asset-region-collapsed')||readyHero&&(name==='src'||name==='data-g-preview-ready')||failedPreview&&name==='hidden';
    for(const attribute of [...before.attributes])if(!after.hasAttribute(attribute.name)&&!runtimeAttribute(attribute.name))before.removeAttribute(attribute.name);
    for(const attribute of [...after.attributes])if(!runtimeAttribute(attribute.name)&&before.getAttribute(attribute.name)!==attribute.value)before.setAttribute(attribute.name,attribute.value);
    if(runtimeClasses.length)before.classList.add(...runtimeClasses);
    const old=[...before.childNodes],used=new Set();let cursor=before.firstChild;
    for(const candidate of [...after.childNodes]){
      const key=detailNodeKey(candidate);
      const previous=key?old.find(node=>!used.has(node)&&sameDetailNode(node,candidate)):cursor&&sameDetailNode(cursor,candidate)&&!used.has(cursor)?cursor:old.find(node=>!used.has(node)&&sameDetailNode(node,candidate));
      const node=previous||candidate;used.add(node);
      if(previous)patch(previous,candidate);
      if(node!==cursor)before.insertBefore(node,cursor);else cursor=cursor.nextSibling;
    }
    for(const node of [...before.childNodes])if(!used.has(node))node.remove();
  }
  patch(current,next);return true;
}

/** Same-asset refreshes preserve view state; a newly opened asset gets fresh panes. */
export function patchAssetDetail(current,next){
  if(!current?.dataset?.assetId||current.dataset.assetId!==next?.dataset?.assetId||current.dataset.assetDetail!==next?.dataset?.assetDetail)return false;
  return patchAssetDetailContent(current,next);
}

// Content slots are rendered by the owning workspace; shared chrome, layout and
// motion give models and images the same exploration behavior.
export function renderAssetDetail({type,id,title='',subtitle='',visual='',content='',contentHeader='',related='',actions='',toolbar='',loading=false,error=''}){
  const names={visual:label(type==='audio'?'Listen':'Preview',type==='audio'?'듣기':'미리보기'),details:label('Details','상세정보'),related:label('Related assets','연관 자산')};
  const prefix='asset-detail-'+String(type||'asset').replace(/[^a-z0-9-]/gi,'');
  const chevron=direction=>`<img class="icon" src="/public/icons/chevron-${direction}.svg" alt="">`;
  const toggle=(name,direction,extraClass='')=>`<button class="asset-region-toggle${extraClass?' '+extraClass:''}" type="button" data-asset-region-toggle="${name}" aria-controls="${prefix}-${name}" aria-expanded="true" aria-label="${escape(label('Collapse '+names[name],names[name]+' 접기'))}" title="${escape(label('Collapse '+names[name],names[name]+' 접기'))}">${chevron(direction)}</button>`;
  const closed=(name,direction)=>`<button class="asset-detail-closed asset-region-rail" type="button" data-asset-region-toggle="${name}" aria-controls="${prefix}-${name}" aria-expanded="false" aria-label="${escape(label('Expand '+names[name],names[name]+' 펼치기'))}" hidden><span class="asset-region-toggle" aria-hidden="true">${chevron(direction)}</span><span class="asset-region-label">${escape(names[name])}</span></button>`;
  const boundary=side=>`<div class="asset-detail-divider asset-region-rail panel-resize-gap" data-asset-detail-divider="${side}"><div class="asset-region-resize" data-asset-detail-resize="${side}" role="separator" aria-orientation="vertical" aria-label="${escape(label('Resize '+names[side],names[side]+' 너비 조절'))}" aria-controls="${prefix}-${side}"></div></div>`;
  const headerToggleClass='asset-detail-header-toggle panel-header-toggle';
  return `<section class="asset-detail" data-asset-detail="${escape(type)}" data-asset-id="${escape(id)}" aria-label="${escape(label('Asset details','자산 상세정보'))}">
    <header class="asset-detail-header"><div class="asset-detail-heading"><span class="eyebrow">${escape(type==='audio'?label('MUSIC','음악'):type==='video'?label('VIDEO','동영상'):type==='image'?label('IMAGE','이미지'):label('MODEL','모델'))}</span><h2 tabindex="-1" data-asset-title>${escape(title)}</h2>${subtitle?`<p>${escape(subtitle)}</p>`:''}</div>
    <div class="asset-detail-actions">${actions}<button class="button asset-detail-back" type="button" data-asset-back aria-label="${escape(label('Previous asset','이전 자산'))}"><span aria-hidden="true">←</span> ${escape(label('Back','뒤로'))}</button><button class="button asset-detail-close" type="button" data-asset-close aria-label="${escape(label('Back to library','목록으로 돌아가기'))}"><img class="icon" src="/public/icons/x.svg" alt="">${escape(label('Close','닫기'))}</button></div></header>
    ${toolbar?`<div class="asset-detail-toolbar" role="group" aria-label="${escape(label('Asset actions','자산 작업'))}">${toolbar}</div>`:''}
    ${error?`<div class="asset-detail-error" role="alert">${escape(error)}</div>`:''}
    <div class="asset-detail-grid">
      <div class="asset-detail-visual" data-asset-hero data-asset-region="visual" data-asset-region-name="${escape(names.visual)}" id="${prefix}-visual"><div class="asset-region-header"><span>${escape(names.visual)}</span>${toggle('visual','left',headerToggleClass)}</div><div class="asset-detail-visual-body" tabindex="0" role="region" aria-label="${escape(names.visual)}">${visual}</div>${closed('visual','right')}</div>
      ${boundary('visual')}
      <div class="asset-detail-content${contentHeader?' asset-detail-tabbed':''}" data-asset-region="details" data-asset-region-name="${escape(names.details)}" id="${prefix}-details" tabindex="-1" aria-label="${escape(names.details)}"><div class="asset-region-header">${contentHeader||`<span>${escape(names.details)}</span>`}${toggle('details','left',headerToggleClass)}</div><div class="asset-detail-content-body" tabindex="0" role="region" aria-label="${escape(names.details)}">${loading?`<div class="asset-detail-loading" role="status">${escape(label('Loading details…','상세정보를 불러오는 중…'))}</div>`:''}${content}</div>${closed('details','left')}</div>
      ${boundary('related')}
      <details class="asset-detail-related" data-asset-region="related" data-asset-region-name="${escape(names.related)}" data-asset-region-default-collapsed="${type==='audio'&&!related}" id="${prefix}-related" open><summary class="asset-detail-related-heading asset-region-header" data-asset-region-toggle="related" aria-controls="${prefix}-related-body" aria-expanded="true"><span class="asset-detail-expanded-title">${escape(names.related)}</span>${chevron('right')}<span class="asset-detail-related-closed"><span class="asset-region-toggle" aria-hidden="true">${chevron('left')}</span><span class="asset-region-label">${escape(names.related)}</span></span></summary><div class="asset-detail-related-content" id="${prefix}-related-body" tabindex="0" role="region" aria-label="${escape(names.related)}">${related||`<p class="asset-detail-empty">${escape(label('No related assets have been identified yet.','아직 확인된 연관 자산이 없습니다.'))}</p>`}</div></details>
    </div>
  </section>`;
}

const reduceMotion=()=>typeof document==='undefined'||isMotionReduced();
const frame=callback=>typeof requestAnimationFrame==='function'?requestAnimationFrame(callback):queueMicrotask(callback);
function imageFor(element){
  if(!element)return null;
  if(element.tagName==='IMG'&&!element.classList?.contains('icon'))return element;
  return element.querySelector?.('[data-asset-image]')||element.querySelector?.('img:not(.icon)')||element.closest?.('.asset-card,.gallery-card,.gallery-relation,.asset-related-card')?.querySelector('img:not(.icon)')||null;
}
function bounds(element,contain=false){
  // A card still gliding to its new place gives the place it is going to.
  const saved=element?.assetMotionRect;if(saved&&saved.until>Date.now())return {left:saved.left,top:saved.top,width:saved.width,height:saved.height};
  const r=element?.getBoundingClientRect?.();if(!r?.width||!r?.height)return null;
  let {left,top,width,height}=r;
  if(contain&&element.naturalWidth&&element.naturalHeight){const scale=Math.min(width/element.naturalWidth,height/element.naturalHeight),w=element.naturalWidth*scale,h=element.naturalHeight*scale;left+=(width-w)/2;top+=(height-h)/2;width=w;height=h;}
  // Boxes come back multiplied by the page zoom on large screens; the flying copy is placed in the page's own pixels.
  const z=pageZoom();return {left:left/z,top:top/z,width:width/z,height:height/z};
}
export function captureAssetOrigin(element){
  if(element?.assetMotionSnapshot)return element;
  // A letterboxed preview flies from the picture it shows, not from its frame.
  const img=imageFor(element),contain=typeof getComputedStyle==='function'&&img?.isConnected&&getComputedStyle(img).objectFit==='contain',rect=bounds(img,contain),anchor=element?.closest?.('[data-m-select],[data-g-action="inspect"],[data-g-card]');
  if(!rect||!img?.currentSrc&&!img?.src)return null;
  return {assetMotionSnapshot:true,src:img.currentSrc||img.src,rect,element:anchor||element,scrollX:typeof window!=='undefined'?window.scrollX:0,scrollY:typeof window!=='undefined'?window.scrollY:0,fromDetail:!!element?.closest?.('[data-asset-detail]'),modelId:anchor?.dataset?.mSelect||'',imageId:anchor?.dataset?.value||anchor?.dataset?.gCard||''};
}

export function createAssetDetailMotion({getRoot}){
  let pending=null,origin=null,transition=null,token=0,lastId='',closing=null;
  const regions=createAssetDetailRegions({getRoot});
  const root=()=>getRoot?.();
  const section=()=>root()?.querySelector?.('[data-asset-detail]');
  function reveal(flight){flight?.destination?.classList?.remove('asset-motion-destination');if(flight)flight.destination=null;}
  function revealRoot(r){for(const node of r?.querySelectorAll?.('.asset-motion-destination')||[])node.classList?.remove('asset-motion-destination');}
  function finish(flight){
    reveal(flight);flight?.clone?.remove?.();
    if(flight&&transition===flight){revealRoot(flight.root);flight.root?.classList?.remove('asset-motion-entering','asset-motion-leaving');transition=null;}
  }
  function stop(){
    token++;const flight=transition;transition=null;
    try{flight?.animation?.cancel?.();}finally{finish(flight);revealRoot(flight?.root);revealRoot(root());flight?.root?.classList?.remove('asset-motion-entering','asset-motion-leaving');root()?.classList?.remove('asset-motion-entering','asset-motion-leaving');}
  }
  function destination(flight,image){
    // A video poster, native player and Play overlay form one visual. Hiding the
    // holder preserves playback identity and layout while the clone owns it.
    const node=image?.closest?.('[data-asset-video-holder]')||image;
    if(node===flight.destination)return;
    reveal(flight);flight.destination=node;node?.classList?.add('asset-motion-destination');
  }
  function originTarget(saved){
    if(saved?.element?.isConnected)return saved.element;
    if(saved?.modelId)return [...root()?.querySelectorAll?.('[data-m-select]')||[]].find(e=>e.dataset.mSelect===saved.modelId)||null;
    if(saved?.imageId)return [...root()?.querySelectorAll?.('[data-g-action="inspect"]')||[]].find(e=>e.dataset.value===saved.imageId)||null;
    return null;
  }
  function prepare(snapshot,{reverse=false,detailId='',saved=null}={}){
    if(reduceMotion()||!snapshot?.rect||!snapshot.src||typeof globalThis.document?.createElement!=='function')return null;
    const img=document.createElement('img');
    if(typeof img.animate!=='function')return null;
    img.className='asset-motion-image';img.alt='';img.setAttribute('aria-hidden','true');img.src=snapshot.src;
    const from=snapshot.rect;Object.assign(img.style,{position:'fixed',left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px',objectFit:'cover',pointerEvents:'none',zIndex:'85'});
    const flight={clone:img,animation:null,destination:null,root:root(),detailId,reverse,saved,token};
    transition=flight;return flight;
  }
  function capture(element){pending=captureAssetOrigin(element);if(pending&&!pending.fromDetail)origin=pending;return pending;}
  function sync(){
    const r=root(),detail=section();if(!r)return;
    r.classList?.toggle('asset-detail-active',!!detail);
    if(detail){const top=Math.max(0,(detail.getBoundingClientRect?.().top||0)/pageZoom());detail.style?.setProperty('--asset-detail-top',top+'px');}
    regions.sync();
    const flight=transition;if(!flight)return;
    if(flight.root!==r||reduceMotion()||(!flight.reverse&&detail?.dataset.assetId!==flight.detailId)||(flight.reverse&&detail)){stop();return;}
    // Owners call sync after rendering async metadata. Transfer the mask to the
    // current media node before that new destination can be painted.
    destination(flight,imageFor(flight.reverse?originTarget(flight.saved):r.querySelector?.('[data-asset-hero]')));
  }
  async function fly(flight,snapshot,image){
    if(!flight)return;
    try{
      const to=bounds(image,!flight.reverse);if(!to||flight.token!==token||reduceMotion())return;
      destination(flight,image);const from=snapshot.rect,img=flight.clone,reverse=flight.reverse;
      // The clone is laid out once, at whichever end shows the whole picture,
      // and moves only by transform and clip: no layout work per frame, and the
      // picture never stretches. The cropped end is the same picture scaled to
      // cover its box and clipped to it.
      const whole=reverse?from:to,crop=reverse?to:from;
      Object.assign(img.style,{left:whole.left+'px',top:whole.top+'px',width:whole.width+'px',height:whole.height+'px',transformOrigin:'50% 50%',objectFit:'cover',willChange:'transform,clip-path'});
      document.body.append(img);
      const scale=Math.max(crop.width/whole.width,crop.height/whole.height);
      const dx=crop.left+crop.width/2-(whole.left+whole.width/2),dy=crop.top+crop.height/2-(whole.top+whole.height/2);
      const insetX=Math.max(0,(whole.width-crop.width/scale)/2),insetY=Math.max(0,(whole.height-crop.height/scale)/2);
      const cropped={transform:`translate(${dx}px,${dy}px) scale(${scale})`,clipPath:`inset(${insetY}px ${insetX}px round ${7/scale}px)`};
      const full={transform:'translate(0,0) scale(1)',clipPath:'inset(0px 0px round 10px)'};
      flight.animation=img.animate(reverse?[full,cropped]:[cropped,full],{duration:reverse?440:540,easing:'cubic-bezier(.2,.9,.25,1)',fill:'both'});
      await flight.animation.finished;
    }catch{
      // Unsupported/failed animation still reveals the actual destination.
    }finally{finish(flight);}
  }
  function enter(){
    const detail=section();if(!detail)return;sync();const id=detail.dataset.assetId;if(id===lastId&&!pending)return;lastId=id;
    const snapshot=pending;pending=null;stop();const mine=token;const r=root();r?.classList?.add('asset-motion-entering');
    if(typeof window!=='undefined'&&window.scrollY>0)window.scrollTo({top:0,left:0,behavior:'instant'});sync();
    const image=imageFor(r?.querySelector?.('[data-asset-hero]')),flight=bounds(image,true)?prepare(snapshot,{detailId:id}):null;
    if(flight)destination(flight,image);
    frame(async()=>{
      if(mine!==token)return;
      if(root()!==r||section()?.dataset.assetId!==id){stop();return;}
      await fly(flight,snapshot,imageFor(r?.querySelector?.('[data-asset-hero]')));
      if(mine!==token)return;r?.classList?.remove('asset-motion-entering');section()?.querySelector?.('[data-asset-title]')?.focus?.({preventScroll:true});
    });
  }
  async function leave(update){
    if(closing)return;const job={};closing=job;stop();const mine=token,snapshot=captureAssetOrigin(root()?.querySelector?.('[data-asset-hero]')),saved=origin;lastId='';pending=null;
    try{
      await update?.();if(mine!==token)return;sync();
      // A guarded owner update may have been canceled by newer navigation.
      if(section())return;
      if(typeof window!=='undefined'&&saved)window.scrollTo({left:saved.scrollX,top:saved.scrollY,behavior:'instant'});
      const target=originTarget(saved),targetImg=imageFor(target),flight=bounds(targetImg)?prepare(snapshot,{reverse:true,saved}):null;
      if(flight){root()?.classList?.add('asset-motion-leaving');await fly(flight,snapshot,targetImg);}
      if(mine===token)originTarget(saved)?.focus?.({preventScroll:true});
    }finally{if(closing===job)closing=null;if(mine===token)origin=null;}
  }
  function dispose(){stop();regions.dispose();pending=null;origin=null;lastId='';closing=null;root()?.classList?.remove('asset-detail-active');}
  return {capture,enter,leave,sync,dispose};
}
