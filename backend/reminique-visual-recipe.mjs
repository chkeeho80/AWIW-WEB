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

// Per-request only. What one current picture recorded about how it was made.
function pictureRecords({db,library,localFilenameAnswersFor,excluded,tests,canvas}) {
  let reader,query,whole,scope,names;
  // Without the settings, pictures with the same record are read once.
  const named=new Map();
  return (id,revision,full=true)=>{
    if (!revision || excluded.has(id) || tests?.has(revisionKey(id,revision))) return;
    if (!reader) {
      scope=pairingScope(excluded,{canvas});
      reader=imageModelReader({getModel:key=>library.getModel(key),localFilenameAnswersFor,matchesCatalog:galleryModelCheck(db)});
      query=columns=>db.prepare(`SELECT ${columns} FROM images i JOIN sources s ON s.id=i.source_id
        JOIN gallery_relation_documents d ON d.image_id=i.id
        WHERE i.id=? AND i.signature=? AND ${scope.sql}`);
    }
    if (!full) {
      names??=query('i.file,d.relations');
      const record=names.get(id,revision,...scope.args);
      if (record && !named.has(record.relations)) named.set(record.relations,
        pictureResources({file:record.file,originalMetadata:{},relations:JSON.parse(record.relations)},reader,false));
      return record && named.get(record.relations);
    }
    whole??=query(`i.file,i.metadata,i.modified,d.relations,EXISTS(SELECT 1 FROM gallery_image_postprocessing p
      WHERE p.image_id=i.id AND p.signature=i.signature) postprocessed`);
    const record=whole.get(id,revision,...scope.args);
    if (!record) return;
    const relations=JSON.parse(record.relations);
    if (!Array.isArray(relations) || !relations.length || relations.length>200) return;
    const cached=decodeGalleryMetadata(record.metadata);
    if (!Array.isArray(cached?.parameters) || !Array.isArray(cached.references)) return;
    const originalMetadata=normalizeCachedGeneration(cached,{filename:record.file});
    if (originalMetadata.status==='invalid') return;
    return {postprocessed:!!record.postprocessed,at:Date.parse(record.modified),words:originalMetadata.positive||'',parameters:recordedParameters(originalMetadata),
      ...pictureResources({file:record.file,originalMetadata,relations},reader)};
  };
}

const plain=file=>!!file && !/[:\\/\p{Cc}\p{Cf}]/u.test(file);
const once=parameters=>parameters.filter(p=>fields.includes(p.label) && parameters.filter(q=>q.label===p.label).length===1);

// Evaluate the small visual shortlist against the same Gallery projection as
// ordinary pairings. The compact relation table alone cannot establish a
// recipe, even when two model IDs happen to be present.
export function createVisualRecipeReader(options) {
  const memo=new Map(),read=pictureRecords(options);
  function inspect(id,revision) {
    const picture=read(id,revision);
    if (!picture) return;
    const {rows,weights,parameters,postprocessed}=picture;
    const bases=rows.filter(r=>r.group==='checkpoints' || r.group==='diffusion');
    if (bases.length!==1 || !bases[0].model || !bases[0].family) return;
    const base=bases[0].model;
    if (rows.some(r=>r.family && r.family!==base.family)) return;
    const stack=rows.filter(r=>r.group==='loras' && r.model && r.family===base.family);
    if (!stack.length || stack.length>64 || stack.some(r=>!plain(r.model.file))) return;
    // Catalog order can differ from the recorded stack. Never drop an
    // extra loader just because the local catalog has no matching row.
    const order=[...weights].filter(([key])=>!key.startsWith('version:')).map(([,strength])=>strength);
    const fullOrder=order.length===stack.length && order.every(value=>value && stack.some(r=>r.strength===value));
    if (fullOrder) stack.sort((a,b)=>order.indexOf(a.strength)-order.indexOf(b.strength));
    const ids=new Set([base.id,...stack.map(r=>r.model.id)]);
    const card={id,settings:once(parameters),postprocessed,incomplete:ids.size!==rows.length,
      loras:stack.map(r=>({file:r.model.file,strength:r.strength}))};
    const values=fullOrder ? transferable(card,parameters,stack) : undefined;
    return {ids,base,revision,card,values,models:stack.map(r=>r.model)};
  }
  return ({id,revision})=>{
    if (!revision) return;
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

// Pictures of a day someone named, the newest first.
export function picturesMade(db,{from,to,excluded,canvas}) {
  const scope=pairingScope(excluded,{canvas});
  return db.prepare(`SELECT i.id,i.signature AS revision FROM images i JOIN sources s ON s.id=i.source_id
    JOIN gallery_relation_documents d ON d.image_id=i.id
    WHERE ${scope.sql} AND i.modified>=? AND i.modified<? ORDER BY i.modified DESC LIMIT 120`).all(...scope.args,new Date(from).toISOString(),new Date(to).toISOString());
}

// The words of the pictures that were made to be looked at, in pages so that a large library holds nothing up. Folders the app
// fills by itself (edits, character sheets, what an AI ordered) say nothing of what the person wanted to see.
const byItself=/(?:^|[\\/])(?:Edits|Image edits|MCP Images|Characters|Director|Canvas|Showcase|ReminiqueTest|mock-test)(?:[\\/]|$)/i;
export function* wordsWritten(db,{excluded}) {
  const scope=pairingScope(excluded,{}),page=db.prepare(`SELECT i.rowid AS pos,i.id,i.signature,i.relative_path AS path,i.modified,substr(json_extract(i.metadata,'$.positive'),1,4000) AS words
    FROM images i JOIN sources s ON s.id=i.source_id JOIN gallery_relation_documents d ON d.image_id=i.id WHERE ${scope.sql} AND json_valid(i.metadata) AND i.rowid>? ORDER BY i.rowid LIMIT 400`);
  for (let after=-1;;) {
    const rows=page.all(...scope.args,after);
    if (!rows.length) return;
    after=rows.at(-1).pos;
    yield rows.filter(row=>row.words && !byItself.test(row.path));
  }
}

// The model and LoRAs a picture names, with the file here that each one is.
// A file that only shares the name says so: the person decides by using it.
export function createUsedReader(options) {
  const read=pictureRecords(options);
  const stem=name=>name.split(/[\\/]/).pop().replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf|sft)$/i,'').toLowerCase();
  const entry=row=>{
    const model=row.model || (row.state==='candidate' && row.candidates.length===1 ? row.candidates[0] : null);
    const file=model && model.fileRevision && plain(model.file) ? model : null;
    return {name:file?.file||row.name,model:file,byName:!!file && !row.model,strength:row.strength};
  };
  // `full` also reads the strengths and settings of that one picture.
  return ({id,revision},full=true)=>{
    let picture;
    try {picture=read(id,revision,full);}
    catch {return;} // An unreadable record says nothing about how it was made.
    if (!picture) return;
    const named=new Map(),loras=new Map();
    for (const row of picture.rows) {
      const into=row.group==='loras' ? loras : ['checkpoints','diffusion'].includes(row.group) ? named : null;
      if (!into || !row.name) continue;
      const item=entry(row),key=item.model?.id||stem(item.name);
      if (!into.has(key) || (into.get(key).byName && !item.byName)) into.set(key,item);
    }
    // The same model is often recorded twice, by its title and by its file.
    const bases=[...named.values()],known=bases.filter(b=>b.model);
    const base=known.length===1 ? known[0] : bases.length===1 ? bases[0] : null;
    if (!base) return;
    const settings=Object.fromEntries(once(picture.parameters||[]).map(p=>[p.label,p.value]));
    return {base,loras:[...loras.values()],settings,at:picture.at,words:picture.words,
      key:JSON.stringify([stem(base.name),...[...loras.values()].map(l=>stem(l.name)).sort()])};
  };
}
