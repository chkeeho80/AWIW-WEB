// The outlines of the person of light (Create › Character), taken from photographs: bodies in their clothes, faces, heads of
// hair. A row lies every .03 of a head's height below `top` (the crown is 0) and names, in 400ths, where the shape begins and
// ends across it. Read when first needed, then kept for as long as the page lives.
export type Outline={top:number;rows:number[][]};
type Outlines=Record<string,Outline>;
let kept:Outlines|undefined,coming:Promise<Outlines>|undefined;

export function figureOutlines():Outlines|Promise<Outlines>{
  if(kept)return kept;
  if(!coming){
    coming=fetch('/public/figure/outlines.json').then(r=>{if(!r.ok)throw Error('outlines');return r.json()}).then((all:Outlines)=>kept=all);
    coming.catch(()=>{coming=undefined});
  }
  return coming;
}
