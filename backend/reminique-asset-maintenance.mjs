import { cpus, freemem } from 'node:os';
import { cpuCounters, cpuUsagePercent } from './comfy-resources.mjs';
import { wemmMemoryLow } from './reminique-wemm-session.mjs';

export const analysisBatchSize=4;

// Sample the rest interval only. Otherwise WeMM's own CPU time can cause
// the next batch to slow down and the following batch to speed up again.
export function analysisPacing(available=freemem) {
  let baseline,recovering=false,quietSince=performance.now(),lastActivity=-Infinity;
  function sample() {
    try {return cpuCounters(cpus());} catch {return null;}
  }
  // Reloading the model can consume nearly 4 GiB. Don't let unloading it
  // alone trigger an immediate retry on a machine already short of memory.
  function memoryLow(free=available()) {
    recovering=wemmMemoryLow(()=>free) || (recovering && free<10*1024**3);
    return recovering;
  }
  return {
    memoryLow,
    resting() {baseline=sample();},
    activity() {lastActivity=quietSince=performance.now();},
    next() {
      const now=performance.now(),load=cpuUsagePercent(baseline,sample()),free=available();
      if (load===null || load>=20 || free<10*1024**3) quietSince=now;
      if (memoryLow(free) || load>=80) return {size:0,delay:30000};
      if (now-lastActivity<60000 || load===null || load>=50 || free<8*1024**3)
        return {size:1,delay:12000};
      if (now-quietSince<300000) return {size:2,delay:6000};
      return {size:analysisBatchSize,delay:500};
    }
  };
}

// Walk only assets the user previously indexed, in key order. A temporarily
// missing file still has its Gallery row. Only an authoritative row removal
// (or explicit exclusion) removes the corresponding search record.
export const eligibleImage = `i.availability='available' AND s.status='ready' AND i.size BETWEEN 1 AND 67108864
    AND i.format IN ('png','jpeg','jpg','webp','avif') AND allowed(i.id)`;
// Select one representative per asset. Prefer the requested model, otherwise
// schedule the missing analysis without consuming the previous model's vector.
const preferred=`e.model=coalesce((SELECT x.model FROM embedding x
  WHERE x.asset=e.asset AND x.model=?),(SELECT min(x.model) FROM embedding x WHERE x.asset=e.asset))`;
const saved=` FROM embedding e LEFT JOIN catalog.images i ON i.id=e.asset
  LEFT JOIN catalog.sources s ON i.source_id=s.id`;
const changed='(e.revision<>i.signature OR e.model<>?)';
const needsUpdate=`(e.vector IS NULL AND e.retry=0 OR e.vector IS NOT NULL AND ${changed})`;

export function refreshCounts(reader,model) {
  return reader.prepare(`SELECT count(*) FILTER (WHERE ${eligibleImage} AND ${needsUpdate}) AS pending,
    count(*) FILTER (WHERE NOT (${eligibleImage})) AS unavailable
    ${saved} WHERE ${preferred} AND allowed(e.asset) AND (e.vector IS NOT NULL OR e.retry=0)`).get(model,model);
}

export function maintenancePage(reader,writer,model,after,limit,waiting) {
  const page=reader.prepare(`SELECT e.asset AS id,e.managed,i.signature,i.id IS NULL OR NOT allowed(e.asset) AS removed,
    (${eligibleImage} AND e.model=? AND e.revision<>i.signature) AS changed,(${eligibleImage} AND ${needsUpdate}) AS pending
    ${saved} WHERE e.asset>? AND ${preferred} ORDER BY e.asset LIMIT 256`).all(model,model,after,model);
  const rows=[],drop=[],reset=[];
  let last=after;
  for (const row of page) {
    last=row.id;
    if (row.removed) drop.push(row.id);
    else {
      if (row.changed) reset.push(row);
      if (row.pending && limit && !waiting(row)) rows.push(row);
      if (rows.length && rows.length===limit) break;
    }
  }
  // No await between the read above and this transaction. Null with no
  // retry deadline marks a previously successful analysis waiting for refresh.
  if (drop.length || reset.length) {
    const remove=writer.prepare('DELETE FROM embedding WHERE asset=?');
    const invalidate=writer.prepare(`UPDATE embedding SET revision=?,vector=NULL,retry=0 WHERE model=? AND asset=?
      AND (vector IS NOT NULL OR retry=0)`);
    writer.exec('BEGIN');
    try {
      for (const id of drop) remove.run(id);
      for (const row of reset) invalidate.run(row.signature,model,row.id);
      writer.exec('COMMIT');
    } catch (error) {writer.exec('ROLLBACK');throw error;}
  }
  const more=page.length===256 || (page.length>0 && last!==page.at(-1).id);
  return {rows,next:more?last:''};
}
