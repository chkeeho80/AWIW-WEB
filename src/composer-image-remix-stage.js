import { t, getLocale } from './i18n.js';
import './locales/composer-image-remix-stage.js';
import { loadMaterialCatalog } from './composer-image-materials.js';

// Remix of a result, on the stage. The picture is read into seven lines, the lines to change are chosen, and three
// new pictures are made at once. On this PC's AI the new details are drawn from the app's own materials (never twice
// in one work); a connected paid AI writes them itself. Reading the picture always happens on this PC.
const CATEGORIES = ['subject', 'composition', 'style', 'background', 'lighting', 'color', 'mood'];
const DEFAULTS = { subject: 'keep', composition: 'keep', style: 'keep', background: 'change', lighting: 'change', color: 'change', mood: 'keep' };
const MATERIAL_OF = { composition: 'composition', style: 'styles', background: 'environment', lighting: 'lighting', color: 'colors', mood: 'mood' };
const tr = (key, values) => t('imageRemixStage.' + key, values);
const ACTIVE = ['queued', 'running', 'canceling'];
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$/.test(value);
const short = (value, limit) => { const text = String(value || '').trim(); if (text.length <= limit) return text; const cut = text.slice(0, limit), stop = cut.lastIndexOf('. '); return (stop > limit / 2 ? cut.slice(0, stop + 1) : cut).trim(); };
// When the subject or the framing stays, the picture itself is given to a reference-edit engine, so the same person
// and place carry over; otherwise the new picture is drawn from words alone.
const ENGINES = [['flux3-reference-edit', 'flux3ReferenceEdit', 'FLUX.3'], ['reference-edit', 'referenceEdit', 'Qwen']];
const WHOLE = { subject: 'the subject (the same person or thing: face, body, hair and clothing)', composition: 'the framing, pose and camera angle', style: 'the visual style', background: 'the place and background', lighting: 'the lighting', color: 'the colors', mood: 'the mood' };
const PART = { subject: 'the subject', composition: 'the framing', style: 'the visual style', background: 'the place and background', lighting: 'the lighting', color: 'the colors', mood: 'the mood' };
export function imageRemixInstruction({ keep, change, direction, idea, prompt }) {
  const parts = [], given = change.filter(category => direction?.[category]);
  if (keep.length) parts.push(`Keep ${keep.map(category => WHOLE[category]).join('; ')} of this picture exactly as they are.`);
  for (const category of given) parts.push(`Change ${PART[category]} to: ${String(direction[category]).replace(/[.s]+$/, '')}.`);
  if (given.length < change.length || idea) parts.push(`Change only ${change.map(category => PART[category]).join(', ')}. The new picture: ${short(prompt, 5200)}`);
  return parts.join(' ').slice(0, 7900);
}
const materialText = item => short(item?.text || item?.strengths?.blend?.natural?.[0] || item?.natural?.[0] || item?.name, 880);

export function restoreImageRemixStage(value, jobIds = null) {
  const seen = {};
  for (const category of CATEGORIES) seen[category] = Array.isArray(value?.seen?.[category]) ? value.seen[category].filter(id).slice(-400) : [];
  const titles = Array.isArray(value?.titles) ? value.titles.filter(item => typeof item === 'string' && item.trim()).map(item => item.slice(0, 200)).slice(-60) : [];
  const parents = {};
  for (const [child, parent] of Object.entries(value?.parents || {}).slice(-256)) if (id(child) && id(parent) && (!jobIds || jobIds.includes(child))) parents[child] = parent;
  const refs = Array.isArray(value?.refs) ? value.refs.filter(item => id(item) && (!jobIds || jobIds.includes(item))).slice(-256) : [];
  return { seen, titles, parents, refs };
}

export function createImageRemixStage({ fetcher = (...args) => fetch(...args), esc, getHost, getContext = () => ({}), picture = () => null, makePictures, selectJob = () => {}, onChange = () => {}, openSetup = null, pollMs = 1500 }) {
  let kept = restoreImageRemixStage(), session = null, token = 0;
  const read = new Map(); // result → what was read from it, so opening the same picture again does not read it twice
  const ko = () => getLocale() === 'ko';
  const workspace = () => getHost()?.querySelector('.ci-workspace');
  const layer = () => workspace()?.querySelector(':scope > [data-cir]');
  const alive = own => own === token && session;
  async function call(url, body) {
    const response = await fetcher(url, { method: body === undefined ? 'GET' : 'POST', headers: { 'X-AWIW-Request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(String(data?.error?.message || data?.error || tr('failed')).slice(0, 600));
    return data;
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  async function finished(run, own) {
    let current = run.run || run;
    while (ACTIVE.includes(current.status)) { await wait(pollMs); if (!alive(own)) return null; const data = await call('/api/image/remix/runs/' + encodeURIComponent(current.id)); current = data.run || data; if (alive(own)) { session.runId = current.id; } }
    if (current.status !== 'complete') throw new Error(current.error || tr(current.status === 'canceled' ? 'canceled' : 'failed'));
    return current;
  }
  function model(status, kind) {
    const rows = status.models || status.groups?.flatMap(group => group.models || []) || [], row = rows.find(item => item.id === status[kind + 'ModelId']);
    if (!row || row.available === false || row[kind === 'analysis' ? 'canAnalyze' : 'canRemix'] === false || status[kind + 'Ready'] === false) throw Object.assign(new Error(tr(kind === 'analysis' ? 'needReader' : 'needWriter')), { needsAi: true });
    return row.id;
  }
  const dataUrl = blob => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error(tr('failed'))); reader.readAsDataURL(blob); });

  // The picture's bytes: a photo the person brought is already in hand; a result is read from its file.
  async function pixels() { if (session.blob) return session.blob; const response = await fetcher(session.url); if (!response.ok) throw new Error(tr('pictureGone')); return response.blob(); }

  async function open(job, file) {
    const context = getContext();
    if (!job?.promptId || !file?.url || !context.environmentId || context.locked) return;
    const own = ++token;
    session = { jobId: job.promptId, url: file.url, blob: file.blob || null, name: file.filename || 'picture.png', environmentId: context.environmentId, step: 'read', reading: true, working: false, error: '', choices: { ...DEFAULTS }, idea: '', brain: 'local', brainName: '', analysis: null, round: null, runId: '' };
    paint(); onChange();
    try {
      const status = await call('/api/image/remix/status?environmentId=' + encodeURIComponent(session.environmentId)); if (!alive(own)) return;
      session.paid = status.brain?.kind === 'paid'; session.brain = session.paid ? 'paid' : 'local'; session.brainName = status.brain?.kind === 'paid' ? String(status.brain.name || '') : '';
      session.writer = model(status, 'remix');
      try { const editing = (await call(`/api/comfy/environments/${encodeURIComponent(session.environmentId)}/image/edit/catalog`)).editing || {}, engine = ENGINES.find(row => editing[row[1]]?.available); if (alive(own) && engine) { session.engine = engine[0]; session.engineName = engine[2]; } } catch { /* without an edit engine the pictures are drawn from words */ }
      if (!alive(own)) return;
      const known = read.get(session.jobId + '|' + session.url);
      if (known) Object.assign(session, known);
      else {
        const reader = model(status, 'analysis');
        const bytes = await pixels();
        const source = await call(`/api/comfy/environments/${encodeURIComponent(session.environmentId)}/video/sources`, { dataUrl: await dataUrl(bytes), name: session.name }); if (!alive(own)) return;
        session.sourceId = (source.source || source).id;
        const run = await finished(await call('/api/image/remix/analyze', { environmentId: session.environmentId, sourceId: session.sourceId, modelId: reader, locale: getLocale() === 'ko' ? 'ko' : 'en' }), own); if (!run || !alive(own)) return;
        session.analysis = { id: run.id, traits: run.analysis?.traits || {} };
        read.set(session.jobId + '|' + session.url, { sourceId: session.sourceId, analysis: session.analysis });
      }
      session.reading = false; paint();
    } catch (error) { if (alive(own)) { session.reading = false; session.error = error.message || tr('failed'); session.needsAi = Boolean(error.needsAi); paint(); } }
    finally { if (alive(own)) onChange(); }
  }
  function close() { if (!session) return; token++; const run = session.working ? session.runId : ''; session = null; layer()?.remove(); delete workspace()?.dataset.cirOpen; if (run) void call('/api/image/remix/runs/' + encodeURIComponent(run) + '/cancel', {}).catch(() => {}); onChange(); }

  async function make() {
    if (!session || session.working || session.reading || !session.analysis) return;
    const change = CATEGORIES.filter(category => session.choices[category] === 'change'), keep = CATEGORIES.filter(category => session.choices[category] === 'keep');
    if (!change.length) return;
    const own = token; session.working = true; session.error = ''; session.step = 'ways'; session.round = { state: 'thinking', picks: [], candidates: [], ids: [] }; paint(); onChange();
    try {
      let picks = [{}, {}, {}], directions;
      if (session.brain === 'local') {
        const catalog = await loadMaterialCatalog(fetcher); if (!alive(own)) return;
        for (const category of change) {
          const rows = (catalog[MATERIAL_OF[category]] || []).filter(item => item?.id && materialText(item)); if (!rows.length) continue;
          const used = new Set(kept.seen[category]);
          for (const pick of picks) {
            let pool = rows.filter(item => !used.has(item.id)); if (!pool.length) { used.clear(); kept.seen[category] = []; pool = rows; }
            const item = pool[Math.floor(Math.random() * pool.length)]; used.add(item.id); pick[category] = item;
          }
        }
        if (picks.some(pick => Object.keys(pick).length)) directions = picks.map(pick => Object.fromEntries(Object.entries(pick).map(([category, item]) => [category, materialText(item)])));
      }
      session.round.picks = picks; paint();
      const body = { environmentId: session.environmentId, sourceId: session.sourceId, analysisId: session.analysis.id, modelId: session.writer, keep, change, idea: session.idea.trim(), locale: ko() ? 'ko' : 'en',
        ...(directions ? { directions } : {}), ...(kept.titles.length ? { avoid: kept.titles.slice(-40) } : {}), brain: session.brain };
      const run = await finished(await call('/api/image/remix/runs', body), own); if (!run || !alive(own)) return;
      const candidates = (run.candidates || []).slice(0, 3); if (candidates.length !== 3) throw new Error(tr('failed'));
      session.round.candidates = candidates; session.round.state = 'making'; paint();
      let reference = null;
      if (byReference(keep)) {
        if (!session.edit) { const made = await call(`/api/comfy/environments/${encodeURIComponent(session.environmentId)}/image/edit/sources`, { imageDataUrl: await dataUrl(await pixels()), name: session.name }); if (!alive(own)) return; const row = made.source || made; session.edit = { sourceId: row.id, width: row.width, height: row.height }; }
        reference = { engine: session.engine, ...session.edit, instructions: candidates.map((candidate, index) => imageRemixInstruction({ keep, change, direction: directions?.[index], idea: session.idea.trim(), prompt: candidate.positivePrompt })) };
      }
      session.round.reference = Boolean(reference);
      const ids = await makePictures({ sourceJobId: session.jobId, runId: run.id, candidates, reference }); if (!alive(own)) return;
      if (reference) kept.refs = [...kept.refs, ...ids.filter(Boolean)].slice(-256);
      session.round.ids = ids; session.round.state = 'made';
      for (const [index, pick] of picks.entries()) for (const [category, item] of Object.entries(pick)) if (!kept.seen[category].includes(item.id)) kept.seen[category].push(item.id);
      for (const candidate of candidates) kept.titles.push(String(candidate.title || '').slice(0, 200));
      kept.titles = kept.titles.slice(-60);
      for (const child of ids) if (child) kept.parents[child] = session.jobId;
    } catch (error) { if (alive(own)) { session.error = error.message || tr('failed'); if (!session.round?.ids.length) { session.step = 'read'; session.round = null; } } }
    finally { if (alive(own)) { session.working = false; paint(); onChange(); } }
  }

  const byReference = keep => Boolean(session?.engine) && (keep.includes('subject') || keep.includes('composition'));
  const keptNow = () => CATEGORIES.filter(category => session.choices[category] === 'keep');
  const label = category => tr(category);
  const pickName = item => ko() ? item.nameKo || item.name : item.name;
  function readView() {
    // The picture could not be read (the local reader sometimes returns an unusable answer): say so and offer to read again.
    // The AI on this PC is missing: that is the whole reason, so it is the title, and preparing it is the one button.
    if (!session.reading && !session.analysis && session.needsAi && openSetup) return `<div class="cir-read"><h2>${esc(tr('needAiTitle'))}</h2><p class="cir-help">${esc(session.error)} ${esc(tr('needAiHelp'))}</p><div class="cir-toward"><button type="button" class="cir-go" data-cir-act="setup">${esc(tr('prepareAi'))}</button></div></div>`;
    if (!session.reading && !session.analysis) return `<div class="cir-read"><h2>${esc(tr('unreadTitle'))}</h2><p class="cir-help">${esc(tr('unreadHelp'))}</p><div class="cir-toward"><button type="button" class="cir-go" data-cir-act="retry">${esc(tr('readAgain'))}</button></div></div>`;
    const traits = session.analysis?.traits || {}, some = CATEGORIES.some(category => session.choices[category] === 'change');
    return `<div class="cir-read"><h2>${esc(tr(session.reading ? 'readingTitle' : 'readTitle'))}</h2><p class="cir-help">${esc(tr(session.reading ? 'readingHelp' : 'readHelp'))}</p>
      <div class="cir-parts">${session.reading ? '' : CATEGORIES.map((category, index) => `<button type="button" class="cir-part" style="--i:${index}" data-cir-part="${category}" data-cir-category="${category}" aria-pressed="${session.choices[category] === 'change'}"><b>${esc(label(category))}</b><span lang="en">${esc(traits[category] || tr('notSeen'))}</span><em>${esc(tr(session.choices[category] === 'change' ? 'change' : 'keep'))}</em></button>`).join('')}</div>
      ${session.reading ? '' : `<div class="cir-toward"><input type="text" data-cir-idea maxlength="2000" placeholder="${esc(tr('ideaPlaceholder'))}" value="${esc(session.idea)}" aria-label="${esc(tr('idea'))}"><button type="button" class="cir-go" data-cir-act="make" ${some ? '' : 'disabled'}>${esc(tr('make'))}</button></div>
      <p class="cir-note"${byReference(keptNow()) ? ' data-cir-reference' : ''}>${esc(byReference(keptNow()) ? tr('keepNoteReference', { engine: session.engineName }) : tr(session.engine ? 'keepNoteWords' : 'keepNote'))}</p>`}</div>`;
  }
  function tile(index) {
    const round = session.round, candidate = round.candidates[index], pick = round.picks[index] || {}, jobId = round.ids[index], shot = jobId ? picture(jobId) : null;
    const status = !candidate ? tr(session.brain === 'paid' ? 'thinkingPaid' : 'thinking') : shot?.url ? '' : shot?.failed ? shot.error || tr('failed') : tr('making');
    const named = Object.values(pick).map(pickName), swaps = Object.entries(pick).map(([category, item]) => `<span class="cir-swap" data-cir-category="${category}"><small>${esc(label(category))}</small>${esc(pickName(item))}</span>`).join('');
    return `<button type="button" class="cir-way${shot?.url ? ' is-done' : ''}" style="--i:${index}" data-cir-way="${index}" ${shot?.url ? '' : 'disabled'}><span class="cir-shot">${shot?.url ? `<img src="${esc(shot.url)}" alt="">` : shot?.previewUrl ? `<img class="is-preview" src="${esc(shot.previewUrl)}" alt="">` : ''}${status ? `<em>${esc(status)}</em>` : ''}</span>
      <strong>${esc(named.length ? named.slice(0, 2).join(' · ') : candidate?.title || '…')}</strong>${!named.length && candidate?.summary ? `<span class="cir-line">${esc(candidate.summary)}</span>` : ''}${swaps ? `<span class="cir-swaps">${swaps}</span>` : ''}<span class="cir-open">${esc(tr('openThis'))}</span></button>`;
  }
  function waysView() {
    const keep = CATEGORIES.filter(category => session.choices[category] === 'keep').map(label).join(' · '), change = CATEGORIES.filter(category => session.choices[category] === 'change').map(label).join(' · ');
    const seenCount = CATEGORIES.reduce((count, category) => count + kept.seen[category].length, 0);
    return `<div class="cir-head"><h2>${esc(tr(session.round.state === 'made' ? 'madeTitle' : 'makingTitle'))}</h2><p class="cir-kept">${esc(tr('keep'))}: <b>${esc(keep || '—')}</b><br>${esc(tr('change'))}: <b>${esc(change)}</b>${session.idea.trim() ? `<br>${esc(tr('idea'))}: <b>${esc(session.idea.trim())}</b>` : ''}</p>
        <button type="button" data-cir-act="more" ${session.working ? 'disabled' : ''}>${esc(tr('more'))}</button><button type="button" data-cir-act="reread" ${session.working ? 'disabled' : ''}>${esc(tr('reread'))}</button>
        <small>${esc(session.brain === 'paid' ? tr('avoidPaid') : tr('avoidLocal', { n: seenCount }))}</small><small>${esc(session.round.reference ? tr('drawnReference', { engine: session.engineName }) : session.round.state === 'thinking' ? '' : tr('drawnWords'))}</small></div>
      <div class="cir-trio">${[0, 1, 2].map(tile).join('')}</div>`;
  }
  function markup() {
    const who = session.brain === 'paid' ? tr('whoPaid', { name: session.brainName || 'AI' }) : tr('whoLocal');
    return `<div class="cir-pic"><img src="${esc(session.url)}" alt=""><i class="cir-scan" aria-hidden="true"></i></div>
      <p class="cir-under"><i aria-hidden="true"></i><span>${esc(who)}</span>${session.paid && !session.working ? `<button type="button" data-cir-act="seat">${esc(tr(session.brain === 'paid' ? 'toLocal' : 'toPaid', { name: session.brainName || 'AI' }))}</button>` : ''}<button type="button" data-cir-act="close">${esc(tr('back'))}</button></p>
      ${session.error && !(session.needsAi && openSetup && !session.analysis) ? `<p class="cir-error" role="alert">${esc(session.error)}${session.needsAi && openSetup ? ` <button type="button" data-cir-act="setup">${esc(tr('prepareAi'))}</button>` : ''}</p>` : ''}${session.step === 'ways' && session.round ? waysView() : readView()}`;
  }
  function paint() {
    const root = workspace(); if (!root) return;
    if (!session) { layer()?.remove(); delete root.dataset.cirOpen; return; }
    let node = layer();
    if (!node) {
      node = root.ownerDocument.createElement('div'); node.className = 'cir'; node.dataset.cir = ''; root.append(node);
      node.addEventListener('click', event => {
        const part = event.target.closest('[data-cir-part]'); if (part && session && !session.working) { session.choices[part.dataset.cirPart] = session.choices[part.dataset.cirPart] === 'change' ? 'keep' : 'change'; paint(); return; }
        const way = event.target.closest('[data-cir-way]'); if (way && session?.round) { const jobId = session.round.ids[Number(way.dataset.cirWay)]; if (jobId && picture(jobId)?.url) { close(); selectJob(jobId); } return; }
        const act = event.target.closest('[data-cir-act]')?.dataset.cirAct;
        if (act === 'seat' && session?.paid && !session.working) { session.brain = session.brain === 'paid' ? 'local' : 'paid'; paint(); } else if (act === 'close') close(); else if (act === 'setup') openSetup?.(); else if (act === 'retry' && session && !session.reading) void open({ promptId: session.jobId }, { url: session.url, blob: session.blob, filename: session.name }); else if (act === 'make' || act === 'more') void make(); else if (act === 'reread' && session && !session.working) { session.step = 'read'; session.error = ''; paint(); }
      });
      node.addEventListener('input', event => { if (event.target.matches('[data-cir-idea]') && session) session.idea = event.target.value.slice(0, 2000); });
      node.addEventListener('keydown', event => { if (event.key === 'Escape') { event.stopPropagation(); close(); } else if (event.key === 'Enter' && event.target.matches('[data-cir-idea]')) { event.preventDefault(); void make(); } });
    }
    root.dataset.cirOpen = session.step; node.dataset.step = session.step; node.toggleAttribute('data-reading', session.reading);
    const next = markup();
    if (node.dataset.content !== next) {
      const focused = node.ownerDocument.activeElement?.matches?.('[data-cir-idea]');
      node.innerHTML = next; node.dataset.content = next;
      if (focused) { const input = node.querySelector('[data-cir-idea]'); input?.focus(); input?.setSelectionRange(input.value.length, input.value.length); }
    }
  }
  // After the AI on this PC was prepared in its settings window: read the picture again if that was what stopped it.
  function retry() { if (session && session.needsAi && !session.reading && !session.working) void open({ promptId: session.jobId }, { url: session.url, blob: session.blob, filename: session.name }); }
  return { open, close, retry, paint, isOpen: () => Boolean(session), busy: () => Boolean(session?.working), parentOf: jobId => kept.parents[jobId] || '', referenceIds: () => kept.refs.slice(),
    exportState: () => JSON.parse(JSON.stringify(kept)), restoreState(value, jobIds) { token++; session = null; kept = restoreImageRemixStage(value, jobIds); layer()?.remove(); delete workspace()?.dataset.cirOpen; } };
}
