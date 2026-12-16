import { keyOf } from './reminique-creation.mjs';
// A brief pause after several *saved* edits. No observation of text, pointer
// locations, uncommitted drafts or files. A burst of autosaves counts once.
const changes=new Set(['edited','appearance','hair','revision','rewrite','idea','undoIdea','film','cast','refined']);
const domains={
  video:['direction','duration','sound','pickedVideo'],image:['imageShape','pickedImage'],
  motion:['direction'],character:['hair'],music:['tempo'],voice:['medium'],
  canvas:['medium'],edit:['medium'],
};
export function allowsWorkSignal(kind,omitted) {
  return Object.hasOwn(domains,kind)&&!domains[kind].some(key=>omitted.has(key));
}
export function createWorkSignals(clock=Date.now) {
  const recent=new Map();
  function observe(kind,rows) {
    if (!Object.hasOwn(domains,kind)) return;
    const now=clock();
    for (const row of rows) {
      if (!row.owner.startsWith('w:')) continue;
      if (row.action==='restored') {recent.delete(kind);continue;}
      if (!changes.has(row.action)) continue;
      const prev=recent.get(kind);
      const times=prev?.owner===row.owner ? prev.times.filter(({at})=>now-at<=20*60000 && at<=now):[];
      if (!times.length || now-times.at(-1).at>=20000) times.push({at:now,hair:row.action==='hair'});
      else if(row.action==='hair')times.at(-1).hair=true;
      recent.set(kind,{owner:row.owner,times:times.slice(-3),last:now});
    }
  }
  function ready(kind,omitted,work,early=false) {
    const item=recent.get(kind);
    if(work && (kind!==work.kind || item?.owner!=='w:'+keyOf(kind,work.id))) return false;
    if (!item || !allowsWorkSignal(kind,omitted)) return false;
    const now=clock(),age=now-item.last;
    const first=item.times.at(early?-2:-3);
    return !!first && now-first.at<=20*60000 && age>=3500 && age<120000;
  }
  function repeatedHair() {
    const times=recent.get('character')?.times;
    return !!times?.at(-1)?.hair&&times.filter(row=>row.hair&&clock()-row.at<=20*60000).length>=2;
  }
  return {observe,ready,repeatedHair,reset:()=>recent.clear()};
}
