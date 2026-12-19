// The environment board (under the environment's name at the top) and the environment's details window.
// The board lists the registered ComfyUIs to switch between and the ways to add one; the window shows where the
// chosen one lives and what can be done with it: edit its registration, remove it, make it the default for new work,
// import materials from another installation. Registration and installation open the old setup page (src/comfy.js).
import { LitElement, css, html } from 'lit';
import { applyMigration, removeEnvironment, reviewMigration, setDefaultEnvironment } from '../../data/comfy-environments.ts';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import { facts, factsStyles } from '../../parts/facts.ts';
import type { Question } from '../../parts/question/question.ts';
import '../../parts/question/question.ts';
import type { ComfyLauncher } from './launcher.ts';
import { tr } from './text.ts';
import type { EnvironmentView, Label } from './view.ts';

const label = (value: Label) => 'text' in value ? value.text : tr(value.key);

/** What the board's words do; the shell carries out the ones that leave the launcher. */
type BoardActions = { select(id: string): void; newInstallation(): void; addEnvironment(): void; details(migration: boolean): void };

export const boardStyles = css`
  .envs { display: grid; gap: 12px; padding-bottom: 10px; margin-bottom: 12px; border-bottom: 1px solid var(--color-line); }
  .card, .act {
    display: flex; gap: 10px; align-items: baseline; width: 100%; padding: 9px 14px; border-radius: var(--radius-12);
    font-size: var(--font-size-14); line-height: 1.45; color: var(--color-ink-muted); text-align: start;
    transition: background var(--duration-fast), color var(--duration-fast);
  }
  .card:hover, .act:hover { background: var(--color-line); color: var(--color-ink); }
  .card::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; transform: translateY(-1px); }
  .card[aria-pressed=true] { color: var(--color-ink); font-weight: var(--weight-medium); }
  .card[aria-pressed=true]::before { background: var(--color-accent); }
  .card > span { display: block; min-width: 0; }
  .card b { font-weight: var(--weight-bold); }
  .card small {
    display: block; max-width: 360px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    font-size: var(--font-size-12); font-weight: var(--weight-regular); color: var(--color-ink-subtle);
  }
  .envs hr { margin: 6px 0; border: 0; }
  .envs p { margin: 6px 14px 8px; font-size: var(--font-size-13); line-height: 1.55; color: var(--color-ink-subtle); }
`;

export function environmentBoard(view: EnvironmentView, on: BoardActions) {
  return html`<section class="envs" aria-label=${tr('environments')}>
    <nav aria-label=${tr('chooseEnvironment')}>${view.cards.map(card => html`<button type="button" class="card" aria-pressed=${card.current ? 'true' : 'false'}
        @click=${() => on.select(card.id)}><span><b>${card.name}</b><small title=${card.where}>${[tr(card.kind), ...(card.isDefault ? [tr('default')] : []),
        tr(card.connection), card.where].join(' · ')}</small></span></button>`)}</nav>
    <hr>
    <button type="button" class="act" title=${tr('newInstallationHelp')} @click=${on.newInstallation}>${tr('newInstallation')}</button>
    <button type="button" class="act" @click=${on.addEnvironment}>${tr('addEnvironment')}</button>
    <button type="button" class="act" @click=${() => on.details(true)}>${tr('importTitle')}</button>
    <button type="button" class="act" @click=${() => on.details(false)}>${tr('environmentDetails')}</button>
    <p>${tr('defaultEnvironmentHelp')}</p></section>`;
}

/** The inside of the details window (the window itself is the app's one window part, opened by the launcher). */
export class EnvironmentWindow extends LitElement {
  static properties = { view: { attribute: false }, screen: { attribute: false }, busy: { type: Boolean } };
  declare view: NonNullable<EnvironmentView['details']>;
  declare screen: ComfyLauncher;
  declare busy: boolean;

  constructor() { super(); this.busy = false; }

  // The old window's look (2026-12-17): facts as plain lines, actions as words, nothing boxed inside.
  static styles = [base, controls, factsStyles, css`
    :host { font-size: var(--font-size-14); line-height: 1.65; color: var(--color-ink-muted); }
    p { margin: 0; }
    .where { margin-bottom: 26px; }
    .actions { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px 30px; margin-bottom: 26px; }
    .word { color: var(--color-ink); }
    .word.danger { color: var(--color-danger); }
    awiw-question { margin-bottom: 26px; }
    .default { margin-bottom: 10px; }
    .builtin { display: flex; align-items: baseline; gap: 30px; }

    /* importing from another installation */
    .fold { margin-top: 26px; }
    .fold > summary { font-weight: var(--weight-medium); }
    .fold > div { padding-top: 10px; }
    .fold p { margin: 8px 0; max-width: 680px; }
    .sources-row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px 30px; margin: 16px 0; }
    .sources { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 22px; }
    .sources > span { color: var(--color-ink-subtle); }
    .items { display: grid; gap: 4px; margin: 14px 0; }
    .item { display: grid; grid-template-columns: 22px minmax(0, 1fr) auto; align-items: baseline; gap: 12px; padding: 7px 0; color: var(--color-ink); cursor: pointer; }
    .item input { align-self: center; width: 16px; height: 16px; margin: 0; accent-color: var(--color-accent); }
    .item small { margin-left: 12px; font-size: var(--font-size-13); color: var(--color-ink-subtle); }
    .apply { margin-top: 14px; }
    .result b { color: var(--color-ink); font-weight: var(--weight-medium); }
  `];

  render() {
    const view = this.view, busy = this.busy;
    return html`<div class="where">${facts(view.facts.map(fact => ({ label: tr(fact.key), value: fact.value })), '', 'mono')}</div>
      <div class="actions">
        <button type="button" class="word" ?disabled=${busy} @click=${() => this.screen.leave(() => this.screen.context.editRegistration())}>${tr('editRegistration')}</button>
        <button type="button" class="word" @click=${() => this.screen.context.navigate('comfy', 'workspace')}>${tr('workspace')}</button>
        <button type="button" class="word danger" ?disabled=${busy} @click=${this.#remove}>${tr('removeConnection')}</button></div>
      <awiw-question danger yes-label=${tr('removeConnection')} no-label=${tr('cancel')} text=${tr('removeQuestion')}></awiw-question>
      <div class="default">${view.setDefault
        ? html`<button type="button" class="word" ?disabled=${busy} @click=${this.#setDefault}>${tr('useDefaultEnvironment')}</button>`
        : html`<p>${tr('defaultEnvironmentHelp')}</p>`}</div>
      ${view.builtin ? html`<div class="builtin"><span>${tr('builtIn')} · ${tr(view.builtin)}</span>
        <button type="button" class="word" @click=${() => this.screen.leave(() => this.screen.context.showBuiltin())}>${tr('viewBuiltIn')}</button></div>` : ''}
      ${this.#migration()}`;
  }

  #migration() {
    const plan = this.view.migration;
    if (!plan) return '';
    const busy = plan.busy;
    return html`<details class="fold" ?open=${plan.open} @toggle=${(event: Event) => this.screen.setMigration({ open: (event.target as HTMLDetailsElement).open })}>
      <summary>${tr('importMaterials')}</summary><div>
        <p>${tr('importMaterialsHelp')}</p>
        <div class="sources-row"><div class="sources" role="group" aria-label=${tr('importSource')}><span>${tr('importSource')}</span>
            ${plan.sources.map(source => html`<button type="button" class="word" aria-pressed=${source.chosen ? 'true' : 'false'} ?disabled=${busy}
              @click=${() => this.screen.setMigration({ source: source.id, review: null, result: null, selected: new Set(), copy: new Set() })}>${source.name}</button>`)}</div>
          <button type="button" class="word" ?disabled=${busy} @click=${this.#review}>${tr('reviewImport')}</button></div>
        ${plan.items ? html`${plan.warnings.length ? html`<p>${plan.warnings.map((warning, index) => html`${index ? html`<br>` : ''}${warning}`)}</p>` : ''}
          <div class="items">${plan.items.map(item => html`<label class="item"><input type="checkbox" .checked=${item.checked} ?disabled=${busy}
              @change=${(event: Event) => this.#check(item.id, (event.target as HTMLInputElement).checked)}><span>${item.name}<small>${tr(item.kind)}</small></span>
            ${item.mode ? html`<button type="button" class="word" aria-label=${tr('importMode')} ?disabled=${busy}
              @click=${(event: Event) => { event.preventDefault(); this.#toggleCopy(item.id); }}>${tr(item.mode === 'copy' ? 'copyModels' : 'linkModels')}</button>` : ''}</label>`)}</div>
          <div class="apply"><button type="button" class="word" ?disabled=${!plan.canApply} @click=${this.#apply}>${tr('applyImport')}</button></div>` : ''}
        ${plan.result ? html`<div class="result" role="status"><b>${tr(plan.result.title)}</b>${plan.result.lines.map(line => html`<p>${label(line)}</p>`)}</div>` : ''}
      </div></details>`;
  }

  get #question() { return this.renderRoot.querySelector<Question>('awiw-question'); }

  #remove = async () => {
    const id = this.view.id;
    if (!(await this.screen.ask(tr('removeQuestion'), tr('removeConnection'), this.#question))) return;
    await this.screen.act(async () => {
      await removeEnvironment(id);
      await this.screen.context.environmentRemoved(id);
    }, true);
  };

  #setDefault = () => this.screen.act(async () => {
    await setDefaultEnvironment(this.view.id);
    await this.screen.context.environmentsChanged();
  }, true);

  #check(id: string, checked: boolean) {
    const selected = new Set(this.screen.migration.selected);
    if (checked) selected.add(id); else selected.delete(id);
    this.screen.setMigration({ selected });
  }

  #toggleCopy(id: string) {
    const copy = new Set(this.screen.migration.copy);
    if (copy.has(id)) copy.delete(id); else copy.add(id);
    this.screen.setMigration({ copy });
  }

  #review = () => this.#migrate(async () => {
    const source = this.view.migration!.source, review = await reviewMigration(source, this.view.id);
    this.screen.setMigration({ source, review, result: null, selected: new Set(), copy: new Set() });
  });

  #apply = () => this.#migrate(async () => {
    const memory = this.screen.migration, review = memory.review!;
    const items = review.items.filter(item => memory.selected.has(item.id))
      .map(item => item.kind === 'models' ? { id: item.id, mode: memory.copy.has(item.id) ? 'copy' as const : 'link' as const } : { id: item.id });
    this.screen.setMigration({ result: await applyMigration(review.id, items) });
  });

  /** Reviewing and importing wait for each other; a failure is a notice above the window, as before. */
  async #migrate(task: () => Promise<void>) {
    if (this.screen.migration.busy) return;
    this.screen.setMigration({ busy: true });
    try { await this.screen.act(task, true); } finally { this.screen.setMigration({ busy: false }); }
  }
}
customElements.define('awiw-environment-window', EnvironmentWindow);
declare global { interface HTMLElementTagNameMap { 'awiw-environment-window': EnvironmentWindow } }
