// Image's settings deck: the picture's shape and how hard the model works on it sit in one row —
// shape, size, steps, CFG and seed — with sampler and scheduler as a quiet line beneath. The page's
// own form stays the source of truth: these controls write into its fields and repaint from them.
import { t } from '../shared/i18n.js';
import './locales/settings-deck.js';
import { enhanceChoicePickers } from './choice-picker.js';
import { attachDeck, clickSetting, createDial, createFootLine, createPick, createSavePanel, createSegment, createShapeTiles, createSwitchDial, escapeText, writeField } from './settings-controls.js';

const sd = (key, values) => t('settingsDeck.' + key, values);
const trimNumber = value => String(Number(Number(value).toFixed(2)));
// The image page redraws its whole settings column now and then; what the person opened stays open.
const open = { size: false, output: false, files: false };

export function mountImageSettingsDeck(column) {
  if (!column) return { unmount() {} };
  const field = name => column.querySelector(`[data-ci-field="${name}"]`);
  const band = document.createElement('section');
  band.className = 'sd-band';
  band.dataset.sdBand = 'image';
  band.setAttribute('aria-label', sd('imageSettings'));

  const shape = createShapeTiles({
    label: sd('shape'),
    choices: [
      { value: 'square', label: sd('square'), w: 20, h: 20 },
      { value: 'portrait', label: sd('portrait'), w: 15, h: 24 },
      { value: 'landscape', label: sd('landscape'), w: 24, h: 15 },
    ],
    onChange: (value, event) => clickSetting(column.querySelector(`[data-ci-action="size"][data-value="${value}"]`), event),
  });
  const size = document.createElement('button');
  size.type = 'button';
  size.className = 'sd-size';
  size.addEventListener('click', () => { open.size = !open.size; paint(); });

  const numberDial = (key, label, { step, pxPerStep }) => createDial({
    label, step, pxPerStep, format: trimNumber,
    onInput: value => writeField(field(key), value, { commit: false }),
    onCommit: value => writeField(field(key), value),
  });
  const steps = numberDial('generation.steps', sd('steps'), { step: 1, pxPerStep: 8 });
  const cfg = numberDial('generation.cfg', sd('cfg'), { step: 0.1, pxPerStep: 6 });

  const seed = createSwitchDial({
    label: sd('seed'), onText: sd('seedRandom'), offText: sd('seedFixed'),
    onChange: on => writeField(field('random'), on),
  });
  const seedBox = document.createElement('div');
  seedBox.className = 'sd-seed';
  const seedInput = document.createElement('input');
  seedInput.type = 'number';
  seedInput.className = 'sd-seed-input';
  seedInput.min = '0';
  seedInput.step = '1';
  seedInput.setAttribute('aria-label', sd('seed'));
  seedInput.addEventListener('change', () => writeField(field('generation.seed'), seedInput.value));
  seedBox.append(seed.element, seedInput);

  const sampler = createPick({ label: sd('sampler'), source: () => field('generation.sampler'), onPick: value => writeField(field('generation.sampler'), value) });
  const scheduler = createPick({ label: sd('scheduler'), source: () => field('generation.scheduler'), onPick: value => writeField(field('generation.scheduler'), value) });

  const sep = () => Object.assign(document.createElement('span'), { className: 'sd-sep' });
  const row = document.createElement('div');
  row.className = 'sd-row sd-row-top';
  row.append(shape.element, size, sep(), steps.element, cfg.element, sep(), seedBox);
  const picks = document.createElement('div');
  picks.className = 'sd-picks';
  picks.append(sampler.element, scheduler.element);
  const hint = document.createElement('p');
  hint.className = 'sd-hint';
  hint.textContent = sd('dragHint');
  band.append(row, picks, hint);

  // Bottom lines: save opens its own panel; the prompt-cleanup line is the page's own details, dressed the same.
  const foot = document.createElement('div');
  foot.className = 'sd-feet';
  const saveLine = createFootLine({ label: sd('save'), isOpen: () => open.output, onToggle: next => { open.output = next; paint(); } });
  const save = createSavePanel({ section: () => column.querySelector('.ci-output'), autoFolder: sd('autoFolder') });
  saveLine.panel.append(save.element);
  foot.append(saveLine.element);
  // The files the model uses: one line at the bottom (their names), opening to the page's own file choices in place.
  // This replaces the Model settings window on the wide layout; narrower layouts keep the window.
  const filesLine = createFootLine({ label: sd('files'), isOpen: () => open.files, onToggle: next => { open.files = next; paint(); } });
  filesLine.element.classList.add('sd-files');
  foot.append(filesLine.element);
  const doc = column.ownerDocument, shortName = text => String(text || '').split(/[\\/]/).pop().replace(/\.[a-z0-9]+$/i, '');
  const showFiles = () => { open.files = true; paint(); filesLine.element.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); filesLine.panel.querySelector('select')?.focus({ preventScroll: true }); };
  doc.addEventListener('awiw:image-model-files', showFiles);

  const newlines = createSegment({ onChange: value => writeField(column.querySelector('[data-ci-cleanup-newlines]'), value) });
  const tools = document.createElement('div');
  tools.className = 'sd-prompt-tools';
  tools.dataset.sdOwn = '';
  const toolButton = action => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'sd-text-button';
    button.dataset.sdProxy = action;
    button.addEventListener('click', () => column.querySelector(`[data-ci-action="${action}"]`)?.click());
    return button;
  };
  const cleanup = toolButton('cleanup'), undo = toolButton('undo-cleanup');
  tools.append(newlines.element, cleanup, undo);
  const pickers = enhanceChoicePickers(band);

  const range = (input, fallbackMin, fallbackMax) => ({ min: input.min === '' ? fallbackMin : Number(input.min), max: input.max === '' ? fallbackMax : Number(input.max) });

  function paint() {
    column.dataset.sdSizeOpen = String(open.size);
    const pressed = column.querySelector('[data-ci-action="size"][aria-pressed="true"]');
    shape.update({ value: pressed?.dataset.value || '' });
    const width = Number(field('width')?.value), height = Number(field('height')?.value);
    size.innerHTML = `<small class="sd-dial-label">${escapeText(sd('size'))}</small><b>${width && height ? `${width} × ${height}` : '—'}</b><span class="sd-size-edit">${escapeText(sd(open.size ? 'sizeClose' : 'sizeEdit'))}</span>`;
    size.setAttribute('aria-expanded', String(open.size));

    for (const [dial, key, fallbackMax] of [[steps, 'generation.steps', 150], [cfg, 'generation.cfg', 30]]) {
      const input = field(key);
      dial.element.hidden = !input;
      if (input) dial.update({ value: input.valueAsNumber, ...range(input, 0, fallbackMax), readonly: input.disabled || input.readOnly });
    }

    const random = field('random'), seedField = field('generation.seed');
    seedBox.hidden = !random && !seedField;
    seed.update({ on: Boolean(random?.checked), disabled: !random || random.disabled });
    seedInput.hidden = Boolean(random?.checked) || !seedField;
    if (seedField && document.activeElement !== seedInput) seedInput.value = seedField.value;
    seedInput.disabled = Boolean(seedField?.disabled);

    sampler.update({});
    scheduler.update({});
    picks.hidden = sampler.element.hidden && scheduler.element.hidden;

    pickers.sync();
    enhanceChoicePickers(column, { selector: '[data-ci-field="recipeId"]' }).sync();

    save.paint();
    saveLine.paint(save.summary());

    const slot = doc.querySelector('[data-ci-model-settings-fields]'), wide = doc.documentElement.dataset.uiViewport === 'wide';
    if (slot && wide && slot.parentElement !== filesLine.panel) filesLine.panel.append(slot);
    else if (slot && !wide && slot.parentElement === filesLine.panel) { const dialog = doc.querySelector('[data-ci-model-settings]'); dialog?.insertBefore(slot, dialog.querySelector('footer')); }
    const selects = [...(slot?.querySelectorAll('select') || [])], missing = selects.some(select => !select.validity.valid);
    const names = selects.map(select => shortName(select.value)).filter(Boolean);
    if (missing) open.files = true;
    filesLine.element.hidden = !slot || !wide || !selects.length && !slot.querySelector('li');
    filesLine.paint(missing ? sd('filesChoose') : names.join(' · ') || sd('filesAuto'));

    const options = column.querySelector('[data-ci-prompt-options]'), newlineSelect = column.querySelector('[data-ci-cleanup-newlines]');
    if (options && tools.parentElement !== options) options.append(tools);
    newlines.element.hidden = !newlineSelect;
    if (newlineSelect) newlines.update({ label: newlineSelect.closest('label')?.firstChild?.textContent?.trim() || '', value: newlineSelect.value, choices: [...newlineSelect.options].map(option => ({ value: option.value, label: option.textContent.trim() })) });
    for (const button of [cleanup, undo]) {
      const theirs = column.querySelector(`[data-ci-action="${button.dataset.sdProxy}"]`);
      button.hidden = !theirs;
      if (!theirs) continue;
      const name = theirs.getAttribute('aria-label') || theirs.title || '';
      if (button.textContent !== name) button.textContent = name;
      button.disabled = theirs.disabled;
    }
  }

  const deck = attachDeck(column, { band, foot, paint });
  return { paint: deck.paint, unmount() { doc.removeEventListener('awiw:image-model-files', showFiles); deck.unmount(); tools.remove(); pickers.destroy(); } };
}
