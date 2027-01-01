// The home of the star while no AI is connected: it is dark, and a light is left on.
import { css, html, LitElement } from 'lit';
import { koEn } from '../../../shared/i18n.js';
import { base } from '../../parts/base.ts';

export class StarWaiting extends LitElement {
  static override styles = [base, css`
    :host { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 26px; padding: 24px; background: radial-gradient(42% 46% at 50% 38%, color-mix(in srgb, var(--star-look) 12%, transparent), transparent 75%), var(--nest-night); color: var(--star-ink); text-align: center; word-break: keep-all; }
    p { margin: 0; } .say { font-size: var(--font-size-36); font-weight: var(--weight-medium); letter-spacing: -.035em; line-height: 1.34; text-wrap: balance; } .why { max-width: 560px; color: var(--star-soft); line-height: 1.65; text-wrap: balance; }
    i { width: 9px; height: 9px; margin-bottom: 30px; border-radius: 50%; background: var(--star-look); box-shadow: var(--shadow-star-waiting); }
    a { color: var(--color-accent); font-weight: var(--weight-medium); text-decoration: none; transition: text-shadow .2s; } a:hover { text-shadow: 0 0 22px var(--color-accent); }
    @container style(--motion: full) { i { animation: glow 5s ease-in-out infinite; } } @keyframes glow { 50% { opacity: .45; scale: .8; } }
  `];
  protected override render() {
    return html`<i aria-hidden="true"></i><p class="say">${koEn('AI를 연결하면 레미를 만날 수 있어요', 'Connect an AI to meet Remi')}</p>
      <p class="why">${koEn('레미는 내가 만드는 걸 곁에서 지켜보다가 말을 거는 친구예요. 생각하고 말하는 데 Claude, Gemini, Codex 가운데 하나가 필요해요.', 'Remi is a friend who watches what you make and talks with you about it. Thinking and speaking take Claude, Gemini or Codex.')}</p>
      <a href="#settings/ai-connections">${koEn('AI 연결하기', 'Connect an AI')}</a>`;
  }
}
customElements.define('awiw-star-waiting', StarWaiting);
