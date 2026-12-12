// The desktop navigation is a small island of icons. One hover brings a
// section's name and its pages out beside it; the island itself never widens.
// Narrow (mobile) viewports keep the navigation as a separate drawer.
export function sidebarMobileViewport(win=window) {
  const logicalWidth=Number(win.awiwUiScale?.snapshot()?.logicalWidth);
  return (Number.isFinite(logicalWidth)&&logicalWidth>0?logicalWidth:win.innerWidth)<=720;
}
export function createSidebar() {
  const sidebar=document.querySelector('#sidebar'),dock=sidebar.querySelector('.sidebar-dock'),glow=sidebar.querySelector('.sidebar-glow');
  const desktop=matchMedia('(min-width: 721px)');
  const scale=()=>window.awiwUiScale?.snapshot()?.scale||1;
  const hosts='.sidebar-dock .nav-item,.sidebar-dock .sidebar-search,.brand';
  const flyout=document.createElement('nav');
  flyout.className='sidebar-flyout';flyout.hidden=true;
  document.body.append(flyout);
  let flyoutHost=null,flyoutTimer=0,wasMobile=sidebarMobileViewport(),placed=false;
  function hideFlyout(){clearTimeout(flyoutTimer);flyout.hidden=true;flyoutHost=null;}
  function leaveFlyoutSoon(){clearTimeout(flyoutTimer);flyoutTimer=setTimeout(hideFlyout,180);}
  function showFlyout(item){
    if(sidebarMobileViewport()||!item)return;
    clearTimeout(flyoutTimer);
    if(flyoutHost!==item){
      flyoutHost=item;
      const name=item.dataset.flyoutName||item.getAttribute('aria-label')||'';
      flyout.setAttribute('aria-label',name);
      const title=document.createElement('p');title.className='sidebar-flyout-title';title.textContent=name;
      if(item.matches('.sidebar-search')){const key=document.createElement('kbd');key.textContent='Ctrl K';title.append(key);}
      const pages=item.closest('.nav-group')?.querySelector('template.nav-flyout-source');
      flyout.replaceChildren(title,...(pages?[pages.content.cloneNode(true)]:[]));
    }
    flyout.hidden=false;
    const bounds=item.getBoundingClientRect(),edge=(dock.getBoundingClientRect().right||bounds.right),height=flyout.getBoundingClientRect().height;
    flyout.style.left=((edge+8)/scale())+'px';
    flyout.style.top=(Math.max(8,Math.min(innerHeight-height-8,bounds.top+bounds.height/2-21))/scale())+'px';
  }
  // The light rests on the section in use and slides along the island's edge.
  function placeGlow(){
    const current=dock.querySelector('.nav-item[aria-current=page]');
    if(!current||sidebarMobileViewport()){glow.hidden=true;placed=false;return;}
    const bounds=current.getBoundingClientRect(),origin=sidebar.getBoundingClientRect(),view=dock.getBoundingClientRect();
    const inside=bounds.top>=view.top-2&&bounds.bottom<=view.bottom+2;
    glow.hidden=!inside;if(!inside)return;
    if(!placed)glow.style.transition='none';
    glow.style.transform='translateY('+((bounds.top-origin.top+bounds.height/2)/scale()-10)+'px)';
    if(!placed){void glow.offsetWidth;glow.style.transition='';placed=true;}
  }
  function refresh(){hideFlyout();placeGlow();}
  flyout.addEventListener('pointerenter',()=>clearTimeout(flyoutTimer));
  flyout.addEventListener('pointerleave',leaveFlyoutSoon);
  flyout.addEventListener('click',event=>{if(event.target.closest('a'))hideFlyout();});
  sidebar.addEventListener('pointerover',event=>{
    if(event.pointerType==='touch')return;
    const host=event.target.closest(hosts);
    if(host)showFlyout(host);
  });
  sidebar.addEventListener('pointerout',event=>{
    if(flyoutHost&&!flyoutHost.contains(event.relatedTarget)&&!flyout.contains(event.relatedTarget))leaveFlyoutSoon();
  });
  sidebar.addEventListener('focusin',event=>{const host=event.target.closest(hosts);if(host)showFlyout(host);});
  sidebar.addEventListener('focusout',leaveFlyoutSoon);
  sidebar.addEventListener('click',()=>hideFlyout());
  sidebar.addEventListener('scroll',()=>{hideFlyout();placeGlow();},{passive:true,capture:true});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')hideFlyout();});
  function viewportChanged(){
    const mobile=sidebarMobileViewport();
    // Keep keyboard focus visible when the desktop navigation becomes a drawer.
    if(mobile&&!wasMobile&&sidebar.contains(document.activeElement))document.querySelector('.mobile-menu')?.focus();
    wasMobile=mobile;refresh();
  }
  window.addEventListener('resize',viewportChanged,{passive:true});
  window.addEventListener('awiw:uiscalechange',viewportChanged);
  desktop.addEventListener('change',viewportChanged);
  refresh();
  return {refresh};
}
