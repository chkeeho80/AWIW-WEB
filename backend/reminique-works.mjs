import { keyOf } from './reminique-creation.mjs';

const areas={image:'composer',music:'composer',motion:'composer',voice:'composer',video:'composer',character:'composer',canvas:'director',edit:'edit'};
export function validWork(work,area) {
  return work && typeof work==='object' && Object.keys(work).length===2 && typeof work.kind==='string' &&
    Object.hasOwn(areas,work.kind) && (!area || areas[work.kind]===area) &&
    typeof work.id==='string' && /^[a-zA-Z0-9][\w-]{0,199}$/.test(work.id);
}
const rows=list=>Array.isArray(list)?list:[];
const stamp=value=>Date.parse(value)||0;
// Only saved work identities count. Never infer a match from a title, a route,
// or the last work opened in a different tab. No drafts or media leave this reader.
export function createWorkReader({films,creations}) {
  async function catalog(only,inspect) {
    const found=new Map();
    function add(kind,work,progress={}) {
      if (!work || work.deletedAt || work.purgedAt || work.trashedAt || work.deleted ||
          !validWork({kind,id:work.id}) || (only && (only.kind!==kind || work.id!==only.id))) return;
      const key=keyOf(kind,work.id);
      inspect?.(key,kind,work);
      const title=String(work.name||work.title||'').trim().slice(0,100);
      found.set(key,{key,kind,title,at:stamp(work.updatedAt||work.createdAt),...progress});
    }
    if (!only || only.kind==='canvas') {
      const canvas=await films();
      canvas.reminiqueReferences([],board=>{
        const cuts=rows(board.nodes).filter(n=>n.kind==='video' || n.kind==='image');
        const complete=cuts.filter(n=>board.results?.[n.id]?.status==='done' && !board.results[n.id].earlier);
        add('canvas',board,{cards:cuts.length,done:complete.length});
      });
    }
    if (creations && only?.kind!=='canvas') {
      await creations({
        composers(groups) {
          for (const kind of ['image','music','motion','voice']) for(const work of rows(groups[kind]?.state?.items))
            add(kind,work,{jobs:rows(work.snapshot?.jobIds).length});
        },
        characters(items) {for (const item of items) add('character',item,{references:Object.values(item.references||{}).filter(r=>r?.assetId).length});},
        edits(state) {for (const work of rows(state.works)) add('edit',work);},
        videos(list) {
          for (const p of list) {
            if(p.externalDirector || ['director-external','film','ai-influencer','music-video'].includes(p.workspace)) continue;
            add('video',p,{clips:rows(p.clips).length,timeline:rows(p.timeline).length});
          }
        },
        director() {},
      });
    }
    return found;
  }
  async function find(work) {
    if (!validWork(work)) return;
    return (await catalog(work)).get(keyOf(work.kind,work.id));
  }
  return {catalog,find};
}
