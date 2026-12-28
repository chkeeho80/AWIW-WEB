// What is said at the right of the custom nodes screen about the one that is pointed at: one large sentence, a few plain
// facts under it, and what can be done. Every subject speaks through the same `speech`: a pack of mine, one that can be
// installed, one a workflow lacks, or the same node in several packs.
import { html, nothing, type TemplateResult } from 'lit';
import { keyed } from 'lit/directives/keyed.js';
import type { BoardPack, NodeBoard, NodeVersions, RegistryNode } from '../../data/comfy-types.ts';
import { say } from './board-text.ts';
import { ago, isUsed, jo, type Need, nodesInOrder, plainText, ro, shortened, shortName, sizeOf, twinWords, usedFlows } from './board-view.ts';
import { safeLink } from './view.ts';

export type Doing = {
  act(action: string, pack: BoardPack): void; version(pack: BoardPack, item: NodeVersions['items'][number]): void; show(view: View): void;
  hunt(flow?: string): void; source(pack: BoardPack): void; own(): void; label(action: 'off' | 'remove', pack: BoardPack): string; sure(action: string, pack: BoardPack): boolean; held: boolean; flow(id: string): string;
};
/** What stands in place of the sentence: the nodes inside, the versions, or what ComfyUI wrote. */
export type View = '' | 'kids' | 'versions' | 'output' | 'original';
type Part = TemplateResult | symbol;

const spoken = (text: string) => text.split(/(?<= )/).map((word, at) => html`<span style=${`--n:${Math.min(at, 30)}`}>${word}</span>`);
/** `id` is the subject: with another one, or another sentence, all of it comes in anew; else only what changed does. */
export const speech = ({ id, note = '', count, text = '', tone = '', title = '', body, acts = [] }: { id: string; note?: string; count?: number; text?: string; tone?: string; title?: string; body?: unknown; acts?: Part[] }) => keyed(`${id}|${text}`, html`<div class="told">
  ${note ? html`<p class="note">${note}</p>` : nothing}${count ? html`<div class="count" aria-hidden="true">${count}</div>` : nothing}${text ? html`<h1 class="${sizeOf(text)} ${tone}" title=${title}>${spoken(text)}</h1>` : nothing}
  ${body ?? nothing}${acts.some(item => item !== nothing) ? html`<div class="acts">${acts}</div>` : nothing}</div>`);
export const press = (label: string, run: () => void, { lead = false, off = false, sure = false, title = '' } = {}) => html`<button type="button" class="bare ${lead ? 'lead' : ''} ${sure ? 'sure' : ''}" ?disabled=${off} title=${title} @click=${run}>${label}</button>`;
/** A sentence with the part that matters in bright letters. */
export function bright(text: string, part: string | number) { const at = part === '' ? -1 : text.indexOf(String(part)); return at < 0 ? html`${text}` : html`${text.slice(0, at)}<b>${part}</b>${text.slice(at + String(part).length)}`; }

const WRITTEN = new Set(['Anythingwhatiwant', 'AWIWACEStep15Edit']);
/** What a pack does: AWIW's own words for its own packs, else the maker's text, in Korean where it was put into it. */
export const wordsOf = (pack: { key?: string; about?: string }) => pack.key && WRITTEN.has(pack.key) ? '' : plainText(pack.about);
const doesWhat = (pack: { key?: string; about?: string }, korean: string | undefined) => pack.key && WRITTEN.has(pack.key) ? say('about.' + pack.key) : korean || shortened(plainText(pack.about));
const touched = (at: string | null | undefined, now: number) => { const when = ago(at, now); return !when ? '' : when.old ? say(when.key, when.values) : say('touched', { ago: say(when.key, when.values) }); };
const facts = (items: (Part | string)[]) => { const all = items.filter(item => item && item !== nothing); return all.length ? html`<p>${all.map((item, at) => html`${at ? ' · ' : ''}${item}`)}</p>` : nothing; };

export function toldPack(pack: BoardPack, at: { need: Need; view: View; versions: NodeVersions | null; step: string; done: string; now: number; korean: string | undefined; found: string[]; workflows: boolean; caught: string }, doing: Doing) {
  const { need, view, now } = at, off = pack.state === 'off', id = pack.id, link = safeLink(pack.repository), own = /^anythingwhatiwant$/i.test(pack.key);
  if (at.step) return speech({ id, text: at.step, tone: 'good', body: html`<div class="facts"><p>${say('stepHelp')}</p></div>` });
  const flows = usedFlows(pack).map(doing.flow).filter(Boolean), flow = doing.flow((need === 'found' ? at.caught : pack.stop?.flow) ?? ''), failure = pack.failure, part = failure?.parts?.[0]?.split(/[\s<>=!~[;]/)[0] || failure?.part || '';
  const parts = Boolean(failure?.parts?.length) || failure?.kind === 'missing' && failure.parts === null, version = pack.update?.version ?? '';
  // One way out stands as the button; the rest are words beside it.
  const main = off ? 'on' : need === 'broken' ? parts ? 'parts' : pack.update ? 'update' : pack.back ? 'back' : 'off' : need === 'stop' ? pack.stop?.since && pack.back ? 'back' : pack.stop?.retry ? 'hunt' : '' : need === 'found' ? 'off' : pack.update ? 'update' : '';
  const can = { on: pack.can?.canEnable && off, off: pack.can?.canDisable && !off, update: Boolean(pack.update) && !off, back: Boolean(pack.back), parts, hunt: need === 'stop' && pack.stop?.retry, remove: pack.can?.canRemove };
  const label = (name: string) => name === 'off' || name === 'remove' ? doing.label(name, pack) : name === 'update' && version ? say('updateTo', { version, ro: ro(version) }) : name === 'back' ? pack.back?.version && ['broken', 'stop', 'found'].includes(need) ? say('backTo', { version: pack.back.version, ro: ro(pack.back.version) }) : say('do.undo') : say(`do.${name}`);
  const way = (name: keyof typeof can, lead = false) => can[name] && (lead || name !== main) ? press(label(name), () => name === 'hunt' ? doing.hunt(pack.stop?.flow) : doing.act(name, pack), { lead, off: doing.held, sure: doing.sure(name, pack) }) : nothing;
  const acts = [main ? way(main as keyof typeof can, true) : nothing, way('parts'), way('update'), way('back'), way('on'), way('off'),
    pack.can?.canChooseVersion ? press(say(view === 'versions' ? 'goBack' : 'versions'), () => doing.show(view === 'versions' ? '' : 'versions')) : nothing,
    failure?.trace || failure?.text || pack.stop?.text ? press(say(view === 'output' ? 'goBack' : 'outputSee'), () => doing.show(view === 'output' ? '' : 'output')) : nothing,
    own ? press(say('ownPack'), doing.own) : nothing, link ? html`<a href=${link} target="_blank" rel="noopener noreferrer">GitHub</a>` : nothing, way('remove')];

  if (view === 'kids') return speech({ id: id + '/kids', note: say('kidsCount', { count: pack.nodes.length }), body: html`<div class="kids ${pack.nodes.length > 30 ? 'lots' : ''}">${nodesInOrder(pack.nodes).map((node, n) => html`<span class=${node.flows.length ? 'use' : ''} title=${node.type} style=${`--n:${Math.min(n, 40)}`}>${node.title}</span>`)}</div>`, acts: [press(say('goBack'), () => doing.show(''))] });
  if (view === 'versions') return speech({ id: id + '/versions', note: say(at.versions ? 'versions' : 'versionsRead'), body: at.versions ? html`<div class="versions">${at.versions.items.map(item => { const when = ago(item.at, now), here = (item.revision ?? item.version) === at.versions!.current; return html`<div><b>${item.version || item.revision?.slice(0, 8)}</b><span>${when ? say(when.key, when.values) : ''}</span><p title=${item.notes}>${item.notes}</p>
      ${here ? html`<em>${say('versionNow')}</em>` : press(say('versionUse'), () => doing.version(pack, item), { off: doing.held })}</div>`; })}</div>` : nothing, acts: [press(say('goBack'), () => doing.show(''))] });

  const wrong = need === 'broken' || need === 'stop' || need === 'found', about = doesWhat(pack, view === 'original' ? undefined : at.korean), only = pack.nodes.length === 1;
  const text = at.done || (need === 'broken' ? say(failure?.kind === 'missing' || parts ? 'missing' : failure?.kind === 'mismatch' ? 'mismatch' : 'brokenOther', { part })
    : need === 'stop' ? say(pack.stop?.since ? 'stopSince' : 'stop', { flow, i: jo(`‘${flow}’`, '이', '가') }) : need === 'found' ? say(flow ? 'caughtFlow' : 'caught', { flow, i: jo(`‘${flow}’`, '이', '가') })
      : about || (only ? say('onlyNode', { node: pack.nodes[0].title }) : pack.nodes.length ? say('nodesIn', { count: pack.nodes.length }) : say('kidsNone')));
  const notices = [pack.source === 'linked' ? say('linked') : '', pack.conflict ? say('conflict') : ''].filter(Boolean);
  return speech({ id, note: off ? say('isOff') : '', text, tone: at.done ? 'good' : wrong ? 'bad' : '', title: wrong || at.done ? '' : plainText(pack.about), acts, body: html`<div class="facts">
    ${need === 'broken' && !at.done ? html`<p>${parts ? say('missingHelp') + ' ' : ''}${flows.length ? bright(say('cannotRun', { flows: flows.join(', ') }), flows.join(', ')) : ''}</p>` : nothing}
    ${wrong && !at.done && about ? html`<p>${about}</p>` : nothing}
    ${at.found.length ? html`<p>${bright(say('foundInside', { names: at.found.join(', ') }), at.found.join(', '))}</p>` : nothing}
    ${facts([pack.version ? bright(say('versionIs', { version: pack.version }), pack.version) : '', touched(pack.at, now), pack.maker, need === 'broken' ? '' : flows.length ? bright(say('usedIn', { flows: flows.join(', ') }), flows.join(', ')) : at.workflows && !pack.own ? say('usedNowhere') : '', (pack.seconds ?? 0) >= 2 ? say('seconds', { seconds: pack.seconds!.toFixed(1) }) : ''])}
    ${pack.update?.notes && !wrong ? html`<p>${say('whatsNew', { version, notes: shortened(plainText(pack.update.notes), 160) })}</p>` : nothing}
    ${notices.map(words => html`<p>${words}</p>`)}
    ${pack.changed ? html`<p>${say('edited')} ${press(say('see'), () => doing.source(pack))}</p>` : nothing}
    <p>${about || wrong || at.done ? '' : say('noAbout') + ' '}${pack.nodes.length && !(only && !about) ? press(say('kidsSee', { count: pack.nodes.length }), () => doing.show('kids')) : nothing}
      ${at.korean && !wrong && !at.done ? press(say(view === 'original' ? 'inKorean' : 'original'), () => doing.show(view === 'original' ? '' : 'original')) : nothing}</p>
    ${view === 'output' ? html`<pre tabindex="0">${failure?.trace || failure?.text || pack.stop?.text}</pre>` : nothing}</div>` });
}

/** One the Registry knows and that is not here. */
export function toldNew(row: RegistryNode, at: { now: number; korean: string | undefined; original: boolean; step: string; times: string }, doing: { held: boolean; install(): void; original(): void }) {
  const link = safeLink(row.repository), maker = typeof row.publisher === 'string' ? row.publisher : row.publisher?.name || row.publisher?.id || '', name = row.name || row.id;
  if (at.step) return speech({ id: 'new/' + row.id, text: at.step, tone: 'good', body: html`<div class="facts"><p>${say('stepHelp')}</p></div>` });
  return speech({ id: 'new/' + row.id, text: doesWhat({ about: row.description }, at.original ? undefined : at.korean) || say('nothingWritten', { name }), title: plainText(row.description),
    body: html`<div class="facts">${facts([maker, touched(row.latest_version?.createdAt, at.now), at.times ? bright(say('times', { count: at.times }), at.times) : ''])}
      ${at.korean ? html`<p>${press(say(at.original ? 'inKorean' : 'original'), doing.original)}</p>` : nothing}</div>`,
    acts: [press(say('do.install'), doing.install, { lead: true, off: doing.held, title: say('installRuns') }), link ? html`<a href=${link} target="_blank" rel="noopener noreferrer">GitHub</a>` : nothing] });
}

/** The same node in several packs, side by side: where each is used, so that one can be kept. */
export function toldTwins(board: NodeBoard, at: { twin: number; korean: boolean; step(id: string): string }, doing: Doing & { next(): void; close(): void }) {
  const group = board.overlaps[at.twin], words = twinWords(group.words, at.korean);
  return speech({ id: 'twins', text: say(group.nodes.length === 2 ? 'twinBoth' : 'twinAll', { words, count: group.nodes.length }), acts: [board.overlaps.length > 1 ? press(say('twinNext'), doing.next) : nothing, press(say('close'), doing.close)],
    body: html`<div class="twins">${group.nodes.map(({ pack: key, type }) => {
      const pack = board.packs.find(item => item.key === key), node = pack?.nodes.find(item => item.type === type); if (!pack || !node) return nothing;
      const flows = node.flows.map(doing.flow).join(', '), others = pack.nodes.length - 1, step = at.step(pack.id);
      return html`<div><h2>${shortName(pack)}</h2><p>${flows ? bright(say('usedIn', { flows }), flows) : say('usedNowhere')}</p>${others ? html`<p>${say('twinOther', { count: others })}</p>` : nothing}<p>${touched(pack.at, Date.now())}</p>
        ${isUsed(pack) ? nothing : step ? html`<p class="good">${step}</p>` : press(say('twinOff'), () => doing.act('off', pack), { off: doing.held })}</div>`; })}</div>` });
}
