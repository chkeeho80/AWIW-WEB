// The star in its corner, small and turning slowly: it leans to the pointer, and is wide awake or dreaming when it is told to be.
import { motionReduced } from '../base.ts';
import { onWear, starBody, worn } from './body.ts';

const WIDE = 720, STILL = Array<number>(7).fill(0);

export class StarLight {
  readonly #canvas: HTMLCanvasElement; readonly #draw: ReturnType<typeof starBody>; readonly #pen: CanvasRenderingContext2D;
  #frame = 0; #last = 0; #time = .8; #x = 0; #y = 0; #toX = 0; #toY = 0; #dream = 0; #seen = false;
  /** It dreams of the works while nobody needs it. */
  dreaming = false;

  constructor(canvas: HTMLCanvasElement, signal: AbortSignal) {
    this.#canvas = canvas; this.#pen = canvas.getContext('2d')!; this.#draw = starBody(this.#pen);
    const seen = new IntersectionObserver(rows => { this.#seen = rows.at(-1)!.isIntersecting; this.wake(); }), motion = new MutationObserver(() => this.wake());
    seen.observe(canvas); motion.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
    signal.addEventListener('abort', () => { seen.disconnect(); motion.disconnect(); cancelAnimationFrame(this.#frame); });
    for (const type of ['visibilitychange', 'fullscreenchange']) document.addEventListener(type, () => this.wake(), { signal });
    window.addEventListener('resize', () => this.wake(), { signal }); onWear(() => { this.#fit(); this.#paint(); this.wake(); }, { signal });
  }
  /** Fine threads are lost when a large picture is shown small: a look of its own is drawn as large as it is seen. */
  #fit() {
    const canvas = this.#canvas, wide = worn() && Math.min(WIDE, Math.ceil(canvas.getBoundingClientRect().width * devicePixelRatio / 20) * 40) || WIDE, high = wide * 11 / 18;
    if (canvas.width !== wide || canvas.height !== high) { canvas.width = wide; canvas.height = high; this.#pen.setTransform(wide / 360, 0, 0, wide / 360, wide / 2, high / 2); }
    canvas.toggleAttribute('data-own', Boolean(worn()));
  }
  #paint() { this.#draw(this.#time, 0, this.#x, this.#y, 1, this.#dream, STILL, 0); }
  #tick = (now: number) => {
    this.#frame = 0; if (!this.#seen || document.hidden || motionReduced()) { this.#last = 0; return; }
    // About 20 times a second is enough for the small light by itself, and more while it follows the pointer.
    const passed = now - this.#last;
    if (passed > (Math.abs(this.#toX - this.#x) + Math.abs(this.#toY - this.#y) < .01 ? 48 : 32)) {
      this.#dream += (Number(this.dreaming) - this.#dream) * .085; if (this.#last) this.#time += Math.min(85, passed) * (.001 - this.#dream * .0004); this.#last = now;
      this.#x += (this.#toX - this.#x) * .15; this.#y += (this.#toY - this.#y) * .15; this.#paint();
    }
    this.#frame = requestAnimationFrame(this.#tick);
  };
  wake() {
    if (!this.#seen || document.hidden) return; this.#fit();
    if (motionReduced()) { this.#dream = Number(this.dreaming); this.#x = this.#y = 0; this.#paint(); } else this.#frame ||= requestAnimationFrame(this.#tick);
  }
  /** Towards the pointer; without one it looks straight ahead again. */
  lean(at?: { clientX: number; clientY: number }) {
    const box = this.#canvas.getBoundingClientRect(); this.#toX = at ? Math.tanh((at.clientX - box.x - box.width / 2) / 90) : 0; this.#toY = at ? Math.tanh((at.clientY - box.y - box.height / 2) / 90) : 0;
  }
}
