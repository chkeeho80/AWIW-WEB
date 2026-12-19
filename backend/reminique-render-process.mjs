import { renderImprovement, editImprovement } from './reminique-improvement.mjs';
import { runKey } from './reminique-evidence.mjs';

// A saved work establishes order, not a constant goal. A difference between
// consecutive outputs is descriptive only. It never becomes a control or vote.
function comparison(before,after){
  const a=before.info,b=after.info;
  const changed=['recipe','model','seed','steps','cfg','sampler','scheduler','width','height','refined','upscaled']
    .filter(field=>a[field]!==b[field]);
  if(JSON.stringify(a.loras)!==JSON.stringify(b.loras))changed.push('loras');
  let incomplete=false;
  for(const name of ['prompt','negative','other']){
    const key=name+'Key';
    if(!a[key]||!b[key])incomplete=true; // Pre-existing samples have no prompt fingerprints.
    else if(a[key]!==b[key])changed.push(name);
  }
  const difference={};
  for(const [field,value] of Object.entries(b.values)){
    if(Number.isFinite(a.values[field]))difference[field]=+(value-a.values[field]).toFixed(1);
  }
  return {from:before.asset,changed,difference,incomplete};
}

function attempt({asset},state,memory){
  const work=memory?.works.get(asset);
  const versions=(work?.members??[asset]).map(id=>{
    const uses=[...(state.uses?.get(id)?.values()??[])];
    const version={asset:id,editing:uses.some(use=>use.role==='editing'),
      uses:uses.filter(use=>use.role!=='editing')};
    if(id!==asset){
      version.parent=memory.tree.parents.get(id);
      Object.assign(version,memory.tree.changes.get(id)??{inferred:true});
    }
    return version;
  });
  const result={asset,versions,state:work?.state,chosen:work?.chosen};
  const edit=editImprovement(work,memory?.tree);
  if(edit)result.editImprovement=edit;
  return result;
}

// Join on the existing submission digest and the CURRENT work snapshot. No
// second archive of prompts, jobs or decisions to invalidate on forget/undo.
export function renderProcesses(){
  const owners=new Map(),orders=new Map();
  function collect(work,snapshot){
    if(!Array.isArray(snapshot.jobIds))return;
    const order=snapshot.jobIds.map(id=>{
      const env=snapshot.jobEnvironments?.[id];
      if(typeof id!=='string'||typeof env!=='string')return;
      const run=runKey(env,id);
      if(run)owners.set(run,owners.has(run)?null:work);
      return run;
    });
    orders.set(work,order);
  }

  function neighbors(run,limit){
    const order=orders.get(owners.get(run));
    if(!order)return [];
    const start=Math.max(0,Math.min(order.length-limit,order.indexOf(run)-Math.floor(limit/2)));
    return order.slice(start,start+limit).filter(id=>owners.get(id)&&id!==run);
  }

  function connect(rows,state,memory){
    if(state.partial)return [];
    const available=new Map(),groups=new Set();
    for(const row of rows){
      const work=owners.get(row.run);
      if(!work||row.info.source!=='composer')continue;
      available.set(row.run,row);
      groups.add(work);
    }
    const processes=[];
    for(const work of groups){
      const attempts=[];
      let previous,last,partial=false;
      for(const run of orders.get(work)){
        const row=available.get(run);
        if(!row){
          last=undefined;
          partial=true;
          continue;
        }
        const next=attempt(row,state,memory);
        previous=last;
        last=row;
        if(previous)next.comparison=comparison(previous,row);
        attempts.push(next);
      }
      const improvement=renderImprovement(previous,last,attempts.at(-1)?.comparison,partial);
      processes.push({work,partial,attempts,improvement});
    }
    return processes;
  }
  return {collect,neighbors,connect};
}
