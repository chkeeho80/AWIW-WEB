import { decodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { normalizeCachedGeneration } from './gallery-metadata.mjs';
import { galleryModelCheck } from './gallery-relations-index.mjs';
import { revisionKey } from './reminique-evidence.mjs';
import { imageModelReader } from './reminique-image-knowledge.mjs';
import { pictureResources, recordedParameters } from './reminique-knowledge.mjs';
import { pairingScope } from './reminique-lora-pairs.mjs';
import { validateRecipeInputs } from '../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_recipes.js';

const fields=['Size','Steps','CFG','Sampler','Scheduler'];

// Reuse only a complete, bounded set. Keep the user's new prompt and seed.
// Upscale, partial denoising and other passes cannot be replayed as a plain
// text-to-image draft. Missing strengths are not default weights.
function transferable(card,parameters,stack) {
  if (card.incomplete || card.postprocessed || !stack.length ||
      parameters.some(p=>p.label==='Denoise' && Number(p.value)!==1)) return;
  const values=Object.fromEntries(card.settings.map(p=>[p.label,p.value]));
  if (Object.keys(values).length!==fields.length) return;
  const [width,height]=values.Size.split(/[x×]/i).map(Number);
  if (![width,height].every(n=>Number.isSafeInteger(n) && n>=512 && n<=2048 && n%64===0)) return;
  const generation={steps:Number(values.Steps),cfg:Number(values.CFG),sampler:values.Sampler,scheduler:values.Scheduler};
  const loras=[];
  for (const row of stack) {
    if (!row.strength?.model || !row.strength.clip || !row.model.fileRevision) return;
    const strengthModel=Number(row.strength.model),strengthClip=Number(row.strength.clip);
    if (!strengthModel && !strengthClip) return;
    loras.push({name:row.model.file,strengthModel,strengthClip});
  }
  try {validateRecipeInputs({generation,loras});}
  catch {return;}
  return {width,height,generation,loras};
}

// Per-request only. Evaluate the small visual shortlist against the same
// Gallery projection as ordinary pairings. The compact relation table alone
// cannot establish a recipe, even when two model IDs happen to be present.
export function createVisualRecipeReader({db,library,localFilenameAnswersFor,excluded,tests}) {
  const memo=new Map();
  let reader,query,scope;
  function inspect(id,revision) {
    if (!reader) {
      scope=pairingScope(excluded);
      reader=imageModelReader({getModel:key=>library.getModel(key),localFilenameAnswersFor,matchesCatalog:galleryModelCheck(db)});
      query=db.prepare(`SELECT i.file,i.metadata,d.relations,EXISTS(
        SELECT 1 FROM gallery_image_postprocessing p WHERE p.image_id=i.id AND p.signature=i.signature
      ) postprocessed FROM images i JOIN sources s ON s.id=i.source_id
        JOIN gallery_relation_documents d ON d.image_id=i.id
        WHERE i.id=? AND i.signature=? AND ${scope.sql}`);
    }
    const record=query.get(id,revision,...scope.args);
    if (!record) return;
    const relations=JSON.parse(record.relations);
    if (!Array.isArray(relations) || !relations.length || relations.length>200) return;
    const cached=decodeGalleryMetadata(record.metadata);
    if (!Array.isArray(cached?.parameters) || !Array.isArray(cached.references)) return;
    const originalMetadata=normalizeCachedGeneration(cached,{filename:record.file});
    if (originalMetadata.status==='invalid') return;
    const {rows,weights}=pictureResources({file:record.file,originalMetadata,relations},reader);
    const bases=rows.filter(r=>r.group==='checkpoints' || r.group==='diffusion');
    if (bases.length!==1 || !bases[0].model || !bases[0].family) return;
    const base=bases[0].model;
    if (rows.some(r=>r.family && r.family!==base.family)) return;
    const stack=rows.filter(r=>r.group==='loras' && r.model && r.family===base.family);
    if (!stack.length || stack.length>64 || stack.some(r=>!r.model.file || /[:\\/\p{Cc}\p{Cf}]/u.test(r.model.file))) return;
    // Catalog order can differ from the recorded stack. Never drop an
    // extra loader just because the local catalog has no matching row.
    const order=[...weights].filter(([key])=>!key.startsWith('version:')).map(([,strength])=>strength);
    const fullOrder=order.length===stack.length && order.every(value=>value && stack.some(r=>r.strength===value));
    if (fullOrder) stack.sort((a,b)=>order.indexOf(a.strength)-order.indexOf(b.strength));
    const ids=new Set([base.id,...stack.map(r=>r.model.id)]);
    const parameters=recordedParameters(originalMetadata);
    const settings=parameters.filter(p=>fields.includes(p.label) && parameters.filter(q=>q.label===p.label).length===1);
    const card={id,settings,postprocessed:!!record.postprocessed,incomplete:ids.size!==rows.length,
      loras:stack.map(r=>({file:r.model.file,strength:r.strength}))};
    const values=fullOrder ? transferable(card,parameters,stack) : undefined;
    return {ids,base,revision,card,values,models:stack.map(r=>r.model)};
  }
  return ({id,revision})=>{
    if (!revision || excluded.has(id) || tests?.has(revisionKey(id,revision))) return;
    const key=revisionKey(id,revision);
    if (!memo.has(key)) {
      let result;
      try {result=inspect(id,revision);}
      catch { /* An unreadable example supplies no model or settings evidence. */ }
      memo.set(key,result);
    }
    return memo.get(key);
  };
}
