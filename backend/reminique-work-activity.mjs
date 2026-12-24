import { localDay } from '../shared/local-day.js';
import { cardReader } from './reminique-canvas-activity.mjs';
import { roleTerms } from '../shared/reminique-work-activity.js';
import { linkRoles } from './reminique-references.mjs';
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

function edit(row,kind,card){
  if(row.action==='renamed')return {action:'renamed'};
  if(kind==='character'&&['hair','appearance'].includes(row.action))return {action:row.action};
  if(row.action!=='edited'&&row.action!=='canvasResult')return;
  if(kind==='canvas'&&row.anchor)return card(row);
  if(!row.now)return {action:'edited'}; // Earlier journal, no known field.
  const changed=row.now.split(',');
  const now=trackedFields[kind]?.filter(field=>field!=='jobIds'&&changed.includes(field)).join(',');
  if(now)return {action:'edited',now};
}

// Even outside the requested dates, a creation or restore ends the history
// of this instance. Page by sequence so newer saves cannot crowd out a date.
function* visibleEvents(db,owner,members,resolve,range){
  const batchSize=96;
  const dates=range?[new Date(range.since).toISOString(),new Date(range.until).toISOString()]:[];
  const page=db.prepare(`SELECT seq,at,owner,action,asset,was,now,anchor FROM memory_events
    WHERE owner=? AND seq<? ${range?"AND (action IN ('created','restored') OR (at>=? AND at<?))":''}
    ORDER BY seq DESC LIMIT ?`);
  const allowed=db.prepare(`SELECT value FROM json_each(?)
    WHERE value NOT IN (SELECT asset FROM excluded) AND value NOT IN (SELECT asset FROM memory_omitted)`);
  let before=range?.page?.before,first=true;
  const ids=new Set(members.keys());
  do{
    const rows=page.all(owner,before??Number.MAX_SAFE_INTEGER,...dates,batchSize);
    if(!rows.length)return;
    for(const row of rows)if(row.asset)ids.add(row.asset);
    const eligible=allowed.all(JSON.stringify([...ids])).map(row=>row.value);
    const visible=eligible.length?resolve(eligible):new Map();
    if(first&&members.size&&!eligible.some(id=>members.has(id)&&visible.has(id)))return;
    first=false;
    for(const row of rows){
      if(row.action==='created'||row.action==='restored')return;
      if(!row.asset||visible.has(row.asset))yield row;
    }
    if(rows.length<batchSize)return;
    before=rows.at(-1).seq;
    ids.clear();
  }while(range);
}

function linkChange({action,asset,was,now},members,seen){
  if(!['added','removed','role'].includes(action))return;
  // A continuation only reports the latest link consistent with the current
  // work. A dated event describes the saved transition, even after an undo.
  if(seen){
    if(seen.has(asset))return;
    seen.add(asset);
    const current=linkRoles(members.get(asset));
    if(current!==(action==='removed'?'':now))return;
  }
  if(action==='removed')return shareable(was)?{action,was}:undefined;
  if(!shareable(now))return;
  if(action==='added')return {action,now};
  if(shareable(was))return {action,was,now};
}

export const editPageSize=16;

export function recentChanges(db,work,members,resolve,omitted,range){
  if(omitted.has('medium')||!allowsWorkSignal(work.kind,omitted)||
    (omitted.has('sound')&&['voice','music','edit','canvas'].includes(work.kind)))return [];
  const seen=range?null:new Set(),changes=new Map(),card=cardReader(db,omitted);
  const limit=range?editPageSize+Number(!!range.page):4;
  for(const row of visibleEvents(db,'w:'+work.key,members,resolve,range)){
    const item=row.asset&&row.action!=='canvasResult'?linkChange(row,members,seen):edit(row,work.kind,card);
    if(!item)continue;
    const distinct=row.asset||item.card||item.now==='wires';
    if(range){
      const at=Date.parse(row.at);
      if(!(at>=range.since&&at<range.until))continue;
      // Keep asset IDs inside the local selection lookup. Even a burst
      // larger than one page must not hide an earlier direct link.
      if(range.links&&row.asset&&item.action!=='removed'&&item.action!=='edited')range.links.set(row.asset,{at,now:item.now});
      if(changes.size===limit)continue;
      // Preserve successive links and saved card transitions. The
      // journal key stays local, including when two events share a timestamp.
      const key=distinct?row.seq:localDay(at)+JSON.stringify(item);
      if(range.page?.skipped?.has(key))continue;
      if(!changes.has(key))changes.set(key,{...item,at,...(range.page?{seq:row.seq,field:distinct?undefined:key}:{})});
    }else changes.set(item.card?row.seq:JSON.stringify(item),item);
    if(changes.size===limit&&!range?.links)break;
  }
  return [...changes.values()].reverse();
}
