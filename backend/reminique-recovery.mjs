import { comfySelection, normalizeGeneration } from './gallery-metadata.mjs';
import { currentVisualModel, groupOf } from './reminique-image-knowledge.mjs';

// A graph may save both the first render and several retouched outputs.
// This is evidence about one saved branch, never a claim about the final file.
export function savedGeneration(metadata, filename, annotation, select=()=>comfySelection(metadata.promptGraph,filename)) {
  if (metadata?.status!=='available' || (metadata.positive!=null && (typeof metadata.positive!=='string' || metadata.positive.trim())) ||
      !annotation || typeof annotation!=='object' || Array.isArray(annotation) ||
      Object.hasOwn(annotation,'positive')) return;
  const graph=metadata.promptGraph;
  if (!graph || typeof graph!=='object' || Array.isArray(graph) || Object.keys(graph).length>4096) return;
  if (Object.keys(metadata.raw||{}).some(key=>key.toLowerCase()==='anythingwhatiwant_generation_archive')) return;
  const {entries,selected}=select();
  const samplers=entries.filter(([,node])=>['KSampler','KSamplerAdvanced','SamplerCustom'].includes(node.class_type));
  if (samplers.length!==1) return;
  const [id,sampler]=samplers[0];
  if (selected && selected[0]!==id) return;
  const link=value=>Array.isArray(value)&&value.length===2&&value[1]===0&&
    ['string','number'].includes(typeof value[0]) ? String(value[0]) : null;
  const encoderId=link(sampler.inputs?.positive);
  const encoder=encoderId && graph[encoderId];
  if (encoder?.class_type!=='CLIPTextEncode' || typeof encoder.inputs?.text!=='string') return;
  const prompt=encoder.inputs.text.trim();
  if (!prompt || prompt.length>16000) return;
  const saved=entries.some(([,node])=>{
    if (node.class_type!=='SaveImage') return false;
    const decoderId=link(node.inputs?.images);
    const decoder=decoderId && graph[decoderId];
    return decoder?.class_type==='VAEDecode' && link(decoder.inputs?.samples)===id;
  });
  if (!saved) return;
  // Use the gallery's labels and conversion on the direct sampler only.
  const branch=normalizeGeneration({prompt:{[id]:sampler,[encoderId]:encoder}});
  const recorded=new Set(metadata.parameters.map(item=>item.label));
  return {prompt,parameters:branch.parameters.filter(item=>!recorded.has(item.label))};
}

export const safeWord=value=>typeof value==='string' && value.trim().length<=80 &&
  !/[\\/:<>@\p{Cc}\p{Cf}]/u.test(value) ? value.trim() : '';
const number=value=>['number','string'].includes(typeof value) && /^\d{1,4}(?:\.\d{1,3})?$/.test(String(value)) ? Number(value) : NaN;

// Return only descriptive aggregates. A steps/CFG pair must have occurred
// together in an allowed example. Do not synthesize a recipe from averages.
export function modelExample(model, readExamples) {
  if (!readExamples || !currentVisualModel(model) || !groupOf(model.group)) return;
  let source;
  try { source=readExamples(model); }
  catch { return; } // An unavailable optional cache cannot block local knowledge.
  if (!Array.isArray(source?.samples) || !source.samples.length) return;
  const local=Array.isArray(model.triggerWords) && model.triggerWords.some(word=>typeof word==='string' && word.trim());
  const triggers=model.group==='loras' && !local &&
    Array.isArray(source.triggerWords) ? [...new Set(source.triggerWords.map(safeWord).filter(Boolean))].slice(0,4) : [];
  const groups=new Map();
  for (const meta of source.samples) {
    const steps=number(meta?.steps), cfg=number(meta?.cfgScale);
    if (!Number.isInteger(steps) || steps<1 || steps>1000 || !(cfg>=0 && cfg<=100)) continue;
    const key=steps+'|'+cfg;
    if (!groups.has(key)) groups.set(key,{steps,cfg,count:0});
    groups.get(key).count++;
  }
  const [top,next]=[...groups.values()].sort((a,b)=>b.count-a.count);
  const common=top && top.count>=2 && top.count!==next?.count ? top : undefined;
  return {count:source.samples.length,triggers,...(common?{common}:{})};
}
