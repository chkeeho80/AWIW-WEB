// The logo on top of the island. It rests; while work runs an orange light writes it, as far as the work is, and with the end of the work the light goes back to
// being the dot of the i. Pointed at, it is written once, quickly. With less motion it only stands as far as the work is.
import { LitElement, css, html, type PropertyValues } from 'lit';
import { base, motionReduced } from '../../parts/base.ts';
import { LETTERS, PEN, REST } from './logo-shape.ts';

/** The size of the drawing, and the room round it for the light and for the dot's leap. */
const WIDE = 131, HIGH = 107, ROOM = 30, DOT = 7.6, ONCE = 1.5, HOME = .6;
const LENGTH = PEN.reduce((sum, line) => sum + line.length, 0);
const soft = (u: number) => u * u * (3 - 2 * u), between = (a: number, b: number, u: number) => a + (b - a) * u;
/** What swings out after the dot has landed, `t` seconds ago. */
const swing = (t: number, turns: number, calm: number) => t < 0 ? 0 : Math.exp(-calm * t) * Math.sin(t * turns * Math.PI * 2);
const penAt = (written: number) => { let left = Math.round(written * (LENGTH - 1)); for (const line of PEN) { if (left < line.length) return line[left]!; left -= line.length; } return PEN.at(-1)!.at(-1)!; };

class Logo extends LitElement {
  static properties = { working: { type: Boolean }, percent: { type: Number } };
  static styles = [base, css`
    :host { position: relative; display: block; width: 24px; aspect-ratio: ${WIDE} / ${HIGH}; }
    canvas { position: absolute; left: ${-ROOM / WIDE * 100}%; top: ${-ROOM / HIGH * 100}%; width: ${(WIDE + 2 * ROOM) / WIDE * 100}%; height: ${(HIGH + 2 * ROOM) / HIGH * 100}%; pointer-events: none; }
  `];
  declare working: boolean;
  /** How far the work is, 0 to 100; null where that is not known: the light waits where it is. */
  declare percent: number | null;
  /** How much of the logo is written, 0 to 1. */
  #written = 1; #way: 'rest' | 'work' | 'once' | 'home' = 'rest'; #since = 0; #last = 0; #frame = 0; #from = REST;
  #layer = document.createElement('canvas');

  constructor() { super(); this.working = false; this.percent = null; }
  connectedCallback() { super.connectedCallback(); window.addEventListener('awiw:uiscalechange', this.#again); }
  disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('awiw:uiscalechange', this.#again); cancelAnimationFrame(this.#frame); this.#frame = 0; }
  #again = () => requestAnimationFrame(() => this.#draw());
  /** Written once, when it is pointed at and nothing else is going on. */
  point() { if (this.#way === 'rest' && !motionReduced()) { this.#written = 0; this.#go('once'); } }

  protected firstUpdated() { if (this.working) this.#written = (this.percent ?? 0) / 100; }
  protected updated(changed: PropertyValues<this>) {
    if (changed.has('working') && this.working !== (this.#way === 'work')) {
      if (this.working) { if (this.hasUpdated && changed.get('working') === false) this.#written = 0; this.#go('work'); }
      else if (changed.get('working')) this.#go('home');
    }
    if (motionReduced() || !this.#frame) this.#draw();
  }
  #go(way: 'work' | 'once' | 'home') {
    if (way === 'home') this.#from = penAt(this.#written);
    this.#way = way; this.#since = this.#last = performance.now();
    if (motionReduced()) { if (way === 'home') this.#way = 'rest'; return; }
    this.#frame ||= requestAnimationFrame(this.#step);
  }
  #step = (time: number) => {
    const passed = Math.min(.1, Math.max(0, time - this.#last) / 1000), since = (time - this.#since) / 1000; this.#last = time; this.#frame = 0;
    if (motionReduced()) { if (this.#way !== 'work') this.#way = 'rest'; this.#draw(); return; }
    if (this.#way === 'work' && this.percent !== null) this.#written += (this.percent / 100 - this.#written) * (1 - Math.exp(-passed / .5));
    if (this.#way === 'once') { this.#written = soft(Math.min(1, since / ONCE)); if (since >= ONCE) this.#go('home'); }
    if (this.#way === 'home' && since > HOME + 2.5) this.#way = 'rest';
    this.#draw(since);
    if (this.#way !== 'rest') this.#frame ||= requestAnimationFrame(this.#step);
  };

  #draw(since = 0) {
    const canvas = this.renderRoot.querySelector('canvas'), box = canvas?.getBoundingClientRect(); if (!canvas || !box?.width) return;
    const scale = box.width / (WIDE + 2 * ROOM) * Math.max(2, devicePixelRatio), width = Math.round((WIDE + 2 * ROOM) * scale), height = Math.round((HIGH + 2 * ROOM) * scale);
    if (canvas.width !== width || canvas.height !== height) { canvas.width = this.#layer.width = width; canvas.height = this.#layer.height = height; }
    const style = getComputedStyle(this), [paper, orange, glow] = ['--color-logo-paper', '--color-logo-dot', '--color-logo-light'].map(name => style.getPropertyValue(name)) as [string, string, string];
    const way = this.#way, still = motionReduced(), written = way === 'work' && still ? (this.percent ?? 0) / 100 : this.#written, writing = way === 'work' || way === 'once';
    const landed = way === 'home' ? since - HOME : -1, sag = landed > 0 ? swing(landed, 1.8, 4) * 4 : 0;
    const on = (surface: HTMLCanvasElement) => { const pen = surface.getContext('2d')!; pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, width, height); pen.setTransform(scale, 0, 0, scale, ROOM * scale, ROOM * scale); return pen; };
    const letters = (pen: CanvasRenderingContext2D) => { pen.beginPath(); for (const line of LETTERS) {
      const at = line.map(([x, y]) => [x, y + sag * Math.exp(-(((x - REST[0]) / 34) ** 2))] as const), half = (a: readonly [number, number], b: readonly [number, number]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] as const;
      pen.moveTo(...half(at.at(-1)!, at[0]!)); at.forEach((point, index) => pen.quadraticCurveTo(...point, ...half(point, at[(index + 1) % at.length]!))); } pen.fill('evenodd'); };
    const pen = on(canvas), home = Math.min(1, Math.max(0, since / HOME)), [x, y] = writing ? penAt(written) : way === 'home'
      ? [between(this.#from[0], REST[0], soft(home)), between(this.#from[1], REST[1], soft(home)) - Math.sin(home * Math.PI) * 12] as const : REST;
    // (Work that ends before the logo is whole fills up while the dot flies home.)
    const rest = way === 'home' ? between(.24, 1, home) : .24, part = writing || way === 'home' && written < 1;
    pen.fillStyle = paper; pen.globalAlpha = part ? rest : 1; letters(pen); pen.globalAlpha = 1;
    if (part) {
      const layer = on(this.#layer); layer.lineWidth = 21; layer.lineCap = layer.lineJoin = 'round';
      let left = Math.round(written * LENGTH); for (const line of PEN) { if (left < 2) break; layer.beginPath(); for (const point of line.slice(0, left)) layer.lineTo(...point); layer.stroke(); left -= line.length; }
      layer.globalCompositeOperation = 'source-in'; const warm = layer.createRadialGradient(x, y, 4, x, y, 46); warm.addColorStop(0, glow); warm.addColorStop(1, paper); layer.fillStyle = way === 'home' ? paper : warm; letters(layer);
      layer.globalCompositeOperation = 'source-over'; pen.setTransform(1, 0, 0, 1, 0, 0); pen.drawImage(this.#layer, 0, 0); pen.setTransform(scale, 0, 0, scale, ROOM * scale, ROOM * scale);
    }
    // While it is not known how far the work is, the light breathes where it stands.
    const shine = writing ? way === 'work' && this.percent === null && !still ? .4 + .25 * Math.sin(since * 2.6) : .5 : landed > 0 ? .7 * Math.exp(-landed * 3.2) : 0;
    if (shine > .02) { const far = writing ? 24 : 28, halo = pen.createRadialGradient(x, y, 0, x, y, far); halo.addColorStop(0, orange); halo.addColorStop(1, 'transparent'); pen.globalAlpha = shine; pen.fillStyle = halo; pen.beginPath(); pen.arc(x, y, far, 0, 7); pen.fill(); pen.globalAlpha = 1; }
    const squash = swing(landed, 2.2, 5) * .3; pen.fillStyle = orange; pen.translate(x, y + DOT); pen.scale(1 + squash, 1 - squash);
    pen.beginPath(); pen.roundRect(-DOT, -2 * DOT, 2 * DOT, 2 * DOT, writing ? DOT : between(DOT, 4.2, way === 'home' ? home : 1)); pen.fill();
  }
  render() { return html`<canvas aria-hidden="true"></canvas>`; }
}
customElements.define('awiw-logo', Logo);
declare global { interface HTMLElementTagNameMap { 'awiw-logo': Logo } }
