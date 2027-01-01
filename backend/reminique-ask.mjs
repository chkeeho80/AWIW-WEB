import { whenAsked } from '../shared/when-asked.js';
import { earlierWorks } from './reminique-earlier-works.mjs';

// Asking the star from a screen where something is being made: the pictures the
// question means, what the AI is shown of the screen, and the changes it may offer. (What it says is reminique-friend.mjs.)
const most=12;
const line=(value,max)=>typeof value==='string' && value.length<=max;
const number=value=>typeof value==='number' && Number.isFinite(value);
const id=value=>typeof value==='string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const only=(value,keys)=>value && typeof value==='object' && !Array.isArray(value) && Object.keys(value).every(key=>keys.includes(key));

/** The pictures a question means, and those like what is being written now (`near`), which may explain it. */
export async function findAsked({question,words='',made,...search}) {
  const {rest,from,to}=whenAsked(question),day=from!==undefined;
  const of=text=>text?earlierWorks({...search,ask:'now',text:text.slice(0,2000)}):{status:'ready',items:[]};
  const [asked,writing]=await Promise.all([rest || !day ? of(rest) : earlierWorks({...search,text:question,search:{works:()=>made({from,to})}}),day?{}:of(words.trim())]);
  if (asked.status!=='ready') return asked;
  const then=day ? asked.items.filter(item=>item.at>=from && item.at<to) : asked.items;
  const near=writing.items||[];
  return {status:'ready',items:then.length ? then : asked.items,...(day && !then.length && asked.items.length ? {otherDay:true} : {}),
    near:near.filter(({id})=>!asked.items.some(item=>item.id===id)).slice(0,6)};
}

/** Pictures of one day, those from the same words as one work. */
export function madeThen(rows,read) {
  const works=new Map();
  for (const row of rows) {
    const words=read(row)?.words;
    if (words===undefined) continue;
    if (works.has(words)) works.get(words).pictures.push(row);
    else works.set(words,{score:1,pictures:[row]});
  }
  return [...works.values()];
}

/** What a work is made with, as its screen says it. */
export const validValues=values=>only(values,['model','size','seconds','steps','cfg','loras']) && [values.model,values.size].every(v=>v===undefined || line(v,300)) &&
  [values.seconds,values.steps,values.cfg].every(v=>v===undefined || number(v)) &&
  (values.loras===undefined || Array.isArray(values.loras) && values.loras.length<=64 && values.loras.every(row=>only(row,['name','strength']) && line(row.name,300) && number(row.strength)));
/** What the screen says of itself, checked. Each part is there only while the person leaves it on. */
export function validSeen(seen) {
  if (!only(seen,['words','values','picture','found','near','canvas'])) return false;
  const {words,values,picture,found=[],near=[],canvas}=seen;
  return (words===undefined || line(words,6000)) && (picture===undefined || line(picture,1_600_000) && picture.startsWith('data:image/jpeg;base64,')) &&
    Array.isArray(found) && Array.isArray(near) && found.length+near.length<=most && [...found,...near].every(id) && (canvas===undefined || id(canvas)) &&
    (values===undefined || validValues(values));
}

/** A change the AI would make, read against what is really there. */
export function validChange({what,from,to},{words,values={}}) {
  if (what==='words') return words!==undefined && to.trim() && from!==to && words.includes(from) && {what,from,to:to.trim()};
  const value=Number(to);
  if (!to.trim() || !Number.isFinite(value)) return;
  if (what==='lora') {
    const row=values.loras?.find(({name})=>name===from);
    return row && value>=0 && value<=2 && value!==row.strength && {what,from,was:row.strength,to:value};
  }
  const good=what==='steps' ? Number.isInteger(value) && value>=1 && value<=150 : value>=0 && value<=30;
  return good && values[what]!==undefined && values[what]!==value && {what,was:values[what],to:value};
}
/** What the AI is told of one earlier picture. */
export function describe({id,like,used}) {
  const at=new Date(used.at);
  return {id,...(like ? {like:true} : {}),made:at.toDateString()+', '+at.getHours()+':00',words:used.words.slice(0,400),model:used.base.name,
    loras:used.loras.map(row=>row.name+(row.strength?.model ? ' '+row.strength.model : '')),steps:used.settings.Steps,cfg:used.settings.CFG};
}
