// A desktop display preference; mobile navigation remains a separate drawer.
export function sidebarMobileViewport(win=window) {
  const logicalWidth=Number(win.awiwUiScale?.snapshot()?.logicalWidth);
  return (Number.isFinite(logicalWidth)&&logicalWidth>0?logicalWidth:win.innerWidth)<=720;
}
export function createSidebar({icon,translate}) {
  const key='awiw.sidebar-collapsed',root=document.documentElement;
  const sidebar=document.querySelector('#sidebar'),button=sidebar.querySelector('.sidebar-toggle');
  const desktop=matchMedia('(min-width: 721px)');
  let collapsed=false,remember=true,tipTarget=null,tipTitle=null,wasMobile=sidebarMobileViewport();
  try { remember=localStorage.getItem('awiw.sidebar-remember')!=='false';collapsed=remember&&localStorage.getItem(key)==='true'; } catch {}
  const tooltip=document.createElement('div');
  tooltip.id='sidebar-tooltip';tooltip.className='sidebar-tooltip';tooltip.role='tooltip';tooltip.hidden=true;
  document.body.append(tooltip);
  const tooltipObserver=new document.defaultView.MutationObserver(()=>{
    if(!tipTarget)return;
    tooltip.textContent=tipTarget.getAttribute('aria-label');
    // A live status may update its native title while the portal is visible.
    if(tipTarget.hasAttribute('title')){tipTitle=tipTarget.getAttribute('title');tipTarget.removeAttribute('title');}
  });
  button.innerHTML=icon('panel-left')+'<span class="sidebar-toggle-label"></span>';
  function hideTooltip() {
    tooltipObserver.disconnect();
    if(tipTarget&&tipTitle!==null&&!tipTarget.hasAttribute('title'))tipTarget.setAttribute('title',tipTitle);
    tooltip.hidden=true;tipTarget=null;tipTitle=null;
  }
  function refresh() {
    root.classList.toggle('sidebar-collapsed',collapsed);
    button.setAttribute('aria-expanded',String(!collapsed));
    button.setAttribute('aria-label',translate(collapsed?'shell.expandSidebar':'shell.collapseSidebar'));
    button.querySelector('span').textContent=translate(collapsed?'shell.expandMenu':'shell.collapseMenu');
    hideTooltip();
  }
  function showTooltip(target) {
    if(sidebarMobileViewport()||!collapsed||!target)return;
    hideTooltip();
    tipTarget=target;tooltip.textContent=target.getAttribute('aria-label');tooltip.hidden=false;
    tipTitle=target.getAttribute('title');target.removeAttribute('title');
    tooltipObserver.observe(target,{attributes:true,attributeFilter:['aria-label','title']});
    const bounds=target.getBoundingClientRect(),scale=window.awiwUiScale?.snapshot()?.scale||1;
    tooltip.style.left=((sidebar.getBoundingClientRect().right+10)/scale)+'px';
    const height=tooltip.getBoundingClientRect().height;
    tooltip.style.top=(Math.max(8,Math.min(innerHeight-height-8,bounds.top+(bounds.height-height)/2))/scale)+'px';
  }
  button.addEventListener('click',()=>{
    collapsed=!collapsed;
    try { if(remember)localStorage.setItem(key,String(collapsed)); } catch {}
    refresh();
  });
  sidebar.addEventListener('pointerover',event=>{
    if(event.pointerType!=='touch')showTooltip(event.target.closest('.nav-item,.sidebar-toggle,.brand'));
  });
  sidebar.addEventListener('pointerout',event=>{
    if(tipTarget&&!tipTarget.contains(event.relatedTarget))hideTooltip();
  });
  sidebar.addEventListener('focusin',event=>showTooltip(event.target.closest('.nav-item,.sidebar-toggle,.brand')));
  sidebar.addEventListener('focusout',hideTooltip);
  sidebar.addEventListener('scroll',hideTooltip,{passive:true,capture:true});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')hideTooltip();});
  function viewportChanged(){
    const mobile=sidebarMobileViewport();
    // Keep keyboard focus visible when the desktop navigation becomes a drawer.
    if(mobile&&!wasMobile&&sidebar.contains(document.activeElement))document.querySelector('.mobile-menu')?.focus();
    wasMobile=mobile;refresh();
  }
  window.addEventListener('resize',viewportChanged,{passive:true});
  window.addEventListener('awiw:uiscalechange',viewportChanged);
  window.addEventListener('awiw:sidebarrememberchange',event=>{remember=event.detail?.remember!==false;if(remember)try{localStorage.setItem(key,String(collapsed));}catch{}});
  desktop.addEventListener('change',viewportChanged);
  refresh();
  return {refresh};
}
