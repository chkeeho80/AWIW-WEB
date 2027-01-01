import { pairRecipeId, preparePairDraft } from './reminique-pair-draft.mjs';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { recordedSampling } from '../shared/comfy-metadata-workflow.js';
import { skipsSuggestions } from './reminique-intent.mjs';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const shown=3,most=60;

// The official workflow in Create for a model the pair list leaves out.
function recipeOf(model) {
  const known=pairRecipeId(model);
  if (known || model.group!=='diffusion') return known;
  if (model.family==='CHR') return 'chroma';
  if (model.family==='F2K') return /base/i.test(model.file)?'flux2-klein-9b-base':'flux2-klein-9b';
}
const runnable=used=>!!used.base.model && !!recipeOf(used.base.model);

// Pictures come up three at a time. Within one three, another model comes
// before another LoRA, and both before the same recipe again: the point is
// to compare. The closest work always leads.
export function arrange(cards) {
  const left=[...cards],order=[];
  while (left.length) {
    const page=[left.shift()];
    while (page.length<shown && left.length) {
      const other=of=>left.findIndex(card=>page.every(seen=>of(seen)!==of(card)));
      const at=[card=>card.base,card=>card.key].map(other).find(i=>i>=0) ?? 0;
      page.push(...left.splice(at,1));
    }
    order.push(...page);
  }
  return order;
}

export const earlierCard=({id,score=1,count=1,used})=>({id,score,count,at:used.at,key:used.key,base:used.base.name,loras:used.loras.map(row=>row.name),
  steps:used.settings.Steps,cfg:used.settings.CFG,sampler:used.settings.Sampler,
  ready:runnable(used),byName:used.base.byName || used.loras.some(row=>row.byName),
  missing:used.loras.filter(row=>!row.model).map(row=>row.name)});

/** `ask`: see `query` in reminique-search.mjs. */
export async function earlierWorks({text,signal,scope,search,readUsed,canvas,ask}) {
  if (typeof text!=='string' || !text.trim() || text.length>2000) throw fail(400,'Describe your picture.');
  const initial=scope(),paused={status:'paused'};
  if (!initial || skipsSuggestions(text)) return paused;
  const works=await search.works(text.trim(),signal,()=>initial===scope(),{canvas,ask});
  signal?.throwIfAborted();
  if (initial!==scope()) return paused;
  // It could not look just now, which is not the same as finding nothing.
  if (!works) return {status:'busy'};
  const read=readUsed(),cards=[];
  for (const {score,pictures} of works) {
    // One text made with two models is two works to compare.
    const recipes=new Map();
    for (const picture of pictures) {
      const key=read(picture,false)?.key;
      if (!key) continue;
      if (recipes.has(key)) recipes.get(key).count++;
      else recipes.set(key,{picture,count:1});
    }
    for (const {picture,count} of recipes.values()) {
      const used=cards.length<most && read(picture);
      if (used) cards.push({id:picture.id,score,count,used});
    }
    await yieldTurn();
    signal?.throwIfAborted();
  }
  return {status:'ready',items:arrange(cards.map(earlierCard)).map(({key,...item})=>item)};
}

// The settings of one picture that was offered. The words, the size and the
// seed stay the person's own.
export async function earlierSettings({picture,signal,scope,readUsed,pairHost}) {
  const initial=scope();
  if (!initial) return {status:'paused'};
  const used=readUsed()(picture);
  if (!used || !runnable(used)) return {status:'base'};
  const {base,settings:s}=used,sampling=recordedSampling(s.Sampler||'',s.Scheduler||''),here=used.loras.filter(row=>row.model);
  const weight=value=>value===undefined || value==='' ? 1 : Number(value);
  const result=await preparePairDraft(pairHost,{base:base.model,recipeId:recipeOf(base.model),used:{
    generation:{steps:Number(s.Steps),cfg:Number(s.CFG),...sampling},
    loras:here.map(({model,strength})=>({model,strengthModel:weight(strength?.model),
      strengthClip:weight(strength?.clip||strength?.model)})),
  }},signal);
  if (initial!==scope()) return {status:'paused'};
  if (result.status!=='ready') return result;
  const {recipeId,modelName,clipName1,clipName2,vaeName,generation:{steps,cfg,sampler,scheduler},loras}=result.settings;
  return {status:'ready',environment:result.environment,missing:used.loras.filter(row=>!row.model).map(row=>row.name),
    // A sampler this engine does not have is said, not passed over.
    absent:[['sampler',sampler],['scheduler',scheduler]].filter(([key,now])=>sampling[key] && sampling[key]!==now).map(([key])=>sampling[key]),
    settings:{recipeId,modelName,clipName1,clipName2,vaeName,generation:{steps,cfg,sampler,scheduler},loras}};
}
