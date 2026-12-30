// The AI requests window: what an AI app wants to do in AWIW, to be allowed or refused one by one. Closing it answers nothing.
import { css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { getLocale, koEn } from '../../../shared/i18n.js';
import { aiRequests, answerAi, recordsBroken, requestFrom, requestName, startRecordsAgain, type AiRequest } from '../../data/ai-requests.ts';
import { AskWindow, askFrame } from '../../parts/ask-window.ts';
import { base } from '../../parts/base.ts';

const expiry = (time: string) => new Date(time).toLocaleTimeString(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { hour: 'numeric', minute: '2-digit' });

class AiRequestsWindow extends AskWindow<void> {
  static properties = { answering: { state: true }, error: { state: true } };
  declare private answering: string;
  declare private error: string;
  protected readonly none = undefined;
  #unwatch = () => {};
  constructor() { super(); this.answering = ''; this.error = ''; }
  connectedCallback() { super.connectedCallback(); this.#unwatch = aiRequests.subscribe(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#unwatch(); }

  static styles = [base, askFrame, css`
    dialog { --ask-width: 760px; padding: 30px 34px 34px; font-size: var(--font-size-14); }
    header { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
    h2 { font-size: var(--font-size-24); }
    p { margin: 12px 0; color: var(--color-ink-muted); overflow-wrap: anywhere; }
    .warn { color: var(--color-progress); }
    .error { color: var(--color-danger); }
    article { margin-top: 26px; }
    h3 { margin: 0; font-size: var(--font-size-16); font-weight: var(--weight-medium); }
    article p { margin: 4px 0 10px; }
    pre { max-height: 240px; margin: 6px 0 12px; padding: 12px 14px; overflow: auto; scrollbar-width: thin; border-radius: var(--radius-12); background: var(--color-raised-2); font-family: var(--font-family-mono); font-size: var(--font-size-12); white-space: pre-wrap; overflow-wrap: anywhere; }
    .actions { display: flex; align-items: center; gap: 10px; }
    .actions span { margin-right: auto; color: var(--color-ink-subtle); }
    button { height: 38px; padding: 0 18px; border: 0; border-radius: var(--radius-pill); background: color-mix(in srgb, var(--color-ink) 8%, transparent); color: inherit; font: inherit; white-space: nowrap; cursor: pointer; transition: background var(--duration-fast); }
    button:hover:enabled { background: color-mix(in srgb, var(--color-ink) 16%, transparent); }
    button:disabled { opacity: .4; cursor: default; }
    .allow:enabled { background: var(--color-accent); color: var(--color-on-accent); }
    .allow:hover:enabled { background: color-mix(in srgb, var(--color-accent) 85%, var(--color-ink)); }
  `];

  render() {
    const items = aiRequests.get().data?.items ?? [], broken = recordsBroken();
    return html`<dialog aria-labelledby="heading"><header>
        <h2 id="heading">${broken ? koEn('AI 실행 기록 복구 필요', 'AI execution records need recovery') : koEn('AI의 앱 작업 실행 승인', 'Confirm AI application requests')}</h2>
        <button type="button" @click=${this.leave}>${koEn('닫기', 'Close')}</button></header>
      ${broken ? html`<p class="warn" role="alert">${koEn('AI 실행 기록을 안전하게 읽거나 저장하지 못해 실행 확인이 필요한 MCP 작업을 보류했어요. 이전 작업이 중복 실행되지 않도록 기존 기록은 보존했어요. 새 기록으로 시작하면 옛 기록 파일은 지우지 않고 따로 옮겨 두고, 승인을 다시 할 수 있어요. AI가 하던 작업이 있었다면 끝났는지 먼저 확인하세요.',
          'AWIW cannot safely read or save AI execution records. MCP operations that require execution confirmation are paused to prevent repeating an earlier operation. Existing records are preserved. Starting new records moves the old files aside without deleting them, and requests can be approved again. If an AI was in the middle of something, check first whether it was done.')}</p>
          <div class="actions"><button type="button" class="allow" data-action="new-records" ?disabled=${Boolean(this.answering)} @click=${this.#newRecords}>${koEn('새 기록으로 시작', 'Start new records')}</button></div>`
        : html`<p>${koEn('대상과 요청 내용을 확인하세요. 승인한 작업은 파일 삭제·설치·명령 실행·외부 전송을 할 수 있어요. 창을 닫아도 승인되지 않아요.',
          'Check the exact target and arguments. Approving can delete files, install software, execute commands or transfer data externally. Closing this window does not approve anything.')}</p>`}
      ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
      ${items.length ? repeat(items, item => item.id, item => this.#item(item, broken)) : html`<p>${koEn('승인을 기다리는 요청이 없어요.', 'No pending requests.')}</p>`}</dialog>`;
  }
  #item(item: AiRequest, broken: boolean) {
    const held = broken || Boolean(this.answering);
    return html`<article><h3>${requestName(item)}</h3><p>${requestFrom(item)} · ${item.toolName}</p>
      ${item.review ? html`<h3>${koEn('AWIW에서 확인한 실제 실행 대상', 'Verified target from AWIW')}</h3><pre>${JSON.stringify(item.review, null, 2)}</pre>` : nothing}
      <pre>${JSON.stringify(item.arguments, null, 2)}</pre>
      <div class="actions"><span>${koEn(`${expiry(item.expiresAt)}까지`, `Until ${expiry(item.expiresAt)}`)}</span>
        <button type="button" ?disabled=${held} @click=${() => this.#answer(item, 'deny')}>${koEn('거절', 'Deny')}</button>
        <button type="button" class="allow" ?disabled=${held} @click=${() => this.#answer(item, 'approve')}>${koEn('이 내용으로 실행 승인', 'Approve this exact request')}</button></div></article>`;
  }
  #newRecords = async () => {
    this.answering = 'records'; this.error = '';
    try { await startRecordsAgain(); } catch (error) { this.error = (error as Error).message; } finally { this.answering = ''; }
  };
  async #answer(item: AiRequest, answer: 'approve' | 'deny') {
    this.answering = item.id; this.error = '';
    try { await answerAi(item, answer); } catch (error) { this.error = (error as Error).message; } finally { this.answering = ''; }
  }
}
customElements.define('awiw-ai-requests', AiRequestsWindow);

export const openAiRequests = () => new AiRequestsWindow().ask();
