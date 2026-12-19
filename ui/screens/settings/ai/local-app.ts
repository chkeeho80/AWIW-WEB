// ⑧ An app on this PC (Claude Desktop, Codex, Gemini CLI, another app): four numbered parts — what it may do (look only
// or all of AWIW; a choice for the text, nothing is saved), the setup AWIW wrote for it (copy), where to put it, start
// it again and look. The text is the server's own (decision in SCREEN.md); the page only picks which one.
import { html } from 'lit';
import { choices } from '../../../parts/choices.ts';
import { toClipboard } from '../../../parts/clipboard.ts';
import { aiConnections } from '../../../data/ai-connections.ts';
import { Leaf, aiHead, step } from '../rows.ts';
import { say } from '../text.ts';
import { localAppView, type LocalApp } from './view.ts';
import { sayAi, tra } from './text.ts';

const GUIDE: Record<LocalApp, string> = {
  json: 'https://modelcontextprotocol.io/docs/2026-07-28/develop/connect-local-servers',
  toml: 'https://learn.chatgpt.com/docs/extend/mcp',
  gemini: 'https://geminicli.com/docs/tools/mcp-server/',
  generic: 'https://modelcontextprotocol.io/docs/2026-07-28/develop/connect-local-servers',
};

export class LocalAppPage extends Leaf {
  app: LocalApp = 'json';
  /** Look only first, as before: all of AWIW is a choice the person makes. */
  #full = false;
  #copied = '';
  #watching: (() => void) | null = null;

  connectedCallback() { super.connectedCallback(); this.#watching = aiConnections.subscribe(() => this.requestUpdate()); }
  disconnectedCallback() { super.disconnectedCallback(); this.#watching?.(); }

  async #copy(text: string) {
    if (await toClipboard(text)) { this.#copied = tra('copied'); this.requestUpdate(); return; }
    // the browser refused: select the text so Ctrl+C copies it
    const code = this.renderRoot.querySelector('pre.code')!, range = document.createRange();
    range.selectNodeContents(code);
    const selection = getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
    this.#copied = tra('selected'); this.requestUpdate();
  }

  render() {
    const view = localAppView({ reading: aiConnections.get(), app: this.app, fullApp: this.#full });
    if (view.state !== 'ready') return html`<div class="page">${aiHead(this.item)}<div class="body"><p class="say">${view.error?.message ?? tra('loading')}</p></div></div>`;
    const appName = this.item ? say(this.item.name) : '';
    return html`<div class="page">
      ${aiHead(this.item)}
      <div class="body">
      ${step(1, tra('mayDo'), html`<div class="line"><span class="choices-row">${choices({ label: tra('mayDo'), size: 'large', value: view.scope.value,
          onPick: id => { this.#full = id === 'all'; this.#copied = ''; this.requestUpdate(); },
          options: [{ id: 'look', label: tra('lookOnly') }, { id: 'all', label: tra('allOfAwiw'), disabled: !view.scope.canChooseAll }] })}</span>
        <span class="count">${sayAi(view.scope.count)}</span></div>`, sayAi(view.scope.profile))}
      ${step(2, tra('copyWritten'), html`<pre class="code" data-format=${view.format}>${view.text}</pre>
        <div class="line"><button type="button" class="act main" data-action="copy" @click=${() => void this.#copy(view.text)}>${tra('copy')}</button>
          ${this.#copied ? html`<span class="good" role="status">${this.#copied}</span>` : ''}</div>`, tra('made'))}
      ${step(3, tra('putIn', { name: appName }), html`<p class="big">${sayAi(view.register)}</p><span class="mono dim">${sayAi(view.where)}</span>`, tra('copyNote'))}
      ${step(4, tra('startAgain'), html`<p class="big">${sayAi(view.confirm)}</p>
        <div class="links"><a href=${GUIDE[this.app]} target="_blank" rel="noopener noreferrer">${tra('officialGuide')} ↗</a><span class="dim">${tra('keepRunning')}</span></div>`)}
      </div>
    </div>`;
  }
}
customElements.define('awiw-settings-local-app', LocalAppPage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-local-app': LocalAppPage } }
