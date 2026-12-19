// What the launcher's three settings windows hold: model folders, advanced settings, presets. The window itself
// (title, close, Esc, focus) is the app's one window part (awiw-dialog); this element is its inside.
// Changes go into the screen's draft; nothing here is saved except the preset actions (save, overwrite, default,
// delete) and a new model-folder YAML, which the server writes when a folder is added.
import { LitElement, css, html, type PropertyValues } from 'lit';
import { createModelPathsConfig, importLaunchScript, presetAction, previewLaunch } from '../../data/comfy-launch-options.ts';
import type { LaunchConfig, LaunchOptions, LaunchPlan, ModelPathConfig } from '../../data/comfy-types.ts';
import { base } from '../../parts/base.ts';
import { controls } from '../../parts/controls.ts';
import type { ChooseFolder } from '../../parts/folder-field/folder-field.ts';
import type { Question } from '../../parts/question/question.ts';
import '../../parts/folder-field/folder-field.ts';
import '../../parts/question/question.ts';
import { defaultModelsFolder, linkedConfigs, linkedFolder, samePath, selectedPreset } from './draft.ts';
import type { ComfyLauncher } from './launcher.ts';
import { tr, warningText } from './text.ts';

export type Panel = 'paths' | 'advanced' | 'presets';
const quote = (args: readonly string[]) => args.map(value => /\s|"/.test(value) ? JSON.stringify(value) : value).join(' ');
const folderNames = (entry: ModelPathConfig) => entry.folders?.length ? entry.folders : entry.folder ? [entry.folder] : [];

/** Folders grouped under their parent: the parent path once, then each folder's own name. */
function shelves(folders: readonly string[]) {
  const groups = new Map<string, string[][]>();
  for (const folder of folders) {
    const clean = folder.replace(/[\\/]+$/, ''), cut = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
    const root = cut > 2 ? clean.slice(0, cut) : '', kind = cut > 2 ? clean.slice(cut + 1) : clean;
    groups.set(root, [...(groups.get(root) ?? []), [kind, folder]]);
  }
  return [...groups].map(([root, kinds]) => html`<div class="shelf">${root ? html`<span class="shelf-root">${root}</span>` : ''}
    <span class="kinds">${kinds.map(([kind, folder]) => html`<code title=${folder}>${kind}</code>`)}</span></div>`);
}

export class LauncherWindow extends LitElement {
  static properties = {
    panel: {}, screen: { attribute: false }, tick: { attribute: false }, draft: { attribute: false }, options: { attribute: false },
    busy: { type: Boolean }, notice: {}, error: {},
    presetName: { state: true }, scriptPath: { state: true }, preview: { state: true }, picking: { state: true },
  };
  declare panel: Panel;
  declare screen: ComfyLauncher;
  /** Changes whenever the screen draws, so this inside draws with it. */
  declare tick: number;
  declare draft: LaunchConfig;
  declare options: LaunchOptions | null;
  declare busy: boolean;
  declare notice: string;
  declare error: string;
  declare presetName: string;
  declare scriptPath: string;
  /** The checked command line and its notes ("Preview", or after reading a script). */
  declare preview: LaunchPlan | null;
  declare picking: boolean;
  #presetId: string | undefined = undefined;

  constructor() {
    super();
    this.panel = 'paths'; this.tick = 0; this.options = null; this.busy = false; this.notice = ''; this.error = '';
    this.presetName = ''; this.scriptPath = ''; this.preview = null; this.picking = false;
  }

  // The old second look of these windows (2026-12-17): one calm sheet, nothing boxed inside; actions are words, the lime button is the one to press.
  static styles = [base, controls, css`
    :host { font-size: var(--font-size-14); line-height: 1.7; color: var(--color-ink-muted); }
    p { margin: var(--spacing-8) 0; overflow-wrap: break-word; word-break: keep-all; }
    h3 { margin: 0 0 var(--spacing-8); font-size: var(--font-size-13); font-weight: var(--weight-regular); color: var(--color-ink-subtle); }
    code, pre { font: var(--font-size-13) var(--font-family-mono); line-height: 1.7; color: var(--color-ink); overflow-wrap: anywhere; white-space: pre-wrap; }
    small { font-size: var(--font-size-12); color: var(--color-ink-subtle); }
    .notice { margin: var(--spacing-8) 0 20px; color: var(--color-success); }
    .error { margin: 0 0 18px; color: var(--color-danger); }
    .warning { color: var(--color-progress); font-weight: var(--weight-medium); }
    .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 30px; margin: 22px 0 6px; }
    .word { color: var(--color-ink); }
    .word.danger { color: var(--color-danger); }

    /* model folders: sections one under another */
    section.folders { padding-top: 26px; }
    section.folders:first-child { padding-top: 0; }
    .default-path { display: block; font-size: var(--font-size-16); line-height: 1.5; }
    ul { list-style: none; margin: 18px 0 6px; padding: 0; display: grid; gap: 22px; }
    li { display: flex; justify-content: space-between; align-items: baseline; gap: 30px; }
    .link { display: grid; gap: 6px; min-width: 0; flex: 1; }
    .shelf { display: grid; gap: 2px; }
    .shelf + .shelf { margin-top: 10px; }
    .shelf-root { font: var(--font-size-14) var(--font-family-mono); line-height: 1.5; color: var(--color-ink); overflow-wrap: anywhere; }
    .kinds { display: flex; flex-wrap: wrap; gap: 2px 14px; }
    .kinds code { color: var(--color-info); opacity: .8; }
    details.fold { margin-top: 14px; }
    details.fold > summary { font-size: var(--font-size-13); }
    details.fold > :not(summary) { margin-top: var(--spacing-12); }

    /* advanced */
    section.box { display: grid; gap: var(--spacing-12); padding-top: 26px; }
    section.box:first-child { padding-top: 0; }
    .switch { color: var(--color-ink); }
    .review { margin-top: 18px; }
    .review pre { margin: 0; font-size: var(--font-size-14); line-height: 1.75; }
    .review p { margin: 12px 0 0; }

    /* presets: names, not tiles */
    .presets { margin: 0 0 26px; }
    .preset { display: flex; align-items: baseline; gap: 14px; padding: 9px 0; text-align: start; }
    .preset::before { content: ''; flex: none; align-self: center; width: 8px; height: 8px; border-radius: 50%; background: var(--color-line-strong); }
    .preset b { font-size: var(--font-size-22); font-weight: var(--weight-medium); letter-spacing: -.02em; color: var(--color-ink-muted); overflow-wrap: anywhere; transition: color var(--duration-fast); }
    .preset:hover b, .preset[aria-pressed=true] b { color: var(--color-ink); }
    .preset[aria-pressed=true]::before { background: var(--color-accent); filter: drop-shadow(0 0 6px var(--color-accent)); }
    awiw-question { margin: 14px 0; }
  `];


  protected willUpdate(changed: PropertyValues<this>) {
    // Opening the presets window starts with the selected preset's name; a built-in preset has none.
    const preset = selectedPreset(this.options);
    if (changed.has('panel') || preset?.id !== this.#presetId) {
      this.#presetId = preset?.id;
      this.presetName = preset && !preset.builtin ? preset.name : '';
      this.preview = null;
    }
    if (changed.has('draft') && changed.get('draft')) this.preview = null;
  }

  render() {
    return html`${this.notice ? html`<p class="notice" role="status">${this.notice}</p>` : ''}${this.error ? html`<p class="error" role="alert">${this.error}</p>` : ''}
      ${this.panel === 'paths' ? this.#paths() : this.panel === 'advanced' ? this.#advanced() : this.#presets()}`;
  }

  get #choose(): ChooseFolder {
    const root = this.screen.environmentRoot.replace(/[\\/]+$/, '');
    return request => this.screen.folderChooser({ ...request, initialPath: request.initialPath || (root ? `${root}/${request.title === tr('outputDirectory') ? 'output' : 'models'}` : '') });
  }

  /* ---------- model folders ---------- */

  #paths() {
    const draft = this.draft, options = this.options, root = this.screen.environmentRoot, defaultPath = defaultModelsFolder(options, root);
    const automatic = options?.modelPaths.automaticConfigs ?? [], added = linkedConfigs(draft, options);
    const row = (entry: ModelPathConfig, isAutomatic: boolean) => {
      const folders = folderNames(entry), categories = entry.categories ?? [];
      const caption = [tr(isAutomatic ? 'automaticModelConfig' : entry.managed ? 'managedModelConfig' : 'externalModelConfig'),
        ...(categories.length ? [tr('modelCategoryCount', { count: categories.length })] : [])].join(' · ');
      return html`<li><div class="link">${shelves(folders.length ? folders : [entry.path])}
          <small>${caption}${entry.exists === false ? html` · <b class="warning">${tr('missingModelConfig')}</b>` : entry.readable === false ? ` · ${tr('unreadModelConfig')}` : ''}</small></div>
        ${isAutomatic ? '' : html`<button type="button" class="word danger" ?disabled=${this.busy} aria-label=${`${tr('unlinkModelFolder')}: ${folders.join(', ') || entry.path}`}
          @click=${() => this.#unlink(entry.path)}>${tr('unlinkModelFolder')}</button>`}</li>`;
    };
    return html`<section class="folders"><h3>${tr('defaultModelsDirectory')}</h3><code class="default-path">${defaultPath || tr('installationDefault')}</code>
        <details class="fold" ?open=${Boolean(draft.modelsDirectory)}><summary>${tr('overrideModelsDirectory')}</summary><p>${tr('modelsOverrideHelp')}</p>
          <awiw-folder-field .value=${draft.modelsDirectory} label=${tr('modelsDirectory')} placeholder=${defaultPath} browse-label=${tr('browse')}
            pick-title=${tr('modelsDirectory')} .choose=${this.#choose} @awiw-input=${(event: CustomEvent<{ value: string }>) => this.screen.setDraft({ modelsDirectory: event.detail.value })}></awiw-folder-field>
          ${draft.modelsDirectory ? html`<p class="warning">${tr('modelsOverrideActive')}</p><div class="actions">
            <button type="button" class="word" ?disabled=${this.busy} @click=${this.#useDefault}>${tr('useDefaultModels')}</button>
            <button type="button" class="word" ?disabled=${this.busy} @click=${() => this.#addFolder(draft.modelsDirectory, true)}>${tr('convertToAdditional')}</button></div>` : ''}
        </details></section>
      <section class="folders"><h3>${tr('additionalModels')}</h3><p>${tr('additionalModelsHelp')}</p>
        ${automatic.length || added.length ? html`<ul>${automatic.map(entry => row(entry, true))}${added.map(entry => row(entry, false))}</ul>` : html`<p>${tr('noAdditionalModels')}</p>`}
        ${automatic.length ? html`<p>${tr('automaticModelConfigHelp')}</p>` : ''}
        <div class="actions"><button type="button" class="primary" ?disabled=${this.busy || this.picking} @click=${this.#pickFolder}>${tr('addModelFolder')}</button></div>
        <p>${tr('modelPathsPending')}</p>
        <details class="fold"><summary>${tr('advancedModelYaml')}</summary><label class="field"><span>${tr('extraModelPathsConfigs')}</span>
          <textarea rows="3" spellcheck="false" .value=${draft.extraModelPathsConfigs.join('\n')}
            @change=${(event: Event) => this.screen.setDraft({ extraModelPathsConfigs: (event.target as HTMLTextAreaElement).value.split(/\r?\n/).map(line => line.trim()).filter(Boolean) })}></textarea>
          <small>${tr('yamlHelp')}</small></label></details></section>`;
  }

  #unlink(path: string) {
    this.screen.setDraft({ extraModelPathsConfigs: this.draft.extraModelPathsConfigs.filter(item => !samePath(item, path)) });
    this.screen.setNotice(tr('modelFolderUnlinked'));
  }

  #useDefault() {
    this.screen.setDraft({ modelsDirectory: '' });
    this.screen.setNotice(tr('defaultModelsRestored'));
  }

  async #pickFolder() {
    if (this.picking) return;
    this.picking = true;
    try {
      const folder = await this.#choose({ title: tr('modelRoot'), initialPath: '', signal: this.screen.signal });
      if (folder) await this.#addFolder(folder, false);
    } catch (error) { this.screen.act(() => Promise.reject(error)); }
    finally { this.picking = false; }
  }

  /** A folder becomes a linked YAML (written by the server) unless one already links it fully. */
  #addFolder(folder: string, fromOverride: boolean) {
    return this.screen.act(async () => {
      const id = this.screen.environmentId, existing = linkedFolder(folder, this.draft, this.options);
      if (!existing) {
        const result = await createModelPathsConfig(id, folder);
        if (!result?.path) throw new Error(tr('modelFolderFailed'));
        const options = this.options!;
        // The new YAML is known to this screen before the server's next read.
        options.modelPaths = { ...options.modelPaths, configs: [...(options.modelPaths.configs ?? []).filter(entry => !samePath(entry.path, result.path)),
          { managed: true, folder, folders: [folder], ...result }] };
        this.screen.setDraft({ extraModelPathsConfigs: [...new Set([...this.draft.extraModelPathsConfigs, result.path])] });
      }
      if (fromOverride) this.screen.setDraft({ modelsDirectory: '' });
      this.screen.setNotice(tr(fromOverride ? 'modelFolderConverted' : existing ? 'modelFolderAlreadyLinked' : 'modelFolderAdded'));
    });
  }

  /* ---------- advanced ---------- */

  #advanced() {
    const draft = this.draft, smart = this.options?.capabilities.flags.includes('--disable-smart-memory');
    return html`<section class="box"><label class="field"><span>${tr('advancedArguments')}</span>
          <input .value=${draft.advancedArguments} placeholder="--reserve-vram 2" spellcheck="false"
            @input=${(event: Event) => this.screen.setDraft({ advancedArguments: (event.target as HTMLInputElement).value })}></label>
        <p>${tr('advancedHelp')}</p><p>${tr('headroomHelp')}</p>
        <label class="switch"><input type="checkbox" .checked=${draft.disableSmartMemory} ?disabled=${!smart}
          @change=${(event: Event) => this.screen.setDraft({ disableSmartMemory: (event.target as HTMLInputElement).checked })}><span>${tr('smartMemory')}</span></label></section>
      <section class="box">
        <awiw-folder-field .value=${draft.outputDirectory} label=${tr('outputDirectory')} browse-label=${tr('browse')} pick-title=${tr('outputDirectory')}
          .choose=${this.#choose} @awiw-input=${(event: CustomEvent<{ value: string }>) => this.screen.setDraft({ outputDirectory: event.detail.value })}></awiw-folder-field>
        <awiw-folder-field .value=${this.scriptPath} label=${tr('scriptPath')} @awiw-input=${(event: CustomEvent<{ value: string }>) => { this.scriptPath = event.detail.value; }}
          @awiw-submit=${this.#importScript}></awiw-folder-field>
        <div class="actions"><button type="button" class="word" ?disabled=${this.busy || !this.scriptPath} @click=${this.#importScript}>${tr('importScript')}</button></div>
        <p>${tr('scriptHelp')}</p></section>
      <section class="box"><div class="actions"><button type="button" class="word" ?disabled=${this.busy} @click=${this.#preview}>${tr('preview')}</button></div>
        ${this.preview ? html`<div class="review" aria-label=${tr('review')}><h3>${tr('review')}</h3><pre>${quote(this.preview.command)}</pre>
          ${this.preview.warnings.map(warning => html`<p>${warningText(warning)}</p>`)}
          <div class="actions"><button type="button" class="quiet" @click=${() => { this.preview = null; }}>${tr('close')}</button></div></div>` : ''}</section>`;
  }

  #preview = () => this.screen.act(async () => {
    const config = structuredClone(this.draft), plan = await previewLaunch(this.screen.environmentId, config);
    if (JSON.stringify(config) === JSON.stringify(this.draft)) this.preview = plan;
  });

  #importScript = () => this.screen.act(async () => {
    const plan = await importLaunchScript(this.screen.environmentId, this.scriptPath);
    this.screen.setDraft(plan.config);
    await this.updateComplete;
    this.preview = plan;
    this.screen.setNotice(tr('imported'));
  });

  /* ---------- presets ---------- */

  #presets() {
    const options = this.options;
    if (!options) return '';
    const preset = selectedPreset(options), builtin = Boolean(preset?.builtin), isDefault = preset?.id === options.defaultPresetId;
    return html`<div class="presets">${options.presets.map(item => html`<button type="button" class="preset" aria-pressed=${item.id === options.selectedPresetId ? 'true' : 'false'}
        @click=${() => void this.screen.choosePreset(item.id, this.#question)}><b>${item.builtin ? tr('defaults') : item.name}</b>
        ${item.id === options.defaultPresetId ? html`<small>${tr('default')}</small>` : ''}</button>`)}</div>
      <label class="field"><span>${tr('presetName')}</span><input .value=${this.presetName} spellcheck="false" autofocus
        @input=${(event: Event) => { this.presetName = (event.target as HTMLInputElement).value; }}></label>
      <div class="actions">
        <button type="button" class="primary" ?disabled=${this.busy} @click=${() => this.#save('save-as')}>${tr('saveAs')}</button>
        <button type="button" class="word" ?disabled=${this.busy || builtin} @click=${() => this.#save('update')}>${tr('overwritePreset')}</button>
        <button type="button" class="word" ?disabled=${this.busy || isDefault} @click=${() => this.#save('default')}>${tr('setDefault')}</button>
        <button type="button" class="word danger" ?disabled=${this.busy || builtin} @click=${this.#delete}>${tr('delete')}</button></div>
      <awiw-question no-label=${tr('keep')}></awiw-question>
      <p>${tr(builtin ? 'builtinHint' : 'defaultHint')}</p>`;
  }

  get #question() { return this.renderRoot.querySelector<Question>('awiw-question'); }

  #delete = async () => {
    if (!(await this.screen.ask(tr('deleteQuestion'), tr('delete'), this.#question))) return;
    await this.#save('delete');
  };

  #save(how: 'save-as' | 'update' | 'default' | 'delete') {
    return this.screen.act(async () => {
      const id = this.options!.selectedPresetId;
      const options = await presetAction(this.screen.environmentId, how === 'default' || how === 'delete' ? { action: how, id }
        : { action: 'save', ...(how === 'update' ? { id } : {}), name: this.presetName, config: this.draft });
      this.screen.useOptions(options);
      this.screen.context.toast(tr(how === 'delete' ? 'presetRemoved' : how === 'default' ? 'presetDefaultSet' : 'saved'), { kind: 'success' });
    }, true);
  }
}
customElements.define('awiw-launcher-window', LauncherWindow);
declare global { interface HTMLElementTagNameMap { 'awiw-launcher-window': LauncherWindow } }
