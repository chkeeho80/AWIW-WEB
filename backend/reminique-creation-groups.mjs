import { setImmediate as yieldTurn } from 'node:timers/promises';
import { decodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { galleryModelCheck } from './gallery-relations-index.mjs';
import { revisionKey } from './reminique-evidence.mjs';
import { imageModelReader } from './reminique-image-knowledge.mjs';
import { imageAdjustments, isReminiqueCorrection } from './reminique-style.mjs';
import { generationArchive } from './reminique-knowledge.mjs';
import { receiptKey } from './reminique-keys.mjs';
import { pairingScope } from './reminique-lora-pairs.mjs';
import { archiveSeed, productionCandidate, recordedEdits, seedShortlist } from './reminique-production.mjs';

// Keep only child -> first visible source. A cycle (including any path
// leading into it) cannot establish a common origin.
export function creationRoots(parents) {
  const roots=new Map(),invalid=new Set();
  for (const child of parents.keys()) {
    if (roots.has(child) || invalid.has(child)) continue;
    const path=new Set();
    let id=child;
    while (parents.has(id) && !roots.has(id) && !invalid.has(id) && !path.has(id)) {
      path.add(id);
      id=parents.get(id);
    }
    if (path.has(id) || invalid.has(id)) {
      for (const member of path) invalid.add(member);
    } else {
      for (const member of path) roots.set(member,roots.get(id)??id);
    }
  }
  return roots;
}

// The graph is present on the original. Start with the gallery's compact
// presence projection, then let the detail reader prove both ends. Neither
// filenames nor proximity in the embedding index can establish ancestry.
// `known` keeps each picture's last answer with a digest of the files and models
// it was read from, so one new picture does not read every saved graph again.
async function inferredParents({db,library,localFilenameAnswersFor,live},excluded,tests,signal,known) {
  const parents=new Map();
  if (!library?.getModel) return parents;
  const scope=pairingScope(excluded);
  const ids=db.prepare(`SELECT i.id,i.signature FROM gallery_presence p
    CROSS JOIN images i ON i.id=p.image_id CROSS JOIN sources s ON s.id=i.source_id
    CROSS JOIN gallery_relation_documents d ON d.image_id=i.id
    WHERE p.has_prompt_graph=1
      AND p.image_id IN (SELECT image_id FROM gallery_model_relations WHERE confidence IN ('exact','resource'))
      AND ${scope.sql}`)
    .all(...scope.args);
  const fetch=db.prepare('SELECT metadata FROM images WHERE id=? AND signature=?');
  const reader=imageModelReader({getModel:id=>library.getModel(id),localFilenameAnswersFor,matchesCatalog:galleryModelCheck(db)});
  const states=new Map(),state=model=>{
    if (!states.has(model)) states.set(model,receiptKey(reader.read(model)??null));
    return states.get(model);
  };
  let start=performance.now();
  for (const {id,signature} of ids) {
    if (performance.now()-start>=12) {
      await yieldTurn();
      start=performance.now();
    }
    signal?.throwIfAborted();
    if (live.closed) break;
    if (tests.has(revisionKey(id,signature))) continue;
    try {
      const read=()=>generationArchive(decodeGalleryMetadata(fetch.get(id,signature)?.metadata));
      let last=known.get(id),archive;
      if (last?.signature!==signature) {
        archive=read();
        known.set(id,last={signature,seed:archiveSeed(archive)});
      }
      if (last.seed===null) continue;
      const rows=seedShortlist(db,excluded,last.seed),files=receiptKey(rows);
      if (last.files!==files || last.models.some(([model,was])=>state(model)!==was)) {
        const used=new Set();
        const noting={...reader,resolve(relation){for(const {id:model} of relation.candidates||[])used.add(model);return reader.resolve(relation);}};
        const pair=productionCandidate({db,id,signature,archive:archive??read(),reader:noting,excluded,tests,rows});
        last.child=pair?.info.role==='original' ? pair.info.peer : undefined;
        last.models=[...used].map(model=>[model,state(model)]);
        last.files=files;
      }
      if (last.child) parents.set(last.child,id);
    } catch {
      // A damaged optional archive must not suppress an independent work.
    }
  }
  return parents;
}

// A snapshot is scoped to this gallery, current visibility and test list.
// Cache IDs only, never graphs, prompts, model data or image buffers.
export function createImageGroups(context) {
  const {db,live}=context;
  // Reuse gallery revisions so progress writes do not force a graph scan.
  // Readers without the live gallery's triggers use the conservative fallback.
  const characters=db.prepare('SELECT awiw_gallery_character_ids() AS ids');
  const revision=context.revision??(()=>{
    const changes=db.prepare('SELECT total_changes() AS n'),external=db.prepare('PRAGMA data_version');
    return ()=>[changes.get().n,external.get().data_version];
  })();
  const post=db.prepare('SELECT image_id,signature FROM gallery_image_postprocessing');
  let generation=0,cached,pending,known=new Map(),knownFor;
  function stamp(excluded,tests) {
    return JSON.stringify([revision(),characters.get().ids,post.all(),[...excluded],[...tests]]);
  }
  async function read({excluded,tests,signal,selectEdits}) {
    signal?.throwIfAborted();
    if (live.closed) return;
    const key=stamp(excluded,tests);
    // Read incoming edges, including earlier edits beyond the four previews
    // shown by the detail panel. Verify normalized source bytes per request.
    const edits=db.prepare(`SELECT p.image_id,p.signature FROM gallery_image_postprocessing p
      JOIN images i ON i.id=p.image_id AND i.signature=p.signature WHERE p.provenance<>''`).all();
    let editLinks;
    const links=new Map(),digests=new Map(),changes=new Map();
    const receipt=db.prepare('SELECT image_id,signature,provenance FROM gallery_image_postprocessing WHERE image_id=? AND signature=?');
    if(selectEdits){
      const signatures=new Map(edits.map(row=>[row.image_id,row.signature]));
      editLinks=selectEdits(id=>{
        const signature=signatures.get(id);
        if(!signature||excluded.has(id)||tests.has(revisionKey(id,signature)))return;
        const row=receipt.get(id,signature);
        if(row)try{return JSON.parse(row.provenance);}catch{ /* Skip an unreadable branch. */ }
      });
    }
    for (const {image_id:id,signature} of edits) {
      signal?.throwIfAborted();
      if (live.closed) return;
      if (editLinks&&!editLinks.has(id) || excluded.has(id) || tests.has(revisionKey(id,signature))) continue;
      const item=receipt.get(id,signature);
      if (!item) continue;
      const [link]=await recordedEdits({...context,id,signature,receipts:[item],digests,verifyOutput:true,excluded,tests,signal});
      if (link?.role==='processed' && (!editLinks||editLinks.get(id)===link.peer)) {
        links.set(id,link.peer);
        const info=JSON.parse(item.provenance),adjustments=imageAdjustments(info);
        changes.set(id,{steps:link.steps,adjustments,correction:adjustments.length>0 && isReminiqueCorrection(info)});
      }
    }
    // Editor proofs read gallery bytes, not the model catalog. Pin the catalog
    // only when model lookup begins, while checking visibility from the start.
    signal?.throwIfAborted();
    const catalog=generation;
    const current=()=>!live.closed && catalog===generation && key===stamp(excluded,tests);
    if (edits.length && !current()) return;
    // A brief and a recommendation often open together. Join the same scan.
    // If its owner cancels, another reader can still start its own scan.
    // A selection of edits is already a bounded set of saved editor receipts.
    // Do not scan prompt graphs or open unrelated originals for those reads.
    let parents=editLinks?new Map():cached?.key===key ? cached.parents : null;
    while (!parents) {
      if (pending?.key!==key) {
        // Another set of hidden or test files answers differently.
        const scope=receiptKey([[...excluded],[...tests]]);
        if (knownFor!==scope) { known=new Map(); knownFor=scope; }
        pending={key,signal,task:inferredParents(context,excluded,tests,signal,known)};
      }
      const scan=pending;
      try { parents=await scan.task; }
      catch (error) { if (!scan.signal?.aborted) throw error; }
      finally { if (pending===scan) pending=undefined; }
      signal?.throwIfAborted();
      if (!current()) return;
      if (parents) cached={key,parents};
    }
    // Verified edit receipts take precedence over inferred parents.
    for (const [child,parent] of parents) if (!links.has(child)) links.set(child,parent);
    const roots=creationRoots(links);
    const snapshot=()=>current()?roots:undefined;
    // Only the local decision reader needs the individual verified edges.
    // Do not copy filenames, design states, prompts or pixels into memory.
    snapshot.lineage=()=>{
      if (!current() || !roots.size) return;
      // A root with an incoming receipt is an intermediate whose source
      // could not be verified. Keep its local group, never confirm a
      // truncated path while the original is still being indexed.
      const processed=new Set(edits.map(row=>row.image_id));
      const complete=new Map([...roots].filter(([,root])=>!processed.has(root)));
      if(!complete.size)return;
      const ids=new Set([...complete.keys(),...complete.values()]);
      const versions=new Map(db.prepare('SELECT id,signature,favorite,width,height FROM images WHERE id IN (SELECT value FROM json_each(?))')
        .all(JSON.stringify([...ids])).map(row=>[row.id,row]));
      if (versions.size===ids.size && current()) return {roots:complete,parents:links,changes,versions};
    };
    return snapshot;
  }
  // An answer about a file name is kept outside the files and models: only that reads everything anew.
  return {read,invalidate({answers=false}={}){generation++;cached=pending=undefined;if(answers)known=new Map();}};
}
