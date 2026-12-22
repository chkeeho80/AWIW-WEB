// ③ Screen: the size of text and buttons, the language and motion. A choice applies at once.
// Size and motion stay in this browser through what the shell hands over (context.screen); the language is
// kept by this AWIW (ui/data/app-language) so an AI can change it too, and is shown at once even if saving fails.
import { html } from 'lit';
import { choices } from '../../../parts/choices.ts';
import { chooseLanguage } from '../../../data/app-language.ts';
import { failureOf, type Failure } from '../../../data/live.ts';
import type { Locale } from '../../../data/settings-types.ts';
import { getLocale } from '../../../../shared/i18n.js';
import { screenView } from '../view.ts';
import { Leaf, head, row } from '../rows.ts';
import { say, tr } from '../text.ts';

export class ScreenPage extends Leaf {
  #languageFailure: Failure | null = null;
  #motionNotSaved = false;
  #scaled = () => this.requestUpdate();

  connectedCallback() { super.connectedCallback(); window.addEventListener('awiw:uiscalechange', this.#scaled); }
  disconnectedCallback() { super.disconnectedCallback(); window.removeEventListener('awiw:uiscalechange', this.#scaled); }

  async #language(locale: Locale) {
    try { await chooseLanguage(locale); this.#languageFailure = null; }
    catch (error) { this.#languageFailure = failureOf(error); }
    this.requestUpdate();
  }
  #motion(reduced: boolean) { this.#motionNotSaved = !this.context.screen.setReducedMotion(reduced); this.requestUpdate(); }

  render() {
    const prefs = this.context.screen;
    const view = screenView({ scale: prefs.scale(), locale: getLocale() === 'ko' ? 'ko' : 'en', reducedMotion: prefs.reducedMotion(),
      languageFailure: this.#languageFailure });
    return html`<div class="page">
      ${head(0, tr('item-screen'))}
      <p class="say">${tr('screenSay')}</p>
      ${row(tr('scale'), html`<span class="choices-row">${choices({ label: tr('scale'), value: view.scale.value, size: 'large', onPick: id => prefs.setScale(id),
        options: [{ id: 'auto', label: tr('scaleAuto') }, { id: '100', label: '100%' }, { id: '125', label: '125%' }, { id: '150', label: '150%' }] })}</span>`,
        view.scale.notSaved ? html`${say(view.scale.now)} · <span class="bad">${tr('scaleNotSaved')}</span>` : say(view.scale.now))}
      ${row(tr('language'), html`<span class="choices-row">${choices({ label: tr('language'), value: view.language.value, size: 'large', onPick: id => void this.#language(id as Locale),
        options: [{ id: 'ko', label: '한국어' }, { id: 'en', label: 'English' }] })}</span>`,
        view.language.failure ? say(view.language.failure) : tr('languageNote'))}
      ${row(tr('motion'), html`<span class="choices-row">${choices({ label: tr('motion'), value: view.motion.value, size: 'large', onPick: id => this.#motion(id === 'less'),
        options: [{ id: 'full', label: tr('motionFull') }, { id: 'less', label: tr('motionLess') }] })}</span>`,
        this.#motionNotSaved ? tr('motionNotSaved') : null)}
    </div>`;
  }
}
customElements.define('awiw-settings-screen', ScreenPage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-screen': ScreenPage } }
