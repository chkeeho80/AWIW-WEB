import { logicalRect, logicalViewport } from './ui-geometry.js';

// The remix may be taller than its stage. Size its own scrolling body from
// the visible overlay, independently of <details>' anonymous content box.
export function imageRemixPanelBounds({overlay,viewport,headerHeight=54,inset=12}={}) {
  const top=Number(overlay?.top)||0,height=Math.max(0,Number(overlay?.height)||0);
  const viewportTop=Number(viewport?.top)||0,viewportHeight=Math.max(0,Number(viewport?.height)||0);
  const bottom=top+height,visibleTop=Math.max(top,viewportTop+inset),visibleBottom=Math.min(bottom,viewportTop+viewportHeight-inset);
  const panelHeight=Math.max(0,Math.floor(visibleBottom-visibleTop));
  return {panelHeight,bodyHeight:Math.max(0,panelHeight-Math.ceil(Math.max(0,Number(headerHeight)||0))-2),bottomOffset:Math.max(0,Math.ceil(bottom-visibleBottom))};
}

export function bindImageRemixPanelLayout(host,{signal}={}) {
  const panel=host?.querySelector('[data-im-panel]'),overlay=host?.closest('[data-ci-remix-overlay]'),view=host?.ownerDocument?.defaultView;
  if(!panel||!overlay||!view)return {refresh(){},dispose(){}};
  panel.classList.add('im-scroll-panel');
  let content=panel.querySelector(':scope > .im-panel-frame');
  if(!content){content=host.ownerDocument.createElement('div');content.className='im-panel-frame';content.append(panel.querySelector('.im-panel-header'),panel.querySelector('.im-body'));panel.append(content);}
  let frame=0,disposed=false;
  function measure(){
    frame=0;if(disposed||!panel.isConnected||!panel.open)return;
    const bounds=imageRemixPanelBounds({overlay:logicalRect(overlay,view),viewport:logicalViewport(view),headerHeight:logicalRect(panel.querySelector('.im-panel-header'),view).height});
    for(const [key,value]of Object.entries(bounds))panel.style.setProperty('--im-'+key.replace(/[A-Z]/g,char=>'-'+char.toLowerCase()),value+'px');
  }
  function refresh(){if(!disposed&&!frame)frame=view.requestAnimationFrame(measure);}
  const observer=typeof view.ResizeObserver==='function'?new view.ResizeObserver(refresh):null;
  observer?.observe(overlay);const header=panel.querySelector('.im-panel-header');if(header)observer?.observe(header);
  view.addEventListener('resize',refresh,{signal,passive:true});
  const onScroll=event=>{if(!panel.contains(event.target))refresh();};
  host.ownerDocument.addEventListener('scroll',onScroll,{signal,passive:true,capture:true});
  view.visualViewport?.addEventListener('resize',refresh,{signal,passive:true});
  view.visualViewport?.addEventListener('scroll',refresh,{signal,passive:true});
  const dispose=()=>{disposed=true;if(frame)view.cancelAnimationFrame(frame);frame=0;observer?.disconnect();view.removeEventListener('resize',refresh);host.ownerDocument.removeEventListener('scroll',onScroll,true);view.visualViewport?.removeEventListener('resize',refresh);view.visualViewport?.removeEventListener('scroll',refresh);};
  signal?.addEventListener('abort',dispose,{once:true});refresh();
  return {refresh,dispose};
}
