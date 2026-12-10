// Library › Videos: choosing what the film shows. It opens from the title at the top left as plain lines over the film:
// everything, favourites, videos whose file is gone, one folder, one collection, and the order and file type.
// Choosing a line lays the film again with only those videos. Collections are made and removed here.
import { getLocale } from './i18n.js';

const L = (ko, en) => getLocale() === 'ko' ? ko : en;
const FORMATS = { video: ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'], audio: ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'opus'] };
// The same choosing screen serves the videos and the sounds; only the words and the kind asked for differ.
const WORDS = {
  video: { all: ['전체 영상', 'All videos'], missing: ['파일이 없어진 영상', 'Files gone'], none: ['아직 컬렉션이 없어요. 영상을 모아 두는 이름표예요.', 'No collections yet. A collection is a name to gather videos under.'], stay: ['안에 든 영상은 그대로 있어요.', 'Its videos stay.'], where: ['라이브러리 · 영상', 'Library · Videos'] },
  audio: { all: ['전체 소리', 'All sounds'], missing: ['파일이 없어진 소리', 'Files gone'], none: ['아직 컬렉션이 없어요. 소리를 모아 두는 이름표예요.', 'No collections yet. A collection is a name to gather sounds under.'], stay: ['안에 든 소리는 그대로 있어요.', 'Its sounds stay.'], where: ['라이브러리 · 음악·음성', 'Library · Music & voice'] }
};
export const pickAll = () => ({ view: 'all', sourceId: '', folder: '', collectionId: '', label: '', sort: 'recent', format: '' });
export const pickQuery = p => ({ ...(p.view === 'favorite' ? { favorite: 'true' } : {}), ...(p.view === 'missing' ? { availability: 'missing' } : {}), ...(p.view === 'folder' ? { sourceId: p.sourceId, ...(p.folder ? { folder: p.folder } : {}) } : {}), ...(p.view === 'collection' ? { collectionId: p.collectionId } : {}), ...(p.sort !== 'recent' ? { sort: p.sort } : {}), ...(p.format ? { format: p.format } : {}) });
export const pickNarrow = p => p.view !== 'all' || !!p.format;
// What the title says while something is chosen.
export const pickLabel = (p, media = 'video') => [p.view === 'favorite' ? L('즐겨찾기', 'Favourites') : p.view === 'missing' ? L(...(WORDS[media] || WORDS.video).missing) : p.label, p.format ? p.format.toUpperCase() : '', p.sort === 'oldest' ? L('오래된 것부터', 'oldest first') : ''].filter(Boolean).join(' · ');

export function createReelPick({ ask, escapeHtml: esc, toast = () => {}, onPick = () => {}, media = 'video' }) {
  const w = WORDS[media] || WORDS.video, formats = FORMATS[media] || FORMATS.video;
  let box = null, on = false, pick = pickAll(), data = null, asking = '', making = false, busy = false, seq = 0;
  const number = value => Number(value || 0).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US');
  const count = n => `<em>${number(n)}</em>`;
  function draw() {
    if (!box) return; const cols = box.querySelector('.lr-pk-cols');
    if (!data) { cols.innerHTML = `<p class="lr-fo-note">${L('읽는 중…', 'Reading…')}</p>`; return; }
    const line = (attrs, now, text, n, off) => `<button type="button" class="lr-pk${now ? ' is-now' : ''}" ${attrs}${off ? ' disabled' : ''}><span>${text}</span>${n === undefined ? '' : count(n)}</button>`;
    const twice = new Set(); { const seen = new Set(); for (const f of data.folders) { if (seen.has(f.name)) twice.add(f.name); seen.add(f.name); } }
    cols.innerHTML = `<section><h4>${L('보기', 'Show')}</h4>
        ${line('data-lr-pk="all"', pick.view === 'all', L(...w.all), data.total)}
        ${line('data-lr-pk="favorite"', pick.view === 'favorite', L('즐겨찾기', 'Favourites'), data.favorite, !data.favorite && pick.view !== 'favorite')}
        ${data.missing || pick.view === 'missing' ? line('data-lr-pk="missing"', pick.view === 'missing', L(...w.missing), data.missing) : ''}</section>
      <section><h4>${L('폴더', 'Folder')}</h4><div class="lr-pk-scroll">${data.folders.map((f, i) => line(`data-lr-pk="folder" data-i="${i}"`, pick.view === 'folder' && pick.sourceId === f.sourceId && pick.folder === f.folder, esc(f.name) + (twice.has(f.name) ? `<small>${esc(f.source)}</small>` : ''), f.count)).join('') || `<p class="lr-pk-none">${L('등록한 폴더가 없어요', 'No folders yet')}</p>`}</div></section>
      <section><h4>${L('컬렉션', 'Collection')}</h4><div class="lr-pk-scroll">${data.collections.map(c => asking === c.id
        ? `<div class="lr-pk-ask"><p>${L(`'${esc(c.name)}' 컬렉션을 지울까요? ${w.stay[0]}`, `Remove the collection '${esc(c.name)}'? ${w.stay[1]}`)}</p><button type="button" class="is-risky" data-lr-pk="drop-yes" data-id="${esc(c.id)}"${busy ? ' disabled' : ''}>${L('지우기', 'Remove')}</button><button type="button" data-lr-pk="drop-no">${L('그만두기', 'Keep')}</button></div>`
        : `<div class="lr-pk-row">${line(`data-lr-pk="collection" data-id="${esc(c.id)}"`, pick.view === 'collection' && pick.collectionId === c.id, esc(c.name), c.count)}<button type="button" class="lr-pk-drop" data-lr-pk="drop" data-id="${esc(c.id)}" aria-label="${L('컬렉션 지우기', 'Remove collection')}">${L('지우기', 'Remove')}</button></div>`).join('') || `<p class="lr-pk-none">${L(...w.none)}</p>`}</div>
        ${making ? `<form class="lr-pk-new" data-lr-pk-form><input name="name" maxlength="80" autocomplete="off" placeholder="${L('컬렉션 이름', 'Collection name')}"><button type="submit"${busy ? ' disabled' : ''}>${L('만들기', 'Create')}</button></form>` : `<button type="button" class="lr-pk-add" data-lr-pk="new">+ ${L('새 컬렉션', 'New collection')}</button>`}</section>
      <section><h4>${L('순서', 'Order')}</h4>
        ${line('data-lr-pk="sort" data-v="recent"', pick.sort === 'recent', L('최신부터', 'Newest first'))}${line('data-lr-pk="sort" data-v="oldest"', pick.sort === 'oldest', L('오래된 것부터', 'Oldest first'))}
        <h4 class="is-next">${L('파일 형식', 'File type')}</h4><div class="lr-pk-words">${['', ...formats].map(f => `<button type="button" class="${pick.format === f ? 'is-now' : ''}" data-lr-pk="format" data-v="${f}">${f ? f.toUpperCase() : L('전체', 'All')}</button>`).join('')}</div></section>`;
    if (making) cols.querySelector('.lr-pk-new input')?.focus();
  }
  async function read() {
    const mine = ++seq, total = q => ask('/api/gallery/images?mediaType=' + media + '&limit=1' + q);
    try {
      const [all, favorite, missing, collections, sources] = await Promise.all([total(''), total('&favorite=true'), total('&availability=missing'), ask('/api/gallery/collections?mediaType=' + media), ask('/api/gallery/sources?mediaType=' + media)]);
      if (mine !== seq || !box) return; const names = new Map((sources.items || []).map(s => [s.id, s.name])), tops = new Map();
      // One line per first-level folder inside a registered folder; videos lying directly in it go under the folder's own name.
      for (const f of all.folders || []) { const top = String(f.folder || '').split(/[\\/]/)[0], key = f.sourceId + '|' + top, at = tops.get(key) || { sourceId: f.sourceId, folder: top, name: top || names.get(f.sourceId) || '', source: names.get(f.sourceId) || '', count: 0 }; at.count += Number(f.count || 0); tops.set(key, at); }
      data = { total: all.total, favorite: favorite.total, missing: missing.total, collections: collections.items || [], folders: [...tops.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)) }; draw();
    } catch (error) { if (mine === seq && box) box.querySelector('.lr-pk-cols').innerHTML = `<p class="lr-fo-note">${esc(error.message)}</p>`; }
  }
  const choose = next => { pick = next; close(); onPick(pick); };
  async function run(name, b) {
    if (name === 'close') return void close();
    if (name === 'all') return choose({ ...pick, view: 'all', sourceId: '', folder: '', collectionId: '', label: '' });
    if (name === 'favorite' || name === 'missing') return choose({ ...pick, view: name, sourceId: '', folder: '', collectionId: '', label: '' });
    if (name === 'folder') { const f = data?.folders[Number(b.dataset.i)]; return f && choose({ ...pick, view: 'folder', sourceId: f.sourceId, folder: f.folder, collectionId: '', label: f.name }); }
    if (name === 'collection') { const c = data?.collections.find(x => x.id === b.dataset.id); return c && choose({ ...pick, view: 'collection', sourceId: '', folder: '', collectionId: c.id, label: c.name }); }
    if (name === 'sort') return choose({ ...pick, sort: b.dataset.v });
    if (name === 'format') return choose({ ...pick, format: b.dataset.v });
    if (name === 'new') { making = true; return draw(); }
    if (name === 'drop') { asking = b.dataset.id; return draw(); }
    if (name === 'drop-no') { asking = ''; return draw(); }
    if (name === 'drop-yes' && !busy) {
      busy = true; draw(); const id = b.dataset.id;
      try { await ask('/api/gallery/collections/' + encodeURIComponent(id), 'DELETE', {}); asking = ''; if (pick.view === 'collection' && pick.collectionId === id) { pick = { ...pick, view: 'all', collectionId: '', label: '' }; onPick(pick); } }
      catch (error) { toast(L('지우지 못했어요: ', 'Could not remove it: ') + error.message, { kind: 'error' }); }
      busy = false; if (on) read();
    }
  }
  async function submit(event) {
    const form = event.target.closest?.('[data-lr-pk-form]'); if (!form || !on) return false; event.preventDefault();
    const name = String(new FormData(form).get('name') || '').trim(); if (!name || busy) return true; busy = true;
    try { await ask('/api/gallery/collections', 'POST', { name }); making = false; toast(L('컬렉션을 만들었어요', 'Collection created'), { kind: 'success' }); }
    catch (error) { toast(L('만들지 못했어요: ', 'Could not create it: ') + error.message, { kind: 'error' }); }
    busy = false; if (on) read(); return true;
  }
  function open(element, current) {
    box = element; on = true; pick = current; asking = ''; making = false;
    box.innerHTML = `<div class="lr-pk-in"><header><small>${L(...w.where)}</small><h2>${L('무엇을 볼까요', 'What to show')}</h2></header><div class="lr-pk-cols"></div></div>
      <button type="button" class="lr-big-close" data-lr-pk="close" aria-label="${L('닫기', 'Close')}">✕</button>`;
    box.classList.add('is-on'); draw(); read();
  }
  function close() { if (!on) return false; on = false; ++seq; box?.classList.remove('is-on'); return true; }
  // Escape first puts away what is half done, then closes.
  function escape() { if (!on) return false; if (making || asking) { making = false; asking = ''; draw(); return true; } return close(); }
  function click(event) {
    if (!on || !box?.contains(event.target)) return false;
    const b = event.target.closest('[data-lr-pk]'); if (b) run(b.dataset.lrPk, b); else if (event.target === box) close(); return true;
  }
  function unmount() { ++seq; on = false; box = null; data = null; }
  return { open, close, escape, click, submit, unmount, reset: () => choose(pickAll()), isOpen: () => on };
}
