// Only a standalone shot has the same meaning as a new picture or clip.
// Film timing, source media, joins and trims must keep their own settings.
export function standaloneCard(board,node){
  return !!board && !!node && ['image','video'].includes(node.kind) &&
    !board.story && !board.preset && !node.mode && !node.fileId && !node.assetId && !node.size &&
    !node.cuts && node.at==null && !board.results?.[node.id] &&
    !board.wires?.some(w=>w.to===node.id||w.from===node.id);
}

const ratios={'16:9':'landscape','9:16':'portrait','1:1':'square','4:3':'landscape',
  '3:4':'portrait','2:3':'portrait','3:2':'landscape'};
export function cardValue(node,field){
  if(field==='shape'&&Object.hasOwn(ratios,node.ratio))return ratios[node.ratio];
  if(field==='seconds'&&node.kind==='video'&&Number.isInteger(node.seconds)&&node.seconds>=5&&node.seconds<=15)return node.seconds;
}

export function cardSetting(kind,field,value){
  if(field==='shape')return {landscape:'16:9',portrait:'9:16',square:'1:1'}[value];
  if(field==='seconds')return cardValue({kind,seconds:value},field);
}
