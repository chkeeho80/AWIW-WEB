// Motion: the person in a picture does what the person in a reference video does.
// The picture gives the face, the clothes and the place; the video gives only the movement and the expression.
// The hard parts (finding people, framing, blurring the reference face, following the person) run on local AI
// in the app's backend; this screen chooses the inputs, shows what was done and plays the result.
import { getLocale } from './i18n.js';

const STORAGE = 'awiw.composer.motion.v1';
const FPS = 24, CHUNK = 81, STEP = 76;
const SIZES = { portrait: [640, 1120], landscape: [1120, 640], square: [832, 832] };
const WORDS = {
  ko: {
    title: '동작 따라하기', lead: '그림 속 사람이 참조 영상의 동작과 표정을 따라 해요.',
    base: '기본 그림', baseHint: '결과의 얼굴·옷·배경이 이 그림에서 와요', ref: '참조 영상', refHint: '여기서는 동작과 표정만 가져와요',
    assets: '자산', computer: '내 컴퓨터', search: '외부 검색', change: '바꾸기', chooseBase: '사람이 크게 나온 그림을 고르세요', chooseRef: '춤이나 동작이 담긴 영상을 고르세요',
    looking: '그림을 살펴보는 중…', faceGood: '얼굴 크기 충분', faceSmall: '얼굴이 작아서 다른 사람처럼 나올 수 있어요', noFace: '얼굴을 찾지 못했어요', noPerson: '사람을 찾지 못했어요',
    closeUp: '얼굴 가까이', upperBody: '상반신', kneeUp: '무릎 위', fullBody: '전신', framing: '구도',
    range: '사용 구간', start: '시작', length: '길이', seconds: '초', frames: '프레임',
    result: '결과', resultHint: '왼쪽은 엔진이 따라 한 참조(자동 처리 후), 오른쪽은 결과예요', empty: '만들기를 누르면 여기에 결과가 나와요',
    steps: '자동 처리', stepsHint: '사람이 하기 힘든 부분만 로컬 AI가 해요', localAi: '로컬 AI',
    sBase: '기본 그림 사람·얼굴 찾기', sFace: '얼굴 크기 확인', sFrame: '참조 영상 구도 맞추기', sBlur: '참조 영상 원래 얼굴 흐리기', sTrack: '사람 따라가며 구분 (SAM3)', sMake: '영상 만들기', sJoin: '이어 붙이기',
    wait: '대기', skipped: '건너뜀', running: '진행 중', done: '완료', failed: '실패',
    joinNote: '{n}조각으로 나눠 만들고 끝 5프레임을 겹쳐 이어 붙여요', oneNote: '한 조각이라 이어 붙일 필요 없어요',
    cropNote: '{w}×{h}로 잘라 기본 그림 구도에 맞춤 ({by})', follows: ' · 사람을 따라 움직이며 자름', byFace: '얼굴 기준', byPerson: '몸 기준', noCrop: '자를 필요 없음',
    blurNote: '참조 영상 얼굴을 흐리게 처리', faceShare: '얼굴 높이 {p}%',
    engine: '엔진', ready: '준비됨', notReady: '준비 안 됨', mode: '모드', fast: '속도 (6스텝)', quality: '품질 (40스텝)',
    size: '크기', orientation: '방향', portrait: '세로', landscape: '가로', square: '정사각', width: '너비', height: '높이',
    auto: '자동 처리', oFrame: '구도 자동 맞추기', oFrameHint: '참조 영상을 기본 그림 구도에 맞춰 잘라요', oFaces: '원래 얼굴 지우기', oFacesHint: '참조 영상 얼굴이 결과에 섞이지 않게 해요',
    oNeighbors: '옆 사람 빼기', oNeighborsHint: '가장 크게 나온 한 사람만 따라 해요', oSound: '참조 영상 소리 넣기', oSoundHint: '원본 소리를 결과에 붙여요',
    estimate: '예상', estimateText: '{n}조각 · 약 {m}', minutes: '{n}분', save: '저장', saveText: '결과는 자산 › 영상의 video/Motion 폴더에 저장돼요',
    prompt: '보충 설명 (선택) · 배경과 분위기는 기본 그림에서 오니까 비워둬도 돼요', make: '만들기', making: '만드는 중…', stop: '멈추기',
    history: '최근 결과', took: '{t} 걸림', sideBySide: '나란히', resultOnly: '결과만',
    pickTitle: '참조 영상 고르기', pickBaseTitle: '기본 그림 고르기', close: '닫기', searchAssets: '자산 검색', noItems: '찾은 항목이 없어요',
    query: '예: hip hop dance', go: '검색', filter: '로컬 AI로 후보 거르기', keyNeeded: '키 필요', keyHelp: '{site} 키를 넣으면 앱에서 바로 검색할 수 있어요.',
    keySave: '키 저장', keyGet: '키 받는 곳', openSite: '사이트 열기', manual: '{site}는 앱에서 검색할 수 없어요. 사이트에서 받은 뒤 "내 컴퓨터"로 넣어 주세요.',
    useThis: '이 영상 쓰기', importing: '받는 중…', checking: '살펴보는 중', license: '받은 영상은 출처·올린 사람·라이선스와 함께 기록돼요.',
    bSolo: '사람 1명', bGroup: '여러 명', bFull: '전신', bPart: '몸 일부', bFar: '사람이 멀리 있음', bFace: '얼굴 보임', bNoPerson: '사람 없음', bDance: '춤', bLong: '4초 이상', bShort: '짧음', bVertical: '세로', bHd: 'HD',
    pickComputer: '이 컴퓨터에서 파일을 고르세요', pickFile: '파일 고르기', from: '출처', by: '올린 사람', page: '원본 페이지',
    wNoPersonInBase: '기본 그림에서 사람을 찾지 못했어요', wNoPersonInReference: '참조 영상에서 사람을 찾지 못했어요', wFaceSmall: '기본 그림 얼굴이 작아요', wFaceBlurFailed: '얼굴 흐리기를 하지 못했어요',
    noEngine: 'ComfyUI가 꺼져 있어요. 런처에서 켜 주세요.', needInputs: '기본 그림과 참조 영상을 골라 주세요.', tooLong: '한 번에 {n}초까지 만들 수 있어요.',
  },
  en: {
    title: 'Motion', lead: 'The person in a picture follows the motion and expression of a reference video.',
    base: 'Base picture', baseHint: 'Face, clothes and place come from this picture', ref: 'Reference video', refHint: 'Only the motion and expression come from here',
    assets: 'Assets', computer: 'This computer', search: 'Stock search', change: 'Change', chooseBase: 'Choose a picture with a large, clear person', chooseRef: 'Choose a video of a dance or movement',
    looking: 'Looking at the picture…', faceGood: 'Face is large enough', faceSmall: 'The face is small; the result may look like someone else', noFace: 'No face found', noPerson: 'No person found',
    closeUp: 'Close-up', upperBody: 'Upper body', kneeUp: 'Knee-up', fullBody: 'Full body', framing: 'Framing',
    range: 'Stretch used', start: 'Start', length: 'Length', seconds: 's', frames: 'frames',
    result: 'Result', resultHint: 'Left: the reference the engine followed (after automatic steps). Right: the result.', empty: 'Press Make and the result appears here',
    steps: 'Automatic steps', stepsHint: 'Local AI does only what is hard by hand', localAi: 'Local AI',
    sBase: 'Find the person and face in the picture', sFace: 'Check the face size', sFrame: 'Frame the reference like the picture', sBlur: 'Blur the face in the reference', sTrack: 'Follow each person (SAM3)', sMake: 'Make the video', sJoin: 'Join the pieces',
    wait: 'Waiting', skipped: 'Skipped', running: 'Running', done: 'Done', failed: 'Failed',
    joinNote: 'Made in {n} pieces that overlap by 5 frames', oneNote: 'One piece: nothing to join',
    cropNote: 'Cut to {w}×{h} to match the picture ({by})', follows: ' · the cut follows the person', byFace: 'by face', byPerson: 'by body', noCrop: 'No cut needed',
    blurNote: 'The reference face was blurred', faceShare: 'Face height {p}%',
    engine: 'Engine', ready: 'Ready', notReady: 'Not ready', mode: 'Mode', fast: 'Speed (6 steps)', quality: 'Quality (40 steps)',
    size: 'Size', orientation: 'Orientation', portrait: 'Portrait', landscape: 'Landscape', square: 'Square', width: 'Width', height: 'Height',
    auto: 'Automatic steps', oFrame: 'Match the framing', oFrameHint: 'Cut the reference to frame the person like the picture', oFaces: 'Blur the reference face', oFacesHint: 'Keep the reference face out of the result',
    oNeighbors: 'Leave out other people', oNeighborsHint: 'Follow only the largest person', oSound: 'Keep the reference sound', oSoundHint: 'Add the original sound to the result',
    estimate: 'Estimate', estimateText: '{n} piece(s) · about {m}', minutes: '{n} min', save: 'Save', saveText: 'Results are saved in Assets › Videos, folder video/Motion',
    prompt: 'Extra description (optional). The place and mood come from the picture.', make: 'Make', making: 'Making…', stop: 'Stop',
    history: 'Recent results', took: 'took {t}', sideBySide: 'Side by side', resultOnly: 'Result only',
    pickTitle: 'Choose a reference video', pickBaseTitle: 'Choose a base picture', close: 'Close', searchAssets: 'Search assets', noItems: 'Nothing found',
    query: 'e.g. hip hop dance', go: 'Search', filter: 'Screen with local AI', keyNeeded: 'key needed', keyHelp: 'Add a {site} key to search it from the app.',
    keySave: 'Save key', keyGet: 'Get a key', openSite: 'Open site', manual: '{site} cannot be searched from the app. Download there, then use "This computer".',
    useThis: 'Use this video', importing: 'Downloading…', checking: 'Looking', license: 'Imported videos keep their source, uploader and license.',
    bSolo: 'One person', bGroup: 'Several people', bFull: 'Full body', bPart: 'Part of body', bFar: 'Person far away', bFace: 'Face visible', bNoPerson: 'No person', bDance: 'Dance', bLong: '4 s or longer', bShort: 'Short', bVertical: 'Vertical', bHd: 'HD',
    pickComputer: 'Choose a file from this computer', pickFile: 'Choose file', from: 'Source', by: 'by', page: 'Original page',
    wNoPersonInBase: 'No person found in the picture', wNoPersonInReference: 'No person found in the reference', wFaceSmall: 'The face in the picture is small', wFaceBlurFailed: 'The reference face could not be blurred',
    noEngine: 'ComfyUI is off. Start it in Launcher.', needInputs: 'Choose a base picture and a reference video.', tooLong: 'Up to {n} s at a time.',
  },
};
const BADGE = { solo: ['bSolo', 'ok'], group: ['bGroup', 'warn'], fullBody: ['bFull', 'ok'], partBody: ['bPart', 'warn'], far: ['bFar', 'bad'], face: ['bFace', 'ok'], noPerson: ['bNoPerson', 'bad'],
  dance: ['bDance', 'ok'], long: ['bLong', 'ok'], short: ['bShort', 'warn'], vertical: ['bVertical', ''], hd: ['bHd', ''], faceGood: ['faceGood', 'ok'], faceSmall: ['faceSmall', 'warn'], noFace: ['noFace', 'bad'] };
const BAD = new Set(['group', 'far', 'noPerson']);

export function motionPieces(seconds) { const frames = Math.max(CHUNK, Math.round(seconds * FPS)); return Math.max(1, Math.ceil((frames - 7) / STEP)); }
export function estimateSeconds(seconds, quality) { const pieces = motionPieces(seconds); return Math.round(25 + pieces * (quality === 'quality' ? 520 : 100)); }

export function createMotionComposer({ escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`), toast = () => {} } = {}) {
  const esc = escapeHtml;
  const words = () => WORDS[getLocale?.() === 'ko' ? 'ko' : 'en'];
  const tr = (key, values = {}) => String(words()[key] ?? WORDS.en[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
  let host = null, timer = null, controller = null;
  const state = { env: '', catalog: null, draft: load(), base: null, ref: null, look: null, job: null, jobs: [], view: 'pair', picker: null, busy: false, error: '' };

  function load() {
    const fallback = { quality: 'fast', orientation: 'portrait', width: 640, height: 1120, start: 0, seconds: 3.4, prompt: '', options: { frame: true, faces: true, neighbors: true, sound: false } };
    try { const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null'); return saved && typeof saved === 'object' ? { ...fallback, ...saved, options: { ...fallback.options, ...(saved.options || {}) } } : fallback; } catch { return fallback; }
  }
  function keep() { try { localStorage.setItem(STORAGE, JSON.stringify({ ...state.draft, base: state.base, ref: state.ref })); } catch { /* Only a convenience. */ } }
  async function api(url, { method = 'GET', body, signal } = {}) {
    const response = await fetch(url, { method, signal: signal || controller?.signal, headers: { 'x-awiw-request': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw Object.assign(new Error(data?.error?.message || `HTTP ${response.status}`), { status: response.status, code: data?.error?.code });
    return data;
  }
  const route = rest => `/api/comfy/environments/${encodeURIComponent(state.env)}/motion/${rest}`;
  const badge = (key, extra = '') => { const [label, tone] = BADGE[key] || [key, '']; return `<span class="cmo-badge ${tone}"><i></i>${esc(tr(label))}${extra}</span>`; };
  const clock = seconds => { const ko = getLocale?.() === 'ko', m = Math.floor(seconds / 60), r = Math.round(seconds % 60); return m ? (ko ? `${m}분 ${r}초` : `${m}m ${r}s`) : (ko ? `${r}초` : `${r}s`); };

  // While ComfyUI is starting, look again every few seconds.
  let catalogTimer = null;
  async function refreshCatalog() {
    clearTimeout(catalogTimer);
    try { state.catalog = await api(route('catalog')); } catch (error) { state.catalog = { ready: false, reason: error.message }; }
    if (!state.catalog?.ready && host) catalogTimer = setTimeout(async () => { await refreshCatalog(); paint(); if (state.catalog?.ready && state.base && !state.look) lookAtBase(); }, 5000);
  }
  async function findEnvironment() {
    const data = await api('/api/comfy/environments');
    const rows = (data.items || data.environments || data || []);
    const list = Array.isArray(rows) ? rows : [];
    const preferred = list.find(row => row.currentForNewWork) || list.find(row => row.defaultForNewWork) || list.find(row => row.connection === 'connected') || list[0];
    state.env = preferred?.id || '';
    if (!state.env) return;
    await refreshCatalog();
    try { state.jobs = (await api(route('jobs'))).items || []; } catch { state.jobs = []; }
    const running = state.jobs.find(job => ['queued', 'running'].includes(job.status));
    state.job = running || state.jobs[0] || null;
    if (running) poll();
  }

  // --- painting -----------------------------------------------------------------------------------------------------
  function paint() {
    if (!host) return;
    const d = state.draft, job = state.job, cat = state.catalog;
    const ready = Boolean(cat?.ready), working = ['queued', 'running'].includes(job?.status);
    const pieces = motionPieces(d.seconds), estimate = estimateSeconds(d.seconds, d.quality);
    host.innerHTML = `<div class="cmo">
      <header class="cmo-head"><h1>${esc(tr('title'))}</h1><p>${esc(tr('lead'))}</p></header>
      <div class="cmo-body">
        <main class="cmo-main">
          <div class="cmo-inputs">${baseCard()}${refCard()}</div>
          <div class="cmo-result">${stage()}${steps()}</div>
          <div class="cmo-bar"><label><textarea data-prompt maxlength="2000" placeholder="${esc(tr('prompt'))}">${esc(d.prompt)}</textarea></label>
            ${working ? `<button class="cmo-btn" data-act="stop">${esc(tr('stop'))}</button>` : ''}
            <button class="cmo-make" data-act="make" ${!ready || working || state.busy ? 'disabled' : ''}>${esc(working ? tr('making') : tr('make'))}</button></div>
          ${state.error ? `<p class="cmo-error" role="alert">${esc(state.error)}</p>` : ''}
        </main>
        <aside class="cmo-side">
          <section><h4>${esc(tr('engine'))} <span class="cmo-ready ${ready ? '' : 'off'}">${esc(ready ? tr('ready') : tr('notReady'))}</span></h4>
            <div class="cmo-field">SCAIL-2 · ${esc(/fp8/i.test(cat?.models?.model || 'fp8') ? 'fp8' : 'fp16')}</div>
            ${!ready && cat?.reason ? `<p class="cmo-muted">${esc(cat.reason)}</p>` : ''}
            <label class="cmo-label">${esc(tr('mode'))}</label>${seg('quality', [['fast', tr('fast')], ['quality', tr('quality')]], d.quality)}</section>
          <section><h4>${esc(tr('size'))}</h4><label class="cmo-label">${esc(tr('orientation'))}</label>${seg('orientation', [['portrait', tr('portrait')], ['landscape', tr('landscape')], ['square', tr('square')]], d.orientation)}
            <div class="cmo-two"><label>${esc(tr('width'))}<input type="number" step="32" min="256" max="1280" data-num="width" value="${d.width}"></label><label>${esc(tr('height'))}<input type="number" step="32" min="256" max="1280" data-num="height" value="${d.height}"></label></div></section>
          <section><h4>${esc(tr('auto'))}</h4>${toggle('frame', tr('oFrame'), tr('oFrameHint'))}${toggle('faces', tr('oFaces'), tr('oFacesHint'))}${toggle('neighbors', tr('oNeighbors'), tr('oNeighborsHint'))}${toggle('sound', tr('oSound'), tr('oSoundHint'))}</section>
          <section><h4>${esc(tr('estimate'))}</h4><div class="cmo-est">${esc(tr('estimateText', { n: pieces, m: clock(estimate) }))}</div></section>
          <section><h4>${esc(tr('save'))}</h4><p class="cmo-muted">${esc(tr('saveText'))}</p></section>
          ${historyList()}
        </aside>
      </div>
      ${state.picker ? picker() : ''}
    </div>`;
  }
  const seg = (name, items, value) => `<div class="cmo-seg" role="radiogroup">${items.map(([id, label]) => `<button type="button" role="radio" aria-checked="${id === value}" class="${id === value ? 'on' : ''}" data-seg="${name}" data-value="${id}">${esc(label)}</button>`).join('')}</div>`;
  const toggle = (name, label, hint) => `<label class="cmo-toggle"><input type="checkbox" data-opt="${name}" ${state.draft.options[name] ? 'checked' : ''}><span class="cmo-switch"></span><span><b>${esc(label)}</b><small>${esc(hint)}</small></span></label>`;
  const sourceButtons = kind => `<div class="cmo-acts"><button class="cmo-btn" data-pick="${kind}" data-tab="assets">${esc(tr('assets'))}</button><button class="cmo-btn" data-pick="${kind}" data-tab="computer">${esc(tr('computer'))}</button>${kind === 'ref' ? `<button class="cmo-btn primary" data-pick="ref" data-tab="search">${esc(tr('search'))}</button>` : ''}</div>`;

  function baseCard() {
    const base = state.base, look = state.look;
    const badges = look?.loading ? `<span class="cmo-muted">${esc(tr('looking'))}</span>` : look?.error ? `<span class="cmo-badge bad"><i></i>${esc(look.error)}</span>` : look ? [...look.badges.map(key => badge(key)), look.framing ? `<span class="cmo-badge"><i></i>${esc(tr('framing'))} · ${esc(tr(look.framing))}</span>` : ''].join('') : '';
    return `<section class="cmo-card"><div class="cmo-ch"><h3>${esc(tr('base'))}</h3><span>${esc(tr('baseHint'))}</span>${sourceButtons('base')}</div>
      ${base ? `<div class="cmo-row"><img class="cmo-ph" src="${esc(base.url)}" alt=""><div class="cmo-meta"><div class="cmo-kv">${esc(base.name || '')}</div><div class="cmo-badges">${badges}</div></div></div>`
        : `<button class="cmo-empty" data-pick="base" data-tab="assets">${esc(tr('chooseBase'))}</button>`}</section>`;
  }
  function refCard() {
    const ref = state.ref, d = state.draft;
    if (!ref) return `<section class="cmo-card"><div class="cmo-ch"><h3>${esc(tr('ref'))}</h3><span>${esc(tr('refHint'))}</span>${sourceButtons('ref')}</div><button class="cmo-empty" data-pick="ref" data-tab="search">${esc(tr('chooseRef'))}</button></section>`;
    const duration = ref.duration || 0, max = Math.max(0, duration - 0.5), end = Math.min(duration || d.start + d.seconds, d.start + d.seconds);
    const left = duration ? d.start / duration * 100 : 0, width = duration ? (end - d.start) / duration * 100 : 100;
    const src = ref.source;
    return `<section class="cmo-card"><div class="cmo-ch"><h3>${esc(tr('ref'))}</h3><span>${esc(tr('refHint'))}</span>${sourceButtons('ref')}</div>
      <div class="cmo-row"><video class="cmo-ph" src="${esc(ref.url)}" muted loop autoplay playsinline data-refvideo></video>
        <div class="cmo-meta"><div class="cmo-kv">${esc(ref.name || '')}${duration ? ` · ${duration.toFixed(1)}${esc(tr('seconds'))}` : ''}${ref.width ? ` · ${ref.width}×${ref.height}` : ''}</div>
          <div class="cmo-range"><div class="cmo-track"><div class="cmo-sel" style="left:${left}%;width:${width}%"><span>${esc(tr('range'))} ${d.start.toFixed(1)} ~ ${end.toFixed(1)}${esc(tr('seconds'))}</span></div></div>
            <div class="cmo-two"><label>${esc(tr('start'))}<input type="range" min="0" max="${max.toFixed(1)}" step="0.1" value="${d.start}" data-num="start"></label>
              <label>${esc(tr('length'))} <b>${d.seconds.toFixed(1)}${esc(tr('seconds'))} · ${Math.round(d.seconds * FPS)} ${esc(tr('frames'))}</b><input type="range" min="3.4" max="30" step="0.1" value="${d.seconds}" data-num="seconds"></label></div></div>
          ${ref.badges?.length ? `<div class="cmo-badges">${ref.badges.map(key => badge(key)).join('')}</div>` : ''}
          ${src ? `<p class="cmo-src">${esc(tr('from'))} ${esc(src.site)} #${esc(src.id)}${src.author ? ` · ${esc(tr('by'))} ${esc(src.author)}` : ''} · ${esc(src.license)}${src.page ? ` · <a href="${esc(src.page)}" target="_blank" rel="noopener noreferrer">${esc(tr('page'))}</a>` : ''}</p>` : ''}</div></div></section>`;
  }
  function stage() {
    const job = state.job;
    if (!job) return `<section class="cmo-stage"><div class="cmo-ch"><h3>${esc(tr('result'))}</h3></div><p class="cmo-empty-text">${esc(tr('empty'))}</p></section>`;
    const took = job.startedAt && job.finishedAt ? (Date.parse(job.finishedAt) - Date.parse(job.startedAt)) / 1000 : 0;
    const result = job.status === 'done' ? `<figure><video src="${esc(route(`jobs/${job.id}/file`))}" controls loop autoplay muted playsinline class="big" data-sync></video><figcaption>${esc(job.title)} · ${job.result?.seconds ?? ''}${esc(tr('seconds'))}${took ? ' · ' + esc(tr('took', { t: clock(took) })) : ''}</figcaption></figure>`
      : `<figure class="cmo-wait"><div>${esc(job.status === 'failed' ? (job.error || tr('failed')) : job.status === 'stopped' ? tr('stop') : tr('making'))}</div></figure>`;
    const prepared = job.prepared && state.view === 'pair' ? `<figure><video src="${esc(route(`jobs/${job.id}/prepared`))}" loop autoplay muted playsinline data-sync></video><figcaption>${esc(tr('ref'))}</figcaption></figure>` : '';
    const warnings = (job.warnings || []).map(key => `<span class="cmo-badge warn"><i></i>${esc(tr('w' + key[0].toUpperCase() + key.slice(1)))}</span>`).join('');
    return `<section class="cmo-stage"><div class="cmo-ch"><h3>${esc(tr('result'))}</h3><span>${esc(tr('resultHint'))}</span>
      <div class="cmo-acts">${seg('view', [['pair', tr('sideBySide')], ['single', tr('resultOnly')]], state.view)}</div></div>
      <div class="cmo-pair">${prepared}${result}</div>${warnings ? `<div class="cmo-badges">${warnings}</div>` : ''}</section>`;
  }
  function steps() {
    const job = state.job, a = job?.analysis, step = id => job?.steps?.find(row => row.id === id)?.status || 'waiting';
    const took = id => { const row = job?.steps?.find(item => item.id === id); return row?.startedAt && row?.finishedAt ? clock((Date.parse(row.finishedAt) - Date.parse(row.startedAt)) / 1000) : ''; };
    const analyze = step('analyze'), generate = step('generate'), pieces = job?.result?.pieces || job?.steps?.find(row => row.id === 'generate')?.detail?.pieces || motionPieces(state.draft.seconds);
    const row = (status, label, note, ai, time = '') => `<li class="cmo-st ${status}"><i></i><div><b>${esc(label)}${ai ? `<em>${esc(tr('localAi'))}</em>` : ''}</b>${note ? `<p>${esc(note)}</p>` : ''}</div><span>${esc(time || tr(status === 'waiting' ? 'wait' : status))}</span></li>`;
    const face = a?.baseFace ? tr('faceShare', { p: Math.round(a.baseFace.h * 100) }) : '';
    const rows = !job ? [] : [
      row(analyze, tr('sBase'), a ? (a.basePerson ? tr('bSolo') : tr('noPerson')) : '', true, took('analyze')),
      row(analyze === 'done' ? ((job.warnings || []).includes('faceSmall') ? 'warn' : 'done') : analyze, tr('sFace'), face, false, '-'),
      row(!job.options?.frame ? 'skipped' : step('prepare') === 'done' ? 'done' : analyze === 'running' ? 'running' : step('prepare'), tr('sFrame'), job.crop ? tr('cropNote', { w: job.crop.w, h: job.crop.h, by: tr(job.crop.by === 'face' ? 'byFace' : 'byPerson') }) + (job.crop.follows ? tr('follows') : '') : step('prepare') === 'done' ? tr('noCrop') : '', true),
      row(!job.options?.faces ? 'skipped' : job.facesBlurred ? 'done' : (job.warnings || []).includes('faceBlurFailed') ? 'warn' : step('prepare') === 'done' ? 'skipped' : step('prepare'), tr('sBlur'), job.facesBlurred ? tr('blurNote') : '', true),
      row(generate, tr('sTrack'), '', true),
      row(generate, tr('sMake'), `SCAIL-2 · ${job.quality === 'quality' ? tr('quality') : tr('fast')}`, false, took('generate')),
      row(pieces > 1 ? generate : 'skipped', tr('sJoin'), pieces > 1 ? tr('joinNote', { n: pieces }) : tr('oneNote'), false),
    ];
    return `<details class="cmo-steps" open data-steps><summary><h3>${esc(tr('steps'))}</h3><span>${esc(tr('stepsHint'))}</span></summary><ol>${rows.join('') || `<li class="cmo-muted">${esc(tr('empty'))}</li>`}</ol></details>`;
  }
  function historyList() {
    const done = state.jobs.filter(job => job.status === 'done').slice(0, 8);
    if (!done.length) return '';
    return `<section><h4>${esc(tr('history'))}</h4><div class="cmo-history">${done.map(job => `<button type="button" data-job="${esc(job.id)}" class="${job.id === state.job?.id ? 'on' : ''}">${esc(job.title)}<small>${esc(new Date(job.createdAt).toLocaleString())}</small></button>`).join('')}</div></section>`;
  }

  // --- the chooser: assets, this computer, stock search --------------------------------------------------------------
  function picker() {
    const p = state.picker, kind = p.kind;
    const tabs = [['assets', tr('assets')], ['computer', tr('computer')], ...(kind === 'ref' ? [['search', tr('search')]] : [])];
    return `<div class="cmo-shade" data-act="close-picker"></div><div class="cmo-modal" role="dialog" aria-modal="true" aria-label="${esc(kind === 'ref' ? tr('pickTitle') : tr('pickBaseTitle'))}">
      <header><h2>${esc(kind === 'ref' ? tr('pickTitle') : tr('pickBaseTitle'))}</h2><div class="cmo-tabs">${tabs.map(([id, label]) => `<button type="button" class="${p.tab === id ? 'on' : ''}" data-tab-switch="${id}">${esc(label)}</button>`).join('')}</div><button class="cmo-btn" data-act="close-picker">${esc(tr('close'))}</button></header>
      ${p.tab === 'assets' ? assetTab() : p.tab === 'computer' ? computerTab() : searchTab()}
      ${p.error ? `<p class="cmo-error" role="alert">${esc(p.error)}</p>` : ''}
    </div>`;
  }
  function assetTab() {
    const p = state.picker;
    return `<div class="cmo-q"><input type="search" data-asset-query value="${esc(p.assetQuery || '')}" placeholder="${esc(tr('searchAssets'))}"><button class="cmo-btn" data-act="asset-search">${esc(tr('go'))}</button></div>
      <div class="cmo-grid">${p.loading ? `<p class="cmo-muted">…</p>` : (p.assets || []).map(item => `<button type="button" class="cmo-it" data-asset="${esc(item.id)}"><img src="${esc(item.thumbnailUrl || '')}" alt="" loading="lazy"><span class="cmo-cr">${esc(item.name || item.file)}${item.duration ? ` · ${Number(item.duration).toFixed(1)}${esc(tr('seconds'))}` : ''}</span></button>`).join('') || `<p class="cmo-muted">${esc(tr('noItems'))}</p>`}</div>`;
  }
  function computerTab() {
    const kind = state.picker.kind;
    return `<div class="cmo-computer"><p>${esc(tr('pickComputer'))}</p><label class="cmo-btn primary">${esc(tr('pickFile'))}<input type="file" hidden data-file accept="${kind === 'ref' ? 'video/mp4,video/webm,video/quicktime' : 'image/png,image/jpeg,image/webp'}"></label>${state.picker.loading ? `<p class="cmo-muted">${esc(tr('importing'))}</p>` : ''}</div>`;
  }
  function searchTab() {
    const p = state.picker, sites = p.sites || [], current = sites.find(row => row.id === p.site);
    const chips = sites.map(row => `<button type="button" class="cmo-chip ${row.id === p.site ? 'on' : ''} ${row.manual || !row.configured ? 'lock' : ''}" data-site="${esc(row.id)}">${esc(row.label)}${row.manual ? '' : row.configured ? '' : ` · ${esc(tr('keyNeeded'))}`}</button>`).join('');
    let body;
    if (current?.manual) body = `<div class="cmo-computer"><p>${esc(tr('manual', { site: current.label }))}</p><a class="cmo-btn primary" href="${esc(current.home)}" target="_blank" rel="noopener noreferrer">${esc(tr('openSite'))}</a> <button class="cmo-btn" data-tab-switch="computer">${esc(tr('computer'))}</button></div>`;
    else if (current && !current.configured) body = `<div class="cmo-computer"><p>${esc(tr('keyHelp', { site: current.label }))}</p><div class="cmo-q"><input type="password" autocomplete="off" data-key placeholder="API key"><button class="cmo-btn primary" data-act="save-key">${esc(tr('keySave'))}</button><a class="cmo-btn" href="${esc(current.keyUrl)}" target="_blank" rel="noopener noreferrer">${esc(tr('keyGet'))}</a></div></div>`;
    else body = `<div class="cmo-grid">${p.loading ? `<p class="cmo-muted">…</p>` : (p.results || []).map(item => {
      const scan = p.scans?.[`${item.site}:${item.id}`], badges = scan?.badges || [], out = p.filter && badges.some(key => BAD.has(key));
      return `<button type="button" class="cmo-it ${p.chosen === item.id ? 'pick' : ''} ${out ? 'out' : ''}" data-hit="${esc(item.id)}"><img src="${esc(route(`stock/${item.site}/${item.id}/thumb`))}" alt="" loading="lazy">
        <span class="cmo-badges">${[...badges, ...item.badges.filter(key => ['dance', 'long', 'short', 'vertical'].includes(key))].map(key => badge(key)).join('')}${p.filter && !scan ? `<span class="cmo-badge"><i></i>${esc(tr('checking'))}…</span>` : ''}</span>
        <span class="cmo-cr">${esc(current?.label || item.site)} #${esc(item.id)}${item.author ? ` · ${esc(item.author)}` : ''} · ${item.duration}${esc(tr('seconds'))}<br>${esc(item.title)}</span></button>`;
    }).join('') || `<p class="cmo-muted">${esc(p.searched ? tr('noItems') : '')}</p>`}</div>`;
    return `<div class="cmo-q"><input type="search" data-stock-query value="${esc(p.query || '')}" placeholder="${esc(tr('query'))}"><button class="cmo-btn" data-act="stock-search">${esc(tr('go'))}</button>${chips}
      <label class="cmo-chip ${p.filter ? 'on' : ''}"><input type="checkbox" hidden data-filter ${p.filter ? 'checked' : ''}>${esc(tr('filter'))}</label></div>${body}
      <footer class="cmo-mf"><span>${esc(tr('license'))}</span><button class="cmo-btn primary" data-act="use-hit" ${p.chosen && !p.loading ? '' : 'disabled'}>${esc(p.importing ? tr('importing') : tr('useThis'))}</button></footer>`;
  }

  async function openPicker(kind, tab) {
    state.picker = { kind, tab, assetQuery: '', assets: [], query: state.picker?.query || 'dance', site: 'pixabay', filter: true, scans: {}, results: [], error: '' };
    paint(); await switchTab(tab);
  }
  async function switchTab(tab) {
    const p = state.picker; if (!p) return; p.tab = tab; p.error = '';
    if (tab === 'assets') await loadAssets();
    if (tab === 'search' && !p.sites) { try { p.sites = (await api(route('stock/sites'))).items; const first = p.sites.find(row => row.configured); if (first) p.site = first.id; } catch (error) { p.error = error.message; } }
    paint();
  }
  async function loadAssets() {
    const p = state.picker; p.loading = true; paint();
    try {
      const params = new URLSearchParams({ mediaType: p.kind === 'ref' ? 'video' : 'image', q: p.assetQuery || '', sort: 'recent', limit: '36' });
      p.assets = ((await api('/api/gallery/images?' + params)).items || []).filter(item => item.mediaType === (p.kind === 'ref' ? 'video' : 'image'));
    } catch (error) { p.error = error.message; } finally { p.loading = false; paint(); }
  }
  async function useAsset(id) {
    const p = state.picker, item = p.assets.find(row => row.id === id); if (!item) return;
    p.loading = true; paint();
    try {
      const saved = await api(`/api/comfy/environments/${encodeURIComponent(state.env)}/video/sources`, { method: 'POST', body: { assetId: id, mediaType: p.kind === 'ref' ? 'video' : 'image' } });
      choose(p.kind, { id: saved.id, name: item.name || item.file, url: saved.url || item.previewUrl, duration: item.duration, width: item.width, height: item.height });
    } catch (error) { p.error = error.message; p.loading = false; paint(); }
  }
  async function useFile(file) {
    const p = state.picker; if (!file) return; p.loading = true; paint();
    try {
      const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
      const saved = await api(`/api/comfy/environments/${encodeURIComponent(state.env)}/video/sources`, { method: 'POST', body: { dataUrl, name: file.name, mediaType: p.kind === 'ref' ? 'video' : 'image' } });
      const url = saved.url || URL.createObjectURL(file);
      const meta = p.kind === 'ref' ? await videoMeta(url) : {};
      choose(p.kind, { id: saved.id, name: file.name, url, ...meta });
    } catch (error) { p.error = error.message; p.loading = false; paint(); }
  }
  const videoMeta = url => new Promise(resolve => { const video = document.createElement('video'); video.preload = 'metadata'; video.muted = true; video.onloadedmetadata = () => resolve({ duration: video.duration, width: video.videoWidth, height: video.videoHeight }); video.onerror = () => resolve({}); video.src = url; });
  async function stockSearch() {
    const p = state.picker; p.loading = true; p.chosen = null; p.searched = true; paint();
    try {
      const params = new URLSearchParams({ site: p.site, q: p.query || 'dance' });
      const data = await api(route(`stock/search?${params}`));
      // Dance first: the listing's own words are a first, cheap filter.
      p.results = data.items.sort((a, b) => b.badges.includes('dance') - a.badges.includes('dance'));
    } catch (error) { p.error = error.message; p.results = []; } finally { p.loading = false; paint(); }
    if (p.filter) scanResults();
  }
  // The local AI looks at the first candidates one by one: the GPU does one at a time anyway.
  async function scanResults() {
    const p = state.picker, list = (p.results || []).slice(0, 9);
    for (const item of list) {
      if (state.picker !== p || !p.filter || !p.results.includes(item)) return;
      const key = `${item.site}:${item.id}`; if (p.scans[key]) continue;
      try { p.scans[key] = await api(route(`stock/${item.site}/${item.id}/scan`), { method: 'POST', body: {} }); } catch { p.scans[key] = { badges: [] }; }
      if (state.picker === p) paint();
    }
  }
  async function useHit() {
    const p = state.picker, item = (p.results || []).find(row => row.id === p.chosen); if (!item) return;
    p.importing = true; p.loading = true; paint();
    try {
      const saved = await api(route(`stock/${item.site}/${item.id}/import`), { method: 'POST', body: {} });
      const scan = p.scans[`${item.site}:${item.id}`];
      choose('ref', { id: saved.id, name: `${item.site} #${item.id}`, url: saved.url, duration: item.duration, width: item.width, height: item.height, source: saved.source, badges: scan?.badges || [] });
    } catch (error) { p.error = error.message; p.importing = false; p.loading = false; paint(); }
  }
  async function saveKey() {
    const p = state.picker, input = host.querySelector('[data-key]'), value = input?.value || '';
    if (input) input.value = '';
    try { p.sites = (await api(route(`stock/keys/${p.site}`), { method: 'PUT', body: { key: value } })).items; p.error = ''; } catch (error) { p.error = error.message; }
    paint();
  }
  function choose(kind, value) {
    state.picker = null;
    if (kind === 'base') { state.base = value; state.look = null; lookAtBase(); }
    else { state.ref = value; state.draft.start = 0; if (value.duration) state.draft.seconds = Math.min(30, Math.max(3.4, Math.min(state.draft.seconds, value.duration))); }
    keep(); paint();
  }
  async function lookAtBase() {
    if (!state.base) return;
    state.look = { loading: true }; paint();
    try { state.look = await api(route('look'), { method: 'POST', body: { baseSourceId: state.base.id } }); } catch (error) { state.look = { error: error.message }; }
    paint();
  }

  // --- making ---------------------------------------------------------------------------------------------------------
  async function make() {
    const d = state.draft; state.error = '';
    if (!state.base || !state.ref) { state.error = tr('needInputs'); paint(); return; }
    state.busy = true; paint();
    try {
      const title = `${state.base.name || 'Motion'}`.replace(/\.[a-z0-9]+$/i, '').slice(0, 60);
      state.job = await api(route('jobs'), { method: 'POST', body: { baseSourceId: state.base.id, referenceSourceId: state.ref.id, start: d.start, seconds: d.seconds, width: d.width, height: d.height,
        quality: d.quality, prompt: d.prompt, title, options: d.options, ...(state.ref.source ? { source: state.ref.source } : {}) } });
      state.jobs = [state.job, ...state.jobs]; poll();
    } catch (error) { state.error = error.message; } finally { state.busy = false; paint(); }
  }
  function poll() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!host || !state.job) return;
      try {
        const job = await api(route(`jobs/${state.job.id}`)); const changed = JSON.stringify(job) !== JSON.stringify(state.job);
        state.job = job; state.jobs = state.jobs.map(row => row.id === job.id ? job : row);
        if (changed) paint();
        if (['queued', 'running'].includes(job.status)) poll(); else if (job.status === 'done') toast?.(tr('done'));
      } catch { poll(); }
    }, 2500);
  }

  // --- events ---------------------------------------------------------------------------------------------------------
  function onClick(event) {
    const target = event.target.closest('button, [data-act]'); if (!target || !host.contains(target)) return;
    const d = state.draft;
    if (target.dataset.pick) { openPicker(target.dataset.pick, target.dataset.tab); return; }
    if (target.dataset.tabSwitch) { switchTab(target.dataset.tabSwitch); return; }
    if (target.dataset.seg) {
      const { seg, value } = target.dataset;
      if (seg === 'view') state.view = value;
      else if (seg === 'orientation') { d.orientation = value; [d.width, d.height] = SIZES[value]; }
      else d[seg] = value;
      keep(); paint(); return;
    }
    if (target.dataset.asset) { useAsset(target.dataset.asset); return; }
    if (target.dataset.hit) { state.picker.chosen = target.dataset.hit; paint(); return; }
    if (target.dataset.site) { state.picker.site = target.dataset.site; state.picker.results = []; state.picker.searched = false; paint(); return; }
    if (target.dataset.job) { state.job = state.jobs.find(job => job.id === target.dataset.job) || state.job; paint(); return; }
    const act = target.dataset.act;
    if (act === 'close-picker') { state.picker = null; paint(); }
    else if (act === 'asset-search') { state.picker.assetQuery = host.querySelector('[data-asset-query]')?.value || ''; loadAssets(); }
    else if (act === 'stock-search') { state.picker.query = host.querySelector('[data-stock-query]')?.value || ''; stockSearch(); }
    else if (act === 'use-hit') useHit();
    else if (act === 'save-key') saveKey();
    else if (act === 'make') make();
    else if (act === 'stop' && state.job) api(route(`jobs/${state.job.id}/stop`), { method: 'POST', body: {} }).then(job => { state.job = job; paint(); }).catch(error => { state.error = error.message; paint(); });
  }
  function onChange(event) {
    const target = event.target, d = state.draft;
    if (target.dataset.opt) { d.options[target.dataset.opt] = target.checked; keep(); paint(); }
    else if (target.dataset.num) {
      const value = Number(target.value); if (!Number.isFinite(value)) return;
      if (['width', 'height'].includes(target.dataset.num)) d[target.dataset.num] = Math.min(1280, Math.max(256, Math.round(value / 32) * 32));
      else d[target.dataset.num] = Math.round(value * 10) / 10;
      if (state.ref?.duration && d.start + 0.5 > state.ref.duration) d.start = Math.max(0, state.ref.duration - 0.5);
      keep(); paint();
      if (target.dataset.num === 'start') { const video = host.querySelector('[data-refvideo]'); if (video) video.currentTime = d.start; }
    }
    else if (target.dataset.file) useFile(target.files?.[0]);
    else if (target.dataset.filter !== undefined && state.picker) { state.picker.filter = target.checked; paint(); if (target.checked) scanResults(); }
  }
  function onInput(event) { if (event.target.dataset.prompt !== undefined) { state.draft.prompt = event.target.value; keep(); } }
  function onKey(event) {
    if (event.key === 'Escape' && state.picker) { state.picker = null; paint(); }
    if (event.key === 'Enter' && event.target.matches('[data-stock-query]')) { state.picker.query = event.target.value; stockSearch(); }
    if (event.key === 'Enter' && event.target.matches('[data-asset-query]')) { state.picker.assetQuery = event.target.value; loadAssets(); }
  }

  return {
    async mount(element) {
      host = element; controller = new AbortController();
      try { const saved = JSON.parse(localStorage.getItem(STORAGE) || 'null'); if (saved?.base) state.base = saved.base; if (saved?.ref) state.ref = saved.ref; } catch { /* Fresh start. */ }
      host.addEventListener('click', onClick); host.addEventListener('change', onChange); host.addEventListener('input', onInput); host.addEventListener('keydown', onKey);
      paint();
      try { await findEnvironment(); } catch (error) { state.error = error.message; }
      paint();
      if (state.base && state.env && state.catalog?.ready) lookAtBase();
    },
    unmount() {
      clearTimeout(timer); clearTimeout(catalogTimer); controller?.abort();
      if (host) { host.removeEventListener('click', onClick); host.removeEventListener('change', onChange); host.removeEventListener('input', onInput); host.removeEventListener('keydown', onKey); host.innerHTML = ''; }
      host = null;
    },
  };
}
