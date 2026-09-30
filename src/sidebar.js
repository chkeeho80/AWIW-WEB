// A desktop display preference; mobile navigation remains a separate drawer.
export function createSidebar({icon,translate}) {
  const key='awiw.sidebar-collapsed',root=document.documentElement;
  const sidebar=document.querySelector('#sidebar'),button=sidebar.querySelector('.sidebar-toggle');
  const desktop=matchMedia('(min-width: 721px)');
  let collapsed=false,tipTarget=null;
  try { collapsed=localStorage.getItem(key)==='true'; } catch {}
  const tooltip=document.createElement('div');
  tooltip.id='sidebar-tooltip';tooltip.className='sidebar-tooltip';tooltip.role='tooltip';tooltip.hidden=true;
  document.body.append(tooltip);
  button.innerHTML=icon('chevron-right')+'<span class="sidebar-toggle-label"></span>';
  function hideTooltip() { tooltip.hidden=true;tipTarget=null; }
  function refresh() {
    root.classList.toggle('sidebar-collapsed',collapsed);
    button.setAttribute('aria-expanded',String(!collapsed));
    button.setAttribute('aria-label',translate(collapsed?'shell.expandSidebar':'shell.collapseSidebar'));
    button.querySelector('span').textContent=translate(collapsed?'shell.expandMenu':'shell.collapseMenu');
    hideTooltip();
  }
  function showTooltip(target) {
    if(!desktop.matches||!collapsed||!target)return;
    tipTarget=target;tooltip.textContent=target.getAttribute('aria-label');tooltip.hidden=false;
    const bounds=target.getBoundingClientRect();
    tooltip.style.left=(sidebar.getBoundingClientRect().right+10)+'px';
    tooltip.style.top=Math.max(8,Math.min(innerHeight-tooltip.offsetHeight-8,bounds.top+(bounds.height-tooltip.offsetHeight)/2))+'px';
  }
  button.addEventListener('click',()=>{
    collapsed=!collapsed;
    try { localStorage.setItem(key,String(collapsed)); } catch {}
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
  sidebar.addEventListener('scroll',hideTooltip,{passive:true});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')hideTooltip();});
  window.addEventListener('resize',hideTooltip,{passive:true});
  desktop.addEventListener('change',()=>{
    // Keep keyboard focus visible when the desktop navigation becomes a drawer.
    if(!desktop.matches&&sidebar.contains(document.activeElement))document.querySelector('.mobile-menu').focus();
    hideTooltip();
  });
  refresh();
  return {refresh};
}
