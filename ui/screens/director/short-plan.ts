// What the plan of a short and the plan of a music video have in common before they are cards: words changed where they stand, every
// change a step that can be taken back, and the threads from the cuts to what they are made of.
import { html } from 'lit';
import type { PropertyDeclarations } from 'lit';
import { live } from 'lit/directives/live.js';
import type { Ask, Short, ShortCut, ShortMaterial, Shown } from '../../data/director-types.ts';
import { deepFocus } from '../../parts/base.ts';
import { pointOn } from './hand.ts';
import { DeskPart } from './part.ts';
import { words } from './short-rules.ts';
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
  constructor() { super(); this.pointed = ''; this.flying = false; }
  protected boardMoved() { this.requestUpdate(); }
  connectedCallback() {
    super.connectedCallback(); this.events = new AbortController(); const { signal } = this.events, lets = () => this.letGo();
    window.addEventListener('pointermove', event => { if (!this.carrying) return; if (event.pointerType === 'mouse' && !event.buttons) lets(); else this.carry(event); }, { signal }); window.addEventListener('pointerup', lets, { signal }); window.addEventListener('pointercancel', lets, { signal });
  }
  disconnectedCallback() { super.disconnectedCallback(); this.events?.abort(); this.threads?.stop(); this.threads = undefined; }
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
  /** Something of the plan is held by the pointer. */
  protected abstract get carrying(): boolean;
  protected abstract carry(event: PointerEvent): void;
  protected abstract letGo(): void;
  protected pointOf(event: PointerEvent) { return pointOn(this, event); }
  /** The pointer rests on a cut or a material, or on none; what is carried leaves it as it is. */
  protected rest(id: string) { if (!this.carrying) this.pointed = id; }
  /** What goes with the pointed material is lit, the other cuts wait. */
  protected litCut(cut: ShortCut) { return !this.short!.materials.some(row => row.id === this.pointed) ? '' : cut.uses.includes(this.pointed) ? 'lit' : 'wait'; }
  protected litMaterial(id: string, over: ShortCut | undefined) { return !over ? '' : over.uses.includes(id) ? 'lit' : 'wait'; }
  /** What a material looks like: its picture, else the words it is told in. */
  protected faceOf({ id, tell }: ShortMaterial, shown: Shown | null | '' | undefined) { return shown ? html`<img src=${shown.thumb || shown.url} alt="" draggable="false">` : this.field('tell', tell, words('tell'), (now, text) => { now.materials.find(row => row.id === id)!.tell = text; }, id + 'tell'); }
  protected nameOf({ id, name }: ShortMaterial) { return this.field('name', name, words('name'), (now, text) => { now.materials.find(row => row.id === id)!.name = text; }, id + 'name'); }

  protected field(name: string, value: string, label: string, change: (short: Short, text: string) => void, key: string) {
    return html`<div class=${name} role="textbox" aria-label=${label} data-hint=${label} contenteditable=${this.still ? 'false' : 'plaintext-only'} spellcheck="false" .textContent=${live(value)} ?data-empty=${!value}
      @input=${(event: Event) => { const text = (event.currentTarget as HTMLElement).textContent!; this.edit(short => change(short, text), key); }}
      @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); (event.currentTarget as HTMLElement).blur(); } }} @blur=${() => { this.#typed = ''; }}></div>`;
  }
  protected tone(id: string) { const at = this.short!.materials.findIndex(row => row.id === id); return `var(--model-tone-${at % TONES + 1})`; }
}
