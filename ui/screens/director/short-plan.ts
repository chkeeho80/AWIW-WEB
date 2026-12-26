// What the plan of a short and the plan of a music video have in common before they are cards: words changed where they stand, every
// change a step that can be taken back, and the threads from the cuts to what they are made of.
import { html } from 'lit';
import type { PropertyDeclarations } from 'lit';
import { live } from 'lit/directives/live.js';
import type { Ask, Short } from '../../data/director-types.ts';
import { deepFocus } from '../../parts/base.ts';
import { logicalRect, readUiScale } from '../../../shared/ui-rect.js';
import { DeskPart } from './part.ts';
import { ShortThreads } from './short-threads.ts';

const TONES = 8, STEPS = 60;
type Kept = Pick<Short, 'title' | 'story' | 'materials' | 'cuts'>;

export abstract class PlanPart extends DeskPart {
  static properties: PropertyDeclarations = { pointed: { state: true }, flying: { state: true } };
  /** The cut or material the pointer rests on: what goes with it is lit. */
  declare pointed: string;
  /** The frames are on their way to their cards. */
  declare flying: boolean;
  protected threads?: ShortThreads;
  protected events?: AbortController;
  /** How the plan was before each change, to go back to. */
  #past: string[] = [];
  #typed = '';
  #plan = '';
  #leaveMoves?: () => void;
  constructor() { super(); this.pointed = ''; this.flying = false; }
  connectedCallback() { super.connectedCallback(); this.events = new AbortController(); this.#leaveMoves = this.desk.followMoves(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.events?.abort(); this.#leaveMoves?.(); this.threads?.stop(); this.threads = undefined; }
  protected willUpdate() { const { id } = this.desk.board!; if (this.#plan !== id) { this.#plan = id; this.#past = []; } }
  protected firstUpdated() { this.threads = new ShortThreads(this.renderRoot.querySelector<HTMLCanvasElement>('canvas.threads')!, this); }
  protected updated() { this.threads?.wake(); }

  protected get short() { return this.desk.board!.short; }
  /** What an AI is writing here now. */
  protected get writing(): Ask | undefined { return this.desk.boards.asks.running[0]; }
  /** Nothing can be changed here now. */
  protected get still() { return Boolean(this.writing || this.flying); }

  /** The plan as it is now can be gone back to. */
  protected keep() { const { title, story, materials, cuts } = this.short!; this.#past.push(JSON.stringify({ title, story, materials, cuts })); if (this.#past.length > STEPS) this.#past.shift(); this.#typed = ''; }
  /** One step the person can take back; typing in one field is one step. */
  protected edit(change: (short: Short) => void, field = '') {
    const { short } = this; if (!short || this.still) return;
    if (!field || field !== this.#typed) this.keep();
    this.#typed = field; change(short); this.desk.boards.touchPlan(); this.requestUpdate();
  }
  key(event: KeyboardEvent) {
    const at = event.composedPath()[0], typing = at instanceof HTMLElement && at.isContentEditable;
    if (event.key === 'Escape' && typing) return deepFocus()?.blur();
    if (typing || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return;
    event.preventDefault(); if (!this.short || this.still) return; const last = this.#past.pop(); if (!last) return;
    Object.assign(this.short, JSON.parse(last) as Kept); this.#typed = ''; this.desk.boards.touchPlan(); this.requestUpdate();
  }
  /** A point of the screen on this piece, before any scale. */
  protected pointOf(event: PointerEvent): [number, number] { const { left, top } = logicalRect(this), scale = readUiScale(window); return [event.clientX / scale - left, event.clientY / scale - top]; }

  protected field(name: string, value: string, label: string, change: (short: Short, text: string) => void, key: string) {
    return html`<div class=${name} role="textbox" aria-label=${label} data-hint=${label} contenteditable=${this.still ? 'false' : 'plaintext-only'} spellcheck="false" .textContent=${live(value)} ?data-empty=${!value}
      @input=${(event: Event) => { const text = (event.currentTarget as HTMLElement).textContent!; this.edit(short => change(short, text), key); }}
      @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); (event.currentTarget as HTMLElement).blur(); } }} @blur=${() => { this.#typed = ''; }}></div>`;
  }
  protected tone(id: string) { const at = this.short!.materials.findIndex(row => row.id === id); return `var(--model-tone-${at % TONES + 1})`; }
}
