import { getLocale } from './i18n.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
const fold = value => String(value || '').normalize('NFKC').toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ');
const usernameOf = value => {
  const name = typeof value === 'string' ? value.normalize('NFKC').trim().replace(/^@/, '') : '';
  return name && name.length <= 96 && !/\s|[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(name) && !['.', '..'].includes(name) ? name : '';
};

export function renderCivitaiCreatorActions({ username = '', imageId = null, creatorLabel = '', actionAttribute = 'data-c-action="creator-feed"' } = {}) {
  const name = usernameOf(username), id = Number(imageId);
  const imageLink = Number.isSafeInteger(id) && id > 0 && typeof imageId !== 'boolean' ? `https://civitai.com/images/${id}` : '';
  if (!name && !imageLink) return '';
  return `<section class="civitai-creator-actions" aria-label="${tr('Creator and Civitai links', '제작자 및 Civitai 링크')}">${name ? `<div class="civitai-creator-name">${creatorLabel ? `<small>${esc(creatorLabel)}</small>` : ''}<strong>@${esc(name)}</strong></div>` : ''}<div class="civitai-creator-buttons">${name ? `<button type="button" class="button" ${actionAttribute} data-creator-username="${esc(name)}">+ ${tr('Add to feed', '피드에 추가')}</button>` : ''}${imageLink ? `<a class="button" href="${imageLink}" target="_blank" rel="noopener noreferrer">${tr('Civitai image', 'Civitai 이미지')} <span aria-hidden="true">↗</span></a>` : ''}${name ? `<a class="button" href="https://civitai.com/user/${esc(encodeURIComponent(name))}" target="_blank" rel="noopener noreferrer">${tr('Creator page', '제작자 페이지')} <span aria-hidden="true">↗</span></a>` : ''}</div></section>`;
}

// This dialog owns its DOM so an image's background metadata update cannot
// recreate it or lose the selected feed while it is open.
export function createCreatorFeedPicker({ toast = () => {}, onSaved = () => {} } = {}) {
  let dialog = null, trigger = null, request = null, generation = 0;
  let state;
  function close() {
    generation++; request?.abort(); request = null;
    dialog?.close(); dialog?.remove(); dialog = null;
    if (trigger?.isConnected) trigger.focus?.({ preventScroll: true });
    trigger = null;
  }
  async function api(path, body) {
    const response = await fetch('/api/civitai/curate/' + path, { method: body ? 'POST' : 'GET', signal: request.signal, headers: body ? { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' } : { Accept: 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || tr('Could not save the creator.', '제작자를 저장하지 못했습니다.'));
    return data;
  }
  function feedRow(feed) {
    const creators = feed.rules?.creators || [], included = creators.some(item => fold(item.username) === fold(state.username));
    const hint = included ? tr('Already added', '이미 추가됨') : tr(`${creators.length} creators`, `제작자 ${creators.length}명`);
    return `<button type="button" class="creator-feed-row" data-feed-add="${esc(feed.id)}" ${state.busy || included ? 'disabled' : ''}><span>${feed.favorite ? '<span class="creator-feed-star" aria-label="' + tr('Favorite', '즐겨찾기') + '">★</span> ' : ''}<strong>${esc(feed.name)}</strong><small>${esc(hint)}</small></span><span aria-hidden="true">${included ? '✓' : '+'}</span></button>`;
  }
  function paint() {
    if (!dialog) return;
    const scroll = dialog.querySelector('.creator-feed-list')?.scrollTop || 0;
    dialog.innerHTML = `<header><div><h2 id="creator-feed-title">${tr('Add creator to feed', '제작자를 피드에 추가')}</h2><p>@${esc(state.username)}</p></div><button class="button" type="button" data-feed-close ${state.busy && !state.loading ? 'disabled' : ''}>${tr('Close', '닫기')}</button></header><div class="creator-feed-body"><p class="muted small">${tr('Choose a saved feed. Its other filters stay in effect. This is saved locally in AWIW.', '저장된 피드를 선택하세요. 기존의 다른 필터는 그대로 적용되며, AWIW에 로컬로 저장됩니다.')}</p>${state.error ? `<p class="notice warning" role="alert">${esc(state.error)}</p>${state.loadFailed ? `<button class="button" type="button" data-feed-retry>${tr('Retry', '다시 시도')}</button>` : ''}` : ''}${state.loading ? `<p role="status">${tr('Loading saved feeds…', '저장된 피드를 불러오는 중…')}</p>` : `<div class="creator-feed-list">${[...state.feeds].sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite))).map(feedRow).join('') || `<p class="muted">${tr('No saved feeds yet. Create one for this creator below.', '저장된 피드가 없습니다. 아래에서 이 제작자의 피드를 만드세요.')}</p>`}</div>`}${state.busy && !state.loading ? `<p role="status">${tr('Saving…', '저장 중…')}</p>` : ''}</div><footer>${state.creating ? `<form data-feed-create><label><span>${tr('New feed name', '새 피드 이름')}</span><input name="name" maxlength="160" value="${esc(state.name)}" required ${state.busy ? 'disabled' : ''}></label><button class="button primary" ${state.busy || state.loading ? 'disabled' : ''}>${tr('Create & add', '만들고 추가')}</button></form><p class="muted small">${tr('Only this creator · newest first · all time. You can adjust filters in Curate.', '이 제작자만 · 최신순 · 전체 기간. 필터는 큐레이트에서 변경할 수 있습니다.')}</p>` : `<button class="button" type="button" data-feed-new ${state.busy || state.feeds.length >= 100 ? 'disabled' : ''}>+ ${tr('New feed for this creator', '이 제작자의 새 피드')}</button>`}</footer>`;
    const list = dialog.querySelector('.creator-feed-list'); if (list) list.scrollTop = scroll;
  }
  async function load() {
    const token = generation; state.loading = true; state.busy = true; state.error = ''; state.loadFailed = false; paint();
    try { const data = await api('feeds'); if (token !== generation) return; state.feeds = data.items || []; }
    catch (error) { if (token === generation && error.name !== 'AbortError') { state.error = error.message; state.loadFailed = true; } }
    finally { if (token === generation) { state.loading = false; state.busy = false; paint(); } }
  }
  async function save(id, name) {
    if (state.busy) return;
    const token = generation; state.busy = true; state.error = ''; paint();
    try {
      const result = id ? await api(`feeds/${encodeURIComponent(id)}/creators`, { username: state.username }) : { feed: await api('feeds', { name, rules: { creators: [{ username: state.username }], sort: 'Newest', period: 'AllTime' } }), added: true };
      if (token !== generation) return;
      close(); onSaved(result.feed, result.added);
      toast(result.added ? tr(`Creator saved to “${result.feed.name}”.`, `“${result.feed.name}” 피드에 제작자를 저장했습니다.`) : tr('This creator is already in that feed.', '이미 이 피드에 등록된 제작자입니다.'));
    } catch (error) {
      if (token !== generation || error.name === 'AbortError') return;
      state.error = error.message; state.busy = false; paint();
    }
  }
  function open(username, source) {
    const name = usernameOf(username); if (!name) return;
    close(); trigger = source || globalThis.document?.activeElement; request = new AbortController();
    state = { username: name, feeds: [], name: '@' + name, loading: true, busy: false, error: '', creating: false, loadFailed: false };
    dialog = document.createElement('dialog'); dialog.className = 'creator-feed-dialog'; dialog.setAttribute('aria-labelledby', 'creator-feed-title');
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (!state.busy || state.loading) close(); });
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-feed-close]') && (!state.busy || state.loading)) { close(); return; }
      if (state.busy) return;
      const row = event.target.closest('[data-feed-add]'); if (row && !row.disabled) { void save(row.dataset.feedAdd); return; }
      if (event.target.closest('[data-feed-retry]')) { void load(); return; }
      if (event.target.closest('[data-feed-new]')) { state.creating = true; paint(); dialog.querySelector('input[name="name"]')?.focus(); }
    });
    dialog.addEventListener('input', event => { if (event.target.name === 'name') state.name = event.target.value; });
    dialog.addEventListener('submit', event => { event.preventDefault(); if (!event.target.matches('[data-feed-create]')) return; const name = state.name.trim(); if (name) void save(null, name); });
    document.body.append(dialog); paint(); dialog.showModal(); void load();
  }
  return { open, close, destroy: close, isOpen: () => Boolean(dialog) };
}
