// Library › Characters as a stage. One dark room holds one person at their real height. A strip of faces picks who;
// when the strip rests, that person walks out of the dark (a see-through walk video, if they have one) or rises out of
// it as a still. A click brings them near, and from far away the whole cast stands in rows. The people are the cut-outs Create › Character already keeps, so both screens are one room.
import { enKo } from '../shared/i18n.js';
import { createCharacterStudioApi } from './character-studio-api.js';
import { createCharacterDeletionDialog } from './character-delete-dialog.js';
import { createAssetDelete } from './asset-delete.js';
import { appRequestInit } from '../shared/app-request.js';
import { renderLibraryTitle } from './library-title.js';

const BASE = 1000; // every picture is laid out 1000px tall and scaled, so one transform moves a person
const VIEWS = ['fullbody', 'front', 'portrait', 'fullbodyBack'];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), lerp = (a, b, t) => a + (b - a) * t;
const WORDS = {
  heritage: { korean: ['Korean', '한국인'], eastAsian: ['East Asian', '동아시아인'], southAsian: ['South Asian', '남아시아인'], black: ['Black', '흑인'], white: ['White', '백인'], latino: ['Latino', '라틴계'], middleEastern: ['Middle Eastern', '중동계'] },
  body: { athletic: ['athletic', '탄탄한 체형'], slim: ['slim', '마른 체형'], muscular: ['muscular', '근육질'], average: ['average build', '보통 체형'], lean: ['lean', '슬림한 체형'], stocky: ['stocky', '다부진 체형'] },
  view: { fullbody: ['Full body', '전신'], front: ['Upper body', '상반신'], portrait: ['Face', '얼굴'], fullbodyBack: ['Back', '뒤'] },
};

export function createLibraryLineup({ escapeHtml: esc, toast = () => {}, fetcher = (...args) => fetch(...args) } = {}) {
  const L = enKo, word = (group, key) => WORDS[group][key] ? L(...WORDS[group][key]) : '';
  const api = createCharacterStudioApi({ fetcher });
  let root = null, off = null, raf = 0, token = 0, cast = [], figs = [], trash = false, mode = 'line', audio = null, shown = -1, asking = '', wantId = '', wantAsset = '';
  let W = 0, H = 0, k = 1, pos = 0, target = 0, far = 0, farTo = 0, near = 0, nearTo = 0, last = 0, drag = null, wheelAt = 0, chips = [], on = -1, lit = 0, restAt = 0, walkMaking = new Map(), walkTimer = 0, walkSetup = null, setupTimer = 0, setupFor = '';
  const WALK_RATE = 1.5;
  const boxes = new Map(), $ = name => root?.querySelector(`[data-lu="${name}"]`);
  // Pictures a finished deletion kept (another saved work uses them): deleting them empties the trash spot.
  const keptDelete = createAssetDelete({ escapeHtml: esc, toast, onApplied: () => { if (root) void load(); } });
  const deletion = createCharacterDeletionDialog({ getRoot: () => root, fetcher, escapeHtml: esc, isCurrent: snapshot => Boolean(root && trash && cast[at()]?.id === snapshot.id) });
  // On the stage a character with a walk stands full length; one without shows the upper body, where the face can be seen. Far away everyone stands full length.
  const stageRole = p => p.walk && p.roles.fullbody ? 'fullbody' : ['front', 'portrait', 'fullbody', 'fullbodyBack'].find(role => p.roles[role]) || '';
  const farRole = p => VIEWS.find(role => p.roles[role]) || '';
  const at = () => clamp(Math.round(target), 0, Math.max(0, cast.length - 1));
  const cutout = id => '/api/character-studio/cutout/' + encodeURIComponent(id);
  async function read(url) { const response = await fetcher(url, { headers: { Accept: 'application/json' } }); if (!response.ok) throw new Error(L('The characters could not be read.', '캐릭터를 읽지 못했습니다.')); return response.json(); }

  // Where the person is inside a cut-out picture: the box of everything that is not transparent.
  function boxOf(url) {
    if (boxes.has(url)) return boxes.get(url);
    const promise = new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        const w = 96, h = Math.max(1, Math.round(96 * img.naturalHeight / img.naturalWidth)), canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
        const g = canvas.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, w, h);
        const a = g.getImageData(0, 0, w, h).data; let x0 = w, x1 = 0, y0 = h, y1 = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[(y * w + x) * 4 + 3] > 60) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (x1 < x0) { x0 = 0; x1 = w - 1; y0 = 0; y1 = h - 1; }
        resolve({ aspect: img.naturalWidth / img.naturalHeight, cx: (x0 + x1 + 1) / 2 / w, wide: (x1 + 1 - x0) / w, top: y0 / h, bottom: (y1 + 1) / h, cut: (y1 + 1) / h > .985 });
      };
      img.onerror = () => resolve(null); img.src = url;
    });
    boxes.set(url, promise); return promise;
  }

  async function load(keep = '') {
    const mine = ++token, view = trash ? 'trash' : 'active'; let rows = [], total = Infinity, revision = 0, walks = new Map();
    try {
      while (rows.length < total && rows.length < 600) { const page = await read('/api/character-assets?' + new URLSearchParams({ offset: String(rows.length), limit: '60', view })); if (mine !== token || !root) return; total = page.total ?? 0; revision = page.revision; if (!page.items?.length) break; rows.push(...page.items); }
      const details = new Array(rows.length); let next = 0;
      await Promise.all(Array.from({ length: Math.min(6, rows.length) }, async () => { while (next < rows.length) { const i = next++; try { details[i] = await read('/api/character-assets/' + encodeURIComponent(rows[i].id) + '?' + new URLSearchParams({ offset: '0', limit: '24', view })); } catch { details[i] = null; } } }));
      const kept = new Array(rows.length);
      if (trash) await Promise.all(rows.map(async (row, i) => { const c = details[i]?.character; if (!c?.purgedAt) return; try { kept[i] = (await read('/api/character-studio/characters/' + encodeURIComponent(row.id) + '/permanent-delete/kept')).items || []; } catch { kept[i] = []; } }));
      try { const made = await read('/api/character-studio/cutout/walk'); for (const item of made.items || []) walks.set(item.characterId, item); walkMaking = new Map((made.making || []).map(item => [item.characterId, item.stage])); if (walkMaking.size) watchWalks(); } catch { walks = new Map(); }
      if (mine !== token || !root) return;
      cast = rows.map((row, i) => {
        const d = details[i], c = d?.character || row, a = c.appearance || {}, roles = {}, thumbs = {};
        for (const item of d?.approved || []) if (item.role && item.available !== false) { roles[item.role] = item.assetId; thumbs[item.role] = item.thumbnailUrl; }
        if (!roles.fullbodyBack && roles.back) roles.fullbodyBack = roles.back;
        const first = VIEWS.find(role => roles[role]) || '', spare = !first && (row.preview?.available ? row.preview.assetId : row.canonical?.available ? row.canonical.assetId : '');
        if (spare) roles.portrait = spare;
        return { id: row.id, face: thumbs.portrait || thumbs.front || thumbs.fullbody || row.preview?.thumbnailUrl || '', walk: walks.get(row.id) || null, name: row.name || L('No name', '이름 없음'), revision: d?.revision ?? revision, cm: Number(a.height) || 175, age: a.age || '', heritage: word('heritage', a.heritage), body: word('body', a.bodyType), voice: c.voice?.text || '', voiceAt: c.voice?.savedAt || '',
          roles, approved: (d?.approved || []).length, ready: row.approvedCount >= 5, made: (d?.history?.items || []).filter(m => m.available !== false), madeTotal: Math.max(0, (d?.history?.total || 0) - (d?.history?.items || []).filter(m => m.available === false).length), composerUrl: c.composerUrl || '#composer/character-studio?characterId=' + encodeURIComponent(row.id), canDelete: Boolean(c.canPermanentlyDelete) && !c.purgedAt, canRestore: Boolean(c.canRestore), kept: kept[i] || null };
      });
    } catch (error) { if (mine !== token || !root) return; cast = []; toast(error.message, { kind: 'error' }); }
    const index = keep ? cast.findIndex(p => p.id === keep) : -1; target = index >= 0 ? index : clamp(target, 0, Math.max(0, cast.length - 1)); pos = target;
    build(); root.dataset.state = cast.length ? 'ready' : 'empty'; $('empty').hidden = cast.length > 0;
    $('emptyText').textContent = trash ? L('The trash is empty.', '휴지통이 비어 있습니다.') : L('No one is here yet. Make the first one in Create.', '아직 아무도 없습니다. 만들기에서 첫 사람을 만들어 보세요.');
    if (wantId) { const want = cast.findIndex(p => p.id === wantId), asset = wantAsset; wantId = wantAsset = ''; if (want >= 0) { target = pos = want; names(); openNear(asset); } }
  }

  function build() {
    const stage = $('stage'); stage.textContent = ''; shown = -1; on = -1; lit = 0; $('names').textContent = ''; chips = [];
    figs = cast.map((p, i) => {
      const el = document.createElement('div'); el.className = 'lu-fig'; el.dataset.luFig = String(i);
      el.innerHTML = '<img class="lu-refl" alt=""><img class="lu-body" alt=""><video class="lu-walk" muted playsinline preload="none"></video><i class="lu-ghost"></i><span class="lu-tag"></span>';
      el.querySelector('.lu-tag').textContent = p.name; el.querySelector('.lu-body').alt = p.name; stage.append(el);
      const fig = { p, i, el, body: el.querySelector('.lu-body'), refl: el.querySelector('.lu-refl'), walk: el.querySelector('.lu-walk'), tag: el.querySelector('.lu-tag'), box: { aspect: .4, cx: .5, wide: 1, top: 0, bottom: 1, cut: false, ghost: true }, role: '', over: false };
      el.addEventListener('pointerenter', () => { fig.over = true; }); el.addEventListener('pointerleave', () => { fig.over = false; });
      void setRole(fig, stageRole(p)).catch(() => {}).then(() => { fig.set = true; }); return fig;
    });
    $('count').textContent = String(cast.length); names();
  }

  // Standing: the person on the floor at their real height. A picture that ends at the waist sinks into the dark instead of being cut by a line.
  async function setRole(fig, role) {
    const id = fig.p.roles[role]; if (!id) { fig.el.classList.add('is-ghost'); return false; }
    const url = cutout(id), box = await boxOf(url); if (!box || !root || !fig.el.isConnected) return false;
    fig.role = role; fig.box = box; fig.el.classList.remove('is-ghost'); fig.body.src = url; fig.refl.src = url;
    for (const img of [fig.body, fig.refl]) { img.style.height = BASE + 'px'; img.style.width = BASE * box.aspect + 'px'; img.style.left = -box.cx * BASE * box.aspect + 'px'; img.style.top = -box.bottom * BASE + 'px'; }
    fig.refl.style.transformOrigin = '50% ' + box.bottom * 100 + '%'; fig.refl.style.display = box.cut ? 'none' : '';
    const veil = box.cut ? 'linear-gradient(180deg,#000 62%,transparent 97%),linear-gradient(90deg,transparent 1%,#000 20%,#000 80%,transparent 99%)' : '';
    fig.body.style.webkitMaskImage = fig.body.style.maskImage = veil; fig.body.style.webkitMaskComposite = veil ? 'source-in' : ''; fig.body.style.maskComposite = veil ? 'intersect' : '';
    placeWalk(fig); return true;
  }

  // The walk video is laid in the person's own space so its last frame stands exactly where the still stands.
  function placeWalk(fig) {
    const v = fig.p.walk, b = fig.box; if (!v || b.cut || b.ghost || fig.role !== 'fullbody') return;
    const s = (b.bottom - b.top) * BASE / (v.bottom - v.top);
    Object.assign(fig.walk.style, { width: v.width * s + 'px', height: v.height * s + 'px', left: -v.centre * s + 'px', top: -v.bottom * s + 'px' }); fig.canWalk = true;
  }
  // Making a walk takes a few minutes on the server; this only asks for it and looks in now and then until it is there.
  const walkWord = stage => stage === 'cutting' ? L('cutting out', '오려내는 중') : stage === 'saving' ? L('saving', '저장하는 중') : L('making the video', '영상 만드는 중');
  async function makeWalk() {
    const p = cast[at()]; if (!p || walkMaking.has(p.id)) return; asking = '';
    try { const response = await fetcher('/api/character-studio/cutout/walk/' + encodeURIComponent(p.id), appRequestInit({})); if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message || L('The walk could not be started.', '워킹을 시작하지 못했습니다.')); walkMaking.set(p.id, 'video'); watchWalks(); }
    catch (error) { toast(error.message, { kind: 'error' }); }
    if (root && mode === 'near') paintNear();
  }
  // Removing a walk: the character stands still on the stage again. Its generated video stays in the Library.
  async function removeWalk() {
    const p = cast[at()]; if (!p?.walk) return; asking = '';
    try { const response = await fetcher('/api/character-studio/cutout/walk/' + encodeURIComponent(p.id), appRequestInit({}, { method: 'DELETE' })); if (!response.ok) throw new Error((await response.json().catch(() => null))?.error?.message || L('The walk could not be removed.', '워킹을 지우지 못했습니다.')); await load(p.id); }
    catch (error) { toast(error.message, { kind: 'error' }); if (root && mode === 'near') paintNear(); }
  }
  // A walk is cut out with the BEN3 model, which is installed once into ComfyUI (about 465 MB, then ComfyUI restarts).
  // Asking for a walk looks first whether it is there; when it is not, the same place offers the install and shows it.
  const setupWord = s => s.stage === 'model' ? L('downloading the model', '모델 내려받는 중') + ' ' + Math.min(99, Math.floor((s.downloadedBytes || 0) / (s.bytes || 1) * 100)) + '%' : s.stage === 'restarting' ? L('restarting ComfyUI', 'ComfyUI 다시 시작하는 중') : L('getting ready', '준비하는 중');
  const setupWhy = s => s.why === 'offline' ? L('Start ComfyUI first.', '먼저 ComfyUI를 시작해 주세요.') : s.why === 'remote' ? L('This ComfyUI is not on this computer, so the app cannot install BEN3 into it.', '이 ComfyUI는 이 컴퓨터에 있지 않아 앱이 BEN3를 설치할 수 없습니다.') : s.why === 'foreign' ? L('A different BEN3 file is already in ComfyUI. The app keeps it and cannot install over it.', 'ComfyUI에 다른 BEN3 파일이 이미 있습니다. 앱은 그 파일을 그대로 두며 덮어쓰지 않습니다.') : s.why === 'restart' ? L('BEN3 is installed. Restart ComfyUI to load it.', 'BEN3가 설치되어 있습니다. ComfyUI를 다시 시작하면 사용할 수 있습니다.') : '';
  async function askWalk() {
    const p = cast[at()]; if (!p || walkMaking.has(p.id)) return; let setup = null;
    try { setup = await read('/api/character-studio/cutout/walk-setup'); } catch { /* The walk request itself says what is wrong. */ }
    if (!root || cast[at()] !== p) return;
    if (setup && !setup.ready) { walkSetup = setup; setupFor = p.id; asking = 'setup'; if (setup.installing) watchSetup(); paintNear(); return; }
    if (p.walk) { asking = 'walk'; paintNear(); } else void makeWalk();
  }
  async function installSetup() {
    try { const response = await fetcher('/api/character-studio/cutout/walk-setup', appRequestInit({})), value = await response.json().catch(() => null); if (!response.ok) throw new Error(value?.error?.message || L('BEN3 could not be installed.', 'BEN3를 설치하지 못했습니다.')); walkSetup = value?.data || value; watchSetup(); }
    catch (error) { toast(error.message, { kind: 'error' }); }
    if (root && mode === 'near') paintNear();
  }
  function watchSetup() {
    clearTimeout(setupTimer); setupTimer = setTimeout(async () => {
      if (!root) return; let now; try { now = await read('/api/character-studio/cutout/walk-setup'); } catch { watchSetup(); return; } if (!root) return;
      walkSetup = now;
      if (now.installing) watchSetup();
      else if (now.ready) { toast(L('BEN3 is installed.', 'BEN3를 설치했습니다.')); const same = asking === 'setup' && cast[at()]?.id === setupFor; if (asking === 'setup') asking = ''; if (same) { void makeWalk(); return; } }
      else if (now.error) toast(L('BEN3 could not be installed: ', 'BEN3를 설치하지 못했습니다: ') + now.error, { kind: 'error' });
      if (mode === 'near') paintNear();
    }, 2000);
  }
  function watchWalks() {
    clearTimeout(walkTimer); walkTimer = setTimeout(async () => {
      if (!root) return; let made; try { made = await read('/api/character-studio/cutout/walk'); } catch { watchWalks(); return; } if (!root) return;
      const now = new Map((made.making || []).map(item => [item.characterId, item.stage]));
      for (const id of walkMaking.keys()) if (!now.has(id)) {
        const p = cast.find(one => one.id === id), fig = figs.find(one => one.p === p), walk = (made.items || []).find(item => item.characterId === id), why = (made.failed || []).find(item => item.characterId === id);
        if (why) toast(L('The walk could not be made: ', '워킹을 만들지 못했습니다: ') + why.message, { kind: 'error' });
        else if (p && fig && walk) { p.walk = walk; still(fig); fig.walk.removeAttribute('src'); fig.walk.load(); fig.canWalk = false; toast(L(p.name + ' has a walk now.', p.name + '의 워킹이 만들어졌습니다.')); if (mode !== 'far') void setRole(fig, stageRole(p)).then(() => { if (!root) return; if (mode === 'line' && on === fig.i) on = -1; else { fig.fresh = true; if (mode === 'near') paintNear(); } }); }
      }
      walkMaking = now; if (mode === 'near') paintNear(); if (walkMaking.size) watchWalks();
    }, 3000);
  }
  function still(fig) { if (!fig) return; fig.el.classList.remove('is-walking'); fig.walk.pause(); }
  // Someone comes on: with a walk they walk out of the dark and stay as its last frame; without one the still rises out of it.
  function enter(i) {
    for (const fig of figs) if (fig.i !== i) still(fig);
    on = i; lit = 0; const fig = figs[i]; if (!fig?.canWalk || fig.role !== 'fullbody') return;
    if (!fig.walk.src) fig.walk.src = '/api/character-studio/cutout/walk/' + encodeURIComponent(fig.p.id) + '?v=' + fig.p.walk.version;
    fig.walk.playbackRate = WALK_RATE; try { fig.walk.currentTime = 0; } catch {}
    fig.walk.play().then(() => { if (on === i && root) fig.el.classList.add('is-walking'); }).catch(() => still(fig));
  }
  function names() {
    const nav = $('names'); if (!nav) return;
    if (nav.children.length !== cast.length) { nav.innerHTML = cast.map((p, i) => `<button type="button" class="lu-chip" data-lu-go="${i}"><i>${p.face ? `<img src="${esc(p.face)}" alt="" loading="lazy">` : ''}</i><span>${esc(p.name)}</span></button>`).join(''); chips = [...nav.children]; }
    else chips.forEach((el, i) => { el.lastChild.textContent = cast[i].name; });
  }
  const facts = p => [p.age && L(p.age + ' years', p.age + '세'), p.cm + 'cm', p.heritage, p.body].filter(Boolean).join(' · ');
  const sayHtml = p => p.voice ? `“${esc(p.voice)}”<i>▸ ${L('Listen', '듣기')}</i>` : '';
  function show(i) {
    if (i === shown) return; shown = i; const p = cast[i], wall = $('wall'), under = $('under'); if (!p) { wall.textContent = ''; $('facts').textContent = ''; $('say').innerHTML = ''; return; }
    wall.classList.add('is-out'); under.classList.add('is-out'); stop();
    setTimeout(() => {
      if (!root || shown !== i) return; const wide = [...p.name].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? 1 : .58), 0);
      wall.textContent = p.name; wall.style.fontSize = `calc(${Math.min(330, 1500 / Math.max(2.2, wide))}px * var(--k))`;
      $('facts').textContent = facts(p); $('say').innerHTML = sayHtml(p); wall.classList.remove('is-out'); under.classList.remove('is-out');
    }, 150);
    names();
  }
  function stop() { if (audio) { audio.pause(); audio = null; } for (const b of root?.querySelectorAll('.lu-say') || []) b.classList.remove('is-on'); }
  function speak(button) {
    const p = cast[at()]; if (!p?.voice) return; const was = button.classList.contains('is-on'); stop(); if (was) return;
    audio = new Audio('/api/canvas/voices/' + encodeURIComponent(p.id) + '?v=' + encodeURIComponent(p.voiceAt)); button.classList.add('is-on');
    audio.addEventListener('ended', stop); audio.play().catch(stop);
  }

  function setMode(next) { if (next === 'far') figs.forEach(still); if ((next === 'far') !== (mode === 'far')) for (const fig of figs) { const role = next === 'far' ? farRole(fig.p) : stageRole(fig.p); if (role && role !== fig.role) void setRole(fig, role); } mode = next; root.dataset.mode = next; farTo = next === 'far' ? 1 : 0; nearTo = next === 'near' ? 1 : 0; const far = $('far'); far.setAttribute('aria-pressed', String(next === 'far')); far.textContent = next === 'far' ? L('Back to the stage', '무대로 보기') : L('From far away', '멀리서 보기'); stop(); }
  function writeRoute(asset = '') {
    const params = new URLSearchParams(), p = mode === 'near' ? cast[at()] : null; if (p) params.set('character', p.id); if (p && asset) params.set('asset', asset); if (trash) params.set('view', 'trash');
    const hash = '#assets/characters' + (params.size ? '?' + params : ''); if (hash !== location.hash) history.replaceState(history.state, '', hash);
  }
  // Near: the chosen one steps forward and left, the others leave the light, and who they are is written beside them.
  function openNear(asset = '') {
    const p = cast[at()]; if (!p) return; if (on !== at()) { figs.forEach(still); on = at(); } setMode('near'); asking = ''; paintNear();
    const made = asset ? p.made.findIndex(m => m.assetId === asset) : -1, role = asset ? VIEWS.find(name => p.roles[name] === asset) : '';
    if (made >= 0) showShot(made); else if (role && role !== figs[at()].role) changeView(role);
    writeRoute(asset);
  }
  function paintNear() {
    const p = cast[at()], fig = figs[at()]; if (!p) return;
    $('kicker').innerHTML = `${L('Character', '캐릭터')} · <b>${trash ? L('In the trash', '휴지통') : p.ready ? L('Ready', '준비됨') : L('In progress', '진행 중')}</b> · ${L(p.approved + ' reference pictures', '기준 사진 ' + p.approved + '장')}`;
    $('name').textContent = p.name; $('nfacts').textContent = facts(p); $('nsay').innerHTML = sayHtml(p); $('nsay').hidden = !p.voice;
    const views = VIEWS.filter(role => p.roles[role]); $('viewsRow').hidden = views.length < 2;
    $('views').innerHTML = views.map(role => `<button type="button" data-lu-view="${role}" class="${role === fig.role ? 'is-on' : ''}">${word('view', role)}</button>`).join('');
    $('madeRow').hidden = !p.made.length; $('madeLabel').textContent = L('Pictures made', '만든 그림') + ' ' + p.madeTotal;
    $('made').innerHTML = p.made.slice(0, 16).map((m, j) => `<button type="button" data-lu-made="${j}" aria-label="${esc(m.file || '')}"><img src="${esc(m.thumbnailUrl)}" alt="" loading="lazy"></button>`).join('');
    $('acts').innerHTML = asking === 'trash' ? `<span>${L('Move this character to the trash?', '이 캐릭터를 휴지통으로 옮길까요?')}</span><button type="button" class="lu-word is-warm" data-lu-act="trash-yes">${L('Move', '옮기기')}</button><button type="button" class="lu-word" data-lu-act="ask-no">${L('Keep', '그만두기')}</button>`
      : trash && p.kept ? keptHtml(p)
      : trash ? `${p.canRestore ? `<button type="button" class="lu-go" data-lu-act="restore">${L('Bring back', '되살리기')}</button>` : ''}${p.canDelete ? `<button type="button" class="lu-word" data-lu-act="purge">${L('Delete for good', '완전히 삭제')}</button>` : ''}`
      : asking === 'setup' && walkSetup ? (walkSetup.installing ? `<span class="lu-busy">BEN3 · ${setupWord(walkSetup)}</span>`
        : walkSetup.canInstall && walkSetup.why !== 'restart' ? `<span>${L('A walk is cut out with the BEN3 model, which is not installed yet. Install it now? ' + (walkSetup.bytes ? 'About ' + Math.round(walkSetup.bytes / 1e6) + ' MB is downloaded once' : 'Its small loader is downloaded once') + ', then ComfyUI restarts.', '워킹은 BEN3 모델로 오려내는데, 아직 설치되어 있지 않습니다. 지금 설치할까요? ' + (walkSetup.bytes ? '약 ' + Math.round(walkSetup.bytes / 1e6) + 'MB를' : '작은 연결 파일을') + ' 한 번 내려받고 ComfyUI를 다시 시작합니다.')}</span><button type="button" class="lu-word" data-lu-act="setup-yes">${L('Install', '설치')}</button><button type="button" class="lu-word" data-lu-act="ask-no">${L('Not now', '그만두기')}</button>`
        : `<span>${esc(setupWhy(walkSetup) || walkSetup.message || '')}</span><button type="button" class="lu-word" data-lu-act="ask-no">${L('Close', '닫기')}</button>`)
      : asking === 'walk' ? `<span>${L('Make the walk again? The new one replaces this one.', '워킹을 다시 만들까요? 새 워킹이 지금 것을 대신합니다.')}</span><button type="button" class="lu-word" data-lu-act="walk-yes">${L('Make again', '다시 만들기')}</button><button type="button" class="lu-word" data-lu-act="walk-remove">${L('Remove the walk', '워킹 지우기')}</button><button type="button" class="lu-word" data-lu-act="ask-no">${L('Keep', '그만두기')}</button>`
      : `<a class="lu-go" href="${esc(p.composerUrl)}">${L('Open in Create', '만들기에서 열기')} →</a>${walkMaking.has(p.id) ? `<span class="lu-busy">${L('Walk', '워킹')} · ${walkWord(walkMaking.get(p.id))}</span>` : p.roles.fullbody ? `<button type="button" class="lu-word" data-lu-act="walk">${p.walk ? L('Make the walk again', '워킹 다시 만들기') : L('Make a walk', '워킹 만들기')}</button>` : ''}<button type="button" class="lu-word" data-lu-act="rename">${L('Rename', '이름 바꾸기')}</button><button type="button" class="lu-word" data-lu-act="trash">${L('Move to trash', '휴지통으로')}</button>`;
  }
  // Why a Character that is already deleted still stands in the trash: the pictures its deletion kept, and who uses them.
  function keptWhy(item) {
    const live = item.users.filter(user => !user.deleted), name = user => user.kind === 'character' ? L(`the character ‘${user.title || 'No name'}’`, `캐릭터 ‘${user.title || '이름 없음'}’`)
      : L(`the saved Create work ‘${user.title || 'Untitled'}’`, `만들기의 ‘${user.title || '이름 없는 작업'}’ 작업`);
    if (live.length) return L(`${live.map(name).join(', ')} uses it, so it was kept.`, `${live.map(name).join(', ')}에서 쓰고 있어서 남겨 뒀어요.`);
    if (item.users.length) return L('Only a work in the trash uses it now.', '지금은 휴지통에 있는 작업만 이 사진을 써요.');
    return { 'used-by-another-saved-work': L('The work that used it is gone now; only the picture is left.', '쓰던 작업은 이제 없어요. 사진만 남았어요.'),
      'existing-or-borrowed-asset': L('It was not made for this character (a picture brought in), so it was kept.', '이 캐릭터용으로 만든 사진이 아니라(가져온 사진) 남겨 뒀어요.'),
      'generated-or-owned-by-another-character': L('Another character uses it too, so it was kept.', '다른 캐릭터도 쓰는 사진이라 남겨 뒀어요.'),
      'files-not-selected': L('You chose to keep the pictures when deleting.', '지울 때 사진은 남기기로 골랐어요.') }[item.reason]
      || L('It could not be confirmed as this character’s own picture, so it was kept to be safe.', '이 캐릭터가 만든 사진인지 확인되지 않아 안전하게 남겨 뒀어요.');
  }
  function keptHtml(p) {
    const items = p.kept, why = [...new Set(items.map(keptWhy))], user = items.flatMap(item => item.users).find(u => !u.deleted && u.route);
    return `<span class="lu-kept"><b>${L('Already deleted', '이미 지운 캐릭터')} · ${L(items.length + (items.length === 1 ? ' picture' : ' pictures') + ' left', '남은 사진 ' + items.length + '장')}</b>${esc(why.join(' '))}</span>`
      + (user ? `<a class="lu-go" href="${esc(user.route)}">${user.kind === 'character' ? L('Open the character', '캐릭터 열기') : L('Open the work', '작업 열기')} →</a>` : '')
      + (items.length ? `<button type="button" class="lu-word is-warm" data-lu-act="kept-delete">${L('Delete the pictures too', '사진도 지우기')}</button>` : '');
  }
  function closeNear() {
    if (mode !== 'near') return; const fig = figs[at()]; hideShot(); setMode('line'); writeRoute(); if (fig?.fresh) { fig.fresh = false; on = -1; restAt = 0; }
    if (fig && stageRole(fig.p) && fig.role !== stageRole(fig.p)) dip(() => setRole(fig, stageRole(fig.p)));
  }
  // Changing what you see of them: the lamp dips for a breath and comes back up on the new view.
  function dip(swap) { root.dataset.dip = '1'; setTimeout(async () => { if (!root) return; await swap(); requestAnimationFrame(() => { if (root) delete root.dataset.dip; }); }, 190); }
  function changeView(role) { const fig = figs[at()]; hideShot(); if (role !== fig.role || fig.el.classList.contains('is-walking')) dip(async () => { still(fig); if (role !== fig.role) await setRole(fig, role); }); for (const b of $('views').children) b.classList.toggle('is-on', b.dataset.luView === role); writeRoute(fig.p.roles[role]); }
  function hideShot() { $('shot').classList.remove('is-on'); $('shotLink').hidden = true; for (const b of $('made').children) b.classList.remove('is-on'); }
  function showShot(index) {
    const p = cast[at()], m = p?.made[index], shot = $('shot'); if (!m) return;
    for (const b of $('made').children) b.classList.toggle('is-on', Number(b.dataset.luMade) === index);
    // The person alone, cut out of the picture's background like the one on the stage; the whole picture only when cutting out fails.
    shot.classList.remove('is-on', 'is-whole'); shot.onload = () => shot.classList.add('is-on'); shot.onerror = () => { if (shot.classList.contains('is-whole')) return; shot.classList.add('is-whole'); shot.src = m.mediaUrl; }; shot.src = cutout(m.assetId);
    const link = $('shotLink'); link.hidden = !m.detailUrl; link.href = m.detailUrl || '#'; writeRoute(m.assetId);
  }

  // A name is changed where it stands: the field opens in place of the name; Enter keeps it, Esc leaves it.
  function rename() {
    const p = cast[at()], h1 = $('name'); if (!p || h1.querySelector('input')) return;
    const input = document.createElement('input'); input.className = 'lu-field'; input.maxLength = 80; input.value = p.name; input.setAttribute('aria-label', L('Name', '이름')); h1.replaceChildren(input); input.focus(); input.select(); let settled = false;
    const done = async save => {
      if (settled) return; settled = true; const name = input.value.trim();
      if (save && name && name !== p.name) {
        try {
          const response = await fetcher('/api/mcp-characters/characters/' + encodeURIComponent(p.id) + '/update', appRequestInit({ name }));
          if (!response.ok) throw new Error(L('The name could not be changed.', '이름을 바꾸지 못했습니다.'));
          p.name = name; const fig = figs.find(f => f.p === p); if (fig) fig.tag.textContent = name; shown = -1;
        } catch (error) { toast(error.message, { kind: 'error' }); }
      }
      if (root) { $('name').textContent = p.name; names(); }
    };
    input.addEventListener('keydown', event => { event.stopPropagation(); if (event.key === 'Enter') void done(true); else if (event.key === 'Escape') void done(false); });
    input.addEventListener('blur', () => void done(false));
  }
  async function lifecycle(action) {
    const p = cast[at()]; if (!p) return;
    try { await api.lifecycle({ revision: p.revision, id: p.id, action }); toast(action === 'trash' ? L('Moved to the trash.', '휴지통으로 옮겼습니다.') : L('Brought back.', '되살렸습니다.')); }
    catch (error) { toast(error.message, { kind: 'error' }); }
    if (!root) return; hideShot(); setMode('line'); if (action === 'restore') trash = false; paintTop(); writeRoute(); await load(action === 'restore' ? p.id : '');
  }
  async function purge() {
    const p = cast[at()]; if (!p?.canDelete || deletion.isOpen()) return;
    const result = await deletion.open({ id: p.id, revision: p.revision, title: p.name }); if (!root) return;
    if (result.kind === 'deleted' || result.kind === 'incomplete') { hideShot(); setMode('line'); writeRoute(); await load(); }
  }
  function paintTop() { const b = $('trash'); b.setAttribute('aria-pressed', String(trash)); b.textContent = trash ? L('Back to characters', '캐릭터로 돌아가기') : L('Trash', '휴지통'); root.dataset.view = trash ? 'trash' : 'active'; }

  function layout(now) {
    if (!root) return; raf = requestAnimationFrame(layout);
    const dt = Math.min(.05, (now - last) / 1000 || 0); last = now; const ease = rate => 1 - Math.exp(-dt * rate);
    pos += (target - pos) * ease(9); far += (farTo - far) * ease(7); near += (nearTo - near) * ease(7);
    const n = figs.length, here = at(), unit = H * .66 / 180, shot = $('shot').classList.contains('is-on'), query = $('find').value.trim().toLowerCase();
    const rows = n <= 8 ? 1 : n <= 20 ? 2 : n <= 33 ? 3 : n <= 48 ? 4 : Math.ceil(n / 14), cols = Math.max(1, Math.ceil(n / rows)), farSize = Math.min(.54, .84 / rows - .035);
    // Who is on: while the strip moves the stage empties; once it rests the chosen one comes on.
    if (mode === 'line') { if (on !== here) { lit += (0 - lit) * ease(16); if ((lit < .03 || on < 0) && n && figs[here]?.set && now - restAt > 420 && Math.abs(target - pos) < .04) enter(here); } else lit += (1 - lit) * ease(figs[on]?.el.classList.contains('is-walking') ? 14 : 1.9); }
    else { if (mode === 'near' && on !== here) on = here; lit += (1 - lit) * ease(8); }
    root.dataset.on = mode === 'line' && on === here && lit > .12 ? '1' : '0';
    for (const fig of figs) {
      const b = fig.box, p = fig.p, d = fig.i - pos, ad = Math.abs(d), frac = Math.max(.05, b.bottom - b.top), full = !b.cut;
      const bust = full ? 0 : Math.min(H * .74, W * .3 * frac / (b.wide * b.aspect)); // a picture that ends at the chest: a bust that never reaches the words
      const mine = fig.i === on, rise = mine ? lit : 0;
      let x = W * .5, y = H * .79 + (1 - rise) * H * .012, tall = full ? H * .64 / 180 * p.cm : Math.min(H * .6, bust), light = .2 + .8 * rise, alpha = mine ? clamp(rise * 1.6, 0, 1) : 0, blur = 0, tag = 0;
      if (far > .002) {
        const row = Math.floor(fig.i / cols), col = fig.i % cols, inRow = Math.min(cols, n - row * cols), step = Math.min(W * .9 / cols, H * farSize * .56), match = !query || p.name.toLowerCase().includes(query);
        const fx = W * .5 + (col - (inRow - 1) / 2) * step, fy = rows === 1 ? H * .82 : H * (.945 - (rows - 1 - row) * (farSize + .045));
        x = lerp(x, fx, far); y = lerp(y, fy, far); tall = lerp(tall, unit * p.cm * farSize / .66, far); light = lerp(light, (fig.over ? 1.08 : .86) * (match ? 1 : .22), far); alpha = lerp(alpha, 1, far); tag = lerp(tag, match ? .78 : .2, far);
      }
      if (near > .002) {
        if (fig.i === here) { x = lerp(x, W * .34, near); y = lerp(y, full ? H * .93 : Math.min(H * .95, H * .57 + bust / 2), near); tall = lerp(tall, full ? unit * p.cm * 1.21 : bust, near); light = lerp(light, 1, near); alpha = lerp(alpha, shot ? 0 : 1, near); tag = 0; }
        else { alpha *= clamp(1 - near * 1.6, 0, 1); x += Math.sign(d) * W * .12 * near; blur += near * 6; tag *= 1 - near; }
      }
      const s = tall / (frac * BASE), el = fig.el;
      el.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0) scale(${s.toFixed(4)})`;
      el.style.zIndex = String(far > .5 ? 100 + Math.floor(fig.i / cols) : 100 - Math.round(ad * 10));
      el.style.opacity = alpha.toFixed(3); el.style.visibility = alpha < .01 ? 'hidden' : '';
      el.style.filter = `brightness(${clamp(light, 0, 1.1).toFixed(3)})` + (blur > .05 ? ` blur(${(blur * k).toFixed(1)}px)` : '');
      fig.tag.style.fontSize = (Math.max(12, 15 * k) / s).toFixed(1) + 'px'; fig.tag.style.top = (14 * k / s).toFixed(1) + 'px'; fig.tag.style.opacity = tag.toFixed(2);
    }
    const step = 132 * k;
    chips.forEach((el, i) => { const d = i - pos, ad = Math.abs(d); if (ad > 9) { el.style.visibility = 'hidden'; return; } el.style.visibility = ''; el.style.transform = `translateX(${(d * step).toFixed(1)}px) scale(${(1 - clamp(ad, 0, 1) * .14).toFixed(3)})`; el.style.opacity = clamp(1.15 - ad * .2, 0, 1).toFixed(2); el.classList.toggle('is-on', i === here); });
    const quiet = far > .4 || near > .25 || !n || on !== here; $('wall').style.visibility = quiet ? 'hidden' : ''; $('under').style.visibility = quiet ? 'hidden' : '';
    if (!quiet) show(here);
  }

  const go = i => { const next = clamp(i, 0, Math.max(0, cast.length - 1)); if (Math.round(next) !== at()) restAt = performance.now(); target = next; };
  function size() { if (!root) return; W = root.clientWidth; H = root.clientHeight; /* layout size: a measured box would come back multiplied by the screen scale on large screens */ k = H / 1080; root.style.setProperty('--k', String(k)); }
  function readRoute() { const [route, search = ''] = location.hash.split('?'), query = new URLSearchParams(search); return route === '#assets/characters' ? { id: query.get('character') || '', asset: query.get('asset') || '', trash: query.get('view') === 'trash' } : null; }

  function mount(node) {
    unmount(); root = document.createElement('section'); root.className = 'library-lineup'; root.dataset.mode = 'line'; root.dataset.state = 'loading';
    root.innerHTML = `<div class="lu-lamp"></div><div class="lu-wall" data-lu="wall"></div><div class="lu-floor"></div><div class="lu-stage" data-lu="stage"></div>
      <header class="lu-top">${renderLibraryTitle({ name: L('Library · Characters', '라이브러리 · 캐릭터'), title: L('See everyone at once', '모두 한눈에 보기'), className: 'lu-title', attributes: 'data-lu="where"', count: '', countAttributes: 'data-lu="count"' })}
        <div class="lu-tools"><input class="lu-find" data-lu="find" type="search" placeholder="${L('Find by name', '이름으로 찾기')}" autocomplete="off" aria-label="${L('Find by name', '이름으로 찾기')}">
          <button type="button" class="lu-word" data-lu="far" aria-pressed="false">${L('From far away', '멀리서 보기')}</button><button type="button" class="lu-word" data-lu="trash" aria-pressed="false">${L('Trash', '휴지통')}</button>
          <a class="lu-new" href="#composer/character-studio">${L('New character', '새 캐릭터')}</a></div></header>
      <section class="lu-under" data-lu="under"><p class="lu-facts" data-lu="facts"></p><button type="button" class="lu-say" data-lu="say"></button></section>
      <nav class="lu-names" data-lu="names" aria-label="${L('Characters', '캐릭터')}"></nav>
      <aside class="lu-near"><button type="button" class="lu-word lu-back" data-lu="back">← ${L('Back to the stage', '무대로 돌아가기')}</button>
        <p class="lu-kicker" data-lu="kicker"></p><h1 data-lu="name"></h1><p class="lu-nfacts" data-lu="nfacts"></p><button type="button" class="lu-say lu-nsay" data-lu="nsay"></button>
        <div class="lu-row" data-lu="viewsRow"><span>${L('View', '모습')}</span><div class="lu-words" data-lu="views"></div></div>
        <div class="lu-row lu-made" data-lu="madeRow"><span data-lu="madeLabel"></span><div class="lu-thumbs" data-lu="made"></div></div>
        <div class="lu-acts" data-lu="acts"></div></aside>
      <img class="lu-shot" data-lu="shot" alt=""><a class="lu-word lu-shot-link" data-lu="shotLink" hidden>${L('See it in Images', '이미지에서 자세히 보기')} →</a>
      <div class="lu-empty" data-lu="empty" hidden><p data-lu="emptyText"></p><a class="lu-new" href="#composer/character-studio">${L('New character', '새 캐릭터')}</a></div>
      <p class="lu-hint">${L('Wheel or ← → to choose · click the person to come near', '휠이나 ← → 로 고르기 · 사람을 눌러서 가까이')}</p>`;
    node.replaceChildren(root); const events = new AbortController(), signal = events.signal; off = () => events.abort();
    const route = readRoute(); trash = Boolean(route?.trash); wantId = route?.id || ''; wantAsset = route?.asset || ''; mode = 'line'; far = farTo = near = nearTo = 0; target = pos = 0; paintTop(); size();
    const watch = new ResizeObserver(size); watch.observe(root); signal.addEventListener('abort', () => watch.disconnect());
    root.addEventListener('wheel', event => { if (mode !== 'line' || event.target.closest('.lu-near')) return; event.preventDefault(); const now = performance.now(); if (now - wheelAt < 130) return; wheelAt = now; go(at() + (event.deltaY + event.deltaX > 0 ? 1 : -1)); }, { signal, passive: false });
    window.addEventListener('keydown', event => {
      if (!root || deletion.isOpen() || event.target.closest?.('input,textarea,[contenteditable]')) { if (event.key === 'Escape' && event.target === $('find')) event.target.blur(); return; }
      if (event.key === 'Escape') { if (mode === 'near') closeNear(); else if (mode === 'far') setMode('line'); }
      else if (mode === 'line') { if (event.key === 'ArrowRight') go(at() + 1); else if (event.key === 'ArrowLeft') go(at() - 1); else if (event.key === 'Enter' && !event.target.closest?.('button,a')) openNear(); }
    }, { signal });
    $('stage').addEventListener('pointerdown', event => { drag = { x: event.clientX, from: target, moved: 0, still: mode !== 'line' }; }, { signal });
    window.addEventListener('pointermove', event => { if (!drag || drag.still) return; drag.moved = event.clientX - drag.x; if (Math.abs(drag.moved) > 6) { target = clamp(drag.from - drag.moved / (W * .22), 0, Math.max(0, cast.length - 1)); pos = lerp(pos, target, .5); } }, { signal });
    window.addEventListener('pointerup', event => {
      if (!drag) return; const d = drag; drag = null; if (!d.still && Math.abs(d.moved) > 6) { go(at()); return; }
      const hit = event.target.closest?.('[data-lu-fig]'); if (!hit || !root.contains(hit)) return; const i = Number(hit.dataset.luFig);
      if (mode === 'far') { setMode('line'); go(i); } else if (mode === 'line') { if (i === at()) openNear(); else go(i); }
    }, { signal });
    root.addEventListener('click', event => {
      const el = event.target.closest('[data-lu-go],[data-lu-view],[data-lu-made],[data-lu-act],[data-lu]'); if (!el) return;
      if (el.dataset.luGo) go(Number(el.dataset.luGo));
      else if (el.dataset.luView) changeView(el.dataset.luView);
      else if (el.dataset.luMade) { if (el.classList.contains('is-on')) { hideShot(); writeRoute(); } else showShot(Number(el.dataset.luMade)); }
      else if (el.dataset.luAct) { const act = el.dataset.luAct; if (act === 'rename') rename(); else if (act === 'walk') void askWalk(); else if (act === 'walk-yes') void makeWalk(); else if (act === 'walk-remove') void removeWalk(); else if (act === 'setup-yes') void installSetup(); else if (act === 'trash') { asking = 'trash'; paintNear(); } else if (act === 'ask-no') { asking = ''; paintNear(); } else if (act === 'trash-yes') void lifecycle('trash'); else if (act === 'restore') void lifecycle('restore'); else if (act === 'purge') void purge(); else if (act === 'kept-delete') { const p = cast[at()]; if (p?.kept?.length) keptDelete.open(p.kept.map(item => ({ kind: 'image', assetId: item.assetId, name: item.name, thumbnailUrl: item.thumbnailUrl }))); } }
      else if (el.dataset.lu === 'say' || el.dataset.lu === 'nsay') speak(el);
      else if (el.dataset.lu === 'back') closeNear();
      else if (el.dataset.lu === 'far' || el.closest('.lu-title')) setMode(mode === 'far' ? 'line' : 'far');
      else if (el.dataset.lu === 'trash') { trash = !trash; hideShot(); setMode('line'); paintTop(); writeRoute(); void load(); }
    }, { signal });
    $('find').addEventListener('input', event => { const q = event.target.value.trim().toLowerCase(); if (!q || mode !== 'line') return; const i = cast.findIndex(p => p.name.toLowerCase().includes(q)); if (i >= 0) go(i); }, { signal });
    window.addEventListener('hashchange', () => { const next = readRoute(); if (!next || !root) return; if (next.trash !== trash) { trash = next.trash; paintTop(); wantId = next.id; wantAsset = next.asset; setMode('line'); void load(); return; } const i = next.id ? cast.findIndex(p => p.id === next.id) : -1; if (i >= 0) { target = i; names(); if (mode !== 'near' || next.asset) openNear(next.asset); } else if (!next.id && mode === 'near') closeNear(); }, { signal });
    last = performance.now(); raf = requestAnimationFrame(layout); void load();
  }
  function unmount() { clearTimeout(walkTimer); clearTimeout(setupTimer); token++; cancelAnimationFrame(raf); raf = 0; if (audio) { audio.pause(); audio = null; } off?.(); off = null; root?.remove(); root = null; cast = []; figs = []; drag = null; }
  return { mount, unmount };
}
