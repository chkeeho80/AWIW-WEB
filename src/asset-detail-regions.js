import {bindComposerSplitters} from './composer-regions.js';
import {getLocale} from './i18n.js';
import {subscribePanelSizeReset} from './panel-size-preferences.js';

const regions=['visual','details','related'];
const label=(en,ko)=>getLocale()==='ko'?ko:en;
const variables={visual:'--asset-detail-visual-width',related:'--asset-detail-related-width'};

/** Shared detail boundaries keep media, editing fields and scroll positions alive. */
export function createAssetDetailRegions({getRoot,storage}={}){
  const states=new Map();
  let current=null,binder=null,removeListeners=[],resetView=null,unsubscribeSizeReset=null;
  function subscribeSizeReset(view){
    if(!view||view===resetView)return;
    unsubscribeSizeReset?.();resetView=view;
    // Keep this subscription across type switches and temporary unbinding: the
    // controller retains widths for types that do not currently have a binder.
    unsubscribeSizeReset=subscribePanelSizeReset(view,()=>{
      for(const state of states.values())state.widths={};
    });
  }
  function unbind(){
    binder?.dispose();binder=null;
    removeListeners.forEach(remove=>remove());removeListeners=[];current=null;
  }
  const listen=(node,event,handler)=>{node.addEventListener(event,handler);removeListeners.push(()=>node.removeEventListener(event,handler));};
  function store(state){try{state.storage?.setItem(state.key+'.collapsed',JSON.stringify(state.collapsed));}catch{}}
  function apply(){
    if(!current)return;
    const {grid,panes,state}=current,open=regions.filter(name=>!state.collapsed[name]);
    if(!open.length)state.collapsed.details=false;
    for(const [name,width] of Object.entries(state.widths||{}))if(width)grid.style.setProperty(variables[name],`${width}px`);
    for(const name of regions){
      const pane=panes[name],collapsed=state.collapsed[name];
      pane.dataset.assetRegionCollapsed=String(collapsed);
      if(name==='related'){
        if(pane.open===collapsed)pane.open=!collapsed;
      }else{
        for(const child of pane.children)child.hidden=child.classList.contains('asset-detail-closed')?!collapsed:collapsed;
        pane.tabIndex=-1;
      }
    }
    const visible=regions.filter(name=>!state.collapsed[name]);
    const closed='var(--panel-collapsed-width,20px)',divider='var(--panel-divider-width,12px)';
    const visual=state.collapsed.visual?closed:!state.collapsed.details?'minmax(0,var(--asset-detail-visual-width,34%))':'minmax(0,1fr)';
    const details=state.collapsed.details?closed:'minmax(0,1fr)';
    const related=state.collapsed.related?closed:visible.length===1?'minmax(0,1fr)':'minmax(0,var(--asset-detail-related-width,23%))';
    grid.style.gridTemplateColumns=`${visual} ${divider} ${details} ${divider} ${related}`;
    for(const toggle of grid.querySelectorAll('[data-asset-region-toggle]')){
      const name=toggle.dataset.assetRegionToggle,collapsed=state.collapsed[name],title=panes[name].dataset.assetRegionName;
      const text=collapsed?label('Expand '+title,title+' 펼치기'):label('Collapse '+title,title+' 접기');
      toggle.setAttribute('aria-expanded',String(!collapsed));toggle.setAttribute('aria-label',text);toggle.title=text;
      const disabled=!collapsed&&visible.length===1;
      toggle.setAttribute('aria-disabled',String(disabled));
      if(toggle.tagName==='BUTTON')toggle.disabled=disabled;
    }
    binder?.refresh();
  }
  function toggle(name){
    if(!current||!regions.includes(name))return;
    const {state,panes}=current;
    if(!state.collapsed[name]&&regions.filter(region=>!state.collapsed[region]).length===1)return;
    state.collapsed[name]=!state.collapsed[name];apply();store(state);
    if(!state.collapsed[name]){
      const target=name==='related'?panes[name].querySelector('summary'):panes[name].querySelector(name==='details'?'.asset-detail-content-body':'.asset-detail-visual-body');
      (target||panes[name]).focus?.({preventScroll:true});
    }else{
      const target=panes[name].querySelector(name==='related'?'summary':'.asset-detail-closed');
      target?.focus?.({preventScroll:true});
    }
  }
  function sync(){
    const root=getRoot?.(),detail=root?.querySelector?.('[data-asset-detail]');
    subscribeSizeReset(detail?.ownerDocument?.defaultView||root?.ownerDocument?.defaultView||root?.defaultView);
    if(detail?.nodeType!==1){if(current)unbind();return;}
    const grid=detail.querySelector('.asset-detail-grid');
    if(!grid)return;
    const panes=Object.fromEntries(regions.map(name=>[name,grid.querySelector(`[data-asset-region="${name}"]`)]));
    if(current?.grid===grid&&regions.every(name=>current.panes[name]===panes[name])){apply();return;}
    unbind();
    if(regions.some(name=>!panes[name]))return;
    const type=detail.dataset.assetDetail||'asset',key=`awiw.assets.detail.${type}`;
    let state=states.get(type);
    if(!state){
      let saved,store=storage;
      if(store===undefined)try{store=detail.ownerDocument.defaultView?.localStorage;}catch{}
      try{saved=JSON.parse(store?.getItem(key+'.collapsed')||'null');}catch{}
      state={key,storage:store,widths:{},collapsed:Object.fromEntries(regions.map(name=>[name,typeof saved?.[name]==='boolean'?saved[name]:panes[name].dataset.assetRegionDefaultCollapsed==='true']))};states.set(type,state);
    }
    current={grid,panes,state};apply();
    listen(grid,'click',event=>{
      const button=event.target.closest('[data-asset-region-toggle]');
      if(!button||!grid.contains(button))return;
      event.preventDefault();toggle(button.dataset.assetRegionToggle);
    });
    // Native details remains the source of truth for existing owner open-state restoration.
    listen(panes.related,'toggle',()=>{
      if(!current||current.grid!==grid||state.collapsed.related===!panes.related.open)return;
      if(!panes.related.open&&regions.filter(name=>!state.collapsed[name]).length===1){panes.related.open=true;return;}
      state.collapsed.related=!panes.related.open;apply();store(state);
    });
    // Widths in the page's own pixels (a bounding box is multiplied by the page zoom on large screens).
    const measured=name=>panes[name].offsetWidth;
    const cssSize=(variable,fallback)=>{
      const value=parseFloat(grid.ownerDocument.defaultView?.getComputedStyle(grid).getPropertyValue(variable));
      return value>0?value:fallback;
    };
    const dividerSpace=()=>[...grid.querySelectorAll('[data-asset-detail-divider]')].reduce((sum,pane)=>sum+(pane.offsetWidth||cssSize('--panel-divider-width',12)),0);
    const max=name=>{
      const other=name==='visual'?'related':'visual';
      if(state.collapsed.details)return 0;
      const otherWidth=measured(other)||(state.collapsed[other]?cssSize('--panel-collapsed-width',20):200);
      return grid.offsetWidth-dividerSpace()-280-otherWidth;
    };
    binder=bindComposerSplitters(grid,{key,storage:state.storage,onResize:(options,width)=>{
      const name=Object.keys(variables).find(name=>variables[name]===options.variable);
      if(name)state.widths[name]=width;
    },splitters:['visual','related'].flatMap(name=>
      [...grid.querySelectorAll(`[data-asset-detail-resize="${name}"]`)].map(selector=>({selector,panel:panes[name],variable:variables[name],min:name==='visual'?240:200,max:()=>max(name),maxRatio:.85,direction:name==='related'?-1:1,isCollapsed:()=>state.collapsed[name]||state.collapsed.details}))
    )});
    apply();
  }
  return {sync,dispose(){unbind();unsubscribeSizeReset?.();unsubscribeSizeReset=null;resetView=null;states.clear();}};
}
