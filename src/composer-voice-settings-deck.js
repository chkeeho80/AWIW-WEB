// Voice's settings deck: model and language as one line of picks, the voices as a cast row that flows
// sideways (the page's own speaker picker, laid out by CSS: its filters, select and preview buttons
// stay the source of truth), then the delivery note and a save line. Every control writes into the
// page's own fields and repaints whenever the page changes them.
import { t } from '../shared/i18n.js';
import './locales/settings-deck.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { attachDeck, createFootLine, createPick, createSavePanel, writeField } from './settings-controls.js';

const sd = (key, values) => t('settingsDeck.' + key, values);
const open = { output: false, model: false };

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
  const settingsSep = sep();
  row.append(modelBox, language.element, settingsSep, settings);
  band.append(row);

  const foot = document.createElement('div');
  foot.className = 'sd-feet';
  const saveLine = createFootLine({ label: sd('save'), isOpen: () => open.output, onToggle: next => { open.output = next; paint(); } });
  const save = createSavePanel({ section: () => q('.cvoice-save-settings'), autoFolder: sd('autoFolder') });
  saveLine.panel.append(save.element);
  foot.append(saveLine.element);
  // What the Model settings window held (the model's state and setup, its seed) is one line here, opening in place.
  // Wide layout only; narrower layouts keep the window.
  const doc = setup.ownerDocument;
  const modelLine = createFootLine({ label: sd('voiceModelLine'), isOpen: () => open.model, onToggle: next => { open.model = next; paint(); } });
  modelLine.element.classList.add('sd-voice-model');
  const lineTools = document.createElement('div');
  lineTools.className = 'sd-line-tools';
  const proxy = action => { const button = document.createElement('button'); button.type = 'button'; button.className = 'sd-text-button'; button.dataset.sdProxy = action; button.addEventListener('click', () => doc.querySelector(`[data-voice-model-settings] [data-voice-action="${action}"]`)?.click()); return button; };
  const refresh = proxy('refresh'), hub = proxy('hub');
  lineTools.append(refresh, hub);
  modelLine.panel.append(lineTools);
  foot.append(modelLine.element);
  const showModel = () => { open.model = true; paint(); modelLine.element.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); };
  doc.addEventListener('awiw:voice-model-line', showModel);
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
    settings.hidden = !theirs || Boolean(theirs.closest('[hidden]')) || doc.documentElement.dataset.uiViewport === 'wide';
    settingsSep.hidden = settings.hidden;
    const name = theirs?.getAttribute('aria-label') || '';
    if (settings.textContent !== name) settings.textContent = name;
    pickers.sync();
    showChosenVoice();
    const section = q('.cvoice-save-settings');
    saveLine.element.hidden = !section || Boolean(section.closest('[hidden]'));
    save.paint();
    saveLine.paint(save.summary());
    const dialog = doc.querySelector('[data-voice-model-settings]'), wide = doc.documentElement.dataset.uiViewport === 'wide';
    const body = doc.querySelector('.cvoice-dialog-body');
    if (body && wide && body.parentElement !== modelLine.panel) modelLine.panel.prepend(body);
    else if (body && !wide && dialog && body.parentElement === modelLine.panel) dialog.insertBefore(body, dialog.querySelector('footer'));
    modelLine.element.hidden = !body || !wide;
    for (const button of [refresh, hub]) {
      const theirs = dialog?.querySelector(`[data-voice-action="${button.dataset.sdProxy}"]`);
      button.hidden = !theirs;
      if (!theirs) continue;
      const label = theirs.getAttribute('aria-label') || theirs.textContent.trim();
      if (button.textContent !== label) button.textContent = label;
      button.disabled = theirs.disabled;
    }
    const seedField = [...(body?.querySelectorAll('[data-voice-field="seed"]') || [])].find(node => !node.closest('[hidden]'));
    modelLine.paint([ready.hidden ? '' : ready.textContent, seedField ? sd('seedShort', { seed: seedField.value }) : ''].filter(Boolean).join(' · '));
  }

  const deck = attachDeck(setup, { band, foot, paint });
  return { paint: deck.paint, unmount() { doc.removeEventListener('awiw:voice-model-line', showModel); deck.unmount(); pickers.destroy(); } };
}
