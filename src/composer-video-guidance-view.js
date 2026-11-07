import { t, getLocale } from './i18n.js';
import { composerVideoGuidanceMessages } from './locales/composer-video-guidance.js';

const fallbackEscape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const numeric = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const formatNumber = value => numeric(value) ? String(Number(value.toFixed(2))) : t('composerVideoGuidance.unknown');
const gib = value => numeric(value) ? String(Number((value / 1073741824).toFixed(1))) : null;
const statusNames = new Set(['outside-preset', 'unknown-hardware', 'observed', 'unverified']);

function officialSource(value) {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''; } catch { return ''; }
}

function formatDate(value) {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
}

// Presentation only. The composer supplies current hardware and condition-matched
// evidence; this renderer never picks settings or submits a generation request.
export function renderVideoDurationGuidance(guidance, { esc = fallbackEscape, expanded = false } = {}) {
  if (!guidance || typeof guidance !== 'object') return '';
  const tr = (key, values) => t('composerVideoGuidance.' + key, values);
  const txt = (key, values) => esc(tr(key, values));
  const current = guidance.current || {}, environment = guidance.environment || {}, hardware = environment.hardware || {};
  const range = guidance.appRange, recommendation = guidance.recommendation, verified = guidance.verified || {}, model = guidance.model || {};
  const status = statusNames.has(guidance.status) ? guidance.status : 'unverified';
  const environmentName = environment.name || tr('environmentUnknown');
  const memorySummary = [gib(hardware.vramBytes) !== null ? tr('vram', { amount: gib(hardware.vramBytes) }) : '', gib(hardware.ramBytes) !== null ? tr('ram', { amount: gib(hardware.ramBytes) }) : ''].filter(Boolean);
  const machine = [environmentName, hardware.gpuName || tr('gpuUnknown'), ...memorySummary].join(' · ');
  const requestedSeconds = Object.hasOwn(current, 'requestedSeconds') ? current.requestedSeconds : current.seconds;
  const request = txt('request', { seconds: formatNumber(requestedSeconds), ...Object.fromEntries(['width', 'height', 'fps'].map(key => [key, formatNumber(current[key])])) });
  const hasRange = range && numeric(range.minSeconds) && numeric(range.maxSeconds);
  const inside = status !== 'outside-preset' && hasRange && numeric(requestedSeconds)
    && requestedSeconds >= range.minSeconds - .0051 && requestedSeconds <= range.maxSeconds + .0051;
  const adjusted = inside && numeric(current.seconds) && Math.abs(requestedSeconds - current.seconds) > .005
    ? `<p class="cv-duration-guidance-adjustment">${txt('adjustedRequest', { requested: formatNumber(requestedSeconds), seconds: formatNumber(current.seconds), frames: formatNumber(current.frames) })}</p>` : '';
  const exceeds = hasRange && numeric(requestedSeconds) && requestedSeconds > range.maxSeconds;
  const outsideKey = range?.audioLimited ? exceeds ? 'outsideAudioMaximum' : 'outsideNodeRange'
    : range?.kind === 'node-input' ? exceeds ? 'outsideNodeMaximum' : 'outsideNodeRange' : exceeds ? 'outsideMaximum' : 'outsideRange';
  const outside = status === 'outside-preset' ? `<p class="cv-duration-guidance-adjustment">${hasRange ? txt(outsideKey, { requested: formatNumber(requestedSeconds), min: formatNumber(range.minSeconds), max: formatNumber(range.maxSeconds), maxFrames: formatNumber(range.maxFrames) }) : txt(guidance.notes?.includes('audio-input-unavailable') ? 'audioInputUnavailable' : 'presetUnknown')}</p>` : '';
  const modelAdvisory = status !== 'outside-preset' && guidance.notes?.includes('beyond-model-guidance') && numeric(model.maxSeconds)
    ? `<p class="cv-duration-guidance-adjustment">${txt('modelRangeExceeded', { max: formatNumber(model.maxSeconds) })}</p>` : '';
  const hasRecommendation = recommendation?.basis === 'matching-run' && numeric(recommendation.seconds) && recommendation.seconds > 0 && Number.isSafeInteger(recommendation.frames) && recommendation.frames > 0;
  const recommendationLabel = hasRecommendation ? tr('matchingStart', { seconds: formatNumber(recommendation.seconds) }) : '';
  const memoryChange = hasRecommendation && ['balanced', 'conservative'].includes(recommendation.memoryMode) && recommendation.memoryMode !== current.memoryMode
    ? `<p>${txt('memoryChange', { mode: tr('memory_' + recommendation.memoryMode) })}</p>` : '';
  const row = (label, value) => `<div><dt>${esc(label)}</dt><dd>${value}</dd></div>`;
  const memory = (total, free) => [gib(total) !== null ? tr('total', { amount: gib(total) }) : tr('unknown'), gib(free) !== null ? tr('free', { amount: gib(free) }) : ''].filter(Boolean).map(esc).join(' · ');
  const records = entries => (Array.isArray(entries) ? entries : []).filter(item => numeric(item?.seconds) && item.seconds > 0).slice(0, 2)
    .map(item => { const date = formatDate(item.finishedAt); return `<li>${txt(date ? 'record' : 'recordNoDate', { seconds: formatNumber(item.seconds), date })}</li>`; }).join('');
  const matching = records(verified.matching), historical = records(verified.historical);
  let modelText = tr('modelUnknown');
  if (model.kind === 'ltx-fast' && numeric(model.maxSeconds)) modelText = tr('ltxFast', { max: formatNumber(model.maxSeconds) });
  else if (model.kind === 'h3-trained' && numeric(model.minSeconds) && numeric(model.maxSeconds)) modelText = tr('h3Trained', { min: formatNumber(model.minSeconds), max: formatNumber(model.maxSeconds) });
  else if (model.kind === 'wan-default' && numeric(model.maxSeconds)) modelText = tr('wanExample', { seconds: formatNumber(model.maxSeconds) });
  const source = officialSource(model.sourceUrl);
  const notes = [...new Set(Array.isArray(guidance.notes) ? guidance.notes : [])].filter(code => Object.hasOwn(composerVideoGuidanceMessages.en, 'note_' + code));
  return `<aside class="cv-duration-guidance" data-cv-duration-guidance data-status="${esc(status)}" aria-label="${txt('title')}">
    <div class="cv-duration-guidance-request"><strong>${request}</strong><span>${txt('status_' + status)}</span></div>
    ${outside || adjusted}${modelAdvisory}
    <${expanded?'section':'details'} class="cv-duration-guidance-details"${expanded?'':' data-cv-detail="duration-guidance"'}>${expanded?`<h4>${txt('title')}</h4>`:`<summary><span>${txt('title')}</span>${recommendationLabel?`<span class="cv-duration-guidance-start">${esc(recommendationLabel)}</span>`:''}</summary>`}
      <div class="cv-duration-guidance-body">
        <p class="cv-duration-guidance-machine">${esc(machine)}</p>${!recommendationLabel?`<p>${txt('noDurationAdvice')}</p>`:''}
        <dl class="cv-duration-guidance-facts">
          ${row(tr(range?.kind === 'node-input' ? 'nodeInputRange' : range?.kind === 'trained-policy' ? 'trainedPolicy' : 'currentPreset'), range ? txt('presetRange', { min: formatNumber(range.minSeconds), max: formatNumber(range.maxSeconds), minFrames: formatNumber(range.minFrames), maxFrames: formatNumber(range.maxFrames), fps: formatNumber(range.fps) }) + (range.kind === 'node-input' ? `<p>${txt('nodeInputHelp')}</p>` : '') : txt('presetUnknown'))}
          ${row(tr('official'), `${esc(modelText)}${model.kind !== 'unknown' && model.kind ? `<p>${txt(model.kind === 'wan-default' ? 'exampleOnly' : model.appliesToCurrentPath ? 'currentPath' : 'differentPath')}</p>` : ''}${source ? `<a href="${esc(source)}" target="_blank" rel="noopener noreferrer">${txt('officialSource')}</a>` : ''}`)}
          ${row(tr('environment'), esc(environmentName))}
          ${row(tr('gpu'), esc(hardware.gpuName || tr('gpuUnknown')))}
          ${row(tr('gpuMemory'), memory(hardware.vramBytes, hardware.vramFreeBytes))}
          ${row(tr('systemMemory'), memory(hardware.ramBytes, hardware.ramFreeBytes))}
          ${['balanced', 'conservative'].includes(current.memoryMode) ? row(tr('memoryMode'), txt('memory_' + current.memoryMode)) : ''}
          ${formatDate(environment.checkedAt) ? row(tr('checked'), esc(formatDate(environment.checkedAt))) : ''}
        </dl>
        ${hasRecommendation ? `<div class="cv-duration-guidance-recommendation"><strong>${esc(recommendationLabel)}</strong><p>${txt('completedHelp')}</p>${memoryChange}<button type="button" class="button" data-cv-action="guidance-apply-start">${txt('applyStart', { seconds: formatNumber(recommendation.seconds) })}</button></div>` : ''}
        <section class="cv-duration-guidance-evidence"><strong>${txt('matching')}</strong>${matching ? `<ul>${matching}</ul>` : `<p>${txt('noMatching')}</p>`}${numeric(verified.maxSeconds) && verified.maxSeconds > 0 ? `<p>${txt('recordedLongest', { seconds: formatNumber(verified.maxSeconds) })} · ${txt('completedHelp')}</p>` : ''}</section>
        ${historical ? `<section class="cv-duration-guidance-evidence"><strong>${txt('historical')}</strong><p>${txt('historicalHelp')}</p><ul>${historical}</ul></section>` : ''}
        ${notes.length ? `<ul class="cv-duration-guidance-notes">${notes.map(code => `<li>${txt('note_' + code)}</li>`).join('')}</ul>` : ''}
        <button type="button" class="button" data-cv-action="guidance-refresh">${txt('refresh')}</button>
      </div>
    </${expanded?'section':'details'}>
  </aside>`;
}
