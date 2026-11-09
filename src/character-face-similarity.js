/** Face comparison is an ephemeral read aid. This controller never owns approvals. */
export function characterFaceComparisonContext(character) {
  if (!character?.id || !character.canonicalId) return null;
  return {
    characterId: character.id,
    canonicalId: character.canonicalId,
    images: [...Object.entries(character.references || {}).map(([role, row]) => [role, row?.assetId || '']),
      ...(character.candidates || []).filter(row => !row.versionSource).map(row => ['candidate', row.assetId || ''])]
      .sort(([roleA, idA], [roleB, idB]) => roleA.localeCompare(roleB) || idA.localeCompare(idB)),
  };
}

export function formatCharacterFaceScore(value) {
  return Number.isFinite(value) && value >= -1 && value <= 1 ? value.toFixed(3) : '';
}

export function characterFaceComparisonPresentation({role, assetId, canonicalId, state, item}, tr) {
  const back=['back','fullbodyBack','bodyBack'].includes(role),profile=['profileLeft','profileRight'].includes(role);
  const view=back?'back':profile?'profile':'frontal';
  if(!assetId)return {view,status:'empty',text:tr('faceNoImage'),help:tr('faceNoImage')};
  if(back)return {view,status:'back-view',text:tr('faceBack'),help:tr('faceBackHelp')};
  if(assetId===canonicalId)return {view,status:'representative',text:tr('faceRepresentative'),help:tr('faceRepresentativeHelp')};
  const score=formatCharacterFaceScore(item?.score),status=item?.status||'pending';
  if(status==='ready'&&score)return {view,status,text:score,help:tr(profile?'faceProfileHelp':'faceScoreHelp'),score};
  const keys={'no-face':'faceNoFace','multiple-faces':'faceMultiple','missing':'faceMissing','too-large':'faceTooLarge','anchor-no-face':'faceAnchorNoFace','anchor-multiple-faces':'faceAnchorMultiple','anchor-missing':'faceAnchorMissing','anchor-too-large':'faceTooLarge','anchor-error':'faceFailed','invalid-image':'faceFailed','invalid-face':'faceFailed','error':'faceFailed','needs-representative':'faceNeedsRepresentative','empty':'faceNoImage'};
  const message=keys[status]?tr(keys[status]):state.error||state.runtime?.state==='failed'?tr('faceFailed'):state.preparing?tr('facePreparing'):state.loading?tr('faceComparing'):state.runtime?.ready?tr('facePending'):state.runtime?.canPrepare===false?tr('faceBasePython'):tr('faceSetup');
  return {view,status:state.error?'error':status,text:message,help:tr(profile?'faceProfileHelp':'faceScoreHelp')};
}

export function createCharacterFaceSimilarity({api, onChange = () => {}, pollMs = 2000, maxPreparePolls = 300,
  setTimer = setTimeout, clearTimer = clearTimeout} = {}) {
  let context = null, key = '', epoch = 0, controller = null, timer = null, data = null;
  let loading = false, error = '', preparing = false, preparePolls = 0, refreshQueued = false, refreshForcesAnalyze = false, retryRemaining = 2;
  const changed = () => onChange();
  const clearPoll = () => { if (timer !== null) clearTimer(timer); timer = null; };
  const matches = value => Boolean(value && context && value.characterId === context.characterId && value.canonicalId === context.canonicalId);
  const matchesImages = value => matches(value) && context.images.filter(([role]) => role !== 'candidate').every(([role,assetId]) => value.items?.some(row => row.role === role && row.assetId === assetId));
  const active = own => own === epoch && Boolean(context);
  const state = () => ({data: matches(data) ? data : null, loading, error, preparing,
    runtime: data?.runtime || null, characterId: context?.characterId || '', canonicalId: context?.canonicalId || ''});
  const item = (role, assetId) => matches(data) ? data.items?.find(row => row.role === role && row.assetId === assetId) || null : null;
  function stop() {
    epoch++; controller?.abort(); controller = null; clearPoll(); context = null; key = ''; data = null;
    loading = false; error = ''; preparing = false; preparePolls = 0; refreshQueued = false; refreshForcesAnalyze = false; retryRemaining = 2;
  }
  function drainRefresh(own) {
    if (!active(own) || loading || preparing || !refreshQueued) return;
    const forceAnalyze=refreshForcesAnalyze;refreshQueued = false;refreshForcesAnalyze=false;void read(own,{forceAnalyze});
  }
  function scheduleFollowUp(own) {
    if (!active(own) || preparing || refreshQueued || timer !== null || retryRemaining-- <= 0) return;
    timer = setTimer(() => {timer=null;void read(own,{forceAnalyze:true});},Math.min(pollMs,1000));
  }
  function schedulePreparation(own) {
    clearPoll();
    if (!active(own) || !preparing) return;
    if (preparePolls++ >= maxPreparePolls) { preparing = false; error = 'preparation-timeout'; changed(); return; }
    timer = setTimer(() => { timer = null; void read(own, {autoAnalyze:true}); }, pollMs);
  }
  async function analyze(own = epoch) {
    if (!active(own) || loading) return;
    loading = true; error = ''; changed();
    try {
      const response = await api.analyzeFaceSimilarity({characterId:context.characterId}, {signal:controller.signal});
      if (!active(own)) return;
      if (matches(response)) data = response;
      if (!matchesImages(response) || response.items?.some(row => row.status === 'pending')) scheduleFollowUp(own);
    } catch (failure) { if (active(own) && failure.name !== 'AbortError') error = failure.message || 'comparison-failed'; }
    finally { if (active(own)) { loading = false; changed(); drainRefresh(own); } }
  }
  async function read(own = epoch, {autoAnalyze = true, forceAnalyze = false} = {}) {
    if (!active(own) || loading) return;
    loading = true; error = ''; changed();
    let run = false;
    try {
      const response = await api.getFaceSimilarity(context.characterId, {signal:controller.signal});
      if (!active(own)) return;
      if (matches(response)) data = response;
      if (response.runtime?.ready) {
        preparing = false;
        run = autoAnalyze && (forceAnalyze || matches(response) && response.items?.some(row => row.status === 'pending'));
        if (!matchesImages(response) && !run) scheduleFollowUp(own);
      } else if (['preparing','installing','downloading'].includes(response.runtime?.state || response.runtime?.status) || response.runtime?.preparing === true) {
        preparing = true;
      } else preparing = false;
    } catch (failure) { if (active(own) && failure.name !== 'AbortError') { error = failure.message || 'comparison-failed'; preparing = false; } }
    finally {
      if (active(own)) { loading = false; changed(); if (preparing) schedulePreparation(own); }
    }
    if (run && active(own)) await analyze(own);
    else drainRefresh(own);
  }
  function setContext(next) {
    const nextKey = next ? JSON.stringify(next) : '';
    if (nextKey === key) return;
    stop();
    if (!next) { changed(); return; }
    context = next; key = nextKey; controller = new AbortController();
    void read(epoch);
  }
  async function refresh({onlyPending = false} = {}) {
    if (!context || preparing || onlyPending && matchesImages(data) && !data.items?.some(row => row.status === 'pending')) return;
    if (loading) { refreshQueued = true; refreshForcesAnalyze ||= !onlyPending; return; }
    clearPoll();
    await read(epoch, {autoAnalyze:true,forceAnalyze:!onlyPending});
  }
  async function prepare() {
    if (!context || loading || preparing) return;
    const own = epoch;
    loading = true; preparing = true; preparePolls = 0; error = ''; changed();
    try {
      await api.prepareFaceSimilarity({}, {signal:controller.signal});
      if (!active(own)) return;
    } catch (failure) { if (active(own) && failure.name !== 'AbortError') { error = failure.message || 'preparation-failed'; preparing = false; } }
    finally {
      if (active(own)) { loading = false; changed(); if (preparing) schedulePreparation(own); }
    }
  }
  return {setContext, state, item, refresh, prepare, stop};
}
