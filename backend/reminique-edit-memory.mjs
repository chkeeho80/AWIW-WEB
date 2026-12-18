import { randomUUID } from 'node:crypto';
import { receiptKey } from './reminique-creation.mjs';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});

// The gallery owns ancestry. Only a confirmed local decision is stored here.
// Rebuild picks and references from their current owners so withdrawn evidence
// cannot silently become a permanent choice.
export function createEditMemory(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_image_finals(
    root TEXT PRIMARY KEY,asset TEXT NOT NULL,path TEXT NOT NULL,stamp TEXT NOT NULL,
    at TEXT NOT NULL,token TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS memory_forget_image_final AFTER INSERT ON excluded BEGIN
      DELETE FROM memory_image_finals WHERE NEW.asset IN (SELECT value FROM json_each(memory_image_finals.path));
    END;`);
  const all=db.prepare('SELECT root,asset,stamp,at,token FROM memory_image_finals');
  const put=db.prepare('INSERT OR REPLACE INTO memory_image_finals VALUES(?,?,?,?,?,?)');
  const remove=db.prepare('DELETE FROM memory_image_finals WHERE root=?');

  function resolve(snapshot,picks,catalog,partial=false) {
    const tree=snapshot?.lineage?.();
    if (!tree) return;
    const {roots,parents,versions,changes}=tree;
    const works=new Map();
    for (const [id,version] of versions) {
      const root=roots.get(id)??id;
      if (!works.has(root)) works.set(root,{root,members:[],picked:new Set(),reused:new Set()});
      const work=works.get(root);
      work.members.push(id);
      const chosen=picks instanceof Set ? picks.has(id) : picks?.get(id)?.has(receiptKey(version.signature));
      if (chosen) work.picked.add(id);
    }
    for (const {members,kind} of catalog?.values()||[]) {
      if (kind==='imageEdit') continue;
      for (const [id,roles] of members) {
        if (!roles.has('reference') && !roles.has('input')) continue;
        const work=works.get(roots.get(id)??id);
        if (work) work.reused.add(id);
      }
    }
    function pathTo(id) {
      const path=[id];
      while (roots.has(id)) {
        id=parents.get(id);
        path.push(id);
      }
      return path.reverse();
    }
    const stamp=path=>receiptKey(path.map(id=>[id,versions.get(id).signature]));
    for (const row of all.iterate()) {
      const work=works.get(row.root);
      if (!work) continue;
      work.token=row.token;
      if (!versions.has(row.asset) || (roots.get(row.asset)??row.asset)!==row.root ||
          stamp(pathTo(row.asset))!==row.stamp) continue;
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
    return {tree,works,pathTo,stamp};
  }

  // Bind confirmation to the displayed version, its entire path and the
  // previous decision. A different tab cannot replace a newer decision.
  function review(memory,id,action,token) {
    const {tree,works,pathTo,stamp}=memory||{};
    const work=works?.get(tree.roots.get(id)??id);
    if (!work || !tree.versions.has(id)) throw fail(409,'Edit history is unavailable.');
    const path=pathTo(id);
    const version=()=>receiptKey([stamp(path),work.token,work.final]);
    if (action!=='read') {
      if (token!==version()) throw fail(409,'Review the current version again.');
      if (action==='clear' && work.final===id) remove.run(work.root);
      else if (action==='confirm' && work.final!==id) {
        put.run(work.root,id,JSON.stringify(path),stamp(path),new Date().toISOString(),randomUUID());
      } else throw fail(409,'The final version changed.');
      return {updated:true};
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
    return {state:work.state,confirmedAt:work.at,chosen:work.chosen,total:work.members.length,
      current:versionInfo(id),token:version(),steps,depth:route.length,
      evidence:work.members.filter(key=>work.picked.has(key)||work.reused.has(key)).slice(0,12).map(versionInfo),
      repeated:[...summary].filter(([,count])=>count>1).map(([field,count])=>({field,count}))};
  }
  return {resolve,review};
}
