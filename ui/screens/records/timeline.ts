import { enKo as tr, getLocale } from '../../../shared/i18n.js';
import type { Entry, Film, Page } from '../../data/records.ts';

export type View = 'all' | 'mine' | 'ai' | 'bad';
type Origin = 'mine' | 'ai' | 'auto';
export type Group = { key: string; kind: Origin | 'bad'; rows: Entry[]; at: number; from: number; film?: Film };
type Day = { key: string; at: number; groups: Group[] };
export const blockSize = 40;
export const ko = () => getLocale() === 'ko';
const locale = () => ko() ? 'ko-KR' : 'en-GB';
/** What the entry was done to; some records repeat their own title there. */
export const target = (r: Entry) => r.target === r.titleEn || r.target === r.titleKo ? '' : r.target || '';
export const title = (r: Entry) => (ko() ? r.titleKo : r.titleEn) || r.titleEn || r.titleKo || '';
export const short = (s: string) => s.replace(/^External AI · |^외부 AI · |^AWIW · |^Canvas · /, '');
export const at = (r: Entry) => Date.parse(r.finishedAt || r.updatedAt || r.createdAt);
export const problem = (r: Entry) => ['failed','partial','interrupted'].includes(r.status) || r.phase === 'action-required';
export function hm(ms: number) {
  return new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', hour12: false });
}
export function elapsed(from: string) {
  const seconds = Math.max(0,Math.floor((Date.now() - Date.parse(from)) / 1000));
  const mm = Math.floor(seconds / 60), pad = (v: number) => String(v).padStart(2,'0');
  return (mm >= 60 ? Math.floor(mm / 60) + ':' + pad(mm % 60) : mm) + ':' + pad(seconds % 60);
}
export function status(row: Entry) {
  const names: Record<string,string> = {
    complete: tr('done','완료'), failed: tr('failed','실패'), partial: tr('partly done','일부만 됨'),
    interrupted: tr('interrupted','끊김'), canceled: tr('canceled','취소됨'), running: tr('running','진행 중'),
    queued: tr('waiting','대기 중'), paused: tr('paused','멈춤')
  };
  return names[row.status] || row.status;
}
const dayKey = (time: number) => new Date(time).toDateString();
export function dayLabel(time: number) {
  const date = new Date(time), today = new Date(), yesterday = new Date();
  yesterday.setDate(today.getDate()-1);
  const main = date.toDateString() === today.toDateString() ? tr('Today','오늘')
    : date.toDateString() === yesterday.toDateString() ? tr('Yesterday','어제')
    : date.toLocaleDateString(locale(),{month:'short',day:'numeric'});
  return { main, full: date.toLocaleDateString(locale(),{month:'long',day:'numeric',weekday:'short'}) };
}
export function origin(r: Entry): Origin {
  if (r.domain === 'mcp') return 'ai';
  if ((r.domain === 'assets' && r.action === 'scan') || (r.domain === 'comfy' && r.action === 'launch') || /check/i.test(r.action)) return 'auto';
  return 'mine';
}
function category(row: Entry, kind: Group['kind']) {
  if (kind === 'bad') return JSON.stringify([kind,row.domain,row.action,row.titleEn,row.status]);
  if (kind === 'ai') return 'ai:' + row.target;
  return kind === 'auto' ? kind : row.domain === 'comfy' && row.action === 'execution' ? 'make' : row.domain + '/' + row.action;
}

export function timeline(items: Entry[], films: Film[], view: View, text: string, hasOlder: boolean) {
  const groups: Group[] = [], latest = new Map<string,Group>();
  let problems = 0, oldest = Infinity;
  for (const row of [...items].sort((a,b) => at(b) - at(a))) {
    const time = at(row), who = origin(row), bad = problem(row);
    if (bad) problems++;
    oldest = Math.min(oldest,time);
    if (view === 'bad' ? !bad : view !== 'all' && view !== who) continue;
    const kind = bad ? 'bad' : who;
    const key = dayKey(time) + ':' + category(row,kind);
    const prior = latest.get(key);
    if (prior && prior.from - time < 1800000) {
      prior.rows.push(row);
      prior.from = time;
    } else {
      const group: Group = { key, kind, rows:[row], at:time, from:time };
      latest.set(key,group);
      groups.push(group);
    }
  }
  if (view === 'all' || view === 'mine') {
    const q = text.trim().toLowerCase();
    for (const film of films) {
      const time = Date.parse(film.updatedAt);
      if (!film.film?.fileId || !time || (q ? !film.name?.toLowerCase().includes(q) : hasOlder && time < oldest)) continue;
      groups.push({ key:'film:'+film.id, kind:'mine', rows:[], film, at:time, from:time });
    }
  }
  const days: Day[] = [];
  for (const group of groups.sort((a,b) => b.at-a.at)) {
    const key = dayKey(group.at);
    if (days.at(-1)?.key !== key) days.push({key,at:group.at,groups:[]});
    days.at(-1)!.groups.push(group);
  }
  return { days, groups, problems };
}

export function heading(g: Group) {
  if (g.film) return { main:tr('Film','영화')+' “'+(g.film.name || tr('Film','영화'))+'”' };
  const first=g.rows[0], n=g.rows.length;
  const counts=new Map<string,number>();
  for (const row of g.rows) counts.set(title(row),(counts.get(title(row)) || 0)+1);
  const parts=[...counts].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([name,num])=>short(name)+(num>1?' '+num:'')).join(', ');
  const range=hm(g.from)+'–'+hm(g.at);
  const name=short(title(first))+(n>1?' '+n:'');
  if(g.kind==='auto')return {main:tr('Done on its own '+n+' — ','자동으로 한 일 '+n+' — ')+parts};
  if(g.kind==='ai')return {main:tr((first.target||'An outside AI')+' used the app',(first.target||'외부 AI')+'가 앱을 불렀어요'),sub:tr(n+' time'+(n>1?'s':''),n+'번'),tag:tr('outside AI','외부 AI')};
  if(g.kind==='bad')return {main:name,sub:[n>1?'':target(first),status(first)].filter(Boolean).join(' · ')};
  if(first.domain==='comfy'&&first.action==='execution')return {main:tr('Made '+n+' time'+(n>1?'s':''),'만들기 '+n+'번'),sub:parts+(n>1?' · '+range:'')};
  return {main:name,sub:n>1?range:target(first)};
}

// Only merge a continuous prefix in server order. Never derive a cursor from display timestamps.
export function refreshPage(old: Page | null, head: Page, opened?: ReadonlySet<string>): Page | null {
  if (!old || !head.nextCursor || !old.items.length) return head;
  const index = new Set(old.items.map(r=>r.id));
  const overlap = head.items.filter(r=>index.has(r.id));
  // A fresh first page is sufficient unless it would push an open record past the cursor.
  if (old.nextCursor && old.items.length<=head.items.length &&
      !old.items.slice(overlap.length).some(row=>opened?.has(row.id))) return head;
  if (!overlap.length || overlap.some((r,i)=>r.id!==old.items[i].id)) return null;
  const items = head.items.concat(old.items.slice(overlap.length));
  if (head.total-items.length !== old.total-old.items.length) return null;
  return {items, total:head.total, nextCursor:old.nextCursor};
}
