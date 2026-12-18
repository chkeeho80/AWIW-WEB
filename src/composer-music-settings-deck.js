// Music's settings deck: model, the song's length (a dial, or "from the lyrics"), steps and seed in one
// row; lyric language, mood and the vocal choices as small picks with their own "keep" switch; the
// song idea and style stay the page's own text fields, laid out as two wide lines. Everything presses
// the page's own controls or writes into its fields, and repaints whenever the page changes them.
import { t } from '../shared/i18n.js';
import './locales/settings-deck.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { attachDeck, createDial, createFootLine, createPick, createSavePanel, createSwitchDial, escapeText, writeField } from './settings-controls.js';

const sd = (key, values) => t('settingsDeck.' + key, values);
const open = { output: false };
const clock = value => { const total = Math.round(Number(value) || 0); return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`; };

export function mountMusicSettingsDeck(side) {
  if (!side) return { unmount() {} };
  const q = selector => side.querySelector(selector);
  const band = document.createElement('section');
  band.className = 'sd-band';
  band.dataset.sdBand = 'music';
  band.setAttribute('aria-label', sd('musicSettings'));

  const model = createPick({ label: sd('model'), source: () => q('[data-cm-recipe]'), onPick: value => writeField(q('[data-cm-recipe]'), value) });
  const ready = document.createElement('span');
  ready.className = 'sd-ready';
  const modelBox = document.createElement('div');
  modelBox.className = 'sd-model';
  modelBox.append(model.element, ready);

  const length = createDial({
    label: sd('maxLength'), step: 5, pxPerStep: 4, format: clock, title: '',
    commitOnRelease: true,
    onCommit: (value, source) => writeField(q('[data-cm-field="maxDuration"]'), value, { source }),
  });
  length.element.dataset.sdDuration = '';
  const auto = createSwitchDial({
    label: sd('lengthAuto'), onText: sd('lengthFromLyrics'), offText: sd('lengthManual'),
    onChange: on => writeField(q('[data-cm-duration-auto]'), on),
  });
  const steps = createDial({ label: sd('steps'), step: 1, pxPerStep: 8, format: value => String(value), onCommit: value => writeField(q('[data-cm-field="steps"]'), value) });

  const seed = createSwitchDial({ label: sd('seed'), onText: sd('seedRandom'), offText: sd('seedFixed'), onChange: on => writeField(q('[data-cm-field="random"]'), on) });
  const seedBox = document.createElement('div');
  seedBox.className = 'sd-seed';
  const seedInput = document.createElement('input');
  seedInput.type = 'number';
  seedInput.className = 'sd-seed-input';
  seedInput.min = '0';
  seedInput.step = '1';
  seedInput.setAttribute('aria-label', sd('seed'));
  seedInput.addEventListener('change', () => writeField(q('[data-cm-field="seed"]'), seedInput.value));
  seedBox.append(seed.element, seedInput);

  const sep = () => Object.assign(document.createElement('span'), { className: 'sd-sep' });
  const row = document.createElement('div');
  row.className = 'sd-row sd-row-top';
  row.append(modelBox, sep(), length.element, auto.element, sep(), steps.element, seedBox);

  // Lyric language, mood and the vocals: each a pick with the page's own "keep" box as a small switch.
  const pickDefs = [
    ['[data-cm-material="language"]', '[data-cm-lock="language"]'],
    ['[data-cm-material="mood"]', '[data-cm-lock="mood"]'],
    ['[data-cm-sound="vocalist"]', '[data-cm-sound-lock="vocalist"]'],
    ['[data-cm-sound="vocals"]', '[data-cm-sound-lock="vocals"]'],
  ];
  const picks = document.createElement('div');
  picks.className = 'sd-picks sd-picks-locks';
  const pickParts = pickDefs.map(([select, lock]) => {
    const pick = createPick({ source: () => q(select), onPick: value => writeField(q(select), value) });
    const keep = document.createElement('button');
    keep.type = 'button';
    keep.className = 'sd-keep';
    keep.textContent = sd('lock');
    keep.title = sd('lockTitle');
    keep.addEventListener('click', () => { const box = q(lock); if (box && !box.disabled) writeField(box, !box.checked); });
    const box = document.createElement('div');
    box.className = 'sd-pick-keep';
    box.append(pick.element, keep);
    picks.append(box);
    return { pick, keep, box, select, lock };
  });

  const note = document.createElement('p');
  note.className = 'sd-hint sd-note';
  const hint = document.createElement('p');
  hint.className = 'sd-hint';
  hint.textContent = sd('dragHint');
  band.append(row, hint, note, picks);

  const foot = document.createElement('div');
  foot.className = 'sd-feet';
  const saveLine = createFootLine({ label: sd('save'), isOpen: () => open.output, onToggle: next => { open.output = next; paint(); } });
  const save = createSavePanel({ section: () => q('.cm-output-settings'), autoFolder: sd('autoFolder') });
  saveLine.panel.append(save.element);
  foot.append(saveLine.element);
  const pickers = enhanceChoicePickers(band);

  function paint() {
    model.update({});
    const badge = q('[data-cm-engine-ready]');
    ready.textContent = badge?.textContent?.trim() || '';
    ready.dataset.ready = badge?.dataset.ready || '';
    ready.hidden = !ready.textContent;

    const max = q('[data-cm-field="maxDuration"]'), autoBox = q('[data-cm-duration-auto]');
    length.element.hidden = !max;
    if (max) length.update({ value: max.valueAsNumber, min: 5, max: Math.min(Number(max.max) || 900, 900), readonly: max.disabled || max.readOnly });
    auto.element.hidden = !autoBox;
    auto.update({ on: Boolean(autoBox?.checked), disabled: !autoBox || autoBox.disabled });

    const stepField = q('[data-cm-field="steps"]');
    steps.element.hidden = !stepField;
    if (stepField) steps.update({ value: stepField.valueAsNumber, min: Number(stepField.min) || 1, max: Math.max(200, stepField.valueAsNumber || 0), readonly: stepField.disabled });
    const random = q('[data-cm-field="random"]'), seedField = q('[data-cm-field="seed"]');
    seedBox.hidden = !random && !seedField;
    seed.update({ on: Boolean(random?.checked), disabled: !random || random.disabled });
    seedInput.hidden = Boolean(random?.checked) || !seedField;
    if (seedField && document.activeElement !== seedInput) seedInput.value = seedField.value;

    // The page's own length warning (too short for the lyrics, and so on) shows under the row.
    const warning = q('[data-cm-duration-warning]')?.textContent?.trim() || '';
    note.textContent = warning;
    note.hidden = !warning;

    for (const part of pickParts) {
      const source = q(part.select), lock = q(part.lock);
      part.pick.update({ label: source?.closest('label')?.querySelector('span')?.textContent?.trim() || '' });
      part.box.hidden = !source;
      part.keep.hidden = !lock;
      part.keep.setAttribute('aria-pressed', String(Boolean(lock?.checked)));
      part.keep.disabled = Boolean(lock?.disabled);
    }
    pickers.sync();

    save.paint();
    saveLine.paint(save.summary());
  }

  const deck = attachDeck(side, { band, foot, paint });
  return { paint: deck.paint, unmount() { deck.unmount(); pickers.destroy(); } };
}
