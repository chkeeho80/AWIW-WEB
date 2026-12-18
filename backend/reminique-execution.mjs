// Verify one native render before interpreting LoraManager's active rows.
// Links are local evidence only. Never run a workflow or follow arbitrary
// text/preview inputs to a loader from a different branch.
const enabled=input=>input && ['enabled','active','on','enable'].every(k=>!Object.hasOwn(input,k) || input[k]===true);
const fullRun=(node,fields)=>{
  const input=node.inputs;
  if (node.class_type==='Anythingwhatiwant_SamplerStudioMini') {
    return input.mode!=='preset' && input.denoise===1 && fields.denoise?.value===1 &&
      fields.denoise.status==='RESOLVED_LITERAL';
  }
  // Advanced samplers omit denoise. Only the full noise-to-finish interval
  // is equivalent for draft transfer. Leave the missing source field intact.
  return node.class_type==='KSamplerAdvanced' && fields.denoise?.status==='MISSING' &&
    fields.denoise.value===null && input.denoise==null && input.add_noise==='enable' &&
    input.return_with_leftover_noise==='disable' && input.start_at_step===0 &&
    Number.isSafeInteger(input.end_at_step) && input.end_at_step>=input.steps;
};

function matchesSettings(metadata,fields,input,id) {
  const settings=new Map();
  for (const {label,value} of metadata.parameters) {
    if (settings.has(label)) return false;
    settings.set(label,String(value));
  }
  if (settings.get('Size')!==metadata.width+'x'+metadata.height ||
      !Number.isSafeInteger(input.steps) || !Number.isFinite(input.cfg)) return false;
  for (const [key,port,label] of [
    ['steps','steps','Steps'],['cfg','cfg','CFG'],['sampler','sampler_name','Sampler'],['scheduler','scheduler','Scheduler']
  ]) {
    const fact=fields[key];
    if (fact?.status!=='RESOLVED_LITERAL' || fact.source_node_id!==id ||
        fact.value!==input[port] || String(fact.value)!==settings.get(label)) return false;
  }
  return fields.denoise?.source_node_id===id &&
    (input.denoise===1 ? settings.get('Denoise')==='1' : !settings.has('Denoise'));
}

function linked(graph,link,port=0) {
  if (Array.isArray(link) && link.length===2 && link[1]===port &&
      typeof link[0]==='string' && Object.hasOwn(graph,link[0])) return graph[link[0]];
}

// Return the manager even when its archive is incomplete. In that case
// the general loader reader must not substitute weights from sibling nodes.
export function samplerManager(graph,selected) {
  const upstream=node=>linked(graph,node?.inputs?.model);
  const first=upstream(selected?.[1]);
  const loader=first?.class_type==='ComfyUI-Krea2T-Enhancer' ? upstream(first) : first;
  return loader?.class_type==='Lora Loader (LoraManager)' ? loader : undefined;
}

export function executedManagerStack(metadata,archive,selected,loader) {
  const graph=metadata.promptGraph;
  const {primary_sampler:primary,sampler_candidates:candidates,fields,loras}=archive||{};
  if (!Array.isArray(metadata.parameters) || metadata.status!=='available' || archive?.schema_version!==1 || !fields ||
      !loader || !['complete','partial'].includes(archive.status) ||
      !selected || !Array.isArray(candidates) || candidates.length!==1 ||
      !Array.isArray(loras) || !loras.length || loras.length>64) return;
  const [id,sampler]=selected;
  if (![primary,candidates[0]].every(s=>s?.node_id===id && s.class_type===sampler.class_type) ||
      !enabled(sampler.inputs) || !fullRun(sampler,fields) || !matchesSettings(metadata,fields,sampler.inputs,id)) return;

  const source=(link,port=0)=>{
    const node=linked(graph,link,port);
    return enabled(node?.inputs) ? node : undefined;
  };
  const output=graph[archive.archive_node_id];
  if (output?.class_type!=='Anythingwhatiwant_GenerationArchiveMini' ||
      !enabled(output.inputs) || output.inputs.primary_sampler_id!=='auto') return;
  const decode=source(output.inputs.images);
  if (!['VAEDecode','Anythingwhatiwant_VAEDecodeMini'].includes(decode?.class_type) ||
      source(decode.inputs.samples)!==sampler) return;

  if (!source(sampler.inputs.model) || !enabled(loader.inputs) || loader.inputs.lora_stack!=null) return;
  const base=source(loader.inputs.model);
  const studio=base?.class_type==='Anythingwhatiwant_ModelStudioMini';
  if (studio) {
    if (source(loader.inputs.clip,1)!==base || base.inputs.secondary_diffusion_name) return;
  } else if (base?.class_type!=='UNETLoader' || source(loader.inputs.clip)?.class_type!=='CLIPLoader') return;
  if (fields.model?.source_node_id!==loader.inputs.model[0]) return;

  // The same loader must also supply both text conditioning branches.
  function usesClip(link,negative) {
    let encoder=source(link);
    if (encoder?.class_type===(negative?'ConditioningZeroOut':'ConditioningKrea2Rebalance')) {
      link=encoder.inputs.conditioning;
      encoder=source(link);
    }
    const mini=source(link,negative?1:0);
    if (mini?.class_type==='Anythingwhatiwant_PromptEncoderMini') encoder=mini;
    else if (!['CLIPTextEncode','Prompt (LoraManager)'].includes(encoder?.class_type)) return false;
    return source(encoder.inputs.clip,1)===loader;
  }
  if (!usesClip(sampler.inputs.positive,false) || !usesClip(sampler.inputs.negative,true)) return;
  const raw=loader.inputs.loras;
  const items=raw?.__value__ ?? raw;
  if (!Array.isArray(items) || items.length>256 || items.some(row=>typeof row?.active!=='boolean')) return;
  const active=items.filter(row=>row.active);
  if (active.length!==loras.length || !active.every(enabled)) return;
  return {active,base:studio ? base.inputs.diffusion_name : base.inputs.unet_name};
}
