import {koEn as L} from '../../../shared/i18n.js';
import {FAMILY_DESCRIPTIONS} from '../../../shared/model-families.js';
import {modelPreview as preview} from '../../data/library-media.ts';
import type {Model} from '../../data/library-models.ts';

export const clamp = (v:number, a:number, b:number) => Math.max(a, Math.min(b, v));
const hash = (s:string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
// A title written inside the file by whoever made it is sometimes a whole prompt; it is used only when it reads like a name.
const namelike = (t?:string) => typeof t === 'string' && t.length > 0 && t.length <= 60 && (t.match(/,/g) || []).length < 2;
export const title = (m:Model) => m.civitai?.version?.modelName || (m.metadataSummary?.source === 'civitai' || namelike(m.metadataSummary?.title) ? m.metadataSummary?.title : '') || m.name;
export const version = (m:Model) => m.civitai?.version?.name || m.metadataSummary?.version || '';
export const size = (b:number) => b >= 1e9 ? (b / 1073741824).toFixed(b >= 1e10 ? 0 : 1) + ' GB' : Math.round(b / 1048576) + ' MB';
export const precision = (m:Model) => (String(m.file || '').match(/(?:^|[_.-])(bf16|fp16|fp8(?:_scaled)?|fp32|int8|q\d(?:_k_[ms])?|nvfp4)(?=[_.-])/i) || [])[1]?.toLowerCase() || '';
export const isAux = (m:Model) => ['auxiliary', 'other'].includes(m.browseGroup) || m.entryType === 'package';
export const isBase = (m:Model) => m.browseGroup !== 'loras';
export const tone = (m:Model) => `hsl(${hash(m.family + m.id) % 360} 16% 22%)`;
export const poster = (m:Model) => m?.remoteMedia?.posterUrl || '';
export const small = (m:Model) => { const url = poster(m); return url.startsWith('/api/civitai/media/') ? url + '/thumbnail?size=320' : url || (m.hasPreview ? preview(m.id,null) : ''); };
export const canManage = (m:Model) => m.entryType !== 'package' && !m.remoteOnly && m.capabilities?.fileActions !== false;
export const pickable=(m:Model)=>canManage(m)&&m.availability==='available';
export const famName=(key:string)=>key==='OTHER'?L('그 밖','Other'):(FAMILY_DESCRIPTIONS as Record<string,string>)[key]||key;
export type Family={key:string;name:string;bases:Model[];loras:Model[]};
export function arrange(items:Model[]){
  const byId=new Map<string,Model>(),fams=new Map<string,Family>(),aux:Model[]=[];
  for(const m of items){
    byId.set(m.id,m);
    if(isAux(m)){aux.push(m);continue;}
    const key=m.family;
    if(!fams.has(key))fams.set(key,{key,name:famName(key),bases:[],loras:[]});
    fams.get(key)![isBase(m)?'bases':'loras'].push(m);
  }
  const groups=[...fams.values()].sort((a,b)=>Number(a.key==='OTHER')-Number(b.key==='OTHER')||
    b.loras.length+b.bases.length-a.loras.length-a.bases.length);
  for(const g of groups){
    g.bases.sort((a,b)=>b.sizeBytes-a.sizeBytes);
    g.loras.sort((a,b)=>title(a).localeCompare(title(b)));
  }
  return {byId,fams,groups,aux,items};
}
export function matches(q:string,m:Model){
  const text=(isAux(m)?[m.name,m.file,m.kind]:[title(m),m.name,m.file,version(m),...(m.triggerWords||[])]).join(' ').toLowerCase();
  return q.toLowerCase().split(/\s+/).every(w=>text.includes(w));
}
