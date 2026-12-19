import { localDay } from '../shared/local-day.js';
import { roleTerms } from '../shared/reminique-work-activity.js';
import { allowsWorkSignal } from './reminique-signals.mjs';

// Only field names from this list can be journaled. Job list maintenance
// still produces the original history event but isn't evidence of editing.
export const trackedFields={
  image:['draft','editor','materials','remix','jobIds'],
  music:['draft','engineDrafts','materials','sound','jobIds'],
  motion:['draft','base','ref','look','refLook','jobIds'],
  voice:['draft','textSource','referenceChoice','transcript','transcripts','jobIds'],
  video:['timeline','clips','audioTrack'],canvas:['wires'],edit:['settings'],
};
const shareable=value=>value&&value.split(',').every(role=>Object.hasOwn(roleTerms,role)&&
  !['candidate','draft','earlier','job'].includes(role));

function edit(row,kind){
  if(row.action==='renamed')return {action:'renamed'};
  if(kind==='character'&&['hair','appearance'].includes(row.action))return {action:row.action};
  if(row.action!=='edited')return;
  if(!row.now)return {action:'edited'}; // Earlier journal, no known field.
  const changed=row.now.split(',');
  const now=trackedFields[kind]?.filter(field=>field!=='jobIds'&&changed.includes(field)).join(',');
  if(now)return {action:'edited',now};
}

// Bounded by the owner/seq index. Check both ends of a link change against
// the current work and Library. Never infer a replacement from two timestamps.
export function recentChanges(db,work,members,resolve,omitted,range){
  if(omitted.has('medium')||!allowsWorkSignal(work.kind,omitted)||
    (omitted.has('sound')&&['voice','music','edit','canvas'].includes(work.kind)))return [];
  const rows=db.prepare(`SELECT at,action,asset,was,now FROM memory_events
    WHERE owner=? ORDER BY seq DESC LIMIT 96`).all('w:'+work.key);
  if(!rows.length)return [];
  const ids=new Set([...members.keys(),...rows.map(row=>row.asset).filter(Boolean)]);
  const eligible=db.prepare(`SELECT value FROM json_each(?)
    WHERE value NOT IN (SELECT asset FROM excluded) AND value NOT IN (SELECT asset FROM memory_omitted)`)
    .all(JSON.stringify([...ids])).map(row=>row.value);
  const visible=eligible.length?resolve(eligible):new Map();
  if(members.size&&!eligible.some(id=>members.has(id)&&visible.has(id)))return [];
  const seen=new Set(),changes=new Map();
  for(const row of rows){
    const {action,asset,was,now}=row;
    if(action==='created'||action==='restored')break;
    let item;
    if(!asset)item=edit(row,work.kind);
    else if(['added','removed','role'].includes(action)){
      if(seen.has(asset)||!visible.has(asset))continue;
      seen.add(asset);
      if(action==='removed'){
        if(!members.has(asset)&&shareable(was))item={action,was};
      }else if(shareable(now)&&members.has(asset)&&[...members.get(asset)].sort().join(',')===now){
        if(action==='added')item={action,now};
        else if(shareable(was))item={action,was,now};
      }
    }
    // Keep only the newest example of each change. A burst of autosaves
    // shouldn't crowd distinct edits out of the short handoff.
    if(!item)continue;
    if(range){
      const at=Date.parse(row.at);
      if(!(at>=range.since&&at<range.until))continue;
      // Preserve separate days in a history request. Do not expose timestamps,
      // asset ids or field values in the ordinary continuation path.
      const key=localDay(at)+JSON.stringify(item);
      if(!changes.has(key))changes.set(key,{...item,at});
    }else changes.set(JSON.stringify(item),item);
    if(changes.size===(range?16:4))break;
  }
  return [...changes.values()].reverse();
}
