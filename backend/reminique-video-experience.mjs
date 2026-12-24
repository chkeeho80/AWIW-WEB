import { receiptKey } from './reminique-keys.mjs';
import { savedTimeLookup } from './reminique-evidence.mjs';
import { registeredMediaRevision } from './comfy-video-asset-resolver.mjs';
import { creationRoots } from './reminique-creation-groups.mjs';
import { inputUse } from './reminique-references.mjs';
import { savedGrade } from './reminique-style.mjs';
import { direction } from './reminique-patterns.mjs';

function changes(info,blocked) {
  const {canvas,trim,audio,upscale}=info.settings||{};
  const fields={...savedGrade('video',info)};
  if (!blocked.has('pickedVideo')) fields.direction=direction(canvas?.width,canvas?.height);
  if (upscale?.enabled===true && ['2x','4k'].includes(upscale.target)) fields.upscale=upscale.target;
  if (trim?.start>0 || trim?.end>0) fields.duration='trimmed';
  if (audio?.muted===true) fields.sound='muted';
  return Object.fromEntries(Object.entries(fields).filter(([topic,value])=>value&&!blocked.has(topic)));
}

// The gallery can describe older edits even without a memory event.
// Only a matching journal entry can attest to a save or an explicit pick.
export function videoEvidence(db,records,sources,lookup,started) {
  const saved=savedTimeLookup(db);
  const omitted=new Set(db.prepare('SELECT asset FROM memory_omitted').all().map(r=>r.asset));
  const previews=new Set(sources.filter(s=>s.kind==='preview'||s.kind==='attachment')
    .map(s=>JSON.stringify(['t:'+s.owner,s.anchor,s.asset])));
  const picks=db.prepare("SELECT owner,anchor,was,at FROM memory_events WHERE asset=? AND action='picked' ORDER BY seq DESC");
  const times=new Map();
  function savedAt(asset) {
    const info=records.get(asset);
    if (info && !times.has(asset)) {
      const time=saved(asset,info);
      times.set(asset,Number.isFinite(time)?new Date(time).toISOString():undefined);
    }
    return times.get(asset);
  }
  function allowed(asset) {
    if (omitted.has(asset)) return false;
    const info=records.get(asset);
    return !started || !info || Date.parse(info.createdAt)<Date.parse(started) || !!savedAt(asset);
  }
  function picked(asset) {
    const rows=picks.all(asset).filter(r=>previews.has(JSON.stringify([r.owner,r.anchor,asset])));
    if (!rows.length) return;
    const current=lookup(asset);
    if (current?.availability==='available' && current.signature)
      return rows.find(r=>r.was===receiptKey(current.signature))?.at;
  }
  return {allowed,savedAt,picked};
}

// A family shares an original. A montage or a new render using that family
// is a separate output, even when the same clip appears in every cut.
export function videoExperience(id,graph,records,lookup,blocked,evidence) {
  const visible=asset=>graph.assets.get(asset)?.media==='video' && (!evidence || evidence.allowed(asset));
  if (!visible(id) || blocked.has('medium')) return;
  const edits=new Map([...records].filter(([,info])=>info.kind==='video-edit'));
  const parents=new Map(),children=new Map();
  for (const [child,info] of edits) {
    const parent=info.source?.assetId;
    if (!visible(child)||!visible(parent)||!info.source.originalRevision) continue;
    parents.set(child,parent);
    append(children,parent,child);
  }
  const roots=creationRoots(parents);
  function root(asset) {
    const first=roots.get(asset)??asset;
    if (!edits.has(first)) return first;
  }
  // Resolve registered paths only for the requested family and its exports.
  // An unverified parent cuts off its entire branch, including later edits.
  const verified=new Set(),steps=[];
  function verify(asset) {
    const first=root(asset);
    if (!first) return false;
    if (!verified.has(first)) {
      const pending=new Set([first]);
      for (const parent of pending) {
        verified.add(parent);
        if (!children.has(parent)) continue;
        let current;
        try { current=lookup(parent); }
        catch(error) { if (![404,409].includes(error.statusCode)) throw error; }
        if (current?.id!==parent || current.availability!=='available' || !current.path || !current.signature) continue;
        const revision=registeredMediaRevision(current);
        for (const child of children.get(parent)) {
          const info=edits.get(child);
          if (info.source.originalRevision!==revision) continue;
          pending.add(child);
          const savedAt=evidence?.savedAt(child);
          steps.push({asset:child,parent,changes:changes(info,blocked),...(savedAt?{savedAt}:{})});
        }
      }
    }
    return verified.has(asset);
  }
  if (!verify(id)) return;
  const original=root(id);
  const incoming=new Map(),outgoing=new Map(),uses=[],finals=[];
  function append(index,key,edge) {
    if (!index.has(key)) index.set(key,[]);
    index.get(key).push(edge);
  }
  for (const {asset,owner,anchor,at} of graph.links) {
    if (!visible(asset)) continue;
    const work=graph.summaries.get(owner);
    const roles=anchor.split(',');
    if (!work.receipt) {
      if (work.kind==='director' && roles.includes('final')) finals.push({asset,owner,at});
      if (inputUse(work.kind,'added','',anchor)) uses.push({asset,owner,roles,at});
      continue;
    }
    const output=work.cover.id;
    if (!visible(output) || output===asset) continue;
    if (!['assembly','musicVideo','filmSave','videoSave','motionSave'].includes(work.kind)) continue;
    const from=root(asset),to=root(output);
    if (!from || !to || from===to) continue;
    const edge={asset,output,kind:work.kind,roles,at};
    if (work.kind==='filmSave') edge.archive=true;
    const cuts=graph.order.get(owner)?.get(asset);
    if (cuts) edge.cuts=cuts.map(c=>c.position).sort((a,b)=>a-b);
    append(incoming,to,edge);
    append(outgoing,from,edge);
  }
  // Walk each direction separately. Do not cross into another clip's
  // unrelated projects just because both were used in the same export.
  const families=new Set([original]),outputs=new Set();
  function walk(index,field) {
    const pending=new Set([original]);
    for (const family of pending) {
      for (const edge of index.get(family)||[]) {
        if (!verify(edge.asset)||!verify(edge.output)) continue;
        const savedAt=evidence?.savedAt(edge.output);
        if (savedAt) edge.savedAt=savedAt;
        outputs.add(edge);
        if (edge.archive) continue;
        const next=root(edge[field]);
        families.add(next);
        pending.add(next);
      }
    }
  }
  walk(incoming,'asset');
  walk(outgoing,'output');
  const related=row=>families.has(root(row.asset)) && verified.has(row.asset);
  const selections=[];
  if (evidence && !blocked.has('pickedVideo')) for (const asset of verified) {
    if (!families.has(root(asset))) continue;
    const at=evidence.picked(asset);
    if (at) selections.push({asset,at});
  }
  const trail={original,selections,edits:steps.filter(related),uses:uses.filter(related),outputs:[...outputs],finals:finals.filter(related)};
  if (selections.length||trail.edits.length||trail.uses.length||trail.outputs.length||trail.finals.length) return trail;
}
