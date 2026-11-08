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
