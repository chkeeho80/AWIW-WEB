// The window with the notice of MiniMax H3, shown before the first thing made with it: by Create › Video when H3 is chosen, and by
// whichever screen is refused for want of it (shared/app-request.js), which then goes on with what was pressed.
import { css, html } from 'lit';
import '../../shared/locales/composer-video-model-notice.js';
import { t } from '../../shared/i18n.js';
import type { H3Notice } from '../data/h3-notice.ts';
import { AskWindow, askFrame } from './ask-window.ts';
import { base } from './base.ts';
import { controls } from './controls.ts';

const word = (key: string) => t('videoModelNotice.' + key);

class H3NoticeWindow extends AskWindow<boolean> {
  static properties = { notice: { attribute: false } };
  declare notice: H3Notice;
  protected readonly none = false;

  static styles = [base, controls, askFrame, css`
    dialog { --ask-width: 620px; padding: 26px 26px 20px; }
    h2 { margin-bottom: var(--spacing-16); font-size: var(--font-size-22); }
    p { margin: 0 0 var(--spacing-12); color: var(--color-ink-muted); }
    a { margin-right: var(--spacing-24); color: var(--color-accent); }
    footer { display: flex; align-items: center; justify-content: flex-end; gap: var(--spacing-24); margin-top: var(--spacing-24); }
    .primary { height: 40px; font-size: var(--font-size-14); }
  `];
  render() {
    return html`<dialog aria-label=${word('title')}><h2>${word('title')}</h2>
      ${['tool', 'responsibility', 'regions', 'receipt'].map(key => html`<p>${word(key)}</p>`)}
      <a href=${this.notice.licenseUrl} rel="noopener" target="_blank">${word('license')}</a><a href=${this.notice.requestUrl} rel="noopener" target="_blank">${word('application')}</a>
      <footer><button type="button" class="quiet" @click=${this.leave}>${word('cancel')}</button><button type="button" class="primary" @click=${() => this.answer(true)}>${word('confirm')}</button></footer></dialog>`;
  }
}
customElements.define('awiw-h3-notice', H3NoticeWindow);

/** True when the person says they have read it. */
export const askH3Notice = (notice: H3Notice, signal?: AbortSignal) => Object.assign(new H3NoticeWindow(), { notice }).ask(signal);
