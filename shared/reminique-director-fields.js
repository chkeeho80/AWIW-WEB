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
// A card made by hand keeps its choices, and an exact size, in its settings.
export const cardChoices=card=>card.settings?{...card,...card.settings}:card;
export function cardValue(card,field){
  const node=cardChoices(card);
  if(field==='shape'&&card.settings){
    const {width,height}=card.settings;
    return width>0&&height>0?width>height?'landscape':width<height?'portrait':'square':undefined;
  }
  // (Its length follows the model's frames, 7.96 s for 8: the nearest second is what was meant.)
  if(field==='seconds'&&card.settings)return cardValue({kind:card.kind,seconds:Math.round(node.seconds)},field);
  if(field==='shape'&&Object.hasOwn(ratios,node.ratio))return ratios[node.ratio];
  if(field==='seconds'&&node.kind==='video'&&Number.isInteger(node.seconds)&&node.seconds>=5&&node.seconds<=15)return node.seconds;
}

export function cardSetting(kind,field,value){
  if(field==='shape')return {landscape:'16:9',portrait:'9:16',square:'1:1'}[value];
  if(field==='seconds')return cardValue({kind,seconds:value},field);
}
