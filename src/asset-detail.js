import {getLocale} from './i18n.js';
import {isMotionReduced} from './motion.js';

const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const label=(en,ko)=>getLocale()==='ko'?ko:en;

// Content slots are rendered by the owning workspace; shared chrome, layout and
// motion give models and images the same exploration behavior.
export function renderAssetDetail({type,id,title='',subtitle='',visual='',content='',related='',actions='',toolbar='',loading=false,error=''}){
  const wide=typeof matchMedia!=='function'||matchMedia('(min-width: 1200px)').matches;
  return `<section class="asset-detail" data-asset-detail="${escape(type)}" data-asset-id="${escape(id)}" aria-label="${escape(label('Asset details','자산 상세정보'))}">
    <header class="asset-detail-header"><div class="asset-detail-heading"><span class="eyebrow">${escape(type==='audio'?label('MUSIC','음악'):type==='video'?label('VIDEO','동영상'):type==='image'?label('IMAGE','이미지'):label('MODEL','모델'))}</span><h2 tabindex="-1" data-asset-title>${escape(title)}</h2>${subtitle?`<p>${escape(subtitle)}</p>`:''}</div>
    <div class="asset-detail-actions">${actions}<button class="button asset-detail-back" type="button" data-asset-back aria-label="${escape(label('Previous asset','이전 자산'))}"><span aria-hidden="true">←</span> ${escape(label('Back','뒤로'))}</button><button class="button asset-detail-close" type="button" data-asset-close aria-label="${escape(label('Back to library','목록으로 돌아가기'))}"><img class="icon" src="/public/icons/x.svg" alt="">${escape(label('Close','닫기'))}</button></div></header>
    ${toolbar?`<div class="asset-detail-toolbar" role="group" aria-label="${escape(label('Asset actions','자산 작업'))}">${toolbar}</div>`:''}
    ${error?`<div class="asset-detail-error" role="alert">${escape(error)}</div>`:''}
    <div class="asset-detail-grid"><div class="asset-detail-visual" data-asset-hero>${visual}</div><div class="asset-detail-content" tabindex="0" aria-label="${escape(label('Details','상세정보'))}">${loading?`<div class="asset-detail-loading" role="status">${escape(label('Loading details…','상세정보를 불러오는 중…'))}</div>`:''}${content}</div><details class="asset-detail-related" ${wide?'open':''}><summary>${escape(label('Related assets','연관 자산'))}<img class="icon" src="/public/icons/chevron-down.svg" alt=""></summary><div class="asset-detail-related-content">${related||`<p class="asset-detail-empty">${escape(label('No related assets have been identified yet.','아직 확인된 연관 자산이 없습니다.'))}</p>`}</div></details></div>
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
  const r=element?.getBoundingClientRect?.();if(!r?.width||!r?.height)return null;
  let {left,top,width,height}=r;
  if(contain&&element.naturalWidth&&element.naturalHeight){const scale=Math.min(width/element.naturalWidth,height/element.naturalHeight),w=element.naturalWidth*scale,h=element.naturalHeight*scale;left+=(width-w)/2;top+=(height-h)/2;width=w;height=h;}
  return {left,top,width,height};
}
export function captureAssetOrigin(element){
  if(element?.assetMotionSnapshot)return element;
  const img=imageFor(element),rect=bounds(img),anchor=element?.closest?.('[data-m-select],[data-g-action="inspect"],[data-g-card]');
  if(!rect||!img?.currentSrc&&!img?.src)return null;
  return {assetMotionSnapshot:true,src:img.currentSrc||img.src,rect,element:anchor||element,scrollX:typeof window!=='undefined'?window.scrollX:0,scrollY:typeof window!=='undefined'?window.scrollY:0,fromDetail:!!element?.closest?.('[data-asset-detail]'),modelId:anchor?.dataset?.mSelect||'',imageId:anchor?.dataset?.value||anchor?.dataset?.gCard||''};
}

export function createAssetDetailMotion({getRoot}){
  let pending=null,origin=null,running=null,clone=null,token=0,lastId='',closing=false;
  const root=()=>getRoot?.();
  const section=()=>root()?.querySelector?.('[data-asset-detail]');
  function stop(){token++;running?.cancel?.();running=null;clone?.remove?.();clone=null;root()?.classList?.remove('asset-motion-entering','asset-motion-leaving');}
  function capture(element){pending=captureAssetOrigin(element);if(pending&&!pending.fromDetail)origin=pending;return pending;}
  function sync(){
    const r=root(),detail=section();if(!r)return;
    r.classList?.toggle('asset-detail-active',!!detail);
    if(detail){const top=Math.max(0,detail.getBoundingClientRect?.().top||0);detail.style?.setProperty('--asset-detail-top',top+'px');}
  }
  async function fly(snapshot,destination,{reverse=false}={}){
    if(reduceMotion()||!snapshot?.rect||!destination||typeof document?.createElement!=='function')return;
    const mine=token,img=document.createElement('img');img.className='asset-motion-image';img.alt='';img.setAttribute('aria-hidden','true');img.src=snapshot.src;
    const from=snapshot.rect,to=destination;Object.assign(img.style,{position:'fixed',left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px',objectFit:'cover',pointerEvents:'none',zIndex:'85'});
    document.body.append(img);clone=img;
    if(typeof img.animate!=='function'){img.remove();clone=null;return;}
    running=img.animate([{left:from.left+'px',top:from.top+'px',width:from.width+'px',height:from.height+'px',borderRadius:reverse?'10px':'7px',opacity:1},{left:to.left+'px',top:to.top+'px',width:to.width+'px',height:to.height+'px',borderRadius:reverse?'7px':'10px',opacity:1}],{duration:reverse?260:360,easing:'cubic-bezier(.22,.8,.22,1)',fill:'both'});
    await running.finished.catch(()=>{});if(mine!==token)return;img.remove();clone=null;running=null;
  }
  function enter(){
    const detail=section();if(!detail)return;sync();const id=detail.dataset.assetId;if(id===lastId&&!pending)return;lastId=id;
    const snapshot=pending;pending=null;stop();const mine=token;const r=root();r?.classList?.add('asset-motion-entering');
    if(typeof window!=='undefined'&&window.scrollY>0)window.scrollTo({top:0,left:0,behavior:'instant'});sync();
    frame(async()=>{if(mine!==token||!section())return;const img=imageFor(root()?.querySelector?.('[data-asset-hero]'));await fly(snapshot,bounds(img,true));if(mine!==token)return;r?.classList?.remove('asset-motion-entering');section()?.querySelector?.('[data-asset-title]')?.focus?.({preventScroll:true});});
  }
  async function leave(update){
    if(closing)return;closing=true;stop();const snapshot=captureAssetOrigin(root()?.querySelector?.('[data-asset-hero]')),saved=origin;lastId='';pending=null;
    try{
      await update?.();sync();if(typeof window!=='undefined'&&saved)window.scrollTo({left:saved.scrollX,top:saved.scrollY,behavior:'instant'});
      let target=saved?.element?.isConnected?saved.element:null;
      if(!target&&saved?.modelId)target=[...root()?.querySelectorAll?.('[data-m-select]')||[]].find(e=>e.dataset.mSelect===saved.modelId);
      if(!target&&saved?.imageId)target=[...root()?.querySelectorAll?.('[data-g-action="inspect"]')||[]].find(e=>e.dataset.value===saved.imageId);
      const targetImg=imageFor(target),rect=bounds(targetImg);
      if(snapshot&&rect){root()?.classList?.add('asset-motion-leaving');await fly(snapshot,rect,{reverse:true});root()?.classList?.remove('asset-motion-leaving');}
      target?.focus?.({preventScroll:true});
    }finally{closing=false;origin=null;}
  }
  function dispose(){stop();pending=null;lastId='';closing=false;root()?.classList?.remove('asset-detail-active');}
  return {capture,enter,leave,sync,dispose};
}
