import { registerMessages, t } from './i18n.js';
import { mountCharacterScene } from './character-stage-scene.js';

// Character's room once the face is chosen: one person stands under one lamp. The pictures a video takes of them are not
// laid out as pictures — they are how near you stand (whole body, upper body, face) and which side you see (front, back).
// Walking closer or turning them changes the view; close to the face you hear their voice. A view with no picture yet
// stands there as the figure of light the character began as. Only presentation lives here: the page gives the data and
// handles every action (each control carries the attributes the studio already listens to).

registerMessages('characterRoom', {
  en: {
    kicker: 'Character', stops: 'How near you stand', face: 'Face', upper: 'Upper body', full: 'Whole body', bare: 'Bare body',
    front: 'Front', back: 'Back', turn: 'Turn them round', optional: 'optional',
    stateReady: 'in use', stateWaiting: 'not confirmed yet', stateEmpty: 'no picture yet', stateMaking: 'being made…',
    hint: 'Wheel — walk closer · drag sideways — turn them round', voice: 'Voice', voiceNone: 'No voice yet', play: 'Hear the voice', pause: 'Stop',
    alike: 'alike to the chosen face', empty: 'No picture from here yet', emptyBare: 'This one is optional: bring your own picture, or have one made.',
    lineup: 'Stand them side by side',
    pickKicker: '1 · The face', pickTitle: 'Which one is this person?', pickHelp: 'Tap someone standing behind to bring them forward.', pickWaiting: 'They step into the light as they are made.',
    makeBody: 'Make the {count} pictures still missing', makeOne: 'Make only this one', makeBodyHelp: 'Made one after another, up to three tries each. The try most like the chosen face is put in use; one that is not alike enough is left for you to confirm.',
    lineNone: 'no picture yet', lineWaiting: 'not confirmed', linePeople: 'Every view, side by side',
    pickMore: 'Call {count} more', pickSentence: 'Change the sentence', pickChoose: 'This face', pickNote: 'The face you choose is what every later picture is held to.', pickPeople: 'The people to choose from',
  },
  ko: {
    kicker: '캐릭터', stops: '서 있는 거리', face: '얼굴', upper: '상반신', full: '전신', bare: '맨몸',
    front: '앞', back: '뒤', turn: '돌려 세우기', optional: '선택',
    stateReady: '사용 중', stateWaiting: '아직 확정 전', stateEmpty: '아직 사진 없음', stateMaking: '만드는 중…',
    hint: '휠 — 다가가기 · 옆으로 끌기 — 돌려 세우기', voice: '목소리', voiceNone: '아직 목소리가 없어요', play: '목소리 듣기', pause: '멈추기',
    alike: '기준 얼굴과 닮은 정도', empty: '이 자리의 사진이 아직 없어요', emptyBare: '선택 사진이에요. 직접 넣거나 만들 수 있어요.',
    lineup: '나란히 세워 보기',
    pickKicker: '1 · 얼굴', pickTitle: '누가 이 사람인가요?', pickHelp: '뒤에 선 사람을 누르면 앞으로 나옵니다.', pickWaiting: '만들어지는 대로 빛 속으로 걸어 나와요.',
    makeBody: '남은 사진 {count}장 만들기', makeOne: '이 자리만 만들기', makeBodyHelp: '한 장씩 차례로, 장마다 최대 세 번 만듭니다. 기준 얼굴과 가장 닮은 것을 사용하고, 충분히 닮지 않으면 직접 확정하도록 남겨 둡니다.',
    lineNone: '아직 없음', lineWaiting: '확정 전', linePeople: '모든 시점을 나란히',
    pickMore: '{count}명 더 부르기', pickSentence: '문장 고치기', pickChoose: '이 얼굴로', pickNote: '고른 얼굴이 이 사람의 기준이 됩니다.', pickPeople: '고를 사람들',
  },
});
export const rr = (key, values) => t('characterRoom.' + key, values);

// Nearest first, as the list reads; `at` is the distance the stage uses (0 whole body, 1 upper body, 2 face, 3 bare body).
export const ROOM_STOPS = [
  { key: 'face', at: 2, front: 'portrait', back: '' },
  { key: 'upper', at: 1, front: 'front', back: 'back' },
  { key: 'full', at: 0, front: 'fullbody', back: 'fullbodyBack' },
  { key: 'bare', at: 3, front: 'bodyFront', back: 'bodyBack', optional: true },
];
export const ROOM_ROLES = ROOM_STOPS.flatMap(stop => [stop.front, stop.back]).filter(Boolean);
export function roomPlace(role) {
  for (const stop of ROOM_STOPS) {
    if (stop.front === role) return { at: stop.at, side: 'front', stop };
    if (stop.back === role) return { at: stop.at, side: 'back', stop };
  }
  return { at: 0, side: 'front', stop: ROOM_STOPS[2] };
}
const WALK = [0, 1, 2];
const stopAt = at => ROOM_STOPS.find(stop => stop.at === at);

/**
 * The room. ctx: { id, name, summary, role, esc, icon, cutUrl(row), rawUrl(row), refs, state(role) -> 'ready'|'waiting'|'empty'|'making',
 * score (number|null, of the view in front), shown (row in front, may be a try), voice: { url, text } | null, note (html),
 * voiceLinks (html under the voice), finder (html: the voice finder, standing where the heard line would) }
 */
export function characterRoomView(ctx) {
  const { esc, icon, refs, role } = ctx, place = roomPlace(role), other = place.side === 'front' ? place.stop.back : place.stop.front;
  const layers = ROOM_STOPS.flatMap(stop => [['front', stop.front], ['back', stop.back]].filter(([, name]) => name).map(([side, name]) => {
    const row = name === role && ctx.shown ? ctx.shown : refs[name];
    return row?.assetId ? `<img class="cr-layer" data-at="${stop.at}" data-side="${side}" data-raw="${esc(ctx.rawUrl(row))}" src="${esc(ctx.cutUrl(row))}" alt="" draggable="false">` : '';
  })).join('');
  const stops = ROOM_STOPS.map(stop => {
    const to = place.side === 'back' && stop.back ? stop.back : stop.front, on = stop.at === place.at, state = ctx.state(on ? role : to);
    const label = on ? rr('state' + state[0].toUpperCase() + state.slice(1)) : stop.optional ? rr('optional') : '';
    return `<button type="button" class="cr-stop${on ? ' is-on' : ''}${stop.optional ? ' is-optional' : ''}" data-cs-action="inspect-reference" data-role="${to}" aria-pressed="${on}"><b>${esc(rr(stop.key))}</b><small data-state="${state}">${esc(label)}</small></button>`;
  }).join('');
  const go = ROOM_ROLES.map(name => `<button type="button" data-cr-go="${name}" data-cs-action="inspect-reference" data-role="${name}" tabindex="-1"></button>`).join('');
  const turn = other ? `<button type="button" class="cr-turn" data-cs-action="inspect-reference" data-role="${other}" aria-label="${esc(rr('turn'))}" title="${esc(rr('turn'))}"><b${place.side === 'front' ? ' class="is-on"' : ''}>${esc(rr('front'))}</b><i></i><b${place.side === 'back' ? ' class="is-on"' : ''}>${esc(rr('back'))}</b></button>` : '';
  const voice = ctx.voice
    ? `<div class="cr-says"><button type="button" class="cr-play" data-cr-play aria-label="${esc(rr('play'))}" title="${esc(rr('play'))}"></button><span><small>${esc(rr('voice'))}</small>${ctx.voice.text ? `<b>“${esc(ctx.voice.text)}”</b>` : ''}</span><audio data-cr-voice preload="none" src="${esc(ctx.voice.url)}"></audio></div>${ctx.voiceLinks ? `<div class="cs-note-links cr-voice-links">${ctx.voiceLinks}</div>` : ''}`
    : `<div class="cr-says is-none"><span><small>${esc(rr('voice'))}</small><b>${esc(rr('voiceNone'))}</b></span></div>${ctx.voiceLinks ? `<div class="cs-note-links cr-voice-links">${ctx.voiceLinks}</div>` : ''}`;
  const heard = `<section class="cr-heard" aria-hidden="true">${ctx.voice?.text ? `<p>“${esc(ctx.voice.text)}”</p>` : ''}${ctx.voice ? `<div class="cr-wave">${Array.from({ length: 44 }, (_, n) => `<i style="--n:${n};--h:${Math.round(6 + 24 * Math.abs(Math.sin(n * .55) * Math.cos(n * .17 + 1)))}"></i>`).join('')}</div>` : ''}${ctx.score !== null && ctx.score !== undefined ? `<div class="cr-alike">${esc(rr('alike'))}<b>${Number(ctx.score).toFixed(2)}</b></div>` : ''}</section>`;
  const empty = `<p class="cr-none">${esc(rr(place.stop.optional ? 'emptyBare' : 'empty'))}</p>`;
  return `<div class="cr-room" data-cr-room data-character="${esc(ctx.id)}" data-at="${place.at}" data-side="${place.side}" data-empty="true" data-making="${ctx.state(role) === 'making'}"${ctx.finder ? ' data-voices="on"' : ''}>
    <div class="cr-scene" data-cs-scene aria-hidden="true"><canvas></canvas></div>
    <div class="cr-lamp" aria-hidden="true"></div>
    <p class="cr-name" aria-hidden="true">${esc(ctx.name)}</p>
    <div class="cr-body" data-cr-body tabindex="0" aria-label="${esc(ctx.name + ' · ' + rr(place.stop.key) + ' · ' + rr(place.side))}"><span class="cs-stage-spot cr-spot" aria-hidden="true"></span>${layers}<i class="cr-scan" aria-hidden="true"></i></div>
    ${empty}${ctx.finder || heard}${turn}
    <nav class="cr-walk" aria-label="${esc(rr('stops'))}"><p class="cr-kicker">${esc(rr('kicker'))}</p><p class="cr-is">${esc(ctx.summary)}</p><div class="cr-stops">${stops}</div>${voice}${ctx.note}</nav>
    <p class="cr-hint" aria-hidden="true">${esc(rr('hint'))}</p><span class="cr-go" hidden>${go}</span>
  </div>`;
}

// Where we stood before the page repainted, so the camera glides from there instead of jumping; and which pictures have
// already arrived, so a repaint does not make them fade in again.
let last = null, wheeled = 0;
const arrived = new Set();

/** After every paint. Returns a stop function. */
export function mountCharacterRoom(host, { build } = {}) {
  const room = host?.querySelector('[data-cr-room]');
  if (!room) return () => {};
  const scene = mountCharacterScene(room), body = room.querySelector('[data-cr-body]'), layers = [...room.querySelectorAll('.cr-layer')];
  const now = { id: room.dataset.character, at: room.dataset.at, side: room.dataset.side };
  const shown = () => layers.find(layer => layer.dataset.at === now.at && layer.dataset.side === now.side);
  const sync = () => {
    const layer = shown(), empty = !layer || !layer.classList.contains('is-in');
    room.dataset.empty = String(empty); room.dataset.missing = String(!layer);
    scene.update({ mode: empty ? 'who' : 'chosen', build });
  };
  for (const layer of layers) {
    const ready = () => { arrived.add(layer.currentSrc || layer.src); layer.classList.add('is-in'); sync(); };
    // (No cut-out to be had: the picture stands as it was taken, on its own backdrop.)
    const fail = () => { if (layer.dataset.raw && !layer.classList.contains('is-raw')) { layer.classList.add('is-raw'); layer.src = layer.dataset.raw; } };
    layer.addEventListener('load', ready); layer.addEventListener('error', fail);
    if (arrived.has(layer.src) || (layer.complete && layer.naturalWidth)) layer.classList.add('is-in');
  }
  const moved = Boolean(last && last.id === now.id && (last.at !== now.at || last.side !== now.side));
  if (moved) {
    room.dataset.at = last.at; room.dataset.side = last.side; room.dataset.move = ''; void room.offsetWidth;
    room.dataset.move = last.at === now.at ? 'turn' : 'walk'; room.dataset.at = now.at; room.dataset.side = now.side;
  }
  const came = moved && last.at !== now.at;
  last = now; sync();

  const go = role => { if (role) room.querySelector('[data-cr-go="' + role + '"]')?.click(); };
  const walk = step => {
    const index = WALK.indexOf(Number(now.at)); if (index < 0) { if (step < 0) go(stopAt(0).front); return; }
    const stop = stopAt(WALK[Math.max(0, Math.min(WALK.length - 1, index + step))]);
    if (stop.at !== Number(now.at)) go(now.side === 'back' && stop.back ? stop.back : stop.front);
  };
  const turn = () => { const stop = stopAt(Number(now.at)); go(now.side === 'front' ? stop.back : stop.front); };
  const wheel = event => {
    if (event.target.closest('.cr-walk')) return;
    event.preventDefault(); const time = Date.now(); if (time - wheeled < 650 || Math.abs(event.deltaY) < 4) return; wheeled = time;
    walk(event.deltaY < 0 ? 1 : -1);
  };
  room.addEventListener('wheel', wheel, { passive: false });
  // The name on the wall follows the name being typed in the dock.
  const wall = room.querySelector('.cr-name'), named = event => { if (wall && event.target?.matches?.('[data-cs-name]')) wall.textContent = event.target.value.trim(); };
  host.addEventListener('input', named);
  let from = null;
  body.addEventListener('pointerdown', event => { if (event.button === 0) from = event.clientX; });
  body.addEventListener('pointerup', event => { const dx = from === null ? 0 : event.clientX - from; from = null; if (Math.abs(dx) > 40) setTimeout(turn, 0); });
  body.addEventListener('pointercancel', () => { from = null; });
  body.addEventListener('keydown', event => {
    if (event.key === 'ArrowUp') { event.preventDefault(); walk(1); } else if (event.key === 'ArrowDown') { event.preventDefault(); walk(-1); }
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); turn(); }
  });
  // The voice: a play button beside the list, and heard on arriving at the face.
  const audio = room.querySelector('[data-cr-voice]'), play = room.querySelector('[data-cr-play]');
  if (audio && play) {
    const say = on => { room.dataset.say = on ? 'on' : ''; play.setAttribute('aria-label', rr(on ? 'pause' : 'play')); play.title = rr(on ? 'pause' : 'play'); };
    audio.addEventListener('play', () => say(true)); audio.addEventListener('pause', () => say(false)); audio.addEventListener('ended', () => say(false));
    play.addEventListener('click', () => { if (audio.paused) { audio.currentTime = 0; audio.play().catch(() => {}); } else audio.pause(); });
    if (came && now.at === '2' && now.side === 'front') audio.play().catch(() => {});
  }
  return () => { scene.stop(); audio?.pause(); room.removeEventListener('wheel', wheel); host.removeEventListener('input', named); };
}

/**
 * Choosing the face, in the same room: the people made from the sentence stand under the lamp, one in front and the others
 * behind in the dark; whoever is tapped steps forward. Returns what stands on the stage (the page adds its dock).
 * ctx: { id, name, faces: [{ assetId, recipeName }], front (assetId), label(index), cutUrl, rawUrl, esc, count, running, busy, blocked }
 */
export function characterPickView(ctx) {
  const { esc, faces } = ctx, at = Math.max(0, faces.findIndex(row => row.assetId === ctx.front)), n = faces.length;
  const people = faces.map((row, index) => `<button type="button" class="cr-cand" data-p="${(index - at + n) % n}" data-id="${esc(row.assetId)}" data-cs-action="candidate-look" aria-label="${esc(ctx.label(index))}"${index === at ? ' tabindex="-1"' : ''}><img data-raw="${esc(ctx.rawUrl(row))}" src="${esc(ctx.cutUrl(row))}" alt="" draggable="false"></button>`).join('');
  const rows = faces.map((row, index) => `<button type="button" class="cr-stop${index === at ? ' is-on' : ''}" data-cs-action="candidate-look" data-id="${esc(row.assetId)}" aria-pressed="${index === at}"><b>${esc(ctx.label(index))}</b>${row.recipeName ? `<small>${esc(row.recipeName)}</small>` : ''}</button>`).join('');
  const acts = ctx.running ? '' : `<div class="cs-note-links cr-acts"><button type="button" class="cs-note-link" data-cs-action="generate"${ctx.blocked ? ' disabled' : ''}>${esc(rr('pickMore', { count: ctx.count }))}</button><button type="button" class="cs-note-link" data-cs-action="step" data-index="0"${ctx.busy ? ' disabled' : ''}>${esc(rr('pickSentence'))}</button></div>`;
  return `<div class="cr-pick" data-cr-pick data-character="${esc(ctx.id)}" data-empty="true">
    <div class="cr-lamp" aria-hidden="true"></div>
    <p class="cr-name" aria-hidden="true">${esc(ctx.name)}</p>
    <div class="cr-body cr-cands" role="group" aria-label="${esc(rr('pickPeople'))}"><span class="cs-stage-spot cr-spot" aria-hidden="true"></span>${people}</div>
    <nav class="cr-walk"><p class="cr-kicker">${esc(rr('pickKicker'))}</p><h2>${esc(rr('pickTitle'))}</h2><p class="cr-is">${esc(rr(n ? 'pickHelp' : 'pickWaiting'))}</p><div class="cr-stops">${rows}</div>${acts}</nav>
  </div>`;
}

let stood = null;
/** After every paint of the choosing step. `scene` is the stage's figure of light: it stands until someone is there. */
export function mountCharacterPick(host, scene, { build } = {}) {
  const pick = host?.querySelector('[data-cr-pick]');
  if (!pick) return;
  const people = [...pick.querySelectorAll('.cr-cand')];
  const sync = () => {
    const empty = !people.some(node => node.dataset.p === '0' && node.classList.contains('is-in'));
    pick.dataset.empty = String(empty); scene?.update({ mode: empty ? 'who' : 'chosen', build });
  };
  for (const node of people) {
    const img = node.firstElementChild;
    const ready = () => { arrived.add(img.currentSrc || img.src); node.classList.add('is-in'); sync(); };
    img.addEventListener('load', ready);
    img.addEventListener('error', () => { if (img.dataset.raw && !node.classList.contains('is-raw')) { node.classList.add('is-raw'); img.src = img.dataset.raw; } });
    if (arrived.has(img.src) || (img.complete && img.naturalWidth)) node.classList.add('is-in');
  }
  // Someone stepped forward: everyone moves from where they stood, instead of the picture jumping.
  const now = { id: pick.dataset.character, places: Object.fromEntries(people.map(node => [node.dataset.id, node.dataset.p])) };
  if (stood && stood.id === now.id && people.some(node => stood.places[node.dataset.id] !== undefined && stood.places[node.dataset.id] !== node.dataset.p)) {
    for (const node of people) if (stood.places[node.dataset.id] !== undefined) node.dataset.p = stood.places[node.dataset.id];
    void pick.offsetWidth;
    for (const node of people) node.dataset.p = now.places[node.dataset.id];
  }
  stood = now; sync();
}

// Farthest first, as they stand from left to right; how tall each stands says how near they are.
const LINE_ORDER = ['bodyBack', 'bodyFront', 'fullbodyBack', 'fullbody', 'back', 'front', 'portrait'];
const LINE_SCALE = { bodyBack: .7, bodyFront: .7, fullbodyBack: .7, fullbody: .7, back: .85, front: .85, portrait: 1 };
const LINE_OVERLAP = .2;

/**
 * Every view at once, in the same room: the person stands at each distance in one row, farthest on the left and nearest on
 * the right, so one look says whether they are the same person all the way. Tapping one walks up to them.
 * ctx: { id, name, roles: [role], refs, label(role), score(role) -> text, cutUrl, rawUrl, esc }
 */
export function characterLineView(ctx) {
  const { esc, refs } = ctx, roles = LINE_ORDER.filter(role => ctx.roles.includes(role));
  const k = roles.reduce((sum, role) => sum + LINE_SCALE[role] * (2 / 3) * (1 - LINE_OVERLAP), 0) + (2 / 3) * LINE_OVERLAP;
  const people = roles.map((role, index) => {
    const row = refs[role], near = LINE_SCALE[role] === 1 ? 'face' : LINE_SCALE[role] > .8 ? 'upper' : 'full';
    const note = !row ? `<em>${esc(rr('lineNone'))}</em>` : !row.approved ? `<em>${esc(rr('lineWaiting'))}</em>` : ctx.score(role) ? `<small>${esc(ctx.score(role))}</small>` : '';
    return `<figure class="cr-line-fig${row ? '' : ' is-none'}" data-role="${role}" data-near="${near}" style="--s:${LINE_SCALE[role]};--i:${index}"><button type="button" data-cs-action="review-open" data-role="${role}" aria-label="${esc(ctx.label(role))}">${row ? `<img data-raw="${esc(ctx.rawUrl(row))}" src="${esc(ctx.cutUrl(row))}" alt="" draggable="false">` : '<i aria-hidden="true"></i>'}</button><figcaption><b>${esc(ctx.label(role))}</b>${note}</figcaption></figure>`;
  }).join('');
  return `<div class="cr-line" data-cr-line data-character="${esc(ctx.id)}">
    <div class="cr-lamp" aria-hidden="true"></div>
    <p class="cr-name" aria-hidden="true">${esc(ctx.name)}</p>
    <div class="cr-line-row" style="--k:${k.toFixed(3)}" role="group" aria-label="${esc(rr('linePeople'))}">${people}</div>
  </div>`;
}
/** After every paint of the row: pictures come in as they load; one that cannot be cut out stands as a print. */
export function mountCharacterLine(host) {
  for (const img of host?.querySelectorAll('[data-cr-line] .cr-line-fig img') || []) {
    const fig = img.closest('.cr-line-fig');
    img.addEventListener('load', () => { arrived.add(img.currentSrc || img.src); fig.classList.add('is-in'); });
    img.addEventListener('error', () => { if (img.dataset.raw && !fig.classList.contains('is-raw')) { fig.classList.add('is-raw'); img.src = img.dataset.raw; } });
    if (arrived.has(img.src) || (img.complete && img.naturalWidth)) fig.classList.add('is-in', 'is-here');
  }
}
