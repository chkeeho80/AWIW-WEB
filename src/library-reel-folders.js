// Library › Videos: the folders the videos are read from. It opens over the film, which stays behind slightly out of focus,
// and is plain lines of text: one folder a line, with what can be done with it under its name. The folders are the same ones
// Images and Music read from, so unregistering one here takes it away there too, and the line says so.
import { getLocale } from './i18n.js';
import { sourceProgress } from './asset-progress.js';
import { createFolderPicker } from './folder-picker.js';
import { createAssetRecordRemoval } from './asset-record-remove.js';

const L = (ko, en) => getLocale() === 'ko' ? ko : en;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const WHY = { 'metadata-unsupported': ['만든 정보를 읽을 수 없는 형식', 'no readable details in this format'], 'thumbnail-input-limit': ['파일이 너무 커서 미리보기를 못 만듦', 'too large for a preview'], 'thumbnail-pixel-limit': ['화면이 너무 커서 미리보기를 못 만듦', 'too many pixels for a preview'], 'thumbnail-output-limit': ['미리보기가 너무 커서 저장하지 않음', 'preview too large to keep'], 'file-unavailable': ['파일이나 폴더를 찾을 수 없음', 'file or folder not found'], 'file-changed': ['읽는 중에 파일이 바뀜 · 다시 읽으면 돼요', 'changed while reading · read again'], 'permission-denied': ['파일을 읽을 권한이 없음', 'no permission to read'] };
const why = item => L(...(WHY[item.reasonCode] || { metadata: ['만든 정보를 읽지 못함', 'details could not be read'], thumbnails: ['미리보기를 만들지 못함', 'preview could not be made'], search: ['찾기에 올리지 못함', 'could not be added to finding'] }[item.stage] || ['까닭을 알 수 없음', 'reason unknown']));

// The same folders screen serves the videos and the sounds; only the words and the kind asked for differ.
const WORDS = {
  video: { ok: ['새 영상이 생기면 알아서 올라와요', 'New videos come up on their own'], one: 'video', many: 'videos', other: ['그림·소리', 'pictures or sounds'], also: ['이미지·음악', 'Images and Music'], gone: ['파일이 없어진 영상', 'videos whose files are gone'], none: ['아직 등록한 폴더가 없어요. 영상이 든 폴더를 추가하면 필름에 올라와요.', 'No folders yet. Add a folder of videos and they come up on the film.'], choose: ['영상이 든 폴더 고르기', 'Choose a folder of videos'], reading: ['폴더를 등록했어요 · 영상을 읽는 중이에요', 'Folder registered · reading its videos'], where: ['라이브러리 · 영상', 'Library · Videos'], head: ['영상을 읽어 오는 폴더', 'Folders your videos come from'], lead: ['여기 등록한 폴더의 영상이 필름에 올라와요. 이미지·음악과 같은 폴더 목록을 함께 써요.', 'Videos in these folders come up on the film. Images and Music use the same list of folders.'] },
  audio: { ok: ['새 소리가 생기면 알아서 올라와요', 'New sounds come up on their own'], one: 'sound', many: 'sounds', other: ['그림·영상', 'pictures or videos'], also: ['이미지·영상', 'Images and Videos'], gone: ['파일이 없어진 소리', 'sounds whose files are gone'], none: ['아직 등록한 폴더가 없어요. 음악이나 음성이 든 폴더를 추가하면 물결에 올라와요.', 'No folders yet. Add a folder of music or voices and they come up on the wave.'], choose: ['소리가 든 폴더 고르기', 'Choose a folder of sounds'], reading: ['폴더를 등록했어요 · 소리를 읽는 중이에요', 'Folder registered · reading its sounds'], where: ['라이브러리 · 음악·음성', 'Library · Music & voice'], head: ['소리를 읽어 오는 폴더', 'Folders your sounds come from'], lead: ['여기 등록한 폴더의 음악과 음성이 물결에 올라와요. 이미지·영상과 같은 폴더 목록을 함께 써요.', 'Music and voices in these folders come up on the wave. Images and Videos use the same list of folders.'] }
};

export function createReelFolders({ ask, escapeHtml: esc, toast = () => {}, onChanged = () => {}, media = 'video' }) {
  const w = WORDS[media] || WORDS.video;
  let box = null, state = null, timer = 0;
  const number = value => Number(value || 0).toLocaleString(getLocale() === 'ko' ? 'ko-KR' : 'en-US');
  const picker = createFolderPicker({ inApp: true });
  const removal = createAssetRecordRemoval({ request: ask, escapeHtml: esc, toast, onApplied: () => { if (state) { state.goneAt = 0; state.stale = true; read(); } } });
  const progressOf = source => sourceProgress(source.sharedProgress ? { ...source, progress: source.sharedProgress } : source);
  function stateOf(source) {
    const p = progressOf(source);
    if (source.paused || p?.status === 'paused') return { kind: 'paused', text: L('읽기를 멈춰 뒀어요', 'Reading is paused') };
    if (p?.status === 'running') {
      const text = p.phase === 'discovering' ? L(`파일 찾는 중 · ${number(p.discovered)}개`, `Finding files · ${number(p.discovered)}`) : p.total && p.indexed < p.total ? L(`읽는 중 · ${number(p.indexed)} / ${number(p.total)}`, `Reading · ${number(p.indexed)} / ${number(p.total)}`) : L('미리보기와 찾기를 준비하는 중', 'Preparing previews and finding');
      const stage = p.thumbnails?.total ? p.thumbnails : null, ratio = p.phase === 'discovering' ? 0 : p.total && p.indexed < p.total ? p.indexed / p.total : stage ? (stage.completed + stage.failed + stage.skipped) / stage.total : 0;
      return { kind: 'running', text, ratio: clamp(ratio, 0, 1) };
    }
    if (source.error || p?.status === 'error') return { kind: 'error', text: source.error || p?.error || L('읽지 못했어요', 'Could not be read') };
    if (source.watchError) return { kind: 'error', text: L('새 파일을 지켜보지 못하고 있어요 · ', 'Not watching for new files · ') + source.watchError };
    if (!source.watchEnabled) return { kind: 'quiet', text: L('새 파일을 지켜보지 않음 · 직접 다시 읽어야 해요', 'Not watching for new files · read again by hand') };
    return { kind: 'ok', text: L(...w.ok) };
  }
  function draw() {
    if (!box || !state) return; const list = box.querySelector('.lr-fo-list'), sources = state.sources;
    if (!sources) { list.innerHTML = `<p class="lr-fo-note">${state.error ? esc(state.error) : L('폴더를 읽는 중…', 'Reading folders…')}</p>`; return; }
    box.querySelector('[data-lr-fo="add"]').disabled = !!state.adding;
    const lost = box.querySelector('.lr-fo-gone'); lost.hidden = !state.gone?.length;
    if (state.gone?.length) lost.innerHTML = `<span>${L(`${w.gone[0]} ${number(state.goneTotal)}개의 기록이 남아 있어요. 파일이 돌아오면 다시 이어지고, 돌아오지 않을 거라면 기록을 지워도 돼요.`, `Records remain for ${number(state.goneTotal)} ${w.gone[1]}. If a file returns it is picked up again; if it will not, the records can be removed.`)}</span><button type="button" data-lr-fo="gone">${L('기록 지우기…', 'Remove records…')}</button>`;
    list.innerHTML = sources.map(source => {
      const s = stateOf(source), busy = state.busy.has(source.id), skipped = state.skipped.get(source.id) || [], asking = state.asking === source.id, open = state.open === source.id, other = Math.max(0, (state.every?.get(source.id) || 0) - source.count);
      const tool = (name, label, risky) => `<button type="button" data-lr-fo="${name}" data-id="${esc(source.id)}"${busy ? ' disabled' : ''}${risky ? ' class="is-risky"' : ''}>${label}</button>`;
      return `<article class="lr-fo-row is-${s.kind}">
        <div class="lr-fo-name"><b>${esc(source.name)}</b><em>${source.count || !other ? L(number(source.count) + '개', number(source.count) + ' ' + (source.count === 1 ? w.one : w.many)) : L(`${w.other[0]} ${number(other)}개`, `${number(other)} ${w.other[1]}`)}</em><i>${esc(s.text)}</i></div>
        <small title="${esc(source.path)}">${esc(source.path)}</small>
        ${s.kind === 'running' ? `<u><s style="width:${(s.ratio * 100).toFixed(1)}%"></s></u>` : ''}
        <div class="lr-fo-tools">${asking ? `<p>${L(`등록을 풀까요? ${w.also[0]}에서도 이 폴더가 함께 빠져요. 원본 파일은 그대로 있어요.`, `Unregister this folder? It leaves ${w.also[1]} too. The files stay where they are.`)}</p>${tool('remove-yes', L('등록 풀기', 'Unregister'), true)}${tool('remove-no', L('그만두기', 'Keep'))}`
          : `${s.kind === 'running' ? tool('pause', L('멈추기', 'Pause')) : s.kind === 'paused' ? tool('resume', L('이어서 읽기', 'Resume')) : tool('scan', L('다시 읽기', 'Read again'))}${tool('watch', source.watchEnabled ? L('지켜보기 끄기', 'Stop watching') : L('지켜보기 켜기', 'Watch for new files'))}${skipped.length ? tool('skipped', L(`다 읽지 못한 파일 ${number(skipped.length)}개`, `${number(skipped.length)} not fully read`)) : ''}${s.kind === 'running' ? '' : tool('remove', L('등록 풀기…', 'Unregister…'), true)}`}</div>
        ${open && skipped.length ? `<ul class="lr-fo-skip">${skipped.slice(0, 40).map(item => `<li><b>${esc(item.file || '')}</b><span>${esc(why(item))}</span></li>`).join('')}</ul>` : ''}
      </article>`;
    }).join('') || `<p class="lr-fo-note">${L(...w.none)}</p>`;
  }
  async function read() {
    if (!state) return; clearTimeout(timer); const mine = state;
    try {
      const [sources, every, gone, issues] = await Promise.all([ask('/api/gallery/sources?mediaType=' + media), ask('/api/gallery/sources').catch(() => null), mine.goneAt && Date.now() - mine.goneAt < 15000 ? null : ask('/api/gallery/images?mediaType=' + media + '&availability=missing&limit=200').catch(() => null), mine.issuesAt && Date.now() - mine.issuesAt < 15000 ? null : ask('/api/gallery/preparation/issues?mediaType=' + media + '&offset=0&limit=200').catch(() => null)]);
      if (state !== mine || !box) return;
      if (gone) { mine.goneAt = Date.now(); mine.gone = gone.items || []; mine.goneTotal = gone.total ?? mine.gone.length; }
      if (issues) { mine.issuesAt = Date.now(); mine.skipped = new Map(); for (const item of issues.items || []) { const list = mine.skipped.get(item.sourceId) || []; list.push(item); mine.skipped.set(item.sourceId, list); } }
      if (every) mine.every = new Map((every.items || []).map(item => [item.id, item.count]));
      mine.sources = (sources.items || []).slice().sort((a, b) => b.count - a.count || String(a.name).localeCompare(String(b.name))); mine.error = '';
      const running = mine.sources.some(source => stateOf(source).kind === 'running'), mark = mine.sources.map(source => source.id + ':' + source.count).join('|');
      // What the folders hold changed and nothing is being read any more: the film is laid again.
      if (mine.mark !== undefined && mark !== mine.mark) mine.stale = true; mine.mark = mark;
      if (mine.stale && !running) { mine.stale = false; onChanged(); }
      if (!mine.shown && !running) { state = null; return; }
      if (mine.shown) draw();
      timer = setTimeout(read, running ? 1000 : 5000);
    } catch (error) { if (state !== mine) return; mine.error = error.message; if (mine.shown) draw(); timer = setTimeout(read, 5000); }
  }
  async function add() {
    if (!state || state.adding) return; state.adding = true; draw();
    try {
      const chosen = await picker.choose({ title: L(...w.choose) }), path = typeof chosen === 'string' ? chosen : chosen?.path;
      if (path) {
        const result = await ask('/api/gallery/sources/batch', 'POST', { paths: [path] }), item = result.items?.[0];
        if (item?.status === 'error') throw new Error(item.error?.message || item.error || L('폴더를 등록하지 못했어요', 'The folder could not be registered'));
        if (state) state.stale = true; toast(item?.scanStarted === false ? L('등록했지만 읽기를 시작하지 못했어요 · 다시 읽기를 눌러 주세요', 'Registered, but reading did not start · press Read again') : L(...w.reading), { kind: 'success' });
      }
    } catch (error) { toast(error.message, { kind: 'error' }); }
    if (state) { state.adding = false; read(); }
  }
  async function run(name, id) {
    if (!state) return;
    if (name === 'close') return void close(); if (name === 'add') return add();
    if (name === 'gone') return removal.open((state.gone || []).map(item => ({ id: item.id, file: item.file, name: item.file, path: item.path || item.relativePath || item.folder || '', availability: 'missing' })));
    const source = state.sources?.find(item => item.id === id); if (!source) return;
    if (name === 'skipped') { state.open = state.open === id ? '' : id; return draw(); }
    if (name === 'remove') { state.asking = id; return draw(); }
    if (name === 'remove-no') { state.asking = ''; return draw(); }
    state.busy.add(id); draw();
    try {
      if (name === 'remove-yes') { await ask('/api/gallery/sources/' + encodeURIComponent(id), 'DELETE', {}); state.asking = ''; state.stale = true; }
      else if (name === 'watch') await ask(`/api/gallery/sources/${encodeURIComponent(id)}/watch`, 'POST', { enabled: !source.watchEnabled });
      else { await ask(`/api/gallery/sources/${encodeURIComponent(id)}/${name === 'pause' ? 'pause' : name === 'resume' ? 'resume' : 'scan'}`, 'POST', {}); if (name !== 'pause') state.issuesAt = 0; }
    } catch (error) { toast(error.message, { kind: 'error' }); }
    if (state) { state.busy.delete(id); read(); }
  }
  function open(element) {
    box = element; state = Object.assign(state || { busy: new Set(), skipped: new Map(), open: '', asking: '' }, { shown: true });
    box.innerHTML = `<div class="lr-fo-in"><header><small>${L(...w.where)}</small><h2>${L(...w.head)}</h2><p>${L(...w.lead)}</p></header>
      <div class="lr-fo-list"></div><p class="lr-fo-gone" hidden></p>
      <footer><button type="button" class="lr-fo-add" data-lr-fo="add">+ ${L('폴더 추가', 'Add a folder')}</button></footer></div>
      <button type="button" class="lr-big-close" data-lr-fo="close" aria-label="${L('닫기', 'Close')}">✕</button>`;
    box.classList.add('is-on'); draw(); read();
  }
  function close() { if (!state?.shown) return false; state.shown = false; state.asking = ''; state.open = ''; box?.classList.remove('is-on'); return true; }
  function click(event) {
    if (!state?.shown || !box?.contains(event.target)) return false;
    const b = event.target.closest('[data-lr-fo]'); if (b) run(b.dataset.lrFo, b.dataset.id); else if (event.target === box) close(); return true;
  }
  function unmount() { clearTimeout(timer); picker.cancel(); state = null; box = null; }
  return { open, close, click, unmount, isOpen: () => !!state?.shown };
}
