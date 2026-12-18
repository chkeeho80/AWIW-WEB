import { t } from '../shared/i18n.js';
import './locales/comfy-workflow-check.js';
const tr = (key, values) => t(`comfyWorkflowCheck.${key}`, values);
const byteLimit = 3500000;

export function createComfyWorkflowCheck({ api, esc, toast = () => {}, onResult = (_report, _environmentId) => {} }) {
  let host, environment, dialog, opener, controller, revision = 0, busy = false;
  const node = name => dialog?.querySelector(`[data-workflow-check-${name}]`);
  function button() {
    const check = node('run');
    if (check) { check.disabled = busy || !node('json')?.value.trim(); check.textContent = tr(busy ? 'checking' : 'check'); }
  }
  function reset() {
    revision++; busy = false;
    if (node('result')) node('result').innerHTML = '';
    if (node('error')) node('error').textContent = '';
    button();
  }
  function close({ restoreFocus = true } = {}) {
    revision++; busy = false; controller?.abort(); controller = null;
    dialog?.close?.(); dialog?.remove(); dialog = null;
    if (restoreFocus) opener?.focus?.(); opener = null;
  }
  function diagnostics(items) {
    return `<ul>${items.map(item => `<li>${item.nodeId === undefined ? '' : `<strong>${esc(item.nodeId)}${item.input === undefined ? '' : ' · ' + esc(item.input)}</strong> · `}${esc(item.message)} <small>${esc(item.code)}</small></li>`).join('')}</ul>`;
  }
  function renderResult(report) {
    const errors = report.errors || [], warnings = report.warnings || [];
    const bad = new Set(errors.map(item => item.nodeId).filter(id => id !== undefined)), total = Math.max(Number(report.nodeCount) || 0, bad.size), shown = Math.min(total, 48), good = Math.max(0, shown - bad.size);
    const wire = total ? `<div class="cwc-wire" data-state="${report.valid ? 'valid' : 'invalid'}" aria-hidden="true">${Array.from({ length: good }, (_, index) => `<i style="--i:${index}"></i>`).join('')}${[...bad].slice(0, 12).map((id, index) => `<i data-bad style="--i:${good + index}"><b>${esc(id)}</b></i>`).join('')}${total > shown ? `<em>+${total - shown}</em>` : ''}</div>` : '';
    node('result').innerHTML = `${wire}<h3 data-state="${report.valid ? 'valid' : 'invalid'}">${esc(tr(report.valid ? 'valid' : 'invalid'))}</h3><p>${esc(tr('summary', { nodes: report.nodeCount, errors: errors.length, warnings: warnings.length }))}</p>${errors.length ? diagnostics(errors) : ''}${warnings.length ? `<details><summary>${esc(tr('warnings', { count: warnings.length }))}</summary>${diagnostics(warnings)}</details>` : ''}${report.truncated ? `<p>${esc(tr('truncated'))}</p>` : ''}<p class="comfy-workflow-check-help">${esc(tr('scope'))}</p>`;
  }
  async function run() {
    if (!dialog || busy || !node('json')?.value.trim()) return;
    const text = node('json').value, own = ++revision, environmentId = environment.id;
    node('error').textContent = ''; node('result').innerHTML = '';
    let workflow;
    try {
      if (new TextEncoder().encode(text).length > byteLimit) throw new Error(tr('limit'));
      try { workflow = JSON.parse(text); } catch { throw new Error(tr('parse')); }
    } catch (error) { node('error').textContent = error.message; return; }
    busy = true; button();
    try {
      const report = await api(`/environments/${encodeURIComponent(environmentId)}/validate-workflow`, { workflow });
      if (dialog && own === revision && environment?.id === environmentId) {renderResult(report);onResult(report,environmentId);}
    } catch (error) {
      if (dialog && own === revision) node('error').textContent = error.message;
    } finally { if (dialog && own === revision) { busy = false; button(); } }
  }
  async function readFile(file) {
    reset(); if (!file) return;
    const own = revision;
    try {
      if (file.size > byteLimit) throw new Error(tr('limit'));
      const text = await file.text();
      if (dialog && own === revision) { node('json').value = text; button(); }
    } catch (error) { if (dialog && own === revision) node('error').textContent = error.message; }
  }
  function open(source) {
    if (!host || !environment?.id) { toast(tr('environment')); return; }
    if (dialog) { dialog.focus?.(); return; }
    opener = source; controller = new AbortController();
    dialog = document.createElement('dialog'); dialog.className = 'comfy-workflow-check-dialog';
    dialog.setAttribute('aria-labelledby', 'comfy-workflow-check-title');
    dialog.innerHTML = `<header><h2 id="comfy-workflow-check-title">${esc(tr('title'))}</h2><button type="button" class="button" data-workflow-check-close>${esc(tr('close'))}</button></header><p class="comfy-workflow-check-help">${esc(tr('help'))}</p><label class="comfy-workflow-check-file">${esc(tr('file'))}<input type="file" accept=".json,application/json" data-workflow-check-file></label><label class="comfy-workflow-check-json">${esc(tr('json'))}<textarea data-workflow-check-json spellcheck="false" autofocus></textarea></label><p data-workflow-check-error role="alert"></p><footer><button type="button" class="button primary" data-workflow-check-run disabled>${esc(tr('check'))}</button></footer><section data-workflow-check-result aria-live="polite"></section>`;
    host.append(dialog);
    const options = { signal: controller.signal };
    node('close').addEventListener('click', () => close(), options);
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); }, options);
    node('json').addEventListener('input', reset, options);
    node('run').addEventListener('click', () => void run(), options);
    node('file').addEventListener('change', event => void readFile(event.target.files?.[0]), options);
    dialog.showModal?.();
  }
  function unmount() { close({ restoreFocus: false }); host = null; environment = null; }
  return { open, unmount, mount(element, options) { unmount(); host = element; environment = options.environment; } };
}
