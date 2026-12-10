import {formatComfyLogEntries} from './comfy-launcher-log-format.js';

const defaults={memory:'automatic',manager:'disabled',attention:'automatic',previewMethod:'default',disableSmartMemory:false,outputDirectory:'',modelsDirectory:'',extraModelPathsConfigs:[],advancedArguments:''};
export const launcherIsRemote=environment=>Boolean(environment?.url&&!environment?.root);
export function launcherConfigurationChanges(draft,runtime){
 if(!runtime?.owned||!runtime.config)return [];
 const baseline={...defaults,...runtime.config};
 return Object.keys(defaults).filter(key=>!(key==='outputDirectory'&&!draft.outputDirectory)&&JSON.stringify(draft[key]??defaults[key])!==JSON.stringify(baseline[key]));
}
export function launcherMetrics(environment,runtime){
 const info=environment?.system?.system||{},device=environment?.system?.devices?.[0]||{},number=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
 const total=number(device.vram_total),free=number(device.vram_free),ram=number(info.ram_total),ramFree=number(info.ram_free);
 let port='';try{port=new URL(environment?.url).port;}catch{}
 return {device:device.name||'',vramTotal:total,vramUsed:total!==null&&free!==null&&free<=total?total-free:null,ramTotal:ram,ramUsed:ram!==null&&ramFree!==null&&ramFree<=ram?ram-ramFree:null,comfyVersion:info.comfyui_version||'',pythonVersion:info.python_version||'',torchVersion:info.pytorch_version||'',pid:runtime?.pid||null,port};
}
export function launcherStartupMilestones(snapshot){
 const rows=formatComfyLogEntries(snapshot?.logs?.entries||[]),runId=snapshot?.logs?.runId,run=runId?(snapshot?.history?.find(row=>row.id===runId)||(snapshot?.runtime?.id===runId?snapshot.runtime:null)):null,result=[];
 for(const [kind,pattern]of [['python',/^Python (?:version|executable|path)\s*:/i],['nodes',/Import times for custom nodes|custom nodes?\s*:?\s*\d+.*loaded/i],['paths',/^Model paths?\s*:|Adding extra search path/i]]){const row=rows.find(row=>pattern.test(row.text));if(row)result.push({kind,at:row.at,text:row.text});}
 if(run?.readyAt)result.push({kind:'ready',at:run.readyAt,text:''});
 return result;
}
export const launcherLogLabel=row=>row.level==='warning'?'WARN':row.level==='error'?'ERROR':row.level==='success'?/ready|GUI/i.test(row.text)?'READY':'DONE':/got prompt|Requested to load|KSampler/i.test(row.text)?'RUN':row.stream==='system'||row.level==='info'?'INFO':row.stream==='stderr'?'ERR':'OUT';
// The start of a ComfyUI process always passes the same stretches. Each line joins the stretch it was
// printed in; a later stretch begins at its first recognisable line and never goes back.
const stretches=[
 ['paths',/Adding extra search path/i,0],
 ['python',/Security scan|^\*\* /,0],
 ['device',/comfy_kitchen backend|Total VRAM|pytorch version/i,0],
 ['comfy',/^(?:\[\w+\]\s*)?Python version|ComfyUI version/i,2],
 ['nodes',/\[START\] ComfyUI-Manager|Import times for custom nodes|custom_nodes[\\/]/i,4],
 ['server',/RAM pressure cache|Starting server|To see the GUI go to/i,1]
];
export function launcherLogGroups(rows,run){
 const order=['command',...stretches.map(row=>row[0]),'after'],groups=new Map(order.map(kind=>[kind,{kind,lines:[],facts:{}}]));
 const ready=run?.readyAt?new Date(run.readyAt).getTime()+500:Infinity,started=run?.startedAt?new Date(run.startedAt).getTime():rows[0]?new Date(rows[0].at).getTime():0;
 let at=0;
 for(const row of rows){
  if(at<7&&new Date(row.at).getTime()>ready)at=7;
  if(at<7)for(let k=at;k<stretches.length;k++){const [,pattern,from]=stretches[k];if(at>=from&&pattern.test(row.text)){at=k+1;break;}}
  const group=groups.get(order[at]);group.lines.push(row);
  if(group.offset===undefined)group.offset=Math.max(0,(new Date(row.at).getTime()-started)/1000);
 }
 const find=(kind,pattern)=>{for(const row of groups.get(kind).lines){const match=row.text.match(pattern);if(match)return match;}return null;},all=pattern=>{for(const row of rows){const match=row.text.match(pattern);if(match)return match;}return null;};
 groups.get('paths').facts.count=groups.get('paths').lines.filter(row=>/Adding extra search path/i.test(row.text)).length;
 groups.get('python').facts.version=all(/Python version:\s*([\d.]+)/i)?.[1]||'';
 const vram=all(/Total VRAM\s+(\d+)\s*MB/i),device=all(/Device:\s*\S+\s+(.+?)\s*(?::|$)/i);
 groups.get('device').facts={name:(device?.[1]||'').replace(/^NVIDIA\s+(?:GeForce\s+)?/i,''),gb:vram?(Number(vram[1])/1024).toFixed(1):''};
 groups.get('comfy').facts.version=find('comfy',/ComfyUI version:\s*([\w.+-]+)/i)?.[1]||'';
 groups.get('nodes').facts.count=groups.get('nodes').lines.filter(row=>/^\s*(?:\[\w+\]\s*)?\d+(?:\.\d+)?\s+seconds\b/i.test(row.text)).length;
 groups.get('server').facts.port=all(/To see the GUI go to:\s*\S*?:(\d+)/i)?.[1]||'';
 groups.get('server').facts.ready=Boolean(run?.readyAt);
 return order.map(kind=>groups.get(kind)).filter(group=>group.lines.length);
}
