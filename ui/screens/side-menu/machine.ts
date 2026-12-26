// The island below the menu: this PC (memory in use as a ring), ComfyUI on or off, and the work going on when there is some.
// Pointing at it opens the rest. When work starts the island opens by itself as far as the work line for a moment (from there
// only the icon column opens it further), then a light goes round its edge until the work is done.
import { LitElement, html, nothing, svg } from 'lit';
import { styleMap } from 'lit/directives/style-map.js';
import { enKo as tr, getLocale } from '../../../shared/i18n.js';
import { builtinPreparationHint, readBuiltinPreparation } from '../../../shared/comfy-preparation.js';
import { engineReady, watchEngine } from '../../../shared/comfy-engine.js';
import { activeWork, type Work } from '../../data/active-work.ts';
import { environmentList, environmentOnShow } from '../../data/comfy-environments.ts';
import type { Reading } from '../../data/live.ts';
import { pcResources, type PcResources } from '../../data/pc-resources.ts';
import { base } from '../../parts/base.ts';
import { zoomOf } from '../../parts/side-menu.ts';
import { machineStyles } from './machine-style.ts';
import { number, workWords } from './words.ts';

const GPU_KEY = 'awiw.resources-gpu', ICON_COLUMN = 56, MOMENT = 5000, RING = 2 * Math.PI * 15;
const saved = (key: string) => { try { return localStorage.getItem(key) ?? ''; } catch { return ''; } };
const save = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* kept for this visit only */ } };

type Amount = number | null | undefined;
const known = (value: Amount): value is number => Number.isFinite(value) && (value as number) >= 0;
const share = (used: Amount, total: Amount) => known(used) && known(total) && total > 0 && used <= total ? used / total * 100 : null;
const percent = (value: Amount) => known(value) && value <= 100 ? `${number(value)}%` : '—';
const gib = (value: Amount) => known(value) ? number(value / 1024 ** 3, 1) : '—';
const level = (value: Amount) => !known(value) || value < 85 ? '' : value < 95 ? 'is-high' : 'is-full';

export class Machine extends LitElement {
  static styles = [base, machineStyles];
  static properties = { narrow: { type: Boolean, reflect: true }, quiet: { attribute: false }, pc: { state: true }, work: { state: true },
    open: { state: true }, begun: { state: true }, gpu: { state: true } };
  declare narrow: boolean;
  /** Home, and Edit with its tools at the bottom left: the island opens only when pointed at. */
  declare quiet: boolean;
  declare private pc: Reading<PcResources>;
  declare private work: Work | null;
  declare private open: boolean;
  /** Work started a moment ago. */
  declare private begun: boolean;
  declare private gpu: string;
  private stops: (() => void)[] = [];
  private said = '';
  private moment = 0;

  constructor() {
    super();
    this.narrow = false; this.quiet = false; this.pc = pcResources.get(); this.work = activeWork.get();
    this.open = false; this.begun = false; this.gpu = saved(GPU_KEY);
  }
  connectedCallback() {
    super.connectedCallback();
    const again = () => this.requestUpdate();
    this.stops = [pcResources.subscribe(pc => { this.pc = pc; }), environmentList.subscribe(again), watchEngine(again), activeWork.subscribe(work => {
      // Work already going on when the page was opened did not start now.
      if (this.work && !this.work.primary && work?.primary) this.begin();
      this.work = work;
    })];
    window.addEventListener('awiw:languagechange', again);
    this.stops.push(() => window.removeEventListener('awiw:languagechange', again));
  }
  disconnectedCallback() { super.disconnectedCallback(); clearTimeout(this.moment); for (const stop of this.stops) stop(); }

  private begin() { this.begun = true; clearTimeout(this.moment); this.moment = window.setTimeout(this.settle, MOMENT); }
  /** Not folded away under the pointer or the keyboard. */
  private settle = () => {
    if (this.renderRoot.querySelector('.island')?.matches(':hover, :focus-within')) this.moment = window.setTimeout(this.settle, 1000);
    else this.begun = false;
  };
  /** The work line stands open by itself. */
  private get lined() { return this.begun && !this.narrow && !this.quiet && !!this.work?.primary; }

  private point = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return;
    const island = event.currentTarget as HTMLElement;
    if (!this.lined || event.clientX - island.getBoundingClientRect().left < ICON_COLUMN * zoomOf(island)) this.open = true;
  };
  private leave = () => { this.open = !this.lined && !!this.renderRoot.querySelector(':focus-visible, select:focus'); };
  private focusIn = (event: FocusEvent) => {
    const to = event.target as HTMLElement;
    if (to.matches(':focus-visible') && !(this.lined && to.matches('awiw-work-line'))) this.open = true;
  };
  private focusOut = (event: FocusEvent) => {
    if (!(event.currentTarget as Element).contains(event.relatedTarget as Node | null)) this.open = false;
  };

  private comfy() {
    const list = environmentList.get(), row = environmentOnShow(), setup = !row && list.builtin ? readBuiltinPreparation(list.builtin) : null;
    const hint = setup && builtinPreparationHint(setup), on = !!row && !list.error && engineReady(row.id);
    const state = list.error ? tr('Status unavailable', '상태 확인 불가') : !list.loaded ? tr('Checking connection', '연결 확인 중')
      : !row ? hint?.title ?? tr('No registered environment', '등록된 환경 없음') : on ? tr('Online', '연결됨') : tr('Offline', '연결 끊김');
    const words = tr('Open ComfyUI Launcher', 'ComfyUI 런처 열기') + ' · ' + [row?.name, state, hint?.stage].filter(Boolean).join(' · ');
    return html`<a class="comfy ${on ? 'is-on' : ''}" href="#comfy/launcher" aria-label=${words} title=${words}>
      <i class="plug"></i><span class="copy"><b>ComfyUI</b><small role="status">${state}</small></span></a>`;
  }
  private computer() {
    const { data, error } = this.pc, gpus = data?.gpus ?? [];
    // A chosen GPU missing from one reading comes back with the next; meanwhile the first one is shown.
    const gpu = gpus.find(item => String(item.id) === this.gpu) ?? gpus[0];
    const live = !!data && !error, ram = share(data?.memory.usedBytes, data?.memory.totalBytes), vram = share(gpu?.memoryUsedBytes, gpu?.memoryTotalBytes);
    const lit = (value: Amount) => live ? level(value) : '', tight = [lit(ram), lit(vram)];
    const warning = tight.includes('is-full') ? tr('Memory nearly full', '메모리가 거의 가득 참') : tight.includes('is-high') ? tr('Memory usage is elevated', '메모리 사용량 높음') : '';
    const note = warning || (error ? data ? tr('Last reading', '마지막 측정값') : tr('Resources unavailable', '리소스 확인 불가') : '');
    const name = gpu?.name || tr('GPU readings unavailable', 'GPU 정보 확인 불가');
    const rows: [string, string, string][] = [
      ['VRAM', gpu ? `${gib(gpu.memoryUsedBytes)} / ${gib(gpu.memoryTotalBytes)} GiB` : '—', lit(vram)],
      ['RAM', data ? `${gib(data.memory.usedBytes)} / ${gib(data.memory.totalBytes)} GiB` : '—', lit(ram)],
      ['CPU', percent(data?.cpu.usagePercent), lit(data?.cpu.usagePercent)],
      ['GPU', percent(gpu?.usagePercent), lit(gpu?.usagePercent)],
      // The maker's name does not fit beside the temperature; the whole name shows on pointing.
      [name.replace(/^NVIDIA /, ''), `${known(gpu?.temperatureC) ? number(gpu.temperatureC) : '—'} °C`, ''],
    ];
    const measured = new Date(data?.sampledAt ?? ''), at = Number.isFinite(measured.getTime()) ? measured.toLocaleTimeString(getLocale() === 'ko' ? 'ko-KR' : 'en-US') : '';
    return { extra: (gpus.length > 1 ? 32 : 0) + (note ? 22 : 0), part: html`
      <section class="pc" tabindex="0" role="group" aria-label=${[tr('This PC', '내 PC'), ...rows.map(([word, value]) => `${word} ${value}`), note].filter(Boolean).join(' · ')}>
        <span class="ring ${lit(vram)}" aria-hidden="true"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/>
          <circle class="used" cx="18" cy="18" r="15" stroke-dasharray=${RING} stroke-dashoffset=${RING * (1 - (vram ?? 0) / 100)}/></svg><b>${vram === null ? '—' : number(vram)}</b></span>
        ${this.work?.primary && !this.narrow ? nothing : html`<span class="summary" aria-hidden="true"><b>${tr('This PC', '내 PC')}</b><small>VRAM ${percent(vram)}</small></span>`}
        <div class="details">
          <dl>${rows.map(([word, value, state]) => html`<div class=${state}><dt title=${word === rows[4][0] ? name : word}>${word}</dt><dd>${value}</dd></div>`)}</dl>
          ${gpus.length > 1 ? html`<select aria-label=${tr('Select GPU', 'GPU 선택')} @change=${(event: Event) => { this.gpu = (event.target as HTMLSelectElement).value; save(GPU_KEY, this.gpu); }}>
            ${gpus.map((item, index) => html`<option value=${item.id} ?selected=${item === gpu}>${item.name || `GPU ${index + 1}`}</option>`)}</select>` : nothing}
          ${note ? html`<small class="note ${warning ? 'is-tight' : ''}" role="status" title=${at && tr(`Measured at ${at}`, `${at} 측정`)}>${note}</small>` : nothing}
        </div>
      </section>` };
  }
  protected render() {
    const { extra, part } = this.computer(), working = !!this.work?.primary, { lined, open } = this;
    // The stage is said, not each step or byte.
    if (this.work) this.said = working ? workWords(this.work).said : this.said && tr('All tasks finished', '진행 중인 작업이 끝났어요');
    return html`<div class="island glass ${open ? 'is-open' : ''} ${lined ? 'is-lined' : ''}" style=${styleMap({ '--opened': `${202 + extra}px` })}
      @pointermove=${this.point} @pointerleave=${this.leave} @focusin=${this.focusIn} @focusout=${this.focusOut}>
      <slot name="work"></slot>
      ${this.comfy()}${part}
      ${working && !this.narrow ? html`<svg class="round ${lined || open ? '' : 'is-shown'}" aria-hidden="true">${[36, 30, 24, 18, 12, 6].map(tail => svg`<rect pathLength="100" style=${`--tail:${tail}px`}/>`)}</svg>` : nothing}
      <span class="said" role="status">${this.said}</span>
    </div>`;
  }
}
