import { isDeepStrictEqual } from 'node:util';
import { decodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { normalizeCachedGeneration } from './gallery-metadata.mjs';
import { GALLERY_SEARCH_REVISION } from './gallery-search.mjs';
import { revisionKey } from './reminique-evidence.mjs';
import { pairingScope } from './reminique-lora-pairs.mjs';
import { generationArchive, pictureResources } from './reminique-knowledge.mjs';

// Only follow documented image ports. Text, masks, previews, and other
// terminal nodes in the same workflow are not evidence of a shared image.
const saves=new Set(['Anythingwhatiwant_GenerationArchiveMini','Anythingwhatiwant_GenerationArchiveV3Preview']);
const decoders=new Set(['VAEDecode','Anythingwhatiwant_VAEDecodeMini','Anythingwhatiwant_VAEDecodeV3Preview']);
const samplers=new Set(['KSamplerAdvanced','Anythingwhatiwant_SamplerStudioMini','Anythingwhatiwant_SamplerStudioV3Preview']);
const operations=new Map([
  ['DetailerForEach',['image','detail']],
  ['Anythingwhatiwant_SmartDetailerMini',['image','detail']],
  ['Anythingwhatiwant_SmartDetailerV3Preview',['image','detail']],
  ['SeedVR2VideoUpscaler',['image','upscale']],
  ['Anythingwhatiwant_UpscaleStudio',['image','upscale']],
  ['Anythingwhatiwant_UpscaleStudioV3Preview',['image','upscale']],
  ['FastUnsharpSharpen',['images','sharpen']],['FastFilmGrain',['images','grain']],
  ['ProPostApplyLUT',['image','lut']],['ColorCorrect',['image','color']],
  ['easy clearCacheAll',['anything']],['easy cleanGpuUsed',['anything']],
  ['ImageBlend',['image1','blend']],
]);

function trace(graph,original,output) {
  if (!graph || Object.keys(graph).length>4096) return;
  const node=id=>{
    if (typeof id!=='string' || !Object.hasOwn(graph,id)) return;
    const n=graph[id],i=n?.inputs;
    if (i && !i.bypass && i.enabled!==false && i.enable!==false && i.active!==false) return n;
  };
  const input=link=>Array.isArray(link) && link.length===2 && link[1]===0 ? node(link[0]) : undefined;
  const from=node(original.archive_node_id),to=node(output.archive_node_id);
  if (!saves.has(from?.class_type) || !saves.has(to?.class_type) || from===to) return;
  const decoded=input(from.inputs.images),sampler=node(original.primary_sampler.node_id);
  if (!decoders.has(decoded?.class_type) || !samplers.has(sampler?.class_type) ||
      sampler.class_type!==original.primary_sampler.class_type || input(decoded.inputs.samples)!==sampler) return;
  const {fields}=original,s=sampler.inputs,seed=input(s.noise_seed??s.seed);
  if (!Number.isSafeInteger(s.steps) || s.steps<1 || !Number.isFinite(s.cfg) || !s.sampler_name || !s.scheduler) return;
  if (!seed || node(fields.seed.source_node_id)!==seed || seed.inputs.seed!==fields.seed.value ||
      s.steps!==fields.steps?.value || s.cfg!==fields.cfg?.value ||
      s.sampler_name!==fields.sampler?.value || s.scheduler!==fields.scheduler?.value) return;

  const seen=new Set(),steps=[];
  let current=input(to.inputs.images);
  while (current!==decoded) {
    const op=operations.get(current?.class_type);
    if (!op || seen.has(current) || seen.size>=16) return;
    seen.add(current);
    const [key,step]=op;
    if (step==='blend') {
      const second=input(current.inputs.image2);
      if (second?.class_type!=='CR Upscale Image' || input(second.inputs.image)!==decoded ||
          input(current.inputs.image1)!==decoded) return;
    }
    if (step) steps.push(step);
    current=input(current.inputs[key]);
  }
  if (!steps.includes('upscale')) return;
  // A detailer can also be reported as a sampler. Accept it only on the
  // traced output path with the shared primary explicitly selected.
  for (const [record,save] of [[original,from],[output,to]]) {
    const list=record.sampler_candidates,selected=save.inputs.primary_sampler_id;
    if (!Array.isArray(list) || !list.length || list.length>2 ||
        (selected==='auto' ? list.length!==1 : selected!==original.primary_sampler.node_id)) return;
    if (list.filter(v=>v?.node_id===original.primary_sampler.node_id).length!==1) return;
    for (const item of list) {
      const n=node(item?.node_id);
      if (!n || n.class_type!==item.class_type ||
          (n!==sampler && (save===from || !seen.has(n) || operations.get(n.class_type)?.[1]!=='detail'))) return;
    }
  }
  return steps.reverse();
}

const sameArchive=(a,b)=>['fields','primary_sampler','loras','resources'].every(k=>isDeepStrictEqual(a[k],b[k]));
const usable=a=>a?.schema_version===1 && ['complete','partial'].includes(a.status) &&
  a.primary_sampler?.node_id && a.fields?.model?.value && a.fields.positive_prompt?.value &&
  Number.isSafeInteger(a.fields.seed?.value) && /^[0-9]{3,16}$/.test(String(a.fields.seed.value)) &&
  Number.isSafeInteger(a.width) && Number.isSafeInteger(a.height) && a.width>0 && a.height>0 &&
  Array.isArray(a.loras) && Array.isArray(a.resources) && a.resources.length;

// Reuse the gallery's trigram index as a bounded shortlist, not as proof.
// Check uniqueness across both directions before using the file times.
export const archiveSeed=archive=>usable(archive) ? archive.fields.seed.value : null;
export function seedShortlist(db,excluded,seed) {
  const scope=pairingScope(excluded);
  return db.prepare(`SELECT i.id,i.signature,i.modified,i.source_id,i.width,i.height,i.file,
      EXISTS(SELECT 1 FROM gallery_image_postprocessing p WHERE p.image_id=i.id AND p.signature=i.signature) recorded,
      length(CAST(i.metadata AS BLOB)) bytes,d.relations
    FROM gallery_search_fts f CROSS JOIN gallery_search_docs sd ON sd.rowid=f.rowid
    CROSS JOIN images i ON i.id=sd.image_id JOIN sources s ON s.id=i.source_id
    JOIN gallery_relation_documents d ON d.image_id=i.id
    WHERE gallery_search_fts MATCH ? AND sd.revision=? AND ${scope.sql}
      AND NOT EXISTS(SELECT 1 FROM gallery_search_queue q WHERE q.image_id=i.id)
    LIMIT 33`).all('"'+seed+'"',GALLERY_SEARCH_REVISION,...scope.args);
}

function candidates(db,tests,archive,rows) {
  if (rows.length>32 || rows.reduce((sum,r)=>sum+r.bytes+Buffer.byteLength(r.relations),0)>8*1024*1024) return [];
  const fetch=db.prepare('SELECT metadata FROM images WHERE id=? AND signature=?');
  const matches=[];
  for (const row of rows) {
    if (tests.has(revisionKey(row.id,row.signature))) continue;
    const stored=fetch.get(row.id,row.signature);
    const cached=decodeGalleryMetadata(stored.metadata),found=generationArchive(cached);
    if (usable(found) && sameArchive(archive,found)) matches.push({row,archive:found,cached});
  }
  return matches;
}

// Reading a whole graph is the slow part. Only the two files of a pair that
// already agrees on its archive, sizes and times are read this far.
function readPart({row,archive,cached}) {
  const metadata=normalizeCachedGeneration(cached,{filename:row.file});
  if (row.recorded || Object.hasOwn(cached.raw,'awiw_postprocessing') || row.width!==archive.width || row.height!==archive.height ||
      metadata.width!==archive.width || metadata.height!==archive.height || metadata.status!=='available') return;
  return {row,archive,metadata,relations:JSON.parse(row.relations)};
}

function files(part,reader) {
  if (!Array.isArray(part.relations) || !part.relations.length || part.relations.length>200) return;
  const {rows}=pictureResources({file:part.row.file,relations:part.relations,originalMetadata:part.metadata},reader,false);
  if (rows.some(r=>!r.model || !r.family || r.family!==rows[0].family) ||
      rows.filter(r=>r.role==='base').length!==1) return;
  const ids=new Set(rows.map(r=>r.model.id));
  return ids.size===rows.length ? ids : undefined;
}

export function productionCandidate({db,id,signature,archive,reader,excluded,tests,rows}) {
  if (!usable(archive) || !tests || excluded.has(id)) return;
  const pair=candidates(db,tests,archive,rows??seedShortlist(db,excluded,archive.fields.seed.value));
  if (pair.length!==2 || !pair.some(p=>p.row.id===id && p.row.signature===signature)) return;
  pair.sort((a,b)=>a.row.width-b.row.width);
  const [a,b]=pair.map(p=>p.row),elapsed=Date.parse(b.modified)-Date.parse(a.modified);
  if (a.source_id!==b.source_id || a.width>=b.width || a.height>=b.height ||
      !(elapsed>0 && elapsed<=300000)) return;
  const [original,output]=pair.map(readPart);
  if (!original || !output) return;
  // Some archives retain only the original's graph. A second graph, if
  // present, must corroborate it, and neither file may have a separate receipt.
  if (output.metadata.promptGraph && !isDeepStrictEqual(original.metadata.promptGraph,output.metadata.promptGraph)) return;
  const steps=trace(original.metadata.promptGraph,original.archive,output.archive);
  if (!steps) return;
  const ids=files(original,reader);
  if (!ids || !isDeepStrictEqual(ids,files(output,reader))) return;
  const other=id===a.id?b:a;
  return {other:{id:other.id,signature:other.signature},info:{role:id===a.id?'original':'processed',peer:other.id,
    original:[a.width,a.height],processed:[b.width,b.height],steps}};
}

// The editor records the immediate input, including on the second edit of a
// picture. Never treat a PNG text field or a root ancestor as that input.
const editSource="CASE WHEN json_valid(provenance) THEN json_extract(provenance,'$.sourceAssetId') END";
export function indexEditSources(db) {
  db.exec(`CREATE INDEX IF NOT EXISTS gallery_edit_source ON gallery_image_postprocessing(${editSource})`);
}

export function editReceipts(db,id) {
  // One incoming edge and up to four outgoing edits, without scanning the gallery.
  return db.prepare(`SELECT * FROM (
      SELECT image_id,signature,provenance FROM gallery_image_postprocessing WHERE image_id=?
    ) UNION ALL SELECT * FROM (
      SELECT image_id,signature,provenance FROM gallery_image_postprocessing
      WHERE ${editSource}=? AND image_id<>? ORDER BY rowid DESC LIMIT 4
    )`).all(id,id,id);
}

function editSteps(p) {
  let steps;
  if (p.operation==='basic-image-edit' || p.operation==='sdr-to-hdr') steps=['edit'];
  else if (p.operation==='image-transform') {
    const ops=p.designState?.operations;
    if (!Array.isArray(ops) || !ops.length || ops.length>16 ||
        !ops.every(op=>['resize','rotate','flip','crop','adjust','photo'].includes(op?.type))) return;
    steps=ops.map(op=>op.type);
  } else return;
  if (p.lut?.strength>0) steps.push('lut');
  if (p.signature) steps.push('stamp');
  if (p.operation==='sdr-to-hdr') steps.push('hdr');
  return steps;
}

export async function recordedEdits({db,id,signature,receipts,readImageForEdit,openFile,row,signal,excluded,tests,digests=new Map(),verifyOutput=false}) {
  const lookup=key=>{
    const scope=pairingScope(excluded,{edits:true});
    const item=db.prepare(`SELECT i.id,i.width,i.height,i.signature FROM images i JOIN sources s ON s.id=i.source_id
      JOIN gallery_relation_documents d ON d.image_id=i.id WHERE i.id=? AND ${scope.sql}`).get(key,...scope.args);
    if (item?.width>0 && item.height>0 && !tests.has(revisionKey(key,item.signature))) return item;
  };
  const current=lookup(id);
  if (current?.signature!==signature) return [];
  const {editorSourceDigest}=await import('./image-postprocessing-source.mjs');
  const edits=[];
  for (const receipt of receipts) {
    signal?.throwIfAborted();
    try {
      const p=JSON.parse(receipt.provenance),source=p?.sourceAssetId;
      if (p?.schemaVersion!==1 || typeof source!=='string' || !source || source===receipt.image_id ||
          !/^[a-f0-9]{64}$/.test(p.sourceDigest)) continue;
      const before=lookup(source),after=lookup(receipt.image_id),steps=editSteps(p);
      if (!steps || !before || !after || after.signature!==receipt.signature ||
          after.width!==p.width || after.height!==p.height) continue;
      // An asset ID can outlive its bytes. Use the editor's own normalized
      // source digest, including its HDR preview handling, once per source.
      const key=revisionKey(source,before.signature);
      if (!digests.has(key)) {
        const {buffer}=await readImageForEdit(source);
        signal?.throwIfAborted();
        digests.set(key,await editorSourceDigest(buffer));
      }
      if (digests.get(key)!==p.sourceDigest) continue;
      if (source===id || verifyOutput) {
        const target=row(after.id);
        if (target.signature!==after.signature) continue;
        const opened=await openFile(target);
        await opened.handle.close();
      }
      edits.push({before,after,receipt,steps});
    } catch {
      signal?.throwIfAborted(); // An unavailable edit must not hide its siblings.
    }
  }
  signal?.throwIfAborted();
  const fresh=editReceipts(db,id);
  return edits.filter(({before,after,receipt})=>fresh.some(r=>isDeepStrictEqual(r,receipt)) &&
    isDeepStrictEqual(before,lookup(before.id)) && isDeepStrictEqual(after,lookup(after.id)))
    .map(({before,after,steps})=>({recorded:true,role:id===before.id?'original':'processed',
      peer:id===before.id?after.id:before.id,original:[before.width,before.height],processed:[after.width,after.height],steps}));
}
