import {logicalRect,logicalViewport} from './ui-geometry.js';

export function studioHeaderMenuOpen(host){
 const menu=host?.querySelector?.('[data-s-draft-menu]');
 return menu?.dataset.sMenuOpen==='true';
}

/** Native popover escapes the shared header's scroll clipping, without moving
 * actions away from their existing delegated controller or saving a draft. */
export function bindStudioHeaderMenu(host,{open=false,signal}={}){
 const menu=host?.querySelector?.('[data-s-draft-menu]'),trigger=host?.querySelector?.('[data-s-menu-toggle]'),view=host?.ownerDocument?.defaultView;
 if(!menu||!trigger||!view)return()=>{};
 const events=new view.AbortController(),options={signal:events.signal};
 signal?.addEventListener('abort',()=>events.abort(),{once:true,signal:events.signal});
 function position(){
  const anchor=logicalRect(trigger),viewport=logicalViewport(view),bounds=logicalRect(menu),width=Math.min(bounds.width||230,Math.max(0,viewport.width-16)),height=bounds.height||250;
  const left=Math.max(viewport.left+8,Math.min(anchor.right-width,viewport.left+viewport.width-width-8)),top=Math.max(viewport.top+8,Math.min(anchor.bottom+8,viewport.top+viewport.height-height-8));
  menu.style.left=left+'px';menu.style.top=top+'px';menu.style.width=width+'px';menu.style.maxHeight=Math.max(0,viewport.top+viewport.height-top-8)+'px';
 }
 menu.addEventListener('beforetoggle',event=>{const active=event.newState==='open';menu.dataset.sMenuOpen=String(active);trigger.setAttribute('aria-expanded',String(active));if(active)position();},options);
 menu.addEventListener('toggle',event=>{if(event.newState==='open')position();},options);
 menu.addEventListener('click',event=>{if(event.target.closest('[data-s-action]'))menu.hidePopover?.();},options);
 view.addEventListener('resize',position,options);
 view.addEventListener('scroll',()=>{if(menu.dataset.sMenuOpen==='true')position();},{...options,capture:true,passive:true});
 if(open)menu.showPopover?.();
 return()=>events.abort();
}
