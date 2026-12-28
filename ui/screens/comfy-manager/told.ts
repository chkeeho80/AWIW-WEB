// What is said of one pack on the custom nodes screen: the sentence that stands beside its name, and, where it is opened,
// a few plain facts under it and what can be done. A pack of mine, one that can be installed, one a workflow lacks, one
// that was removed, an address and the same node in several packs all come as the same `Told`.
import { html, nothing, type TemplateResult } from 'lit';
import type { BoardPack, NodeVersions, RegistryNode, WorkflowLook } from '../../data/comfy-types.ts';
import { say } from './board-text.ts';
import { ago, isUsed, jo, type Need, nodesInOrder, plainText, ro, shortened, usedFlows } from './board-view.ts';
import { safeLink } from './view.ts';

export type Doing = {
  act(action: string, pack: BoardPack): void; version(pack: BoardPack, item: NodeVersions['items'][number]): void; show(view: View): void;
  hunt(flow?: string): void; source(pack: BoardPack): void; own(): void; label(action: 'off' | 'remove', pack: BoardPack): string; sure(action: string, pack: BoardPack): boolean; held: boolean; flow(id: string): string;
};
/** What an opened pack shows over the whole wall (its nodes, its versions, what ComfyUI wrote), or its maker's own words under the sentence. */
export type View = '' | 'kids' | 'versions' | 'output' | 'original';
type Part = TemplateResult | symbol;
/** `more` is only asked for while it is open. */
export type Told = { text: string; tone?: 'good' | 'bad' | ''; tag?: string; fresh?: boolean; title?: string; more(): unknown };

export const press = (label: string, run: () => void, { lead = false, off = false, sure = false, on = false, title = '' } = {}) => html`<button type="button" class="bare ${lead ? 'lead' : ''} ${sure ? 'sure' : ''} ${on ? 'on' : ''}" ?disabled=${off} title=${title} @click=${run}>${label}</button>`;
/** A sentence with the part that matters in bright letters. */
function bright(text: string, part: string | number) { const at = part === '' ? -1 : text.indexOf(String(part)); return at < 0 ? html`${text}` : html`${text.slice(0, at)}<b>${part}</b>${text.slice(at + String(part).length)}`; }
const acts = (...items: Part[]) => items.some(item => item !== nothing) ? html`<div class="acts">${items}</div>` : nothing;
const github = (link: string | null | undefined) => link ? html`<a href=${link} target="_blank" rel="noopener noreferrer">GitHub</a>` : nothing;
/** While it is being changed the sentence says what is done now. */
const working = (step: string): Told => ({ text: step, tone: 'good', more: () => html`<div class="facts"><p>${say('stepHelp')}</p></div>` });

const WRITTEN = new Set(['Anythingwhatiwant', 'AWIWACEStep15Edit']);
/** What a pack does: AWIW's own words for its own packs, else the maker's text, in Korean where it was put into it. */
export const wordsOf = (pack: { key?: string; about?: string }) => pack.key && WRITTEN.has(pack.key) ? '' : plainText(pack.about);
const doesWhat = (pack: { key?: string; about?: string }, korean: string | undefined) => pack.key && WRITTEN.has(pack.key) ? say('about.' + pack.key) : korean || shortened(plainText(pack.about));
const touched = (at: string | null | undefined, now: number) => { const when = ago(at, now); return !when ? '' : when.old ? say(when.key, when.values) : say('touched', { ago: say(when.key, when.values) }); };
/** The small facts in one line, and what more can be seen after them. */
const facts = (items: (Part | string)[], ...more: Part[]) => { const said = items.filter(item => item && item !== nothing); return html`<p>${said.length ? html`<span>${said.map((item, at) => html`${at ? ' · ' : ''}${item}`)}</span>` : nothing}${more}</p>`; };

export function toldPack(pack: BoardPack, at: { need: Need; view: View; versions: NodeVersions | null; step: string; done: string; now: number; korean: string | undefined; found: string[]; searching: boolean; workflows: boolean; caught: string }, doing: Doing): Told {
  const { need, view, now } = at, off = pack.state === 'off'; if (at.step) return working(at.step);
  const flows = usedFlows(pack).map(doing.flow).filter(Boolean), flow = doing.flow((need === 'found' ? at.caught : pack.stop?.flow) ?? ''), failure = pack.failure, part = failure?.parts?.[0]?.split(/[\s<>=!~[;]/)[0] || failure?.part || '';
  const parts = Boolean(failure?.parts?.length) || failure?.kind === 'missing' && failure.parts === null, version = pack.update?.version ?? '', wrong = need === 'broken' || need === 'stop' || need === 'found', about = doesWhat(pack, at.korean), only = pack.nodes.length === 1;
  const text = at.done || (need === 'broken' ? say(failure?.kind === 'missing' || parts ? 'missing' : failure?.kind === 'mismatch' ? 'mismatch' : 'brokenOther', { part })
    : need === 'stop' ? say(pack.stop?.since ? 'stopSince' : 'stop', { flow, i: jo(`‘${flow}’`, '이', '가') }) : need === 'found' ? say(flow ? 'caughtFlow' : 'caught', { flow, i: jo(`‘${flow}’`, '이', '가') })
      : about || (only ? say('onlyNode', { node: pack.nodes[0].title }) : pack.nodes.length ? say('nodesIn', { count: pack.nodes.length }) : say('kidsNone')));
  const fresh = need === 'update', tag = fresh ? version ? say('tag.new', { version }) : say('tag.newer') : off ? say('tag.off') : at.searching ? say('tag.here') : '';

  const more = () => {
    const back = press(say('goBack'), () => doing.show('')), output = failure?.trace || failure?.text || pack.stop?.text;
    if (view === 'kids') return html`<div class="kids ${pack.nodes.length < 6 ? 'one' : ''}">${nodesInOrder(pack.nodes).map(node => html`<span class=${node.flows.length ? 'use' : ''} title=${node.type}>${node.title}</span>`)}</div>${acts(back)}`;
    if (view === 'output') return html`<pre tabindex="0">${output}</pre>${acts(back)}`;
    if (view === 'versions') return html`${at.versions ? html`<div class="versions">${at.versions.items.map(item => { const when = ago(item.at, now), here = (item.revision ?? item.version) === at.versions!.current; return html`<div><b>${item.version || item.revision?.slice(0, 8)}</b><span>${when ? say(when.key, when.values) : ''}</span><p title=${item.notes}>${item.notes}</p>
      ${here ? html`<em>${say('versionNow')}</em>` : press(say('versionUse'), () => doing.version(pack, item), { off: doing.held })}</div>`; })}</div>` : html`<p class="wait" role="status">${say('versionsRead')}</p>`}${acts(back)}`;

    // One way out stands as the button; the rest are words beside it.
    const main = off ? 'on' : need === 'broken' ? parts ? 'parts' : pack.update ? 'update' : pack.back ? 'back' : 'off' : need === 'stop' ? pack.stop?.since && pack.back ? 'back' : pack.stop?.retry ? 'hunt' : '' : need === 'found' ? 'off' : pack.update ? 'update' : '';
    const can = { on: pack.can?.canEnable && off, off: pack.can?.canDisable && !off, update: Boolean(pack.update) && !off, back: Boolean(pack.back), parts, hunt: need === 'stop' && pack.stop?.retry, remove: pack.can?.canRemove };
    const label = (name: string) => name === 'off' || name === 'remove' ? doing.label(name, pack) : name === 'update' && version ? say('updateTo', { version, ro: ro(version) }) : name === 'back' ? pack.back?.version && wrong ? say('backTo', { version: pack.back.version, ro: ro(pack.back.version) }) : say('do.undo') : say(`do.${name}`);
    const way = (name: keyof typeof can, lead = false) => can[name] && (lead || name !== main) ? press(label(name), () => name === 'hunt' ? doing.hunt(pack.stop?.flow) : doing.act(name, pack), { lead, off: doing.held, sure: doing.sure(name, pack) }) : nothing;
    const notices = [pack.source === 'linked' ? say('linked') : '', pack.conflict ? say('conflict') : ''].filter(Boolean), calm = !wrong && !at.done, maker = at.korean && calm ? plainText(pack.about) : '';
    return html`${view === 'original' && maker ? html`<p class="orig">${maker}</p>` : nothing}<div class="facts">
      ${need === 'broken' && !at.done ? html`<p>${parts ? say('missingHelp') + ' ' : ''}${flows.length ? bright(say('cannotRun', { flows: flows.join(', ') }), flows.join(', ')) : ''}</p>` : nothing}
      ${wrong && !at.done && about ? html`<p>${about}</p>` : nothing}
      ${at.found.length ? html`<p>${bright(say('foundInside', { names: at.found.join(', ') }), at.found.join(', '))}</p>` : nothing}
      ${about || wrong || at.done || !pack.nodes.length ? nothing : html`<p>${say('noAbout')}</p>`}
      ${facts([pack.version ? bright(say('versionIs', { version: pack.version }), pack.version) : '', touched(pack.at, now), pack.maker, need === 'broken' ? '' : flows.length ? bright(say('usedIn', { flows: flows.join(', ') }), flows.join(', ')) : at.workflows && !pack.own ? say('usedNowhere') : '', (pack.seconds ?? 0) >= 2 ? say('seconds', { seconds: pack.seconds!.toFixed(1) }) : ''],
        pack.nodes.length && !(only && !about) ? press(say('kidsSee', { count: pack.nodes.length }), () => doing.show('kids')) : nothing, maker ? press(say(view === 'original' ? 'originalClose' : 'original'), () => doing.show(view === 'original' ? '' : 'original')) : nothing)}
      ${pack.update?.notes && !wrong ? html`<p>${say('whatsNew', { version, notes: shortened(plainText(pack.update.notes), 160) })}</p>` : nothing}
      ${notices.map(words => html`<p>${words}</p>`)}
      ${pack.changed ? html`<p>${say('edited')} ${press(say('see'), () => doing.source(pack))}</p>` : nothing}
      </div>
      ${acts(main ? way(main as keyof typeof can, true) : nothing, way('parts'), way('update'), way('back'), way('on'), way('off'), pack.can?.canChooseVersion ? press(say('versions'), () => doing.show('versions')) : nothing,
        output ? press(say('outputSee'), () => doing.show('output')) : nothing, /^anythingwhatiwant$/i.test(pack.key) ? press(say('ownPack'), doing.own) : nothing, github(safeLink(pack.repository)), way('remove'))}`;
  };
  return { text, tone: at.done ? 'good' : wrong ? 'bad' : '', tag: at.done || wrong ? '' : tag, fresh, title: wrong || at.done ? '' : plainText(pack.about), more };
}

/** One the Registry knows and that is not here. */
export function toldNew(row: RegistryNode, at: { now: number; korean: string | undefined; original: boolean; step: string; times: string }, doing: { held: boolean; install(): void; original(): void }): Told {
  if (at.step) return working(at.step);
  const maker = typeof row.publisher === 'string' ? row.publisher : row.publisher?.name || row.publisher?.id || '', written = plainText(row.description);
  return { text: doesWhat({ about: row.description }, at.korean) || say('nothingWritten', { name: row.name || row.id }), tag: at.times ? say('times', { count: at.times }) : '', title: written,
    more: () => html`${at.korean && at.original ? html`<p class="orig">${written}</p>` : nothing}<div class="facts">${facts([maker, touched(row.latest_version?.createdAt, at.now)], at.korean ? press(say(at.original ? 'originalClose' : 'original'), doing.original) : nothing)}</div>
      ${acts(press(say('do.install'), doing.install, { lead: true, off: doing.held, title: say('installRuns') }), github(safeLink(row.repository)))}` };
}
/** One a dropped workflow cannot do without. */
export const toldLack = (lack: WorkflowLook['packs'][number], at: { name: string; step: string; held: boolean }, install: () => void): Told => at.step ? working(at.step)
  : { text: say('lackUses', { name: at.name, node: lack.types[0] }), more: () => acts(press(say('lackOne'), install, { lead: true, off: at.held, title: say('installRuns') })) };
/** An address or a folder typed into the field. */
export const toldPlace = (git: boolean, at: { step: string; held: boolean }, install: () => void): Told => at.step ? working(at.step)
  : { text: say(git ? 'fromGit' : 'fromFolder'), more: () => html`<div class="facts"><p>${say('installRuns')}</p></div>${acts(press(say('do.install'), install, { lead: true, off: at.held }))}` };
/** One that was taken out: put back, or gone for good after a second press. */
export const toldGone = (when: string, at: { step: string; held: boolean; sure: boolean }, doing: { restore(): void; purge(): void }): Told => at.step ? working(at.step)
  : { text: when, more: () => acts(press(say('do.restore'), doing.restore, { lead: true, off: at.held }), press(say(at.sure ? 'purgeSure' : 'purge'), doing.purge, { off: at.held, sure: at.sure })) };
/** One of several packs with the same node: where it is used, so that one can be kept. */
export function toldTwin(pack: BoardPack, type: string, at: { step: string; korean: string | undefined }, doing: Doing): Told {
  if (at.step) return working(at.step);
  const flows = pack.nodes.find(node => node.type === type)?.flows.map(doing.flow).join(', ') ?? '', others = pack.nodes.length - 1;
  return { text: doesWhat(pack, at.korean), more: () => html`<div class="facts"><p>${flows ? bright(say('usedIn', { flows }), flows) : say('usedNowhere')}</p>${others ? html`<p>${say('twinOther', { count: others })}</p>` : nothing}<p>${touched(pack.at, Date.now())}</p></div>
    ${isUsed(pack) || pack.state === 'off' ? nothing : acts(press(say('twinOff'), () => doing.act('off', pack), { lead: true, off: doing.held }))}` };
}
