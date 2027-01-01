import type {HomeKind,Writer,WriterOffer} from '../../data/home.ts';
import {tr} from './text.ts';

const NAMES:Record<string,string>={claude:'Claude',gemini:'Gemini',codex:'Codex',grok:'Grok'};
/** The question who shall write the draft, and its answers. */
export function askWriter({reason,medium,options}:WriterOffer){
  return {text:tr(reason==='unavailable'?'writerNone':'writerAsk')+(options.some(({kind})=>kind==='paid')?' '+tr('writerSends'):''),
    options:options.map(({id,kind})=>({id,label:kind==='original'?tr('writerAsIs_'+((medium||'image') as HomeKind)):kind==='local'?tr('writerHere'):NAMES[id]||id}))};
}
/** Whose draft it is, beside the progress. */
export const writerOf=(writer?:Writer)=>writer?.writerReason==='original'?tr('asWritten'):writer?.kind==='local'?tr('draftHere'):writer?.kind==='paid'&&writer.name?tr('draftBy',{name:writer.name}):'';
