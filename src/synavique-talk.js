// Synavique: keep talking and keep making. One AI answers at a time, what it made is the main thing on the page,
// and the connected AIs (login, usage) stay in sight as names that are filled by what is left.
import { createRequestReview } from './synavique-request-review.js';
import { createImageSuggestion } from './synavique-image-suggestion.js';
import { createCreativeChoice, creativeReceipt } from './synavique-reminique.js';
import { mountAssistantPairs } from './reminique-prompt-pair.js';
import { createWorkChoice, handoffReceipt } from './synavique-handoff.js';
import { createReasonQuestion } from './synavique-questions.js';
import { getLocale, enKo as tr, koEn } from '../shared/i18n.js';
import { renderSynaviqueMarkdown } from './synavique-markdown.js';
import { synaviquePreviewItem } from './synavique-media-previews.js';
import { attachmentAccept, attachmentLimits, inspectAttachmentFile, readAttachmentChunk, attachmentChunkBase64 } from './synavique-materials-ui.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';

const API = '/api/synavique', STORE = 'awiw.synavique.talk.v1';
// Grok last: it is the one AI whose usage can only be read in its own CLI.
const AIS = ['codex', 'claude', 'gemini', 'grok'], NAMES = { codex: 'Codex', claude: 'Claude', grok: 'Grok', gemini: 'Gemini' };
const esc = escapeHtml;
const thumbOf = id => '/api/gallery/images/' + encodeURIComponent(id) + '/thumbnail', fileOf = id => '/api/gallery/images/' + encodeURIComponent(id) + '/file';
const short = (text, n) => { const value = String(text || '').replace(/\s+/g, ' ').trim(); return value.length > n ? value.slice(0, n) + '…' : value; };

import { newComposerEnvironment } from '../shared/composer-execution-environment.js';
import { escapeHtml } from '../shared/html-escape.js';
import { appRequest } from '../shared/app-request.js';

export function createSynaviqueWorkspace({ toast = () => {}, icon = () => '', escapeHtml = esc } = {}) {
  let root = null, alive = 0, events = null, poll = null, usageTimer = null, tick = null, loginTimer = null, picker = null, pickerHost = null;
  let suggestion, review, remembrance = null, handoff=null, question=null, conversation = 0;
  let pairs;
  let boards = null, boardPick = '', placed = null;
  let rooms = [], trashed = [], trashOpen = false, sure = '', roomId = '', room = null, messages = [], running = false, health = [], usage = [], config = null, recent = [];
  // Newer AI CLI versions (by AI), the one being updated, and the last result.
  let cliUpdates = {}, cliUpdating = '', cliDone = {};
  let answering = 'claude', picks = {}, at = -1, choosing = null, sheet = '', seed = null, staged = [], draftSettings = {}, openModels = '', sending = false, lastActivity = '', runStarted = 0, login = null, big = false;
  const live = new Map();

  const saved = () => { try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch { return {}; } };
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify({ answering, picks, roomId })); } catch { /* private mode */ } };
  async function request(path, { method = 'GET', body, base = API, signal } = {}) {
    return appRequest(base + path, { method, body, signal });
  }
  const fail = error => toast(error?.message || String(error), { kind: 'error' });
  const $ = selector => root?.querySelector(selector);

  /* ---- what is known about each AI ---- */
  const provider = id => health.find(item => item.id === id);
  const ready = id => { if (!health.length) return true; const p = provider(id); return Boolean(p?.installed && p.authenticated && p.authMode === 'subscription'); };
  function left(id) {
    const row = usage.find(item => item.provider === id); if (row?.status !== 'ready' || !row.windows?.length) return null;
    const window = row.windows.find(item => item.windowMinutes === 10080) || row.windows.at(-1);
    const percent = Math.max(0, Math.min(100, Math.round(window.remainingPercent ?? 100 - (window.usedPercent || 0))));
    const resets = window.resetsAt ? new Date(window.resetsAt < 1e12 ? window.resetsAt * 1000 : window.resetsAt) : null;
    return { percent, resets };
  }
  const day = (date, time) => date ? new Intl.DateTimeFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { month: 'short', day: 'numeric', ...(time ? { hour: 'numeric', minute: '2-digit' } : {}) }).format(date) : '';
  function usageWords(id, time) {
    if (!health.length) return tr('Checking…', '확인하는 중…');
    if (!provider(id)?.installed) return tr('CLI not installed', 'CLI가 설치되지 않았어요');
    if (!ready(id)) return tr('Login needed', '로그인이 필요해요');
    const value = left(id); if (!value) return tr('Usage: check /usage in the CLI', '사용량은 CLI에서 /usage로 확인');
    return tr(`${value.percent}% left`, `${value.percent}% 남음`) + (value.resets ? ' · ' + tr(`resets ${day(value.resets, time)}`, `${day(value.resets, time)} 초기화`) : '');
  }
  const settings = () => ({ ...(config?.defaults || {}), ...(room?.settings || {}), permissions: { ...(config?.defaults?.permissions || {}), ...(room?.settings?.permissions || {}), ...(draftSettings.permissions || {}) } });
  function modelWords(id) {
    const s = settings(), catalog = config?.providers?.find(item => item.id === id), chosen = s.models?.[id] || catalog?.defaultModel || '';
    const model = catalog?.models?.find(item => item.id === chosen) || catalog?.models?.find(item => item.isDefault);
    const effort = s.reasoning?.[id] || model?.defaultReasoningEffort || '';
    return [model?.name || chosen || tr('CLI default model', 'CLI 기본 모델'), model?.reasoningEfforts?.find(item => item.id === effort)?.name || effort].filter(Boolean).join(' · ');
  }
  function wants(item) {
    const who = NAMES[item.provider] || 'AI', tool = String(item.toolName || item.detail || item.title || '');
    const words = /awiw_app_discover/.test(tool) ? tr('wants to look up what AWIW can do', '가 AWIW에서 할 수 있는 일을 찾아보려고 해요') : /awiw_app_describe/.test(tool) ? tr('wants to read how an AWIW feature is used', '가 AWIW 기능의 사용법을 읽으려고 해요') : /awiw_app_read/.test(tool) ? tr('wants to read things in AWIW, such as the library', '가 라이브러리 같은 AWIW 자료를 읽으려고 해요')
      : /awiw_show_media|awiw_media_chunk/.test(tool) ? tr('wants to show a result here', '가 결과를 여기에 보여 주려고 해요') : /awiw_app_owner_request/.test(tool) ? tr('asks for something only you can allow in AWIW', '가 AWIW에서 직접 허락이 필요한 일을 요청해요') : /awiw_app_action/.test(tool) ? tr('wants to do work in AWIW, such as making something', '가 만들기 같은 AWIW 작업을 하려고 해요') : '';
    return words ? who + (getLocale() === 'ko' ? '' : ' ') + words : who + ' · ' + (item.title || tr('wants to do this', '이걸 하려고 해요'));
  }
  const approvalShort = () => ({ ask: tr('ask every time', '매번 묻기'), read: tr('reading without asking', '읽기는 바로'), actions: tr('work without asking', '작업도 바로') })[settings().permissions?.appApproval || 'ask'];
  const busyAi = () => running ? (running.currentProvider || running.activeProviders?.[0] || running.providers?.[0] || '') : '';

  /* ---- pictures made in this talk, in order ---- */
  function versions() {
    const list = []; let words = '';
    if (seed) list.push({ key: 'seed', items: [seed], chosen: seed, words: tr('Picked up to continue', '집어 든 것') });
    for (const message of messages) {
      if (message.role === 'user') { words = message.content || words; for (const a of message.attachments || []) if (!seed && a.origin === 'asset' && a.assetId && !list.length) list.push({ key: 'a' + a.id, items: [assetItem(a.assetId, a.name, a.kind)], chosen: assetItem(a.assetId, a.name, a.kind), words: tr('Picked up to continue', '집어 든 것') }); continue; }
      if (message.role !== 'assistant') continue;
      const items = (message.mediaPreviews || []).map(item => { const view = synaviquePreviewItem(item, { roomId, messageId: message.id }); return view && !view.unavailable ? { ...view, assetId: item.source === 'asset' ? item.assetId : '', src: view.mediaType === 'image' ? view.previewUrl : view.fileUrl, thumb: view.mediaType === 'image' ? view.previewUrl : '' } : null; }).filter(Boolean);
      if (!items.length) continue;
      const alike = items.every(item => item.mediaType === items[0].mediaType);
      const chosen = items.find(item => item.id === picks[message.id]) || (items.length === 1 || !alike || message.status!=='complete' ? items[0] : null);
      list.push({ key: message.id, messageId: message.id, items, chosen, words: short(words, 40) || tr('Made', '만든 것') });
    }
    return list;
  }
  const assetItem = (id, name, kind = 'image') => ({ id: 'asset:' + id, assetId: id, mediaType: kind === 'video' ? 'video' : 'image', title: name || '', src: kind === 'video' ? fileOf(id) : fileOf(id), thumb: thumbOf(id), width: 0, height: 0 });

  /* ---- drawing ---- */
  function shell() {
    root.innerHTML = `<div class="syt-glow"></div><div class="syt-veil"></div>
<div class="syt-hub"><div class="syt-hub-left"><button type="button" class="syt-title" data-ref="title" data-act="rename"></button><input class="syt-rename" data-ref="rename" maxlength="120" hidden><button type="button" class="syt-word" data-act="past" data-ref="pastWord"></button></div>
<button type="button" class="syt-names" data-act="links" data-ref="names" aria-label="${tr('Connected AIs', '연결된 AI 보기')}"></button></div>
<div class="syt-hello"><h1>${tr('What shall we keep making?', '무엇을 이어서 만들까요?')}</h1><p>${tr('Start with words, or pick up something you made and carry on.', '말로 시작하거나, 만들어 둔 것을 집어 들고 이어 가세요.')}</p></div>
<div class="syt-recent-label" data-ref="recentLabel">${tr('Recently made', '최근에 만든 것')}</div><div class="syt-recent" data-ref="recent"></div>
<section class="syt-talk" data-ref="talk" aria-live="polite"></section>
<section class="syt-stage" data-ref="stage"><div class="syt-frame" data-ref="frame"></div>
<div class="syt-below"><div class="syt-suggestion" role="status"><div class="syt-forecast" data-ref="suggestion"></div><button type="button" hidden class="syt-review-trigger" data-ref="review"></button></div><div class="syt-pickbar" data-ref="pickbar"></div><div class="syt-facts" data-ref="facts"></div><div class="syt-line" data-ref="line"></div></div></section>
<form class="syt-composer" data-ref="composer"><div class="syt-chips" data-ref="chips"></div>
<div class="syt-field"><textarea rows="1" data-ref="input" autocomplete="off"></textarea><button type="submit" class="syt-send" data-ref="send"></button></div>
<div class="syt-under"><button type="button" class="syt-says" data-act="links" data-ref="says"></button><button type="button" class="syt-says" data-act="rules" data-ref="mode"></button><button type="button" class="syt-memory" data-act="reminique" data-ref="memory" aria-haspopup="dialog"></button><button type="button" class="syt-work" data-act="work" data-ref="work" aria-haspopup="dialog"></button><button type="button" class="syt-word" data-act="assets">${tr('From assets', '자산에서')}</button><button type="button" class="syt-word" data-act="file">${tr('Attach a file', '파일 붙이기')}</button><input type="file" hidden multiple data-ref="file" accept="${attachmentAccept}"></div></form>
<div class="syt-shade" data-act="close"></div>
<aside class="syt-past" data-ref="past"></aside>
<section class="syt-sheet" data-ref="links" role="dialog" aria-label="${tr('Connected AIs', '연결된 AI')}"></section>`;
    root.querySelectorAll('[data-ref]').forEach(node => { refs[node.dataset.ref] = node; });
    review=createRequestReview({button:refs.review,request,tr,finished:view=>suggestion?.refresh(view.id)});
    suggestion=createImageSuggestion({box:refs.suggestion,frame:refs.frame,request,tr,onReview:data=>review.update(data)});
    refs.frame.addEventListener('timeupdate',refreshSuggestion,true);
    refs.frame.addEventListener('load',refreshSuggestion,true);
    refs.frame.addEventListener('playing',startComparison,true);
    refs.frame.addEventListener('volumechange',resetPlayback,true);
    document.addEventListener('visibilitychange',resetPlayback);
    remembrance = createCreativeChoice({root,request,esc,fail,trigger:refs.memory,provider:()=>answering,onChange:busy=>{handoff?.paint(busy);pairs?.sync();refreshSuggestion();}});
    handoff=createWorkChoice({root,trigger:refs.work,request,esc,fail,room:()=>roomId,openRoom,
      auto:()=>remembrance.current()?.mode==='auto',hasDraft:()=>!!(refs.input.value.trim()||staged.length),
      ensure:async()=>{const epoch=conversation;await ensureRoom('',epoch);if(epoch===conversation){paint();return roomId;}}});
    question=createReasonQuestion({talk:refs.talk,input:refs.input,request,fail,
      answered:explanation=>remembrance.accepted(null,explanation),
      eligible:item=>{
        const last=messages.at(-1);
        return !sheet && !big && !boardPick && !choosing && !originMessage && !staged.length && refs.rename.hidden &&
          item.room===roomId && item.provider===answering && remembrance.current()?.mode==='auto' &&
          last?.role==='assistant' && last.status==='complete' && last.execution?.runId===item.runId;
      }});
  }
  const refs = {};
  const view = () => choosing ? 'pick' : (roomId || seed || sending) ? 'talk' : 'empty';

  function paint() {
    if (!root) return;
    const list = versions(); if (at >= list.length) at = list.length - 1;
    for (const v of list.slice(0, -1)) if (!v.chosen) v.chosen = v.items[0];
    const open = list.at(-1) && !list.at(-1).chosen ? list.at(-1) : null;
    choosing = open && !big && !originMessage ? open : null;
    root.dataset.view = view(); root.dataset.sheet = sheet; root.toggleAttribute('data-big', big);
    paintHub(); paintTalk(); paintStage(list); paintComposer(); if (sheet === 'links') paintLinks(); if (sheet === 'past') paintPast(); paintRecent();
  }
  function paintHub() {
    refs.title.textContent = room?.title || (seed ? seed.title || tr('New talk', '새 이야기') : tr('New talk', '새 이야기'));
    refs.title.toggleAttribute('data-plain', !room); refs.title.title = room ? tr('Rename this talk', '이 이야기 이름 바꾸기') : ''; if (!room && !refs.rename.hidden) endRename();
    refs.pastWord.textContent = tr('Earlier talks', '이전 이야기') + (rooms.length ? ' ' + rooms.length : '');
    const busy = busyAi();
    refs.names.innerHTML = AIS.map(id => { const value = left(id), ok = ready(id);
      return `<span class="syt-nm" data-ai="${id}"${id === answering ? ' data-on' : ''}${!ok ? ' data-off' : value ? '' : ' data-unknown'}${busy === id ? ' data-busy' : ''} style="--v:${value ? value.percent / 100 : 1}"><b>${NAMES[id]}</b><i>${esc(usageWords(id))}</i></span>`; }).join('');
  }
  function paintRecent() {
    refs.recent.innerHTML = recent.map(item => `<button type="button" class="syt-rc" data-act="pick-up" data-id="${esc(item.id)}"><img src="${thumbOf(item.id)}" alt="" loading="lazy"><span>${tr('Carry on with this', '이어서 다듬기')}</span></button>`).join('');
    refs.recentLabel.hidden = !recent.length;
  }
  function body(message) {
    const text = live.has(message.id) ? live.get(message.id) : message.content || '';
    if (message.role === 'user') return esc(text).replace(/\n/g, '<br>');
    return renderSynaviqueMarkdown(text, { copyLabel: tr('Copy code', '코드 복사'), codeLabel: tr('Code', '코드'), tableLabel: tr('Table', '표'), imageLabel: tr('Image', '이미지') }).html;
  }
  function paintTalk() {
    const stick = refs.talk.scrollHeight - refs.talk.scrollTop - refs.talk.clientHeight < 80, list = versions();
    let previous = '';
    const html = messages.map(message => {
      if (message.role === 'system') return message.content ? `<p class="syt-note">${esc(short(message.content, 200))}</p>` : '';
      if (message.role === 'user') { previous = '';
        const files = (message.attachments || []).map(a => `<span class="syt-att">${a.previewUrl && a.kind !== 'text' ? `<img src="${esc(a.previewUrl)}" alt="">` : ''}${esc(short(a.name, 24))}</span>`).join('');
        return `<div class="syt-say syt-me" data-id="${message.id}">${body(message)}${files ? `<div class="syt-atts">${files}</div>` : ''}</div>`; }
      const label = previous === message.provider ? '' : `<small>${NAMES[message.provider] || ''}</small>`; previous = message.provider;
      const index = list.findIndex(v => v.messageId === message.id);
      const state = message.status === 'error' ? `<p class="syt-bad">${esc(message.execution?.failure?.message || tr('The answer failed.', '답변에 실패했어요.'))}</p>` : message.status === 'cancelled' ? `<p class="syt-note">${tr('Stopped.', '멈췄어요.')}</p>` : '';
      const text = body(message);
      if (!text.replace(/<[^>]+>/g, '').trim() && !state && index < 0 && message.status !== 'streaming') return '';
      return `<div class="syt-say syt-them${index === at && index >= 0 ? ' syt-lit' : ''}${message.status === 'streaming' ? ' syt-streaming' : ''}" data-id="${message.id}">${label}<div class="syt-md">${text}</div>${state}${handoffReceipt(message.execution?.context,esc)}${creativeReceipt(message.execution?.context,esc)}${index >= 0 && list.length > 1 ? `<button type="button" class="syt-ref" data-act="goto" data-index="${index}">${tr(`See result ${index + 1}`, `${index + 1}번째 결과 보기`)}</button>` : ''}</div>`;
    }).join('');
    const asks = (running?.interactions || []).map(item => {
      if (item.kind === 'question') return `<div class="syt-ask" data-ask="${esc(item.id)}"><b>${esc(item.title || tr('The AI is asking', 'AI가 물어봐요'))}</b>${(item.questions || []).map(q => `<label><span>${esc(q.question || q.header)}</span>${(q.options || []).length ? `<span class="syt-opts">${q.options.map(o => `<button type="button" data-act="option" data-q="${esc(q.id)}" data-value="${esc(o.label)}" title="${esc(o.description || '')}">${esc(o.label)}</button>`).join('')}</span>` : ''}<input type="text" data-q="${esc(q.id)}" placeholder="${tr('Type an answer', '답을 적어 주세요')}"></label>`).join('')}<span class="syt-ask-acts"><button type="button" class="syt-go" data-act="answer">${tr('Send answer', '답 보내기')}</button><button type="button" class="syt-word" data-act="deny">${tr('Skip', '건너뛰기')}</button></span></div>`;
      return `<div class="syt-ask" data-ask="${esc(item.id)}"><b>${esc(wants(item))}</b>${item.detail && !/^mcp__/.test(item.detail) ? `<p>${esc(short(item.detail, 300))}</p>` : ''}<span class="syt-ask-acts"><button type="button" class="syt-go" data-act="allow">${tr('Allow once', '이번만 허용')}</button><button type="button" class="syt-word" data-act="deny">${tr('Refuse', '거절')}</button><button type="button" class="syt-word" data-act="rules">${tr('Change how it asks', '묻는 방식 바꾸기')}</button></span></div>`;
    }).join('');
    const key = html + asks; if (refs.talk.dataset.key === key) return; refs.talk.dataset.key = key;
    const typed = [...refs.talk.querySelectorAll('.syt-ask input')].map(input => [input.closest('[data-ask]').dataset.ask + '/' + input.dataset.q, input.value]);
    refs.talk.innerHTML = html + asks;
    for (const [id, value] of typed) { const [ask, q] = id.split('/'); const input = refs.talk.querySelector(`[data-ask="${CSS.escape(ask)}"] input[data-q="${CSS.escape(q)}"]`); if (input) input.value = value; }
    if (stick) refs.talk.scrollTop = refs.talk.scrollHeight;
  }
  function media(item, cls, extra = '') {
    if (item.mediaType === 'video') return `<video class="${cls}" src="${esc(item.src)}" ${cls.includes('syt-main') ? 'controls' : 'muted'} playsinline preload="metadata" ${extra}></video>`;
    if (item.mediaType === 'audio') return `<div class="${cls} syt-audio" ${extra}><b>${esc(item.title || tr('Sound', '소리'))}</b>${cls.includes('syt-main')?`<audio src="${esc(item.src)}" controls preload="metadata"></audio>`:''}</div>`;
    return `<img class="${cls}" src="${esc(item.src)}" alt="${esc(item.title)}" ${extra}>`;
  }
  function paintStage(list) {
    const busy = busyAi(), current = choosing ? null : list[at]?.chosen || list.findLast?.(v => v.chosen)?.chosen || null;
    if (!choosing && at < 0 && current) at = list.findLastIndex(v => v.chosen);
    let frame = '';
    if (choosing) {
      const previous=pickOrder.get(choosing.key);
      const order=previous?.length===choosing.items.length?previous:choosing.items.map((_,i)=>i);
      pickOrder.set(choosing.key, order);
      frame = choosing.items.map((item, i) => { const k = (pickOrder.get(choosing.key) || order).indexOf(i), pos = k === 0 ? 'centre' : k === 1 ? 'right' : k === choosing.items.length - 1 ? 'left' : 'out';
        if(pos==='centre'&&['video','audio'].includes(item.mediaType))return `<div class="syt-shot" data-pos="centre" data-i="${i}">${media(item,'syt-pic syt-main')}</div>`;
        return `<button type="button" class="syt-shot" data-act="turn" data-i="${i}" data-pos="${pos}">${media(item, 'syt-pic')}</button>`; }).join(''); }
    else if (current) frame = `<div class="syt-shot" data-pos="centre"${current.mediaType === 'image' ? ' data-act="big"' : ''}>${media(current, 'syt-pic syt-main')}</div>`;
    const key = (choosing ? 'p' + choosing.key + (pickOrder.get(choosing.key) || []).join() : 'c' + (current?.id || '')) + list.length;
    if (refs.frame.dataset.key !== key) { refs.frame.dataset.key = key; refs.frame.innerHTML = frame + `<div class="syt-sweep"><b><span data-ref="sweepWords"></span><small data-ref="sweepSmall"></small></b></div>`; }
    refs.stage.toggleAttribute('data-making', Boolean(busy)); refs.stage.toggleAttribute('data-bare', !choosing && !current);
    const sweep = refs.frame.querySelector('[data-ref=sweepWords]'), small = refs.frame.querySelector('[data-ref=sweepSmall]');
    if (sweep) { sweep.textContent = busy ? tr(`${NAMES[busy]} is working · ${Math.max(0, Math.round((Date.now() - runStarted) / 1000))}s`, `${NAMES[busy]} 작업 중 · ${Math.max(0, Math.round((Date.now() - runStarted) / 1000))}초`) : ''; small.textContent = busy ? short(lastActivity, 60) : ''; }
    const glow = (choosing ? choosing.items[(pickOrder.get(choosing.key) || [0])[0]] : current), image = glow?.thumb || (recent[0] ? thumbOf(recent[0].id) : '');
    root.querySelector('.syt-glow').style.backgroundImage = image ? `url("${image}")` : '';
    if (choosing) { const order = pickOrder.get(choosing.key), n = choosing.items.length;
      refs.pickbar.innerHTML = `<span>${tr(`${order[0] + 1} of ${n}`, `${n}개 가운데 ${order[0] + 1}번째`)}</span><button type="button" class="syt-yes" data-act="choose">${tr('This one', '이걸로')}</button><button type="button" class="syt-word" data-act="none">${tr('None of these', '다 아니에요')}</button>`; }
    else refs.pickbar.innerHTML = '';
    if (current && !choosing && boardPick && boardPick === current.assetId) {
      refs.facts.innerHTML = `<span class="syt-ask-where">${tr('Put it on which canvas?', '어느 캔버스에 놓을까요?')}</span><span class="syt-boards"><button type="button" data-act="canvas-new">+ ${tr('New canvas', '새 캔버스')}</button>${boards ? boards.map(item => `<button type="button" data-act="canvas-put" data-id="${esc(item.id)}">${esc(short(item.name, 28))}</button>`).join('') : `<i>${tr('Looking…', '찾는 중…')}</i>`}</span><span class="syt-acts"><button type="button" data-act="canvas-cancel">${tr('Not now', '그만두기')}</button></span>`; }
    else if (current && !choosing) { const size = current.width && current.height ? `${current.width}×${current.height}` : '';
      refs.facts.innerHTML = `<span>${[esc(short(current.title, 60)), size, current.assetId ? `<em>${tr('In the library', '라이브러리에 있음')}</em>` : ''].filter(Boolean).join(' · ')}</span><span class="syt-acts"><button type="button" data-act="big">${big ? tr('Back to the talk', '이야기로 돌아가기') : tr('See it large', '크게 보기')}</button>${!big && current.mediaType === 'image' && current.assetId ? `<button type="button" data-act="to-video">${tr('Make it a video', '영상으로 만들기')}</button>` : ''}${!big && current.assetId ? placed?.assetId === current.assetId ? `<button type="button" data-act="canvas-open">${tr(`On “${short(placed.name, 18)}” · open the Canvas`, `“${short(placed.name, 18)}”에 놓았어요 · 캔버스 열기`)}</button>` : `<button type="button" data-act="to-canvas">${tr('Send to the Canvas', '캔버스로 보내기')}</button>` : ''}</span>`; }
    else refs.facts.innerHTML = '';
    const steps = list.filter(v => v.chosen);
    refs.line.innerHTML = steps.length > 1 || (steps.length === 1 && list.length === 1 && steps[0].items.length > 1) ? steps.map(v => { const i = list.indexOf(v);
      return `<div class="syt-step"${i === at ? ' data-now' : ''}><button type="button" data-act="goto" data-index="${i}">${v.chosen.thumb ? `<img src="${esc(v.chosen.thumb)}" alt="">` : `<i>${v.chosen.mediaType === 'video' ? tr('Video', '영상') : tr('Sound', '소리')}</i>`}<span>${esc(v.words)}</span>${v.items.length > 1 ? `<span class="syt-rest">${tr(`${v.items.length - 1} not chosen`, `안 고른 ${v.items.length - 1}개`)}</span>` : ''}</button></div>`; }).join('') : '';
  }
  const pickOrder = new Map();
  // A loaded image can still be off-stage. Remember the exposed cards only
  // while the same comparison is open, even when the user rotates the stack.
  let exposed;
  function refreshSuggestion(){
    const option=remembrance?.current(),kind=choosing?.items[0]?.mediaType;
    if(!choosing||!roomId||running||sending||document.hidden||option?.mode!=='auto'||option.topics||
       choosing.items.length>6||!choosing.items.every(item=>item.assetId&&item.mediaType===kind)){
      suggestion?.update(null);
      review?.update(null);
      return;
    }
    const shown=shownCards();
    const data=shown?{room:roomId,message:choosing.messageId,shown,revision:option.revision}:null;
    if(kind==='image'){
      if(!shown)review?.update(null);
      suggestion?.update(data);
    }else{
      suggestion?.update(null);
      review?.update(data&&exposed?.review?{...data,id:exposed.key}:null);
    }
  }
  const playerSelector='[data-pos="centre"] :is(video.syt-pic,audio)';
  function resetPlayback(event){
    if(event?.type==='volumechange'&&(!event.target.matches('audio')||event.target!==refs.frame.querySelector(playerSelector)))return;
    if(exposed?.player)exposed.player=null;
    if(document.hidden){review?.update(null);return;}
    refreshSuggestion();
    const centre=refs.frame.querySelector(playerSelector);
    if(centre&&!centre.paused)startComparison(event);
  }
  function playbackExposure(){
    const kind=choosing?.items[0]?.mediaType;
    if(!['audio','video'].includes(kind)||!roomId||document.hidden||choosing.items.length<2||choosing.items.length>6||
       !choosing.items.every(item=>item.assetId&&item.mediaType===kind))return;
    const centre=refs.frame.querySelector(playerSelector);
    const current=centre&&choosing.items[Number(centre.closest('[data-i]')?.dataset.i)];
    if(!current||!centre.getClientRects().length||centre.error)return;
    if(kind==='audio'?(centre.muted||!centre.volume):!centre.videoWidth)return;
    const key=JSON.stringify([roomId,choosing.key,choosing.items.map(x=>[x.id,x.revision])]);
    if(exposed?.key!==key)exposed={key,seen:new Set()};
    // Count only time actually played on the visible centre card.
    let played=0;
    for(let i=0;i<centre.played.length;i++)played+=centre.played.end(i)-centre.played.start(i);
    if(exposed.player!==centre){
      exposed.player=centre;
      exposed.start=played;
    }
    if(played-exposed.start>=(kind==='audio'?1:.25))exposed.seen.add(current.id);
    return exposed;
  }
  function startComparison(event){
    if(!event.isTrusted||(event.type==='playing'&&event.target!==refs.frame.querySelector(playerSelector)))return;
    const view=playbackExposure();
    if(!view||view.started)return;
    view.started=true;
    const domain=choosing.items[0].mediaType;
    void request(`/rooms/${roomId}/messages/${choosing.messageId}/${domain}-comparison`,
      {method:'POST',body:{shown:choosing.items.map(x=>x.id),review:true}}).then(data=>{
        if(view!==exposed||!data?.review)return;
        view.review=true;
        refreshSuggestion();
      }).catch(()=>{});
  }
  function shownCards(event) {
    if(!choosing || (event&&!event.isTrusted) || document.hidden) return;
    const {key,items}=choosing;
    if(['video','audio'].includes(items[0]?.mediaType)){
      const view=playbackExposure();
      if(view?.started&&items.every(item=>view.seen.has(item.id)))return items.map(item=>item.id);
      return;
    }
    if(exposed?.key!==key) exposed={key,seen:new Set()};
    const previews=[...refs.frame.querySelectorAll('img.syt-pic')];
    if(previews.length!==items.length)return;
    for(const [i,image] of previews.entries()){
      if(image.complete && image.naturalWidth && image.parentElement.dataset.pos!=='out' &&
          image.getClientRects().length) exposed.seen.add(items[i].id);
    }
    if(items.every(item=>exposed.seen.has(item.id)))return items.map(item=>item.id);
  }
  function paintComposer() {
    const busy = Boolean(running) || sending;
    refs.send.textContent = busy ? tr('Stop', '멈춤') : tr('Send', '보내기'); refs.send.toggleAttribute('data-stop', busy); refs.send.type = busy ? 'button' : 'submit'; refs.send.dataset.act = busy ? 'stop' : '';
    refs.input.placeholder = choosing ? tr('Choose one, or say what to change', '고르거나, 어떻게 바꿀지 말해 주세요') : view() === 'empty' ? tr('Say what you want to make', '만들고 싶은 것을 말해 보세요') : tr('e.g. darker, light only in the middle', '예: 더 어둡게, 조명은 가운데만');
    refs.says.innerHTML = ready(answering) ? tr(`<b>${NAMES[answering]}</b> answers ▾`, `<b>${NAMES[answering]}</b>가 답해요 ▾`) : tr(`<b>${NAMES[answering]}</b> needs login ▾`, `<b>${NAMES[answering]}</b> 로그인이 필요해요 ▾`);
    remembrance.paint(busy);
    refreshSuggestion();

    question.update(busy);
    refs.mode.innerHTML = tr('Permission: ', '허용: ') + '<b>' + approvalShort() + '</b> ▾';
    refs.chips.innerHTML = staged.map((item, i) => `<span class="syt-chip">${item.thumb ? `<img src="${esc(item.thumb)}" alt="">` : ''}${esc(short(item.name, 22))}${item.progress != null && item.progress < 1 ? ` · ${Math.round(item.progress * 100)}%` : ''}<button type="button" data-act="unstage" data-i="${i}" aria-label="${tr('Remove', '빼기')}">×</button></span>`).join('');
  }
  function paintPast() {
    refs.past.innerHTML = `<h2>${tr('Earlier talks', '이전 이야기')}</h2><button type="button" class="syt-new" data-act="new">+ ${tr('New talk', '새 이야기')}</button>` +
      (rooms.length ? rooms.map(item => `<div class="syt-pt"${item.id === roomId ? ' data-now' : ''}><button type="button" data-act="open-room" data-id="${item.id}"><b>${esc(item.title)}</b><small>${day(new Date(item.updatedAt))}${item.running ? ' · ' + tr('answering', '답하는 중') : ''}</small></button><button type="button" class="syt-word" data-act="trash-room" data-id="${item.id}">${tr('Remove', '지우기')}</button></div>`).join('') : `<p class="syt-note">${tr('No earlier talks yet.', '아직 이전 이야기가 없어요.')}</p>`) + paintTrash();
  }
  function paintTrash() {
    if (!trashed.length) return '';
    const head = `<button type="button" class="syt-bin-head" data-act="bin"${trashOpen ? ' data-open' : ''}>${tr('Trash', '휴지통')} <i>${trashed.length}</i></button>`;
    if (!trashOpen) return `<div class="syt-bin">${head}</div>`;
    const all = sure === 'all'
      ? `<p class="syt-bin-sure">${tr(`Delete all ${trashed.length} for good? They cannot be brought back.`, `${trashed.length}개를 모두 완전히 지울까요? 되살릴 수 없어요.`)} <button type="button" class="syt-word syt-danger" data-act="empty-bin">${tr('Delete all', '모두 지우기')}</button><button type="button" class="syt-word" data-act="unsure">${tr('Cancel', '취소')}</button></p>`
      : `<p class="syt-bin-all"><button type="button" class="syt-word" data-act="sure" data-id="all">${tr('Empty the trash', '휴지통 비우기')}</button></p>`;
    return `<div class="syt-bin" data-open>${head}<p class="syt-note">${tr('Talks stay here until you delete them for good. Pictures and videos saved in the Library are not deleted.', '완전히 지우기 전까지 여기에 남아 있어요. 라이브러리에 저장된 그림·영상은 지워지지 않아요.')}</p>${trashed.map(item => `<div class="syt-pt syt-gone"${sure === item.id ? ' data-sure' : ''}><span><b>${esc(item.title)}</b><small>${tr('removed', '지운 날')} ${day(new Date(item.deletedAt || item.updatedAt))}</small></span>${sure === item.id
      ? `<em>${tr('Cannot be brought back.', '되살릴 수 없어요.')}</em><button type="button" class="syt-word syt-danger" data-act="purge-room" data-id="${item.id}">${tr('Delete', '지우기')}</button><button type="button" class="syt-word" data-act="unsure">${tr('Cancel', '취소')}</button>`
      : `<button type="button" class="syt-word" data-act="restore-room" data-id="${item.id}">${tr('Bring back', '되살리기')}</button><button type="button" class="syt-word" data-act="sure" data-id="${item.id}">${tr('Delete for good', '완전히 지우기')}</button>`}</div>`).join('')}${all}</div>`;
  }
  // An installed CLI can fall behind its app (and offer an old model list): say so, and update on request.
  function cliLine(id) {
    const info = cliUpdates[id];
    if (cliUpdating === id) return `<p class="syt-cli" data-busy>${tr('Updating the CLI… this can take a few minutes.', 'CLI를 업데이트하는 중… 몇 분 걸릴 수 있어요.')}</p>`;
    if (cliDone[id]) return `<p class="syt-cli">${esc(cliDone[id])}</p>`;
    if (!info?.updateAvailable) return '';
    return `<p class="syt-cli">${tr(`New CLI version ${esc(info.latest)} (installed ${esc(info.current)})`, `새 CLI 버전 ${esc(info.latest)} (지금 ${esc(info.current)})`)} · <button type="button" class="syt-login" data-act="cli-update" data-ai="${id}"${cliUpdating ? ' disabled' : ''}>${tr('Update', '업데이트')}</button></p>`;
  }
  function paintLinks() {
    const s = settings(), p = s.permissions || {};
    refs.links.innerHTML = `<header><h2>${tr('Connected AIs', '연결된 AI')}</h2><button type="button" class="syt-word" data-act="close">${tr('Close', '닫기')}</button></header>
<p class="syt-sub">${tr('The CLIs installed and logged in on this computer are used as they are. Limits count everything on the account, also outside Synavique.', '내 컴퓨터에 설치하고 로그인해 둔 CLI를 그대로 씁니다. 한도는 시나비크 밖에서 쓴 것까지 합친 계정 전체 기준입니다.')}</p>
<div class="syt-whos">${AIS.map(id => { const info = provider(id), value = left(id), ok = ready(id), catalog = config?.providers?.find(item => item.id === id);
      const facts = [!info?.installed ? tr('CLI not installed', 'CLI가 설치되지 않음') : ok ? tr('Logged in', '로그인됨') : info.authMode === 'api' ? tr('Logged in with an API key (subscription login needed)', 'API 키로 로그인됨(구독 로그인이 필요해요)') : tr('Not logged in', '로그인 안 됨'), info?.version ? 'CLI ' + info.version : '', info?.plan || ''].filter(Boolean).join(' · ');
      const chosen = s.models?.[id] || '', model = catalog?.models?.find(item => item.id === chosen) || catalog?.models?.find(item => item.isDefault), effort = s.reasoning?.[id] || '';
      const models = openModels === id && catalog?.models?.length ? `<div class="syt-models"><span>${catalog.models.map(item => `<button type="button" data-act="model" data-ai="${id}" data-model="${esc(item.id)}"${item.id === (model?.id || '') ? ' data-on' : ''}>${esc(item.name)}</button>`).join('')}</span>${model?.reasoningEfforts?.length ? `<span>${model.reasoningEfforts.map(item => `<button type="button" data-act="effort" data-ai="${id}" data-effort="${esc(item.id)}"${item.id === (effort || model.defaultReasoningEffort) ? ' data-on' : ''}>${esc(item.name)}</button>`).join('')}</span>` : ''}</div>` : '';
      return `<div class="syt-who"${id === answering ? ' data-on' : ''}${!ok ? ' data-off' : value ? '' : ' data-unknown'} style="--v:${value ? value.percent / 100 : 1}"><button type="button" class="syt-who-name" data-act="answer-with" data-ai="${id}"${ok ? '' : ' disabled'}><h3>${NAMES[id]}</h3></button><span>${esc(usageWords(id, true))}</span>
<p>${id === answering && ok ? `<em>${tr('Answering now', '지금 답하는 AI')}</em> · ` : ''}${esc(facts)}${ok ? ` · <button type="button" data-act="models" data-ai="${id}">${esc(modelWords(id))} ▾</button>` : info?.installed ? ` · <button type="button" class="syt-login" data-act="login" data-ai="${id}">${login?.provider === id && login.status === 'waiting' ? tr('Waiting for login in the opened window…', '열린 창에서 로그인을 기다리는 중…') : tr('Log in', '로그인하기')}</button>` : ''}</p>${cliLine(id)}${models}</div>`; }).join('')}</div>
<p class="syt-hint">${tr('Press a name and that AI answers. The lit part of a name is how much is left.', '이름을 누르면 그 AI가 답합니다. 글자가 밝게 찬 만큼이 남은 사용량입니다.')}</p>
<div class="syt-perm" data-ref-perm><h3>${tr('What the AI may do without asking', 'AI가 묻지 않고 해도 되는 일')}</h3>
<p>${tr('When it uses AWIW features such as Create or the Library', '만들기·라이브러리 같은 AWIW 기능을 쓸 때')}</p>
<div class="syt-ways">${[['ask', tr('Ask every time', '매번 물어보기'), tr('Every use shows Allow once / Refuse.', '쓸 때마다 이번만 허용 / 거절이 뜹니다.')], ['read', tr('Reading without asking', '읽기는 묻지 않기'), tr('Looking things up and showing results just happens; making and changing is asked.', '찾아보기·결과 보여 주기는 바로 하고, 만들기·바꾸기는 물어봅니다.')], ['actions', tr('Ordinary work without asking', '보통 작업도 묻지 않기'), tr('Making and editing just happens too.', '만들기·편집까지 바로 합니다.')]].map(([id, name, note]) => `<button type="button" data-act="approval" data-mode="${id}"${(p.appApproval || 'ask') === id ? ' data-on' : ''}><b>${name}</b><span>${note}</span></button>`).join('')}</div>
<p class="syt-toggles">${tr('Web search', '웹 검색')} <button type="button" data-act="web">${p.web === false ? tr('off', '꺼짐') : tr('on', '켜짐')}</button></p>
<small>${tr('Deleting, installing and uploading outside are always asked separately, whatever is chosen here.', '삭제·설치·외부 업로드는 여기서 무엇을 골라도 따로 확인합니다.')}</small></div>`;
    requestAnimationFrame(() => refs.links.toggleAttribute('data-filled', true));
  }

  /* ---- data ---- */
  async function loadRooms() {
    try { rooms = (await request('/rooms')).rooms || []; } catch (error) { fail(error); }
    try { trashed = (await request('/trash')).rooms || []; } catch { trashed = []; }
    if (!trashed.length) trashOpen = false;
    if (sure && sure !== 'all' && !trashed.some(item => item.id === sure)) sure = '';
  }
  // The usage check asks each AI program for its limits and can take seconds; the rest is painted without waiting for it.
  async function loadSide(own) {
    void refreshUsage(own);
    const [h, c, g] = await Promise.all([request('/health').catch(() => null), request('/config').catch(() => null), fetch('/api/gallery/images?limit=3&mediaType=image&sort=recent', { credentials: 'same-origin' }).then(r => r.json()).catch(() => null)]);
    if (own !== alive) return;
    if (h) health = h.providers || []; if (c) config = c; if (g) recent = (g.items || []).filter(item => item.availability !== 'missing').slice(0, 3);
    if (!ready(answering)) { const other = AIS.find(ready); if (other) { remembrance.reset(); answering = other; } }
    paint();
  }
  async function refreshUsage(own) { try { const data = await request('/usage' + (roomId ? '?roomId=' + roomId : '')); if (own === alive) { usage = data.providers || []; paintHub(); if (sheet === 'links') paintLinks(); } } catch { /* shown as unknown */ } }
  let originMessage = '';
  async function refreshRoom(own = alive, anchor = originMessage) {
    if (!roomId) return;
    try { const data = await request(`/rooms/${roomId}?view=timeline&limit=100` + (anchor ? '&aroundId=' + encodeURIComponent(anchor) : '')); if (own !== alive || data.room?.id !== roomId || anchor !== originMessage) return;
      room = data.room; messages = data.messages || []; setRunning(data.running);
      for (const id of [...live.keys()]) if (messages.find(item => item.id === id)?.status !== 'streaming') live.delete(id);
      paint();
      if (anchor) {
        const source = [...refs.talk.querySelectorAll('.syt-say')].find(el => el.dataset.id === anchor);
        if (source && !source.classList.contains('syt-origin')) {
          source.scrollIntoView({ block: 'center' });
          source.classList.add('syt-origin');
        }
        if (data.page?.hasMoreAfter && !refs.talk.querySelector('[data-latest]')) {
          const latest = document.createElement('button');
          latest.dataset.latest = '';
          latest.type = 'button'; latest.className = 'syt-word';
          latest.textContent = tr('Go to latest messages', '최근 대화로 이동');
          latest.onclick = () => { latest.remove(); originMessage = ''; void refreshRoom(own).then(() => { if (own === alive && refs.talk) refs.talk.scrollTop = refs.talk.scrollHeight; }); };
          refs.talk.prepend(latest);
        }
      }
    } catch (error) { if (own === alive) fail(error); }
  }
  function setRunning(value) { const was = Boolean(running); running = value || false; if (running && !was) { runStarted = Date.now(); lastActivity = ''; } if (!running) lastActivity = ''; clearInterval(tick); if (running) tick = setInterval(() => paintStage(versions()), 1000); }
  function listen() {
    events?.close(); events = null; clearInterval(poll); poll = null; if (!roomId || typeof EventSource !== 'function') { if (roomId) poll = setInterval(() => refreshRoom(), 4000); return; }
    const own = alive, id = roomId, source = events = new EventSource(`${API}/rooms/${id}/events`), on = (name, handler) => source.addEventListener(name, event => { if (own !== alive || id !== roomId) return; let data = {}; try { data = JSON.parse(event.data || '{}'); } catch { return; } handler(data); });
    on('changed', () => refreshRoom(own));
    on('delta', data => {
      if (!data.messageId) return; let message = messages.find(item => item.id === data.messageId);
      if (!message) { message = { id: data.messageId, role: 'assistant', provider: data.provider, content: '', status: 'streaming', mediaPreviews: [] }; messages.push(message); }
      if (typeof data.content === 'string') { live.set(message.id, data.content); message.content = data.content; }
      else { const now = live.get(message.id) ?? message.content ?? ''; if ((data.offset ?? now.length) > now.length) { refreshRoom(own); return; } live.set(message.id, now.slice(0, data.offset ?? now.length) + (data.text || '')); }
      if (data.status) message.status = data.status; if (data.execution) message.execution = data.execution; if (data.mediaPreviews) message.mediaPreviews = data.mediaPreviews;
      if (data.status && data.status !== 'streaming') { message.content = live.get(message.id) ?? message.content; live.delete(message.id); paint(); } else paintTalk();
    });
    on('running', data => { setRunning(data); paintHub(); paintTalk(); paintStage(versions()); paintComposer(); });
    on('activity', data => { const label = data.activity?.label || data.activity?.detail || ''; if (label) { lastActivity = label; paintStage(versions()); } });
    on('media-preview', data => { const message = messages.find(item => item.id === data.messageId); if (message) { message.mediaPreviews = data.mediaPreviews || []; at = -1; paint(); } else refreshRoom(own); });
    on('done', async () => { setRunning(false); at = -1; await refreshRoom(own); loadRooms().then(() => own === alive && paintHub()); refreshUsage(own); });
    on('deleted', () => { leave(); paint(); });
    source.onerror = () => { if (own !== alive || id !== roomId) return; if (!poll) poll = setInterval(() => refreshRoom(own), 4000); };
    source.onopen = () => { clearInterval(poll); poll = null; };
  }
  function leave() { review?.update(null); conversation++; remembrance?.reset(); handoff?.reset(); originMessage = ''; events?.close(); events = null; clearInterval(poll); poll = null; roomId = ''; room = null; messages = []; setRunning(false); live.clear(); seed = null; staged = []; at = -1; big = false; draftSettings = {}; save(); }
  async function openRoom(id, anchor = '') { leave(); roomId = id; originMessage = anchor; save(); sheet = ''; paint(); await Promise.all([refreshRoom(),handoff.load()]); if (!root || roomId !== id) return; listen(); if (!anchor) refs.input?.focus(); }

  /* ---- doing ---- */
  async function ensureRoom(title, epoch) {
    if (roomId) return;
    const data = await request('/rooms', { method: 'POST', body: { title: short(title, 60) || undefined, ...(Object.keys(draftSettings).length ? { settings: draftSettings } : {}) } });
    if (epoch !== conversation) return;
    room = data.room; roomId = room.id; draftSettings = {}; save(); listen(); loadRooms();
  }
  async function uploadFile(item, destination) {
    const file = item.file, size = attachmentLimits.uploadChunkBytes;
    const start = await request(`/rooms/${destination}/attachments`, { method: 'POST', body: { name: file.name, mime: file.type || '', size: file.size, chunkBytes: size } });
    const total = Math.max(1, Math.ceil(file.size / size));
    for (let index = 0; index < total; index++) { const bytes = await readAttachmentChunk(file, index, size); await request(`/rooms/${destination}/attachments/${start.upload.id}/chunks`, { method: 'POST', body: { index, dataBase64: attachmentChunkBase64(bytes, 0, btoa, size) } }); item.progress = (index + 1) / total; paintComposer(); }
    return (await request(`/rooms/${destination}/attachments/${start.upload.id}/complete`, { method: 'POST', body: {} })).attachment.id;
  }
  async function send(text) {
    const content = String(text ?? refs.input.value).trim(); if (sending || running) return;
    if (!content && !staged.length) return;
    if (!ready(answering)) { sheet = 'links'; paint(); toast(tr(`${NAMES[answering]} is not logged in. Choose another AI or log in.`, `${NAMES[answering]}가 로그인되어 있지 않아요. 다른 AI를 고르거나 로그인해 주세요.`), { kind: 'error' }); return; }
    question.clear();
    const option=remembrance.current(), workToken=handoff.token(), epoch=conversation, target=answering;
    const suggestPair=text===undefined && pairs?.canAdvise();
    sending = true; const own = alive, items = staged.slice(); paintComposer();
    try {
      await ensureRoom(content || items[0]?.name || '', epoch);
      if (own!==alive || epoch!==conversation) return;
      const destination=roomId;
      const assetIds = items.filter(item => item.assetId).map(item => item.assetId), ids = [];
      if (assetIds.length) ids.push(...((await request(`/rooms/${roomId}/attachments/assets`, { method: 'POST', body: { assetIds } })).attachments || []).map(item => item.id));
      for (const item of items.filter(item => item.file)) {
        if (own!==alive || epoch!==conversation) return;
        ids.push(await uploadFile(item,destination));
      }
      if (own!==alive || epoch!==conversation || target!==answering) return;
      // A settings refresh can finish during an upload. Never attach a new
      // choice to an earlier send or silently discard the user's message.
      const reference=option===remembrance.current()?option:null;
      originMessage = '';
      const sent=await request(`/rooms/${roomId}/messages`, { method: 'POST', body: { content, target, ...(ids.length ? { attachmentIds: ids } : {}),
        ...(suggestPair && !ids.length && reference?.mode==='auto' && !workToken ? {suggestPair:true} : {}),
        ...(reference?.mode==='auto' && workToken && workToken===handoff.token()?{workMemory:{roomId,provider:target,token:workToken}}:{}),
        ...(reference ? {reminique:{...reference,roomId}} : {}) } });
      if (own!==alive || epoch!==conversation) return;
      remembrance.accepted(reference,sent.explanation);
      question.start(roomId,target,sent);
      refs.input.value = ''; grow(); staged = []; for (const v of versions()) if (!v.chosen && v.messageId) picks[v.messageId] = v.items[(pickOrder.get(v.key) || [0])[0]].id; save(); at = -1; runStarted = Date.now();
      await refreshRoom(own);
    } catch (error) { fail(error); }
    finally { if (own === alive) { sending = false; paint(); } }
  }
  async function stop() { if (!roomId) return; try { await request(`/rooms/${roomId}/stop`, { method: 'POST', body: {} }); } catch (error) { fail(error); } }
  async function saveSettings(patch, alsoDefaults) {
    try {
      if (roomId && running) throw new Error(tr('Change this after the answer is finished.', '답변이 끝난 뒤에 바꿔 주세요.'));
      if (alsoDefaults) config = { ...config, defaults: (await request('/defaults', { method: 'PUT', body: { settings: alsoDefaults } })).defaults };
      if (roomId) { if (running) throw new Error(tr('Change this after the answer is finished.', '답변이 끝난 뒤에 바꿔 주세요.')); room = (await request(`/rooms/${roomId}`, { method: 'PUT', body: { settings: patch } })).room; }
      else draftSettings = { ...draftSettings, ...patch, ...(patch.permissions ? { permissions: { ...(draftSettings.permissions || {}), ...patch.permissions } } : {}) };
    } catch (error) { fail(error); }
    paint();
  }
  async function loadCliUpdates(own) {
    try { const data = await request('/cli-updates'); if (own !== alive) return; cliUpdates = Object.fromEntries((data.providers || []).map(item => [item.provider, item])); if (sheet === 'links') paintLinks(); } catch { /* the panel works without it */ }
  }
  async function updateCli(id) {
    if (cliUpdating) return;
    cliUpdating = id; delete cliDone[id]; paintLinks(); const own = alive;
    try {
      const result = await request(`/providers/${id}/update`, { method: 'POST', body: {} });
      cliDone[id] = result.updated ? tr(`Updated the CLI ${result.before} → ${result.after}.`, `CLI를 ${result.before} → ${result.after}로 업데이트했어요.`)
        : result.status === 'already_latest' ? tr('Where it was installed from has no newer version yet.', '설치한 곳에는 아직 더 새 버전이 없어요.')
          : tr('The CLI could not be updated.', 'CLI를 업데이트하지 못했어요.') + (result.detail ? ' ' + result.detail : '');
    } catch (error) { cliDone[id] = error?.message || tr('The CLI could not be updated.', 'CLI를 업데이트하지 못했어요.'); }
    cliUpdating = '';
    if (own !== alive) return;
    try { const [h, c] = await Promise.all([request('/health?refresh=1'), request('/config?refresh=1')]); if (own !== alive) return; health = h.providers || []; config = c; } catch { /* shown on next refresh */ }
    await loadCliUpdates(own); paint();
  }
  async function startLogin(id) {
    try { login = await request(`/providers/${id}/login`, { method: 'POST', body: {} }); paintLinks(); clearInterval(loginTimer); const own = alive;
      loginTimer = setInterval(async () => { try { const data = await request(`/providers/${id}/login`); if (own !== alive) return clearInterval(loginTimer); login = data.status === 'idle' ? null : data;
        if (!login || login.status !== 'waiting') { clearInterval(loginTimer); login = null; const h = await request('/health?refresh=1'); if (own !== alive) return; health = h.providers || []; refreshUsage(own); paint(); } } catch { clearInterval(loginTimer); login = null; } }, 1500);
    } catch (error) { fail(error); }
  }
  async function interact(node, decision) {
    const box = node.closest('[data-ask]'), id = box?.dataset.ask, item = running?.interactions?.find(entry => entry.id === id); if (!item) return;
    const body = { runId: item.runId, decision };
    if (decision === 'answer') { body.answers = {}; for (const input of box.querySelectorAll('input[data-q]')) { if (!input.value.trim()) { input.focus(); return; } body.answers[input.dataset.q] = input.value.trim(); } }
    try { await request(`/rooms/${roomId}/interactions/${id}`, { method: 'POST', body }); running = { ...running, interactions: running.interactions.filter(entry => entry.id !== id) }; paintTalk(); } catch (error) { fail(error); }
  }
  function stage(item) { if (staged.length >= attachmentLimits.count) { toast(tr(`Up to ${attachmentLimits.count} files.`, `파일은 ${attachmentLimits.count}개까지예요.`), { kind: 'error' }); return false; } staged.push(item); paintComposer(); return true; }
  function pickUp(id) { const item = recent.find(entry => entry.id === id); if (!item) return; leave(); seed = { ...assetItem(id, item.name || item.file, item.mediaType), width: item.width || 0, height: item.height || 0 }; staged = [{ assetId: id, name: item.name || item.file, thumb: thumbOf(id) }]; at = 0; paint(); refs.input.focus(); }
  function grow() { const input = refs.input; input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 168) + 'px'; refs.composer.toggleAttribute('data-tall', input.scrollHeight > 44); }

  function click(event) {
    // "Copy code" on an answer's code box copies that box's code as it was written (its text, not the shown markup).
    const copy = event.target.closest('[data-syn-action="copy-code"]');
    if (copy && root.contains(copy)) {
      const code = copy.closest('.synavique-code-block')?.querySelector('pre code')?.textContent ?? '';
      void (async () => { try { await globalThis.navigator.clipboard.writeText(code); toast(tr('Copied.', '복사했어요.'), { kind: 'success' }); } catch { toast(tr('Could not copy. Check clipboard permission.', '복사하지 못했어요. 클립보드 권한을 확인해 주세요.'), { kind: 'error' }); } })();
      return;
    }
    const node = event.target.closest('[data-act]'); if (!node || !root.contains(node)) return; const act = node.dataset.act;
    question.clear();
    if (act === 'close') { sheet = ''; openModels = ''; refs.links.removeAttribute('data-filled'); paint(); }
    else if (act === 'links' || act === 'past') { sheet = act; if (act === 'past') loadRooms().then(() => sheet === 'past' && paintPast()); else { refs.links.removeAttribute('data-filled'); refreshUsage(alive); loadCliUpdates(alive); } paint(); }
    else if (act === 'rename') startRename();
    else if (act === 'to-canvas') { const current = versions()[at]?.chosen; if (current?.assetId) { boardPick = current.assetId; paint(); request('/api/canvas/boards', { base: '' }).then(data => { boards = data.items || []; paint(); }, error => { boardPick = ''; paint(); fail(error); }); } }
    else if (act === 'canvas-cancel') { boardPick = ''; paint(); }
    else if (act === 'canvas-put' || act === 'canvas-new') putOnCanvas(act === 'canvas-new' ? '' : node.dataset.id);
    else if (act === 'canvas-open' && placed) { try { localStorage.setItem('awiw.director.canvas.v1', placed.boardId); } catch { /* the Canvas opens its latest canvas */ } location.hash = '#director/canvas'; }   // (where the card was placed: the cards, not the film)
    else if (act === 'new') { leave(); sheet = ''; paint(); refs.input.focus(); }
    else if (act === 'open-room') openRoom(node.dataset.id);
    else if (act === 'trash-room') trash(node.dataset.id);
    else if (act === 'bin') { trashOpen = !trashOpen; sure = ''; paintPast(); }
    else if (act === 'sure') { sure = node.dataset.id; paintPast(); }
    else if (act === 'unsure') { sure = ''; paintPast(); }
    else if (act === 'restore-room') restore(node.dataset.id);
    else if (act === 'purge-room') purge(node.dataset.id);
    else if (act === 'empty-bin') purge('all');
    else if (act === 'pick-up') pickUp(node.dataset.id);
    else if (act === 'stop') stop();
    else if (act === 'reminique') remembrance.open();
    else if (act === 'work') void handoff.open();
    else if (act === 'assets') picker?.openAssets();
    else if (act === 'file') refs.file.click();
    else if (act === 'unstage') { const [gone] = staged.splice(Number(node.dataset.i), 1); if (gone?.assetId && seed?.assetId === gone.assetId && !roomId) seed = null; paint(); }
    else if (act === 'goto') { at = Number(node.dataset.index); big = false; paint(); const lit = refs.talk.querySelector('.syt-lit'); if (lit) refs.talk.scrollTo({ top: lit.offsetTop - (refs.talk.clientHeight - lit.offsetHeight) / 2, behavior: 'smooth' }); }
    else if (act === 'remi-suggest' && event.isTrusted && !document.hidden) {
      refreshSuggestion();
      suggestion?.reveal();
    }
    else if (act === 'turn') {
      const order = pickOrder.get(choosing?.key), i = Number(node.dataset.i), k = order?.indexOf(i);
      if (k > 0) { shownCards(event); pickOrder.set(choosing.key, [...order.slice(k), ...order.slice(0, k)]); paint(); }
    }
    else if (act === 'choose' && choosing) {
      const {messageId,items,key}=choosing, selected=items[pickOrder.get(key)[0]];
      // Sending another message can advance past a carousel too. Only the
      // explicit "This one" action is evidence of a choice.
      const shown=shownCards(event);
      exposed=null;
      if (selected.assetId) void request(`/rooms/${roomId}/messages/${messageId}/media/${selected.id}/choose`,
        {method:'POST',body:{shown,seenSuggestion:suggestion?.wasShown(messageId)||undefined}}).catch(()=>{});
      picks[messageId]=selected.id;
      save(); at = -1; paint(); refs.input.focus();
    }
    else if (act === 'none') { refs.input.placeholder = tr('Say what is wrong with them', '어떤 점이 아닌지 말해 주세요'); refs.input.focus(); }
    else if (act === 'big') { big = !big; paint(); }
    else if (act === 'to-video') { const current = versions()[at]?.chosen; if (current?.assetId && !staged.some(item => item.assetId === current.assetId)) stage({ assetId: current.assetId, name: current.title, thumb: current.thumb }); if (!refs.input.value.trim()) refs.input.value = tr('Make this picture into a video.', '이 그림을 영상으로 만들어 줘.'); grow(); refs.input.focus(); }
    else if (act === 'answer-with') { if (answering!==node.dataset.ai) remembrance.reset(); answering = node.dataset.ai; save(); paint(); }
    else if (act === 'models') { openModels = openModels === node.dataset.ai ? '' : node.dataset.ai; paintLinks(); }
    else if (act === 'model') saveSettings({ models: { [node.dataset.ai]: node.dataset.model }, reasoning: { [node.dataset.ai]: '' } }, { models: { [node.dataset.ai]: node.dataset.model }, reasoning: { [node.dataset.ai]: '' } });
    else if (act === 'effort') saveSettings({ reasoning: { [node.dataset.ai]: node.dataset.effort } }, { reasoning: { [node.dataset.ai]: node.dataset.effort } });
    else if (act === 'rules') { sheet = 'links'; refs.links.removeAttribute('data-filled'); paint(); requestAnimationFrame(() => { refs.links.scrollTop = refs.links.scrollHeight; }); }
    else if (act === 'approval') { const next = node.dataset.mode; saveSettings({ permissions: { appApproval: next } }, { permissions: { appApproval: next } }); }
    else if (act === 'web') saveSettings({ permissions: { web: settings().permissions?.web === false } });
    else if (act === 'login') startLogin(node.dataset.ai);
    else if (act === 'cli-update') updateCli(node.dataset.ai);
    else if (act === 'allow' || act === 'deny' || act === 'answer') interact(node, act);
    else if (act === 'option') { const input = node.closest('label')?.querySelector('input'); if (input) input.value = node.dataset.value; }
  }
  function startRename() { if (!room) return; refs.title.hidden = true; refs.rename.hidden = false; refs.rename.value = room.title; refs.rename.focus(); refs.rename.select(); }
  function endRename() { refs.rename.hidden = true; refs.title.hidden = false; }
  async function rename() { if (refs.rename.hidden) return; const title = refs.rename.value.trim().slice(0, 120), id = roomId; endRename(); if (!room || !title || title === room.title) return;
    try { await request(`/rooms/${id}`, { method: 'PUT', body: { title } }); if (id === roomId) room.title = title; const item = rooms.find(entry => entry.id === id); if (item) item.title = title; paint(); if (sheet === 'past') paintPast(); } catch (error) { fail(error); } }
  // The picture or video is already in the Library; the canvas gets a card that points at it.
  async function putOnCanvas(boardId) { const current = versions()[at]?.chosen; if (!current?.assetId || current.assetId !== boardPick) return; boardPick = ''; paint();
    try { let name = boards?.find(item => item.id === boardId)?.name;
      if (!boardId) { const binding = newComposerEnvironment((await request('/api/comfy/environments', { base: '' })).items || []);
        if (!binding.environmentId) throw new Error(tr('Start ComfyUI first; a new canvas needs an engine.', '먼저 ComfyUI를 켜 주세요. 새 캔버스에는 엔진이 필요해요.'));
        const made = await request('/api/canvas/boards', { base: '', method: 'POST', body: { name: short(room?.title || current.title || tr('From Synavique', '시나비크에서'), 60), environmentId: binding.environmentId, ...(binding.executionBinding ? { executionBinding: binding.executionBinding } : {}) } });
        boardId = made.id; name = made.name; }
      await request(`/api/canvas/boards/${encodeURIComponent(boardId)}/apply`, { base: '', method: 'POST', body: { ops: [{ op: 'add', kind: current.mediaType === 'video' ? 'video' : 'image', assetId: current.assetId, title: short(current.title || '', 80), ...(current.width > 0 && current.height > 0 ? { size: [current.width, current.height] } : {}) }] } });
      placed = { assetId: current.assetId, boardId, name: name || '' }; boards = null; paint(); } catch (error) { fail(error); } }
  async function trash(id) {
    const item = rooms.find(entry => entry.id === id); if (!item) return;
    try { await request(`/rooms/${id}`, { method: 'DELETE', body: {} }); if (id === roomId) leave(); await loadRooms(); paint(); toast(tr(`"${short(item.title, 30)}" moved to the trash.`, `"${short(item.title, 30)}"을(를) 휴지통으로 옮겼어요.`)); } catch (error) { fail(error); }
  }
  async function restore(id) {
    const item = trashed.find(entry => entry.id === id); if (!item) return;
    try { await request(`/rooms/${id}/restore`, { method: 'POST', body: {} }); await loadRooms(); paint(); toast(tr(`"${short(item.title, 30)}" is back.`, `"${short(item.title, 30)}"을(를) 되살렸어요.`)); } catch (error) { fail(error); }
  }
  async function purge(id) {
    if (sure !== id) return;
    const count = id === 'all' ? trashed.length : 1, item = trashed.find(entry => entry.id === id);
    try {
      const result = id === 'all' ? await request('/trash/empty', { method: 'POST', body: {} }) : await request(`/rooms/${id}/purge`, { method: 'POST', body: {} });
      sure = ''; await loadRooms(); paint();
      toast(result.leftovers?.length ? tr('Deleted, but some of its files could not be removed.', '지웠지만 파일 일부는 지우지 못했어요.')
        : id === 'all' ? tr(`${count} talks deleted for good.`, `${count}개를 완전히 지웠어요.`) : tr(`"${short(item?.title || '', 30)}" deleted for good.`, `"${short(item?.title || '', 30)}"을(를) 완전히 지웠어요.`));
    } catch (error) { sure = ''; await loadRooms(); paint(); fail(error); }
  }
  function files(list) {
    for (const file of list) { const checked = inspectAttachmentFile(file); if (checked?.error) { toast(file.name + ' · ' + ({ size: tr('too large to attach.', '너무 커서 붙일 수 없어요.'), type: tr('this kind of file cannot be attached.', '붙일 수 없는 종류의 파일이에요.') }[checked.error] || tr('this file name cannot be used.', '쓸 수 없는 파일 이름이에요.')), { kind: 'error' }); continue; } stage({ file, name: file.name, thumb: file.type.startsWith('image/') ? URL.createObjectURL(file) : '', progress: 0 }); }
    refs.file.value = '';
  }

  function mount(host) {
    unmount(); if (!host) return; const own = ++alive, memory = saved();
    answering = AIS.includes(memory.answering) ? memory.answering : 'claude'; picks = memory.picks && typeof memory.picks === 'object' ? memory.picks : {};
    root = host.ownerDocument.createElement('div'); root.className = 'syt'; root.dataset.view = 'empty'; host.replaceChildren(root); shell();
    root.addEventListener('click', click);
    root.addEventListener('scroll', () => { root.scrollTop = 0; root.scrollLeft = 0; });
    refs.composer.addEventListener('submit', event => { event.preventDefault(); send(); });
    refs.input.addEventListener('input', grow);
    pairs=mountAssistantPairs({host:root,field:'[data-ref="input"]',dock:refs.composer,esc,toast,
      L:koEn,
      context:()=>{
        const option=remembrance.current();
        if (sending || running || staged.length || handoff.token() || option?.mode!=='auto' || option.topics) return null;
        return {surface:'synavique',id:[roomId,answering,option.revision].join('/'),revision:conversation};
      },
    });
    refs.input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); send(); } });
    refs.file.addEventListener('change', () => files([...refs.file.files]));
    refs.rename.addEventListener('keydown', event => { if (event.isComposing) return; if (event.key === 'Enter') { event.preventDefault(); rename(); } else if (event.key === 'Escape') { event.stopPropagation(); endRename(); refs.title.focus(); } });
    refs.rename.addEventListener('blur', () => rename());
    refs.facts.addEventListener('wheel', event => { const row = event.target.closest?.('.syt-boards'); if (row && !event.shiftKey && Math.abs(event.deltaY) > Math.abs(event.deltaX)) { row.scrollLeft += event.deltaY; event.preventDefault(); } }, { passive: false });
    root.addEventListener('keydown', event => { if (event.key === 'Escape' && (sheet || big)) { sheet = ''; big = false; paint(); } });
    pickerHost = host.ownerDocument.createElement('div'); pickerHost.hidden = true; root.after(pickerHost);
    picker = createImageEditSourcePicker({ icon, escapeHtml, assetsOnly: true, dialogContainer: () => globalThis.document?.body,
      getMessage: key => ({ useThis: tr('Bring into the talk', '이야기에 가져오기'), assetsDescription: tr('The picture is attached to your next words.', '고른 그림이 다음 말에 함께 붙습니다.') })[key],
      onChoose: value => { if (value?.assetId) stage({ assetId: value.assetId, name: value.name || value.file || tr('Picture', '그림'), thumb: thumbOf(value.assetId) }); } });
    picker.mount(pickerHost);
    onLanguage = () => { const text = refs.input?.value || ''; const keep = { roomId }; mount(host); if (refs.input) { refs.input.value = text; } if (keep.roomId && !roomId) openRoom(keep.roomId); };
    globalThis.addEventListener?.('awiw:languagechange', onLanguage, { once: true });
    const link = new URLSearchParams(globalThis.location?.hash.split('?')[1]);
    paint(); loadSide(own); loadRooms().then(() => {
      if (own !== alive || roomId) return;
      const target = rooms.find(item => item.id === link.get('room'));
      const last = rooms.find(item => item.id === memory.roomId && item.running);
      if (target) openRoom(target.id, link.get('message') || '');
      else if (link.has('room')) toast(tr('This conversation is no longer available.', '이 대화를 열 수 없어요.'), { kind: 'error' });
      else if (last) openRoom(last.id); else paintHub();
    });
    usageTimer = setInterval(() => refreshUsage(own), 60000);
  }
  let onLanguage = null;
  function unmount() {
    refs.frame?.removeEventListener('load',refreshSuggestion,true);
    refs.frame?.removeEventListener('playing',startComparison,true);
    refs.frame?.removeEventListener('volumechange',resetPlayback,true);
    document.removeEventListener('visibilitychange',resetPlayback);
    refs.frame?.removeEventListener('timeupdate',refreshSuggestion,true);
    suggestion?.reset();suggestion=null;
    review?.dispose();review=null;
    exposed=null;
    question?.dispose();question=null;
    pairs?.dispose(); pairs=null;
    conversation++; handoff?.reset(); handoff=null; remembrance?.dispose(); remembrance=null;
    originMessage = '';
    alive++; events?.close(); events = null; clearInterval(poll); clearInterval(usageTimer); clearInterval(tick); clearInterval(loginTimer); poll = usageTimer = tick = loginTimer = null;
    if (onLanguage) globalThis.removeEventListener?.('awiw:languagechange', onLanguage); onLanguage = null;
    picker?.unmount(); picker = null; pickerHost?.remove(); pickerHost = null;
    root?.remove(); root = null; roomId = ''; room = null; messages = []; running = false; live.clear(); seed = null; staged = []; sheet = ''; sending = false; big = false; at = -1;
  }
  return { mount, unmount };
}
