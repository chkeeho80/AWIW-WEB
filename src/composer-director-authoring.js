import {renderVideoEditorLink} from './video-edit-entry.js';

// External authoring stays read-only. User review is a separate, exact-delivery
// action and must never pass through the legacy draft autosave path.
export const isExternalDirectorWork = project => project?.authoring?.mode === 'external-mcp';

export function externalDirectorReviewRoute(hash) {
  if (typeof hash !== 'string' || !hash.startsWith('#director/film?')) return null;
  const query = new URLSearchParams(hash.slice(hash.indexOf('?') + 1));
  const valid = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
  // An invalid/non-current delivery remains a mismatch, never a request to
  // silently accept the current delivery instead.
  return valid(query.get('project')) ? {projectId:query.get('project'),deliveryId:query.get('delivery') || ''} : null;
}

export function externalDirectorPreviewUrl(delivery) {
  const assetId = delivery?.assetId;
  const expected = typeof assetId === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(assetId) ? `/api/gallery/images/${encodeURIComponent(assetId)}/file` : '';
  return expected && delivery.previewUrl === expected ? expected : '';
}

function workingPreview(film) {
  const value = film?.preview;
  const saved = value?.status === 'saved-production-result' && film.completed === true
    && film.currentOutput?.valid === true && film.currentOutput.renderOperationId === value.renderOperationId
    && film.currentOutput.sourceRevision === value.sourceRevision;
  return (value?.status === 'working-preview-review-in-progress' || saved) && value.finalApproval === false
    && /^[a-f0-9]{64}$/.test(value.sourceRevision || '') && /^[A-Za-z0-9_-]{1,200}$/.test(value.renderOperationId || '')
    && value.renderOperationId === film.currentRenderOperationId ? value : null;
}
function reviewMedia(film) {
  const preview = workingPreview(film), delivery = film?.delivery;
  const isPreview = Boolean(preview && (!delivery || delivery.renderOperationId !== preview.renderOperationId
    || delivery.sourceRevision !== preview.sourceRevision || delivery.assetId !== preview.assetId));
  const isCompletedPreview = isPreview && preview.status === 'saved-production-result';
  return { delivery: isPreview ? null : delivery, media: isPreview ? preview : delivery,
    isPreview, isCompletedPreview, isWorking: isPreview && !isCompletedPreview };
}
function productionPresentation(film) {
  const value = film?.production;
  if (!value?.enabled) return null;
  const delegated = value.delegation?.active === true && Array.isArray(value.delegation.shotIds) && value.delegation.shotIds.includes(value.nextShotId);
  const userConfirmation = value.mode === 'user-confirmation';
  const sceneAssessment = ['awaiting-scene-choice', 'automatic-scene-assessment'].includes(value.phase);
  const kind = value.phase === 'stopped' ? 'stopped' : value.phase === 'planning-check-required' ? 'planning-check'
    : sceneAssessment ? userConfirmation && value.normalChoiceWait === true ? 'choice'
      : userConfirmation && delegated ? 'delegated' : 'automatic'
      : value.phase === 'production-scenes-accepted' ? 'scenes-ready' : userConfirmation && delegated ? 'delegated' : 'planning';
  return { kind, label: 'externalProduction_' + kind, help: 'externalProductionHelp_' + kind };
}

export function renderExternalDirectorWork(project, { tr, escape }) {
  const field = (label, value, key) => `<details class="cd-summary cd-film-record" data-cd-detail="${key}"><summary>${escape(label)}</summary><p>${escape(value || tr('externalNotWritten'))}</p></details>`;
  const requirements = project.authoring.requirements || [];
  const story = project.story, shots = project.plan?.shots || [];
  const film = project.externalFilm;
  const { media, isWorking, isCompletedPreview } = reviewMedia(film), production = productionPresentation(film);
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  const assetId = media?.assetId;
  const assetLink = typeof assetId === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(assetId)
    ? `<a href="#assets/videos?asset=${encodeURIComponent(assetId)}">${escape(tr('externalOpenResult'))}</a>`+renderVideoEditorLink(externalDirectorPreviewUrl(media)?assetId:null) : '';
  const currentVerified = film?.completed === true && film?.currentOutput?.valid === true;
  const historical = film?.recordedCompleted === true || (film?.completed === true && !currentVerified);
  const outputStatus = film?.currentOutput?.status || 'not-checked';
  const outputKey = film?.currentOutput?.valid === false ? 'externalOutputInvalid' : isCompletedPreview ? 'externalOutputVerified'
    : isWorking ? 'externalOutputWorkingPreview' : outputStatus === 'verified' && film?.currentOutput?.valid === true ? 'externalOutputVerified'
    : ['no-current-delivery','no-current-render'].includes(outputStatus) ? 'externalOutputNone'
      : outputStatus === 'not-checked' ? 'externalOutputUnchecked' : 'externalOutputInvalid';
  const checkLabel = value => tr(value === true ? 'externalCheckYes' : value === false ? 'externalCheckNo' : 'externalCheckUnknown');
  const continuation = film?.continuation || film?.workflow?.continuation;
  const analysisStage = continuation?.phase === 'waiting-original-audio-analysis' ? 'pending'
    : continuation?.phase === 'audio-findings-investigation-required' ? 'investigate'
    : continuation?.phase === 'audio-defect-repair-required' ? 'repair'
    : continuation?.phase === 'audio-analysis-required' ? 'ready'
      :continuation?.phase==='audio-analysis-recovery-blocked'?'blocked'
      : continuation?.phase === 'observation-capability-blocked' && continuation.aiWorkRemaining === false ? 'limit' : null;
  const chatHelp = `<details class="cd-film-help" data-cd-detail="chat-help"><summary>${escape(tr('externalChatHelp'))}</summary><p class="cd-muted">${escape(tr('externalAuthoringHelp'))}</p></details>`;
  const progress = film ? `<section class="cd-summary cd-film-progress" data-cd-external-film-state><div class="cd-film-progress-heading"><strong>${escape(tr('externalFilmProgress'))} · ${escape(tr(currentVerified ? 'externalFilmCompleted' : production?.label || 'externalFilmAwaiting'))}</strong>${assetLink}</div>
    <p class="cd-muted">${escape(tr('externalFilmCounts', { edit: count(film.editVersion), placements: count(film.placementCount), renders: count(film.counts?.operations), reviews: count(film.counts?.reviews) }))}</p>
    <details data-cd-detail="progress"><summary>${escape(tr('externalProgressDetails'))}</summary>
    ${production && !currentVerified ? `<p data-cd-production-state="${escape(production.kind)}">${escape(tr(production.help))}</p>` : ''}
    ${historical ? `<p data-cd-historical-delivery>${escape(tr('externalHistoricalDelivery'))}</p>` : ''}
    <p data-cd-current-output>${escape(tr(outputKey))}</p>
    <p data-cd-production-coverage>${escape(tr('externalFileReady'))}: ${escape(checkLabel(film.fileReady))} · ${escape(tr('externalProductionReady'))}: ${escape(checkLabel(film.productionReady))} · ${escape(tr('externalReviewComplete'))}: ${escape(checkLabel(film.reviewComplete))}</p>
    <p class="cd-muted" data-cd-completion-scope>${escape(tr('externalCompletionScope'))}</p>
    ${analysisStage ? `<p data-cd-analysis-state="${escape(analysisStage)}">${escape(tr('externalAudioAnalysis_' + analysisStage))}</p>` : ''}
    ${isWorking ? '' : `<p class="cd-muted" data-cd-current-output-checks>${escape(tr('externalFileAccessible'))}: ${escape(checkLabel(film.currentOutput?.accessible))} · ${escape(tr('externalRevisionMatches'))}: ${escape(checkLabel(film.currentOutput?.revisionMatches))} · ${escape(tr('externalReviewsMatch'))}: ${escape(checkLabel(film.currentOutput?.reviewsMatch))}</p>`}${chatHelp}</details></section>` : '';
  return `<header class="cd-storybar"><div><h2>${escape(project.name)}</h2><p class="cd-muted">${escape(tr('externalRevision', { revision: project.revision }))}</p></div><span class="cd-state">${escape(tr('externalAuthoring'))}</span></header>
    ${film ? '' : chatHelp}
    ${progress}<section data-cd-external-review></section>
    <details class="cd-summary cd-film-records" data-cd-detail="story-records"><summary>${escape(tr('externalStoryRecords', {count: shots.length}))}</summary>
    ${field(tr('externalOriginalRequest'), project.authoring.originalRequest, 'original-request')}
    ${requirements.length ? `<details class="cd-summary" data-cd-detail="requirements"><summary>${escape(tr('externalRequirements'))}</summary><ul>${requirements.map(row => `<li><span class="cd-muted">${escape(tr('externalKind_' + row.kind))}</span> · ${escape(row.text)}</li>`).join('')}</ul></details>` : ''}
    ${field(tr('storyDraft'), story ? [story.title, story.synopsis, story.script].filter(Boolean).join('\n\n') : '', 'story-draft')}
    <details class="cd-summary" data-cd-detail="storyboard"><summary>${escape(tr('storyboard'))}</summary>${project.authoring.planStale ? `<p class="cd-message">${escape(tr('externalPlanStale'))}</p>` : ''}
    ${shots.length ? `<ol>${shots.map(shot => `<li><strong>${escape(shot.title || shot.id)}</strong> · ${escape(tr('duration', { seconds: shot.duration }))}<p>${escape(shot.description || shot.action)}</p><details><summary>${escape(tr('prompt'))}</summary><p>${escape(shot.prompt)}</p></details></li>`).join('')}</ol>` : `<p>${escape(tr('externalNotWritten'))}</p>`}</details></details>`;
}

// This controller owns its player and unsent feedback independently of polling
// the authored document. A revision refresh must not restart video or erase text.
let reviewInstance = 0;
export function createExternalDirectorReview({tr, escape, request, reload, onBusy = () => {}, requestId = () => globalThis.crypto.randomUUID()} = {}) {
  let root, project, deliveryKey = '', serial = 0, pending = false, message = '', failed = false, staleLink = false, activeTab = 'feedback';
  const tabPrefix = 'film-review-' + ++reviewInstance;
  const drafts = new Map(), boundRoots = new WeakSet();
  const identity = value => { const selected = reviewMedia(value?.externalFilm); return JSON.stringify([value?.id,
    selected.delivery?.id || (selected.isPreview ? 'current-preview' : null),selected.media?.renderOperationId,selected.media?.sourceRevision]); };
  const draft = () => { if (!drafts.has(deliveryKey)) drafts.set(deliveryKey,{text:'',time:null}); return drafts.get(deliveryKey); };
  const stopPlayer = () => { const player = root?.querySelector('video'); if (player) { player.pause(); player.removeAttribute('src'); player.load(); player.remove(); } };
  const setMarkup = (element, markup) => {
    if (element.dataset.markup === markup) return;
    const previous = new Map([...element.querySelectorAll('details[data-cd-detail]')].map(node => [node.dataset.cdDetail, node.open]));
    element.innerHTML = markup; element.dataset.markup = markup;
    for (const node of element.querySelectorAll('details[data-cd-detail]')) if (previous.has(node.dataset.cdDetail)) node.open = previous.get(node.dataset.cdDetail);
  };
  function selectTab(tab, focus = false) {
    if (!['feedback','checks','applied'].includes(tab) || !root) return;
    activeTab = tab;
    for (const button of root.querySelectorAll('[data-cd-review-tab]')) { const selected = button.dataset.cdReviewTab === tab; button.setAttribute('aria-selected', String(selected)); button.tabIndex = selected ? 0 : -1; if (focus && selected) button.focus(); }
    for (const panel of root.querySelectorAll('[data-cd-review-panel]')) panel.hidden = panel.dataset.cdReviewPanel !== tab;
  }
  const resultLabel = value => ['pass','fail','uncertain','not-evaluated','pending'].includes(value) ? tr('externalReviewResult_' + value) : value;
  const knownLabels = {'visual-integrity':'Picture integrity / 화면 이상','intended-action':'Intended action / 장면 동작','identity-and-cast':'Subject and reference continuity / 대상·참조 일관성','edit-continuity':'Cut continuity / 장면 연결','story-and-edit':'Story and editing / 이야기와 편집',ending:'Ending / 끝맺음','request-interpretation':'Request coverage / 요청 반영','audio-intent':'Sound and intent / 소리와 의도','dialogue-and-acting':'Dialogue and performance / 대사와 연기','audiovisual-synchrony':'Picture/sound synchronization / 화면과 소리 동기','audio-continuity':'Sound continuity / 소리 연결','audio-overall':'Music, sound and ending / 음악·소리·끝맺음','required-audio-stream':'Required audio track present / 필요한 오디오 트랙 존재'};
  const rowLabel = row => { const key = typeof row.id === 'string' ? row.id.split(':').at(-1) : ''; return typeof row.id === 'string' && row.id.includes(':requirement:')
    ? tr('externalReviewRegisteredCondition',{text:row.label || row.id})
    : knownLabels[key] === row.label ? tr('externalReviewItem_' + key) : row.label || row.id || ''; };
  const rows = values => (Array.isArray(values) ? values : []).slice(0,160).map(row => `<li><strong>${escape(rowLabel(row))}</strong>${row.result ? ` · ${escape(resultLabel(row.result))}` : ''}${row.message ? `<p>${escape(row.message)}</p>` : ''}${row.observed && row.observed !== row.message ? `<p>${escape(row.observed)}</p>` : ''}</li>`).join('');
  const currentSummary = film => film?.reviewSummary || film?.delivery?.reviewSummary || {};
  function appliedDescription(film) {
    const value = currentSummary(film).resultDescription, delivery = film?.delivery;
    if (staleLink || !value?.metadataOnly || value.result?.renderOperationId !== delivery?.renderOperationId
      || value.result?.sourceRevision !== delivery?.sourceRevision || value.result?.assetId !== delivery?.assetId) return '';
    const number = value => Number.isFinite(value) ? String(value) : '?';
    const cues = value.applied?.cues, changes = value.changesFromPrevious?.cues?.items || [];
    const cueRows = (cues?.items || []).map(cue => {
      const changed = changes.find(row => row.cueId === cue.cueId && row.kind === 'gain-change');
      return `<li><strong>${escape(tr('externalReviewAppliedCue',{role:tr('externalReviewCueRole_' + cue.role),gain:number(cue.gainDb)}))}</strong><p>${escape(tr('externalReviewAppliedRange',{start:number(cue.sourceIn),end:number(cue.sourceOut),at:number(cue.timelineStart),fadeIn:number(cue.fadeIn),fadeOut:number(cue.fadeOut)}))}</p>`
        + (changed ? `<p>${escape(tr('externalReviewGainDelta',{before:number(changed.before?.gainDb),after:number(changed.after?.gainDb),delta:number(changed.gainDeltaDb)}))}</p>` : '') + '</li>';
    }).join('');
    const original = value.applied?.originalAudio;
    const requirements = value.registeredRequirements;
    const originalText = value.originalRequest?.text || '';
    const requirementRows = (requirements?.items || []).map(item => `<li>${escape(item.text)}</li>`).join('');
    const incomplete = [cues,requirements,value.feedback].some(page => page?.truncated);
    return `<section data-cd-review-applied><strong>${escape(tr('externalReviewAppliedTitle'))}</strong><p>${escape(tr('externalReviewAppliedHelp'))}</p>`
      + (cueRows ? `<ul>${cueRows}</ul>` : '')
      + (original ? `<p>${escape(tr(original.muted ? 'externalReviewOriginalMuted' : 'externalReviewOriginalGain',{gain:number(original.gainDb)}))}</p>` : '')
      + `<details><summary>${escape(tr('externalReviewOriginalConditions'))}</summary>${originalText ? `<p>${escape(originalText)}</p>` : ''}${requirementRows ? `<ul>${requirementRows}</ul>` : ''}</details>`
      + (value.feedback?.items?.length ? `<details><summary>${escape(tr('externalReviewFeedbackHistory'))}</summary><ul>${value.feedback.items.map(item => `<li>${escape(item.text)}</li>`).join('')}</ul></details>` : '')
      + (incomplete ? `<p>${escape(tr('externalReviewDescriptionPartial'))}</p>` : '') + '</section>';
  }
  function disclosure(film) {
    const summary = currentSummary(film), values = Array.isArray(summary.user) ? summary.user : [];
    const count = Number.isSafeInteger(summary.userCount) && summary.userCount >= 0 ? summary.userCount : values.length;
    const required = values.length > 0 || count > 0;
    const digest = typeof summary.disclosureDigest === 'string' && /^[a-f0-9]{64}$/.test(summary.disclosureDigest) ? summary.disclosureDigest : null;
    return {required,digest,ready:!required || Boolean(digest && count === values.length && values.length <= 160)};
  }
  function paint() {
    if (!root || !project) return;
    const film = project.externalFilm, { delivery, media, isPreview, isCompletedPreview } = reviewMedia(film), summary = isPreview ? film?.reviewSummary || {} : currentSummary(film), disclosed = disclosure(film);
    const previewHelp = isCompletedPreview ? 'externalCompletedPreviewHelp'
      : productionPresentation(film)?.kind === 'choice' ? 'externalWorkingPreviewHelpChoice' : 'externalWorkingPreviewHelp';
    const reviewStage = film?.reviewStage || 'not-ready', completed = reviewStage === 'completed' && film?.completed === true;
    const approvalRecorded = film?.approval?.status === 'accepted' && film.approval.deliveryId === delivery?.id;
    const allowed = !staleLink && disclosed.ready && delivery?.id && delivery.renderOperationId && delivery.sourceRevision && (film?.approvalAvailable === true || delivery.approvalAvailable === true);
    root.hidden = !media;
    if (!media) return;
    root.querySelector('[data-cd-review-title]').textContent = isCompletedPreview ? tr('externalCompletedPreviewTitle')
      : isPreview ? tr('externalWorkingPreviewTitle') : tr('externalReviewTitle', {version:delivery.versionLabel || delivery.id});
    root.querySelector('[data-cd-review-stage]').textContent = isCompletedPreview ? tr('externalCompletedPreviewStage')
      : isPreview ? tr('externalWorkingPreviewStage') : tr('externalReviewStage_' + reviewStage);
    const section = (title, values, total) => {
      if (!values?.length && !(total > 0)) return '';
      const shown = Math.min(values?.length || 0,160), count = Math.max(Number.isSafeInteger(total) && total >= 0 ? total : 0, values?.length || 0);
      return `<details data-cd-detail="${title}"><summary>${escape(tr(title))}<span class="cd-review-count">${count}</span></summary><ul>${rows(values)}</ul>`
        + (count > shown ? `<p class="cd-muted" data-cd-review-truncation>${escape(tr('externalReviewRowsPartial',{shown,count}))}</p>` : '') + '</details>';
    };
    setMarkup(root.querySelector('[data-cd-review-summary]'), isPreview ? `<p data-cd-working-preview-help>${escape(tr(previewHelp))}</p>`
      + section('externalAutomaticReview',summary.automatic,summary.automaticCount) + section('externalUnverifiedReview',summary.unverified,summary.unverifiedCount) + section('externalReviewProblems',summary.problems,summary.problemCount) : section('externalAutomaticReview',summary.automatic,summary.automaticCount) + section('externalUnverifiedReview',summary.unverified,summary.unverifiedCount) + section('externalUserReview',summary.user,summary.userCount)
      + (disclosed.required ? `<p class="cd-muted" data-cd-review-disclosure>${escape(tr('externalReviewDisclosureHelp',{version:delivery.versionLabel || delivery.id}))}</p>` : '')
      + section('externalReviewProblems',summary.problems,summary.problemCount));
    setMarkup(root.querySelector('[data-cd-review-applied-panel]'), isPreview ? `<p class="cd-muted">${escape(tr(previewHelp))}</p>` : appliedDescription(film) || `<p class="cd-muted">${escape(tr('externalNotWritten'))}</p>`);
    const workingHelp = root.querySelector('[data-cd-review-working-help]'); workingHelp.hidden = !isPreview;
    workingHelp.textContent = tr(previewHelp);
    const playerHost = root.querySelector('[data-cd-review-player]'), url = externalDirectorPreviewUrl(media);
    const playerKey = `${deliveryKey}:${url}:${staleLink}`;
    if (playerHost.dataset.playerKey !== playerKey) {
      stopPlayer(); playerHost.dataset.playerKey = playerKey;
      if (url && !staleLink) { const player = root.ownerDocument.createElement('video'); player.controls = true; player.preload = 'metadata'; player.src = url; player.setAttribute('aria-label',tr('externalReviewPlayer')); playerHost.append(player); }
    }
    const note = root.querySelector('[data-cd-review-note]');
    note.textContent = staleLink ? tr('externalReviewStaleLink') : !url ? tr('externalReviewNoPreview')
      : tr(isCompletedPreview ? 'externalCompletedPlaybackHelp' : isPreview ? 'externalWorkingPlaybackHelp' : 'externalReviewPlaybackHelp');
    const input = root.querySelector('[data-cd-review-text]'); if (input.value !== draft().text) input.value = draft().text;
    root.querySelector('[data-cd-review-controls]').hidden = isPreview;
    input.disabled = pending || staleLink || isPreview;
    const time = root.querySelector('[data-cd-review-time]'); time.textContent = draft().time === null ? '' : tr('externalReviewAtTime',{seconds:draft().time.toFixed(2)});
    root.querySelector('[data-cd-review-action=capture]').disabled = pending || staleLink || !url;
    root.querySelector('[data-cd-review-action=clear-time]').hidden = draft().time === null;
    root.querySelector('[data-cd-review-action=clear-time]').disabled = pending;
    root.querySelector('[data-cd-review-action=approve]').disabled = pending || !allowed || approvalRecorded;
    root.querySelector('[data-cd-review-action=feedback]').disabled = pending || staleLink || !delivery?.id || isPreview || !draft().text.trim();
    const status = root.querySelector('[data-cd-review-message]'); status.hidden = !message; status.textContent = message; status.classList.toggle('is-error',failed);
    root.querySelector('[data-cd-review-gate]').hidden = Boolean(isPreview || allowed || completed || staleLink);
    const checkCount = ['automatic','unverified','user','problems'].reduce((total,key) => total + (Array.isArray(summary[key]) ? summary[key].length : 0),0);
    root.querySelector('[data-cd-review-tab=checks]').textContent = tr('externalReviewChecksTab',{count:checkCount});
    selectTab(activeTab);
  }
  async function submit(action) {
    if (!root || pending || staleLink) return;
    const film = project.externalFilm, { delivery, isPreview } = reviewMedia(film), disclosed = disclosure(film);
    if (isPreview) return;
    if (!delivery?.id || action === 'approve' && (!disclosed.ready || film.approval?.status === 'accepted' && film.approval.deliveryId === delivery.id || !(film.approvalAvailable === true || delivery.approvalAvailable === true)) || action === 'feedback' && !draft().text.trim()) return;
    const own = ++serial, key = deliveryKey, projectId = project.id, submitted = {...draft()};
    const body = {requestId:requestId(),expectedRevision:project.revision,deliveryId:delivery.id,
      ...(action === 'approve' ? {renderOperationId:delivery.renderOperationId,sourceRevision:delivery.sourceRevision,
        ...(disclosed.required ? {disclosureDigest:disclosed.digest} : {})} : {text:submitted.text,...(submitted.time === null ? {} : {time:submitted.time})})};
    pending = true; failed = false; message = tr('externalReviewSaving'); onBusy(true); paint();
    try {
      await request(`/api/director/mcp/projects/${encodeURIComponent(projectId)}/${action === 'approve' ? 'approval' : 'feedback'}`,body);
      if (own !== serial || key !== deliveryKey || !root) return;
      const latest = await reload(projectId,{deliveryId:delivery.id,renderOperationId:delivery.renderOperationId,sourceRevision:delivery.sourceRevision});
      if (own !== serial || key !== deliveryKey || !root) return;
      if (latest && identity(latest) === key) project = latest;
      if (action === 'feedback') drafts.set(key,{text:'',time:null});
      const accepted = latest?.externalFilm?.approval?.status === 'accepted' && latest.externalFilm.approval.deliveryId === delivery.id;
      message = tr(action === 'approve' ? accepted ? 'externalReviewApproved' : 'externalReviewAcceptancePending' : 'externalReviewFeedbackSaved');
    } catch (error) {
      if (own !== serial || key !== deliveryKey || !root) return;
      failed = true; message = error?.status === 409 ? tr('externalReviewConflict') : error?.message || tr('error');
    } finally { if (own === serial) { pending = false; onBusy(false); paint(); } }
  }
  function update(value, element, {requestedDeliveryId = '',requestedProjectId = ''} = {}) {
    const key = identity(value), nextStale = Boolean(requestedProjectId && requestedProjectId !== value?.id || requestedDeliveryId && requestedDeliveryId !== value?.externalFilm?.delivery?.id);
    if (key !== deliveryKey || element !== root || nextStale !== staleLink) {
      stopPlayer(); serial++; pending = false; onBusy(false); message = ''; failed = false;
      deliveryKey = key; staleLink = nextStale; activeTab = 'feedback';
    }
    project = value;
    if (element !== root) {
      root = element; root.className = 'cd-summary cd-external-review';
      root.innerHTML = `<header><strong data-cd-review-title></strong><span class="cd-state" data-cd-review-stage></span></header>
        <div class="cd-external-review-layout"><div class="cd-external-media-column"><div class="cd-external-review-player" data-cd-review-player></div><p class="cd-muted" data-cd-review-note></p></div>
        <aside class="cd-external-inspector"><nav class="cd-review-tabs" role="tablist" aria-label="${escape(tr('externalReviewPanels'))}">${['feedback','checks','applied'].map(tab => `<button type="button" role="tab" id="${tabPrefix}-${tab}-tab" aria-controls="${tabPrefix}-${tab}" aria-selected="${tab === 'feedback'}" tabindex="${tab === 'feedback' ? 0 : -1}" data-cd-review-tab="${tab}">${escape(tr('externalReviewTab_' + tab))}</button>`).join('')}</nav>
        <div class="cd-review-tab-body"><section role="tabpanel" id="${tabPrefix}-feedback" aria-labelledby="${tabPrefix}-feedback-tab" data-cd-review-panel="feedback"><p class="cd-muted" data-cd-review-working-help hidden></p><p class="cd-message" data-cd-review-gate>${escape(tr('externalReviewBlocked'))}</p>
        <div data-cd-review-controls><label class="cd-field"><span>${escape(tr('externalReviewFeedbackLabel'))}</span><textarea data-cd-review-text maxlength="12000" placeholder="${escape(tr('externalReviewFeedbackPlaceholder'))}"></textarea></label><div class="cd-actions"><button type="button" class="button" data-cd-review-action="capture">${escape(tr('externalReviewCaptureTime'))}</button><span class="cd-muted" data-cd-review-time></span><button type="button" class="button" data-cd-review-action="clear-time" hidden>${escape(tr('externalReviewClearTime'))}</button></div><div class="cd-actions"><button type="button" class="button primary" data-cd-review-action="feedback">${escape(tr('externalReviewRequestChanges'))}</button><button type="button" class="button" data-cd-review-action="approve">${escape(tr('externalReviewApprove'))}</button></div></div><p class="cd-message" data-cd-review-message role="status" hidden></p></section>
        <section role="tabpanel" id="${tabPrefix}-checks" aria-labelledby="${tabPrefix}-checks-tab" data-cd-review-panel="checks" hidden><div class="cd-external-review-summary" data-cd-review-summary></div></section>
        <section role="tabpanel" id="${tabPrefix}-applied" aria-labelledby="${tabPrefix}-applied-tab" data-cd-review-panel="applied" hidden><div data-cd-review-applied-panel></div></section></div></aside></div>`;
      if (!boundRoots.has(root)) { boundRoots.add(root);
      root.addEventListener('input',event => { if (event.currentTarget !== root) return; if (event.target.matches('[data-cd-review-text]')) { draft().text = event.target.value; paint(); } });
      root.addEventListener('click',event => {
        if (event.currentTarget !== root) return;
        const tab = event.target.closest('[data-cd-review-tab]'); if (tab) { selectTab(tab.dataset.cdReviewTab); return; }
        const control = event.target.closest('[data-cd-review-action]'); if (!control || control.disabled) return;
        const action = control.dataset.cdReviewAction;
        if (action === 'capture') { const time = root.querySelector('video')?.currentTime; if (Number.isFinite(time) && time >= 0) draft().time = Math.round(time * 100) / 100; paint(); }
        else if (action === 'clear-time') { draft().time = null; paint(); }
        else void submit(action);
      });
      root.addEventListener('keydown',event => {
        if (event.currentTarget !== root || !event.target.matches('[data-cd-review-tab]')) return;
        const tabs = ['feedback','checks','applied'], index = tabs.indexOf(event.target.dataset.cdReviewTab);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length-1 : event.key === 'ArrowRight' ? (index+1)%tabs.length : event.key === 'ArrowLeft' ? (index+tabs.length-1)%tabs.length : -1;
        if (next >= 0) { event.preventDefault(); selectTab(tabs[next],true); }
      });
      }
    }
    paint();
  }
  function deactivate() { stopPlayer(); serial++; pending = false; onBusy(false); root = null; project = null; deliveryKey = ''; }
  return {update,deactivate};
}
