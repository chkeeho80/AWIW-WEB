import {koEn as L} from '../../../shared/i18n.js';
import {soundLabel,type Track,type TrackInfo,type Timing} from '../../data/library-tracks.ts';

export const KINDS = ['music', 'voice', 'radio', 'other'] as const;
export type Kind=typeof KINDS[number];
export const kindName = (kind:Kind) => ({ music: L('음악', 'Music'), voice: L('음성', 'Voice'), radio: L('라디오', 'Radio'), other: L('기타', 'Other') })[kind];
export const EYE = { music: 'MUSIC', voice: 'VOICE', radio: 'RADIO', other: 'SOUND' };
export const GOLD = [217, 180, 124];
const TEAL = [143, 196, 204];
export const clock = (s:number) => { s = Math.max(0, s || 0); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0'); };
export const rnd = (v:number) => { const x = Math.sin(v * 12.9898) * 43758.5453; return x - Math.floor(x); }, mix = (a:number[], b:number[], t:number) => a.map((v, k) => Math.round(v + (b[k] - v) * t));
export const spoken = (kind:Kind) => kind === 'voice' || kind === 'radio';
const kindOf=(v:Track):Kind=>KINDS.find(k=>k===v.audioKind)||'other';

// What a sound says: lyrics, the text read aloud, or the lines of a radio piece. Stage marks like [verse] are left out.
export function soundWords(detail:TrackInfo) {
  const m = detail?.metadata || {};
  return String(m.music?.settings?.lyrics || m.voice?.settings?.text || (m.radio?.settings?.lines || []).map(line => (line.speaker ? line.speaker + ' — ' : '') + (line.text || '')).join('\n') || '');
}
export const firstLine = (text:string) => String(text).split(/\r?\n/).map(x => x.trim()).find(x => x && !/^[\[(].*[\])]$/.test(x)) || '';
export function make(item:Track,i:number) {
    const k = kindOf(item), voice = spoken(k), h = rnd(i + 1), base = voice ? TEAL : GOLD;
    return { v: item, id: item.id, i, kind: k, duration: Number(item.duration || item.audio?.duration || 0), month: new Date(item.modified || 0).getMonth(), label: soundLabel(item), said: '', first: '', peaks:undefined as number[]|undefined, loud: 0, detail:undefined as TrackInfo|undefined,timing:undefined as Timing|undefined,timingAsking:false,mood:'', asked: false,
      base, c: h < .5 ? mix(base, voice ? [84, 140, 152] : [170, 122, 70], (.5 - h) * 1.7) : mix(base, voice ? [214, 238, 240] : [244, 232, 208], (h - .5) * 1.7), al: .45 + .55 * rnd(i * 3.7 + 9),
      sx: 0, cy: 0, A: 0, sa: 0, amp: 0, pluck: 0, front: 0, li: -1 };
  }
export type Bar=ReturnType<typeof make>;
export function timingText(timing:Timing|undefined,time:number){
  const rows=timing?.lines;
  if(!rows||time<0||timing?.status!=='timed')return '';
  for(let i=rows.length-1;i>=0;i--)if(rows[i].start<=time+.15)return time<=rows[i].end+2?rows[i].text:'';
  return '';
}
