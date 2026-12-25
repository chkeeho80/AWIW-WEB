import {koEn as k} from '../../../shared/i18n.js';

// The picture engine's own filters, gathered by what they do to a picture. A filter named nowhere here joins the last group.
const GROUPS:[string,string,string[]][]=[
  ['필름','Film',['Maven','Helena','Ashby','Charmes']],
  ['따뜻하게','Warm',['Rise','Valencia','Mayfair','Stinson','Vesper']],
  ['노을','Sunset',['Toaster','Walden','Kelvin','Earlybird','NinteenSeventySeven']],
  ['바랜','Faded',['Gingham','Sierra','Nashville','Aden','Reyes']],
  ['은은하게','Soft',['Crema','Ludwig','Brooklyn','Skyline','Juno']],
  ['맑게','Clear',['Hudson','Slumber','Lark','Amaro','Ginza']],
  ['선명하게','Vivid',['Clarendon','Dogpatch','Perpetua','LoFi','Hefe']],
  ['짙게','Deep',['Sutro','Brannan','XPro2']],
  ['흑백','Mono',['Grayscale','BlackAndWhite','Moon','Willow','Sepia']],
  ['특이하게','Odd',['Invert','Solarize']],
];
const NAMES:Record<string,[string,string]>={Grayscale:['은은한 흑백','Grayscale'],BlackAndWhite:['진한 흑백','Black & white'],Sepia:['세피아','Sepia'],Invert:['반전','Invert'],Solarize:['솔라리제이션','Solarize']};
export type Look={id:string;label:string;filterFn?:(pixels:ImageData)=>void};
export const lookGroups=()=>GROUPS.map(([ko,en],i)=>({id:String(i),label:k(ko,en) as string}));
export const lookName=(look:Look)=>NAMES[look.id]?k(...NAMES[look.id]) as string:look.label||look.id;
const known=new Set(GROUPS.flatMap(([,,ids])=>ids));
export function looksOf(group:string,all:Look[]):Look[]{
  const ids=GROUPS[Number(group)]?.[2]||[],own=ids.flatMap(id=>all.find(look=>look.id===id)||[]);
  return Number(group)===GROUPS.length-1?[...own,...all.filter(look=>look.id!=='Original'&&!known.has(look.id))]:own;
}
export const groupOf=(id:string)=>String(Math.max(0,GROUPS.findIndex(([,,ids])=>ids.includes(id))));

/** Where each band begins and ends, in per cent: even, one of them wide under the hand, or one over everything. */
export function bandEdges(count:number,over:number,open:boolean){
  const wide=over<0?100/count:Math.max(40,100/count),rest=count>1?(100-wide)/(count-1):0;let at=0;
  return Array.from({length:count},(_,i)=>{const from=at,own=open?i===over?100:0:over<0?100/count:i===over?wide:rest;at+=own;return [from,at] as const});
}
