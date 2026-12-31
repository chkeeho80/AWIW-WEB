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

// The newest first, back to where this instance of the work began.
function* visibleEvents(db,owner,members,resolve){
  const rows=db.prepare(`SELECT seq,at,owner,action,asset,was,now,anchor FROM memory_events WHERE owner=? ORDER BY seq DESC LIMIT 96`).all(owner);
  const ids=[...new Set([...members.keys(),...rows.map(row=>row.asset).filter(Boolean)])];
  const eligible=db.prepare(`SELECT value FROM json_each(?)
    WHERE value NOT IN (SELECT asset FROM excluded) AND value NOT IN (SELECT asset FROM memory_omitted)`).all(JSON.stringify(ids)).map(row=>row.value);
  const visible=eligible.length?resolve(eligible):new Map();
  if(members.size&&!eligible.some(id=>members.has(id)&&visible.has(id)))return;
  for(const row of rows){
    if(row.action==='created'||row.action==='restored')return;
    if(!row.asset||visible.has(row.asset))yield row;
  }
}

function linkChange({action,asset,was,now},members,seen){
  if(!['added','removed','role'].includes(action))return;
  // Only the latest link that is still so in the current work.
  if(seen.has(asset))return;
  seen.add(asset);
  if(linkRoles(members.get(asset))!==(action==='removed'?'':now))return;
  if(action==='removed')return shareable(was)?{action,was}:undefined;
  if(!shareable(now))return;
  if(action==='added')return {action,now};
  if(shareable(was))return {action,was,now};
}

/** The last few changes that were saved in it, the oldest first. */
export function recentChanges(db,work,members,resolve,omitted){
  if(omitted.has('medium')||!allowsWorkSignal(work.kind,omitted)||
    (omitted.has('sound')&&['voice','music','edit','canvas'].includes(work.kind)))return [];
  const seen=new Set(),changes=new Map(),card=cardReader(db,omitted);
  for(const row of visibleEvents(db,'w:'+work.key,members,resolve)){
    const item=row.asset&&row.action!=='canvasResult'?linkChange(row,members,seen):edit(row,work.kind,card);
    if(item)changes.set(item.card?row.seq:JSON.stringify(item),item);
    if(changes.size===4)break;
  }
  return [...changes.values()].reverse();
}
