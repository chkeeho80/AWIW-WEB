import { creationGraph, keyOf } from './reminique-creation.mjs';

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
export function createWorkReader({films,creations,jobAssets}) {
  async function catalog(only,inspect,focus) {
    const found=new Map();
    // Rebuild just this work's membership from the live saved state. A past
    // memory event may still mention a result that the creator has replaced.
    const graph=focus&&creationGraph({resolveTimelineJobs:true}),pending=[],links=[];
    function add(kind,work,progress={}) {
      if (!work || work.deletedAt || work.purgedAt || work.trashedAt || work.deleted ||
          !validWork({kind,id:work.id}) || (only && (only.kind!==kind || work.id!==only.id))) return;
      const key=keyOf(kind,work.id);
      inspect?.(key,kind,work);
      const title=String(work.name||work.title||'').trim().slice(0,100);
      found.set(key,{key,kind,title,at:stamp(work.updatedAt||work.createdAt),...progress});
      return key===focus?.key;
    }
    if (!only || only.kind==='canvas') {
      const canvas=await films();
      const anchors=new Set();
      const references=canvas.reminiqueReferences(pending,board=>{
        const cuts=rows(board.nodes).filter(n=>n.kind==='video' || n.kind==='image');
        const complete=cuts.filter(n=>board.results?.[n.id]?.status==='done' && !board.results[n.id].earlier);
        if(add('canvas',board,{cards:cuts.length,done:complete.length})){
          for(const node of rows(board.nodes))if(!board.results?.[node.id]?.earlier)anchors.add(node.id);
        }
      });
      if(anchors.size){
        const current=link=>link.owner===focus.id&&anchors.has(link.anchor)&&link.kind!=='earlier';
        for(const link of rows(references))if(current(link))links.push(link);
        await graph.resolveJobs(jobAssets,focus.signal,pending.filter(p=>current(p.link)),links);
        for(const {asset} of links)focus.assets.add(asset);
      }
    }
    if (creations && only?.kind!=='canvas') {
      await creations({
        composers(groups) {
          for (const kind of ['image','music','motion','voice']) for(const work of rows(groups[kind]?.state?.items)){
            if(add(kind,work,{jobs:rows(work.snapshot?.jobIds).length}))graph.composers({[kind]:{state:{items:[work]}}});
          }
        },
        characters(items) {
          for(const item of items)if(add('character',item,{references:Object.values(item.references||{}).filter(r=>r?.assetId).length}))
            graph.characters([item]);
        },
        edits(state) {
          for(const work of rows(state.works))if(add('edit',work))
            graph.edits({sources:rows(state.sources),works:[work],jobs:rows(state.jobs)});
        },
        videos(list,videoFile) {
          for (const p of list) {
            if(p.externalDirector || ['director-external','film','ai-influencer','music-video'].includes(p.workspace)) continue;
            if(add('video',p,{clips:rows(p.clips).length,timeline:rows(p.timeline).length}))graph.videos([p],videoFile);
          }
        },
        director() {},
      });
    }
    if(graph?.catalog.has(focus.key)){
      await graph.resolveJobs(jobAssets,focus.signal);
      for(const [id,roles] of graph.catalog.get(focus.key).members){
        if([...roles].some(role=>role!=='draft'&&role!=='candidate'))focus.assets.add(id);
      }
    }
    return found;
  }
  async function find(work) {
    if (!validWork(work)) return;
    return (await catalog(work)).get(keyOf(work.kind,work.id));
  }
  return {catalog,find};
}
