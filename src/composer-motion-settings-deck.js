// Motion's settings deck: the take's shape, length and mode sit in one row; the automatic clean-ups are
// switches on one line. The page's own controls stay the source of truth: these press its buttons and
// write into its fields, and repaint from them whenever the page redraws its settings.
import { t } from '../shared/i18n.js';
import './locales/settings-deck.js';
import { attachDeck, createDial, createSegment, createShapeTiles, escapeText, writeField } from './settings-controls.js';

const sd = (key, values) => t('settingsDeck.' + key, values);
const open = { size: false };

export function mountMotionSettingsDeck(side) {
  if (!side) return { unmount() {} };
  const q = selector => side.querySelector(selector);
  const band = document.createElement('section');
  band.className = 'sd-band';
  band.dataset.sdBand = 'motion';
  band.setAttribute('aria-label', sd('motionSettings'));

  const shape = createShapeTiles({
    label: sd('shape'),
    choices: [
      { value: 'portrait', label: sd('portrait'), w: 15, h: 26 },
      { value: 'landscape', label: sd('landscape'), w: 26, h: 15 },
    ],
    onChange: value => q(`[data-seg="orientation"][data-value="${value}"]`)?.click(),
  });
  const size = document.createElement('button');
  size.type = 'button';
  size.className = 'sd-size';
  size.addEventListener('click', () => { open.size = !open.size; paint(); });
  const length = createDial({
    label: sd('length'), unit: sd('seconds'), pxPerStep: 9, format: value => String(Number(Number(value).toFixed(1))),
    onCommit: value => writeField(q('[data-num="seconds"]'), String(value)),
  });
  const fps = createDial({ label: sd('fps'), format: value => String(value), readonly: true, note: sd('fixedFpsShort'), title: sd('fixedFps') });
  const mode = createSegment({ label: '', onChange: value => q(`[data-seg="${modeName()}"][data-value="${CSS.escape(value)}"]`)?.click() });
  const modeName = () => (q('[data-seg="quality"]') ? 'quality' : 'swapPace');

  const sep = () => Object.assign(document.createElement('span'), { className: 'sd-sep' });
  const row = document.createElement('div');
  row.className = 'sd-row sd-row-top';
  const shapeSep = sep();
  row.append(shape.element, size, shapeSep, length.element, fps.element, sep(), mode.element);

  // The automatic clean-ups: one switch each, the explanation on hover.
  const auto = document.createElement('div');
  auto.className = 'sd-auto';
  auto.addEventListener('click', event => {
    const chip = event.target.closest('button[data-opt]');
    const box = chip && q(`input[data-opt="${chip.dataset.opt}"]`);
    if (box && !box.disabled) writeField(box, !box.checked);
  });
  const hint = document.createElement('p');
  hint.className = 'sd-hint';
  hint.textContent = sd('dragHint');
  band.append(row, hint, auto);

  const foot = document.createElement('div');
  foot.className = 'sd-feet';
  const saveLine = document.createElement('p');
  saveLine.className = 'sd-foot sd-foot-static';
  foot.append(saveLine);

  const text = node => node?.textContent?.trim() || '';
  function paint() {
    side.dataset.sdSizeOpen = String(open.size);
    const orientation = q('[data-seg="orientation"][aria-pressed="true"]');
    shape.element.hidden = size.hidden = shapeSep.hidden = !q('[data-seg="orientation"]');
    shape.update({ value: orientation?.dataset.value || '' });
    const width = q('[data-num="width"]')?.value, height = q('[data-num="height"]')?.value;
    size.innerHTML = `<small class="sd-dial-label">${escapeText(sd('size'))}</small><b>${width && height ? `${escapeText(width)} × ${escapeText(height)}` : '—'}</b><span class="sd-size-edit">${escapeText(sd(open.size ? 'sizeClose' : 'sizeEdit'))}</span>`;
    size.setAttribute('aria-expanded', String(open.size));

    const seconds = q('[data-num="seconds"]');
    length.element.hidden = !seconds;
    if (seconds) {
      const stops = [...seconds.options].map(option => Number(option.value)).filter(Number.isFinite).sort((a, b) => a - b);
      length.update({ value: Number(seconds.value), stops, min: stops[0], max: stops[stops.length - 1], readonly: seconds.disabled });
    }
    fps.update({ value: 24 });

    const buttons = [...side.querySelectorAll(`[data-seg="${modeName()}"]`)];
    mode.element.hidden = !buttons.length;
    mode.update({
      label: text(buttons[0]?.closest('.cmo-f')?.querySelector('label')),
      value: buttons.find(button => button.getAttribute('aria-pressed') === 'true')?.dataset.value || '',
      choices: buttons.map(button => ({ value: button.dataset.value, label: text(button) })),
    });

    const boxes = [...side.querySelectorAll('input[data-opt]')];
    const key = boxes.map(box => box.dataset.opt + (box.checked ? '1' : '0') + (box.disabled ? 'd' : '')).join(',');
    if (auto.dataset.key !== key) {
      auto.dataset.key = key;
      auto.innerHTML = boxes.map(box => {
        const label = box.closest('label');
        return `<button type="button" class="sd-chip-switch" role="switch" data-opt="${escapeText(box.dataset.opt)}" aria-checked="${box.checked}" title="${escapeText(text(label?.querySelector('small')))}" ${box.disabled ? 'disabled' : ''}><i aria-hidden="true"></i>${escapeText(text(label?.querySelector('b')))}</button>`;
      }).join('');
    }
    auto.hidden = !boxes.length;

    const saveSec = side.querySelector('.cmo-sec:last-child');
    const values = saveSec ? [...saveSec.querySelectorAll('.cmo-inp')].map(text).filter(Boolean) : [];
    saveLine.innerHTML = `${escapeText(text(saveSec?.querySelector('h4')) || sd('save'))} <b>${escapeText(values.join(' · '))}</b>`;
    foot.hidden = !saveSec;
  }

  return attachDeck(side, { band, foot, paint });
}
