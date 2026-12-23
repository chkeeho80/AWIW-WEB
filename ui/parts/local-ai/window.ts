// The writing AI's window, the same wherever it is opened: which two models write and review, and getting them ready on this PC.
// Opening it only looks. Closing it never stops a download: that goes on in the server until "Cancel preparation".
import { css, html, nothing } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { cancelLocalAi, goodPair, localAi, modelPair, prepareLocalAi, preparing, saveModelPair, writing, type LocalModel } from '../../data/local-ai.ts';
import { AskWindow, askFrame } from '../ask-window.ts';
import { base } from '../base.ts';

const size = (bytes: number) => bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GiB' : (bytes / 1024 ** 2).toFixed(1) + ' MiB';
const weight = (model: LocalModel) => model.bytes || model.sizeBytes || 0;
const link = (address = '') => { const url = URL.parse(address); return url?.protocol === 'https:' && !url.username && !url.password ? url.href : ''; };

class LocalAiWindow extends AskWindow<void> {
  static properties = { picked: { state: true }, pending: { state: true }, error: { state: true }, saved: { state: true } };
  /** The choice in the fields while it differs from the saved one. */
  declare picked: string[] | null;
  declare pending: boolean;
  declare error: string;
  declare saved: boolean;
  protected readonly none = undefined;
  #unwatch = () => {};

  constructor() { super(); this.picked = null; this.pending = false; this.error = ''; this.saved = false; }
  connectedCallback() { super.connectedCallback(); this.#unwatch = localAi.subscribe(() => this.requestUpdate()); localAi.refresh(); }
  disconnectedCallback() { super.disconnectedCallback(); this.#unwatch(); }

  /* A large title, and its two steps on a line of light at the left. */
  static styles = [base, askFrame, css`
    dialog {
      --ask-width: 780px; --glow: var(--color-progress); --line: 46px; padding: 46px 54px 42px 84px; border-radius: var(--radius-30);
      background: color-mix(in srgb, var(--color-stage) 90%, transparent); box-shadow: var(--shadow-ai-window); backdrop-filter: blur(26px); word-break: keep-all; font-size: var(--font-size-16);
    }
    dialog::before { content: ''; position: absolute; left: var(--line); top: 66px; bottom: 42px; width: 1px; background: linear-gradient(var(--glow), color-mix(in srgb, var(--glow) 30%, transparent) 26%, color-mix(in srgb, var(--glow) 12%, transparent) 84%, transparent); }
    dialog::after { content: ''; position: absolute; left: calc(var(--line) - 6px); top: 58px; width: 13px; height: 13px; border-radius: var(--radius-50pct); background: var(--color-glow-warm); box-shadow: var(--shadow-ai-light); }
    header { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; }
    h2 { font-size: var(--font-size-36); }
    h3 { position: relative; margin: 26px 0 10px; color: var(--color-ink-subtle); font-size: var(--font-size-14); font-weight: var(--weight-regular); }
    h3::before { content: ''; position: absolute; left: calc(var(--line) - 88px); top: 50%; width: 9px; height: 9px; margin-top: -4px; border-radius: var(--radius-50pct); background: var(--glow); }
    p { margin: 10px 0; color: var(--color-ink-muted); font-size: var(--font-size-15); }
    p.faint { color: var(--color-ink-subtle); }
    p.now { color: var(--color-accent); font-size: var(--font-size-24); font-weight: var(--weight-medium); }
    p.warn { color: var(--glow); }
    p.error { color: var(--color-danger); overflow-wrap: anywhere; }
    .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; margin: 14px 0; }
    label { min-width: 0; color: var(--color-ink-subtle); font-size: var(--font-size-14); }
    select { display: block; width: 100%; height: 46px; margin-top: 8px; padding: 0 16px; border: 0; border-radius: var(--radius-14); outline: 0; background: color-mix(in srgb, var(--color-ink) 6%, transparent); color: var(--color-ink); color-scheme: dark; font: inherit; font-size: var(--font-size-16); transition: background var(--duration-fast), box-shadow var(--duration-fast); }
    select:focus { background: color-mix(in srgb, var(--color-ink) 10%, transparent); box-shadow: var(--shadow-ai-field); }
    option { background: var(--color-raised-2); }
    .actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 14px; }
    button { height: 42px; padding: 0 20px; border: 0; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 8%, transparent); color: inherit; font: inherit; font-size: var(--font-size-15); white-space: nowrap; cursor: pointer; transition: background var(--duration-fast), transform var(--duration-fast); }
    button:hover:enabled { background: color-mix(in srgb, var(--color-ink) 16%, transparent); }
    button:active:enabled { transform: scale(.97); }
    button:disabled { opacity: .38; cursor: default; }
    .main:enabled { background: var(--glow); color: var(--color-stage); font-weight: var(--weight-medium); }
    .main:hover:enabled { background: color-mix(in srgb, var(--glow) 85%, var(--color-ink)); }
    ul { margin: 14px 0; padding: 0; list-style: none; }
    li { padding: 6px 0; }
    a { color: var(--glow); text-decoration: none; }
    a:hover { color: var(--color-ink); }
    progress { width: 100%; height: 7px; accent-color: var(--glow); }
    @media (max-width: 1400px) { dialog { --ask-width: 700px; --line: 38px; padding: 38px 40px 36px 72px; } dialog::before { top: 56px; } dialog::after { top: 48px; } h2 { font-size: var(--font-size-30); } h3::before { left: -38px; } }
    @media (max-width: 650px) { .pair { grid-template-columns: 1fr; } }
  `];

  render() {
    const { error } = localAi.get(), problem = error ? koEn(`요청을 처리하지 못했습니다: ${error.message}`, `Request could not be completed: ${error.message}`) : this.error;
    return html`<dialog aria-labelledby="heading"><header><h2 id="heading">${koEn('AI 설정', 'AI settings')}</h2><button type="button" @click=${this.leave}>${koEn('닫기', 'Close')}</button></header>
      ${this.#models()}${this.#setup()}${problem ? html`<p class="error" role="alert">${problem}</p>` : nothing}</dialog>`;
  }
  #models() {
    const { data } = localAi.get(), models = data?.runtime?.models ?? [], pair = this.picked ?? modelPair(data), good = goodPair(pair, models), locked = this.pending || writing(data) || preparing(data);
    const field = (at: number, text: string) => html`<label>${text}<select ?disabled=${locked} @change=${(event: Event) => this.#pick(at, (event.target as HTMLSelectElement).value)}><option value="">—</option>
      ${models.map(model => html`<option value=${model.id} .selected=${model.id === pair[at]}>${model.name || model.id} · ${model.installed ? koEn('설치됨', 'Installed') : koEn('다운로드 필요', 'Download needed')}</option>`)}</select></label>`;
    return html`<h3>${koEn('작성과 검토에 사용할 모델', 'Models for writing and review')}</h3>
      <p class="faint">${koEn('서로 다른 계열의 모델 두 개를 선택하세요. 두 모델 모두 후보 작성과 상대 모델 검토에 참여합니다.', 'Choose two model families. Both write candidates and review the other model’s work.')}</p>
      <div class="pair">${field(0, koEn('첫 번째 모델', 'First model'))}${field(1, koEn('두 번째 모델', 'Second model'))}</div>
      ${models.length && !good ? html`<p class="warn">${koEn('서로 다른 계열의 모델 두 개를 선택하세요.', 'Choose two different model families.')}</p>` : nothing}
      ${locked ? html`<p class="faint">${koEn('현재 AI 작업이 끝난 후 모델을 변경할 수 있습니다.', 'Wait for the current AI task before changing models.')}</p>` : nothing}
      <div class="actions"><button type="button" class="main" ?disabled=${locked || !this.picked || !good} @click=${() => this.#save(pair)}>${koEn('모델 선택 저장', 'Save model selection')}</button></div>
      ${this.picked ? html`<p class="faint">${koEn('선택한 모델을 준비하려면 먼저 모델 선택을 저장하세요.', 'Save this selection before preparing its models.')}</p>` : this.saved ? html`<p class="faint" role="status">${koEn('모델 선택을 저장했습니다.', 'Model selection saved.')}</p>` : nothing}`;
  }
  #setup() {
    const { data, error } = localAi.get(), runtime = data?.runtime, title = html`<h3>${koEn('AI 준비', 'AI setup')}</h3>`;
    if (!runtime) return html`${title}<p>${koEn('로컬 AI 확인 중…', 'Checking local AI…')}</p>`;
    const busy = preparing(data), ready = !error && (runtime.ready || runtime.status === 'ready'), blind = Boolean(runtime.vision && !runtime.vision.ready), needed = !ready || blind;
    const pair = modelPair(data), models = (runtime.models ?? []).filter(model => !pair.length || pair.includes(model.id));
    const download = (runtime.downloadBytes || models.filter(model => !model.installed).reduce((sum, model) => sum + weight(model), runtime.runtime?.installed ? 0 : runtime.runtime?.bytes ?? 0)) + (blind ? runtime.vision?.bytes ?? 0 : 0);
    const step = runtime.preparation ?? runtime.progress ?? {}, done = step.downloadedBytes ?? step.completedBytes ?? 0, total = step.totalBytes ?? 0;
    const failed = typeof runtime.error === 'string' ? runtime.error : runtime.error?.message, place = [runtime.runtime?.platform, runtime.runtime?.backend].filter(Boolean).join(' · ');
    return html`${title}<p class="now">${ready && !blind ? koEn('이 PC에서 사용 가능', 'Ready on this PC') : busy ? koEn('로컬 AI 준비 중', 'Preparing local AI')
        : ready ? koEn('글쓰기는 준비됐어요. 사진 읽기(이미지 리믹스)는 한 번 더 내려받아야 해요.', 'Writing is ready. Reading pictures (image remix) needs one more download.') : koEn('로컬 AI를 준비하면 시작할 수 있습니다', 'Prepare local AI to start')}</p>
      ${place ? html`<p class="faint">${koEn('로컬 AI', 'Local AI')} · ${place}</p>` : nothing}
      <p>${koEn('AWIW가 실행기와 모델을 다운로드하고 이 PC에서 실행합니다. Ollama나 Comfy 연결 없이 사용할 수 있습니다.', 'AWIW downloads the runtime and models, then runs them on this PC. No Ollama or Comfy connection is needed.')}</p>
      <ul>${models.map(model => html`<li>${model.name || model.label || model.id}${weight(model) ? ' · ' + size(weight(model)) : nothing}${link(model.licenseUrl) ? html` · <a href=${link(model.licenseUrl)} target="_blank" rel="noopener noreferrer">${model.license || koEn('라이선스', 'License')}</a>` : nothing}</li>`)}</ul>
      ${needed && download ? html`<p>${koEn('다운로드', 'Download')}: ${size(download)}</p>` : nothing}
      ${busy ? html`<p role="status">${step.label || step.current || step.file}${total ? ' · ' + koEn(`${size(total)} 중 ${size(done)}`, `${size(done)} of ${size(total)}`) : nothing}</p>
        <progress max=${total || nothing} value=${total ? Math.min(done, total) : nothing} aria-label=${koEn('로컬 AI 준비 중', 'Preparing local AI')}></progress>` : nothing}
      ${runtime.supported === false ? html`<p>${runtime.unsupportedReason || koEn('이 플랫폼에서는 자동 준비를 아직 지원하지 않습니다.', 'Automatic setup is not available on this platform yet.')}</p>` : nothing}
      ${failed ? html`<p class="error">${failed}</p>` : nothing}
      <div class="actions">${needed && !busy ? html`<button type="button" ?disabled=${runtime.supported === false || this.pending || writing(data) || Boolean(this.picked)} @click=${() => this.#act(prepareLocalAi)}>${koEn('로컬 AI 다운로드 및 준비', 'Download & prepare local AI')}</button>` : nothing}
        ${busy ? html`<button type="button" ?disabled=${this.pending} @click=${() => this.#act(cancelLocalAi)}>${koEn('준비 취소', 'Cancel preparation')}</button>` : nothing}
        <button type="button" ?disabled=${this.pending} @click=${() => this.#act(() => localAi.fresh())}>${koEn('상태 다시 확인', 'Refresh status')}</button></div>`;
  }

  #pick(at: number, id: string) {
    const saved = modelPair(localAi.get().data), next = [...(this.picked ?? saved)];
    next[at] = id; this.error = ''; this.saved = false;
    this.picked = next.join('\n') === saved.join('\n') ? null : next;
  }
  async #save(pair: string[]) {
    await this.#act(() => saveModelPair(pair));
    if (!this.error) { this.picked = null; this.saved = true; }
  }
  async #act(work: () => Promise<unknown>) {
    if (this.pending) return;
    this.pending = true; this.error = '';
    try { await work(); } catch (error) { this.error = (error as Error).message; } finally { this.pending = false; }
  }
}
customElements.define('awiw-local-ai', LocalAiWindow);

export const localAiLabel = () => koEn('이 PC의 AI 준비', 'Set up AI on this PC');
/** Answers when the window is closed; the signal closes it. */
export const openLocalAi = (signal?: AbortSignal) => new LocalAiWindow().ask(signal);
