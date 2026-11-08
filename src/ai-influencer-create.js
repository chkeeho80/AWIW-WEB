import { t } from './i18n.js';
import './locales/ai-influencer-create.js';
import { createComposerWorkSession } from './composer-work-session.js';
import { createWorkbenchRegionPanel } from './workbench-region-panel.js';
import { createAiInfluencerChat } from './ai-influencer-chat.js';
import { createDirectorFilmCanvas, directorCanvasMediaUrl } from './director-film-canvas.js';
import { readableTakeLabel } from './director-take-label.js';
import { createInfluencerDraft } from './ai-influencer-settings.js';
import { createWorkspaceLoading } from './workspace-loading.js';

const copy = value => JSON.parse(JSON.stringify(value));
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const kinds = ['request','material','candidate','selected-character','reference','scene','video-take','result'];
const referenceRoles = new Set(['portrait','front','back','fullbody','fullbodyBack','profileLeft','profileRight']);
const referenceApprovals = new Set(['approved','unreviewed','stale','rejected']);
const tr = (key, values) => {
  const name = 'aiInfluencerCreate.' + key, value = t(name, values);
  return value === name ? t('directorFilmChat.' + key, values) : value;
};

export function influencerCreateRoute(workId, { manual = false } = {}) {
  if (!validId(workId)) throw new TypeError('Use an exact saved work identity.');
  return 'director/ai-influencer?' + (manual ? '' : 'view=ai&') + 'work=' + encodeURIComponent(workId);
}

/** A view over the existing work, room and media owners; it never creates a second production pipeline. */
export function createAiInfluencerCreate({icon = () => '', toast = () => {}, navigate = () => {}, storage,
  workStore, fetcher = (...args) => fetch(...args), chatOptions = {}, pollMs = 3000, idleRefreshMs = 15000,
  readOnly = globalThis.document?.querySelector('meta[name="awiw-character-preview"]')?.content === 'read-only'} = {}) {
  let host, refs = {}, events, works, snapshot = {draft:createInfluencerDraft()}, ready = false, epoch = 0;
  let projection = null, selecting = false, selectionWriting = false, needsRead = false, notice = '', timer, changedTimer, recovery, inspectedNode = '';
  const hasRecovery = () => Array.isArray(projection?.recoveryRequired) && projection.recoveryRequired.length > 0;
  const chatPanel = createWorkbenchRegionPanel({key:'ai-influencer-chat', prefix:'aii-chat', label:() => tr('chat'),
    defaultWidth:350, min:260, max:720, maxRatio:.7});
  const detailPanel = createWorkbenchRegionPanel({key:'ai-influencer-details', prefix:'aic-detail', label:() => tr('details'),
    direction:'right', defaultWidth:420, min:300, max:560, maxRatio:.55, collapsed:true});
  const chat = createAiInfluencerChat({...chatOptions, fetcher, readOnly,
    ensureWork:async ({workId}) => {
      if (readOnly || !host || works?.getActiveId() !== workId) throw new Error(tr('conflict'));
      if (works.isTransient()) await works.save();
      await flushCurrent(workId);
      if (!works.isAcknowledged(workId)) throw new Error(tr('conflict'));
      return {id:workId, revision:works.getRevision(), name:works.getState().items.find(item => item.id === workId)?.title};
    },
    beforeWrite:async ({workId}) => flushCurrent(workId),
    onChanged:workId => {
      if (workId !== works?.getActiveId() || !host) return;
      clearTimeout(changedTimer);
      changedTimer = setTimeout(() => void synchronize().catch(showError), 150);
    },
    onClearTarget:() => canvas.clearSelection(),
  });
  const canvas = createDirectorFilmCanvas({fetcher, translate:tr, columnKinds:kinds, rowAlignments:[{sourceKind:'video-take',targetKind:'result'}], showInspectionRecords:false,
    readCanvas:async (workId, {signal}) => {
      const value = await request('/api/ai-influencer/works/' + encodeURIComponent(workId) + '/canvas', undefined, {signal});
      if (!Array.isArray(value.graph?.nodes)) return value;
      let takeNumber=0;
      return {...value, graph:{...value.graph, nodes:value.graph.nodes.map(node => {
        if(node.kind==='video-take')return {...node,title:readableTakeLabel(node.title,tr('takeName',{number:++takeNumber}))};
        if (node.kind !== 'reference') return node;
        return {...node, ...(referenceRoles.has(node.provenance?.role) ? {title:tr('role_' + node.provenance.role)} : {}),
          ...(node.status === 'planned' ? {summary:tr('referencePlanned')} : referenceApprovals.has(node.approval) ? {summary:tr('referenceApproval_' + node.approval)} : {})};
      })}};
    },
    onSelect:selection => {
      chat.setTarget(selection);
      const id=selection?.target?.nodeId||'';
      if(!id||id!==inspectedNode)detailPanel.setCollapsed(!id,{persist:false});
      inspectedNode=id;
      if (selection?.openChat) chatPanel.setCollapsed(false);
    },
    getNodeActions:node => node.actions?.select ? [{id:'select', label:tr('selectCandidate'), primary:true,
      disabled:readOnly || selecting || needsRead}] : [],
    onNodeAction:async (action, node) => { if (action === 'select') await selectCandidate(node); },
    onData:value => {
      projection = value; needsRead = false;
      if (host && works?.hasCurrent() && value.workId === works.getActiveId()) {
        chat.update({id:value.workId, revision:value.work.revision, name:value.work.title});
        paintStatus(); canvas.refreshActions(); scheduleRead();
      }
    },
  });

  async function request(url, body, {signal} = {}) {
    const response = await fetcher(url, {headers:{'X-AWIW-Request':'1', ...(body === undefined ? {} : {'Content-Type':'application/json'})},
      ...(signal ? {signal} : {}), ...(body === undefined ? {} : {method:'POST', body:JSON.stringify(body)})});
    const value = await response.json();
    if (!response.ok) throw Object.assign(new Error(value?.error?.message || tr('error')), {status:response.status, code:value?.error?.code});
    return value;
  }
  function showError(error) { if (host) { notice = error.message || tr('error'); paintStatus(); } }
  function scheduleRead() {
    clearTimeout(timer);
    if (!host || !works?.hasCurrent() || !works.isAcknowledged(works.getActiveId()) || host.ownerDocument.visibilityState === 'hidden') return;
    const active = projection?.activeRequests?.length > 0;
    timer = setTimeout(() => void refreshCanvas(), active ? pollMs : idleRefreshMs);
  }
  async function refreshCanvas() {
    if (!host || !works?.hasCurrent() || !works.isAcknowledged(works.getActiveId()) || host.ownerDocument.visibilityState === 'hidden') return;
    await canvas.refresh(); scheduleRead();
  }
  async function flushCurrent(workId) {
    if (!works || works.getActiveId() !== workId) throw new Error(tr('conflict'));
    works.capture(); await works.flush();
    if (!host || works.getActiveId() !== workId || ['pending','saving','error','recovered'].includes(works.getSaveStatus().phase)) throw new Error(tr('conflict'));
  }
  async function synchronize() {
    if (!host || !works?.hasCurrent() || !works.isAcknowledged(works.getActiveId())) return;
    if (recovery) return recovery;
    const own = epoch;
    const pending = (async () => {
      if (workStore) await works.recover();
      if (host && own === epoch) { paintWork(); await canvas.refresh(); }
    })();
    recovery = pending;
    try { await pending; } finally { if (recovery === pending) recovery = null; }
  }
  async function selectCandidate(node) {
    const workId = works?.getActiveId(), own = epoch, target = node.chatTarget;
    if (readOnly || selecting || needsRead || !node.actions?.select || !projection || projection.workId !== workId || !target) return;
    selecting = true; notice = ''; paintStatus(); canvas.refreshActions();
    try {
      await flushCurrent(workId);
      selectionWriting = true;
      // Only the owner's typed candidate action may change the selected character.
      // A normal generated image never acquires that authority in this view.
      await request('/api/ai-influencer/works/' + encodeURIComponent(workId) + '/canvas/select', {
        nodeId:target.nodeId, bindingDigest:target.bindingDigest, expectedRevision:works.getRevision(),
      });
      selectionWriting = false;
      if (own !== epoch || !host || works.getActiveId() !== workId) return;
      await synchronize(); toast(tr('selected'), {kind:'success'});
    } catch (failure) {
      selectionWriting = false;
      if (own !== epoch || !host) return;
      needsRead = true; notice = failure.message || tr('selectionUncertain');
      // Reconcile an ambiguous reply by reading. Never repeat the selection write.
      await canvas.refresh();
    } finally {
      if (own === epoch && host) { selecting = false; selectionWriting = false; paintStatus(); canvas.refreshActions(); }
    }
  }
  function paintStatus() {
    if (!host) return;
    const active = projection?.activeRequests?.length || 0;
    refs.status.textContent = selecting ? tr('selecting') : active ? tr('active', {count:active}) : tr('idle');
    refs.status.dataset.active = String(Boolean(active || selecting));
    refs.notice.textContent = notice || (hasRecovery() ? tr('recovery') : '');
    refs.notice.hidden = !refs.notice.textContent;
    paintCast();
    refs.manual.disabled = selecting || !works?.hasCurrent();
  }
  function paintCast() {
    if(!refs.cast)return;
    const nodes=projection?.graph?.nodes||[],character=nodes.find(node=>node.kind==='selected-character'),references=nodes.filter(node=>node.kind==='reference'&&directorCanvasMediaUrl(node.thumbnailUrl));
    refs.cast.hidden=!character;
    const markup=character?`<div class="aic-character-name">${directorCanvasMediaUrl(character.thumbnailUrl)?`<img src="${escape(character.thumbnailUrl)}" alt="">`:''}<div><strong>${escape(character.title||tr('kind_selected-character'))}</strong><span>${escape(tr('approvedReferences',{count:references.filter(node=>node.approval==='approved').length}))}</span></div></div><div class="aic-reference-strip">${references.slice(0,9).map(node=>`<img src="${escape(node.thumbnailUrl)}" alt="${escape(node.title)}" title="${escape(node.title)}" loading="lazy">`).join('')}</div>`:'';
    if(refs.cast.dataset.markup!==markup){refs.cast.innerHTML=markup;refs.cast.dataset.markup=markup;}
  }
  function paintWork() {
    if (!host || !ready) return;
    refs.workbar.innerHTML = works.render({toolsHtml:works.renderSaveButton()}); works.paint();
    const active = works.hasCurrent(), id = works.getActiveId(), item = works.getState().items.find(value => value.id === id);
    refs.body.hidden = !active; refs.empty.hidden = active;
    refs.title.textContent = item?.title || tr('title');
    if (!active || projection?.workId !== id) { projection = null; notice = ''; needsRead = false; clearTimeout(timer); }
    const acknowledged = active && works.isAcknowledged(id);
    const work = active ? {id, revision:acknowledged ? works.getRevision() : 0, name:item?.title, draft:!acknowledged} : null;
    chat.update(work); canvas.update(acknowledged ? work : null); paintStatus();
    chatPanel.restore(); detailPanel.restore();
  }
  function prepareWorks() {
    if (works) return;
    works = createComposerWorkSession({kind:'ai-influencer', storage, store:readOnly ? null : workStore, hasLegacyWork:false,
      deferEmptyWork:true,
      hasAuthoredContent:value => Boolean(value.resultAssetId || value.draft?.characterId || ['name','location','action','dialogue','promptOverride'].some(key => value.draft?.[key]?.trim())),
      getSnapshot:() => copy(snapshot),
      applySnapshot:async value => { snapshot = copy(value); paintWork(); },
      createSnapshot:() => ({draft:createInfluencerDraft()}), legacyTitle:tr('untitled'),
      isBusy:() => selectionWriting, toast, onChange:paintWork, onLastClose:() => works.createWork(),
    });
  }
  async function mount(element, {restoreCurrent = false} = {}) {
    unmount(); host = element;
    const own = epoch, doc = host.ownerDocument;
    events = new doc.defaultView.AbortController();
    host.innerHTML = `<section class="ai-influencer-create creation-workbench"><div data-aic-workbar></div>
      <header class="aic-heading"><div><h1 data-aic-title>${escape(tr('title'))}</h1><span>AI CREATE</span></div><div><p>${escape(tr('description'))}</p><button type="button" class="button" data-aic-manual>${icon('sliders-horizontal')}${escape(tr('manual'))}</button></div></header>
      <div class="aic-state"><span data-aic-status></span><p role="status" data-aic-notice hidden></p></div>
      <div class="aic-empty" data-aic-empty></div>
      <div class="aic-body" data-aic-body ${chatPanel.layoutAttributes()} hidden>
        ${chatPanel.render({id:'aic-chat-content', heading:false, content:'<div data-aic-chat></div>'})}
        <div class="aic-workspace" ${detailPanel.layoutAttributes()}><section class="aic-map-column"><div class="aic-cast-summary" data-aic-cast hidden></div><section class="aic-map" data-aic-map></section></section>
          ${detailPanel.render({id:'aic-selected-material', content:'<div data-aic-detail></div>'})}
        </div>
      </div></section>`;
    const find = selector => host.querySelector(selector);
    refs = {workbar:find('[data-aic-workbar]'), title:find('[data-aic-title]'), manual:find('[data-aic-manual]'),
      status:find('[data-aic-status]'), notice:find('[data-aic-notice]'), cast:find('[data-aic-cast]'), body:find('[data-aic-body]'), empty:find('[data-aic-empty]')};
    const loader = createWorkspaceLoading({document:doc, label:tr('loading')}); refs.empty.replaceChildren(loader);
    chat.mount(find('[data-aic-chat]'));
    find('.fc-tools').insertAdjacentHTML('beforeend', chatPanel.headerToggle({id:'aic-chat-content'}));
    canvas.mount(find('[data-aic-map]'), {details:find('[data-aic-detail]')});
    chatPanel.mount(host, {signal:events.signal}); detailPanel.mount(host, {signal:events.signal});
    refs.manual.addEventListener('click', () => {
      const workId = works?.getActiveId();
      if (validId(workId) && !selecting && works.isTransient()) { navigate('director/ai-influencer?newWork=1'); return; }
      if (validId(workId) && !selecting) void flushCurrent(workId).then(() => navigate(influencerCreateRoute(workId, {manual:true}))).catch(showError);
    }, {signal:events.signal});
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') clearTimeout(timer);
      else void refreshCanvas();
    }, {signal:events.signal});
    try {
      prepareWorks(); await works.mount(host, {restoreCurrent});
      if (!host || epoch !== own) return;
      const entryHash = doc.defaultView.location.hash, params = new URLSearchParams(entryHash.split('?')[1] || ''), requested = params.get('work') || params.get('workId'), characterId = params.get('characterId') || params.get('character');
      let consumed = false;
      if (validId(requested)) {
        if (workStore) await works.recover();
        if (!host || own !== epoch) return;
        if (!await works.openWork(requested)) notice = tr('unavailable');
      } else if (validId(characterId)) consumed = await works.createWork({snapshot:{draft:createInfluencerDraft({characterId})}});
      else if (params.get('newWork') === '1') consumed = await works.createWork();
      if (!host || own !== epoch) return;
      if (!works.hasCurrent()) await works.createWork();
      if (host && own === epoch) {
        if (consumed && doc.defaultView.location.hash === entryHash) {
          for (const key of ['characterId','character','newWork']) params.delete(key);
          doc.defaultView.history.replaceState(doc.defaultView.history.state, '', entryHash.split('?')[0] + (params.size ? '?' + params : ''));
        }
        ready = true; paintWork();
      }
    } catch (failure) { if (own === epoch && host) { ready = true; paintWork(); showError(failure); } }
  }
  function unmount() {
    epoch++; ready = false; clearTimeout(timer); clearTimeout(changedTimer); recovery = null;
    canvas.unmount(); chat.unmount(); chatPanel.dispose(); detailPanel.dispose();
    works?.unmount(); events?.abort(); host = null; refs = {}; projection = null; selecting = false; selectionWriting = false; inspectedNode = '';
  }
  function showHome() { if (!host || selecting || works?.showHome() === false) return false; void works.createWork().catch(showError); return true; }
  return {mount, unmount, showHome};
}
