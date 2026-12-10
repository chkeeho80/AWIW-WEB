// Voice's settings deck: model and language as one line of picks, the voices as a cast row that flows
// sideways (the page's own speaker picker, laid out by CSS: its filters, select and preview buttons
// stay the source of truth), then the delivery note and a save line. Every control writes into the
// page's own fields and repaints whenever the page changes them.
import { t } from './i18n.js';
import './locales/settings-deck.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { attachDeck, createFootLine, createPick, createSavePanel, writeField } from './settings-controls.js';

const sd = (key, values) => t('settingsDeck.' + key, values);
const open = { output: false };

export function mountVoiceSettingsDeck(setup) {
  if (!setup) return { unmount() {} };
  const q = selector => setup.querySelector(selector);
  const band = document.createElement('section');
  band.className = 'sd-band';
  band.dataset.sdBand = 'voice';
  band.setAttribute('aria-label', sd('voiceSettings'));

  // Speaking and transcribing have their own model and language; whichever the page shows is the one.
  const visible = selector => [...setup.querySelectorAll(selector)].find(node => !node.closest('[hidden]'));
  const field = name => visible(`[data-voice-field="${name}"]`);
  const pickFor = (names, label) => createPick({ label, source: () => names.map(field).find(Boolean), onPick: value => writeField(names.map(field).find(Boolean), value) });
  const model = pickFor(['model', 'sttModel'], sd('model'));
  const language = pickFor(['language', 'sttLanguage'], '');
  const ready = document.createElement('span');
  ready.className = 'sd-ready';
  const modelBox = document.createElement('div');
  modelBox.className = 'sd-model';
  modelBox.append(model.element, ready);
  const settings = document.createElement('button');
  settings.type = 'button';
  settings.className = 'sd-text-button';
  settings.addEventListener('click', () => q('[data-voice-action="model-settings"]')?.click());

  const sep = () => Object.assign(document.createElement('span'), { className: 'sd-sep' });
  const row = document.createElement('div');
  row.className = 'sd-row sd-row-top sd-row-picks';
  row.append(modelBox, language.element, sep(), settings);
  band.append(row);

  const foot = document.createElement('div');
  foot.className = 'sd-feet';
  const saveLine = createFootLine({ label: sd('save'), isOpen: () => open.output, onToggle: next => { open.output = next; paint(); } });
  const save = createSavePanel({ section: () => q('.cvoice-save-settings'), autoFolder: sd('autoFolder') });
  saveLine.panel.append(save.element);
  foot.append(saveLine.element);
  const pickers = enhanceChoicePickers(band);

  // The cast row flows sideways: the chosen voice is brought into view once per choice, never while the user scrolls.
  let shownVoice = '';
  function showChosenVoice() {
    const grid = q('.voice-speaker-picker .vsp-grid'), chosen = grid?.querySelector('.vsp-choice.is-selected');
    if (!grid || !chosen || !grid.clientWidth) return;
    const key = chosen.textContent.trim() + ':' + grid.children.length;
    if (key === shownVoice) return;
    shownVoice = key;
    const left = chosen.offsetLeft - grid.offsetLeft, right = left + chosen.offsetWidth;
    if (left < grid.scrollLeft + 20 || right > grid.scrollLeft + grid.clientWidth - 20) grid.scrollLeft = Math.max(0, left - (grid.clientWidth - chosen.offsetWidth) / 2);
  }

  function paint() {
    model.update({});
    language.update({ label: [field('language'), field('sttLanguage')].find(Boolean)?.closest('label')?.querySelector('span')?.textContent?.trim() || '' });
    const chip = q('[data-voice-runtime-chip]');
    ready.textContent = chip?.textContent?.trim() || '';
    ready.dataset.ready = chip?.dataset.ready || '';
    ready.hidden = !ready.textContent || Boolean(chip?.hidden);
    const theirs = q('[data-voice-action="model-settings"]');
    settings.hidden = !theirs || Boolean(theirs.closest('[hidden]'));
    const name = theirs?.getAttribute('aria-label') || '';
    if (settings.textContent !== name) settings.textContent = name;
    pickers.sync();
    showChosenVoice();
    const section = q('.cvoice-save-settings');
    saveLine.element.hidden = !section || Boolean(section.closest('[hidden]'));
    save.paint();
    saveLine.paint(save.summary());
  }

  const deck = attachDeck(setup, { band, foot, paint });
  return { paint: deck.paint, unmount() { deck.unmount(); pickers.destroy(); } };
}
