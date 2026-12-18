// Settings › Storage: what AWIW's own leftovers take, what goes by itself (previews over their cap, logs past 90 days,
// cleanup-trash batches past 30 days) and what moves only when asked (working copies no record names).
import { enKo as tr } from '../shared/i18n.js';
import { appRequest } from '../shared/app-request.js';
import { escapeHtml as esc } from './html-escape.js';

const size = bytes => !bytes ? '0' : bytes >= 1e9 ? (bytes / 1e9).toFixed(2) + ' GB' : bytes >= 1e6 ? (bytes / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1e3)) + ' KB';
const count = value => Number(value || 0).toLocaleString();
const when = iso => { const date = new Date(iso); return Number.isNaN(date.getTime()) ? '' : date.toLocaleString([], { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }); };
const name = item => tr(item.labelEn, item.labelKo);
const amount = (files, bytes) => files ? `${count(files)} · ${size(bytes)}` : tr('None', '없음');
const REASONS = { ownerless: ['Ownerless copies', '주인 없는 사본'], 'deleted-video-work': ['Copies of a deleted video work', '삭제한 영상 작품의 사본'], 'deleted-canvas': ['Copies of a deleted canvas', '삭제한 캔버스의 사본'] };
const reasonOf = reason => REASONS[reason] ? tr(...REASONS[reason]) : /^deleted-/.test(reason) ? tr('Copies of a deleted work', '삭제한 작업의 사본') : reason;

export function openStorageCleanup(host, { toast = () => {} } = {}) {
  const win = host.ownerDocument.defaultView, stop = new win.AbortController(); let data = null, failed = '', poll = 0, busy = '';
  const row = (label, body, note = '') => `<div class="sgp-row"><span class="sgp-k">${esc(label)}</span><div class="sgp-v">${body}${note ? `<small>${esc(note)}</small>` : ''}</div></div>`;
  const button = (action, label, extra = '', danger = false) => `<button type="button" class="sgp-act${danger ? ' is-danger' : ''}" data-sc="${action}" ${extra}${busy || data?.task ? ' disabled' : ''}>${esc(label)}</button>`;
  const call = (path, body) => appRequest('/api/storage-cleanup' + path, { body, signal: stop.signal, fallback: tr('The cleanup step did not finish.', '정리 단계를 마치지 못했습니다.') });
  function paint() {
    if (!data) { host.innerHTML = `<div class="sgp sgp-long">${head()}<p class="sgp-say">${esc(failed || tr('Measuring…', '재는 중…'))}</p></div>`; return; }
    const auto = data.lastAuto, freed = auto ? auto.caches.reduce((total, item) => total + item.removedBytes, 0) + auto.logs.reduce((total, item) => total + item.removedBytes, 0) + (auto.trash?.deletedBytes || 0) : 0;
    const task = data.task, progress = task?.progress ? ` ${task.progress.done}/${task.progress.total}` : '';
    const found = data.found, byStore = new Map((found?.stores || []).map(item => [item.key, item]));
    host.innerHTML = `<div class="sgp sgp-long">${head()}
      <p class="sgp-say">${tr('AWIW keeps working copies, previews and logs in its data folder. <b>Previews over their cap and logs older than 90 days go by themselves</b>, at start and once a day, never while something is being made. <b>Working copies no record names move only when you ask</b>, into a cleanup trash kept 30 days.', 'AWIW는 작업 사본·미리보기·기록을 앱 데이터 폴더에 둡니다. <b>상한을 넘은 미리보기와 90일 지난 기록은 저절로 정리됩니다</b>(켤 때와 하루 한 번, 무언가를 만드는 중에는 미룸). <b>어디에서도 쓰지 않는 작업 사본은 요청할 때만</b> 정리 휴지통으로 옮기고 30일 동안 둡니다.')}</p>
      ${task ? `<p class="sgp-note" role="status">${esc(({ find: tr('Looking through every record…', '모든 기록을 훑는 중…'), move: tr('Moving to the cleanup trash…', '정리 휴지통으로 옮기는 중…'), restore: tr('Putting back…', '되돌리는 중…'), empty: tr('Deleting…', '지우는 중…'), auto: tr('Automatic cleanup running…', '자동 정리 중…'), release: tr('Moving the copies of a deleted work…', '삭제한 작업의 사본을 옮기는 중…') })[task.kind] || task.kind)}${esc(progress)}</p>` : ''}
      ${data.failure ? `<p class="sgp-warn" role="alert">${esc(data.failure.message)}</p>` : ''}
      <p class="sgp-group">${esc(tr('By themselves', '저절로'))}</p>
      ${data.caches.map(cache => row(name(cache), `${esc(size(cache.bytes))} <span class="sgp-dim">${esc(tr(`of ${size(cache.capBytes)} cap`, `상한 ${size(cache.capBytes)}`))}</span>`, tr('Over the cap, the least recently seen go first; seen again, they are fetched again.', '넘으면 가장 오래 안 본 것부터 지웁니다. 다시 보면 다시 받아집니다.'))).join('')}
      ${data.logs.map(log => row(name(log), esc(amount(log.files, log.bytes)), tr(`Older than ${data.keepDays.logs} days go.`, `${data.keepDays.logs}일 지난 것을 지웁니다.`))).join('')}
      ${row(tr('Last automatic cleanup', '마지막 자동 정리'), auto ? `${esc(when(auto.at))} · ${esc(freed ? tr(`${size(freed)} freed`, `${size(freed)} 비움`) : tr('nothing to clear', '비울 것 없음'))}` : esc(tr('Not yet', '아직 없음')), auto?.errors?.length ? auto.errors.join(' · ') : '')}
      <p class="sgp-group">${esc(tr('Working copies', '작업 사본'))}</p>
      ${data.copies.map(store => { const hit = byStore.get(store.key); return row(name(store), `${esc(amount(store.files, store.bytes))}${hit && store.files ? ` <span class="${hit.count ? 'sgp-good' : 'sgp-dim'}">· ${esc(hit.error ? tr('could not be read; nothing moves', '읽지 못해 옮기지 않음') : tr(`ownerless ${count(hit.count)} · ${size(hit.bytes)}`, `주인 없음 ${count(hit.count)}개 · ${size(hit.bytes)}`))}</span>` : ''}`,
        hit?.recent ? tr(`${count(hit.recent)} newer than ${data.keepDays.copiesOlderThan} days stay (${size(hit.recentBytes)}).`, `${data.keepDays.copiesOlderThan}일 안 된 ${count(hit.recent)}개(${size(hit.recentBytes)})는 남깁니다.`) : ''); }).join('')}
      ${row(tr('Ownerless copies', '주인 없는 사본'), `<div class="sgp-line">${button('find', tr('Find', '찾기'))}${found?.count ? button('move', tr(`Move ${count(found.count)} (${size(found.bytes)}) to the cleanup trash`, `${count(found.count)}개(${size(found.bytes)}) 휴지통으로 옮기기`)) : ''}</div>`,
        found ? (found.count ? tr(`Found ${when(found.at)}. Before moving AWIW looks again and moves only what is still ownerless.`, `${when(found.at)}에 찾았습니다. 옮기기 직전에 다시 확인해 아직 주인 없는 것만 옮깁니다.`) : tr('Nothing ownerless older than 7 days.', '7일 지난 주인 없는 사본이 없습니다.'))
          : tr(`A copy counts as ownerless when no work, project, canvas, job record, deleted-work archive or library item names it and it is older than ${data.keepDays.copiesOlderThan} days. Finding takes about a minute.`, `작품·프로젝트·캔버스·작업 기록·삭제된 작품 보관본·라이브러리 어디에서도 가리키지 않고 ${data.keepDays.copiesOlderThan}일이 지난 사본입니다. 찾는 데 1분쯤 걸립니다.`))}
      <p class="sgp-group">${esc(tr('Cleanup trash', '정리 휴지통'))}</p>
      ${data.trash.batches.length ? data.trash.batches.map(batch => row(when(batch.createdAt), `<div class="sgp-line"><span>${esc(reasonOf(batch.reason))} · ${esc(count(batch.items))} · ${esc(size(batch.bytes))}</span>${button('restore', tr('Put back', '되돌리기'), `data-batch="${esc(batch.id)}"`)}${button('empty', tr('Delete now', '지금 비우기'), `data-batch="${esc(batch.id)}"`, true)}</div>`,
        tr(`Deleted for good on ${when(batch.deleteAfter)}.`, `${when(batch.deleteAfter)}에 완전히 지워집니다.`))).join('')
        + (data.trash.batches.length > 1 ? row(tr('All batches', '전체'), button('empty-all', tr(`Delete all now (${size(data.trash.bytes)})`, `모두 지금 비우기 (${size(data.trash.bytes)})`), '', true)) : '')
        : row(tr('Batches', '묶음'), esc(tr('Empty', '비어 있음')))}
    </div>`;
  }
  const head = () => `<p class="sgp-group">${esc(tr('AWIW itself', 'AWIW 자체'))}</p><h2 class="sgp-title" data-sg-anchor>${esc(tr('Storage', '저장 공간'))}</h2>`;
  async function load() {
    try { data = await call(''); failed = ''; } catch (error) { if (stop.signal.aborted) return; failed = error.message; toast(error.message, { kind: 'error' }); }
    if (stop.signal.aborted) return; paint(); clearTimeout(poll); if (data?.task) poll = win.setTimeout(load, 1500);
  }
  async function act(action, batch) {
    if (action === 'empty' && !win.confirm(tr('Delete this batch of the cleanup trash for good? It cannot be put back.', '정리 휴지통의 이 묶음을 완전히 지울까요? 되돌릴 수 없습니다.'))) return;
    if (action === 'empty-all' && !win.confirm(tr('Delete everything in the cleanup trash for good? It cannot be put back.', '정리 휴지통을 모두 완전히 지울까요? 되돌릴 수 없습니다.'))) return;
    busy = action; paint();
    try {
      const result = action === 'find' ? await call('/find', {}) : action === 'move' ? await call('/move', { findId: data.found.findId })
        : action === 'restore' ? await call('/restore', { batchId: batch }) : await call('/empty', action === 'empty-all' ? { all: true, confirm: true } : { batchId: batch, confirm: true });
      if (result.moved !== undefined) toast(tr(`Moved ${count(result.moved)} copies (${size(result.movedBytes)}).`, `사본 ${count(result.moved)}개(${size(result.movedBytes)})를 옮겼습니다.`));
      if (result.restored !== undefined) toast(tr(`Put back ${count(result.restored)} copies.`, `사본 ${count(result.restored)}개를 되돌렸습니다.`));
      if (result.deleted !== undefined) toast(tr(`Deleted ${size(result.deletedBytes)} for good.`, `${size(result.deletedBytes)}를 완전히 지웠습니다.`));
    } catch (error) { if (!stop.signal.aborted) toast(error.message, { kind: 'error' }); }
    busy = ''; await load();
  }
  host.addEventListener('click', event => { const target = event.target.closest('[data-sc]'); if (!target || target.disabled) return; void act(target.dataset.sc, target.dataset.batch); }, { signal: stop.signal });
  paint(); void load();
  return () => { stop.abort(); clearTimeout(poll); };
}
