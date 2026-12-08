// Video's settings deck: the values a film is shot with sit in one row like a camera's display —
// shape, length and frame rate change by dragging the number sideways. The page's own form stays the
// source of truth: these controls write into its fields, and repaint from them after every change.
import { t } from './i18n.js';
import './locales/settings-deck.js';
import { createDial, createShapeTiles, createSwitchDial, escapeText, writeField } from './settings-controls.js';

const sd = (key, values) => t('settingsDeck.' + key, values);
const FPS_STOPS = [8, 12, 15, 16, 20, 24, 25, 30, 48, 50, 60];
const trimNumber = value => String(Number(Number(value).toFixed(2)));

export function mountVideoSettingsDeck(inspector) {
  if (!inspector) return { unmount() {} };
  const band = document.createElement('section');
  band.className = 'sd-band';
  band.dataset.sdBand = 'video';
  band.setAttribute('aria-label', sd('videoSettings'));
  const field = name => inspector.querySelector(`[data-cv-field="${name}"]`);
  const shapeButton = value => inspector.querySelector(`[data-cv-action="shape"][data-value="${value}"]`);

  const shape = createShapeTiles({
    label: sd('shape'),
    choices: [
      { value: 'landscape', label: sd('landscape'), w: 26, h: 15 },
      { value: 'portrait', label: sd('portrait'), w: 15, h: 26 },
    ],
    onChange: value => shapeButton(value)?.click(),
  });
  const size = document.createElement('button');
  size.type = 'button';
  size.className = 'sd-size';
  size.addEventListener('click', () => { inspector.dataset.sdSizeOpen = inspector.dataset.sdSizeOpen === 'true' ? 'false' : 'true'; paint(); });

  const length = createDial({
    label: sd('length'), unit: sd('seconds'), step: 0.1, pxPerStep: 7, format: trimNumber,
    onInput: value => writeField(field('duration'), value, { commit: false }),
    onCommit: value => writeField(field('duration'), value),
  });
  const fps = createDial({
    label: sd('fps'), stops: FPS_STOPS, pxPerStep: 9, format: value => String(value),
    onInput: value => writeField(field('fps'), value, { commit: false }),
    onCommit: value => writeField(field('fps'), value),
  });
  const audio = createSwitchDial({
    label: sd('audio'), onText: sd('on'), offText: sd('off'),
    onChange: on => writeField(field('generateAudio'), on),
  });
  const foot = document.createElement('button');
  foot.type = 'button';
  foot.className = 'sd-foot';
  foot.addEventListener('click', () => { inspector.dataset.sdOutputOpen = inspector.dataset.sdOutputOpen === 'true' ? 'false' : 'true'; paint(); });

  const sep = () => Object.assign(document.createElement('span'), { className: 'sd-sep' });
  const row = document.createElement('div');
  row.className = 'sd-row';
  row.append(shape.element, size, sep(), length.element, fps.element, sep(), audio.element);
  const hint = document.createElement('p');
  hint.className = 'sd-hint';
  hint.textContent = sd('dragHint');
  band.append(row, hint);

  function paint() {
    const width = Number(field('width')?.value), height = Number(field('height')?.value);
    shape.update({ value: width >= height ? 'landscape' : 'portrait' });
    const sizeOpen = inspector.dataset.sdSizeOpen === 'true';
    size.innerHTML = `<small class="sd-dial-label">${escapeText(sd('size'))}</small><b>${width && height ? `${width} × ${height}` : '—'}</b><span class="sd-size-edit">${escapeText(sd(sizeOpen ? 'sizeClose' : 'sizeEdit'))}</span>`;
    size.setAttribute('aria-expanded', String(sizeOpen));

    const duration = field('duration');
    if (duration) length.update({ value: duration.valueAsNumber, min: duration.min === '' ? 0.5 : Number(duration.min), max: duration.max === '' ? 30 : Number(duration.max), readonly: duration.disabled });
    length.element.hidden = !duration;

    const rate = field('fps');
    if (rate) {
      const min = rate.min === '' ? 1 : Number(rate.min), max = rate.max === '' ? 60 : Number(rate.max), current = rate.valueAsNumber;
      const stops = [...new Set([...FPS_STOPS.filter(stop => stop >= min && stop <= max), current].filter(Number.isFinite))].sort((a, b) => a - b);
      fps.update({ value: current, min, max, stops, readonly: rate.readOnly || rate.disabled, title: rate.readOnly ? sd('fixedFps') : '', note: rate.readOnly ? sd('fixedFpsShort') : '' });
    }
    fps.element.hidden = !rate;

    const sound = field('generateAudio');
    audio.element.hidden = !sound;
    if (sound) audio.update({ on: sound.checked, disabled: sound.disabled, title: sound.closest('label')?.title || '' });

    const format = field('output.format')?.value, folder = field('output.folder')?.value?.trim();
    const outputOpen = inspector.dataset.sdOutputOpen === 'true';
    foot.innerHTML = `${escapeText(sd('save'))} <b>${escapeText([format ? format.toUpperCase() : '', folder || sd('autoFolder')].filter(Boolean).join(' · '))}</b><span aria-hidden="true">${outputOpen ? '⌃' : '›'}</span>`;
    foot.setAttribute('aria-expanded', String(outputOpen));
  }

  // The form repaints its fields (model changes, rounding); follow it, but never react to this band itself.
  let frame = 0;
  const schedule = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; place(); paint(); }); };
  function place() {
    const head = inspector.querySelector(':scope > .sf-drawer-head');
    if (band.parentElement !== inspector) (head ? head.after(band) : inspector.prepend(band));
    if (foot.parentElement !== inspector) inspector.append(foot); else if (inspector.lastElementChild !== foot) inspector.append(foot);
  }
  const observer = new MutationObserver(records => { if (records.some(record => !band.contains(record.target) && !foot.contains(record.target) && record.target !== inspector)) schedule(); });
  observer.observe(inspector, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-pressed', 'disabled', 'readonly', 'min', 'max', 'value', 'checked'] });
  inspector.addEventListener('input', schedule);
  inspector.addEventListener('change', schedule);
  place(); paint();
  return {
    paint: schedule,
    unmount() { observer.disconnect(); inspector.removeEventListener('input', schedule); inspector.removeEventListener('change', schedule); cancelAnimationFrame(frame); band.remove(); foot.remove(); },
  };
}
