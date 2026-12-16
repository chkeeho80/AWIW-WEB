import { requestedDirection } from './reminique-choice-direction.mjs';
import { choiceEngines, domainsForMedia } from './reminique-choice-domains.mjs';
import { keyOf, receiptKey } from './reminique-creation.mjs';

const id=value=>typeof value==='string' && /^[a-zA-Z0-9][\w-]{0,199}$/.test(value);
const roles=(work,role)=>[...work.members].filter(([,set])=>set.has(role)).map(([asset])=>asset);
const decisions=new Set(['picked','refined','cast','idea','revision','rewrite','undoIdea']);

// Only a new saved output establishes an edit. Moving a slider, restoring an
// old project, previewing a different take or renaming a draft is not a vote.
export function savedChoices(kind,old,next) {
  if (old?.deleted) return [];
  const owner='w:'+next.key,events=[];
  if ((kind==='image' || kind==='edit') && old) {
    const [asset]=roles(next,kind==='image'?'original':'input');
    if (asset) for (const output of roles(next,'saved')) {
      if (asset!==output && !old.members.get(output)?.has('saved'))
        events.push({owner,action:'refined',asset,anchor:output});
    }
  }
  if (kind==='canvas') {
    const cast=board=>new Map((board?.nodes||[]).filter(n=>n.kind==='character' && id(n.characterId))
      .map(n=>[n.characterId,n.pictures?.find(p=>id(p.assetId))?.assetId]));
    const previous=cast(old?.source);
    for (const [character,asset] of cast(next.source)) {
      if (asset && !previous.has(character))
        events.push({owner,action:'cast',asset,anchor:keyOf('character',character)});
    }
  }
  return events;
}

// Bind a pick to a real, verified Library alternative in this exact reply.
// No browser-provided geometry, titles, paths or prompt text enter the journal.
export async function recordPick({roomId,messageId,previewId,store,gallery,mediaOwner,memoryHistory,signal,shown,seenSuggestion}) {
  if (!memoryHistory || !mediaOwner || !gallery || !memoryHistory.status().recording) return;
  const find=()=>{
    if ((store.getRoom(roomId).purpose??'general')!=='general') return;
    const message=store.getMessage(roomId,messageId);
    if (message.role!=='assistant' || message.status!=='complete') return;
    if (store.choicePurpose?.(message)===null) return;
    const options=message.mediaPreviews.filter(item=>item.status!=='unavailable');
    const selected=options.find(item=>item.id===previewId);
    if (selected?.source!=='asset' || !id(selected.assetId) ||
        !options.every(item=>item.mediaType===selected.mediaType) ||
        !options.some(item=>item.source!=='asset' || item.assetId!==selected.assetId)) return;
    return selected;
  };
  const item=find();
  if (!item) return;
  let trial;
  const pending=[];
  // Consume every pending forecast before awaiting verification. Never score
  // a choice if more than one engine claims the same audio comparison.
  for(const engine of choiceEngines(memoryHistory,item.mediaType)){
    try {
      const batch=engine.take(roomId,store.getMessage(roomId,messageId),shown,seenSuggestion);
      if(batch)pending.push({engine,batch});
    } catch { /* A real choice is independent of a prediction. */ }
  }
  const verified=await mediaOwner({operation:'verify',roomId,messageId,item,signal});
  try { if(pending.length===1)trial=await pending[0].engine.validate(pending[0].batch,store.getMessage(roomId,messageId),item.assetId); }
  catch { /* Missing alternatives are not evidence. */ }
  const live=find();
  if (!live || live.assetId!==item.assetId || live.revision!==item.revision ||
      verified?.revision!==item.revision || verified.status==='unavailable' || signal?.aborted) return;
  const asset=gallery.productionCatalog({assetIds:[item.assetId]}).items.find(a=>a.id===item.assetId);
  if (!asset || asset.availability!=='available' || asset.mediaType!==item.mediaType || !asset.signature) return;
  const {width:w,height:h}=asset;
  const shape=[w,h].every(n=>Number.isSafeInteger(n)&&n>0) && ['image','video'].includes(item.mediaType)
    ? w===h?'square':w>h?'landscape':'portrait' : '';
  // A user may pick before analysis finishes or without any predictor.
  // Use the same exact user-parent check even then. No request text is saved.
  let contextual=seenSuggestion===true||pending.some(x=>x.batch.revealed||x.batch.direction);
  if(!trial&&!contextual&&store.matchChoiceRequests){
    try{
      store.matchChoiceRequests(store.getMessage(roomId,messageId),[],undefined,words=>{
        contextual=domainsForMedia(item.mediaType).some(domain=>requestedDirection(words,domain));
        return contextual;
      });
    }catch{contextual=true;}
  }
  memoryHistory.choice({action:'picked',owner:'t:'+roomId,anchor:messageId,asset:item.assetId,
    was:receiptKey(asset.signature),now:shape,...(contextual?{contextual:true}:{})},trial);
}

// Counts are computed from the full visible journal before pagination, never
// from a saved profile. Missing works and excluded evidence disappear on read.
export function choiceList(before) {
  const items=[],counts=new Map();
  function add(item,row) {
    if (!decisions.has(row.action)) return;
    const key=row.action==='cast'?row.anchor:row.action==='refined'?row.asset:'';
    if (key) {
      const group=row.action+'/'+key;
      if (!counts.has(group)) counts.set(group,new Set());
      counts.get(group).add(row.action==='cast'?row.owner:row.anchor);
      if (row.seq<before && items.length<=40) items.push({item,seq:row.seq,group});
    } else if (row.seq<before && items.length<=40) items.push({item,seq:row.seq});
  }
  function finish(settings) {
    return {...settings,items:items.slice(0,40).map(({item,group})=>group?{...item,total:counts.get(group).size}:item),
      next:items.length>40?'e'+(items[40].seq+1):null};
  }
  return {add,finish};
}
