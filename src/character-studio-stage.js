import { registerMessages, t } from './i18n.js';
import { pageZoom } from './ui-geometry.js';

// Character's stage once the face is chosen: the person stands in a pool of light with every view of them on a ring of
// cameras on the floor (a picture where one was taken, a lens mark where none yet); the note beside them says how the view
// in front of us fares and what can be done with it. The same stage lines every view up on one paper band, and holds what
// using them needs. Only presentation lives here: the page builds the markup with its own data and actions.

registerMessages('characterStudioStage', {
  en: {
    modes: 'What is on the stage', modeStudio: 'Views', modeLineup: 'Side by side', modeUse: 'Use',
    more: 'More', firstLook: 'The look it was made from', faceCandidates: 'The face candidates', back: 'Back to the stage',
    group_base: 'View', group_expression: 'Expression · pose', group_body: 'Body · optional',
    scoreHelp: 'alike to the chosen face', scoreHelpBack: 'checked by AI against the front', scoreNone: 'no score yet',
    emptyTitle: 'Not taken yet', emptyHelp: 'This camera has not taken its picture. Take it here, or bring one from your assets.',
    making: 'Taking it now…', compare: 'Next to the chosen face', turnHint: 'Drag sideways to turn the head',
    emptyCount: '{count} empty', emptyNone: 'Every camera has its picture', stageHelp: 'Click a picture on the floor to bring it forward · an empty mark has no picture yet',
    lineHelp: 'One person, one body: every view at one size', useHelp: 'Where they go next, and what they bring',
    compareTitle: '{view} next to the chosen face', lineBase: '{count} views', lineBody: 'With body ({count})', archiveHelp: 'What was decided before the face was chosen: it stays as it was.',
  },
  ko: {
    modes: '무대에 보일 것', modeStudio: '시점', modeLineup: '나란히', modeUse: '쓰기',
    more: '더 보기', firstLook: '처음 정한 모습', faceCandidates: '얼굴 후보들', back: '무대로 돌아가기',
    group_base: '기본 시점', group_expression: '표정 · 자세', group_body: '몸 · 선택',
    scoreHelp: '기준 얼굴과 닮은 정도', scoreHelpBack: 'AI가 앞모습과 비교', scoreNone: '아직 점수 없음',
    emptyTitle: '아직 찍지 않은 자리', emptyHelp: '이 카메라는 아직 사진이 없어요. 여기서 찍거나, 자산에서 가져올 수 있어요.',
    making: '지금 찍는 중…', compare: '기준 얼굴과 나란히', turnHint: '좌우로 끌어 고개를 돌려 보세요',
    emptyCount: '빈 자리 {count}곳', emptyNone: '모든 카메라에 사진이 있어요', stageHelp: '바닥의 사진을 누르면 앞으로 나와요 · 빈 표시는 아직 사진이 없는 자리예요',
    lineHelp: '같은 사람, 같은 몸인지 같은 크기로 나란히 봐요', useHelp: '이 캐릭터를 어디에 쓰고, 무엇을 함께 가져갈지',
    compareTitle: '{view} · 기준 얼굴과 나란히', lineBase: '기본 {count}장', lineBody: '몸 포함 {count}장', archiveHelp: '얼굴을 정하기 전에 정한 것들이에요. 그대로 남아 있어요.',
  },
});
export const ss = (key, values) => t('characterStudioStage.' + key, values);

// Around the ring, starting just left of the front and going round the back: the faces at the front left, the backs at the
// back, the bodies at the front right. A gap stays open at the very front, under the person's feet.
export const STUDIO_RING_ORDER = ['portrait', 'smile', 'talking', 'hands', 'back', 'fullbodyBack', 'bodyBack', 'bodyFront', 'seated', 'fullbody', 'front'];
export function studioRingPlaces(roles) {
  const gap = .95, n = roles.length, step = (2 * Math.PI - gap) / Math.max(1, n - 1);
  return roles.map((role, index) => {
    const a = Math.PI / 2 + gap / 2 + index * step, x = Math.cos(a), y = Math.sin(a);
    return { role, x: +x.toFixed(4), y: +y.toFixed(4), depth: +((y + 1) / 2).toFixed(3) };
  });
}

// What was where before a repaint, so that what moved can glide to where it is now.
let flight = null, lastShown = '';
/** Called before the page replaces the stage: a picture clicked on the floor remembers where it was. */
export function noteStudioFlight(node) {
  const item = node?.closest?.('.cs-ring-item,.cs-lineup-figure'), image = item?.querySelector('img');
  flight = image ? { role: item.dataset.role, rect: image.getBoundingClientRect(), at: performance.now() } : null;
}

/**
 * After every paint: the picture in front develops when it is new, flies up from the floor when it was clicked there, and
 * can be turned when it is the face and an angle set exists. Returns a stop function.
 */
export function mountStudioStage(root) {
  const stage = root?.querySelector('.cs-studio-stage');
  if (!stage) { lastShown = ''; return () => {}; }
  const person = stage.querySelector('.cs-person-img'), stops = [];
  const reduced = Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches) || typeof person?.animate !== 'function';
  if (person) {
    const key = stage.dataset.mode + '|' + person.dataset.role + '|' + person.dataset.asset;
    const fresh = key !== lastShown; lastShown = key;
    const from = flight && flight.role === person.dataset.role && performance.now() - flight.at < 4000 ? flight : null; flight = null;
    if (fresh && !reduced) {
      const play = () => {
        const to = person.getBoundingClientRect();
        if (from && to.width) {
          const z = pageZoom(), dx = (from.rect.left + from.rect.width / 2 - (to.left + to.width / 2)) / z, dy = (from.rect.top + from.rect.height / 2 - (to.top + to.height / 2)) / z, k = from.rect.height / to.height;
          person.animate([{ transform: `translate(${dx}px,${dy}px) scale(${k})`, opacity: .6, filter: 'brightness(1.3)' }, { transform: 'none', opacity: 1, filter: 'none' }], { duration: 620, easing: 'cubic-bezier(.2,.8,.2,1)' });
        } else person.animate([{ opacity: 0, filter: 'blur(10px) brightness(1.6)', transform: 'scale(.975)' }, { opacity: 1, filter: 'none', transform: 'none' }], { duration: 900, easing: 'cubic-bezier(.2,.8,.2,1)' });
      };
      if (person.complete && person.naturalWidth) play(); else person.addEventListener('load', play, { once: true });
    }
    // The face turns: dragging sideways walks through the angle pictures, one every 28 px.
    const turns = (() => { try { return JSON.parse(person.dataset.turn || '[]'); } catch { return []; } })();
    if (turns.length > 1) {
      const dots = stage.querySelector('[data-cs-turn-dots]'), front = Math.max(0, turns.findIndex(row => row.front));
      let at = front, drag = null;
      const show = index => { at = index; person.src = turns[index].url; if (dots) [...dots.children].forEach((dot, i) => dot.classList.toggle('is-on', i === index)); };
      const down = event => { if (event.button !== 0) return; drag = { x: event.clientX, at }; person.setPointerCapture(event.pointerId); person.classList.add('is-turning'); event.preventDefault(); };
      const move = event => { if (!drag) return; const next = Math.max(0, Math.min(turns.length - 1, drag.at + Math.round((event.clientX - drag.x) / 28))); if (next !== at) show(next); };
      const up = () => { if (!drag) return; drag = null; person.classList.remove('is-turning'); };
      const key2 = event => { if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); show(Math.max(0, Math.min(turns.length - 1, at + (event.key === 'ArrowRight' ? 1 : -1)))); } };
      person.addEventListener('pointerdown', down); person.addEventListener('pointermove', move); person.addEventListener('pointerup', up); person.addEventListener('pointercancel', up); person.addEventListener('keydown', key2);
      stops.push(() => { person.removeEventListener('pointerdown', down); person.removeEventListener('pointermove', move); person.removeEventListener('pointerup', up); person.removeEventListener('pointercancel', up); person.removeEventListener('keydown', key2); });
    }
  }
  // The More menu closes when anything else is clicked.
  const outside = event => { for (const menu of stage.querySelectorAll('.cs-more[open]')) if (!menu.contains(event.target)) menu.open = false; };
  stage.ownerDocument.addEventListener('pointerdown', outside, true); stops.push(() => stage.ownerDocument.removeEventListener('pointerdown', outside, true));
  return () => stops.forEach(stop => stop());
}
