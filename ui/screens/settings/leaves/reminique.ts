// Reminique: whether the star is shown and speaks up by itself, what it remembers and does while nobody needs the computer, what the AIs
// may read of it, and forgetting it all (asked in place first).
import { html } from 'lit';
import '../../../parts/question/question.ts';
import type { Question } from '../../../parts/question/question.ts';
import { failureOf } from '../../../data/live.ts';
import { chooseWriter, forgetAll, forgetReason, goOnWithout, reminiqueSettings, switchReminique, type ReminiqueSwitch, type Writer } from '../../../data/reminique-settings.ts';
import { reasonLabel } from '../../../../shared/reminique-labels.js';
import { choices } from '../../../parts/choices.ts';
import { placeStar, starPlace, watchStarPlace } from '../../../data/star-place.ts';
import { starFriend } from '../../../parts/star/friend.ts';
import { reminiqueView } from '../view.ts';
import { Leaf, row, toggle } from '../rows.ts';
import { say, tr } from '../text.ts';

export class ReminiquePage extends Leaf {
  #busy = false;
  #watching: (() => void)[] = [];

  connectedCallback() {
    super.connectedCallback();
    this.#watching = [reminiqueSettings.subscribe(() => this.requestUpdate()), watchStarPlace(() => this.requestUpdate())];
    // the list reads it once; the page shows it as it is now
    if (reminiqueSettings.get().data) reminiqueSettings.nudge();
  }
  disconnectedCallback() { super.disconnectedCallback(); for (const stop of this.#watching) stop(); }

  async #do(work: () => Promise<unknown>, said = '') {
    this.#busy = true; this.requestUpdate();
    try { await work(); if (said) this.context.toast(said); } catch (error) { if (this.isConnected) this.context.toast(failureOf(error).message, { kind: 'error' }); }
    this.#busy = false; this.requestUpdate();
  }
  #show(on: boolean) { if (!placeStar({ hidden: !on })) this.context.toast(tr('starNotSaved'), { kind: 'error' }); }
  #speak(on: boolean) { void this.#do(async () => { try { await starFriend.be(!on); } finally { reminiqueSettings.nudge(); } }); }
  async #forget() {
    const question = this.renderRoot.querySelector<Question>('awiw-question')!, answer = question.ask();
    await question.updateComplete; question.scrollIntoView({ block: 'nearest' });
    if (await answer) void this.#do(forgetAll, tr('starForgot'));
  }

  render() {
    const view = reminiqueView({ reading: reminiqueSettings.get(), shown: !starPlace().hidden, busy: this.#busy });
    const change = (which: ReminiqueSwitch) => (on: boolean) => void this.#do(() => switchReminique(which, on));
    return html`<div class="page">
      <p class="say">${tr('starSay')}</p>
      ${toggle('shown', tr('starShown'), tr('starShownNote'), view.shown, false, on => this.#show(on))}
      ${!view.data ? html`<p class="tell">${say(view.status)}</p>` : html`
      ${toggle('speaks', tr('starSpeaks'), tr('starSpeaksNote'), view.data.speaks, view.disabled, on => this.#speak(on))}
      <div class="apart">
      ${view.data.gap ? row(tr('starGap'), html`<button type="button" class="act" data-action="go-on" ?disabled=${view.disabled} @click=${() => void this.#do(goOnWithout)}>${tr('starGapOn')}</button>`, tr('starGapNote', { count: view.data.gap })) : ''}
      ${toggle('recording', tr('starRecords'), tr('starRecordsNote'), view.data.recording, view.disabled, change('recording'))}
      ${toggle('enabled', tr('starRemembers'), say(view.data.remembersNote), view.data.enabled, view.disabled, change('enabled'))}
      ${toggle('dreaming', tr('starDreams'), tr('starDreamsNote'), view.data.dreaming, view.disabled, change('dreaming'))}
      </div><div class="apart">
      ${toggle('reference', tr('starReference'), tr('starReferenceNote'), view.data.reference, view.disabled, change('reference'))}
      ${toggle('sharing', tr('starSharing'), tr(view.data.reference ? 'starSharingNote' : 'starSharingOff'), view.data.sharing, view.disabled, change('sharing'))}
      </div><div class="apart">
      ${toggle('reasons', tr('starReasons'), tr('starReasonsNote'), view.data.reasons, view.disabled, change('reasons'))}
      ${toggle('asking', tr('starAsks'), tr('starAsksNote'), view.data.asking, view.disabled || !view.data.reasons, change('asking'))}
      ${view.data.kept.length ? row(tr('starKept'), view.data.kept.map(reason => { const { what, why } = reasonLabel(reason); return html`<p class="kept">${what} · ${why} <button type="button" class="act" data-action="forget-reason" ?disabled=${view.disabled} @click=${() => void this.#do(() => forgetReason(reason.token))}>${tr('starForget')}</button></p>`; }), tr('starKeptNote')) : ''}
      </div><div class="apart">
      <div class="row" data-toggle="writer"><span class="label">${tr('starWriter')}</span><div>${choices({ label: tr('starWriter'), size: 'large', value: view.data.writer, disabled: view.disabled,
        onPick: mode => void this.#do(() => chooseWriter(mode as Writer)), options: (['auto', 'device', 'ask', 'app'] as const).map(id => ({ id, label: tr(`starWriter-${id}`) })) })}<small class="note">${tr(`starWriterNote-${view.data.writer}`)}</small></div></div>
      </div><div class="apart">
      ${row(tr('starForget'), html`<button type="button" class="act danger" data-action="forget" ?disabled=${view.disabled} @click=${() => void this.#forget()}>${tr('starForgetAll')}</button>`, tr('starForgetNote'))}
      </div>`}
    <awiw-question danger yes-label=${tr('starForgetYes')} no-label=${tr('keep')} text=${tr('starForgetAsk')}></awiw-question>
    </div>`;
  }
}
customElements.define('awiw-settings-reminique', ReminiquePage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-reminique': ReminiquePage } }
