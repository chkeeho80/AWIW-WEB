import { comfySelection, normalizeGeneration } from './gallery-metadata.mjs';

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
