import { receiptKey } from './reminique-keys.mjs';

// History and the live work map compare the same stable set of asset roles.
export const linkRoles = set => set ? [...set].sort().join(',') : '';

export const liveWork=work=>!!work && !work.deletedAt && !work.purgedAt && !work.trashedAt &&
  !work.deleted && !work.trashed && !work.deleted_at;

// Video saves provide the changed projects together. A finished take names one project.
export const videoProjects=state=>Array.isArray(state)?state:state?[state]:[];

// A first save may have no previous row. A restored work begins a new history.
export const continuesWork=(old,item)=>liveWork(item)&&(!old||liveWork(old))&&
  item.restoredAt===old?.restoredAt;

// An image opened for editing is a source, even when its edit is saved.
const inputs={
  image:['reference'],motion:['input','reference'],music:['input'],voice:['input','reference'],
  canvas:['reference'],edit:['input'],video:['clip','timeline','sound','input','reference','end'],
  character:['canonical','portrait','front','back','fullbody','fullbodyBack','bodyFront','bodyBack','reference'],
};
export function inputUse(kind,action,was,added){
  if(!Object.hasOwn(inputs,kind)||!['added','role'].includes(action))return false;
  const input=text=>text.split(',').some(role=>inputs[kind].includes(role));
  return !input(was)&&input(added);
}

// Replayed journal entries only have an opaque owner. In that case
// withdraw only when no supported surface can still treat this as input.
export function inputWithdrawn(kind,action,was,now){
  if(action==='removed')return true;
  if(action!=='role')return false;
  if(kind)return inputUse(kind,'role',now,was);
  return !Object.keys(inputs).some(k=>inputUse(k,'added','',now));
}

function pictureRole(kind,role){
  if(kind==='image'&&role==='original')return 'editing';
  if(!Object.hasOwn(inputs,kind)||!inputs[kind].includes(role))return;
  if(kind==='character')return 'reference';
  if(['image','motion','canvas','video'].includes(kind)&&['input','reference','end'].includes(role))return role;
}

export function pictureReferences(catalog,uses){
  const referenced=new Set();
  for (const {kind,members} of catalog?.values()||[]) {
    for (const [id,roles] of members) for (const role of roles) {
      const use=pictureRole(kind,role);
      if (!use) continue;
      if (use!=='editing') referenced.add(id);
      if (uses) {
        if (!uses.has(id)) uses.set(id,new Map());
        uses.get(id).set(kind+':'+use,{kind,role:use});
      }
    }
  }
  return referenced;
}

// A copied card can still point to the same render. Identify the output,
// independently of the card's current title, position and modification time.
export function canvasProduction(board,node,item) {
  const result=board.results?.[node.id];
  if (result?.status!=='done' || result.fileId || !board.environmentId ||
      result.promptId!==item.promptId || result.index!==item.index || item.index<0 ||
      typeof result.at!=='string' || !(Date.parse(result.at)>=Date.parse(board.createdAt))) return;
  const producedAt=new Date(result.at).toISOString();
  const source=[board.id,board.environmentId,item.promptId,item.index,producedAt];
  return {producedAt,output:receiptKey(source)};
}

// A wire is evidence of a reference in the current plan, not proof that the
// picture appeared in a finished film. Never match on names or proximity.
export function filmImageReferences(boards, resolveMedia, pending) {
  const links = [];
  for (const board of boards) {
    if (!liveWork(board)) continue;
    const cards = new Map(board.nodes.map(node => [node.id, node]));
    const destinations = new Map();
    for (const { from, to } of board.wires || []) {
      const target = cards.get(to);
      if (!target || !['image', 'video'].includes(target.kind)) continue;
      if (!destinations.has(from)) destinations.set(from, []);
      destinations.get(from).push({ id: target.id, title: target.title, kind: target.kind,
        earlier: Boolean(board.results?.[to]?.earlier) });
    }
    for (const node of board.nodes) {
      const portrait = node.kind === 'character';
      // File-backed and generated results override a held Library picture.
      const item = !portrait && resolveMedia?.(board, node);
      const kept = item && !item.assetId && board.kept?.[item.key];
      const ids = resolveMedia && !portrait ? [item?.assetId || kept] : portrait ? (node.pictures || []).map(item => item.assetId)
        : node.kind === 'image' && !node.fileId && board.results?.[node.id]?.status !== 'done' ? [node.assetId] : [];
      const meta = { owner:board.id, anchor:node.id, title:board.name, label:node.title,
        connections:destinations.get(node.id) || [], at:board.updatedAt || board.createdAt || '' };
      if (pending && !kept && item?.promptId && Number.isSafeInteger(item.index)) {
        pending.push({ env:board.environmentId, prompt:item.promptId, index:item.index,
          link:{ ...meta, ...canvasProduction(board,node,item), kind:board.results?.[node.id]?.earlier ? 'earlier' : 'made' } });
      }
      const kind = !portrait && board.results?.[node.id]?.earlier ? 'earlier' : portrait ? 'portrait' : kept ? 'kept' : item?.kind === 'audio' ? 'sound' : item?.kind === 'video' ? 'video' : 'picture';
      for (const asset of new Set(ids.filter(Boolean))) links.push({ ...meta, asset, kind });
    }
  }
  return links;
}
