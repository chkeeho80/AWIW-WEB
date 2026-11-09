import { getLocale } from './i18n.js';
import { iconPath } from './icons.js';

const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
const text = value => typeof value === 'string' ? value : '';

// A derived, cited view of saved replies. Only an explicit click runs inference.
export function createSynaviqueTopics({ request, onBusyChange = () => {} }) {
  const states = new Map(); let selected = '', destroyed = false, signature = '';
  const node = (tag, className = '', value) => { const element = document.createElement(tag); element.className = className; if (value !== undefined) element.textContent = value; return element; };
  const element = node('section', 'synavique-topics'); element.hidden = true;
  element.setAttribute('aria-label', tr('Conversation points', '대화 논점'));
  const stateFor = id => { if (!states.has(id)) states.set(id, { data: null, error: '', loading: false, analyzing: false, busy: false, version: 0 }); return states.get(id); };
  const url = id => `/rooms/${encodeURIComponent(id)}/topics`;
  function render() {
    if (destroyed) return;
    element.hidden = !selected; if (!selected) { signature = ''; element.replaceChildren(); return; }
    const state = stateFor(selected), data = state.data, analysis = data?.analysis;
    const key = JSON.stringify([selected, data, state.error, state.loading, state.analyzing, state.busy, getLocale()]);
    if (key === signature) return; signature = key;
    const heading = node('div', 'synavique-topic-heading'), title = node('h3', '', tr('Topics', '논점'));
    const status = node('span', 'synavique-topic-status'); status.setAttribute('role', 'status');
    const inProgress = state.analyzing || data?.status === 'running', stale = data?.status === 'stale';
    status.textContent = inProgress ? tr('Organizing…', '정리 중…') : state.loading ? tr('Loading…', '불러오는 중…') : stale ? tr('New replies · refresh needed', '새 답변 · 갱신 필요') : analysis ? tr('AI summary', 'AI 정리') : '';
    if (analysis) {
      const scope = analysis.source || data.source;
      status.title = [data.model?.id === analysis.modelId ? data.model.name : analysis.modelId, analysis.createdAt,
        scope ? tr(`${scope.messageCount} saved messages · ${scope.omittedCount || 0} omitted`, `저장 메시지 ${scope.messageCount}개 · 범위 밖 ${scope.omittedCount || 0}개`) : '',
        scope?.omittedExcerptCount ? tr(`${scope.omittedExcerptCount} excerpts outside analysis scope`, `분석 범위 밖 발췌 ${scope.omittedExcerptCount}개`) : ''].filter(Boolean).join('\n');
    }
    const counts = node('div', 'synavique-topic-counts'), topics = Array.isArray(analysis?.topics) ? analysis.topics : [];
    for (const [kind, label] of [['agreement', tr('Agree', '합의')], ['disagreement', tr('Different', '의견 다름')]]) {
      const count = topics.filter(item => item.kind === kind).length;
      if (count) { const badge = node('span', 'synavique-topic-count', `${label} ${count}`); badge.dataset.kind = kind; counts.append(badge); }
    }
    const action = node('button', 'synavique-button synavique-topic-action'); action.type = 'button';
    action.textContent = inProgress ? tr('Stop', '중지') : topics.length ? tr('Refresh', '갱신') : tr('Organize points', '논점 정리');
    action.setAttribute('aria-label', inProgress ? tr('Stop organizing points', '논점 정리 중지') : tr('Organize conversation points', '대화 논점 정리'));
    action.disabled = state.loading || !inProgress && (state.busy || data?.status === 'empty' || data?.available === false || !data?.sourceDigest && !state.error);
    action.title = tr('Uses the installed local AI only when requested. Quotes link back to the saved replies.', '요청할 때만 설치된 로컬 AI로 정리합니다. 인용은 저장된 답변 원문으로 연결됩니다.');
    if (topics.length && !inProgress) { const image = node('img', 'icon'); image.src = iconPath('refresh-cw'); image.alt = ''; image.width = 14; image.height = 14; action.replaceChildren(image); }
    action.addEventListener('click', () => { if (inProgress) void cancel(selected); else void analyze(selected); });
    heading.append(title, status, counts, action); element.replaceChildren(heading);
    if (topics.length) {
      const list = node('ul', 'synavique-topic-list');
      for (const topic of topics) {
        const row = node('li', 'synavique-topic-row'); row.dataset.kind = topic.kind;
        const summary = node('button', 'synavique-topic-summary'); summary.type = 'button'; summary.textContent = text(topic.summary); summary.title = text(topic.summary);
        const citations = Array.isArray(topic.citations) ? topic.citations : [];
        summary.dataset.synAction = 'jump-message'; summary.dataset.messageId = text(citations[0]?.messageId); summary.disabled = !summary.dataset.messageId;
        const sources = node('span', 'synavique-topic-citations');
        const messageSources = new Map();
        for (const citation of citations) {
          const prior = messageSources.get(citation.messageId);
          if (prior) prior.title += '\n' + text(citation.quote);
          else {
            const source = node('button', 'synavique-button synavique-topic-source', citation.provider === 'codex' ? 'Codex' : citation.provider === 'claude' ? 'Claude' : tr('You', '나')); source.type = 'button'; source.dataset.synAction = 'jump-message'; source.dataset.messageId = text(citation.messageId); source.title = text(citation.quote); sources.append(source); messageSources.set(citation.messageId, source);
          }
        }
        row.append(summary, sources); list.append(row);
      }
      element.append(list);
    }
    const detail = state.error || text(data?.error?.message) || (!analysis && !inProgress && !state.loading ? text(data?.reason) || (data?.status === 'empty' ? tr('Add substantive AI replies to organize this conversation.', 'AI의 구체적인 답변이 생기면 논점을 정리할 수 있습니다.') : data?.available === false ? tr('An installed local AI is needed to organize points.', '논점 정리에는 설치된 로컬 AI가 필요합니다.') : tr('Organize the saved replies into points with source links.', '저장된 답변을 원문 링크가 있는 논점으로 정리합니다.')) : '');
    if (detail) { const note = node('p', 'synavique-topic-detail', detail); note.dataset.error = String(Boolean(state.error || data?.error)); element.append(note); }
  }
  async function refresh(id = selected) {
    if (!id || destroyed) return;
    const state = stateFor(id); if (state.loading || state.analyzing) return;
    const version = ++state.version; state.loading = true; state.error = ''; if (selected === id) render();
    try { const data = await request(url(id)); if (!destroyed && version === state.version) state.data = data; }
    catch (error) { if (!destroyed && version === state.version && error.name !== 'AbortError') state.error = error.message; }
    finally { if (!destroyed && version === state.version) { state.loading = false; if (selected === id) { render(); onBusyChange(); } } }
  }
  async function analyze(id) {
    if (!id || destroyed) return;
    await refresh(id); const state = stateFor(id);
    if (destroyed || state.busy || state.analyzing || state.data?.status === 'empty' || !state.data?.sourceDigest || state.data.available === false) return;
    const version = ++state.version; state.analyzing = true; state.error = ''; state.controller = new AbortController(); if (selected === id) render();
    if (selected === id) onBusyChange();
    try { const data = await request(url(id), { method: 'POST', body: { sourceDigest: state.data.sourceDigest, language: getLocale() === 'ko' ? 'ko' : 'en', refresh: true }, signal: state.controller.signal }); if (!destroyed && version === state.version) state.data = data; }
    catch (error) { if (!destroyed && version === state.version && error.name !== 'AbortError') state.error = error.message; }
    finally { if (!destroyed && version === state.version) { state.analyzing = false; if (selected === id) { render(); onBusyChange(); } } }
  }
  async function cancel(id) {
    const state = stateFor(id); state.version++; state.controller?.abort(); state.analyzing = false;
    try { await request(url(id) + '/cancel', { method: 'POST', body: {} }); } catch (error) { if (!destroyed) state.error = error.message; }
    await refresh(id);
  }
  return {
    element,
    selectRoom(id) { selected = text(id); signature = ''; render(); if (selected) void refresh(selected); },
    refresh,
    isRunning(id = selected) { const state = states.get(id); return Boolean(state && (state.analyzing || state.data?.status === 'running')); },
    updateRun(running) { if (!selected) return; const state = stateFor(selected); const busy = Boolean(running); if (state.busy !== busy) { state.busy = busy; render(); } },
    invalidate() { if (!selected) return; const state = stateFor(selected); if (state.data?.analysis && state.data.status !== 'running') { state.data = { ...state.data, status: 'stale' }; render(); } },
    destroy() { destroyed = true; for (const state of states.values()) state.controller?.abort(); element.remove(); states.clear(); },
  };
}
