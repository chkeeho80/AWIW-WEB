import { keyOf } from './reminique-keys.mjs';
import { observeSituation, permitsSituation } from './reminique-situation.mjs';
import { liveWork } from './reminique-references.mjs';
import { creationGraph } from './reminique-creation.mjs';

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
export function createWorkReader({films,creations,jobAssets,memoryHistory,resolveAssets}) {
  async function catalog(only,inspect,focus) {
    const found=new Map();
    // Rebuild only the requested works' membership from the live saved state. A past
    // memory event may still mention a result that the creator has replaced.
    const graph=focus&&creationGraph({resolveTimelineJobs:!focus.direct}),pending=[],links=[];
    function add(kind,work,progress={},state) {
      if (!liveWork(work) ||
          !validWork({kind,id:work.id}) || (only && (only.kind!==kind || work.id!==only.id))) return;
      const key=keyOf(kind,work.id);
      inspect?.(key,kind,work);
      const title=String(work.name||work.title||'').trim().slice(0,100);
      found.set(key,{key,kind,title,at:stamp(work.updatedAt||work.createdAt),...progress});
      if(key!==focus?.key&&!focus?.keys?.has(key))return false;
      if(focus.capture)focus.capture(kind,work,state);
      return true;
    }
    if (!only || only.kind==='canvas') {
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
        if(focus.direct)graph.films(links);
        else{
          await graph.resolveJobs(jobAssets,focus.signal,pending.filter(p=>current(p.link)),links);
          for(const {asset} of links)focus.assets.add(asset);
        }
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
          for(const work of rows(state.works))if(add('edit',work,{},state)){
            const jobs=rows(state.jobs);
            graph.edits({sources:rows(state.sources),works:[work],jobs:focus.capture?jobs.filter(j=>j.id===focus.displayed):jobs});
          }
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
    if(focus?.direct)focus.members=key=>graph.catalog.get(key)?.members||new Map();
    else if(graph?.catalog.has(focus.key)){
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
  // Capture only direct links, just like the journal at save time. The
  // reader never serializes membership or fetches generated media.
  async function reviews(keys,only){
    const version=memoryHistory?.workVersion?.();
    const focus={keys,direct:true};
    const catalogued=await catalog(only,null,focus),result=new Map();
    for(const key of keys){
      const work=catalogued.get(key);
      result.set(key,{work,activity(omitted,range){
        if(!work||version===undefined||version!==memoryHistory.workVersion())return [];
        try{
          const {recording,incomplete}=memoryHistory.status();
          if(!recording||incomplete)return [];
          return memoryHistory.recentChanges(work,focus.members(key),resolveAssets,omitted,range);
        }catch{return [];} // Optional facts must not block decisions or a reply.
      }});
    }
    return result;
  }
  async function review(key,only){
    key??=keyOf(only.kind,only.id);
    return (await reviews(new Set([key]),only)).get(key);
  }
  // Reuse the same saved identities and direct asset membership as review().
  // Take the point before an AI reply. Check revocation again at commit.
  async function capture(key,only,displayed,omitted,setting){
    const version=memoryHistory?.choiceReferenceVersion?.(),workVersion=memoryHistory?.workVersion?.();
    let point;
    const focus={key,direct:true,displayed,capture(kind,work,state){
      if(version===undefined||!permitsSituation(kind,omitted))return;
      try{
        const values=observeSituation(key,kind,work,state,displayed,setting);
        if(values)point={kind,...values};
      }catch{ /* An incomplete observation must not prevent the conversation. */ }
    }};
    const selected=await catalog(only,null,focus);
    const assets=[...focus.members(key).keys()];
    // A saved change during the answer can invalidate a live comparison.
    // A historical observation still belongs to the time the user spoke.
    const current=()=>workVersion===memoryHistory?.workVersion?.()&&version===memoryHistory?.choiceReferenceVersion?.();
    return {catalog:selected,current,observation:(workKey,hidden)=>{
      if(!point||workKey!==key||!selected.has(key)||!permitsSituation(point.kind,hidden)||
          version!==memoryHistory.choiceReferenceVersion()||assets.length>64)return;
      if(assets.length&&!memoryHistory.allowSituationAssets?.(assets))return;
      return {...point,...(assets.length?{assets:assets.map(id=>keyOf('situation-asset',id))}:{})};
    }};
  }
  return {catalog,find,review,reviews,capture};
}
