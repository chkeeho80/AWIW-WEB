import { keyOf } from './reminique-keys.mjs';
import { liveWork } from './reminique-references.mjs';
import { creationGraph } from './reminique-creation.mjs';

const rows=list=>Array.isArray(list)?list:[];
const stamp=value=>Date.parse(value)||0;
// Only saved work identities count. Never infer a match from a title, a route,
// or the last work opened in a different tab. No drafts or media leave this reader.
export function createWorkReader({films,creations,memoryHistory,resolveAssets}) {
  /** `focus.key`: also what is linked in that one work. */
  async function catalog(inspect,focus) {
    const found=new Map();
    // Rebuild only the requested works' membership from the live saved state. A past
    // memory event may still mention a result that the creator has replaced.
    const graph=focus&&creationGraph({resolveTimelineJobs:false}),pending=[],links=[];
    function add(kind,work,progress={}) {
      if (!liveWork(work) || typeof work.id!=='string' || !/^[a-zA-Z0-9][\w-]{0,199}$/.test(work.id)) return;
      const key=keyOf(kind,work.id);
      inspect?.(key,kind,work);
      const title=String(work.name||work.title||'').trim().slice(0,100);
      found.set(key,{key,kind,title,at:stamp(work.updatedAt||work.createdAt),...progress});
      return key===focus?.key;
    }
    const canvas=await films();
    const anchors=new Map();
    const references=canvas.reminiqueReferences(pending,board=>{
      const cuts=rows(board.nodes).filter(n=>n.kind==='video' || n.kind==='image');
      const complete=cuts.filter(n=>board.results?.[n.id]?.status==='done' && !board.results[n.id].earlier);
      if(add('canvas',board,{cards:cuts.length,done:complete.length})){
        const current=new Set();
        for(const node of rows(board.nodes))if(!board.results?.[node.id]?.earlier)current.add(node.id);
        anchors.set(board.id,current);
      }
    });
    if(anchors.size){
      const current=link=>anchors.get(link.owner)?.has(link.anchor)&&link.kind!=='earlier';
      for(const link of rows(references))if(current(link))links.push(link);
      graph.films(links);
    }
    if (creations) {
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
          for(const work of rows(state.works))if(add('edit',work))graph.edits({sources:rows(state.sources),works:[work],jobs:rows(state.jobs)});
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
    if(focus)focus.members=graph.catalog.get(focus.key)?.members||new Map();
    return found;
  }
  // One work with what was changed in it lately. Only direct links count, just like the journal at save time. The
  // reader never serializes membership or fetches generated media.
  async function review(key){
    const version=memoryHistory?.workVersion?.(),focus={key};
    const work=(await catalog(null,focus)).get(key);
    return {work,activity(omitted){
      if(!work||version===undefined||version!==memoryHistory.workVersion())return [];
      try{
        const {recording,incomplete}=memoryHistory.status();
        return recording&&!incomplete?memoryHistory.recentChanges(work,focus.members,resolveAssets,omitted):[];
      }catch{return [];} // Optional facts must not block a reply.
    }};
  }
  return {catalog,review};
}
