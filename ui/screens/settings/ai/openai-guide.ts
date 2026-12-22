// The OpenAI connection guide: a window (awiw-dialog) with two tabs — first connection, replacing a key — four steps
// each, the key settings table and where to read more. Opens on "replace a key" when a key is already saved.
import { LitElement, css, html } from 'lit';
import { base } from '../../../parts/base.ts';
import { choices, choicesStyles } from '../../../parts/choices.ts';
import { controls } from '../../../parts/controls.ts';
import '../../../parts/dialog/dialog.ts';
import { tra } from './text.ts';

/** OpenAI Platform pages the guide window and the page's guide fold link to. */
export const TUNNELS = 'https://platform.openai.com/settings/organization/tunnels';
export const KEYS = 'https://platform.openai.com/settings/organization/api-keys';
export const OFFICIAL = 'https://developers.openai.com/api/docs/guides/secure-mcp-tunnels';

export class OpenAiGuide extends LitElement {
  static properties = { open: { type: Boolean }, tab: {} };
  declare open: boolean;
  declare tab: 'first' | 'replace';
  constructor() { super(); this.open = false; this.tab = 'first'; }

  /** Opens on the tab that fits: a saved key means the next thing is usually replacing it. */
  show(keySaved: boolean) { this.tab = keySaved ? 'replace' : 'first'; this.open = true; }

  static styles = [base, controls, choicesStyles, css`
    .sub { margin: -12px 0 22px; font-size: var(--font-size-14); color: var(--color-ink-subtle); }
    ol { display: grid; gap: 14px; margin: 22px 0; padding-left: 22px; font-size: var(--font-size-16); line-height: 1.6; }
    a { color: var(--color-info); text-decoration: none; } a:hover { text-decoration: underline; }
    table { width: 100%; margin: 0 0 18px; border-collapse: collapse; font-size: var(--font-size-14); }
    th, td { padding: 8px 0; text-align: left; vertical-align: top; border-bottom: 1px solid var(--color-line); }
    th { width: 36%; font-weight: var(--weight-medium); color: var(--color-ink-muted); }
    p { margin: 0 0 12px; font-size: var(--font-size-14); line-height: 1.65; color: var(--color-ink-muted); }
    footer { display: flex; flex-wrap: wrap; gap: 8px 20px; margin-top: 18px; font-size: var(--font-size-14); }
  `];

  render() {
    const link = (href: string, label: string) => html`<a href=${href} target="_blank" rel="noopener noreferrer">${label} ↗</a>`;
    const first = this.tab === 'first';
    return html`<awiw-dialog ?open=${this.open} size="large" heading=${tra('guideTitle')} close-label=${tra('guideClose')} @awiw-close=${() => { this.open = false; }}>
      <p class="sub">${tra('guideSub')}</p>
      ${choices({ label: tra('guideModes'), value: this.tab, onPick: id => { this.tab = id as 'first' | 'replace'; },
        options: [{ id: 'first', label: tra('guideFirst') }, { id: 'replace', label: tra('guideReplace') }] })}
      <ol data-tab=${this.tab}>${first ? html`
        <li>${link(TUNNELS, tra('guideOpenTunnels'))}${tra('first-1')}</li><li>${link(KEYS, tra('guideOpenKeys'))}${tra('first-2')}</li>
        <li>${tra('first-3')}</li><li>${tra('first-4')}</li>` : html`
        <li>${link(KEYS, tra('guideOpenKeys'))}${tra('replace-1')}</li><li>${tra('replace-2')}</li><li>${tra('replace-3')}</li><li>${tra('replace-4')}</li>`}</ol>
      <table><tr><th>${tra('keyName')}</th><td>${tra('keyNameValue')}</td></tr><tr><th>Permissions</th><td>Restricted</td></tr><tr><th>Tunnels</th><td>Read · Use</td></tr>
        <tr><th>${tra('keyOther')}</th><td>${tra('keyOtherValue')}</td></tr><tr><th>${tra('keyExpiry')}</th><td>${tra('keyExpiryValue')}</td></tr></table>
      <p>${tra('guideSecret')}</p><p>${tra('guideReady')}</p>
      <footer>${link(OFFICIAL, tra('guideOfficial'))}<span>${tra('guideCodex')}</span></footer>
    </awiw-dialog>`;
  }
}
customElements.define('awiw-openai-guide', OpenAiGuide);
declare global { interface HTMLElementTagNameMap { 'awiw-openai-guide': OpenAiGuide } }
