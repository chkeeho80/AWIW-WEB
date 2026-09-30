import {getLocale,t} from './i18n.js';
import './locales/resource-monitor.js';

const key='awiw.resources-collapsed', gpuKey='awiw.resources-gpu';
const tr=(name,values)=>t(`resources.${name}`,values);
const valid=value=>Number.isFinite(value)&&value>=0;
const ratio=(used,total)=>valid(used)&&valid(total)&&total>0&&used<=total?used/total*100:null;
const number=(value,digits=0)=>new Intl.NumberFormat(getLocale()==='ko'?'ko-KR':'en-US',{maximumFractionDigits:digits,minimumFractionDigits:digits}).format(value);
const percent=value=>valid(value)&&value<=100?`${number(value)}%`:'—';
const memory=(used,total)=>`${valid(used)?number(used/1024**3,1):'—'} / ${valid(total)&&total>0?number(total/1024**3,1):'—'} GiB`;
const pressure=value=>!Number.isFinite(value)?'unknown':value>=95?'high':value>=85?'elevated':'normal';
const monitorIcon='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" aria-hidden="true"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4M6 11h3l2-4 3 7 2-3h2"/></svg>';

// Mounted once in the shell. Routes never own a poller or stop this monitor.
// The existing endpoint is environment-independent and shares one cached PC sampler.
export function createResourceMonitor({element,fetchImpl=globalThis.fetch,intervalMs=2000,timeoutMs=8000}={}) {
  const doc=element.ownerDocument,win=doc.defaultView;
  let collapsed=false,selectedGpu='',sample=null,state='loading',timer=null,request=null,disposed=false,tooltipOpen=false,tooltipPinned=false;
  try{collapsed=win.localStorage.getItem(key)==='true';selectedGpu=win.localStorage.getItem(gpuKey)||'';}catch{}
  element.className='resource-monitor';
  element.innerHTML=`<button type="button" class="resource-monitor-toggle" aria-controls="resource-monitor-details"><span class="resource-monitor-icon">${monitorIcon}<i data-resource-dot></i></span><span class="resource-monitor-title"></span><span class="resource-monitor-summary"></span><svg class="resource-monitor-chevron" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4"/></svg></button><div id="resource-monitor-details" class="resource-monitor-details"><dl class="resource-monitor-memory">${['vram','ram'].map(id=>`<div data-resource-memory="${id}"><dt>${id.toUpperCase()}</dt><dd data-resource-value="${id}">—</dd><div class="resource-monitor-track" aria-hidden="true"><span></span></div></div>`).join('')}</dl><dl class="resource-monitor-loads"><div><dt>CPU</dt><dd data-resource-value="cpu">—</dd></div><div><dt>GPU</dt><dd data-resource-value="gpu">—</dd></div><div><dt>°C</dt><dd data-resource-value="temperature">—</dd></div></dl><label data-resource-picker hidden><span class="sr-only" data-resource-picker-label></span><select data-resource-gpu></select></label><span class="resource-monitor-gpu-name" data-resource-gpu-name></span><span class="resource-monitor-status" data-resource-status role="status"></span></div>`;
  const find=selector=>element.querySelector(selector),button=find('button'),details=find('#resource-monitor-details'),select=find('select');
  const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
  const attribute=(node,name,value)=>{if(node.getAttribute(name)!==value)node.setAttribute(name,value);};
  const tooltip=doc.createElement('div');tooltip.className='resource-monitor-tooltip';tooltip.id='resource-monitor-tooltip';tooltip.role='tooltip';tooltip.hidden=true;doc.body.append(tooltip);
  const narrow=()=>doc.documentElement.classList.contains('sidebar-collapsed')&&win.matchMedia('(min-width:721px)').matches;
  const store=(name,value)=>{try{win.localStorage.setItem(name,value);}catch{}};
  function hideTooltip(){tooltipOpen=false;tooltipPinned=false;tooltip.hidden=true;button.removeAttribute('aria-describedby');button.setAttribute('aria-expanded',String(!narrow()&&!collapsed));}
  function positionTooltip(){
    if(!tooltipOpen)return;
    const bounds=button.getBoundingClientRect(),sidebar=element.closest('.sidebar')?.getBoundingClientRect();
    tooltip.style.left=`${Math.min((sidebar?.right||bounds.right)+10,win.innerWidth-tooltip.offsetWidth-8)}px`;
    tooltip.style.top=`${Math.max(8,Math.min(win.innerHeight-tooltip.offsetHeight-8,bounds.top+(bounds.height-tooltip.offsetHeight)/2))}px`;
  }
  function showTooltip(event){
    if(!narrow()||event?.pointerType==='touch')return;
    tooltipOpen=true;tooltip.hidden=false;button.setAttribute('aria-describedby',tooltip.id);button.setAttribute('aria-expanded','true');positionTooltip();
  }
  function leaveTooltip(){if(!tooltipPinned)hideTooltip();}
  function paint(){
    if(disposed)return;
    const gpus=Array.isArray(sample?.gpus)?sample.gpus:[];
    // Keep a chosen GPU through transient missing readings; use the first for display until it returns.
    const gpu=gpus.find(item=>String(item.id)===selectedGpu)||gpus[0];
    const loads={ram:ratio(sample?.memory?.usedBytes,sample?.memory?.totalBytes),vram:ratio(gpu?.memoryUsedBytes,gpu?.memoryTotalBytes)};
    const values={cpu:percent(sample?.cpu?.usagePercent),gpu:percent(gpu?.usagePercent),ram:sample?memory(sample.memory?.usedBytes,sample.memory?.totalBytes):'—',vram:gpu?memory(gpu.memoryUsedBytes,gpu.memoryTotalBytes):'—',temperature:valid(gpu?.temperatureC)?number(gpu.temperatureC):'—'};
    const level=state!=='live'?'unknown':Object.values(loads).some(v=>pressure(v)==='high')?'high':Object.values(loads).some(v=>pressure(v)==='elevated')?'elevated':'normal';
    element.dataset.collapsed=String(collapsed);element.dataset.state=state;element.dataset.pressure=level;
    element.setAttribute('aria-label',tr('region'));
    const compact=`VRAM ${percent(loads.vram)} · RAM ${percent(loads.ram)}`;
    const summary=[tr('title'),tr(state),`CPU ${values.cpu}`,`RAM ${values.ram}`,gpu?.name||tr('gpuUnavailable'),`GPU ${values.gpu}`,`VRAM ${values.vram}`,`${values.temperature} °C`,['high','elevated'].includes(level)?tr(level):''].filter(Boolean).join('\n');
    button.setAttribute('aria-expanded',String(narrow()?tooltipOpen:!collapsed));
    button.setAttribute('aria-controls',narrow()?tooltip.id:details.id);
    attribute(button,'aria-label',narrow()?tr('details',{values:summary.replaceAll('\n',' · ')}):`${tr(collapsed?'expand':'collapse')} · ${compact} · ${tr(state)}`);
    button.title=narrow()?'':summary;
    text(find('.resource-monitor-title'),tr('title'));text(find('.resource-monitor-summary'),compact);
    details.hidden=collapsed;
    for(const [name,value] of Object.entries(values))text(find(`[data-resource-value="${name}"]`),value);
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
    const status=find('[data-resource-status]');text(status,tr(state)+(['high','elevated'].includes(level)?` · ${tr(level)}`:''));
    const date=new Date(sample?.sampledAt||'');status.title=Number.isFinite(date.getTime())?tr('sampled',{time:date.toLocaleTimeString(getLocale()==='ko'?'ko-KR':'en-US')}):'';
    text(tooltip,summary);positionTooltip();
  }
  function schedule(){clearTimeout(timer);if(!disposed&&!doc.hidden)timer=setTimeout(()=>void refresh(),intervalMs);timer?.unref?.();}
  async function refresh(){
    if(disposed||doc.hidden||request)return;
    clearTimeout(timer);
    const controller=new AbortController();request=controller;
    const deadline=setTimeout(()=>controller.abort(),timeoutMs);deadline?.unref?.();
    try{
      const response=await fetchImpl('/api/comfy/system/resources',{signal:controller.signal,cache:'no-store'});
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
    if(doc.hidden){if(sample)state='stale';paint();hideTooltip();}
    else{if(sample)state='stale';paint();void refresh();}
  }
  function toggle(){
    if(narrow()){if(tooltipPinned)hideTooltip();else{tooltipPinned=true;showTooltip();}paint();return;}
    collapsed=!collapsed;store(key,String(collapsed));hideTooltip();paint();
  }
  function changeGpu(){selectedGpu=select.value;store(gpuKey,selectedGpu);paint();}
  const outside=event=>{if(!button.contains(event.target))hideTooltip();};
  const escape=event=>{if(event.key==='Escape')hideTooltip();};
  const layout=()=>{hideTooltip();paint();};
  const observer=new win.MutationObserver(layout);observer.observe(doc.documentElement,{attributes:true,attributeFilter:['class']});
  button.addEventListener('click',toggle);button.addEventListener('pointerenter',showTooltip);button.addEventListener('pointerleave',leaveTooltip);button.addEventListener('focus',showTooltip);button.addEventListener('blur',hideTooltip);
  select.addEventListener('change',changeGpu);doc.addEventListener('visibilitychange',visibility);doc.addEventListener('click',outside);doc.addEventListener('keydown',escape);win.addEventListener('resize',layout);win.addEventListener('scroll',hideTooltip,true);win.addEventListener('awiw:languagechange',paint);
  paint();void refresh();
  return {refresh,dispose(){
    disposed=true;clearTimeout(timer);request?.abort();observer.disconnect();tooltip.remove();
    button.removeEventListener('click',toggle);button.removeEventListener('pointerenter',showTooltip);button.removeEventListener('pointerleave',leaveTooltip);button.removeEventListener('focus',showTooltip);button.removeEventListener('blur',hideTooltip);select.removeEventListener('change',changeGpu);
    doc.removeEventListener('visibilitychange',visibility);doc.removeEventListener('click',outside);doc.removeEventListener('keydown',escape);win.removeEventListener('resize',layout);win.removeEventListener('scroll',hideTooltip,true);win.removeEventListener('awiw:languagechange',paint);
  }};
}
