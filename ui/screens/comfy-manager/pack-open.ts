// What opens over the custom nodes board: one pack where it stands (its facts, what can be done with it, its nodes with
// their sockets, or its versions), and the same node of several packs side by side.
import { html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { BoardNode, BoardOverlap, BoardPack, NodeBoard, NodeVersions } from '../../data/comfy-types.ts';
import { say } from './board-text.ts';
import { ago, isUsed, nodesInOrder, socket, shortName, tint, usedFlows } from './board-view.ts';
import { safeLink } from './view.ts';

type Action = 'update' | 'parts' | 'back' | 'off' | 'on' | 'remove';
export type Doing = {
  act(action: string, pack: BoardPack): void; version(pack: BoardPack, item: NodeVersions['items'][number]): void; versions(pack: BoardPack): void; source(pack: BoardPack): void; own(): void;
  label(action: Action, pack: BoardPack): string; step(id: string): string; held(): boolean; close(): void; flow(id: string): string;
};
const kid = (node: BoardNode, delay = 0) => html`<div class="kid ${node.flows.length ? 'use' : ''}" style=${`animation-delay:${delay}s`}><b title=${node.type}>${node.title}</b>
  ${node.screen ? html`<div class="row">${say('screenNode')}</div>` : Array.from({ length: Math.max(1, node.in.length, node.out.length) }, (_, row) => html`<div class="row">${node.in[row] ? html`<i class="l" style=${`--c:var(${socket(node.in[row])})`}></i>${node.in[row]}` : ' '}
    ${node.out[row] ? html`<span>${node.out[row]}</span><i class="r" style=${`--c:var(${socket(node.out[row])})`}></i>` : nothing}</div>`)}</div>`;

export function openedPack(pack: BoardPack, at: { width: number; height: number; from: { left: number; top: number; width: number; height: number } | null; versions: NodeVersions | 'reading' | null; now: number; workflows: boolean }, doing: Doing) {
  const width = Math.min(1420, at.width - 150), height = Math.min(760, at.height - 80), box = at.from ?? { left: Math.max(90, (at.width - width) / 2 + 20), top: (at.height - height) / 2, width, height };
  const flows = usedFlows(pack).map(doing.flow).filter(Boolean), touched = ago(pack.at, at.now), step = doing.step(pack.id), off = pack.state === 'off', link = safeLink(pack.repository), used = pack.nodes.filter(node => node.flows.length).length;
  const facts: [string, string][] = [['version', pack.version], ['touched', touched ? say(touched.key, touched.values) : ''], ['maker', pack.maker], ['workflows', flows.length ? flows.join(', ') : at.workflows && !pack.own ? say('none') : ''], ['uses', used ? say('usesOf', { count: pack.nodes.length, used }) : '']];
  const button = (action: Action, lead = false) => html`<button type="button" class="bare b ${step ? '' : lead ? 'lead' : ''}" ?disabled=${doing.held()} @click=${() => doing.act(action, pack)}>${doing.label(action, pack)}</button>`;
  const kids = nodesInOrder(pack.nodes), half = [[], []] as [BoardNode, number][][], tall = [0, 0];
  kids.forEach((node, index) => { const side = tall[0] <= tall[1] ? 0 : 1; half[side].push([node, index]); tall[side] += 56 + 23 * Math.max(1, node.in.length, node.out.length); });
  const notices = [pack.failure ? pack.failure.text || say('brokenOther') : '', pack.stop?.text ?? '', pack.source === 'linked' ? say('linked') : '', pack.conflict ? say('conflict') : ''].filter(Boolean);
  return html`<section class="one ${at.from ? 'small' : ''}" aria-label=${pack.name} style=${`left:${box.left}px;top:${box.top}px;width:${box.width}px;height:${box.height}px;--t:var(${tint(pack)})`}><div class="in" style=${`width:${width}px;height:${height}px`}>
    <div class="facts"><h2>${pack.name}</h2><p>${pack.about || say('noAbout')}</p>
      <dl>${facts.filter(([, value]) => value).map(([key, value]) => html`<dt>${say(key)}</dt><dd title=${key === 'version' ? pack.head : key === 'workflows' ? value : ''}>${value}</dd>`)}</dl>
      ${pack.update?.notes ? html`<p class="notes">${say('whatsNew', { version: pack.update.version ?? '', notes: pack.update.notes })}</p>` : nothing}
      ${notices.map(text => html`<p class="notice">${text}</p>`)}
      ${pack.changed ? html`<p class="notice">${say('edited')} <button type="button" class="bare link" @click=${() => doing.source(pack)}>${say('see')}</button></p>` : nothing}</div>
    <div class="acts">${step ? html`<span class="b step" role="status">${step}</span>` : nothing}
      ${pack.update && !off ? button('update', true) : nothing}${pack.failure?.parts?.length ? button('parts', true) : nothing}${pack.back ? button('back') : nothing}
      ${off ? pack.can?.canEnable ? button('on', true) : nothing : pack.can?.canDisable ? button('off') : nothing}
      ${pack.can?.canChooseVersion ? html`<button type="button" class="bare b" @click=${() => doing.versions(pack)}>${say(at.versions ? 'versionsBack' : 'versions')}</button>` : nothing}
      ${link ? html`<a class="b" href=${link} target="_blank" rel="noopener noreferrer">GitHub</a>` : nothing}
      ${/^anythingwhatiwant$/i.test(pack.key) ? html`<button type="button" class="bare b" @click=${() => doing.own()}>${say('ownPack')}</button>` : nothing}
      ${pack.can?.canRemove ? button('remove') : nothing}
      <a class="soft" href="#activity/all?domain=comfy&scope=comfy-nodes">${say('output')}</a></div>
    <div class="kids">${at.versions === 'reading' ? html`<h5 role="status">${say('versionsRead')}</h5>`
      : at.versions ? html`<div class="versions">${at.versions.items.map(item => { const when = ago(item.at, at.now), now = (item.revision ?? item.version) === (at.versions as NodeVersions).current; return html`<div><b>${item.version || item.revision?.slice(0, 8)}</b><span>${when ? say(when.key, when.values) : ''}</span><p title=${item.notes}>${item.notes}</p>
          ${now ? html`<em>${say('versionNow')}</em>` : html`<button type="button" class="bare b" ?disabled=${doing.held()} @click=${() => doing.version(pack, item)}>${say('versionUse')}</button>`}</div>`; })}</div>`
      : html`<h5>${say(used ? 'kidsUsed' : pack.nodes.length ? 'kids' : 'kidsNone')}</h5><div class="halves">${half.map(side => html`<div>${repeat(side, ([node]) => node.type, ([node, index]) => kid(node, .1 + Math.min(index, 16) * .035))}</div>`)}</div>`}</div>
  </div></section>`;
}

export function sameNodes(group: BoardOverlap, board: NodeBoard, more: boolean, next: () => void, doing: Doing) {
  return html`<section class="twins"><h2>${say('twinTitle')}<small>${say('twinHelp')}</small></h2><div>${repeat(group.nodes, item => `${item.pack}/${item.type}`, ({ pack: key, type }, index) => {
    const pack = board.packs.find(item => item.key === key), node = pack?.nodes.find(item => item.type === type); if (!pack || !node) return nothing;
    const flows = node.flows.map(doing.flow).join('’, ‘'), other = pack.nodes.filter(item => item !== node && item.flows.length).length, step = doing.step(pack.id);
    return html`<div class="c" style=${`--t:var(${tint(pack)})`}>${kid(node, index * .07)}<p>${flows ? say('twinUsed', { flows }) : say('twinUnused')}</p><small>${say(other ? 'twinOther' : 'twinOnly', { pack: shortName(pack), count: other })}</small>
      ${isUsed(pack) ? nothing : html`<button type="button" class="bare b ${step ? 'step' : ''}" ?disabled=${doing.held() && !step} @click=${() => doing.act('off', pack)}>${step || say('twinOff')}</button>`}</div>`; })}</div>
    ${more ? html`<button type="button" class="bare b next" @click=${next}>${say('twinNext')}</button>` : nothing}</section>`;
}
