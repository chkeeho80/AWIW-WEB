// The new workflow window (awiw-comfy-templates, W19·W20): no frame — six small nodes rise above the bar joined by a
// moving wire (model · LoRA · size · prompt · sampler · save), and the one pressed unfolds upward where it stands. The
// AWIW extension lists its recipes (discover); Create sends the choices once (apply) and checks the answer. A draft
// from a picture's record (From a picture, Assets › "Workflow from record") fills the form with its values and notices.
// Missing models, an old ComfyUI or a stopped one send the person to Model hub, Updates or Launcher with everything kept
// ("Continue workflow creation" there brings them back). Rebuilt from src/comfy-workflow-templates.js (2026-12-20,
// round 6); the channel awiw-comfy-workflow is the contract with resources/awiw-comfy-nodes/web/WorkflowTemplates.
import { LitElement, css, html, nothing, type PropertyValues, type TemplateResult } from 'lit';
import { base, emit } from '../../../parts/base.ts';
import { createNodeBridge, type BridgeError } from '../frame/bridge.ts';
import { tt } from '../text.ts';
import {
  BUNDLES, NOTICE_CODES, NUMERIC, OPTIONS, RESOLUTIONS, canCreate, confirmsCreate, createPayload, draftNotices, fillForm, formRules, generationValues, initializeRecipe,
  isWorkflowDimension, normalizeChoices, validCatalog, workflowUpscaleDimensions, type Catalog, type Form, type Rules,
} from './templates-view.ts';

export type Availability = 'ready' | 'offline' | 'stale' | 'noEnvironment' | 'unsupported' | 'checking';
/** The app's LoRA dial (the same as Create › Image): it adds a LoRA, or swaps one row's file (single). */
export type ChooseLora = (request: { environmentId: string; files: string[]; model: { label: string; files: string[] }; selected(): string[]; single: boolean; onAdd(row: LoraPick): void }) => void;
type LoraPick = { name: string; displayName?: string; version?: string; base?: string; previewUrl?: string };
export type TemplatesHost = {
  /** A fresh connection check: 'ready' when the canvas answers. */
  check(): Promise<Availability>;
  /** The AWIW node pack is ready; when it is not, the node pack window opens and this answers false. */
  nodesReady(): Promise<boolean>;
  chooseLora?: ChooseLora;
};
type Stage = 'checkingConnection' | 'connection' | 'checking' | 'ready' | 'error' | 'opening' | 'preparing';
const STEPS = ['model', 'lora', 'size', 'prompt', 'sampler', 'save'] as const;
type Step = typeof STEPS[number] | '';
const short = (name: string) => String(name).split(/[\\/]/).pop()!.replace(/\.(safetensors|ckpt|pt)$/i, '');
const key = (name: string) => String(name).replaceAll('\\', '/').toLowerCase();
const number = (event: Event) => (event.target as HTMLInputElement).valueAsNumber;

export class ComfyTemplates extends LitElement {
  static properties = {
    environmentId: { attribute: 'environment-id' }, frame: { attribute: false }, form: { attribute: false }, host: { attribute: false },
    stage: { state: true }, catalog: { state: true }, error: { state: true }, step: { state: true }, availability: { state: true }, revision: { state: true }, moving: { state: true }, fresh: { state: true },
  };
  declare environmentId: string;
  declare frame: HTMLIFrameElement | null;
  /** The person's choices; the workspace keeps the same object while they prepare elsewhere. */
  declare form: Form;
  declare host: TemplatesHost;
  declare stage: Stage;
  declare catalog: Catalog | null;
  declare error: string;
  declare step: Step;
  declare availability: Availability;
  /** Bumped when the form object changes inside, to draw again. */
  declare revision: number;
  declare moving: boolean;
  declare fresh: boolean;
  private readonly bridge = createNodeBridge({ channel: 'awiw-comfy-workflow', timeoutMs: 20000, unavailableMessage: () => tt('unavailable'), failedMessage: () => tt('failed') });
  private generation = 0;
  private bound: HTMLIFrameElement | null = null;
  private frameEvents: AbortController | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];

  constructor() {
    super();
    this.environmentId = ''; this.frame = null; this.stage = 'checkingConnection'; this.catalog = null; this.error = ''; this.step = ''; this.availability = 'checking';
    this.revision = 0; this.moving = false; this.fresh = true;
  }
  private get busy() { return this.stage === 'opening' || this.stage === 'preparing'; }
  private get rules(): Rules { return formRules(this.catalog, this.form); }
  private changed() { this.revision++; }

  static styles = [base, css`
    :host { --c1: var(--color-accent); --c2: var(--color-chain-size); --c3: var(--color-chain-prompt); --c4: var(--color-chain-sampler); --c5: var(--color-chain-save); --c6: var(--color-chain-lora); --c: var(--c1); }
    dialog { position: fixed; inset: auto 0 86px var(--sidebar-width, 0px); margin: 0; width: auto; max-width: none; height: auto; max-height: none; padding: 0 16px; border: 1px solid var(--color-chain-edge);
      border-radius: var(--radius-16); background: var(--color-raised-1); box-shadow: var(--shadow-chain-panel); overflow: visible; color: var(--color-ink); font-size: var(--font-size-14); line-height: 1.5; }
    dialog[open] { display: flex; flex-direction: row; flex-wrap: nowrap; justify-content: center; align-items: flex-end; gap: 10px; }
    dialog::backdrop { left: var(--sidebar-width, 0px); background: var(--color-chain-scrim); }
    :is(p, h3, dl, dd) { margin: 0; }
    button { font: inherit; color: inherit; background: none; border: 0; padding: 0; margin: 0; cursor: pointer; }
    button:disabled { opacity: .4; cursor: default; }
    :is(button, input, textarea, summary):focus-visible { outline: 2px solid var(--c); outline-offset: 2px; }
    .round { box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; padding: 7px 14px; border-radius: var(--radius-pill); background: var(--color-line);
      font-size: var(--font-size-13); white-space: nowrap; transition: background .18s, translate .3s var(--ease-out); }
    .round:hover:not(:disabled) { background: var(--color-line-strong); }
    /* Close and ⟳ as the old app drew them: 40 px squares with a line; Close keeps its word (12 px, wider than the square). */
    .close, .again { order: 3; width: 40px; height: 40px; padding: 7px 11px; border: 1px solid var(--color-chain-button-edge); border-radius: var(--radius-8); background: var(--color-raised-2); }
    .close { font-size: var(--font-size-12); }
    .again { order: 0; padding: 0; font-size: var(--font-size-16); color: var(--color-ink-muted); box-shadow: var(--shadow-chain-ring); }
    footer { order: 2; display: flex; align-items: center; gap: 10px; }
    .create { height: 40px; padding: 0 20px; border: 1px solid transparent; border-radius: var(--radius-8); background: var(--color-accent); color: var(--color-on-accent); font-weight: var(--weight-bold); font-size: var(--font-size-14); box-shadow: var(--shadow-chain-go); }
    .create:hover:not(:disabled) { background: var(--color-accent); filter: brightness(1.08); translate: 0 -2px; }
    .body { order: 1; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 0; }
    .note { max-width: 460px; padding: 9px 14px; border-radius: var(--radius-12); background: var(--color-raised-2); box-shadow: var(--shadow-chain-ring), var(--shadow-chain-node); font-size: var(--font-size-13); color: var(--color-ink-muted); }
    .note strong { color: var(--color-ink); }
    .note ul { margin: 6px 0 0; padding-left: 18px; }
    .warn { color: var(--color-progress); font-size: var(--font-size-12); }
    .error { color: var(--c5); font-size: var(--font-size-12); }
    .recovery { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
    .primary { background: var(--color-accent); color: var(--color-on-accent); }
    .help { font-size: var(--font-size-11); line-height: 1.5; color: var(--color-ink-subtle); }

    /* the nodes */
    .chain { position: relative; display: flex; align-items: flex-end; gap: 24px; }
    .chain::before { content: ''; position: absolute; left: 20px; right: 20px; bottom: 21px; height: 2px; opacity: .75; background: repeating-linear-gradient(90deg, var(--c1) 0 6px, transparent 6px 13px);
      background-size: 13px 2px; animation: dash .9s linear infinite; }
    .node { box-sizing: border-box; position: relative; display: block; min-width: 118px; max-width: 176px; padding: 7px 14px 8px; border: 1.5px solid var(--color-line-strong); border-radius: var(--radius-12);
      background: var(--color-raised-2); box-shadow: var(--shadow-chain-node); text-align: left; transition: width .5s var(--ease-out), max-width .5s var(--ease-out), border-color .25s, border-radius .25s, translate .3s var(--ease-out); }
    [data-step=model] { --c: var(--c1); } [data-step=lora] { --c: var(--c6); } [data-step=size] { --c: var(--c2); } [data-step=prompt] { --c: var(--c3); } [data-step=sampler] { --c: var(--c4); } [data-step=save] { --c: var(--c5); }
    .node::before, .node::after { content: ''; position: absolute; bottom: 16px; width: 9px; height: 9px; border-radius: 50%; background: var(--c); box-shadow: var(--shadow-chain-dot); }
    .node::before { left: -6px; } .node::after { right: -6px; } .node:first-child::before { display: none; }
    .node small { display: flex; align-items: center; gap: 7px; font: var(--font-size-10) var(--font-family-mono); color: var(--color-ink-muted); text-transform: uppercase; }
    .node small::before { content: ''; width: 6px; height: 6px; border-radius: var(--radius-4); background: var(--c); }
    .node b { display: block; font-size: var(--font-size-14); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; transition: color .2s; }
    .node b.moved { animation: value .32s var(--ease-out); }
    .node:hover { border-color: var(--c); }
    .node[aria-pressed=true] { max-width: 540px; border-color: var(--c); border-top-color: transparent; border-radius: 0 0 var(--radius-12) var(--radius-12); }
    .node[aria-pressed=true] b { color: var(--c); }
    .fresh :is(.node, footer .round, .close) { animation: rise .55s var(--ease-out) backwards; }
    .fresh .node:nth-child(2) { animation-delay: .06s; } .fresh .node:nth-child(3) { animation-delay: .12s; } .fresh .node:nth-child(4) { animation-delay: .18s; }
    .fresh .node:nth-child(5) { animation-delay: .24s; } .fresh .node:nth-child(6), .fresh footer .round { animation-delay: .3s; } .fresh .close { animation-delay: .34s; }

    /* the unfolded tray sits on its node */
    .tray { position: absolute; box-sizing: border-box; width: 320px; padding: 16px 16px 8px; border: 1.5px solid var(--c); border-bottom: 0; border-radius: var(--radius-12) var(--radius-12) 0 0;
      background: var(--color-raised-2); box-shadow: var(--shadow-chain-tray); }
    .tray[data-step=lora] { width: 400px; } .tray[data-step=size] { width: max-content; } .tray[data-step=prompt] { width: 420px; } .tray[data-step=sampler] { width: 350px; } .tray[data-step=save] { width: 340px; }
    .moving .tray { animation: grow .42s var(--ease-out); }
    .field { display: grid; gap: 5px; min-width: 0; position: relative; }
    .field > span, h3 { font: var(--font-size-10) var(--font-family-mono); font-weight: var(--weight-regular); color: var(--color-ink-muted); }
    :is(input:not([type=checkbox], [type=range]), textarea) { box-sizing: border-box; width: 100%; min-height: 32px; border: 0; border-radius: var(--radius-8); background: var(--color-line);
      color: var(--color-ink); font: inherit; font-size: var(--font-size-14); line-height: 1.5; padding: 5px 10px; outline: 0; appearance: textfield; }
    input::-webkit-inner-spin-button { display: none; }
    :is(input, textarea):focus { background: var(--color-line-strong); }
    .chips { display: flex; flex-wrap: wrap; gap: 6px; }
    .chips button { padding: 4px 11px; border-radius: var(--radius-pill); background: var(--color-line); font-size: var(--font-size-12); color: var(--color-ink-muted); transition: background .18s; }
    .chips button:hover { background: var(--color-line-strong); }
    .chips button[aria-pressed=true] { background: color-mix(in srgb, var(--c) 24%, transparent); outline: 1.5px solid var(--c); outline-offset: -1.5px; color: var(--color-ink); }
    input[type=checkbox] { appearance: none; flex: none; width: 32px; height: 18px; margin: 0; border-radius: var(--radius-pill); background: var(--color-line-strong); position: relative; cursor: pointer; transition: background .25s; }
    input[type=checkbox]::before { content: ''; position: absolute; left: 2px; top: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--color-ink-muted); transition: translate .3s var(--ease-out); }
    input[type=checkbox]:checked { background: var(--c); }
    input[type=checkbox]:checked::before { translate: 14px 0; background: var(--color-ink); }
    input[type=checkbox]:disabled { opacity: .4; cursor: default; }
    .slide { grid-template-columns: 58px minmax(0, 1fr) 50px; align-items: center; gap: 10px; }
    .slide > input[type=number] { grid-column: 3; grid-row: 1; min-height: 28px; padding: 2px 4px; background: none; text-align: right; font-weight: var(--weight-bold); font-size: var(--font-size-16);
      font-variant-numeric: tabular-nums; letter-spacing: -.01em; }
    .slide > input[type=range] { grid-column: 2; grid-row: 1; appearance: none; width: 100%; height: 26px; margin: 0; padding: 0; background: none; cursor: ew-resize; color: var(--c); }
    input[type=range]::-webkit-slider-runnable-track { height: 26px; background: repeating-linear-gradient(90deg, transparent 0 2px, var(--color-raised-2) 2px 7px) center / 100% 26px no-repeat,
      linear-gradient(90deg, var(--c) var(--p), var(--color-line-strong) var(--p)) center / 100% 10px no-repeat; transition: background-size .25s var(--ease-out); }
    input[type=range]:is(:hover, :active)::-webkit-slider-runnable-track { background-size: 100% 26px, 100% 16px; }
    input[type=range]::-webkit-slider-thumb { appearance: none; width: 4px; height: 22px; margin-top: 2px; border-radius: var(--radius-4); background: var(--color-ink); box-shadow: var(--shadow-chain-needle); transition: scale .2s var(--ease-out); }
    input[type=range]:active::-webkit-slider-thumb { scale: 1 1.15; }
    input[type=range]:disabled { opacity: .4; cursor: default; }
    .drop { position: relative; }
    .drop > summary { cursor: pointer; list-style: none; display: inline-flex; align-items: center; gap: 8px; font-weight: var(--weight-bold); font-size: var(--font-size-16); color: var(--c); transition: translate .25s var(--ease-out); }
    .drop > summary::-webkit-details-marker { display: none; }
    .drop > summary::after { content: ''; width: 5px; height: 5px; border: solid var(--c); border-width: 0 1.5px 1.5px 0; rotate: 45deg; translate: 0 -2px; }
    .drop > summary:hover { translate: 3px 0; }
    .list { position: absolute; left: -12px; bottom: calc(100% + 8px); width: 300px; max-height: 190px; overflow: auto; scrollbar-width: thin; display: flex; flex-wrap: wrap; gap: 5px;
      padding: 12px; border-radius: var(--radius-12); background: var(--color-raised-3); box-shadow: var(--shadow-chain-list); animation: grow .3s var(--ease-out); }
    .list button { padding: 3px 10px; border-radius: var(--radius-pill); background: var(--color-line); font: var(--font-size-12) var(--font-family-mono); color: var(--color-ink); }
    .list button:hover { background: var(--color-line-strong); }
    .list button[aria-pressed=true] { background: color-mix(in srgb, var(--c4) 20%, transparent); outline: 1.5px solid var(--c4); outline-offset: -1.5px; color: var(--color-ink); }

    /* model */
    .recipes { display: block; max-height: 216px; overflow: auto; scrollbar-width: none; margin-top: -4px; }
    .recipes button { display: flex; align-items: center; gap: 10px; width: 100%; box-sizing: border-box; padding: 4px 0; font-size: var(--font-size-14); font-weight: 600; color: var(--color-ink-faint); text-align: left; transition: color .15s, translate .3s var(--ease-out); }
    .recipes button.ok { color: var(--color-ink-muted); }
    .recipes i { flex: none; width: 6px; height: 6px; border-radius: 50%; background: var(--c2); }
    .recipes button:not(.ok) i { background: none; box-shadow: var(--shadow-ring-faint); }
    .recipes button:hover { color: var(--color-ink); translate: 5px 0; }
    .recipes button[aria-pressed=true] { color: var(--c1); translate: 8px 0; }
    .recipes button[aria-pressed=true] i { background: var(--c1); box-shadow: var(--shadow-glow-accent); }
    .summary { display: block; margin-top: 10px; font: var(--font-size-11) var(--font-family-mono); line-height: 1.7; color: var(--color-ink-subtle); }
    .state { color: var(--color-ink-muted); }
    .components { display: grid; margin: 2px 0 6px; font: var(--font-size-11) var(--font-family-mono); line-height: 1.7; color: var(--color-ink-subtle); }
    .components > div { display: grid; grid-template-columns: 86px minmax(0, 1fr); gap: 8px; }
    .components dd { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--color-ink-muted); }
    .check { display: flex; align-items: center; gap: 10px; min-height: 30px; font-size: var(--font-size-13); color: var(--color-ink-muted); cursor: pointer; }
    .models { display: grid; gap: 8px; margin-top: 8px; }

    /* LoRA */
    .lora-empty { font-size: var(--font-size-12); color: var(--color-ink-muted); margin: 0 0 10px; }
    .lora-row { display: grid; grid-template-columns: minmax(0, 1fr) 132px 26px; gap: 2px 12px; align-items: center; padding: 0 0 10px; margin: 0 0 10px; box-shadow: var(--shadow-divider); }
    .lora-row.skipped { opacity: .5; }
    .lora-row > .slide { grid-column: 1 / 4; grid-row: 2; grid-template-columns: max-content minmax(0, 1fr) 44px; }
    .lora-title { grid-column: 1 / 3; grid-row: 1; display: grid; grid-template-columns: 42px minmax(0, 1fr); grid-template-rows: auto auto; gap: 0 12px; align-items: center; min-width: 0; }
    .lora-title :is(img, i) { grid-row: 1 / 3; width: 42px; height: 54px; border-radius: var(--radius-8); object-fit: cover; background: var(--color-line); display: block; }
    .lora-title b { font-size: var(--font-size-14); font-weight: 650; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; align-self: end; }
    .lora-title small { font-size: var(--font-size-11); color: var(--color-ink-subtle); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; align-self: start; }
    .lora-title b:last-child { grid-row: 1 / 3; align-self: center; }
    .swap { grid-column: 1; grid-row: 1; }
    .swap > button { box-sizing: border-box; position: relative; display: block; max-width: 330px; padding-right: 14px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: var(--font-size-14); font-weight: var(--weight-bold); color: var(--c); text-align: left; transition: translate .25s var(--ease-out); }
    .swap > button::after { content: ''; position: absolute; right: 2px; top: 7px; width: 5px; height: 5px; border: solid var(--c); border-width: 0 1.5px 1.5px 0; rotate: 45deg; }
    .swap > button:hover { translate: 3px 0; }
    .skip { grid-column: 2 / 4; grid-row: 1; justify-self: end; display: flex; align-items: center; gap: 8px; font-size: var(--font-size-12); color: var(--color-ink-muted); cursor: pointer; }
    .remove { grid-column: 3; grid-row: 1; justify-self: end; box-sizing: border-box; width: 24px; height: 24px; border-radius: 50%; rotate: 45deg; color: var(--color-ink-muted);
      background: linear-gradient(currentcolor, currentcolor) center / 10px 1.5px no-repeat, linear-gradient(currentcolor, currentcolor) center / 1.5px 10px no-repeat, var(--color-line); transition: background-color .18s; }
    .remove:hover { background-color: color-mix(in srgb, var(--c5) 33%, transparent); }
    .pick { display: inline-block; margin: 0 0 8px; font-size: var(--font-size-14); font-weight: var(--weight-bold); color: var(--c6); transition: translate .25s var(--ease-out); }
    .pick:hover:not(:disabled) { translate: 3px 0; }

    /* size */
    .shapes { display: flex; align-items: flex-end; gap: 12px; height: 84px; }
    .shapes button { display: block; transition: translate .3s var(--ease-out); }
    .shapes i { display: block; zoom: .55; border-radius: var(--radius-8); background: var(--color-line); transition: background .2s, box-shadow .2s; }
    .shapes button:hover { translate: 0 -3px; } .shapes button:hover i { background: var(--color-line-strong); }
    .shapes button[aria-pressed=true] i { background: color-mix(in srgb, var(--c2) 30%, transparent); outline: 3px solid var(--c2); outline-offset: -3px; }
    .resolution { display: flex; align-items: flex-end; gap: 22px; margin: 12px 0 6px; }
    .resolution > .field { width: 92px; }
    .resolution > .field > span { cursor: ew-resize; touch-action: none; }
    .resolution > .field + .field::before { content: '×'; position: absolute; left: -11px; bottom: 5px; translate: -50% 0; color: var(--color-ink-subtle); font-size: var(--font-size-16); }
    .resolution input { min-height: 36px; text-align: center; font-size: var(--font-size-20); font-weight: var(--weight-bold); letter-spacing: -.02em; }
    .resolution input[aria-invalid=true] { box-shadow: var(--shadow-ring-faint); }
    /* prompt */
    .prompts { display: grid; gap: 8px; }
    .prompts textarea { height: 120px; resize: none; padding: 9px 12px; border-radius: var(--radius-8); }
    .prompts .field + .field textarea { height: 54px; }
    /* sampler */
    .generation { display: grid; gap: 4px; }
    .generation > .field { grid-template-columns: 58px minmax(0, 1fr); align-items: center; gap: 10px; min-height: 32px; }
    .generation > .field.slide { grid-template-columns: 58px minmax(0, 1fr) 50px; }
    .generation > .field.seed { grid-template-columns: 58px minmax(0, 1fr) 28px; }
    .seed > input { font: var(--font-size-12) var(--font-family-mono); background: none; padding: 2px 0; }
    .dice { width: 28px; height: 28px; border-radius: var(--radius-8); display: grid; grid-template-columns: repeat(3, 4px); grid-template-rows: repeat(3, 4px); gap: 3px; place-content: center; transition: background .18s, rotate .5s var(--ease-out); }
    .dice i { width: 4px; height: 4px; border-radius: 50%; background: var(--color-ink-muted); }
    .dice i:nth-child(1) { grid-area: 1 / 1; } .dice i:nth-child(2) { grid-area: 1 / 3; } .dice i:nth-child(3) { grid-area: 2 / 2; } .dice i:nth-child(4) { grid-area: 3 / 1; } .dice i:nth-child(5) { grid-area: 3 / 3; }
    .dice:hover { background: color-mix(in srgb, var(--c4) 25%, transparent); rotate: 180deg; }
    .options { display: grid; margin-top: 8px; }
    .option { display: flex; align-items: center; gap: 10px; min-height: 30px; cursor: pointer; font-size: var(--font-size-13); color: var(--color-ink-muted); }
    .option strong { font-weight: var(--weight-medium); }
    .option:has(input:checked) strong { color: var(--color-ink); }
    .option.unavailable { opacity: .45; }
    .process { display: grid; gap: 4px; margin: 2px 0 8px 42px; }
    .flow-help { margin: 4px 0; font-size: var(--font-size-11); color: var(--color-ink-subtle); }
    /* save */
    .output { display: grid; gap: 8px; }
    .formats { display: flex; gap: 16px; margin: -4px 0 2px; }
    .formats button { font-size: var(--font-size-24); font-weight: var(--weight-bold); letter-spacing: -.02em; color: var(--color-ink-faint); transition: color .2s, translate .3s var(--ease-out); }
    .formats button:hover { color: var(--color-ink-muted); translate: 0 -2px; }
    .formats button[aria-pressed=true] { color: var(--c5); }
    .output .slide { grid-template-columns: max-content minmax(0, 1fr) 40px; gap: 14px; }
    .output .slide > span { white-space: nowrap; }
    .output > p { margin: 6px 0 2px; }
    @keyframes dash { to { background-position: 13px 0; } }
    @keyframes rise { from { opacity: 0; transform: translateY(46px) scale(.7); } }
    @keyframes grow { from { opacity: 0; clip-path: inset(100% 0 0 0); } to { clip-path: inset(-80px -80px 0 -80px); } }
    @keyframes value { from { transform: translateY(8px); opacity: .2; } }
    @media (max-width: 1500px) {
      dialog[open] { gap: 8px; padding: 0 10px; }
      .chain { gap: 12px; }
      .node { min-width: 72px; max-width: 86px; padding-inline: 9px; }
      .node b { font-size: var(--font-size-13); }
      .tray[data-step=prompt] { width: 320px; } .tray[data-step=sampler] { width: 330px; } .tray[data-step=lora] { width: 360px; }
      .create { padding: 0 14px; }
      .shapes { gap: 8px; height: 62px; } .shapes i { zoom: .38; }
    }
  `];

  firstUpdated() {
    const dialog = this.renderRoot.querySelector('dialog')!;
    dialog.showModal();
    this.timers.push(setTimeout(() => { this.fresh = false; }, 1100));
    void this.refresh();
  }
  disconnectedCallback() {
    this.generation++; this.bridge.cancel(); this.frameEvents?.abort(); this.frameEvents = null; this.bridge.disconnect(); this.bound = null;
    for (const timer of this.timers) clearTimeout(timer);
    super.disconnectedCallback();
  }
  protected willUpdate(changed: PropertyValues<this>) {
    if (changed.has('frame') && this.frame !== this.bound) this.bindFrame(this.frame, changed.has('frame') && this.hasUpdated);
  }
  protected updated() { this.place(); }

  private bindFrame(next: HTMLIFrameElement | null, live: boolean) {
    const wasOpening = this.stage === 'opening';
    this.generation++; this.bridge.cancel(); this.frameEvents?.abort(); this.frameEvents = null; this.bound = next;
    if (!next) { this.bridge.disconnect(); if (live) { if (wasOpening) this.fail({ message: tt('unconfirmed') }); else this.waitForConnection(); } return; }
    const ready = () => { if (this.stage === 'checking') void this.refresh(); };
    this.bridge.connect(next, ready);
    this.frameEvents = new AbortController();
    next.addEventListener('load', () => {
      const opening = this.stage === 'opening';
      this.generation++; this.bridge.cancel(); this.bridge.connect(next, ready);
      if (opening) this.fail({ message: tt('unconfirmed') }); else void this.refresh();
    }, { signal: this.frameEvents.signal });
    if (live) { if (wasOpening) this.fail({ message: tt('unconfirmed') }); else void this.refresh(); }
  }
  private close() { if (this.busy) return; this.generation++; this.bridge.cancel(); emit(this, 'templates-close', {}); }
  private fail(failure: { code?: string; message?: string }, uncertain = false) {
    this.error = uncertain && failure.code === 'bridge-unavailable' ? tt('unconfirmed') : ['stale-catalog', 'stale-session'].includes(failure.code ?? '') ? tt('stale')
      : failure.code === 'bridge-unavailable' ? tt('unavailable') : failure.message || tt('failed');
    this.stage = 'error';
  }
  private waitForConnection() { this.bridge.cancel(); this.catalog = null; this.error = ''; this.stage = 'connection'; }
  private async checkConnection(own: number) {
    let value: Availability;
    try { value = await this.host.check(); } catch { value = 'offline'; }
    if (own !== this.generation || !this.isConnected) return false;
    this.availability = ['ready', 'offline', 'stale', 'noEnvironment', 'unsupported', 'checking'].includes(value) ? value : 'offline';
    if (this.availability !== 'ready') { this.waitForConnection(); return false; }
    return true;
  }
  private async reportFailure(failure: BridgeError, own: number, uncertain = false) {
    if (!await this.checkConnection(own)) return;
    if (own === this.generation) this.fail(failure, uncertain);
  }
  private async refresh() {
    if (this.busy || !this.isConnected) return;
    const own = ++this.generation; this.bridge.cancel(); this.stage = 'checkingConnection'; this.error = ''; this.catalog = null;
    if (!await this.checkConnection(own)) return;
    if (!this.bound) { this.waitForConnection(); return; }
    this.stage = 'checking';
    try {
      const data = await this.bridge.request('discover');
      if (own !== this.generation) return;
      if (!validCatalog(data)) throw new Error(tt('unavailable'));
      fillForm(data, this.form); this.catalog = data; this.stage = 'ready'; this.changed();
    } catch (error) { if (own === this.generation && (error as Error).name !== 'AbortError') await this.reportFailure(error as BridgeError, own); }
  }
  private async create() {
    const catalog = this.catalog, rules = this.rules;
    if (!catalog || this.stage !== 'ready' || this.availability !== 'ready' || !canCreate(rules, this.form)) return;
    const own = this.generation;
    this.stage = 'preparing';
    if (!await this.checkConnection(own)) return;
    if (!this.bound) { this.waitForConnection(); return; }
    const sent = createPayload(catalog, rules, this.form);
    this.stage = 'opening'; this.error = '';
    try {
      const result = await this.bridge.request('apply', sent.payload);
      if (own !== this.generation) return;
      if (!confirmsCreate(result, catalog, rules, this.form, sent)) throw new Error(tt('unconfirmed'));
      this.stage = 'ready'; emit(this, 'templates-toast', { text: tt('created', { name: String(result.workflowName) }) }); emit(this, 'templates-close', { created: true });
    } catch (error) { if (own === this.generation && (error as Error).name !== 'AbortError') await this.reportFailure(error as BridgeError, own, true); }
  }
  /** Model hub, Updates or Launcher, with everything kept: the workspace records "Continue workflow creation". */
  private prepare(destination: 'models' | 'updates' | 'launcher') {
    if (this.busy) return;
    this.generation++; this.bridge.cancel();
    const recipeId = this.form.recipeId;
    emit(this, 'templates-prepare', { destination, bundleId: BUNDLES[recipeId] || this.rules.recipe?.modelHubBundleId || '', recipeId });
  }
  private nodes() {
    const own = this.generation;
    void this.host.nodesReady().then(ready => { if (ready && own === this.generation && this.isConnected) void this.refresh(); })
      .catch(error => { if (own === this.generation && this.isConnected) this.fail(error as Error); });
  }
  private pickStep(next: Step) {
    this.step = this.step === next ? '' : next; this.moving = true;
    this.timers.push(setTimeout(() => { this.moving = false; }, 520));
  }
  private set<K extends keyof Form>(field: K, value: Form[K]) { this.form[field] = value; this.changed(); }
  private chooseRecipe(id: string) {
    if (this.busy || !this.catalog) return;
    const changed = this.form.recipeId !== id; this.form.recipeId = id;
    if (changed) initializeRecipe(this.catalog, this.form);
    normalizeChoices(this.catalog, this.form); this.changed();
  }
  /** The app's LoRA dial adds one, or swaps one row's file (a row read from a picture). */
  private pickLora(index?: number) {
    const choose = this.host.chooseLora, rules = this.rules, recipe = rules.recipe, form = this.form;
    if (!choose || !this.environmentId) return;
    const swapping = index !== undefined && Boolean(form.loras[index]);
    choose({ environmentId: this.environmentId, files: rules.names('loras'), single: swapping,
      model: { label: recipe?.name ?? '', files: [...(recipe?.modelSelection && form.modelName ? [form.modelName] : []), ...(recipe?.components ?? []).filter(item => item.kind === 'model' && item.name).map(item => item.name)] },
      selected: () => form.loras.filter((_, at) => !swapping || at !== index).map(row => row.name),
      onAdd: row => {
        if (!this.isConnected || !this.rules.names('loras').includes(row?.name) || form.loras.some((item, at) => (!swapping || at !== index) && key(item.name) === key(row.name))) return;
        if (swapping) form.loras[index!].name = row.name;
        else { if (form.loras.length >= 64) return; form.loras.push({ name: row.name, sourceName: '', title: row.displayName || '', sub: [row.version, row.base].filter(Boolean).join(' · '), previewUrl: row.previewUrl || '', strengthModel: 1, strengthClip: 1, skip: false }); }
        this.changed();
      } });
  }

  /** A step's tray sits on its node; the node takes the tray's width (old place()). */
  private place() {
    const chain = this.renderRoot.querySelector<HTMLElement>('.chain');
    if (!chain) return;
    for (const node of chain.querySelectorAll<HTMLElement>('.node')) if (node.dataset.step !== this.step) node.style.width = '';
    const node = this.step && chain.querySelector<HTMLElement>(`.node[data-step="${this.step}"]`), tray = this.step && chain.querySelector<HTMLElement>(`.tray[data-step="${this.step}"]`);
    if (!node || !tray) return;
    if (tray.offsetWidth) node.style.width = `${tray.offsetWidth}px`;
    const until = Date.now() + 700, follow = () => {
      if (!node.isConnected || !tray.isConnected) return;
      tray.style.left = `${node.offsetLeft}px`; tray.style.bottom = `${chain.offsetHeight - node.offsetTop}px`;
      if (Date.now() < until) requestAnimationFrame(follow);
    };
    follow();
  }

  /** Chips for a short list, a drop list for a long one (old selects drawn as proxies). */
  private choices(values: [string, string][], current: string, pick: (value: string) => void, disabled: boolean) {
    const buttons = values.map(([value, label]) => html`<button type="button" aria-pressed=${String(value === current)} ?disabled=${disabled} @click=${(event: Event) => { pick(value); (event.currentTarget as HTMLElement).closest('details')?.removeAttribute('open'); }}>${label}</button>`);
    if (values.length <= 5) return html`<div class="chips">${buttons}</div>`;
    return html`<details class="drop"><summary>${values.find(([value]) => value === current)?.[1] ?? '—'}</summary><div class="list">${buttons}</div></details>`;
  }
  private slide(label: string, value: number, range: [number, number, number], change: (value: number) => void, disabled: boolean, extra: Record<string, string> = {}) {
    const [min, max, step] = range, top = Math.max(max, Number.isFinite(value) ? value : max), percent = Number.isFinite(value) ? Math.round((value - min) / (top - min) * 1000) / 10 : 0;
    return html`<label class="field slide"><span>${label}</span><input type="number" min=${extra.min ?? min} max=${extra.max ?? max} step=${step} .value=${Number.isFinite(value) ? String(value) : ''} ?disabled=${disabled}
        aria-invalid=${extra.invalid ?? 'false'} @input=${(event: Event) => change(number(event))}>
      <input type="range" aria-hidden="true" tabindex="-1" min=${min} max=${top} step=${step} .value=${String(Number.isFinite(value) ? value : min)} ?disabled=${disabled} style=${`--p:${percent}%`} @input=${(event: Event) => change(number(event))}></label>`;
  }

  private notices() {
    const draft = this.form.draft;
    if (!draft) return nothing;
    const items = draftNotices(draft), list = items.length ? html`<ul>${items.map(notice => {
      const detail = [notice.field, notice.name, notice.value].filter(value => value !== undefined && value !== '');
      return html`<li>${tt(NOTICE_CODES.has(notice.code) ? 'notice_' + notice.code : 'notice_other')}${detail.length ? `: ${detail.join(' · ')}` : ''}</li>`;
    })}</ul>` : nothing;
    return html`<section class="note" aria-label=${tt('source')}><strong>${tt('source')}: ${draft.source?.file || draft.name}</strong><p>${tt('metadataReviewHelp')}</p>
      ${items.length > 3 ? html`<details><summary>${tt('sourceNoticeCount', { count: items.length })}</summary>${list}</details>` : list}</section>`;
  }
  private connectionView() {
    if (this.stage !== 'connection' && this.stage !== 'checkingConnection') return nothing;
    const waiting = this.stage === 'checkingConnection', availability = this.availability;
    const words = waiting ? 'connectionChecking' : availability === 'noEnvironment' ? 'connectionMissing' : availability === 'unsupported' ? 'connectionUnsupported' : availability === 'ready' || availability === 'checking' ? 'connectionWaiting' : 'connectionOffline';
    return html`<section class="note" role="status"><strong>${tt(words)}</strong><p>${tt(this.form.draft ? 'connectionMetadataHelp' : 'connectionHelp')}</p>
      ${waiting ? nothing : html`<div class="recovery"><button type="button" class="round primary" @click=${() => this.prepare('launcher')}>${tt('launcher')}</button></div>`}</section>`;
  }
  private modelTray(rules: Rules, busy: boolean) {
    const recipe = rules.recipe, form = this.form, catalog = this.catalog!;
    const chosen = recipe?.available && (!recipe.modelSelection || rules.modelNames.includes(form.modelName));
    const parts = recipe ? html`<div class="summary"><span class="state">${tt(!recipe.available ? 'missing' : recipe.modelSelection ? (chosen ? 'modelSelected' : 'catalogChooseModel') : 'ready')}</span></div>
      ${recipe.available ? nothing : html`<p class="error">${tt(recipe.reasonCode || 'missingHelp')}</p><div class="recovery">${recipe.reasonCode === 'unsupported_runtime' ? html`<button type="button" class="round" ?disabled=${busy} @click=${() => this.prepare('updates')}>${tt('openUpdates')}</button>`
        : ['missing_files', 'catalog_unavailable'].includes(recipe.reasonCode ?? '') ? html`<button type="button" class="round" ?disabled=${busy} @click=${() => this.prepare('models')}>${tt('prepareModels')}</button>` : nothing}</div>`}
      ${recipe.modelSelection ? html`<div class="models">
          <div class="field"><span>${tt('model')}</span>${this.choices(rules.modelNames.map(name => [name, name]), form.modelName, value => this.set('modelName', value), busy)}
            ${form.draft?.modelName && !form.modelName ? html`<small class="error">${tt('unmatchedModel', { name: form.draft.modelName })}</small>` : nothing}</div>
          <div class="field"><span>${tt('vae')}</span>${this.choices([['', tt('checkpointVae')], ...rules.vaeNames.map(name => [name, name] as [string, string])], form.vaeReviewed ? form.vaeName : '__unresolved__', value => { form.vaeName = value; form.vaeReviewed = true; this.changed(); }, busy)}
            ${form.vaeReviewed ? nothing : html`<small class="error">${tt('unmatchedModel', { name: form.draft?.vaeName ?? '' })}</small>`}</div></div>
        <p class="help">${tt('checkpointHelp', { family: recipe.id === 'sd15-checkpoint' ? 'SD 1.5' : 'SDXL' })}</p>`
      : html`<dl class="components">${recipe.components.map(item => html`<div><dt>${['model', 'clip', 'vae'].includes(item.kind ?? '') ? tt(item.kind!) : item.label}</dt><dd title=${item.name}>${item.name || tt('notFound')}</dd></div>`)}</dl>
        ${rules.fixedMatches ? nothing : html`<label class="check"><input type="checkbox" .checked=${form.fixedModelAccepted} ?disabled=${busy} @change=${(event: Event) => this.set('fixedModelAccepted', (event.target as HTMLInputElement).checked)}>${tt('useTemplateModel', { name: form.draft?.modelName || tt('notFound') })}</label>`}`}` : nothing;
    return html`<section class="tray" data-step="model"><div class="recipes">${catalog.recipes.map(item => html`<button type="button" class=${item.available !== false ? 'ok' : ''} aria-pressed=${String(item.id === form.recipeId)} ?disabled=${busy} @click=${() => this.chooseRecipe(item.id)}><i></i>${item.name}</button>`)}</div>
      ${parts}</section>`;
  }
  private loraTray(rules: Rules, busy: boolean) {
    const form = this.form, names = rules.names('loras'), choose = Boolean(this.host.chooseLora);
    return html`<section class="tray" data-step="lora">${form.loras.some(row => row.sourceName) ? html`<p class="help">${tt('loraReviewHelp')}</p>` : nothing}
      ${form.loras.length ? nothing : html`<p class="lora-empty">${tt(names.length ? 'loraEmpty' : 'loraNone')}</p>`}
      ${form.loras.map((row, index) => html`<div class="lora-row ${row.skip ? 'skipped' : ''}">
        ${row.title ? html`<div class="lora-title" title=${row.name}>${row.previewUrl ? html`<img src=${row.previewUrl} alt="" loading="lazy">` : html`<i></i>`}<b>${row.title}</b>${row.sub ? html`<small>${row.sub}</small>` : nothing}</div>`
          : html`<div class="field swap"><span>${row.sourceName || tt('lora')}</span><button type="button" title=${row.name || tt('chooseLora')} ?disabled=${busy || row.skip || !choose} @click=${() => this.pickLora(index)}>${row.name ? short(row.name) : tt('chooseLora')}</button></div>`}
        ${this.slide(tt('strengthModel'), row.strengthModel, [0, 2, 0.05], value => { row.strengthModel = value; row.strengthClip = value; this.changed(); }, busy || row.skip, { min: '-20', max: '20' })}
        ${row.sourceName ? html`<label class="skip"><input type="checkbox" .checked=${row.skip} ?disabled=${busy} @change=${(event: Event) => { row.skip = (event.target as HTMLInputElement).checked; this.changed(); }}>${tt('skipLora')}</label>`
          : html`<button type="button" class="remove" title=${tt('loraRemove')} aria-label=${tt('loraRemove')} ?disabled=${busy} @click=${() => { form.loras.splice(index, 1); this.changed(); }}></button>`}</div>`)}
      ${names.length && choose ? html`<button type="button" class="pick" ?disabled=${busy} @click=${() => this.pickLora()}>${tt('loraAdd')}</button>` : nothing}</section>`;
  }
  private sizeTray(rules: Rules, busy: boolean) {
    const form = this.form, recommended = form.recommended, origin = recommended?.origin;
    const recommendation = origin === 'generation' && recommended?.exact ? 'recordedResolution' : origin === 'default' ? 'defaultResolution' : 'recommendedResolution';
    const shapes: [string, string, number, number][] = [...(recommended ? [['recommended', tt(recommendation), recommended.width, recommended.height] as [string, string, number, number]] : []),
      ...RESOLUTIONS.map(([value, label]) => { const [w, h] = value.split('x').map(Number); return [value, tt(label), w, h] as [string, string, number, number]; })];
    const sourceSize = form.draft?.sourceWidth && form.draft?.sourceHeight ? `${form.draft.sourceWidth} × ${form.draft.sourceHeight}` : '';
    const invalid = !isWorkflowDimension(form.width) || !isWorkflowDimension(form.height);
    const side = (field: 'width' | 'height') => html`<label class="field"><span @pointerdown=${(event: PointerEvent) => this.drag(event, field, busy)}>${tt(field)}</span>
      <input type="number" min="512" max="2048" step="64" .value=${Number.isFinite(form[field]) ? String(form[field]) : ''} aria-invalid=${String(!isWorkflowDimension(form[field]))} ?disabled=${busy} @input=${(event: Event) => this.set(field, number(event))}></label>`;
    return html`<section class="tray" data-step="size"><div class="shapes">${shapes.map(([value, label, w, h]) => html`<button type="button" title=${`${label} · ${w} × ${h}`} aria-label=${`${label} · ${w} × ${h}`} aria-pressed=${String(rules.resolution === value)} ?disabled=${busy}
        @click=${() => { form.width = w; form.height = h; this.changed(); }}><i style=${`width:${Math.round(w / 11)}px;height:${Math.round(h / 11)}px`}></i></button>`)}</div>
      <div class="resolution">${side('width')}${side('height')}</div>
      ${sourceSize ? html`<p class="help">${tt('sourceResolution', { size: sourceSize })}${origin === 'generation' && recommended?.exact ? ` · ${tt('recordedSizeHelp', { size: `${recommended.width} × ${recommended.height}` })}` : origin !== 'default' ? ` · ${tt('recommendedSizeHelp')}` : ''}</p>` : nothing}
      <p class=${invalid ? 'help error' : 'help'}>${tt('sizeHelp')}</p></section>`;
  }
  /** Dragging a size label changes it by 64 per 8 px. */
  private drag(event: PointerEvent, field: 'width' | 'height', busy: boolean) {
    if (busy) return;
    event.preventDefault();
    const startX = event.clientX, start = Number(this.form[field]) || 1024;
    const move = (moved: PointerEvent) => { const next = Math.min(2048, Math.max(512, start + Math.round((moved.clientX - startX) / 8) * 64)); if (next !== this.form[field]) this.set(field, next); };
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move); addEventListener('pointerup', up);
  }
  private promptTray(rules: Rules, busy: boolean) {
    const form = this.form, recipe = rules.recipe;
    return html`<div class="tray prompts" data-step="prompt"><label class="field"><span>${tt('prompt')}</span><textarea rows="3" maxlength="262144" placeholder=${tt('promptHint')} .value=${form.prompt} ?disabled=${busy} @input=${(event: Event) => this.set('prompt', (event.target as HTMLTextAreaElement).value)}></textarea></label>
      ${rules.extended || form.draft ? html`<label class="field"><span>${tt('negativePrompt')}</span><textarea rows="3" maxlength="262144" .value=${form.negativePrompt} ?disabled=${busy} @input=${(event: Event) => this.set('negativePrompt', (event.target as HTMLTextAreaElement).value)}></textarea>
        ${recipe?.supportsNegativePrompt === false ? html`<small class=${form.negativePrompt ? 'error' : 'help'}>${tt(form.negativePrompt ? 'negativeUnsupported' : 'negativeUnused')}</small>` : nothing}</label>` : nothing}</div>`;
  }
  private samplerTray(rules: Rules, busy: boolean) {
    const form = this.form, settings = form.settings;
    const sampler = !rules.recipe ? nothing : !rules.extended ? (form.draft ? html`<p class="error">${tt('metadataUnavailable')}</p><button type="button" class="round" ?disabled=${busy} @click=${() => this.nodes()}>${tt('nodes')}</button>` : nothing)
      : html`<div class="generation">
        <label class="field seed"><span>${tt('seed')}</span><input type="number" min=${NUMERIC.seed.min} max=${NUMERIC.seed.max} step="1" .value=${Number.isFinite(settings.seed) ? String(settings.seed) : ''} ?disabled=${busy} @input=${(event: Event) => { settings.seed = number(event); this.changed(); }}>
          <button type="button" class="dice" title=${tt('chainDice')} aria-label=${tt('chainDice')} ?disabled=${busy} @click=${() => { settings.seed = Math.floor(Math.random() * 4294967296); this.changed(); }}><i></i><i></i><i></i><i></i><i></i></button></label>
        ${this.slide(tt('steps'), settings.steps as number, [1, 60, 1], value => { settings.steps = value; this.changed(); }, busy, { min: '1', max: '1000' })}
        ${this.slide(tt('cfg'), settings.cfg as number, [0, 15, 0.1], value => { settings.cfg = value; this.changed(); }, busy, { min: '0', max: '100' })}
        ${(['sampler', 'scheduler'] as const).map(field => { const names = rules.names(`${field}s`), value = String(settings[field] ?? ''); return html`<div class="field"><span>${tt(field + 'Label')}</span>${this.choices(names.map(name => [name, name]), value, next => { settings[field] = next; this.changed(); }, busy)}
          ${value && !names.includes(value) ? html`<small class="error">${tt('unmatchedSetting', { value })}</small>` : nothing}</div>`; })}</div>`;
    const options = html`<div class="options">${OPTIONS.map(option => {
      const supported = rules.supports(option), on = form.choices[option.field] && supported;
      return html`<div><label class="option ${supported ? '' : 'unavailable'}"><input type="checkbox" .checked=${on} ?disabled=${busy || !supported} @change=${(event: Event) => {
        form.choices[option.field] = (event.target as HTMLInputElement).checked; if (option.id !== 'multiline') form.settingsRequested = true;
        if (option.id === 'upscale' && form.choices.useUpscale && !this.rules.upscaleSize) form.upscale.target = '4k'; this.changed(); }}><span><strong>${tt(option.id)}</strong></span></label>
        ${on && option.id === 'refiner' ? html`<div class="process">${this.slide(tt('polishStrength'), form.refiner.strength, [0, 2, 0.05], value => { form.refiner.strength = value; this.changed(); }, busy,
          { invalid: String(!Number.isFinite(form.refiner.strength) || form.refiner.strength < 0 || form.refiner.strength > 2) })}<p class="help">${tt('polishStrengthHelp')}</p></div>` : nothing}
        ${on && option.id === 'upscale' ? this.upscaleChoice(rules, busy) : nothing}</div>`;
    })}</div><p class="flow-help">${tt('advancedFlowHelp')}</p>`;
    return html`<section class="tray" data-step="sampler">${sampler}${options}</section>`;
  }
  private upscaleChoice(rules: Rules, busy: boolean) {
    const form = this.form, size = rules.upscaleSize;
    const targets = ['2k', '4k'].map(target => { const result = isWorkflowDimension(form.width) && isWorkflowDimension(form.height) ? workflowUpscaleDimensions(form.width, form.height, target) : null;
      return html`<button type="button" aria-pressed=${String(form.upscale.target === target)} ?disabled=${busy || !result} @click=${() => { form.upscale.target = target; this.changed(); }}>${result ? `${target.toUpperCase()} · ${result.width} × ${result.height}` : tt('upscaleNotLarger', { target: target.toUpperCase() })}</button>`; });
    return html`<div class="process"><div class="field"><span>${tt('upscaleTarget')}</span><div class="chips">${targets}</div></div>
      <p class=${size ? 'help' : 'help error'}>${size ? tt('upscaleSizeHelp', { width: size.width, height: size.height, longEdge: size.longEdge }) : tt('upscaleInvalid')}</p></div>`;
  }
  private saveTray(rules: Rules, busy: boolean) {
    const form = this.form, output = form.output, disabled = busy || !rules.configurable, png = output.format === 'png';
    const touch = () => { form.settingsRequested = true; this.changed(); };
    return html`<section class="tray" data-step="save"><div class="output">
        <div class="formats">${[['png', 'PNG'], ['jpeg', 'JPG'], ['webp', 'WebP']].map(([value, label]) => html`<button type="button" aria-pressed=${String(output.format === value)} ?disabled=${disabled} @click=${() => { output.format = value; touch(); }}>${label}</button>`)}</div>
        ${png ? this.slide(tt('pngCompression'), output.pngCompression, [0, 9, 1], value => { output.pngCompression = value; touch(); }, disabled, { invalid: String(!rules.validOutput) })
          : this.slide(tt('imageQuality'), output.quality, [1, 100, 1], value => { output.quality = value; touch(); }, disabled, { invalid: String(!rules.validOutput) })}
        <label class="check"><input type="checkbox" .checked=${output.embedWorkflow} ?disabled=${disabled} @change=${(event: Event) => { output.embedWorkflow = (event.target as HTMLInputElement).checked; touch(); }}><span>${tt('embedWorkflow')}</span></label>
        <p class="help">${tt(png ? 'pngCompressionHelp' : 'qualityHelp')}</p>${output.format === 'jpeg' && output.embedWorkflow ? html`<p class="help">${tt('jpegWorkflowHelp')}</p>` : nothing}
        ${rules.configurable ? nothing : html`<div class="recovery"><span class="help">${tt('settingsUnavailable')}</span><button type="button" class="round" ?disabled=${busy} @click=${() => this.nodes()}>${tt('nodes')}</button></div>`}</div></section>`;
  }
  /** Each node's line: what is chosen now (old syncChain set()). */
  private chainValue(step: typeof STEPS[number], rules: Rules): string {
    const form = this.form, generation = generationValues(form.settings);
    const text = form.prompt.trim(), used = form.loras.filter(row => !row.skip).length;
    return step === 'model' ? rules.recipe?.name || tt('chooseRecipe') : step === 'lora' ? (used ? tt('loraCount', { count: used }) : tt('loraOff'))
      : step === 'size' ? (form.width && form.height ? `${form.width} × ${form.height}` : '—') : step === 'prompt' ? (text ? text.slice(0, 16) + (text.length > 16 ? '…' : '') : tt('chainEmpty'))
      : step === 'sampler' ? (generation ? tt('generationSummary', generation) : tt('recipeDefaults')) : ({ png: 'PNG', jpeg: 'JPG', webp: 'WebP' } as Record<string, string>)[form.output.format] ?? '—';
  }
  private chain(rules: Rules, busy: boolean) {
    const trays: Record<typeof STEPS[number], () => TemplateResult> = {
      model: () => this.modelTray(rules, busy), lora: () => this.loraTray(rules, busy), size: () => this.sizeTray(rules, busy),
      prompt: () => this.promptTray(rules, busy), sampler: () => this.samplerTray(rules, busy), save: () => this.saveTray(rules, busy),
    };
    return html`<div class="chain">${STEPS.map(step => html`<button type="button" class="node" data-step=${step} aria-pressed=${String(this.step === step)} @click=${() => this.pickStep(step)}><small>${tt('chain_' + step)}</small><b>${this.chainValue(step, rules)}</b></button>`)}
      ${this.step ? trays[this.step]() : nothing}</div>`;
  }
  render() {
    void this.revision;
    const rules = this.rules, busy = this.busy, connection = this.stage === 'connection' || this.stage === 'checkingConnection';
    const ready = this.stage === 'ready' && this.availability === 'ready' && canCreate(rules, this.form);
    return html`<dialog aria-label=${tt(this.form.draft ? 'metadataTitle' : 'title')} class=${[this.fresh ? 'fresh' : '', this.moving ? 'moving' : ''].join(' ')}
        @cancel=${(event: Event) => { event.preventDefault(); if (this.step) this.step = ''; else this.close(); }}
        @click=${(event: Event) => { if (event.target !== event.currentTarget) return; if (this.step) this.step = ''; else this.close(); }}>
      <button type="button" class="round close" ?disabled=${busy} @click=${() => this.close()}>${tt('close')}</button>
      <div class="body">${this.notices()}${this.connectionView()}
        ${this.error ? html`<div class="note"><p class="error" role="alert">${this.error}</p>${this.form.draft ? html`<div class="recovery"><button type="button" class="round" @click=${() => this.nodes()}>${tt('nodes')}</button><button type="button" class="round" @click=${() => this.prepare('launcher')}>${tt('launcher')}</button></div>` : nothing}</div>` : nothing}
        ${this.stage === 'checking' ? html`<p class="note" role="status">${tt('checking')}</p>` : nothing}
        ${this.catalog ? this.chain(rules, busy) : nothing}
        ${busy ? html`<p class="note" role="status">${tt(this.stage === 'preparing' ? 'connectionChecking' : 'opening')}</p>` : nothing}</div>
      <footer><button type="button" class="round again" title=${tt(connection ? 'connectionRetry' : 'refresh')} aria-label=${tt(connection ? 'connectionRetry' : 'refresh')} ?disabled=${busy || this.stage === 'checking' || this.stage === 'checkingConnection'} @click=${() => void this.refresh()}>⟳</button>
        ${connection ? nothing : html`<button type="button" class="round create" ?disabled=${!ready} @click=${() => void this.create()}>${tt('create')}</button>`}</footer>
    </dialog>`;
  }
}
customElements.define('awiw-comfy-templates', ComfyTemplates);
declare global {
  interface HTMLElementTagNameMap { 'awiw-comfy-templates': ComfyTemplates }
}
