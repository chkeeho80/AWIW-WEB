import {isDeepStrictEqual} from 'node:util';
import {normalizeInfluencerDraft,applyInfluencerAudioMode,INFLUENCER_ACTION_EXAMPLES} from '../src/ai-influencer-settings.js';
import {getInfluencerCutPlan,setActiveInfluencerCut} from '../src/ai-influencer-cuts.js';

const plain=value=>value&&typeof value==='object'&&!Array.isArray(value);
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(value);
const fail=(statusCode,code,message)=>Object.assign(new Error(message),{statusCode,code:'INFLUENCER_'+code});
const copy=structuredClone;
const text=value=>typeof value==='string'&&value.length<=160&&value.isWellFormed()&&!/[\u0000-\u001f]/.test(value);
export const influencerCutId=record=>record?.cutId||'legacy';
export const flatInfluencerDraft=value=>{const next=copy(value);delete next.cutPlan;return normalizeInfluencerDraft(next);};
function patchedDraft(base,patch={}){
  if(!plain(patch)||Object.keys(patch).some(key=>!Object.keys(flatInfluencerDraft(base)).includes(key)&&!['audioMode','actionExampleId'].includes(key))||Object.hasOwn(patch,'cutPlan'))throw fail(400,'CUT_PATCH_INVALID','Use only the current cut scene settings.');
  let next={...copy(base),...copy(patch),...(patch.output?{output:{...base.output,...patch.output}}:{})};
  if(patch.actionExampleId!==undefined){
    const example=INFLUENCER_ACTION_EXAMPLES.find(row=>row.id===patch.actionExampleId);
    if(!example||patch.action!==undefined)throw fail(400,'CUT_PATCH_INVALID','Choose one supported action example or authored action.');
    if(next.promptOverride?.trim())throw fail(409,'PROMPT_OVERRIDE','Clear the full prompt override explicitly before applying an action example.');
    next.action=example.prompt;next.preset=example.presetId;delete next.actionExampleId;
  }
  if(patch.audioMode!==undefined){next=applyInfluencerAudioMode(next,patch.audioMode);delete next.audioMode;}
  return flatInfluencerDraft(next);
}
function trim(value){
  if(!plain(value)||Object.keys(value).some(key=>!['start','end'].includes(key))||!Number.isFinite(value.start)||value.start<0||value.start>600||value.end!==null&&(!Number.isFinite(value.end)||value.end<=value.start||value.end>600))throw fail(400,'CUT_TRIM_INVALID','Use a bounded start and later end, or null for the full selected take.');
  return {start:value.start,end:value.end};
}
/** Pure plan mutation. The production owner supplies the revision/CAS and run
 * lock; retired records remain available for old run receipts and media. */
export function mutateInfluencerCutPlan(raw,body,{lockedCutIds=new Set(),now=()=>new Date().toISOString()}={}){
  if(!plain(body)||!Number.isSafeInteger(body.revision)||body.revision<0)throw fail(400,'CUT_REQUEST_INVALID','Use the current work revision and one cut operation.');
  const fields={initialize:['revision','action'],add:['revision','action','cutId','title','draft'],update:['revision','action','cutId','title','patch','trim'],reorder:['revision','action','order'],retire:['revision','action','cutId'],activate:['revision','action','cutId']};
  if(!Object.hasOwn(fields,body.action)||Object.keys(body).some(key=>!fields[body.action].includes(key)))throw fail(400,'CUT_REQUEST_INVALID','Use one supported cut operation and its exact fields.');
  const plan=copy(getInfluencerCutPlan(raw)),active=plan.items.filter(item=>!item.retiredAt),find=id=>plan.items.find(item=>item.id===id&&!item.retiredAt);
  if(body.action!=='initialize'&&body.action!=='reorder'&&!validId(body.cutId))throw fail(400,'CUT_ID_INVALID','Use one stable cut identity.');
  if(body.title!==undefined&&!text(body.title))throw fail(400,'CUT_TITLE_INVALID','Use a bounded cut title.');
  if(body.action==='add'){
    if(plan.items.some(item=>item.id===body.cutId))throw fail(409,'CUT_EXISTS','This cut identity already belongs to a retained cut.');
    if(plan.items.length>=32)throw fail(409,'CUT_LIMIT','This short retains 32 cuts. Existing cuts and media were preserved.');
    const base=flatInfluencerDraft(raw);Object.assign(base,{name:body.title||'',action:'',dialogue:'',promptOverride:'',timeline:[]});
    plan.items.push({id:body.cutId,title:body.title||'',draft:patchedDraft(base,body.draft),trim:{start:0,end:null}});plan.activeCutId=body.cutId;
  }else if(body.action==='reorder'){
    if(!Array.isArray(body.order)||body.order.length!==active.length||new Set(body.order).size!==active.length||body.order.some(id=>!find(id)))throw fail(400,'CUT_ORDER_INVALID','Order every available cut exactly once.');
    plan.items=[...body.order.map(find),...plan.items.filter(item=>item.retiredAt)];
  }else if(body.action!=='initialize'){
    const item=find(body.cutId);if(!item)throw fail(404,'CUT_UNAVAILABLE','This cut is retired or unavailable. Its prior media was preserved.');
    if(body.action==='activate')plan.activeCutId=item.id;
    else if(body.action==='retire'){
      if(lockedCutIds.has(item.id))throw fail(409,'CUT_BUSY','Stop or recover this cut’s original production request before removing it.');
      if(active.length===1)throw fail(409,'CUT_LAST','Keep at least one cut in this short.');
      item.retiredAt=now();if(plan.activeCutId===item.id)plan.activeCutId=active.find(row=>row.id!==item.id).id;
    }else if(body.action==='update'){
      if(body.title===undefined&&body.patch===undefined&&body.trim===undefined)throw fail(400,'CUT_PATCH_INVALID','Choose a cut title, setting or trim to update.');
      const next=body.patch===undefined?item.draft:patchedDraft(item.draft,body.patch);
      if(lockedCutIds.has(item.id)&&!isDeepStrictEqual(next,item.draft))throw fail(409,'CUT_BUSY','Stop or recover this cut’s original production request before changing its scene.');
      item.draft=next;if(body.title!==undefined)item.title=body.title;if(body.trim!==undefined)item.trim=trim(body.trim);
    }
  }
  return setActiveInfluencerCut({...copy(raw),cutPlan:plan},plan.activeCutId);
}
