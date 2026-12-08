// Image's settings deck: the picture's shape and how hard the model works on it sit in one row —
// shape, size, steps, CFG and seed — with sampler and scheduler as a quiet line beneath. The page's
// own form stays the source of truth: these controls write into its fields and repaint from them.
import { t } from './i18n.js';
import './locales/settings-deck.js';
import { attachDeck, createDial, createPick, createShapeTiles, createSwitchDial, escapeText, writeField } from './settings-controls.js';

const sd = (key, values) => t('settingsDeck.' + key, values);
const trimNumber = value => String(Number(Number(value).toFixed(2)));
// The image page redraws its whole settings column now and then; what the person opened stays open.
const open = { size: false, output: false };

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
    onChange: value => column.querySelector(`[data-ci-action="size"][data-value="${value}"]`)?.click(),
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
  row.className = 'sd-row';
  row.append(shape.element, size, sep(), steps.element, cfg.element, sep(), seedBox);
  const picks = document.createElement('div');
  picks.className = 'sd-picks';
  picks.append(sampler.element, scheduler.element);
  const hint = document.createElement('p');
  hint.className = 'sd-hint';
  hint.textContent = sd('dragHint');
  band.append(row, picks, hint);

  const foot = document.createElement('button');
  foot.type = 'button';
  foot.className = 'sd-foot';
  foot.addEventListener('click', () => { open.output = !open.output; paint(); });

  const range = (input, fallbackMin, fallbackMax) => ({ min: input.min === '' ? fallbackMin : Number(input.min), max: input.max === '' ? fallbackMax : Number(input.max) });

  function paint() {
    column.dataset.sdSizeOpen = String(open.size);
    column.dataset.sdOutputOpen = String(open.output);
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

    const format = field('output.format')?.value, folder = field('output.subfolder')?.value?.trim();
    foot.innerHTML = `${escapeText(sd('save'))} <b>${escapeText([format ? format.toUpperCase() : '', folder || sd('autoFolder')].filter(Boolean).join(' · '))}</b><span aria-hidden="true">${open.output ? '⌃' : '›'}</span>`;
    foot.setAttribute('aria-expanded', String(open.output));
  }

  return attachDeck(column, { band, foot, paint });
}
