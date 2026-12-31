// Only an explicitly opened work belongs to a browser entry. Imports and ideas are one-shot.
export function updateLinkedWork(win,previous,id){
  if(previous&&previous!==id&&linkedWork(win)===previous)consumeWorkLink(win,[],id);
}
export function linkedWork(win){
  const link=win?.history?.state?.awiwWork;
  return link&&link.hash===win.location.hash?link.id:'';
}

export function consumeWorkLink(win,keys,id=''){
  const [route,query]=win.location.hash.split('?'),params=new URLSearchParams(query);
  for(const key of keys)params.delete(key);
  const hash=route+(params.size?'?'+params:'');
  const state={...win.history.state};
  if(id)state.awiwWork={hash,id};
  else delete state.awiwWork;
  win.history.replaceState(state,'',hash);
}
