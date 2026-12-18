import {sharedLiveFetch} from './shared-live-fetch.js';
import {getLocale,t} from '../shared/i18n.js';
import './locales/resource-monitor.js';

const gpuKey='awiw.resources-gpu';
const tr=(name,values)=>t(`resources.${name}`,values);
const valid=value=>Number.isFinite(value)&&value>=0;
const ratio=(used,total)=>valid(used)&&valid(total)&&total>0&&used<=total?used/total*100:null;
const number=(value,digits=0)=>new Intl.NumberFormat(getLocale()==='ko'?'ko-KR':'en-US',{maximumFractionDigits:digits,minimumFractionDigits:digits}).format(value);
const percent=value=>valid(value)&&value<=100?`${number(value)}%`:'—';
const memory=(used,total)=>`${valid(used)?number(used/1024**3,1):'—'} / ${valid(total)&&total>0?number(total/1024**3,1):'—'} GiB`;
const pressure=value=>!Number.isFinite(value)?'unknown':value>=95?'high':value>=85?'elevated':'normal';
const utilization=value=>valid(value)&&value<=100?value:null;
const ringLength=2*Math.PI*15;

// Mounted once in the shell. Routes never own a poller or stop this monitor.
// The existing endpoint is environment-independent and shares one cached PC sampler.
// The surface is a ring of VRAM in use with its percentage; the island it sits
// in opens the rest (memory, loads, temperature) when pointed at or focused.
export function createResourceMonitor({element,fetchImpl=globalThis.fetch,intervalMs=2000,timeoutMs=8000}={}) {
  const doc=element.ownerDocument,win=doc.defaultView;
  let selectedGpu='',sample=null,state='loading',timer=null,request=null,disposed=false;
  try{selectedGpu=win.localStorage.getItem(gpuKey)||'';}catch{}
  element.className='resource-monitor';element.tabIndex=0;
  element.innerHTML=`<span class="resource-monitor-ring" aria-hidden="true"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/><circle cx="18" cy="18" r="15" data-resource-ring stroke-dasharray="${ringLength.toFixed(2)}" stroke-dashoffset="${ringLength.toFixed(2)}"/></svg><b data-resource-percent>—</b></span><span class="resource-monitor-summary" aria-hidden="true"><strong data-resource-title></strong><small data-resource-summary></small></span><div class="resource-monitor-details"><dl>${['vram','ram'].map(id=>`<div data-resource-memory="${id}"><dt>${id.toUpperCase()}</dt><dd data-resource-value="${id}">—</dd></div>`).join('')}<div data-resource-load="cpu"><dt>CPU</dt><dd data-resource-value="cpu">—</dd></div><div data-resource-load="gpu"><dt>GPU</dt><dd data-resource-value="gpu">—</dd></div><div><dt data-resource-gpu-name></dt><dd><span data-resource-value="temperature">—</span> °C</dd></div></dl><label data-resource-picker hidden><span class="sr-only" data-resource-picker-label></span><select data-resource-gpu></select></label><span class="resource-monitor-status" data-resource-status role="status"></span></div>`;
  const find=selector=>element.querySelector(selector),select=find('select'),ring=find('[data-resource-ring]');
  const text=(node,value)=>{if(node.textContent!==value)node.textContent=value;};
  const attribute=(node,name,value)=>{if(node.getAttribute(name)!==value)node.setAttribute(name,value);};
  const store=(name,value)=>{try{win.localStorage.setItem(name,value);}catch{}};
  function paint(){
    if(disposed)return;
    const gpus=Array.isArray(sample?.gpus)?sample.gpus:[];
    // Keep a chosen GPU through transient missing readings; use the first for display until it returns.
    const gpu=gpus.find(item=>String(item.id)===selectedGpu)||gpus[0];
    const loads={ram:ratio(sample?.memory?.usedBytes,sample?.memory?.totalBytes),vram:ratio(gpu?.memoryUsedBytes,gpu?.memoryTotalBytes)};
    const values={cpu:percent(sample?.cpu?.usagePercent),gpu:percent(gpu?.usagePercent),ram:sample?memory(sample.memory?.usedBytes,sample.memory?.totalBytes):'—',vram:gpu?memory(gpu.memoryUsedBytes,gpu.memoryTotalBytes):'—',temperature:valid(gpu?.temperatureC)?number(gpu.temperatureC):'—'};
    const level=state!=='live'?'unknown':Object.values(loads).some(v=>pressure(v)==='high')?'high':Object.values(loads).some(v=>pressure(v)==='elevated')?'elevated':'normal';
    element.dataset.state=state;element.dataset.pressure=level;
    const summary=[tr('title'),tr(state),`CPU ${values.cpu}`,`RAM ${values.ram}`,gpu?.name||tr('gpuUnavailable'),`GPU ${values.gpu}`,`VRAM ${values.vram}`,`${values.temperature} °C`,['high','elevated'].includes(level)?tr(level):''].filter(Boolean);
    attribute(element,'aria-label',summary.join(' · '));
    const used=valid(loads.vram)?loads.vram:null;
    text(find('[data-resource-percent]'),used===null?'—':number(used));
    attribute(ring,'stroke-dashoffset',(ringLength*(1-(used??0)/100)).toFixed(2));
    ring.dataset.pressure=state==='live'?pressure(loads.vram):'unknown';
    text(find('[data-resource-title]'),tr('title'));text(find('[data-resource-summary]'),`VRAM ${percent(loads.vram)}`);
    for(const [name,value] of Object.entries(values))text(find(`[data-resource-value="${name}"]`),value);
    // Utilization highlights belong to each processor; a busy render is separate from memory capacity pressure.
    for(const [name,value] of Object.entries({cpu:sample?.cpu?.usagePercent,gpu:gpu?.usagePercent})){
      const row=find(`[data-resource-load="${name}"]`),load=state==='live'?pressure(utilization(value)):'unknown';
      row.dataset.load=load;
      row.title=[tr('utilization',{resource:name.toUpperCase(),value:values[name]}),['high','elevated'].includes(load)?tr(`${load}Utilization`):''].filter(Boolean).join(' · ');
    }
    for(const name of ['ram','vram']){
      const row=find(`[data-resource-memory="${name}"]`);row.dataset.pressure=state==='live'?pressure(loads[name]):'unknown';
      row.querySelector('dd').title=percent(loads[name]);
    }
    find('[data-resource-picker]').hidden=gpus.length<2;
    const signature=JSON.stringify(gpus.map(item=>[item.id,item.name]));
    if(select.dataset.options!==signature){select.replaceChildren(...gpus.map((item,index)=>{const option=doc.createElement('option');option.value=String(item.id);option.textContent=item.name||`GPU ${index+1}`;return option;}));select.dataset.options=signature;}
    select.value=String(gpu?.id||'');attribute(select,'aria-label',tr('selectGpu'));text(find('[data-resource-picker-label]'),tr('selectGpu'));
    const name=find('[data-resource-gpu-name]');text(name,gpu?.name||tr('gpuUnavailable'));name.title=name.textContent;
    const status=find('[data-resource-status]'),warning=['high','elevated'].includes(level);
    status.hidden=state==='loading'||(state==='live'&&!warning);
    text(status,tr(state==='live'&&warning?level:state));
    const date=new Date(sample?.sampledAt||'');status.title=Number.isFinite(date.getTime())?tr('sampled',{time:date.toLocaleTimeString(getLocale()==='ko'?'ko-KR':'en-US')}):'';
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
    if(doc.hidden){if(sample)state='stale';paint();}
    else{if(sample)state='stale';paint();void refresh();}
  }
  function changeGpu(){selectedGpu=select.value;store(gpuKey,selectedGpu);paint();}
  select.addEventListener('change',changeGpu);doc.addEventListener('visibilitychange',visibility);win.addEventListener('awiw:languagechange',paint);
  paint();void refresh();
  return {refresh,dispose(){
    disposed=true;clearTimeout(timer);request?.abort();
    select.removeEventListener('change',changeGpu);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('awiw:languagechange',paint);
  }};
}
