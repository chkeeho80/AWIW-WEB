// ⑤ New version: which version this is and whether a newer one waits, look for one, update and restart (its six
// stages and how far it is), what happens to the work, looking by itself when AWIW starts (this browser's choice), the
// last update and the release notes. Under it the Node.js AWIW runs on, looked for and changed apart from AWIW. The value is the one the shell watches too; this page only makes it read every 15 s.
import { css, html } from 'lit';
import '../../../parts/progress/progress.ts';
import { appUpdates, applyUpdate, checkForUpdate, checkOnStart, rereadUpdates, setCheckOnStart, watchUpdatesClosely } from '../../../data/app-updates.ts';
import { applyNode, checkNode, nodeUpdates } from '../../../data/node-updates.ts';
import { choices } from '../../../parts/choices.ts';
import { nodeView, updatesView } from '../view.ts';
import { Leaf, row } from '../rows.ts';
import { locale, say, tr } from '../text.ts';

const day = (iso?: string) => iso && Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleDateString(locale()) : '';
const moment = (iso: string | null) => iso && Number.isFinite(Date.parse(iso)) ? new Date(iso).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' }) : '';

/** Release notes as written: "- " lines become a list, "#" headings plain lines. */
function notes(text: string) {
  const parts: unknown[] = []; let list: string[] = [];
  const flush = () => { if (list.length) parts.push(html`<ul>${list.map(line => html`<li>${line}</li>`)}</ul>`); list = []; };
  for (const line of text.split(/\r?\n/)) {
    const bullet = /^\s*[-*+]\s+(.+)$/.exec(line);
    if (bullet) list.push(bullet[1]);
    else { flush(); if (line.trim()) parts.push(html`<p>${line.replace(/^#{1,6}\s+/, '')}</p>`); }
  }
  flush();
  return parts;
}

export class UpdatesPage extends Leaf {
  static styles = [...Leaf.styles, css`
    .stages { display: flex; flex-wrap: wrap; gap: 6px 22px; margin: 0 0 14px; padding: 0; list-style: none; font-size: var(--font-size-credit-note); color: var(--color-ink-subtle); }
    .stages li::before { content: ''; display: inline-block; width: 7px; height: 7px; margin-right: 8px; border-radius: 50%; background: var(--color-ink-faint); vertical-align: middle; }
    .stages [data-state=complete] { color: var(--color-ink-muted); } .stages [data-state=complete]::before { background: var(--color-ink-muted); }
    .stages [data-state=running] { color: var(--color-ink); } .stages [data-state=running]::before { background: var(--color-ink); }
    .stages [data-state=failed] { color: var(--color-danger); } .stages [data-state=failed]::before { background: var(--color-danger); }
    .node { margin: 0 0 calc(var(--credit) * 10); }
    awiw-progress { margin-bottom: 18px; max-width: 600px; }
    .notes { max-width: calc(var(--credit) * 900); font-size: var(--font-size-credit-note); line-height: var(--line-height-body); color: var(--color-ink-muted); }
    .notes :is(p, ul) { margin: 4px 0; } .notes ul { padding-left: 18px; }
    .notes h3 { margin: 14px 0 6px; font-size: var(--font-size-credit-label); font-weight: var(--weight-medium); color: var(--color-ink); }
  `];
  #watching: (() => void)[] = [];

  connectedCallback() {
    super.connectedCallback();
    this.#watching = [appUpdates.subscribe(() => this.requestUpdate()), nodeUpdates.subscribe(() => this.requestUpdate()), watchUpdatesClosely()];
  }
  disconnectedCallback() { super.disconnectedCallback(); for (const stop of this.#watching) stop(); }

  #onStart(on: boolean) {
    if (!setCheckOnStart(on)) this.context.toast(tr('scaleNotSaved'), { kind: 'error' });
    this.requestUpdate();
  }

  #node() {
    const view = nodeView({ value: nodeUpdates.get() });
    return row('Node.js', html`<p class="node" role="status">${view.current ?? ''}${view.next ? html` <span aria-hidden="true">→</span> <b>${view.next}</b>` : ''}${view.status
        ? html` <span class="dim">${say(view.status)}${view.percent === null ? '' : ` ${tr('percent', { percent: view.percent })}`}</span>` : ''}</p>
      ${view.problem ? html`<p class="warn" role="alert">${say(view.problem)}</p>` : ''}
      ${view.look || view.apply ? html`<div class="line">
        ${view.look ? html`<button type="button" class="act" data-action="node-check" ?disabled=${view.look.disabled} @click=${() => void checkNode()}>${tr('look')}</button>` : ''}
        ${view.apply ? html`<button type="button" class="act main" data-action="node-apply" ?disabled=${view.apply.disabled} @click=${() => void applyNode()}>${tr('nodeApply')}</button>` : ''}</div>` : ''}`,
      `${tr('nodeNote')}${view.busy ? ' ' + tr('nodeBusy') : ''}`);
  }

  render() {
    const value = appUpdates.get(), data = value.data, view = updatesView({ value, checkOnStart: checkOnStart() });
    const release = view.release, date = day(release?.publishedAt), tasks = data?.runtime?.activeTaskCount ?? 0, blockers = (data?.blockers ?? []) as { message?: string; code?: string }[];
    const owned = ((data?.runtime as { shutdownEffects?: { ownedComfy?: { name?: string }[] } } | undefined)?.shutdownEffects?.ownedComfy ?? []).map(item => item.name || 'ComfyUI');
    const tone = data?.status === 'error' || value.error ? 'bad' : ['available', 'succeeded', 'current'].includes(data?.status ?? '') ? 'good' : '';
    const running = view.stages?.find(stage => stage.status === 'running');
    return html`<div class="page">
      <p class="say">${view.channel ? html`<span class="dim" title=${tr('channelNote')}>${tr(`channel-${view.channel === 'preview' ? 'preview' : 'stable'}`)}</span>` : ''}${release
        ? html` <span aria-hidden="true">→</span> <b class="good">${release.version}</b>${date ? html` <span class="dim">${date}</span>` : ''}` : ''}${view.channel || release ? ' · ' : ''}<b class=${tone} role="status">${say(view.status)}</b></p>
      ${view.error || view.reason ? html`<p class="warn" role="alert">${view.error ? typeof view.error === 'string' ? view.error : say(view.error) : view.reason}</p>` : ''}
      ${data?.operation?.recovery?.pending ? html`<p class="warn" role="status">${tr('recoveryPending')}</p>` : ''}
      ${tasks || blockers.length ? html`<div class="warn" role="status">${tasks ? tr('tasksRunning', { count: tasks }) : ''}${blockers.length ? html`<ul>${blockers.map(item => html`<li>${item.message || item.code}</li>`)}</ul>` : ''}</div>` : ''}
      ${view.stages ? html`<ol class="stages" aria-label=${tr('stages')}>${view.stages.map(stage => html`<li data-state=${stage.status} aria-current=${stage.status === 'running' ? 'step' : 'false'}>${tr(stage.label)}</li>`)}</ol>
        <awiw-progress heading=${running ? tr(running.label) : say(view.status)} count=${view.percent === null ? tr('noPercent') : tr('percent', { percent: Math.floor(view.percent) })}
          .value=${view.percent ?? 0} .max=${view.percent === null ? 0 : 100} bar-label=${tr('progress')}></awiw-progress>` : ''}
      ${row(tr('update'), html`<div class="line">
          ${view.check.shown ? html`<button type="button" class="act" data-action="check" ?disabled=${view.check.disabled} @click=${() => void checkForUpdate()}>${tr('look')}</button>` : ''}
          <button type="button" class="act main" data-action="apply" ?disabled=${!view.apply || view.apply.disabled} @click=${() => void applyUpdate()}>${tr('apply')}</button>
          ${view.reread ? html`<button type="button" class="act" data-action="reread" @click=${() => rereadUpdates()}>${tr('reread')}</button>` : ''}
          ${view.reload ? html`<button type="button" class="act" data-action="reload" @click=${() => location.reload()}>${tr('reload')}</button>` : ''}
          <button type="button" class="act" data-action="tasks" @click=${() => this.context.navigate('tasks', 'all')}>${tr('seeTasks')}</button></div>`,
        `${tr('updateNote')}${owned.length ? ' ' + tr('updateComfy', { names: owned.join(', ') }) : ''} ${tr('updateFallback')}`)}
      ${this.#node()}
      ${row(tr('onStart'), html`${choices({ label: tr('onStart'), value: view.checkOnStart ? 'look' : 'skip', size: 'large', onPick: id => this.#onStart(id === 'look'),
        options: [{ id: 'look', label: tr('look') }, { id: 'skip', label: tr('doNotLook') }] })}`, tr('onStartNote'))}
      ${row(tr('lastUpdate'), view.outcome ? html`${view.outcome.version ?? '—'} <span class="dim">${moment(view.outcome.startedAt)} · ${say(view.outcome.result)}</span>` : html`<span class="dim">${tr('noHistory')}</span>`, null, 'fact')}
      <details class="more"><summary>${tr('notes')}</summary><div class="notes">${release?.notes
        ? html`<h3>${release.version} · ${tr('availableMark')}${date ? ` · ${date}` : ''}</h3>${release.name ? html`<p>${release.name}</p>` : ''}${notes(release.notes)}`
        : html`<h3>${tr('noNotes')}</h3><p>${tr('noNotesHelp')}</p>`}</div></details>
    </div>`;
  }
}
customElements.define('awiw-settings-updates', UpdatesPage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-updates': UpdatesPage } }
