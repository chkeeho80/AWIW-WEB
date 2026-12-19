// ⑨ Civitai: the API key (save, check, remove; never shown again), the ratings Search and Curate show (at least one
// stays lit), the address links open, whether pictures load while browsing, and the user's Civitai name for Studio.
// The connection is the live value the globe also reads; the ratings are the shared value the Civitai screens and their
// ratings window watch (read again when the page opens, and a save here reaches them at once); the name is read once
// when the page opens. After the address is saved the old screens' links are told on document (shared/civitai-visit-links.js).
import { html } from 'lit';
import { choices } from '../../../parts/choices.ts';
import { checkCivitai, civitaiSettings, contentRatings, readProfile, saveCivitai, saveProfile, saveRatings } from '../../../data/civitai-settings.ts';
import { failureOf, isAbort, type Reading } from '../../../data/live.ts';
import type { CivitaiSettings, RatingLevel, ResourceProfile } from '../../../data/settings-types.ts';
import { civitaiView } from '../view.ts';
import { Leaf, head, row } from '../rows.ts';
import { say, tr, when } from '../text.ts';
import type { Phrase } from '../../../text/phrase.ts';

const LABELS: Record<RatingLevel, string> = { PG: 'PG', PG13: 'PG-13', R: 'R', X: 'X', XXX: 'XXX' };
const ORDER = Object.keys(LABELS) as RatingLevel[];
const KEY_PAGE = 'https://civitai.com/user/account';

/** The first sentence: where the key is (bold), what the last check said (lit when accepted) and when (dim). */
function sentence({ key, values = {} }: Phrase) {
  const [, source, result] = /^civitaiKey-(\w+)-(\w+)$/.exec(key) ?? [];
  if (!source) return say({ key, values });
  const parts: Record<string, unknown> = { place: html`<b>${tr(`civitaiPlace-${source}`)}</b>`,
    result: html`<b class=${result === 'verified' ? 'good' : result === 'reachable' ? '' : 'bad'}>${tr(`civitaiResult-${result}`, { name: String(values.name ?? '') })}</b>`,
    at: html`<span class="dim">(${when(String(values.at ?? ''))})</span>` };
  return tr(key).split(/\{(\w+)\}/).map((part, index) => index % 2 ? parts[part] : part);
}

export class CivitaiPage extends Leaf {
  #profile: Reading<ResourceProfile> = { data: null, error: null };
  #busy = '';
  #fresh = false;
  #reading: AbortController | null = null;
  #watching: (() => void)[] = [];

  connectedCallback() {
    super.connectedCallback();
    this.#watching = [civitaiSettings.subscribe(() => this.requestUpdate()), contentRatings.subscribe(() => this.requestUpdate())];
    void this.#readExtras();
  }
  disconnectedCallback() { super.disconnectedCallback(); for (const stop of this.#watching) stop(); this.#reading?.abort(); }

  /** Ratings and name, read together; one "try again" reads both. */
  async #readExtras() {
    this.#reading?.abort();
    const reading = this.#reading = new AbortController();
    contentRatings.refresh();
    try { this.#profile = { data: await readProfile(reading.signal), error: null }; } catch (error) {
      if (reading.signal.aborted) return;
      this.#profile = { data: null, error: isAbort(error) ? null : failureOf(error) };
    }
    this.requestUpdate();
  }

  async #run(busy: string, work: () => Promise<string | void>) {
    this.#busy = busy; this.requestUpdate();
    try {
      const said = await work();
      if (said) this.context.toast(said);
    } catch (error) {
      if (this.isConnected) this.context.toast(failureOf(error).message, { kind: 'error' });
      // a save the server took only in part: read again so the page shows what is really kept
      if ((error as { committed?: boolean } | null)?.committed) { civitaiSettings.nudge(); contentRatings.nudge(); void this.#readExtras(); }
    }
    this.#busy = ''; this.requestUpdate();
  }

  #saveKey() {
    const field = this.renderRoot.querySelector<HTMLInputElement>('#civitai-key')!, apiKey = field.value.trim();
    if (!apiKey) { this.context.toast(tr('civitaiEnterFirst'), { kind: 'error' }); field.focus(); return; }
    void this.#run('key', async () => { await saveCivitai({ apiKey }); field.value = ''; this.#fresh = true; return tr('civitaiSavedKey'); });
  }
  #removeKey() { void this.#run('remove', async () => { await saveCivitai({ apiKey: '' }); this.#fresh = false; return tr('civitaiRemovedKey'); }); }
  #check() {
    void this.#run('check', async () => {
      const check = await checkCivitai(); this.#fresh = false;
      if (check.status === 'verified' || check.status === 'reachable') return tr('civitaiVerified');
      this.context.toast(tr('civitaiFailed'), { kind: 'error' });
    });
  }
  #setRatings(levels: RatingLevel[]) {
    if (!levels.length) return;
    void this.#run('ratings', async () => {
      await saveRatings(levels);
      return tr('civitaiSavedRatings');
    });
  }
  #toggle(level: RatingLevel) {
    const on = contentRatings.get().data?.levels ?? [];
    this.#setRatings(ORDER.filter(item => item === level ? !on.includes(item) : on.includes(item)));
  }
  #domain(preferredDomain: CivitaiSettings['preferredDomain']) {
    void this.#run('domain', async () => {
      await saveCivitai({ preferredDomain });
      document.dispatchEvent(new CustomEvent('awiw:civitai-settings-changed', { detail: { preferredDomain } }));
      return tr('civitaiSavedDomain');
    });
  }
  #media(mediaEnabled: boolean) { void this.#run('media', async () => { await saveCivitai({ mediaEnabled }); return tr('civitaiSavedMedia'); }); }
  #saveName() {
    const username = this.renderRoot.querySelector<HTMLInputElement>('#civitai-name')!.value.trim();
    void this.#run('name', async () => { this.#profile = { data: await saveProfile(username), error: null }; return tr('civitaiSavedName'); });
  }

  render() {
    // a failed read shows as failed (with "try again"), not as the levels of an earlier read
    const reading = contentRatings.get(), ratings = reading.error ? { data: null, error: reading.error } : reading;
    const view = civitaiView({ settings: civitaiSettings.get(), ratings, profile: this.#profile, busy: this.#busy });
    const busy = Boolean(this.#busy);
    return html`<div class="page">
      ${head(2, tr('item-civitai'))}
      <p class="say">${sentence(view.sentence)}</p>
      ${view.settingsError ? html`<p class="warn" role="alert">${civitaiSettings.get().error?.message}</p>` : ''}
      ${row(tr('civitaiKey'), html`<div class="line">
          <label class="field box compact"><input id="civitai-key" type="password" autocomplete="off" spellcheck="false" aria-label=${tr('civitaiKey')}
            placeholder=${tr(view.key.saved ? 'civitaiReplace' : 'civitaiEnter')} ?disabled=${view.key.disabled}
            @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter') this.#saveKey(); }}></label>
          <button type="button" class="act" data-action="save-key" ?disabled=${view.key.disabled} @click=${() => this.#saveKey()}>${tr('save')}</button>
        </div>
        <div class="line">
          <button type="button" class="act" data-action="check" ?disabled=${busy || !civitaiSettings.get().data} @click=${() => this.#check()}>${tr('civitaiCheck')}</button>
          ${view.key.saved ? html`<button type="button" class="act danger" data-action="remove-key" ?disabled=${busy} @click=${() => this.#removeKey()}>${tr('civitaiRemove')}</button>` : ''}
        </div>`, html`${this.#fresh ? tr('civitaiKeyFresh') : tr('civitaiKeyNote')} <a class="soft" href=${KEY_PAGE} target="_blank" rel="noopener noreferrer">${tr('civitaiGetKey')}</a>`)}
      ${row(tr('civitaiRatings'), view.levels && view.all ? html`<span class="choices-row"><span class="choices large" role="group" aria-label=${tr('civitaiRatings')}>
          ${view.levels.map(level => html`<button type="button" class="word" data-level=${level.id} aria-pressed=${String(level.on)} ?disabled=${level.disabled || level.locked}
            @click=${() => this.#toggle(level.id)}>${LABELS[level.id]}</button>`)}
          <span class="split" aria-hidden="true"></span><button type="button" class="word" data-level="all" aria-pressed=${String(view.all.on)} ?disabled=${busy} @click=${() => { if (!view.all?.disabled) this.#setRatings(ORDER); }}>${tr('all')}</button>
        </span></span>`
        : view.extrasError ? html`<div class="line"><span class="dim">${tr('civitaiExtrasError')}</span>
          <button type="button" class="act" data-action="retry" @click=${() => void this.#readExtras()}>${tr('retry')}</button></div>`
        : html`<span class="dim">${tr('civitaiRatingsReading')}</span>`,
        html`${ratings.data && !ratings.data.configured ? tr('civitaiRatingsNone') : ''}${tr('civitaiRatingsNote')}`)}
      ${row(tr('civitaiDomain'), view.domain === null ? html`<span class="dim">—</span>` : html`<span class="choices-row">${choices({ label: tr('civitaiDomain'), size: 'large',
        value: view.domain === 'civitai.red' ? 'civitai.red' : 'civitai.com', disabled: busy, onPick: id => this.#domain(id as CivitaiSettings['preferredDomain']),
        options: [{ id: 'civitai.com', label: 'civitai.com' }, { id: 'civitai.red', label: 'civitai.red' }] })}</span>`, tr('civitaiDomainNote'))}
      ${row(tr('civitaiMedia'), view.media === null ? html`<span class="dim">—</span>` : html`<span class="choices-row">${choices({ label: tr('civitaiMedia'), size: 'large',
        value: view.media ? 'on' : 'off', disabled: busy, onPick: id => this.#media(id === 'on'),
        options: [{ id: 'on', label: tr('civitaiMediaOn') }, { id: 'off', label: tr('civitaiMediaOff') }] })}</span>`)}
      ${row(tr('civitaiName'), this.#profile.data || !view.extrasError ? html`<div class="line">
          <label class="field box compact"><input id="civitai-name" type="text" autocomplete="off" spellcheck="false" aria-label=${tr('civitaiName')} placeholder=${tr('civitaiNameHint')}
            .value=${view.name ?? ''} ?disabled=${busy || !this.#profile.data} @keydown=${(event: KeyboardEvent) => { if (event.key === 'Enter') this.#saveName(); }}></label>
          <button type="button" class="act" data-action="save-name" ?disabled=${busy || !this.#profile.data} @click=${() => this.#saveName()}>${tr('save')}</button></div>`
        : html`<span class="dim">${tr('civitaiExtrasError')}</span>`, tr('civitaiNameNote'))}
    </div>`;
  }
}
customElements.define('awiw-settings-civitai', CivitaiPage);
declare global { interface HTMLElementTagNameMap { 'awiw-settings-civitai': CivitaiPage } }
