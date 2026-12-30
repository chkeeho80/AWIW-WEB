import { html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { enKo as tr } from '../../../shared/i18n.js';
import { activityProgressPercent } from '../../../shared/activity-progress.js';
import { facts } from '../../parts/facts.ts';
import { motionReduced } from '../../parts/base.ts';
import { selectBoard } from '../../../shared/board-selection.js';
import { filmSource, type Detail, type Entry, type Film } from '../../data/records.ts';
import { at, blockSize, dayLabel, elapsed, heading, hm, ko, origin, problem, short, status, target, title, type Group } from './timeline.ts';
import type { Session } from './session.ts';

export function warning(message: string, retry?: () => void) {
  return html`<p class="msg is-bad" role="alert">${message}
    ${retry ? html`<button @click=${retry}>${tr('Try again','다시 시도')}</button>` : nothing}</p>`;
}
export const reading = () => html`<p class="wait" role="status">${tr('Reading…','읽는 중…')}</p>`;

function commands(s: Session, row: Entry) {
  const slot=s.slots.get(row.id);
  if (slot?.failed) return warning(slot.failed,()=>s.load(row));
  const item=slot?.item;
  if (!item) return nothing;
  return item.controls.map(choice=>html`<button data-rd-control=${choice.action} ?disabled=${s.disabled(item)}
    @click=${()=>s.act(item,choice)}>${(ko()?choice.labelKo:choice.labelEn)||choice.labelEn||choice.action}</button>`);
}
function values(r: Detail) {
  const when=hm(Date.parse(r.startedAt||r.createdAt))+(r.finishedAt?' – '+hm(Date.parse(r.finishedAt)):'');
  const rows=[{label:tr('State','상태'),value:status(r)},{label:tr('When','시간'),value:when}];
  if (target(r)) rows.push({label:tr('For','대상'),value:target(r)});
  for (const f of r.detail.facts || []) {
    if (f.value!=null && f.value!=='') rows.push({label:(ko()?f.labelKo:f.labelEn)||f.labelEn||'',value:String(f.value)});
  }
  if (r.progress) rows.push({label:tr('Progress','진행'),value:r.progress.completed+' / '+r.progress.total});
  return facts(rows,'—');
}
function detail(s: Session, row: Entry) {
  const slot=s.slots.get(row.id);
  if (slot?.failed) return warning(slot.failed,()=>s.load(row));
  const item=slot?.item;
  if (!item) return reading();
  const d=item.detail;
  const message=(ko()?d.messageKo:d.messageEn)||d.message;
  const errors=(d.errors||[]).map(e=>typeof e==='string'?e:e?.target&&e.message?e.target+' · '+e.message:e?.message).filter(Boolean);
  return html`${values(item)}
    ${message?html`<p class="msg">${message}</p>`:nothing}
    ${errors.map(error=>html`<p class="msg is-bad">${error}</p>`)}
    <div class="go">${commands(s,row)}
      ${item.route?html`<a href=${item.route}>${tr('Open where it was done','한 곳 열기')}</a>`:nothing}</div>`;
}

function progress(s: Session, r: Entry) {
  const pct=s.work?.primary ? s.work.percent : activityProgressPercent(r);
  const from=r.startedAt||r.createdAt, after=(s.work?.total||0)-1;
  return html`<h2>${short(title(r))}</h2>
    <p>${origin(r)==='auto'?tr('Automatic · ','자동 · '):nothing}${target(r)?short(target(r)):status(r)}${r.status!=='running'&&target(r)?' · '+status(r):nothing}${r.status==='paused'?html`<time>${tr('since ','')}${dayLabel(Date.parse(from)).main}${tr('','부터')}</time>`:html`<time data-rd-clock=${from}>${elapsed(from)}</time>`}</p>
    ${pct==null&&r.status==='paused'?nothing:html`<div class=${pct==null?'bar is-open':'bar'} role="progressbar" aria-label=${title(r)} aria-valuenow=${pct??nothing}>
      <span style=${pct==null?nothing:'width:'+pct+'%'}></span></div>`}
    <div class="acts">${r.route?html`<a href=${r.route}>${tr('Open','열기')}</a>`:nothing}
      ${commands(s,r)}${after>0?html`<span>${tr(after+' more after it','그 뒤에 기다리는 일 '+after)}</span>`:nothing}</div>`;
}
export function now(s: Session) {
  const r=s.current, needs=s.needs.data?.items||[];
  const delayed=s.work?.stale||s.waiting.error;
  const pending=!s.work||(!s.work.primary&&!s.waiting.data)||!s.needs.data;
  const still=!r&&!needs.length&&!delayed&&!s.needs.error;
  return html`<section class=${still?'now is-still':'now'}><small>${tr('Now','지금')}</small>
    ${r ? progress(s,r) : still ? pending ? reading() : html`<p>${tr('Nothing is running.','돌아가는 일이 없어요.')}</p>` : nothing}
    ${delayed?warning(tr('Work status delayed.','작업 상태 갱신이 지연되고 있어요.')+(s.work?.observedAt?' '+hm(s.work.observedAt):''),()=>s.retry()):nothing}
    ${s.needs.error?warning(tr('Could not refresh problems.','문제 목록을 갱신하지 못했어요.')+(s.lastNeeds?' '+hm(s.lastNeeds):''),()=>s.retry()):nothing}
    ${repeat(needs,row=>row.id,row=>html`<div class="need"><span>${short(title(row))}${target(row)?' — '+target(row):''} · ${status(row)}</span>
      <button data-rd-jump=${row.id} ?disabled=${!!s.needs.error} @click=${()=>{s.choose('bad');void s.find(row.id);}}>${tr('See it','자세히')}</button></div>`)}
  </section>`;
}

function filmLink(s: Session, film: Film, second?: number) {
  const select=(event:Event)=>{
    try { selectBoard(film.id); }
    catch { event.preventDefault();s.warn(tr('Cannot select this film.','영화를 선택하지 못했어요.')); }
  };
  const open=tr('Open the film','영화 열기');
  if (second===undefined) return html`<a href="#director/canvas" @click=${select}>${open}</a>`;
  return html`<a class="shot" href="#director/canvas" @click=${select} aria-label=${open+' '+film.name+' '+second+tr('s','초')}>
    <video @error=${(e:Event)=>{(e.currentTarget as HTMLVideoElement).hidden=true;}}
      @loadeddata=${(e:Event)=>{(e.currentTarget as HTMLVideoElement).hidden=false;}} .muted=${true} playsinline loop preload="metadata" src=${filmSource(film,second)}
      @mouseenter=${(e:Event)=>{if(!motionReduced())void (e.currentTarget as HTMLVideoElement).play().catch(()=>{});}}
      @mouseleave=${(e:Event)=>(e.currentTarget as HTMLVideoElement).pause()}></video><span>${open}</span></a>`;
}

function rows(s: Session, g: Group) {
  const start=s.offset(g), end=Math.min(start+blockSize,g.rows.length);
  return html`<div class="rows">
    ${repeat(g.rows.slice(start,end),r=>r.id,r=>{
      const open=s.selected.has(r.id);
      return html`<div class=${'row'+(open?' is-open':'')+(problem(r)?' is-bad':'')}>
        <button data-id=${r.id} data-rd-row=${r.id} aria-expanded=${open} @click=${()=>s.toggleRow(g,r.id)}>
          <time>${hm(at(r))}</time><b>${short(title(r))}</b><span>${target(r)}</span><i>${status(r)}</i>
        </button>${open?html`<div class="in">${detail(s,r)}</div>`:nothing}</div>`;
    })}
    ${g.rows.length>blockSize?html`<div class="go">
      <button ?disabled=${!start} @click=${()=>s.toggle(g,start-blockSize)}>${tr('Previous','이전')}</button>
      <span>${start+1}–${end} / ${g.rows.length}</span>
      <button ?disabled=${end===g.rows.length} @click=${()=>s.toggle(g,end)}>${tr('Next','다음')}</button></div>`:nothing}</div>`;
}

function entry(s: Session, g: Group, index: number) {
  const open=!!s.anchor(g), head=heading(g), film=g.film, single=g.rows.length===1;
  return html`<div class=${'it is-'+(g.kind==='auto'?'quiet':g.kind)+(open?' is-open':'')} style=${'--i:'+Math.min(index,10)}>
    <time>${hm(g.at)}</time><button class="h" data-rd-open=${film?g.key:'g:'+g.rows[0].id} data-id=${single?g.rows[0].id:nothing} aria-expanded=${open} @click=${()=>s.toggle(g)}>
      <b>${head.main}</b>${head.tag?html`<span class="tag">${head.tag}</span>`:nothing}${head.sub?html`<em>${head.sub}</em>`:nothing}</button>
    ${film?html`<div class="shots">${[1.5,9,17,25].map(t=>filmLink(s,film,t))}</div>`:nothing}
    ${open?html`<div class="in">${film?html`<div class="go">${filmLink(s,film)}</div>`:single?detail(s,g.rows[0]):rows(s,g)}</div>`:nothing}</div>`;
}
export function located(s: Session) {
  return s.pinned?html`<section class="pin"><small>${tr('Located record','찾은 기록')}</small><h3 tabindex="-1" data-id=${s.pinned.id}>${title(s.pinned)} · ${dayLabel(at(s.pinned)).full}</h3>
    ${detail(s,s.pinned)}</section>`:nothing;
}
export function days(s: Session) {
  // New records join a group at its front, so its oldest record is what stays the same.
  return html`${repeat(s.list.days,d=>d.key,d=>{
      const label=dayLabel(d.at);
      return html`<section class="day"><h3>${label.main}<small>${label.full}</small></h3>
        ${repeat(d.groups,g=>g.film?g.key:g.rows.at(-1)!.id,(g,i)=>entry(s,g,i))}</section>`;
    })}`;
}
