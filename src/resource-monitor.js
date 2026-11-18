import {sharedLiveFetch} from './shared-live-fetch.js';
import {getLocale,t} from './i18n.js';
import './locales/resource-monitor.js';
import {logicalRect,logicalViewport} from './ui-geometry.js';

const key='awiw.resources-collapsed', gpuKey='awiw.resources-gpu';
const tr=(name,values)=>t(`resources.${name}`,values);
const valid=value=>Number.isFinite(value)&&value>=0;
const ratio=(used,total)=>valid(used)&&valid(total)&&total>0&&used<=total?used/total*100:null;
const number=(value,digits=0)=>new Intl.NumberFormat(getLocale()==='ko'?'ko-KR':'en-US',{maximumFractionDigits:digits,minimumFractionDigits:digits}).format(value);
const percent=value=>valid(value)&&value<=100?`${number(value)}%`:'—';
const memory=(used,total)=>`${valid(used)?number(used/1024**3,1):'—'} / ${valid(total)&&total>0?number(total/1024**3,1):'—'} GiB`;
const pressure=value=>!Number.isFinite(value)?'unknown':value>=95?'high':value>=85?'elevated':'normal';
const utilization=value=>valid(value)&&value<=100?value:null;
const monitorIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4M6 11h3l2-4 3 7 2-3h2"/></svg>';

// Mounted once in the shell. Routes never own a poller or stop this monitor.
// The existing endpoint is environment-independent and shares one cached PC sampler.
export function createResourceMonitor({element,fetchImpl=globalThis.fetch,intervalMs=2000,timeoutMs=8000}={}) {
  const doc=element.ownerDocument,win=doc.defaultView;
  let collapsed=false,selectedGpu='',sample=null,state='loading',timer=null,request=null,disposed=false,previewOpen=false,previewPinned=false,leaveTimer=null,restoringFocus=false;
  try{collapsed=win.localStorage.getItem(key)==='true';selectedGpu=win.localStorage.getItem(gpuKey)||'';}catch{}
  element.className='resource-monitor';
  element.innerHTML=`<button type="button" class="resource-monitor-toggle" aria-controls="resource-monitor-details"><span class="resource-monitor-icon">${monitorIcon}<i data-resource-dot></i></span><span class="resource-monitor-title"></span><span class="resource-monitor-summary"></span><svg class="resource-monitor-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><div id="resource-monitor-details" class="resource-monitor-details"><dl class="resource-monitor-memory">${['vram','ram'].map(id=>`<div data-resource-memory="${id}"><dt>${id.toUpperCase()}</dt><dd data-resource-value="${id}">—</dd><div class="resource-monitor-track" aria-hidden="true"><span></span></div></div>`).join('')}</dl><dl class="resource-monitor-loads"><div data-resource-load="cpu"><dt>CPU</dt><dd data-resource-value="cpu">—</dd></div><div data-resource-load="gpu"><dt>GPU</dt><dd data-resource-value="gpu">—</dd></div><div><dt>°C</dt><dd data-resource-value="temperature">—</dd></div></dl><label data-resource-picker hidden><span class="sr-only" data-resource-picker-label></span><select data-resource-gpu></select></label><span class="resource-monitor-gpu-name" data-resource-gpu-name></span><span class="resource-monitor-status" data-resource-status role="status"></span></div>`;
  const preview=doc.createElement('div');preview.className='resource-monitor resource-monitor-popover';preview.id='resource-monitor-popover';preview.setAttribute('role','dialog');preview.hidden=true;
  preview.innerHTML=`<div class="resource-monitor-popover-heading"><span class="resource-monitor-icon">${monitorIcon}<i></i></span><span class="resource-monitor-title" data-resource-popover-title></span></div>`;
  doc.body.append(preview);
  const find=selector=>element.querySelector(selector)||preview.querySelector(selector),button=find('button'),details=find('#resource-monitor-details'),select=find('select');
  const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
  const attribute=(node,name,value)=>{if(node.getAttribute(name)!==value)node.setAttribute(name,value);};
  const narrow=()=>doc.documentElement.classList.contains('sidebar-collapsed')&&win.matchMedia('(min-width:721px)').matches&&logicalViewport(win).width>720;
  const store=(name,value)=>{try{win.localStorage.setItem(name,value);}catch{}};
  function cancelLeave(){clearTimeout(leaveTimer);leaveTimer=null;}
  function hidePreview(returnFocus=false){
    cancelLeave();const focused=preview.contains(doc.activeElement);
    previewOpen=false;previewPinned=false;preview.hidden=true;
    if(details.parentElement===preview)element.append(details);
    details.hidden=collapsed;button.setAttribute('aria-expanded',String(!narrow()&&!collapsed));
    if(returnFocus&&focused){restoringFocus=true;button.focus({preventScroll:true});restoringFocus=false;}
  }
  function positionPreview(){
    if(!previewOpen)return;
    const bounds=logicalRect(button),sidebar=element.closest('.sidebar'),side=sidebar?logicalRect(sidebar):null,viewport=logicalViewport(win);
    preview.style.left=`${Math.max(8,Math.min((side?.right||bounds.right)+10,viewport.width-preview.offsetWidth-8))}px`;
    preview.style.top=`${Math.max(8,Math.min(viewport.height-preview.offsetHeight-8,bounds.top+(bounds.height-preview.offsetHeight)/2))}px`;
  }
  function showPreview(event){
    if(disposed||restoringFocus||!narrow()||event?.pointerType==='touch')return;
    cancelLeave();previewOpen=true;preview.hidden=false;if(details.parentElement!==preview)preview.append(details);details.hidden=false;
    button.setAttribute('aria-expanded','true');positionPreview();
  }
  const owns=target=>target instanceof win.Node&&(button.contains(target)||preview.contains(target));
  function leavePreview(event){
    if(owns(event?.relatedTarget))return;
    cancelLeave();if(previewPinned||owns(doc.activeElement))return;
    leaveTimer=setTimeout(()=>hidePreview(),150);leaveTimer?.unref?.();
  }
  function focusOut(event){if(!owns(event.relatedTarget)&&!previewPinned)hidePreview();}
  function paint(){
    if(disposed)return;
    const gpus=Array.isArray(sample?.gpus)?sample.gpus:[];
    // Keep a chosen GPU through transient missing readings; use the first for display until it returns.
    const gpu=gpus.find(item=>String(item.id)===selectedGpu)||gpus[0];
    const loads={ram:ratio(sample?.memory?.usedBytes,sample?.memory?.totalBytes),vram:ratio(gpu?.memoryUsedBytes,gpu?.memoryTotalBytes)};
    const values={cpu:percent(sample?.cpu?.usagePercent),gpu:percent(gpu?.usagePercent),ram:sample?memory(sample.memory?.usedBytes,sample.memory?.totalBytes):'—',vram:gpu?memory(gpu.memoryUsedBytes,gpu.memoryTotalBytes):'—',temperature:valid(gpu?.temperatureC)?number(gpu.temperatureC):'—'};
    const level=state!=='live'?'unknown':Object.values(loads).some(v=>pressure(v)==='high')?'high':Object.values(loads).some(v=>pressure(v)==='elevated')?'elevated':'normal';
    element.dataset.collapsed=String(collapsed);element.dataset.state=state;element.dataset.pressure=level;
    preview.dataset.state=state;preview.dataset.pressure=level;
    element.setAttribute('aria-label',tr('region'));
    preview.setAttribute('aria-label',tr('region'));
    const compact=`VRAM ${percent(loads.vram)} · RAM ${percent(loads.ram)}`;
    const summary=[tr('title'),tr(state),`CPU ${values.cpu}`,`RAM ${values.ram}`,gpu?.name||tr('gpuUnavailable'),`GPU ${values.gpu}`,`VRAM ${values.vram}`,`${values.temperature} °C`,['high','elevated'].includes(level)?tr(level):''].filter(Boolean).join('\n');
    button.setAttribute('aria-expanded',String(narrow()?previewOpen:!collapsed));
    button.setAttribute('aria-controls',narrow()?preview.id:details.id);
    if(narrow())button.setAttribute('aria-haspopup','dialog');else button.removeAttribute('aria-haspopup');
    attribute(button,'aria-label',narrow()?tr('details',{values:summary.replaceAll('\n',' · ')}):`${tr(collapsed?'expand':'collapse')} · ${compact} · ${tr(state)}`);
    button.title=narrow()?'':summary;
    text(element.querySelector('.resource-monitor-title'),tr('title'));text(find('.resource-monitor-summary'),compact);text(preview.querySelector('[data-resource-popover-title]'),tr('title'));
    details.hidden=!previewOpen&&collapsed;
    for(const [name,value] of Object.entries(values))text(find(`[data-resource-value="${name}"]`),value);
    // Utilization highlights belong to each processor; a busy render is separate from memory capacity pressure.
    for(const [name,value] of Object.entries({cpu:sample?.cpu?.usagePercent,gpu:gpu?.usagePercent})){
      const row=find(`[data-resource-load="${name}"]`),load=state==='live'?pressure(utilization(value)):'unknown';
      row.dataset.load=load;
      row.title=[tr('utilization',{resource:name.toUpperCase(),value:values[name]}),['high','elevated'].includes(load)?tr(`${load}Utilization`):''].filter(Boolean).join(' · ');
    }
    for(const name of ['ram','vram']){
      const row=find(`[data-resource-memory="${name}"]`);row.dataset.pressure=state==='live'?pressure(loads[name]):'unknown';
      row.querySelector('.resource-monitor-track span').style.width=`${loads[name]??0}%`;
      row.querySelector('dd').title=percent(loads[name]);
    }
    find('[data-resource-picker]').hidden=gpus.length<2;
    const signature=JSON.stringify(gpus.map(item=>[item.id,item.name]));
    if(select.dataset.options!==signature){select.replaceChildren(...gpus.map((item,index)=>{const option=doc.createElement('option');option.value=String(item.id);option.textContent=item.name||`GPU ${index+1}`;return option;}));select.dataset.options=signature;}
    select.value=String(gpu?.id||'');attribute(select,'aria-label',tr('selectGpu'));text(find('[data-resource-picker-label]'),tr('selectGpu'));
    const name=find('[data-resource-gpu-name]');name.hidden=gpus.length>1;text(name,gpu?.name||tr('gpuUnavailable'));name.title=name.textContent;
    const status=find('[data-resource-status]'),warning=['high','elevated'].includes(level);
    status.classList.toggle('sr-only',state==='loading'||(state==='live'&&!warning));
    text(status,tr(state==='live'&&warning?level:state));
    const date=new Date(sample?.sampledAt||'');status.title=Number.isFinite(date.getTime())?tr('sampled',{time:date.toLocaleTimeString(getLocale()==='ko'?'ko-KR':'en-US')}):'';
    positionPreview();
  }
  function schedule(){clearTimeout(timer);if(!disposed&&!doc.hidden)timer=setTimeout(()=>void refresh(),intervalMs);timer?.unref?.();}
  async function refresh(){
    if(disposed||doc.hidden||request)return;
    clearTimeout(timer);
    const controller=new AbortController();request=controller;
    const deadline=setTimeout(()=>controller.abort(),timeoutMs);deadline?.unref?.();
    try{
      const response=await sharedLiveFetch(fetchImpl,'/api/comfy/system/resources',{signal:controller.signal,cache:'no-store'});
      if(!response.ok)throw new Error('Resources unavailable');
      const data=await response.json();
      if(!data||typeof data!=='object'||!data.cpu||!data.memory||!Array.isArray(data.gpus))throw new Error('Invalid resource reading');
      if(disposed||controller.signal.aborted)return;
      sample=data;state=doc.hidden?'stale':'live';paint();
    }catch{
      if(!disposed){state=sample?'stale':'unavailable';paint();}
    }finally{clearTimeout(deadline);if(request===controller)request=null;schedule();}
  }
  function visibility(){
    clearTimeout(timer);
    if(doc.hidden){if(sample)state='stale';paint();hidePreview();}
    else{if(sample)state='stale';paint();void refresh();}
  }
  function toggle(){
    if(narrow()){if(previewPinned)hidePreview();else{previewPinned=true;showPreview();}paint();return;}
    collapsed=!collapsed;store(key,String(collapsed));hidePreview();paint();
  }
  function changeGpu(){selectedGpu=select.value;store(gpuKey,selectedGpu);paint();}
  const outside=event=>{if(!owns(event.target))hidePreview();};
  const escape=event=>{if(event.key==='Escape'&&previewOpen)hidePreview(true);};
  const layout=()=>{if(!narrow())hidePreview();paint();};
  const scroll=event=>{if(!(event.target instanceof win.Node)||!preview.contains(event.target))hidePreview();};
  const observer=new win.MutationObserver(layout);observer.observe(doc.documentElement,{attributes:true,attributeFilter:['class']});
  button.addEventListener('click',toggle);button.addEventListener('pointerenter',showPreview);button.addEventListener('pointerleave',leavePreview);button.addEventListener('focus',showPreview);button.addEventListener('blur',focusOut);
  preview.addEventListener('pointerenter',cancelLeave);preview.addEventListener('pointerleave',leavePreview);preview.addEventListener('focusin',cancelLeave);preview.addEventListener('focusout',focusOut);
  select.addEventListener('change',changeGpu);doc.addEventListener('visibilitychange',visibility);doc.addEventListener('click',outside);doc.addEventListener('keydown',escape);win.addEventListener('resize',layout);win.addEventListener('awiw:uiscalechange',layout);win.addEventListener('scroll',scroll,true);win.addEventListener('awiw:languagechange',paint);
  paint();void refresh();
  return {refresh,dispose(){
    disposed=true;clearTimeout(timer);request?.abort();observer.disconnect();hidePreview();preview.remove();
    button.removeEventListener('click',toggle);button.removeEventListener('pointerenter',showPreview);button.removeEventListener('pointerleave',leavePreview);button.removeEventListener('focus',showPreview);button.removeEventListener('blur',focusOut);select.removeEventListener('change',changeGpu);
    preview.removeEventListener('pointerenter',cancelLeave);preview.removeEventListener('pointerleave',leavePreview);preview.removeEventListener('focusin',cancelLeave);preview.removeEventListener('focusout',focusOut);
    doc.removeEventListener('visibilitychange',visibility);doc.removeEventListener('click',outside);doc.removeEventListener('keydown',escape);win.removeEventListener('resize',layout);win.removeEventListener('awiw:uiscalechange',layout);win.removeEventListener('scroll',scroll,true);win.removeEventListener('awiw:languagechange',paint);
  }};
}
