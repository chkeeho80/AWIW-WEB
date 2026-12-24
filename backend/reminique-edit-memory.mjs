import { inTransaction } from './app-database.mjs';
import { receiptKey } from './reminique-keys.mjs';
import { revisionKey, savedTimeLookup } from './reminique-evidence.mjs';
import { localDay } from '../shared/local-day.js';
import { adjustmentGrade } from './reminique-style.mjs';
import { direction, editDirections } from './reminique-patterns.mjs';
import { randomUUID } from 'node:crypto';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});

// A recommendation follows only editor receipts verified by the gallery.
// An inferred peer may group pictures, but cannot transfer a measurement.
// Only a confirmed final can extend the path beyond the requested version.
export function imageEditPath(memory,id){
  const {tree,works,pathTo,stamp}=memory||{};
  if(!tree?.versions.has(id))return;
  const root=tree.roots.get(id)??id,work=works.get(root);
  const path=pathTo(id);
  const recorded=key=>key===root||tree.changes.has(key);
  if(!path.every(recorded))return;
  const selected=work.final&&work.path.includes(id)&&work.path.every(recorded);
  const route=selected?work.path:path;
  return {root,path,stamp:stamp(path),route,final:selected?work.final:undefined,confirmedAt:selected?work.at:undefined};
}

// The measured orientation is narrower than the composition or framing.
// Never infer an unchanged setting across a missing intermediate version.
export function editShape(tree,route,original){
  const shapes=route.map(id=>{
    const {width,height}=tree.versions.get(id);
    return direction(width,height);
  });
  if(!original||shapes[0]!==original||shapes.some(v=>!v))return;
  const value=shapes.at(-1);
  const state=value!==original?'changed':shapes.every(v=>v===original)?'retained':'restored';
  return {state,value};
}

// The gallery owns ancestry. Only a confirmed local decision is stored here.
// Rebuild picks and references from their current owners so withdrawn evidence
// cannot silently become a permanent choice.
export function createEditMemory(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_image_finals(
    root TEXT PRIMARY KEY,asset TEXT NOT NULL,path TEXT NOT NULL,stamp TEXT NOT NULL,
    at TEXT NOT NULL,token TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS memory_image_past_finals(
      seq INTEGER PRIMARY KEY,root TEXT NOT NULL,asset TEXT NOT NULL,path TEXT NOT NULL,
      stamp TEXT NOT NULL,at TEXT NOT NULL,replaced TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS memory_final_by_root ON memory_image_past_finals(root,seq);
    CREATE TRIGGER IF NOT EXISTS memory_forget_past_final AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_image_past_finals WHERE NEW.asset IN (SELECT value FROM json_each(memory_image_past_finals.path));
    END;
    CREATE TRIGGER IF NOT EXISTS memory_forget_image_final AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_image_finals WHERE NEW.asset IN (SELECT value FROM json_each(memory_image_finals.path));
    END;`);
  const all=db.prepare('SELECT root,asset,stamp,at,token FROM memory_image_finals');
  const put=db.prepare('INSERT OR REPLACE INTO memory_image_finals VALUES(?,?,?,?,?,?)');
  const remove=db.prepare('DELETE FROM memory_image_finals WHERE root=?');

  // Old installations already have the current row. Move it to history only
  // when the user replaces a still-verifiable choice, never on a gallery scan.
  const current=db.prepare('SELECT token FROM memory_image_finals WHERE root=?');
  const archive=db.prepare(`INSERT INTO memory_image_past_finals(root,asset,path,stamp,at,replaced)
    SELECT root,asset,path,stamp,at,? FROM memory_image_finals WHERE root=?`);
  const forget=db.prepare('DELETE FROM memory_image_past_finals WHERE root=?');
  const past=db.prepare(`SELECT seq,root,asset,stamp,at,replaced FROM memory_image_past_finals
    WHERE root=? AND seq<? ORDER BY seq DESC`);

  function versionChecks({roots,parents,versions}){
    function pathTo(id) {
      const path=[id];
      while (roots.has(id)) {
        id=parents.get(id);
        path.push(id);
      }
      return path.reverse();
    }
    const stamp=path=>receiptKey(path.map(id=>[id,versions.get(id).signature]));
    const valid=row=>versions.has(row.asset) && (roots.get(row.asset)??row.asset)===row.root &&
      stamp(pathTo(row.asset))===row.stamp;
    return {pathTo,stamp,valid};
  }

  // Limit history to exact versions directly linked in this work. Loading
  // the gallery graph is only necessary if a matching confirmation exists.
  const confirmed=db.prepare(`SELECT asset,root,stamp,at,1 AS active,0 AS seq FROM memory_image_finals
    WHERE asset IN (SELECT value FROM json_each($ids)) AND at<$until
    UNION ALL SELECT asset,root,stamp,at,0 AS active,seq FROM memory_image_past_finals
    WHERE $history AND asset IN (SELECT value FROM json_each($ids)) AND at<$until ORDER BY at DESC,active DESC,seq DESC`);
  async function selections({links,until,currentOnly=false},snapshot,allowed){
    const ids=JSON.stringify([...links.keys()]);
    const candidates=()=>confirmed.iterate({ids,history:Number(!currentOnly),until:new Date(until).toISOString()});
    // For a recommendation, check all candidate episodes against one
    // live gallery snapshot. Archived picks remain available to history.
    const matching=row=>{
      const link=links.get(row.asset),at=Date.parse(row.at);
      if(currentOnly)return link.filter(item=>item.at<=at&&at<item.until);
      return link.at<=at?[link]:[];
    };
    let found=false;
    for(const row of candidates())if(matching(row).length){found=true;break;}
    if(!found)return [];
    const tree=(await snapshot())?.lineage?.();
    if(!tree)return [];
    const {valid,pathTo}=versionChecks(tree),result=[];
    for(const row of candidates()){
      const matches=matching(row);
      if(!matches.length||!valid(row))continue;
      const path=pathTo(row.asset);
      if(!allowed(path))continue;
      if(currentOnly){
        for(const item of matches)result.push(item.solution);
        continue;
      }
      const [link]=matches;
      result.push({at:Date.parse(row.at),linkedAt:link.at,role:link.now,depth:path.length-1});
      if(result.length===2)break;
    }
    return result;
  }

  function resolve(snapshot,picks,referenced,partial=false) {
    const tree=snapshot?.lineage?.();
    if (!tree) return;
    const {roots,versions}=tree;
    const works=new Map();
    for (const [id,version] of versions) {
      const root=roots.get(id)??id;
      if (!works.has(root)) works.set(root,{root,members:[],picked:new Set(),reused:new Set()});
      const work=works.get(root);
      work.members.push(id);
      const chosen=picks instanceof Set ? picks.has(id) : picks?.get(id)?.has(receiptKey(version.signature));
      if (chosen) work.picked.add(id);
    }
    for (const id of referenced||[]) {
      const work=works.get(roots.get(id)??id);
      if (work) work.reused.add(id);
    }
    const {pathTo,stamp,valid}=versionChecks(tree);
    for (const row of all.iterate()) {
      const work=works.get(row.root);
      if (!work) continue;
      work.token=row.token;
      if (!valid(row)) continue;
      work.final=row.asset;
      work.at=row.at;
    }
    for (const work of works.values()) {
      const {picked,reused,final}=work;
      const both=[...picked].filter(id=>reused.has(id));
      if (final) {
        work.state='confirmed';
        work.chosen=final;
      } else if (partial) work.state='incomplete';
      else if (both.length===1) {
        work.state='supported';
        work.chosen=both[0];
      } else if (picked.size===1 && !reused.size) {
        work.state='picked';
        work.chosen=[...picked][0];
      } else if (!picked.size && reused.size===1) work.state='reused';
      else work.state=picked.size||reused.size ? 'mixed':'open';
      if (work.chosen) work.path=pathTo(work.chosen);
    }
    return {tree,works,pathTo,stamp,valid};
  }

  // Bind confirmation to the displayed version, its entire path and the
  // previous decision. A different tab cannot replace a newer decision.
  function review(memory,id,action,token,before=Number.MAX_SAFE_INTEGER) {
    const {tree,works,pathTo,stamp,valid}=memory||{};
    const work=works?.get(tree.roots.get(id)??id);
    if (!work || !tree.versions.has(id)) throw fail(409,'Edit history is unavailable.');
    const path=pathTo(id);
    const version=()=>receiptKey([stamp(path),work.token,work.final]);
    if (action!=='read') {
      if (token!==version()) throw fail(409,'Review the current version again.');
      return inTransaction(db,()=>{
        if (current.get(work.root)?.token!==work.token) throw fail(409,'The final version changed.');
        if (action==='clear' && work.final===id) {
          remove.run(work.root);
          forget.run(work.root);
        } else if (action==='confirm' && work.final!==id) {
          const at=new Date().toISOString();
          if (work.final) archive.run(at,work.root);
          put.run(work.root,id,JSON.stringify(path),stamp(path),at,randomUUID());
        } else throw fail(409,'The final version changed.');
        return {updated:true};
      });
    }
    // Only the local review for this work reads the archive. It never
    // contributes a second vote or promotes an older selection.
    const previous=[];
    let cursor,next;
    for (const row of past.iterate(work.root,before)) {
      if (!valid(row)) continue;
      if (previous.length===12) { next=cursor; break; }
      previous.push({id:row.asset,confirmedAt:row.at,replacedAt:row.replaced});
      cursor=row.seq;
    }
    const {changes,versions}=tree;
    const summary=new Map(),steps=[];
    const versionInfo=key=>{
      const change=changes.get(key);
      return {id:key,picked:work.picked.has(key),reused:work.reused.has(key),favorite:!!versions.get(key).favorite,
        inferred:key!==work.root&&!change,correction:!!change?.correction,steps:change?.steps||[],adjustments:change?.adjustments||[]};
    };
    for (const key of work.members) {
      const change=changes.get(key);
      if (!change) continue;
      const fields=new Set(change.steps.filter(s=>!['photo','adjust','edit'].includes(s)));
      for (const {key:field} of change.adjustments) fields.add(field);
      for (const field of fields) summary.set(field,(summary.get(field)||0)+1);
    }
    const route=work.path??path;
    for (const key of route.slice(-12)) steps.push(versionInfo(key));
    return {state:work.state,confirmedAt:work.at,chosen:work.chosen,previous,next,total:work.members.length,
      current:versionInfo(id),token:version(),steps,depth:route.length,
      evidence:work.members.filter(key=>work.picked.has(key)||work.reused.has(key)).slice(0,12).map(versionInfo),
      repeated:[...summary].filter(([,count])=>count>1).map(([field,count])=>({field,count}))};
  }
  // Only inspect the ancestry of a live reference or a confirmed final.
  // Narrow by recorded saves first. The gallery still verifies the files.
  async function directions(scene,now,readPictures,readOriginal){
    const roots=new Map(db.prepare(`SELECT asset,stamp FROM memory_render_samples
      WHERE at>? AND at<=? AND json_extract(data,'$.source')='composer'
        AND json_extract(data,'$.intent.scene')=?
        AND asset NOT IN (SELECT asset FROM memory_omitted)`)
      .all(now-90*86400000,now,scene).map(r=>[r.asset,r.stamp]));
    if(roots.size<3)return [];
    const savedAt=savedTimeLookup(db),dates=new Map();
    const finals=new Map(all.all().filter(r=>roots.has(r.root)).map(r=>[r.root,r.asset]));
    function selectEdits(referenced,read){
      const links=new Map(),originals=new Set(),days=new Set();
      for(const asset of new Set([...referenced,...finals.values()])){
        if(roots.has(asset))continue;
        const path=new Map();
        let id=asset,until=now;
        while(!roots.has(id)&&!path.has(id)){
          const info=read(id);
          if(typeof info?.sourceAssetId!=='string'||['automatic','test'].includes(info.creationSource))break;
          const at=savedAt(id,info);
          if(!(at>now-90*86400000&&at<=until))break;
          dates.set(id,at);
          path.set(id,info.sourceAssetId);
          id=info.sourceAssetId;
          until=at;
        }
        if(!path.size||!roots.has(id))continue;
        originals.add(id);
        for(const [child,parent] of path){
          links.set(child,parent);
          days.add(localDay(dates.get(child)));
        }
      }
      // No pixel reads if even the unverified receipts cannot qualify.
      if(originals.size<3||days.size<3)links.clear();
      return links;
    }
    const state=await readPictures(selectEdits);
    if(state.partial)return [];
    const memory=state.decisions();
    if(!memory)return state.groups?[]:undefined;
    const observations=[];
    for(const [root,work] of memory.works){
      if(roots.get(root)!==revisionKey(root,memory.tree.versions.get(root).signature))continue;
      // Never replace a missing final with an earlier reference. Merely
      // opening the editor or reusing the original proves no adjustment.
      if(finals.get(root)!==work.final)continue;
      const id=work.state==='reused'?[...work.reused][0]:work.chosen;
      if(!id||id===root||(!work.final&&!work.reused.has(id)))continue;
      const path=imageEditPath(memory,id)?.path.slice(1);
      if(!path?.length||!path.every(key=>dates.has(key)))continue;
      const steps=path.map(key=>memory.tree.changes.get(key));
      if(steps.some(step=>step.correction))continue;
      // Rebuild from the live selection. A removed reference or superseded
      // final loses its effect without rewriting the original generation.
      const evidence=readOriginal?.(memory,id);
      if(evidence===false)continue;
      const shape=evidence?.shape;
      if(shape&&(shape.state==='retained'||shape.state==='changed'&&work.final===id)){
        observations.push({topic:'imageShape',value:shape.value,at:dates.get(id)});
      }
      const grade=adjustmentGrade(steps.flatMap(step=>step.adjustments));
      for(const [topic,value] of Object.entries(grade||{})){
        if(!value)continue;
        const last=steps.findLastIndex(step=>adjustmentGrade(step.adjustments)?.[topic]===value);
        observations.push({topic,value,at:dates.get(path[last])});
      }
    }
    return editDirections(observations,now);
  }

  return {resolve,review,selections,directions};
}
