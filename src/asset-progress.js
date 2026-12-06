import { getLocale, registerMessages, t } from './i18n.js';

registerMessages('assetProgress', {
  en: { running: 'Updating your library', paused: 'Library update paused', attention: 'Library update needs attention', complete: 'Library up to date', help: 'Your saved library stays available while changes are prepared in the background.', discovering: 'Discovering files', indexing: 'Indexing files', preparing: 'Preparing assets', discovered: '{count} found', checked: '{count} indexed', indexingLabel: 'File index', metadata: 'Metadata', thumbnails: 'Thumbnails', waiting: 'Waiting for file discovery', count: '{done} / {total}', unchanged: '{count} unchanged', updated: '{count} updated', added: '{count} added', missing: '{count} missing', failed: '{count} failed', folders: '{count} folders', foldersOne: '{count} folder', current: 'Current file', completed: 'Complete', phasePaused: 'Paused', phaseError: 'Needs attention', unknown: 'Total is still being discovered', elapsed: 'Elapsed {time}' },
  ko: { running: '라이브러리 갱신 중', paused: '라이브러리 갱신 일시 정지', attention: '라이브러리 갱신 확인 필요', complete: '라이브러리 갱신 완료', help: '변경 사항을 백그라운드에서 준비하는 동안 저장된 자산은 계속 사용할 수 있습니다.', discovering: '파일 탐색', indexing: '파일 색인', preparing: '자산 준비', discovered: '{count}개 발견', checked: '{count}개 색인', indexingLabel: '파일 색인', metadata: '메타데이터', thumbnails: '썸네일', waiting: '파일 탐색 대기', count: '{done} / {total}', unchanged: '{count}개 변경 없음', updated: '{count}개 갱신', added: '{count}개 추가', missing: '{count}개 없음', failed: '{count}개 실패', folders: '폴더 {count}개', current: '현재 파일', completed: '완료', phasePaused: '일시 정지', phaseError: '확인 필요', unknown: '전체 개수를 확인하고 있습니다', elapsed: '경과 {time}' },
});
registerMessages('assetProgress', {
  en: { search: 'Search preparation', relations: 'Related assets', preparedUnknown: '{count} prepared · total unknown' },
  ko: { search: '검색 준비', relations: '관련 자산 연결', preparedUnknown: '{count}개 준비됨 · 전체 개수 확인 중' },
});
registerMessages('assetProgress', {
  en: { civitaiRetryWaiting: 'Civitai sync waiting to retry', civitaiRetryHelp: 'Waiting for an automatic retry. Remaining models stay queued.', civitaiRetryFolders: '{count} folders waiting to retry', civitaiRetryFolder: '{count} folder waiting to retry' },
  ko: { civitaiRetryWaiting: 'Civitai 동기화 재시도 대기', civitaiRetryHelp: '자동 재시도를 기다리고 있습니다. 남은 모델은 대기열에 유지됩니다.', civitaiRetryFolders: '폴더 {count}개 재시도 대기', civitaiRetryFolder: '폴더 {count}개 재시도 대기' },
});
registerMessages('assetProgress', {
  en: { civitai: 'Civitai sync', civitaiRunning: 'Syncing with Civitai', civitaiQueued: 'Civitai sync queued', civitaiWaiting: 'Civitai sync waiting', civitaiPaused: 'Civitai sync paused', civitaiComplete: 'Civitai sync complete', civitaiError: 'Civitai sync needs attention', civitaiDisabled: 'Civitai auto sync off', civitaiHashing: 'Computing SHA-256', civitaiQuick: 'Quick lookup', civitaiQuickChecked: 'Quick lookup', civitaiProvisional: '{count} quick matches awaiting SHA-256', civitaiMetadata: 'Looking up metadata', civitaiThumbnail: 'Saving preview', civitaiProcessed: 'Models processed', civitaiMatched: '{count} matched', civitaiNoMatch: '{count} with no public match', civitaiCached: '{count} reused from cache', civitaiPending: '{count} pending', civitaiPreviewFailed: '{count} previews failed', civitaiRetry: 'Next retry: {time}', civitaiHelp: 'Local browsing remains available while Civitai metadata and previews are prepared.' },
  ko: { civitai: 'Civitai 동기화', civitaiRunning: 'Civitai 동기화 중', civitaiQueued: 'Civitai 동기화 대기열', civitaiWaiting: 'Civitai 동기화 대기 중', civitaiPaused: 'Civitai 동기화 일시 정지', civitaiComplete: 'Civitai 동기화 완료', civitaiError: 'Civitai 동기화 확인 필요', civitaiDisabled: 'Civitai 자동 동기화 꺼짐', civitaiHashing: 'SHA-256 계산 중', civitaiQuick: '빠른 확인 중', civitaiQuickChecked: '빠른 확인', civitaiProvisional: '{count}개 빠른 확인 · SHA-256 확인 전', civitaiMetadata: '메타데이터 조회 중', civitaiThumbnail: '미리보기 저장 중', civitaiProcessed: '처리한 모델', civitaiMatched: '{count}개 일치', civitaiNoMatch: '{count}개 공개 결과 없음', civitaiCached: '{count}개 캐시 재사용', civitaiPending: '{count}개 대기', civitaiPreviewFailed: '미리보기 {count}개 실패', civitaiRetry: '다음 재시도: {time}', civitaiHelp: 'Civitai 메타데이터와 미리보기를 준비하는 동안 로컬 자산을 계속 탐색할 수 있습니다.' },
});
registerMessages('assetProgress', {
  en: { civitaiFinishedHelp: 'Sync has finished. You can review failed items in folder status after closing this summary.' },
  ko: { civitaiFinishedHelp: '동기화 처리가 끝났습니다. 이 요약을 닫아도 폴더 상태에서 실패한 항목을 확인할 수 있습니다.' },
});
registerMessages('assetProgress', {
  en: { localFinished: 'Library update complete', localFinishedHelp: 'Processing has finished. Review skipped or failed items in Manage folders. Closing this summary keeps those details available.', skipped: '{count} skipped' },
  ko: { localFinished: '라이브러리 갱신 완료', localFinishedHelp: '처리가 끝났습니다. 건너뛰거나 실패한 항목은 폴더 관리에서 확인할 수 있으며, 이 요약을 닫아도 기록은 유지됩니다.', skipped: '{count}개 건너뜀' },
});
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const number = value => Math.max(0, Number.isFinite(Number(value)) ? Number(value) : 0);
const count = value => number(value).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US');
const tr = (key, values) => t('assetProgress.' + (key === 'folders' && Number(values?.count) === 1 && getLocale() === 'en' ? 'foldersOne' : key), values);
const stage = value => value ? { completed: number(value.completed), total: value.total == null ? null : number(value.total), failed: number(value.failed), skipped: number(value.skipped), pending: number(value.pending) } : null;
const localStages = ['metadata', 'thumbnails', 'search', 'relations'];
const localHasIssues = p => !!p.error || localStages.some(key => p[key]?.failed || p[key]?.skipped);
const localIsFinished = p => ['complete', 'error'].includes(p.status) && p.phase === 'complete' && p.total !== null && p.indexed >= p.total && localStages.every(key => !p[key] || !p[key].pending && p[key].total !== null && p[key].completed + p[key].failed + p[key].skipped >= p[key].total);

// Unknown discovery totals stay unknown: visited files are not an asset total.
export function sourceProgress(source) {
  const value = source?.progress;
  if (value) {
    const preparingRelations = number(value.relations?.pending) > 0 && !['paused', 'error'].includes(value.status);
    return { ...value, status: preparingRelations ? 'running' : value.status || (source.status === 'scanning' ? 'running' : 'complete'), phase: preparingRelations && (!value.phase || value.phase === 'complete') ? 'preparing' : value.phase || 'discovering', discovered: number(value.discovered), total: value.total == null ? null : number(value.total), indexed: number(value.indexed), unchanged: number(value.unchanged), updated: number(value.updated), added: number(value.added), missing: number(value.missing), metadata: stage(value.metadata), thumbnails: stage(value.thumbnails), search: stage(value.search), relations: stage(value.relations) };
  }
  if (source?.status !== 'scanning') return null;
  return { status: 'running', phase: 'discovering', discovered: number(source.scan?.found ?? source.scan?.count), total: null, indexed: 0, unchanged: 0, updated: 0, added: 0, missing: 0, metadata: null, thumbnails: null, current: source.scan?.current || '' };
}
export const isSourceRunning = source => sourceProgress(source)?.status === 'running';
export function civitaiSourceProgress(source) {
  const value = source?.civitaiSync || source?.progress?.civitaiSync;
  if (!value) return null;
  return { ...value, enabled: !!value.enabled, status: value.status || (value.enabled ? 'waiting' : 'disabled'), total: value.total == null ? null : number(value.total), completed: number(value.completed), failed: number(value.failed), pending: number(value.pending), matched: number(value.matched), noMatch: number(value.noMatch), cached: number(value.cached), previewFailed: number(value.previewFailed) };
}
export const isCivitaiSourceRunning = source => ['waiting', 'queued', 'running'].includes(civitaiSourceProgress(source)?.status);

// A completed scan can contain skipped or failed stages. Acknowledging its
// summary never removes the per-folder results or hides a later scan.
export function finishedLocalProgressKey(sources) {
  const entries = sources.map(source => [String(source.id || source.sourceId || ''), sourceProgress(source)])
    .filter(([, p]) => p);
  if (!entries.length || entries.some(([, p]) => !localIsFinished(p))) return null;
  return JSON.stringify(entries.sort(([a], [b]) => a.localeCompare(b)).map(([id, p]) => [id, p.startedAt || '', p.status, p.phase, p.total, p.indexed, p.added, p.updated, p.unchanged, p.missing, ...localStages.map(key => p[key] ? [p[key].total, p[key].completed, p[key].failed, p[key].skipped, p[key].pending] : null), p.error || '', p.issueRevision || p.failureRevision || '']));
}

export function createLocalProgressDismissal({ storageKey = 'awiw.gallery.dismissed-local-summary.v1', getStorage = () => globalThis.sessionStorage } = {}) {
  let dismissed = null;
  try { dismissed = getStorage()?.getItem(storageKey) || null; } catch {}
  const clear = () => { dismissed = null; try { getStorage()?.removeItem(storageKey); } catch {} };
  return {
    // Observe only a successful source read, not the empty initial loading view.
    observe(sources) { if (dismissed && finishedLocalProgressKey(sources) !== dismissed) clear(); },
    isDismissed(sources) { return !!dismissed && finishedLocalProgressKey(sources) === dismissed; },
    dismiss(sources) {
      const key = finishedLocalProgressKey(sources);
      if (!key) return false;
      dismissed = key; try { getStorage()?.setItem(storageKey, key); } catch {}
      return true;
    },
    clear,
  };
}

// Only finished remote work is dismissible. Waiting, paused and partially
// processed queues must stay visible even if they already contain failures.
export function finishedCivitaiProgressKey(sources) {
  const entries = sources.map(source => [String(source.id || source.sourceId || ''), civitaiSourceProgress(source)])
    .filter(([, p]) => p?.enabled && p.status !== 'disabled');
  if (!entries.length || !entries.some(([, p]) => p.status === 'error') || entries.some(([, p]) => !['complete', 'error'].includes(p.status) || p.pending || p.total === null || p.completed < p.total)) return null;
  return JSON.stringify(entries.sort(([a], [b]) => a.localeCompare(b)).map(([id, p]) => [id, p.status, p.total, p.completed, p.failed, p.matched, p.noMatch, p.previewFailed, p.error || '', p.failureRevision || '']));
}

function storedCivitaiProgressKey(value) {
  // Older acknowledgments included a cache-reuse counter. It can change during
  // reconciliation without any new result, so migrate that field out as well.
  try {
    const entries = JSON.parse(value);
    if (Array.isArray(entries) && entries.length && entries.every(entry => Array.isArray(entry) && entry.length === 11)) {
      return JSON.stringify(entries.map(entry => entry.filter((_value, index) => index !== 7)));
    }
  } catch {}
  return value || null;
}

export function createCivitaiProgressDismissal({ getStorage = () => globalThis.localStorage, getSessionStorage = () => globalThis.sessionStorage } = {}) {
  const storageKey = 'awiw.models.dismissed-civitai-summary.v1';
  let dismissed = null;
  const stores = () => {
    const available = [];
    for (const read of [getStorage, getSessionStorage]) { try { const storage = read(); if (storage && !available.includes(storage)) available.push(storage); } catch {} }
    return available;
  };
  // Keep the existing session acknowledgment when upgrading, but also persist
  // it across browser sessions. Storage restrictions still allow in-memory use.
  for (const storage of stores()) { try { dismissed ||= storedCivitaiProgressKey(storage.getItem(storageKey)); } catch {} }
  const persist = () => { for (const storage of stores()) { try { if (dismissed) storage.setItem(storageKey, dismissed); else storage.removeItem(storageKey); } catch {} } };
  if (dismissed) persist();
  const clear = () => { dismissed = null; persist(); };
  return {
    // Missing/initial source data is not evidence of new remote work. An actual
    // active queue or changed terminal result invalidates the acknowledgment.
    observe(sources) {
      const present = sources.some(source => { const p = civitaiSourceProgress(source); return p?.enabled && p.status !== 'disabled'; });
      if (dismissed && present && finishedCivitaiProgressKey(sources) !== dismissed) clear();
    },
    isDismissed(sources) { return !!dismissed && finishedCivitaiProgressKey(sources) === dismissed; },
    dismiss(sources) {
      const key = finishedCivitaiProgressKey(sources);
      if (!key) return false;
      dismissed = key; persist();
      return true;
    },
    clear,
  };
}

function meter(label, completed, total, { failed = 0, skipped = 0, discovering = false, active = false } = {}) {
  const known = total !== null, done = number(completed), maximum = number(total), finished = done + number(failed) + number(skipped);
  const caption = known ? tr('count', { done: count(finished), total: count(maximum) }) : discovering ? tr('discovered', { count: count(done) }) : finished ? tr('preparedUnknown', { count: count(finished) }) : tr('waiting');
  const outcomes = [failed ? tr('failed', { count: count(failed) }) : '', skipped ? tr('skipped', { count: count(skipped) }) : ''].filter(Boolean);
  const accessibleCaption = [caption, ...outcomes, ...(!known && discovering ? [tr('unknown')] : [])].join(' · ');
  return `<div class="asset-progress-stage"><div><span>${esc(label)}</span><span>${esc(caption)}${outcomes.map(outcome => ` <small>${esc(outcome)}</small>`).join('')}</span></div><progress ${known ? `max="${maximum || 1}" value="${Math.min(finished, maximum || 1)}"` : !active ? 'max="1" value="0"' : ''} aria-label="${esc(label)}" aria-valuetext="${esc(accessibleCaption)}"></progress></div>`;
}
function phaseLabel(p) { return localIsFinished(p) ? tr('completed') : p.status === 'paused' ? tr('phasePaused') : p.status === 'error' ? tr('phaseError') : p.status === 'complete' || p.phase === 'complete' ? tr('completed') : tr(p.phase); }
function stages(p) {
  const scopedPreparation = ['image', 'video', 'audio'].includes(p.mediaType) && p.scanScope !== 'shared';
  const index = scopedPreparation ? '' : meter(tr(p.phase === 'discovering' ? 'discovering' : 'indexingLabel'), p.phase === 'discovering' ? p.discovered : p.indexed, p.phase === 'discovering' ? null : p.total, { discovering: p.phase === 'discovering', active: p.status === 'running' });
  return index + localStages.filter(key => p[key]).map(key => meter(tr(key), p[key].completed, p[key].total, { failed: p[key].failed, skipped: p[key].skipped, active: p.status === 'running' && (p.phase === 'preparing' || p[key].total === null) })).join('');
}
function renderLocalSourceProgress(source, { compact = false } = {}) {
  const p = sourceProgress(source); if (!p) return '';
  const facts = ['unchanged', 'added', 'updated', 'missing'].filter(key => p[key]).map(key => tr(key, { count: count(p[key]) }));
  const duration = p.startedAt && p.updatedAt ? Math.max(0, Math.round((Date.parse(p.updatedAt) - Date.parse(p.startedAt)) / 1000)) : 0;
  if (duration) facts.push(tr('elapsed', { time: duration < 60 ? duration + 's' : Math.floor(duration / 60) + 'm ' + duration % 60 + 's' }));
  return `<section class="asset-progress-source ${compact ? 'compact' : ''}" data-progress-source="${esc(source.id || source.sourceId || '')}" data-progress-status="${esc(p.status)}" aria-label="${esc(source.name || '')}"><div class="asset-progress-source-heading"><strong>${esc(phaseLabel(p))}</strong>${source.name ? `<span>${esc(source.name)}</span>` : ''}</div><div class="asset-progress-stages">${stages(p)}</div>${facts.length ? `<p class="asset-progress-facts">${facts.map(esc).join(' · ')}</p>` : ''}${!compact && p.current ? `<p class="asset-progress-current" title="${esc(p.current)}"><span>${esc(tr('current'))}</span> ${esc(p.current)}</p>` : ''}${p.error ? `<p class="asset-progress-error">${esc(p.error)}</p>` : ''}</section>`;
}
function renderLocalAssetProgress(sources, { actions = '', localDismissed = false, dismissLocalAction = '', localHelp = '' } = {}) {
  const contributors = sources.map(source => ({ source, progress: sourceProgress(source) })).filter(({ progress }) => progress);
  const entries = contributors.filter(({ progress }) => ['running', 'paused', 'error'].includes(progress.status) || progress.status === 'complete' && localHasIssues(progress));
  if (!entries.length) return '';
  const finished = !!finishedLocalProgressKey(sources);
  if (finished && localDismissed) return '';
  const running = entries.filter(({ progress }) => progress.status === 'running'), active = finished ? contributors : running.length ? running : entries, progress = active.map(item => item.progress);
  const sum = key => progress.reduce((n, p) => n + number(p[key]), 0), aggregate = { status: finished ? 'complete' : running.length ? 'running' : progress.some(p => p.status === 'error') ? 'error' : 'paused', phase: finished ? 'complete' : progress.some(p => p.phase === 'discovering') ? 'discovering' : progress.some(p => p.phase === 'indexing') ? 'indexing' : 'preparing', discovered: sum('discovered'), indexed: sum('indexed'), total: progress.some(p => p.total === null) ? null : sum('total') };
  aggregate.mediaType = progress.every(p => p.mediaType === progress[0].mediaType) ? progress[0].mediaType : undefined;
  aggregate.scanScope = progress.some(p => p.scanScope === 'shared') ? 'shared' : undefined;
  for (const key of localStages) { const present = progress.filter(p => p[key]); aggregate[key] = present.length ? { completed: present.reduce((n, p) => n + p[key].completed, 0), total: present.some(p => p[key].total === null) ? null : present.reduce((n, p) => n + p[key].total, 0), failed: present.reduce((n, p) => n + p[key].failed, 0), skipped: present.reduce((n, p) => n + p[key].skipped, 0) } : null; }
  const label = finished ? 'localFinished' : aggregate.status === 'running' ? 'running' : aggregate.status === 'error' ? 'attention' : 'paused';
  const controls = actions + (finished ? dismissLocalAction : '');
  return `<section class="asset-progress-banner asset-progress-local-banner" aria-label="${esc(tr(label))}"><div class="asset-progress-heading"><div><strong>${esc(tr(label))}</strong><span>${esc(tr('folders', { count: count(active.length) }))}</span></div>${controls ? `<div class="asset-progress-actions">${controls}</div>` : ''}</div><div class="asset-progress-stages">${stages(aggregate)}</div><p class="asset-progress-help">${esc(finished ? tr('localFinishedHelp') : localHelp || tr('help'))}</p></section>`;
}

function civitaiStatusLabel(p) {
  if (p.status === 'waiting' && (p.retryAt || p.error)) return tr('civitaiRetryWaiting');
  return tr(({ running: 'civitaiRunning', queued: 'civitaiQueued', waiting: 'civitaiWaiting', paused: 'civitaiPaused', complete: 'civitaiComplete', error: 'civitaiError', disabled: 'civitaiDisabled' })[p.status] || 'civitai');
}
function bytes(value) {
  const n = number(value), units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const unit = n ? Math.min(4, Math.floor(Math.log(n) / Math.log(1024))) : 0;
  return `${(n / 1024 ** unit).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { maximumFractionDigits: 1 })} ${units[unit]}`;
}
export function renderCivitaiSourceProgress(source, { compact = false, showCurrent = !compact } = {}) {
  const p = civitaiSourceProgress(source);
  if (!p || p.status === 'disabled') return '';
  const phase = ({ quick: 'civitaiQuick', hashing: 'civitaiHashing', metadata: 'civitaiMetadata', thumbnail: 'civitaiThumbnail' })[p.phase];
  const facts = ['matched', 'noMatch', 'cached', 'pending'].filter(key => p[key]).map(key => tr({ matched: 'civitaiMatched', noMatch: 'civitaiNoMatch', cached: 'civitaiCached', pending: 'civitaiPending' }[key], { count: count(p[key]) }));
  if (p.failed) facts.push(tr('failed', { count: count(p.failed) }));
  if (p.provisional) facts.push(tr('civitaiProvisional', { count: count(p.provisional) }));
  if (p.previewFailed) facts.push(tr('civitaiPreviewFailed', { count: count(p.previewFailed) }));
  // The quick AutoV1 pass runs over the whole folder before the SHA-256 pass;
  // its own meter shows it moving while models processed still waits.
  const quick = number(p.quickChecked) < number(p.total) && p.quickChecked != null ? meter(tr('civitaiQuickChecked'), p.quickChecked, p.total, { active: isCivitaiSourceRunning(source) && p.phase === 'quick' }) : '';
  const retry = p.retryAt && Number.isFinite(Date.parse(p.retryAt)) ? new Date(p.retryAt).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US') : '';
  const retryWaiting = p.status === 'waiting' && (p.retryAt || p.error) || number(p.retryWaiting) > 0;
  const retryNotice = retryWaiting ? `<div class="asset-progress-retry" role="status">${p.retryWaiting ? `<strong>${esc(tr(p.retryWaiting === 1 ? 'civitaiRetryFolder' : 'civitaiRetryFolders', { count: count(p.retryWaiting) }))}</strong>` : ''}<p>${esc(tr('civitaiRetryHelp'))}</p>${p.error ? `<p class="asset-progress-error">${esc(p.error)}</p>` : ''}${retry ? `<p>${esc(tr('civitaiRetry', { time: retry }))}</p>` : ''}</div>` : `${retry ? `<p class="asset-progress-facts">${esc(tr('civitaiRetry', { time: retry }))}</p>` : ''}${p.error ? `<p class="asset-progress-error">${esc(p.error)}</p>` : ''}`;
  const hash = p.phase === 'hashing' && number(p.bytesTotal) > 0 ? `<div class="asset-progress-stage"><div><span>${esc(tr('civitaiHashing'))}</span><span>${esc(bytes(p.bytesDone))} / ${esc(bytes(p.bytesTotal))}</span></div><progress max="${number(p.bytesTotal)}" value="${Math.min(number(p.bytesDone), number(p.bytesTotal))}" aria-label="${esc(tr('civitaiHashing'))}" aria-valuetext="${esc(bytes(p.bytesDone))} / ${esc(bytes(p.bytesTotal))}"></progress></div>` : '';
  // Remote completed includes failed terminal results; failed is a subset and
  // must not be added to the meter as it is for the local preparation stages.
  return `<section class="asset-progress-civitai ${compact ? 'compact' : ''}" data-civitai-progress-source="${esc(source.id || source.sourceId || '')}" data-civitai-status="${esc(p.status)}" aria-label="${esc(tr('civitai'))}"><div class="asset-progress-source-heading"><strong>${esc(civitaiStatusLabel(p))}</strong>${phase && p.status === 'running' ? `<span>${esc(tr(phase))}</span>` : ''}</div><div class="asset-progress-stages">${meter(tr('civitaiProcessed'), p.completed, p.total, { active: isCivitaiSourceRunning(source) })}${quick}${hash}</div>${facts.length ? `<p class="asset-progress-facts">${facts.map(esc).join(' · ')}</p>` : ''}${showCurrent && p.current ? `<p class="asset-progress-current" title="${esc(p.current)}"><span>${esc(tr('current'))}</span> ${esc(p.current)}</p>` : ''}${retryNotice}</section>`;
}
export function renderSourceProgress(source, options = {}) {
  return renderLocalSourceProgress(source, options) + renderCivitaiSourceProgress(source, options);
}
export function renderAssetProgress(sources, { actions = '', localDismissed = false, dismissLocalAction = '', localHelp = '', remoteDismissed = false, dismissRemoteAction = '' } = {}) {
  const local = renderLocalAssetProgress(sources, { actions, localDismissed, dismissLocalAction, localHelp });
  const contributors = sources.map(source => ({ source, progress: civitaiSourceProgress(source) })).filter(({ progress }) => progress?.enabled && progress.status !== 'disabled');
  const entries = contributors.filter(({ progress }) => ['waiting', 'queued', 'running', 'paused', 'error'].includes(progress.status));
  if (!entries.length) return local;
  const finished = !!finishedCivitaiProgressKey(sources);
  if (finished && remoteDismissed) return local;
  // Completed folders remain in the numerator and denominator while the other
  // enabled folders finish. Otherwise a completed folder would erase its work.
  const progress = contributors.map(entry => entry.progress);
  const status = ['running', 'queued', 'waiting', 'error', 'paused'].find(value => progress.some(p => p.status === value));
  const aggregate = { enabled: true, status, total: progress.some(p => p.total === null) ? null : progress.reduce((n, p) => n + p.total, 0) };
  for (const key of ['completed', 'failed', 'pending', 'matched', 'noMatch', 'cached', 'previewFailed']) aggregate[key] = progress.reduce((n, p) => n + p[key], 0);
  const retrying = progress.filter(p => p.status === 'waiting' && (p.retryAt || p.error));
  aggregate.retryWaiting = retrying.length;
  aggregate.error = [...new Set(entries.map(entry => entry.progress.error).filter(Boolean))].join('\n');
  aggregate.retryAt = retrying.map(p => p.retryAt).filter(value => value && Number.isFinite(Date.parse(value))).sort((a, b) => Date.parse(a) - Date.parse(b))[0];
  const working = progress.filter(p => p.status === 'running');
  if (working.length === 1) for (const key of ['phase', 'current', 'bytesDone', 'bytesTotal']) aggregate[key] = working[0][key];
  const controls = (local ? '' : actions) + (finished ? dismissRemoteAction : '');
  return local + `<section class="asset-progress-banner asset-progress-remote-banner" aria-label="${esc(civitaiStatusLabel(aggregate))}"><div class="asset-progress-heading"><div><strong>${esc(tr('civitai'))}</strong><span>${esc(tr('folders', { count: count(entries.length) }))}</span></div>${controls ? `<div class="asset-progress-actions">${controls}</div>` : ''}</div>${renderCivitaiSourceProgress({ civitaiSync: aggregate }, { compact: true, showCurrent: true })}<p class="asset-progress-help">${esc(tr(finished ? 'civitaiFinishedHelp' : 'civitaiHelp'))}</p></section>`;
}
