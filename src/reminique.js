import { getLocale } from '../shared/i18n.js';
import { mountPictureKnowledge } from './reminique-knowledge.js';
import { mountAssetKnowledge } from './reminique-assets.js';

const L = (ko, en) => getLocale() === 'ko' ? ko : en;
const name = () => L('레미니크', 'Reminique');
const thumbnail = id => '/api/gallery/images/' + encodeURIComponent(id) + '/thumbnail';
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
    attachment: L('내가 보낸 자료', 'Attached by me'),
    preview: L('AI가 보여준 자료', 'Shown by AI'),
    sound: L('오디오 카드','Audio card'),
    video: L('영상 카드','Video card'),
    kept: L('보관한 결과','Kept result'),
    made: L('카드 출력','Card output'), earlier: L('이전 버전','Earlier take'),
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
  const image = stage.querySelector('.rm-art'), list = stage.querySelector('.rm-links'), svg = stage.querySelector(':scope > svg');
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

// Keep the role vocabulary at the presentation boundary.
const words = {
  all:['전체','All'], works:['저장한 작업','Saved works'], image:['이미지','Image'], video:['영상','Video'], audio:['음악·음성','Audio'],
  voice:['음성','Voice'], music:['음악','Music'], motion:['동작','Motion'], character:['캐릭터','Character'], edit:['영상 편집','Video edit'],
  director:['디렉터','Director'], canvas:['필름','Film'], imageEdit:['이미지 편집','Image edit'], editSave:['영상 편집','Video edit'],
  videoSave:['영상 만들기','Video generation'], motionSave:['동작 따라하기','Motion transfer'], musicSave:['음악 만들기','Music generation'],
  voiceSave:['음성 만들기','Voice generation'], radioSave:['라디오 드라마','Radio drama'], filmSave:['영상 내보내기','Film export'],
  musicVideo:['뮤직비디오','Music video'], assembly:['영상 조립','Assembly'],
  earlier:['이전 버전','Earlier take'], job:['생성 작업의 출력 위치','Job output location'], original:['원본','Original'], end:['마지막 프레임','Last frame'], input:['입력','Input'], reference:['참조','Reference'], result:['저장한 결과','Saved output'],
  canonical:['대표 이미지','Main picture'], portrait:['얼굴','Portrait'], front:['정면','Front'], back:['뒷모습','Back'],
  fullbody:['전신','Full length'], fullbodyBack:['전신 뒷모습','Full length back'], bodyFront:['몸 정면','Body front'],
  bodyBack:['몸 뒷면','Body back'], candidate:['후보','Candidate'], cover:['표지','Cover'], outfit:['의상','Outfit'],
  clip:['클립','Clip'], sound:['오디오','Audio'], take:['촬영본','Take'], preview:['미리보기','Preview'], final:['최종본','Final'],
  timeline:['타임라인','Timeline'], draft:['다른 초안의 입력','Input in another draft'], saved:['작업에 저장한 결과','Output in this work'],
};
export const term = key => L(...(words[key] || words.reference));
const roles = item => item.roles.map(term).join(' · ');
const mediaPath = id => '/api/gallery/images/' + encodeURIComponent(id) + '/file';
const library = row => '#assets/' + (row.media === 'image' ? 'images' : row.media === 'video' ? 'videos' : 'music') + '?asset=' + encodeURIComponent(row.id);
const count = n => L('자료 ' + n + '개', n === 1 ? '1 asset' : n + ' assets');
const workLabel = work => term(work.kind) + ' · ' + (work.receipt ? L('저장 당시', 'At export') : L('현재 작업', 'Current work'));
export function artwork(row, large = false) {
  if (row.media === 'image') return `<img class="rm-art" src="${thumbnail(row.id)}" alt="" loading="lazy">`;
  if (row.media === 'video') return large
    ? `<video class="rm-art" controls playsinline preload="none" poster="${thumbnail(row.id)}" src="${mediaPath(row.id)}"></video>`
    : `<img class="rm-art" src="${thumbnail(row.id)}" alt="" loading="lazy">`;
  const voice = row.media === 'voice';
  const mark = voice ? '<path d="M20 31v4a12 12 0 0 0 24 0v-4M32 47v8m-7 0h14M26 20a6 6 0 0 1 12 0v14a6 6 0 0 1-12 0z"/>'
    : '<path d="M22 43V21l24-6v22M22 28l24-6"/><ellipse cx="16" cy="45" rx="6" ry="4"/><ellipse cx="40" cy="39" rx="6" ry="4"/>';
  return `<div class="rm-art rm-audio" data-tone="${row.media}"><svg viewBox="0 0 64 64" aria-hidden="true">${mark}</svg></div>`
    + (large ? `<audio controls preload="none" src="${mediaPath(row.id)}"></audio>` : '');
}
function workButton(work, esc, item) {
  const meta = item ? roles(item) + ' · ' + count(work.total) : count(work.total);
  const source = work.receipt ? 'film' : 'work';
  if (item && work.total === 1 && work.receipt) {
    return `<div class="rm-source"><div class="rm-link rm-record" data-source="${source}">
      <span class="rm-origin">${workLabel(work)}</span><strong>${L('저장한 결과','Saved output')}</strong>
      <small>${esc(stamp(work.at))} ${L('연결된 입력 자료가 없어요.', 'No linked inputs.')}</small></div></div>`;
  }
  return `<div class="rm-source"><button type="button" class="rm-link${item ? '' : ' rm-member'}" data-source="${source}" data-work="${work.key}">
    ${item ? '' : artwork(work.cover)}
    <span class="rm-origin">${workLabel(work)}</span>
    <strong>${esc(work.title || L('제목 없음','Untitled'))}</strong><small>${meta}${work.at ? ' · ' + esc(stamp(work.at)) : ''}</small>
    </button></div>`;
}
function memberButton(row, esc) {
  const result = row.roles.includes('result') || row.roles.includes('saved') || row.roles.includes('final');
  return `<div class="rm-source"><button class="rm-link rm-member" type="button" data-source="${result ? 'film' : 'talk'}" data-picture="${esc(row.id)}">
    ${artwork(row)}<span class="rm-origin">${roles(row)}</span><strong>${esc(row.name)}</strong>
    </button></div>`;
}

export function openReminique({ id = '', work = '', assets = false, esc, signal, onChange }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'reminique';
  dialog.setAttribute('aria-label', name());
  dialog.innerHTML = `<header><h2><svg aria-hidden="true" viewBox="0 0 24 24">${memoryIcon}</svg>${name()}</h2>
    ${onChange ? '' : `<button type="button" data-map>${L('기억 지도','Memory map')}</button>`}
    <button type="button" data-return hidden>← ${L('뒤로','Back')}</button>
    <button type="button" data-rm-assets>${L('자산 지식','Asset knowledge')}</button>
    <button type="button" data-album>${L('연결된 자료', 'Linked assets')}</button>
    <button type="button" data-close aria-label="${L('닫기', 'Close')}">×</button></header>
    <section aria-live="polite"></section>`;
  const body = dialog.querySelector('section'), album = dialog.querySelector('[data-album]'), back = dialog.querySelector('[data-return]');
  const history = [];
  const mapButton = dialog.querySelector('[data-map]');
  const assetButton = dialog.querySelector('[data-rm-assets]');
  let controller, disconnect, current = { id, work, assets }, excluded = false, reference;
  function clearView() {
    body.querySelectorAll('video,audio').forEach(media => media.pause());
    disconnect?.(); disconnect = null; controller?.abort();
  }
  function dispose() {
    clearView(); signal.removeEventListener('abort', dispose);
    body.replaceChildren(); dialog.close(); dialog.remove();
  }
  signal.addEventListener('abort', dispose, { once:true });
  dialog.addEventListener('close', dispose, { once:true });
  function render(data) {
    excluded = data.excluded;
    if (current.id && !excluded && !current.work && data.media==='image') reference={id:current.id,name:data.name};
    if (mapButton) {
      // A receipt is represented by the exported asset in the map.
      const asset = data.work?.receipt ? data.work.cover.id : current.id;
      mapButton.dataset.map = excluded ? '' : asset ? 'asset=' + encodeURIComponent(asset)
        : current.work ? 'work=' + current.work : '';
      mapButton.disabled = false;
    }
    const { id, work, media = 'all', q = '', offset = 0 } = current;
    const next = (offset ? `<button type="button" data-offset="${Math.max(0,offset-40)}">‹ ${L('이전', 'Previous')}</button>` : '')
      + (data.next == null ? '' : `<button type="button" data-offset="${data.next}">${L('다음', 'Next')} ›</button>`);
    const pager = next ? `<nav class="rm-pager">${next}</nav>` : '';
    const partial = data.partial ? `<small class="rm-notice">${L('일부 작업을 읽지 못해 확인한 연결만 보여줘요.', 'Some workspaces were unavailable. Showing verified links.')}</small>` : '';
    if (!id && !work) {
      const controls = ['all','image','video','audio','voice','works'].map(type =>
        `<button type="button" data-media="${type}" aria-pressed="${media === type}">${term(type)}</button>`).join('');
      const items = media === 'works' ? data.items.map(item => workButton(item,esc)).join('')
        : data.items.map(row => `<button type="button" data-picture="${esc(row.id)}">${artwork(row)}
          <span>${esc(row.name)}</span><small>${term(row.media)}</small></button>`).join('');
      const prompt = L('이름으로 검색','Search by name');
      body.innerHTML = `${partial}<form class="rm-filter"><nav>${controls}</nav><label><input type="search" name="q" maxlength="120"
        aria-label="${prompt}" placeholder="${prompt}" value="${esc(q)}"><button type="submit" aria-label="${L('검색','Search')}">↵</button></label></form>
        ${items ? `<div class="${media === 'works' ? 'rm-works' : 'rm-pictures'}">${items}</div>`
          : `<p class="rm-empty">${L('이 조건에 맞는 연결이 아직 없어요.', 'No matching links yet.')}</p>`}${pager}`;
      return;
    }
    let center, links;
    if (work) {
      const info = data.work;
      center = `<div class="rm-art rm-work"><small>${workLabel(info)}</small><h3>${esc(info.title || L('제목 없음','Untitled'))}</h3>
        <span>${count(info.total)}${info.at ? ' · ' + esc(stamp(info.at)) : ''}</span></div>`;
      links = data.items.map(row => memberButton(row,esc)).join('');
    } else {
      center = artwork(data,true) + `<figcaption>${esc(data.name)}</figcaption>
        <a class="rm-library" href="${library(data)}">${L('라이브러리에서 열기','Open in Library')} ↗</a>`;
      links = data.items.map(item => item.kind === 'work' ? workButton(item.work,esc,item) : renderLink(item,esc)).join('');
    }
    const empty = excluded ? L('이 자료의 연결을 숨겼어요. 원본은 그대로예요.', 'Links are hidden. The original is unchanged.')
      : L('이 자료와 직접 연결된 작업이나 대화를 찾지 못했어요.', 'No work or conversation links found for this asset.');
    body.innerHTML = `${partial}<div class="rm-stage"><figure>${center}</figure><svg aria-hidden="true"></svg>
      <div class="rm-links">${links || `<p>${empty}</p>`}</div></div><footer>${pager}
      ${id ? `<button type="button" data-exclude>${excluded ? L('다시 연결하기','Restore links') : L('레미니크에서 제외','Exclude from Reminique')}</button>` : ''}</footer>`;
    const stage = body.querySelector('.rm-stage');
    if (id && !work && !excluded && data.media === 'image')
      mountPictureKnowledge({ stage, id, signal:controller.signal, esc, L, linked:!!links,
        tab:current.tab, onTab:tab=>{current.tab=tab;} });
    if (links) disconnect = connect(stage);
  }
  async function load(state, toggle = false) {
    clearView();
    controller = new AbortController();
    const request = controller.signal;
    current = state;
    reference = null;
    assetButton.hidden = !!state.assets;
    if (mapButton) mapButton.disabled = true;
    const { id, work, media, q, offset = 0 } = state;
    album.hidden = !id && !work && !state.assets; back.hidden = !history.length;
    if (state.assets) {
      if (mapButton) { mapButton.disabled=false; mapButton.dataset.map=''; }
      mountAssetKnowledge({body,state,signal:request,thumbnail,esc,L});
      return;
    }
    body.innerHTML = `<p class="rm-empty">${L('연결을 찾는 중…', 'Finding links…')}</p>`;
    const url = '/api/reminique/assets' + (id ? '/' + encodeURIComponent(id) : '');
    const params = new URLSearchParams({offset});
    if (work) params.set('work',work);
    if (media) params.set('media',media);
    if (q) params.set('q',q);
    try {
      if (toggle) {
        onChange?.();
        const saved = await fetch(url,{ method:'PUT', signal:request, headers:{'Content-Type':'application/json','X-AWIW-Request':'1'}, body:JSON.stringify({excluded:!excluded}) });
        if (!saved.ok) throw new Error();
        if (!excluded) for (const item of history) {
          if (item.reference?.id===id) item.reference=null;
          if (item.similar===id) item.similar='';
        }
      }
      const res = await fetch(url + '?' + params,{signal:request,cache:'no-store'});
      if (!res.ok) throw new Error();
      const data = await res.json();
      if (!request.aborted) render(data);
    } catch {
      if (!request.aborted) body.innerHTML = `<p class="rm-empty">${L('연결을 불러오지 못했어요.', 'Could not load links.')} <button type="button" data-retry>${L('다시 확인', 'Check again')}</button></p>`;
    }
  }
  function visit(state) {
    history.push(current);
    if (history.length > 64) history.shift();
    void load(state);
  }
  dialog.addEventListener('submit',event => {
    event.preventDefault();
    if (current.assets) return;
    void load({ media:current.media, q:event.target.elements.q.value.trim() });
  });
  dialog.addEventListener('click',event => {
    const el = event.target.closest('button,a');
    if (!el) return;
    if (el.matches('a,[data-close]')) dialog.close();
    else if (el.hasAttribute('data-map')) {
      dialog.close();
      const target = el.dataset.map;
      location.hash = '#reminique/space' + (target ? '?' + target : '');
    }
    else if (el === album) visit({});
    else if (el === assetButton || el.hasAttribute('data-open-assets')) visit({assets:true,reference});
    else if (el === back && history.length) void load(history.pop());
    else if (el.hasAttribute('data-pair-picture')) visit({id:el.dataset.pairPicture,tab:'pairs'});
    else if (el.hasAttribute('data-pair-example')) visit({id:el.dataset.pairExample,tab:'info'});
    else if (el.hasAttribute('data-picture')) visit({id:el.dataset.picture});
    else if (el.hasAttribute('data-work')) visit({work:el.dataset.work});
    else if (el.hasAttribute('data-media')) void load({ media:el.dataset.media, q:body.querySelector('input').value.trim() });
    else if (el.hasAttribute('data-offset')) void load({...current,offset:Number(el.dataset.offset)});
    else if (el.hasAttribute('data-exclude')) void load({id:current.id},true);
    else if (el.hasAttribute('data-retry')) void load(current);
  });
  document.body.append(dialog); dialog.showModal();
  void load(current);
  return dialog;
}
