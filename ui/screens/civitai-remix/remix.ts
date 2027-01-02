// Civitai › Remix (#civitai/remix): one press, and the AI lays out forty pictures people liked, takes one thing from each of three
// or four of them and makes a picture nobody has seen.
import { LitElement, html, nothing } from 'lit';
import { base } from '../../parts/base.ts';
import { getLocale } from '../../../shared/i18n.js';
import { civitaiVisitUrl } from '../../../shared/civitai-visit-links.js';
import { madeWhen } from '../../parts/earlier-works.ts';
import { visitDomain } from '../../data/civitai-settings.ts';
import { ModelPicker, type Making } from '../../parts/create/model-picker.ts';
import { environmentList } from '../../data/comfy-environments.ts';
import { keptModels, remixModels } from '../../../shared/remix-model.js';
import type { ModelChoice } from '../../data/model-choices.ts';
import { asFinished, chooseModel, chosenModel, isRunning, keptPicture, keptSmall, pastRemixes, remixWall, sawRemix, seenRemix, startRemix, stopRemix, watchRemix, type PastRemix, type RemixJob, type RemixLora } from '../../data/remix.ts';
import { RemixStage, type Moment, type StagePhase } from './stage.ts';
import { say } from './text.ts';
import { modelButtonStyles } from '../../parts/create/model-picker.ts';
import { styles } from './styles.ts';

type RemixContext = {
  /** The picture's own window. */
  openPicture(assetId: string): void;
};
/** Where a problem is solved; the rest are only told. */
const WAY_OUT: Record<string, string> = { 'no-ai': '#settings/ai-connections', 'no-ai-answered': '', 'no-engine': '#comfy/launcher', 'engine-off': '#comfy/launcher', 'engine-starting': '', 'no-model': '#comfy/model-hub', 'no-materials': '#civitai/curate' };

export class CivitaiRemix extends LitElement {
  static override styles = [base, modelButtonStyles, styles];
  static override properties = { phase: { state: true }, job: { state: true }, trouble: { state: true }, spot: { state: true }, known: { state: true }, past: { state: true }, opened: { state: true }, side: { state: true } };
  context!: RemixContext;
  private declare phase: StagePhase;
  private declare job: RemixJob | null;
  private declare trouble: { code: string; message: string } | null;
  private declare spot: Parameters<ConstructorParameters<typeof RemixStage>[1]['settled']> | null;
  /** Whether there is a last remix to show: until then nothing is said, so that the title does not flash over it. */
  private declare known: boolean;
  /** The remixes made so far, and the one of them that is shown again. */
  private declare past: PastRemix[];
  private declare opened: PastRemix | null;
  /** Where the LoRAs stand once the picture is being drawn; null before. */
  private declare side: RemixStage['side'] | null;
  private stage?: RemixStage;
  private leaving = new AbortController();
  /** Pressed, and the server has not answered yet: what it says of an earlier remix is not this one. */
  private starting = false;
  /** A remix whose end has been told: it is not shown again by itself. */
  private over = seenRemix();
  private sayTimer = 0;
  private models = new ModelPicker(() => this.requestUpdate());

  constructor() { super(); this.phase = 'idle'; this.job = null; this.trouble = null; this.spot = null; this.known = false; this.past = []; this.opened = null; this.side = null; }

  override firstUpdated() {
    const { signal } = this.leaving, stage = this.stage = new RemixStage(this.renderRoot.querySelector('canvas')!, {
      phase: phase => {
        this.phase = phase;
        if (phase !== 'done') this.opened = null; else if (this.job && !this.opened) sawRemix(this.job.id);
        this.side = phase === 'done' ? this.stage!.side : null;
        if (phase === 'past') this.point(null); else this.write('', '', null);
      },
      pointed: remix => { if (this.phase === 'past') this.point(remix); },
      opened: remix => { this.opened = remix; },
      moment: (moment, beside) => this.tell(moment, beside),
      settled: (...spot) => { this.spot = spot; this.side = this.stage!.side; },
    });
    signal.addEventListener('abort', () => { clearTimeout(this.sayTimer); stage.close(); });
    signal.addEventListener('abort', watchRemix(job => this.hear(job)));
    signal.addEventListener('abort', visitDomain.subscribe(() => this.requestUpdate()));
    signal.addEventListener('abort', environmentList.subscribe(() => this.requestUpdate()));
    void this.recall();
    remixWall(signal).then(items => { if (!signal.aborted) stage.wall(items); }, () => { /* The word stands by itself; pressing it says what is wrong. */ });
  }
  override disconnectedCallback() { super.disconnectedCallback(); this.leaving.abort(); }
  override updated(changed: Map<string, unknown>) { if (['job', 'phase', 'opened'].some(key => changed.has(key))) this.stage?.label([...this.renderRoot.querySelectorAll<HTMLElement>('.caption')]); }

  /** Reads the remixes made so far; until it can, there are none to look at. */
  private async recall() {
    const past = await pastRemixes(this.leaving.signal).catch(() => null);
    if (!past || !this.isConnected) return;
    this.past = past; this.stage!.remember(past);
  }
  private look() { this.stage!.look(); this.renderRoot.querySelector('main')!.focus({ preventScroll: true }); void this.recall(); }
  private keys = (event: KeyboardEvent) => {
    const { phase } = this, by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (event.key === 'Escape' && phase === 'past') this.stage!.rest();
    else if (event.key === 'Escape' && this.opened) this.stage!.back();
    else if (phase === 'past' && by) this.stage!.step(by);
    else if (phase === 'past' && event.key === 'Enter' && event.target === event.currentTarget) this.stage!.choose();
    else return;
    event.preventDefault();
  };

  private hear(job: RemixJob | null | undefined) {
    if (job !== undefined) this.known = true;
    if (this.starting || !job || job.id === this.over) return;
    if (job.status === 'complete' && this.job?.status !== 'complete') void this.recall();
    if (isRunning(job) || job.status === 'complete') { if (isRunning(job)) this.trouble = null; this.job = job; this.stage!.follow(job); return; }
    this.over = job.id;
    if (this.phase !== 'run') return;
    if (job.status === 'failed') this.trouble = { code: job.error?.code || '', message: job.error?.message || '' };
    this.stage!.rest();
  }
  private async start() {
    if (this.starting || this.phase === 'run') return;
    this.starting = true; this.trouble = null; this.over = this.job?.id || '';
    this.stage!.begin();
    try { await startRemix(getLocale() === 'ko' ? 'ko' : 'en').then(job => { this.starting = false; this.hear(job); }); }
    catch (error) {
      const { code, message } = error as { code?: string; message: string };
      if (!this.isConnected) return;
      this.trouble = { code: code || '', message }; this.stage!.rest();
    } finally { this.starting = false; }
  }
  /** Back to the first page; the picture stays among the assets. */
  private leave() { this.over = this.job?.id || ''; this.stage!.rest(); }
  private async stop() {
    this.leave();
    await stopRemix().catch(() => { /* It ends by itself. */ });
  }

  // ---------- what is said ----------
  private tell(moment: Moment, beside: number | null) {
    const { job } = this, idea = job?.idea || '';
    this.side = moment === 'drawing' || moment === 'checking' || moment === 'redrawing' ? this.stage!.side : null;
    if (moment === '') this.write('', '', beside);
    else if (typeof moment === 'number') this.write(job?.picks[moment]?.why || '', '', beside);
    else if (moment === 'spreading') this.write(say('spreading'), job?.total ? say('drawn', { count: job.total.toLocaleString() }) : '', beside);
    else if (moment === 'choosing') this.write(say('choosing'), say('reading'), beside);
    else this.write(idea, moment === 'idea' ? '' : [say(moment), moment === 'checking' ? '' : job?.model].filter(Boolean).join(' · '), beside);
  }
  private point(remix: PastRemix | null) {
    if (remix) this.write(remix.idea, madeWhen(Date.parse(remix.madeAt)), null);
    else this.write(this.past.length === 1 ? say('soFarOne') : say('soFar', { count: this.past.length.toLocaleString() }), '', null);
  }
  /** The old words go before the new ones come. */
  private write(main: string, more: string, beside: number | null) {
    const box = this.renderRoot.querySelector<HTMLElement>('.say')!, [first, second] = box.children as unknown as [HTMLElement, HTMLElement];
    if (first.textContent === main && box.classList.contains('in') && box.classList.contains('beside') === (beside !== null)) { second.textContent = more; return; }
    box.classList.remove('in'); clearTimeout(this.sayTimer);
    this.sayTimer = window.setTimeout(() => {
      first.textContent = main; second.textContent = more;
      box.classList.toggle('beside', beside !== null); box.style.left = beside === null ? '' : beside + 'px';
      box.classList.toggle('in', !!main);
    }, main ? 110 : 200);
  }

  /** The image model that will draw, or the several one is drawn from: the same button and window as where pictures are made. */
  private making(): Making | null {
    const environmentId = environmentList.get().builtin?.environmentId;
    if (!environmentId) return null;
    const keep = (choices: ModelChoice[]) => { chooseModel(keptModels(this.models.list!, choices)); this.requestUpdate(); };
    return { kind: 'image', environmentId, signal: this.leaving.signal, title: say('word'), name: '', only: true,
      now: list => { const [row] = remixModels(list, chosenModel()); return [...list.items, ...list.mine].find(({ id }) => id === row?.id) ?? null; }, use: ({ choice }) => keep([choice]),
      several: { now: list => remixModels(list, chosenModel()), put: keep } };
  }
  private model() {
    const making = this.making();
    return !making ? nothing : this.models.title(making) ? this.models.view(making) : html`<span hidden>${this.models.view(making)}</span>`;
  }
  private problem({ code, message }: { code: string; message: string }) {
    if (!Object.hasOwn(WAY_OUT, code)) return html`<p class="about" role="alert">${say('failed', { message })}</p>`;
    return html`<p class="about" role="alert">${say(code)}${WAY_OUT[code] ? html`<button @click=${() => location.assign(WAY_OUT[code]!)}>${say(code + '-go')}</button>` : nothing}</p>`;
  }
  private hands(loras: RemixLora[], { left, middle }: RemixStage['side']) {
    // The side menu floats over a wide page's left edge. Without room for words the covers alone hold on inside the picture.
    const free = Math.max(26, 92 - this.getBoundingClientRect().left), bare = left - free < 200;
    return html`<div class="hands ${bare ? 'bare' : ''}" style="top:${middle}px;${bare ? `left:${left}px` : `width:${left}px;padding-left:${free}px`}"><p>${say('hands')}</p>
      ${loras.map((lora, at) => html`<a style="--at:${at}" href=${civitaiVisitUrl(`https://civitai.com/models/${lora.modelId}?modelVersionId=${lora.versionId}`, visitDomain.get())} target="_blank" rel="noopener noreferrer" title="${lora.name} · ${lora.strength}">
        <span><b>${lora.name}</b>${lora.gives}</span><i>${lora.picture ? html`<img src=${lora.picture} alt="" @error=${(event: Event) => (event.target as HTMLElement).remove()}>` : nothing}</i></a>`)}</div>`;
  }
  private finished(job: RemixJob) {
    const [picture, end] = this.spot!, { image } = job, making = this.making();
    return html`
      <button class="picture" style="left:${picture.left}px;top:${picture.top}px;width:${picture.width}px;height:${picture.height}px" aria-label=${say('open')} ?disabled=${!image?.assetId}
        @click=${() => this.context.openPicture(image!.assetId!)}>${this.stage!.draws ? nothing : html`<img src=${keptPicture(image!)} alt=${job.idea || ''}>`}</button>
      <div class="end ${end ? 'tall' : 'wide'}" style=${end ? `left:${end.left}px;top:${end.top}px` : ''}>
        <p class="idea">${job.idea}${job.model && (this.opened || making && this.models.title(making) !== job.model) ? html`<small>${job.model}</small>` : nothing}</p>
        <div class="acts"><button class="pill main" @click=${this.start}>${say('again')}</button>
          ${this.opened ? html`<button class="pill" @click=${() => this.stage!.back()}>${say('toPast')}</button>` : html`<button class="pill" @click=${this.leave}>${say('first')}</button>${this.model()}`}</div>
      </div>`;
  }
  override render() {
    const { phase, trouble, spot, past, side } = this, job = this.opened ? asFinished(this.opened) : this.job;
    return html`<main class=${this.known ? phase : phase + ' opening'} tabindex="-1" @keydown=${this.keys}>
      <canvas aria-hidden="true"></canvas>
      <div class="start"><button class="word" @click=${this.start}>${say('word')}</button>${trouble ? this.problem(trouble) : html`<p class="about">${say('about')}</p>`}${this.model()}</div>
      ${phase === 'idle' ? nothing : job?.picks.map((pick, at) => html`<a class="caption" href=${civitaiVisitUrl('https://civitai.com/images/' + pick.id, visitDomain.get())} target="_blank" rel="noopener noreferrer" title=${say('source')}
        @pointerenter=${() => { this.stage!.hot = at; }} @pointerleave=${() => { this.stage!.hot = -1; }}><b>${say(pick.kind)}</b>${pick.taken}</a>`)}
      ${past.length && this.stage?.draws ? html`<button class="shelf" ?inert=${phase !== 'idle'} @click=${this.look}><i>${past.slice(0, 3).map(remix => html`<img src=${keptSmall(remix)} alt="">`)}</i>${say('past')}</button>` : nothing}
      ${side && job?.loras?.length ? this.hands(job.loras, side) : nothing}
      <div class="say" aria-live="polite"><b></b><span></span></div>
      <button class="pill stop" @click=${this.stop}>${say('stop')}</button>
      ${phase === 'past' ? html`<button class="pill first" @click=${() => this.stage!.rest()}>${say('first')}</button>` : nothing}
      ${phase === 'done' && spot && job?.image ? this.finished(job) : nothing}
    </main>`;
  }
}
customElements.define('awiw-civitai-remix', CivitaiRemix);
