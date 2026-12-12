import { getLocale } from './i18n.js';

const L = (ko, en) => getLocale() === 'ko' ? ko : en;
const name = () => L('레미니크', 'Reminique');
const thumbnail = id => '/api/gallery/images/' + encodeURIComponent(id) + '/thumbnail';
const album = () => L('연결된 그림', 'Linked pictures');
const stamp = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString(getLocale(), { year: 'numeric', month: 'short', day: 'numeric' });
};
export const memoryIcon = '<circle cx="6" cy="12" r="2.6"/><circle cx="17" cy="5" r="2"/><circle cx="18" cy="18" r="2.6"/><path d="M8 11C12 11 11 5 15 5M8 13c4 0 4 5 7 5"/>';

function renderLink(item, esc) {
  const talk = item.kind === 'attachment' || item.kind === 'preview';
  const cards = item.connections || [], single = cards.length === 1 ? cards[0] : null;
  const filmPath = to => 'director/film?' + new URLSearchParams({ board: item.owner, card: item.anchor, to });
  const cardName = card => (card.earlier ? L('이전 버전 · ', 'Earlier take · ') : '')
    + (card.title || (card.kind === 'image' ? L('그림', 'Picture') : L('영상', 'Video')));
  const path = talk ? 'synavique/chat?' + new URLSearchParams({ room: item.owner, message: item.anchor })
    : filmPath(single?.id || '');
  const role = {
    attachment: L('내가 보낸 그림', 'Attached by me'),
    preview: L('AI가 보여준 그림', 'Shown by AI'),
    portrait: L('캐릭터 참조', 'Character reference'),
    picture: L('그림 카드', 'Picture card'),
  }[item.kind];
  const date = stamp(item.at);
  const when = !date ? '' : talk ? date : L('영화 수정 ' + date, 'Film edited ' + date);
  const text = talk ? item.label : [item.label || role, single && cardName(single)].filter(Boolean).join(' → ');
  const branches = cards.length > 1 ? `<details><summary>${L('연결된 카드 ' + cards.length + '개', cards.length + ' connected cards')}</summary>
    ${cards.map(card => `<a href="#${esc(filmPath(card.id))}">${esc(cardName(card))}</a>`).join('')}</details>` : '';
  return `<div class="rm-source"><a class="rm-link" href="#${esc(path)}" data-source="${talk ? 'talk' : 'film'}">
    <span class="rm-origin">${talk ? L('시나비크', 'Synavique') : L('필름', 'Film')} · ${role}</span>
    <strong>${esc(item.title || L('제목 없음', 'Untitled'))}</strong>
    ${text ? `<span class="rm-text">${esc(text)}</span>` : ''}
    <small>${esc(when)}${item.previousVersion ? L(' · 첨부 당시와 다른 버전', ' · Version changed since attachment') : ''}</small>
  </a>${branches}</div>`;
}

// The line to each source follows that entry as the list scrolls.
function connect(stage) {
  const image = stage.querySelector('img'), list = stage.querySelector('.rm-links'), svg = stage.querySelector('svg');
  let frame = 0;
  function draw() {
    frame = 0;
    const rect = stage.getBoundingClientRect(), first = image.getBoundingClientRect(), clip = list.getBoundingClientRect();
    if (!rect.width || clip.top >= first.bottom) { svg.replaceChildren(); return; }
    const sx = first.right - rect.left, sy = first.top - rect.top + first.height / 2;
    const lines = [];
    for (const link of list.querySelectorAll('.rm-link')) {
      const box = link.getBoundingClientRect(), cy = box.top + 22;
      if (cy < clip.top || cy > clip.bottom) continue;
      const x = box.left - rect.left + 3, y = cy - rect.top, dx = (x - sx) * .54;
      lines.push(`<path data-source="${link.dataset.source}" d="M${sx},${sy} C${sx + dx},${sy} ${x - dx},${y} ${x},${y}"/>`);
    }
    svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
    svg.innerHTML = lines.join('');
  }
  function schedule() { if (!frame) frame = requestAnimationFrame(draw); }
  const observer = new ResizeObserver(schedule);
  const settle = () => stage.classList.add('rm-drawn');
  svg.addEventListener('animationend', settle, { once: true });
  list.addEventListener('scroll', settle, { once: true });
  list.addEventListener('toggle', settle, { capture: true, once: true });
  observer.observe(stage); observer.observe(image); observer.observe(list);
  for (const details of list.querySelectorAll('details')) observer.observe(details);
  list.addEventListener('scroll', schedule);
  schedule();
  return () => { cancelAnimationFrame(frame); observer.disconnect(); list.removeEventListener('scroll', schedule); };
}

export function openReminique({ id = '', esc, signal }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'reminique';
  dialog.setAttribute('aria-label', name());
  dialog.innerHTML = `<header><h2><svg aria-hidden="true" viewBox="0 0 24 24">${memoryIcon}</svg>${name()}</h2>
    <button type="button" data-album>${album()}</button>
    <button type="button" data-close aria-label="${L('닫기', 'Close')}">×</button></header>
    <section aria-live="polite"></section>`;
  const body = dialog.querySelector('section'), back = dialog.querySelector('[data-album]');
  let controller, disconnect, current = id, excluded = false, page = 0;
  const pages = [];
  function dispose() {
    controller?.abort(); disconnect?.(); signal.removeEventListener('abort', dispose);
    dialog.close(); dialog.remove();
  }
  signal.addEventListener('abort', dispose, { once: true });
  dialog.addEventListener('close', dispose, { once: true });
  function render(data) {
    excluded = data.excluded;
    const next = (pages.length ? `<button type="button" data-prev>${L('이전', 'Previous')}</button>` : '')
      + (data.next == null ? '' : `<button type="button" data-next="${data.next}">${L('다음', 'Next')}</button>`);
    if (!current) {
      body.innerHTML = `<h3>${album()}</h3><div class="rm-pictures">${data.items.map(item =>
        `<button type="button" data-picture="${esc(item.id)}"><img src="${thumbnail(item.id)}" loading="lazy" alt=""><span>${esc(item.name)}</span></button>`
      ).join('')}${next}</div>`;
      if (!data.items.length && !next) body.innerHTML += `<p class="rm-empty">${L('시나비크에서 라이브러리 그림을 첨부하거나 필름에 놓으면 여기에 모여요.', 'Attach a library picture in Synavique or place it in a film to see it here.')}</p>`;
      return;
    }
    const empty = excluded ? L('이 그림의 연결은 숨겨져 있어요. 원본과 대화는 그대로예요.', 'Links for this picture are hidden. Your picture and conversations are unchanged.')
      : L('시나비크 대화나 필름에서 이 그림과 연결된 기록을 찾지 못했어요.', 'No linked Synavique messages or film cards found for this picture.');
    body.innerHTML = `<div class="rm-stage">
      <figure><img src="${thumbnail(current)}" alt=""><figcaption>${esc(data.name)}</figcaption></figure>
      <svg aria-hidden="true"></svg>
      <div class="rm-links">${data.items.map(item => renderLink(item, esc)).join('') || `<p>${empty}</p>`}${next}</div>
    </div><footer><button type="button" data-exclude>${excluded ? L('다시 연결하기', 'Restore links') : L('이 그림을 레미니크에서 제외', 'Exclude this picture from Reminique')}</button></footer>`;
    if (data.items.length) disconnect = connect(body.querySelector('.rm-stage'));
  }
  async function load(asset, offset = 0, toggle = false) {
    disconnect?.(); controller?.abort();
    if (current !== asset || toggle) pages.length = 0;
    controller = new AbortController();
    const request = controller.signal;
    current = asset; page = offset;
    back.hidden = !asset;
    body.innerHTML = `<p class="rm-empty">${L('연결을 찾는 중…', 'Finding links…')}</p>`;
    const url = '/api/reminique/images' + (asset ? '/' + encodeURIComponent(asset) : '');
    try {
      if (toggle) {
        const saved = await fetch(url, { method: 'PUT', signal: request, headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify({ excluded: !excluded }) });
        if (!saved.ok) throw new Error();
      }
      const res = await fetch(url + '?offset=' + offset, { signal: request, cache: 'no-store' });
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!request.aborted) render(data);
    } catch {
      if (!request.aborted) body.innerHTML = `<p class="rm-empty">${L('연결을 불러오지 못했어요.', 'Could not load links.')} <button type="button" data-retry>${L('다시 확인', 'Check again')}</button></p>`;
    }
  }
  dialog.addEventListener('click', event => {
    const el = event.target.closest('button,a');
    if (!el) return;
    if (el.matches('a,[data-close]')) dialog.close();
    else if (el === back) void load('');
    else if (el.hasAttribute('data-picture')) void load(el.dataset.picture);
    else if (el.hasAttribute('data-exclude')) void load(current, 0, true);
    else if (el.hasAttribute('data-retry')) void load(current, page);
    else if (el.hasAttribute('data-next')) { pages.push(page); void load(current, Number(el.dataset.next)); }
    else if (el.hasAttribute('data-prev')) void load(current, pages.pop());
  });
  document.body.append(dialog); dialog.showModal();
  void load(id);
}
