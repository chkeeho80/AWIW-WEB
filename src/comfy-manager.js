import {createComfyManagerLayout,recoverableRemovals,removedNodeRow} from './comfy-manager-layout.js';
import {createComfyNodePack} from './comfy-node-pack.js';
import { t } from './i18n.js';
import './locales/comfy-manager.js';
import { classifyComfyJobWorkspace } from './comfy-job-scope.js';
import { createFolderPicker } from './folder-picker.js';
import { nodeInstallPreview } from './comfy-install-path.js';
import { createComfyRegionPanel } from './comfy-region-panel.js';
import { pageZoom } from './ui-geometry.js';
import { escapeHtml } from './html-escape.js';
const tr = (key, values) => t('comfyManager.' + key, values);
const active = job => ['running', 'queued'].includes(job.status);
function saveSourcePatch(patch,filename){
  const url=URL.createObjectURL(new Blob([patch],{type:'text/x-diff;charset=utf-8'}));
  const anchor=document.createElement('a');anchor.href=url;anchor.download=filename;document.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),0);
}
export function comfyNodeFileState(node) {
  const changes = Array.isArray(node.changes) ? node.changes : [];
  const tracked = node.trackedChanges || changes.filter(line => !line.startsWith('?? '));
  const untracked = node.untrackedChanges || changes.filter(line => line.startsWith('?? '));
  const modified = node.trackedDirty === true || tracked.length > 0;
  const evidenceKnown = typeof node.trackedDirty === 'boolean' || Array.isArray(node.trackedChanges);
  const unclassified = Boolean(node.dirty && !modified && !evidenceKnown && (!changes.length || node.changesTruncated));
  return { tracked, untracked, modified, unclassified };
}
export function filterComfyPackages(nodes, query = '', filter = 'all') {
  const needle = query.trim().toLowerCase();
  return nodes.filter(node => (filter === 'all' || filter === 'enabled' && !node.disabled || filter === 'disabled' && node.disabled || filter === 'reviewStatus' && (comfyNodeFileState(node).modified || comfyNodeFileState(node).unclassified || node.linked || node.conflict)) && [node.name, node.remote, node.id, node.path].some(value => String(value || '').toLowerCase().includes(needle)));
}
export function createComfyManager({ api, esc = escapeHtml, icon = () => '', toast = () => {}, navigate = () => {}, chooseFolder, folderPicker, getHeaderHost=()=>null, onCapabilities=null, savePatch=saveSourcePatch }) {
  let environments=[], selectEnvironment=null, environmentName='', envOpen=false;
  let host, viewHost, packHost, sourceHost, sourceReturnFocus, headerControls, nodePack, packState=null, controller, timer, epoch = 0, readRevision = 0, sourceReadSerial=0, polling = false, environmentId = '', leaf = 'custom-nodes', jobViewReady = false;
  const state = { data: null, operation:null, jobs: [], followedJobs: new Set(), dismissedJobs:new Set(), inventoryPending:false, progressReadError:false, error: '', busy: false, busyAction:'waiting', search: '', filter: 'all', updateFilter:'all', selectedJob:'',historyClosed:false, selected: '', opened: '', selection: new Set(), mode: 'installed', source: 'registry', results: [], registryState:'idle', package: null, version: null, plan: null, sourceReview:null, query: '', script: false };
  const freshInstallDrafts = () => ({ git:{source:'',name:'',advanced:false},local:{source:'',name:'',advanced:false} });
  state.installDrafts = freshInstallDrafts(); state.picking = false;
  const picker = folderPicker || createFolderPicker({ esc, icon, inApp: true });
  const pickFolder = chooseFolder || (options => picker.choose(options));
  const route = action => `/environments/${encodeURIComponent(environmentId)}/${action}`;
  const request = async (action, body, method) => { const generation = epoch; const path = route(action) + (['management', 'jobs'].includes(action) ? '?includeCompletedOutput=0' : ''); const result = await api(path, body, method); if (generation !== epoch) throw new DOMException('The selected environment changed.', 'AbortError'); return result; };
  const button = (label, action, value = '', disabled = false, primary = false, pressed) => `<button type="button" class="button${primary ? ' primary' : ''}" data-cm="${action}" data-value="${esc(value)}"${pressed === undefined ? '' : ` aria-pressed="${pressed}"`} ${disabled || state.busy ? 'disabled' : ''}>${label}</button>`;
  const status = value => `<span class="status-pill cm-status-${esc(value)}">${esc(tr(value))}</span>`;
  const activityLink = () => `<a title="${esc(tr('outputInActivity'))}" class="button cm-activity-link" href="#activity/all?domain=comfy&amp;scope=${leaf === 'updates' ? 'comfy-updates' : 'comfy-nodes'}">${tr('activityHistory')}</a>`;
  function receiveJobs(records) {
    state.progressReadError = false;
    const before = new Map(state.jobs.map(job => [job.id, job.status]));
    // Keep the refresh owed by a completed operation until inventory loads.
    // A failed load must not consume the only running -> terminal transition.
    if ((records || []).some(job => before.get(job.id) !== job.status && !active(job))) state.inventoryPending = true;
    state.jobs = records || [];
    // Observe live work, without turning a screen visit into a second history viewer.
    for (const job of state.jobs) if (active(job)){state.followedJobs.add(job.id);state.historyClosed=false;}
  }
  const field = (label, name, value = '', type = 'text') => `<label class="field"><span>${tr(label)}</span><input name="${name}" type="${type}" value="${esc(value)}" placeholder="${esc(tr(label))}" required></label>`;
  const link = value => { try { const u = new URL(value); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? `<a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer">${esc(value)}</a>` : esc(value); } catch { return esc(value || '—'); } };
  const current = () => state.data?.nodes?.find(node => node.id === state.selected);
  const operation = () => state.operation || state.plan?.operation || state.data?.operation || {canReview:true,canApply:true,blocker:null};
  const canReview = () => operation().canReview !== false;
  const canApply = () => operation().canApply !== false && !operation().blocker;
  const canStopForUpdate = () => operation().canStopForUpdate === true && classifyComfyJobWorkspace(state.plan) === 'updates' && !canApply();
  const canApplyReviewed = () => canApply() || canStopForUpdate();
  const sourceNode = () => state.data?.nodes?.find(node=>node.id===state.sourceReview?.nodeId);
  const sourceRecoveryAllowed = () => Boolean(sourceNode()?.capabilities?.canRemove&&canReview()&&canApply());
  function sourceRecoveryNotice(){
    if(!sourceNode()?.capabilities?.canRemove)return '<p>'+tr('sourceRecoveryUnavailable')+'</p>';
    if(canApply())return '';
    if(operation().blocker?.kind==='runtime')return '<div class="cm-operation-notice"><span>'+tr('sourceStopFirst')+'</span>'+button(tr('goLauncher'),'go-launcher')+'</div>';
    return operationNotice();
  }
  // A single node being switched, moved or restored is said in plain words; the raw plan stays in the folds of the review.
  // Server notes that the plain-word sentence of the review already says.
  const saidInPlainWords = new Set(['This changes the package folder name. Restart ComfyUI to reload its node catalog.', 'The package is moved to a recoverable backup folder. Models and Python packages are preserved.']);
  function planKindOf(plan) { return plan?.kind || (String(plan?.description || '').match(/^(node-[a-z-]+):/) || [])[1] || ''; }
  function planTalk(plan) {
    const key = ({ 'node-disable':'rvDisable', 'node-enable':'rvEnable', 'node-remove':'rvRemove', 'node-restore':'rvRestore', 'node-dependencies':'rvDeps' })[planKindOf(plan)];
    if (!key) return null;
    const name = plan.name || plan.nodeName || String(plan.description || '').replace(/^[a-z-]+:\s*/i, '');
    return { title: tr(key, { name }), help: tr(key + 'Help'), go: tr(key + 'Go') };
  }
  const applyLabel = () => canStopForUpdate() ? tr('stopAndUpdate') : planTalk(state.plan)?.go || tr('apply');
  const availability = row => row?.availability || row?.state || 'unknown';
  const rowReviewable = row => availability(row)==='available' && (row.canReview ?? row.state==='available');
  const availableRows = () => (state.data?.check?.rows||[]).filter(row=>row.id!=='core'&&rowReviewable(row));
  function versionLabel(version, revision) {
    const hash = /^[a-f0-9]{7,64}$/i.test(revision || '') ? String(revision) : '';
    return `<span class="cm-version-identity" data-declared="${Boolean(version)}" title="${esc((version || tr('versionNotDeclared'))+(hash?' · '+tr('revision')+': '+hash:''))}"><span>${esc(version || tr('versionNotDeclared'))}</span>${hash ? ` <span class="cm-version-revision" title="${esc(tr('revision') + ': ' + hash)}">(${esc(hash.slice(0, 8))})</span>` : ''}</span>`;
  }
  function updateVersions(row) {
    // Older operation records only contain display strings. Never present a
    // commit identifier from those records as a package version number.
    const legacyVersion = value => /^v?\d+\.\d+(?:\.|$)/.test(value || '') ? value : null;
    const installedVersion = row.installedVersion ?? legacyVersion(row.installed);
    const latestVersion = row.latestVersion ?? legacyVersion(row.latest);
    const installedRevision = row.installedRevision || row.localHead || row.head || (!installedVersion ? row.installed : null);
    const latestRevision = row.latestRevision || row.commit || (!latestVersion ? row.latest : null);
    const hasTarget = Boolean(latestVersion || latestRevision) && (latestVersion !== installedVersion || latestRevision !== installedRevision);
    return `<span class="cm-version-range">${versionLabel(installedVersion, installedRevision)}${hasTarget ? `<span class="cm-version-arrow" role="img" aria-label="${tr('updateTo')}">→</span>${versionLabel(latestVersion, latestRevision)}` : ''}</span>${availability(row) === 'available' && installedVersion && installedVersion === latestVersion && installedRevision && latestRevision && installedRevision !== latestRevision ? `<span class="cm-version-note">${tr('sameVersionUpdate')}</span>` : ''}`;
  }
  function operationNotice(inReview=false) {
    const op=operation(),blocker=op.blocker;
    if(!blocker&&op.canApply!==false)return inReview?`<p class="cm-ready">${tr('readyToApply')}</p>`:'';
    const kind=blocker?.kind, stopHere = op.canStopForUpdate === true && (classifyComfyJobWorkspace(state.plan) === 'updates' || !state.plan && leaf === 'updates');
    const runtimeReason = blocker?.code === 'generation_busy' ? tr('generationBeforeUpdate')
      : canStopForUpdate() ? tr('stopAndUpdateHelp') : stopHere ? tr('runtimeCanStopForUpdate')
      : op.runtime?.owned === false ? tr('externalRuntimeBeforeUpdate')
      : blocker?.code && blocker.code !== 'runtime_running' ? blocker.message || tr('runtimePrerequisite') : tr('runtimePrerequisite');
    const message=blocker?.code==='generation_busy'?tr('generationBeforeUpdate'):kind==='runtime'?runtimeReason:kind==='console'?tr('consolePrerequisite'):kind==='management'?tr('managementPrerequisite'):blocker?.message||tr('applyUnavailable');
    return `<div class="cm-operation-notice" role="status" title="${esc(message)}"><span>${esc(message)}</span>${kind==='runtime'&&!stopHere?button(tr('goLauncher'),'go-launcher'):kind==='console'?button(tr('goConsole'),'go-console'):''}</div>`;
  }
  function paintOperation() {
    const notice=host?.querySelector('[data-cm-operation]'),readiness=host?.querySelector('[data-cm-readiness]');
    for(const [node,markup] of [[notice,operationNotice()],[readiness,operationNotice(true)]])if(node&&node.cmOperationMarkup!==markup){node.innerHTML=markup;node.cmOperationMarkup=markup;}
    const apply=host?.querySelector('[data-cm="apply"]');if(apply){apply.disabled=state.busy||!canApplyReviewed();apply.textContent=applyLabel();}
    const core=host?.querySelector('[data-cm="core-update"]');if(core)core.disabled=state.busy||!canReview()||!rowReviewable(state.data?.check?.rows?.find(row=>row.id==='core')||{});
    const batch=host?.querySelector('[data-cm="batch-update"]');if(batch)batch.disabled=state.busy||!canReview()||!state.selection.size;
    const select=host?.querySelector('[data-cm="select-updates"]');if(select)select.disabled=state.busy||!canReview()||!availableRows().length;
    for(const checkbox of host?.querySelectorAll?.('[data-cm-target]')||[])checkbox.disabled=state.busy||!canReview();
    const source=state.sourceReview?.data,sourceReady=source?.readOnly===true&&source.nodeId===state.sourceReview?.nodeId&&Boolean(sourceNode());
    const recovery=host?.querySelector('[data-cm="source-recovery"]');if(recovery)recovery.disabled=state.busy||!sourceReady||!sourceRecoveryAllowed();
    const sourceUpdate=host?.querySelector('[data-cm="source-update"]');if(sourceUpdate)sourceUpdate.disabled=state.busy||!sourceReady||!source.canUpdate||!canReview();
    const sourceReadiness=host?.querySelector('[data-cm-source-readiness]');if(sourceReadiness)sourceReadiness.innerHTML=sourceRecoveryNotice();
  }
  function paintSelection() {
    const batch=host?.querySelector('[data-cm="batch-update"]');if(batch){batch.textContent=tr('selectedUpdates',{count:state.selection.size});batch.disabled=state.busy||!canReview()||!state.selection.size;}
    const count=host?.querySelector('[data-cm-selection-count]');if(count)count.textContent=tr('selectedCount',{count:state.selection.size});
    for(const row of host?.querySelectorAll?.('[data-cm-update-row]')||[])row.classList.toggle('selected',state.selection.has(row.dataset.cmUpdateRow));
    for(const plate of host?.querySelectorAll?.('[data-cm-plate]')||[])plate.classList.toggle('selected',state.selection.has(plate.dataset.cmPlate));
    const clear=host?.querySelector('[data-cm="clear-updates"]');if(clear)clear.disabled=state.busy||!state.selection.size;
    for(const checkbox of host?.querySelectorAll?.('[data-cm-target]')||[])checkbox.checked=state.selection.has(checkbox.dataset.cmTarget);
  }
  function localChanges(row) {
    const tracked=row?.trackedChanges||[],untracked=row?.untrackedChanges||[];
    const item=value=>typeof value==='string'?value:value?.path||value?.name||JSON.stringify(value);
    if(!tracked.length&&!untracked.length)return '';
    return `<details class="cm-local-changes" data-cm-expansion="${esc('local-' + (row.id || row.name || 'core'))}"><summary>${tr(tracked.length?'localFiles':'preservedLocalFiles',{count:tracked.length+untracked.length})}</summary>${tracked.length?`<h4>${tr('trackedFiles')}</h4><pre>${esc(tracked.map(item).join('\n'))}</pre>`:''}${untracked.length?`<h4>${tr('untrackedFiles')}</h4><p class="muted small">${tr('untrackedPreservationHelp')}</p><pre>${esc(untracked.map(item).join('\n'))}</pre>`:''}${row.changesTruncated?`<p class="muted small">${tr('filesTruncated')}</p>`:''}</details>`;
  }
  function updateReason(row,{compact=false}={}) {
    if(!row)return '';
    if(compact){
      const keys={not_git:'reasonLocalSource',git_metadata_invalid:'reasonCheckoutIncomplete',git_unavailable:'reasonGitUnavailable',git_inspection_failed:'reasonCheckoutUnchecked',linked_directory:'nodeLinkedFolder',detached_head:'reasonDetachedShort',not_tracking_origin:'reasonTrackingShort',non_official_core:'reasonUnofficialShort',diverged:'reasonDivergedShort',version_unknown:'reasonVersionUnknownShort',check_failed:'reasonCheckFailedShort',local_changes:'nodeModifiedFiles'};
      if(rowReviewable(row)&&row.untrackedChanges?.length&&!row.trackedChanges?.length)return tr('reasonAdditionalPreserved');
      return keys[row.reasonCode]?tr(keys[row.reasonCode]):row.remoteCheck?.status==='failed'?tr('reasonCheckFailedShort'):row.message?tr('reasonDetails'):'';
    }
    const remoteFailure=row.reasonCode!=='check_failed'&&row.remoteCheck?.status==='failed'
      ?tr('reasonRemoteCheckFailed')+(row.remoteCheck.message?' '+String(row.remoteCheck.message).slice(0,800):''):'';
    const withRemote=message=>[message,remoteFailure].filter(Boolean).join(' ');
    if(row.reasonCode==='local_changes')return withRemote(tr(row.trackedChanges?.length?'trackedBlocker':'localFilesBlocker'));
    if(rowReviewable(row)&&row.untrackedChanges?.length&&!row.trackedChanges?.length)return tr('untrackedPreserved');
    const keys={not_git:'reasonNotGit',git_metadata_invalid:'reasonGitMetadata',git_unavailable:'reasonGitUnavailable',git_inspection_failed:'reasonGitInspection',linked_directory:'reasonLinked',detached_head:'reasonDetached',not_tracking_origin:'reasonUpstream',non_official_core:'reasonUnofficial',diverged:'reasonDiverged',version_unknown:'reasonUnknown',check_failed:'reasonCheckFailed'};
    const key=keys[row.reasonCode],detail=row.gitInspection?.state==='verified'?'':row.gitInspection?.detail||'';
    const steps={metadata:'gitStepMetadata','repository-root':'gitStepRoot',head:'gitStepHead',branch:'gitStepBranch','source-changes':'gitStepChanges',origin:'gitStepOrigin'};
    const step=steps[row.gitInspection?.operation];
    return withRemote(key?tr(key)+(detail?' '+(step?tr(step)+': ':'')+String(detail).slice(0,800):row.reasonCode==='check_failed'&&row.message?' '+row.message:''):row.message||'');
  }
  function nodeFlags(node) {
    const files = comfyNodeFileState(node), flags = [];
    const flag = (label, help, warning = false) => `<span class="cm-node-flag${warning ? ' cm-node-flag-warning' : ''}" title="${esc(tr(help))}">${esc(tr(label))}</span>`;
    if (node.conflict) flags.push(flag('nodeNameConflict', 'conflict', true));
    if (node.linked) flags.push(flag('nodeLinkedFolder', 'linked'));
    if (files.modified) flags.push(flag('nodeModifiedFiles', 'nodeModifiedHelp', true));
    else if (files.unclassified) flags.push(flag('nodeFileReview', 'nodeFileReviewHelp', true));
    else if (files.untracked.length) flags.push(flag('nodeAdditionalFiles', 'nodeAdditionalHelp'));
    return flags.length ? `<span class="cm-node-flags">${flags.join('')}</span>` : '';
  }
  function packCard(compact=false) {
    const value=packState,known=value&&value.state!=='unknown',version=value?.installedVersion||'',target=value?.bundleVersion||'';
    const ready=known&&value.runtime==='running'&&value.loaded===true;
    const label=value?.checking?'waiting':value?.state==='update-available'?'available':ready?'packLoaded':value?.state==='missing'?'packMissing':known?'packPresent':'notChecked';
    const versions=[version,target&&target!==version?'→ '+target:''].filter(Boolean).join(' ');
    const reason=value?.reason||'';
    return '<section class="cm-awiw-card'+(compact?' compact':'')+'"><span class="cm-awiw-symbol">'+icon('box')+'</span><div><strong>'+tr('awiwNodes')+(versions?' <small>'+esc(versions)+'</small>':'')+'</strong>'+(reason?'<p title="'+esc(reason)+'">'+esc(reason)+'</p>':'')+'</div><span class="status-pill '+(ready?'success':'')+'" title="'+esc(tr('awiwPackHelp'))+'">'+esc(tr(label))+'</span>'+button(tr('packInspect'),'node-pack')+'</section>';
  }
  function paintPack() {for(const card of host?.querySelectorAll?.('.cm-awiw-card')||[]){const holder=card.ownerDocument.createElement('template');holder.innerHTML=packCard(card.classList.contains('compact'));card.replaceWith(holder.content.firstElementChild);}}
  function historyPanel(){
    const {owned,visible}=visibleJobs(leaf,{latest:true});
    const ids=new Set(visible.map(job=>job.id)),previous=owned.filter(job=>!ids.has(job.id));
    // On Updates the earlier operations are the plates under the core.
    if(leaf==='updates')return '<header class="cm-history-heading"><h3>'+tr('lastOperation')+'</h3>'+activityLink()+'</header>'+jobs(leaf,{latest:true,compact:true})+(!owned.length?'<p class="cm-empty">'+tr('noJobs')+'</p>':'');
    return '<header class="cm-history-heading"><h3>'+tr('lastOperation')+'</h3>'+activityLink()+'</header>'+jobs(leaf,{latest:true,compact:true})+(previous.length?'<section class="cm-previous-operations"><h4>'+tr('previousOperations')+'</h4>'+previous.slice(0,8).map(job=>'<button type="button" data-cm="history-job" data-value="'+esc(job.id)+'" aria-pressed="'+(state.selectedJob===job.id)+'"><span title="'+esc(job.name)+'">'+esc(job.name)+'</span><span class="cm-operation-stamp">'+status(job.status)+(job.startedAt?'<time datetime="'+esc(job.startedAt)+'">'+esc(new Date(job.startedAt).toLocaleDateString())+'</time>':'')+'</span></button>').join('')+'</section>':!owned.length?'<p class="cm-empty">'+tr('noJobs')+'</p>':'');
  }
  // One field finds what is installed and brings in what is not: an address is a Git repository, a path is a folder, anything else is a name.
  const findKind=value=>{const text=String(value||'').trim();if(!text)return '';if(/^(https?:|ssh:|git@|github\.com\/)/i.test(text))return 'git';if(/^[a-z]:[\\/]|^[\\/~]/i.test(text))return 'local';return 'name';};
  const layout=createComfyManagerLayout({findKind,state,tr,esc,icon,button,status,current,versionLabel,updateVersions,nodeFlags,fileState:comfyNodeFileState,filterPackages:filterComfyPackages,rowReviewable,availableRows,availability,updateReason,localChanges,operationNotice,canReview,activityLink,history:historyPanel,pack:packCard,past:pastOperations,backups:backupsPanel,environment:environmentPicker});
  const installed=()=>layout.installed({detail:bring()});
  function registryPublisher(node) {
    const publisher = node.publisher;
    if (typeof publisher === 'string') return publisher;
    return publisher?.name && publisher?.id && publisher.name !== publisher.id ? `${publisher.name} (${publisher.id})` : publisher?.id || publisher?.name || '';
  }
  function registryRepository(node) {
    try { const url = new URL(node.repository); return url.host + url.pathname.replace(/\.git\/?$/, '').replace(/\/$/, ''); } catch { return node.repository || ''; }
  }
  function registryResults() {
    const label = state.registryState === 'searching' ? 'registrySearching' : state.registryState === 'failed' ? 'registrySearchFailed' : state.registryState === 'complete' ? state.results.length ? 'registryResultCount' : 'registryNoResults' : 'registrySearchStart';
    const content = `<div class="cm-list-heading"><h3>${tr('registryResults')}</h3>${state.registryState === 'complete' ? `<span class="cm-library-count">${state.results.length}</span>` : ''}</div><form data-cm-form="search" class="cm-search-form cm-list-toolbar">${field('query', 'query', state.query, 'search')}<button class="button primary" ${state.busy ? 'disabled' : ''}>${tr('registrySearch')}</button></form><div class="cm-package-list" data-cm-scroll="registry-list" aria-label="${tr('registryResults')}">${state.results.map(item => `<button type="button" class="cm-package${state.package?.node.id === item.id ? ' selected' : ''}" aria-pressed="${state.package?.node.id === item.id}" data-cm="registry-detail" data-value="${esc(item.id)}" ${state.busy ? 'disabled' : ''}><span><strong>${esc(item.name || item.id)}</strong><small class="cm-registry-identity">${esc([registryPublisher(item), item.id].filter(Boolean).join(' · '))}</small>${item.repository ? `<small class="cm-registry-repository">${esc(registryRepository(item))}</small>` : ''}<small class="cm-registry-description">${esc(item.description || '')}</small></span>${icon('chevron-right')}</button>`).join('') || `<p class="cm-empty cm-registry-search-state" role="status">${esc(tr(label, {query:state.query, count:0}))}</p>`}</div>${state.results.length ? `<footer class="cm-list-status"><p class="cm-registry-search-state" role="status">${esc(tr(label, {query:state.query, count:state.results.length}))}</p></footer>` : ''}`;
    return state.package ? versionDetails() : `<div class="cm-registry-browser">${content}</div>`;
  }
  function versionDetails() {
    const data = state.package; if (!data) return '';
    const node = data.node, detail = state.version, version = detail?.version;
    const acceptable = version?.status === 'NodeVersionStatusActive' && !version.deprecated;
    return `<section class="cm-registry-detail" aria-label="${tr('detail')}">
      <div class="cm-detail-heading"><h3>${esc(node.name || node.id)}</h3>${button(tr('close'), 'close-package')}</div>
      <div class="cm-registry-detail-body" data-cm-scroll="${esc('registry-detail-' + node.id)}">
        <p class="cm-registry-intro">${esc(node.description || '')}</p>
        <dl class="cm-facts cm-registry-facts"><dt>${tr('registryPublisher')}</dt><dd>${esc(registryPublisher(node) || '—')}</dd><dt>${tr('registryId')}</dt><dd>${esc(node.id)}</dd><dt>${tr('repository')}</dt><dd>${link(node.repository)}</dd></dl>
        <form data-cm-form="version" class="cm-version-form"><input type="hidden" name="version" value="${esc(version?.version || data.versions[0]?.version || '')}"><span class="cm-version-label">${tr('exactVersion')}</span><div class="cm-version-list" data-cm-scroll="${esc('registry-versions-' + node.id)}">${data.versions.map(item => `<button type="button" class="cm-version-pick" data-cm="pick-version" data-value="${esc(item.version)}" aria-pressed="${version?.version === item.version}" ${state.busy ? 'disabled' : ''}>${esc(item.version)}${item.status !== 'NodeVersionStatusActive' || item.deprecated ? `<small> · ${tr('unavailable')}</small>` : ''}</button>`).join('')}</div></form>
        ${version ? `<div class="cm-registry-version-info">${version.changelog ? `<p>${esc(version.changelog)}</p>` : ''}<p class="small">${tr('dependencies')}: ${(version.dependencies || []).map(esc).join(', ') || '—'}</p>${!acceptable ? `<p class="cm-notice">${tr('inactive')}</p>` : ''}<details><summary>${tr('included')} (${detail.includedNodes?.length || 0})</summary>${detail.includedNodesUnavailable ? `<p>${tr('detailsUnavailable')}</p>` : `<ul>${(detail.includedNodes || []).map(item => `<li>${esc(item.display_name || item.name || item.comfy_node_name || item.id)}</li>`).join('')}</ul>`}</details><label class="cm-check"><input type="checkbox" data-cm-script ${state.script ? 'checked' : ''}>${tr('script')}</label><p class="muted small">${tr('scriptHelp')}</p></div>` : ''}
      </div>
      ${version ? `<div class="cm-registry-detail-actions"><span>${tr('exactVersion')}: <strong>${esc(version.version)}</strong></span>${button(tr('reviewInstall'), 'registry-install', '', !acceptable, true)}</div>` : ''}
    </section>`;
  }
  function registryList() {
    if (state.package) return versionDetails();
    if (state.registryState === 'idle') return '';
    const label = state.registryState === 'searching' ? 'registrySearching' : state.registryState === 'failed' ? 'registrySearchFailed' : state.results.length ? 'registryResultCount' : 'registryNoResults';
    return `<div class="cm-registry-browser"><p class="cm-registry-search-state" role="status">${esc(tr(label, {query:state.query, count:state.results.length}))}</p><div class="cm-package-list" data-cm-scroll="registry-list" aria-label="${tr('registryResults')}">${state.results.map(item => `<button type="button" class="cm-package${state.package?.node.id === item.id ? ' selected' : ''}" data-cm="registry-detail" data-value="${esc(item.id)}" ${state.busy ? 'disabled' : ''}><span><strong>${esc(item.name || item.id)}</strong><small class="cm-registry-identity">${esc([registryPublisher(item), item.id].filter(Boolean).join(' · '))}</small>${item.repository ? `<small class="cm-registry-repository">${esc(registryRepository(item))}</small>` : ''}<small class="cm-registry-description">${esc(item.description || '')}</small></span></button>`).join('')}</div></div>`;
  }
  function bring() {
    // A source chosen without typing (the folder picker) still shows its form.
    const value = state.search.trim(), typed = findKind(value), kind = typed || (state.source === 'registry' ? '' : state.source);
    const find = `<form data-cm-form="search" class="nx-find"><input type="search" name="query" data-cm-search placeholder="${tr('nxPlaceholder')}" aria-label="${tr('nxFind')}" value="${esc(state.search)}" autocomplete="off" spellcheck="false">${typed === 'name' ? `<button class="button nx-go" ${state.busy ? 'disabled' : ''}>${esc(tr('nxFindRegistry', {query:value}))}</button>` : ''}</form>`;
    if (kind === 'git' || kind === 'local') return find + `<p class="nx-kind">${tr(kind === 'git' ? 'nxKindGit' : 'nxKindLocal')}${kind === 'local' && typed ? ` <span class="nx-browse">${button(tr('browseSource'), 'browse-source', '', state.busy || state.picking)}</span>` : ''}</p>` + sourceInstallForm();
    return find + (typed ? '' : `<p class="nx-hint">${tr('nxHint')}</p><div class="nx-browse">${button(tr('browseSource'), 'browse-source', '', state.picking)}</div>`) + registryList();
  }
  function install() {
    const sources = `<div class="segmented cm-source" role="group" aria-label="${tr('installSource')}">${['registry', 'git', 'local'].map(value => button(tr(value), 'source', value, false, state.source === value, state.source === value)).join('')}</div>`;
    return `<header class="cm-detail-heading cm-install-heading"><h3>${tr('install')}</h3><button type="button" class="button cm-close-install" data-cm="mode" data-value="installed" aria-label="${tr('close')}" title="${tr('close')}"${state.busy?' disabled':''}>${icon('x')}</button></header><div class="cm-install-source-row">${sources}</div><div class="cm-install-workspace${state.source === 'registry' ? '' : ' cm-source-workspace'}" data-cm-scroll="install-${state.source}"><p class="cm-install-scope">${tr(state.source === 'registry' ? 'registryScope' : 'sourceOnly')}</p>${state.source === 'registry' ? registryResults() : sourceInstallForm()}</div>`;
  }
  function installPreview() {
    const draft = state.installDrafts[state.source];
    return nodeInstallPreview({ ...state.data, kind:state.source, source:draft?.source || '', name:draft?.name || '' });
  }
  function destinationView(preview) {
    const draft = state.installDrafts[state.source];
    const invalidName = draft?.name.trim() && !preview.path;
    return `<div class="cm-install-destination"><span>${tr('detectedNodesFolder')}</span><code>${esc(preview.base || '—')}</code><span>${tr('installDestination')}</span><strong>${preview.path ? esc(preview.path) : tr(state.source === 'git' ? 'enterRepositoryFirst' : 'chooseSourceFirst')}</strong><p>${tr('installDestinationHelp')}</p>${preview.collision ? `<p class="cm-install-path-error" role="alert">${tr('installFolderExists')}</p>` : invalidName ? `<p class="cm-install-path-error" role="alert">${tr('invalidFolderName')}</p>` : ''}</div>`;
  }
  function sourceInstallForm() {
    const git = state.source === 'git', draft = state.installDrafts[state.source], preview = installPreview();
    return `<form data-cm-form="${git ? 'node-git-install' : 'node-local-install'}" class="cm-install-form cm-source-install-form">
      <div class="cm-source-install-fields">
      <div class="cm-install-input-row"><label class="field"><span>${tr(git ? 'repositoryUrl' : 'sourceFolder')}</span><input name="${git ? 'repository' : 'source'}" data-cm-install-field="source" type="${git ? 'url' : 'text'}" value="${esc(draft.source)}" required autocomplete="off" spellcheck="false"></label>${git ? '' : button(tr('browseSource'), 'browse-source', '', state.picking)}</div>
      <details class="cm-install-advanced" data-cm-install-advanced ${draft.advanced ? 'open' : ''}><summary>${tr('customizeFolderName')}</summary><label class="field"><span>${tr('optionalFolderName')}</span><input name="name" data-cm-install-field="name" data-cm-install-name value="${esc(draft.name)}" placeholder="${esc(preview.inferred)}" maxlength="180" autocomplete="off" spellcheck="false"></label><p>${tr('automaticFolderNameHelp')}</p></details>
      </div>
      <div data-cm-install-destination aria-live="polite">${destinationView(preview)}</div>
      <div class="cm-source-install-actions"><button class="button primary" data-cm-install-submit ${state.busy || state.picking || !preview.valid || preview.collision ? 'disabled' : ''}>${tr('reviewInstall')}</button></div>
    </form>`;
  }
  function paintInstallDestination() {
    const preview = installPreview(), target = host?.querySelector('[data-cm-install-destination]');
    if (target) target.innerHTML = destinationView(preview);
    const name = host?.querySelector('[data-cm-install-name]'); if (name) name.placeholder = preview.inferred;
    const submit = host?.querySelector('[data-cm-install-submit]'); if (submit) submit.disabled = state.busy || state.picking || !preview.valid || preview.collision;
  }
  async function browseSource() {
    if (state.busy || state.picking) return;
    // The form for a folder appears only once a folder has been chosen.
    const generation = epoch; state.picking = true; paint();
    try {
      const path = await pickFolder({ initialPath:state.installDrafts.local.source || state.data?.root || '', title:tr('chooseNodeSource'), signal:controller?.signal });
      if (generation === epoch && path) { state.source = 'local'; state.installDrafts.local.source = path; state.search = path; }
    } catch (error) { if (generation === epoch && error.name !== 'AbortError') state.error = error.message || tr('error'); }
    finally { if (generation === epoch) { state.picking = false; paint(); } }
  }
  // Recovery copies of the Python environment, one per earlier update; the newest always stays.
  const bytesLabel=bytes=>bytes>=1024**3?(bytes/1024**3).toFixed(1)+' GB':Math.max(1,Math.round(bytes/1024**2))+' MB';
  let backupTimer=0,backupBusy=false,backupsOpen=false,backupPick=new Set();
  async function loadBackups(){const generation=epoch;clearTimeout(backupTimer);try{receiveBackups(await request('recovery-backups',undefined,'GET'),generation);}catch(error){if(generation===epoch&&error.name!=='AbortError'&&backupsOpen)toast(error.message||tr('error'));}}
  function receiveBackups(data,generation=epoch){if(generation!==epoch)return;state.backups=data;const removable=new Set((data?.backups||[]).filter(row=>row.removable).map(row=>row.id));backupPick=new Set([...backupPick].filter(id=>removable.has(id)));paintBackups();
    clearTimeout(backupTimer);if(data?.measuring||data?.removing)backupTimer=setTimeout(()=>{if(generation===epoch&&host?.isConnected&&leaf==='updates')void loadBackups();},2500);}
  function backupsPanel(){
    const data=state.backups,rows=data?.backups||[];if(!rows.length&&!data?.removing)return {label:'',view:''};
    const known=rows.every(row=>row.bytes!==null),size=list=>known||list.every(row=>row.bytes!==null)?bytesLabel(list.reduce((sum,row)=>sum+(row.bytes||0),0)):tr('backupsMeasuring');
    const label=`<button type="button" class="upx-keep-toggle" data-cm="backups" aria-expanded="${backupsOpen}">${backupsOpen?esc(tr('backupsClose')):esc(tr('backupsSummary',{count:rows.length,size:size(rows)}))}</button>`;
    if(!backupsOpen)return {label,view:''};
    const picked=rows.filter(row=>backupPick.has(row.id));
    const list=rows.map(row=>{const version=/\bv?(\d+\.\d+\.\d+)\b/.exec(row.name||'')?.[1],day=new Date(row.createdAt).toLocaleDateString(),mark=row.keep?'backupsKeep':!row.removable?'backupsInUse':backupPick.has(row.id)?'backupsWillGo':'backupsStays';
      return `<button type="button" class="upx-row upx-old upx-bak" data-cm="backup-pick" data-value="${esc(row.id)}" data-mark="${mark}" aria-pressed="${backupPick.has(row.id)}"${row.removable&&!backupBusy?'':' disabled'} title="${esc(row.name||day)}"><span class="upx-lab"><strong>${esc(version||day)}</strong><time datetime="${esc(row.createdAt)}">${esc(day)}</time><em>${esc(tr(mark))}</em><b>${row.bytes===null?'…':esc(bytesLabel(row.bytes))}</b></span></button>`;}).join('');
    const removing=data.removing?`<p class="upx-keep-note" role="status">${esc(tr('backupsRemoving',{count:data.removing.count,size:bytesLabel(data.removing.bytes)}))}</p>`:'';
    const foot=`<div class="upx-keep-act"><p>${esc(picked.length?tr('backupsFree',{count:picked.length,size:size(picked)}):tr('backupsPickNone'))}</p>${button(tr(backupBusy?'backupsRemovingNow':'backupsRemove'),'backups-remove','',!picked.length||backupBusy||data.busy,true)}</div>`;
    return {label,view:`<p class="upx-keep-help">${esc(tr('backupsHelp'))}</p>${removing}${list}${foot}`};
  }
  function paintBackups(){const node=host?.querySelector?.('[data-cm-backups]');if(!node){if(leaf==='updates'&&state.data&&state.backups?.backups?.length)paint();return;}const html=layout.pastSection();if(!html){node.remove();return;}const holder=node.ownerDocument.createElement('template');holder.innerHTML=html;node.replaceWith(holder.content.firstElementChild);}
  async function removeBackups(){if(backupBusy||!backupPick.size)return;const generation=epoch;backupBusy=true;paintBackups();
    try{const data=await request('recovery-backups/prune',{ids:[...backupPick]});backupPick.clear();backupBusy=false;receiveBackups(data,generation);}
    catch(error){backupBusy=false;if(generation===epoch&&error.name!=='AbortError'){toast(error.message||tr('error'));void loadBackups();}}}
  function pastOperations(){const {owned,visible}=visibleJobs('updates',{latest:true}),shown=new Set(visible.map(job=>job.id));return owned.filter(job=>!active(job)).slice(0,9).map(job=>({job,shown:shown.has(job.id)}));}
  function environmentPicker(){const many=environments.length>1;return '<span class="upx-env"><button type="button" class="upx-text" data-cm="environments" aria-expanded="'+envOpen+'"'+(many?'':' disabled')+'>'+esc(environmentName||'ComfyUI')+(many?' ▾':'')+'</button>'+(many&&envOpen?'<span class="upx-envs">'+environments.map(item=>'<button type="button" data-cm="pick-environment" data-value="'+esc(item.id)+'" aria-pressed="'+(item.id===environmentId)+'">'+esc(item.name||item.id)+'</button>').join('')+'</span>':'')+'</span>';}
  const updates=()=>layout.updates();
  function jobStage(job) {
    // Finished recovery is a result, not an operation that is still restoring.
    if (!active(job)) return '';
    const stages = { 'stopping-runtime': 'stageStoppingRuntime', 'backing-up-environment': 'stageBackup', 'checking-dependencies-before': 'stageDependenciesBefore', 'checking-dependencies-after': 'stageDependenciesAfter', 'installing-package': 'stageInstalling', restoring: 'stageRestoring' };
    const update = /^updating-(\d+)-of-(\d+)$/.exec(job.stage || '');
    return update ? tr('stageUpdating', { current: update[1], total: update[2] }) : stages[job.stage] ? tr(stages[job.stage]) : job.stage || '';
  }
  function jobProgress(job) {
    const started = Date.parse(job?.startedAt || job?.createdAt || '');
    const seconds = Number.isFinite(started) ? Math.max(0, Math.floor((Date.now() - started) / 1000)) : null;
    const clock = seconds === null ? '' : seconds >= 3600
      ? `${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
      : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    // Git, recovery copies and pip do not report one overall work percentage.
    // Keep the native progress element indeterminate and show the real stage.
    const stage = job ? jobStage(job) || tr(job.status === 'queued' ? 'queued' : 'waiting') : tr('applying');
    return `<div class="cm-update-progress"><div class="cm-update-progress-heading"><span role="status">${esc(stage)}</span>${clock ? `<span class="cm-job-elapsed">${esc(tr('elapsed', { time: clock }))}</span>` : ''}</div><progress aria-label="${esc(tr('liveProgress'))}"></progress></div>`;
  }
  function dependencyResult(job,{compact=false}={}) {
    const check = job.dependencyCheck;
    if (!check) return job.status === 'failed' && ['core-update', 'nodes-update', 'git-update', 'node-registry-install', 'node-dependencies'].includes(job.kind)
      ? `<p class="cm-legacy-check muted small">${tr('dependencyLegacy')}</p>` : '';
    const list = key => Array.isArray(check[key]) ? check[key] : [];
    const details = (key, label, open = false) => list(key).length ? `<details class="cm-dependency-items" data-cm-detail="${esc(job.id)}:${key}" ${open ? 'open' : ''}><summary>${tr(label, { count: list(key).length })}</summary><ul>${list(key).map(item => `<li>${esc(item)}</li>`).join('')}</ul></details>` : '';
    const known = check.status === 'checking' && !active(job) ? 'unverified' : ['checking', 'passed', 'warning', 'failed', 'unverified'].includes(check.status) ? check.status : 'unverified';
    const baselineOnly = check.phase === 'before' && ['passed', 'warning'].includes(known);
    const title = baselineOnly ? tr('dependencyBaselineRecorded') : known === 'checking' ? tr(check.phase === 'before' ? 'stageDependenciesBefore' : 'stageDependenciesAfter') : tr('dependency' + known[0].toUpperCase() + known.slice(1));
    const help = baselineOnly ? tr('dependencyBaselineHelp') : known === 'warning' ? tr('dependencyWarningHelp') : known === 'failed' ? tr('dependencyFailedHelp') : known === 'unverified' ? tr(check.phase === 'before' ? 'dependencyUnverifiedBefore' : 'dependencyUnverifiedAfter') : known === 'passed' ? tr('dependencyPassedHelp') : '';
    return `<section class="cm-dependency-result cm-dependency-${baselineOnly ? 'checking' : known}" aria-label="${tr('dependencyResult')}"><strong>${title}</strong>${help ? compact?`<details class="cm-dependency-explanation" data-cm-detail="${esc(job.id)}:verification"><summary>${tr('verificationScope')}</summary><p>${help}</p></details>`:`<p>${help}</p>` : ''}${!baselineOnly&&check.phase==='after'?`<div class="cm-dependency-counts">${[['introduced','dependencyNewCount'],['unchanged','dependencyExistingCount'],['resolved','dependencyResolvedCount']].map(([key,label])=>`<div data-conflicts="${key}" data-count="${Array.isArray(check[key])?check[key].length:'unknown'}"><small>${tr(label)}</small><strong>${Array.isArray(check[key])?check[key].length:'—'}</strong></div>`).join('')}</div>`:''}${baselineOnly ? details('before', 'dependencyBaseline') : details('introduced', 'dependencyIntroduced', true) + details('unchanged', 'dependencyUnchanged') + details('resolved', 'dependencyResolved')}${known === 'unverified' ? details('before', 'dependencyBaseline') : ''}${check.error ? `<p class="cm-dependency-error">${esc(check.error)}</p>` : ''}</section>`;
  }
  function jobRecovery(job) {
    if (!job.recovery && !job.backup) return '';
    const labels = { restored: 'recoveryRestored', blocked: 'recoveryBlocked', retained: 'recoveryRetained', preparing: 'recoveryPreparing', copying: 'stageBackup', ready: 'recoveryReady', 'not-needed': 'recoveryNotNeeded' };
    if (!active(job)) for (const state of ['preparing', 'copying', 'ready']) labels[state] = 'recoveryUnconfirmed';
    return `<div class="cm-job-recovery ${job.recovery === 'blocked' ? 'cm-recovery-blocked' : ''}">${job.backup ? `<details data-cm-detail="${esc(job.id)}:backup"><summary>${job.recovery?esc(labels[job.recovery] ? tr(labels[job.recovery]) : job.recovery):tr('backup')}</summary><code>${esc(job.backup)}</code></details>` : job.recovery ? `<span>${esc(labels[job.recovery] ? tr(labels[job.recovery]) : job.recovery)}</span>` : ''}</div>`;
  }
  function visibleJobs(workspace,{latest=false}={}) {
    const ordered = [...state.jobs].reverse();
    const owned = ordered.filter(job => classifyComfyJobWorkspace(job) === workspace);
    const live = owned.filter(active);
    const selected=owned.find(job=>job.id===state.selectedJob);
    const visible=live.length?live:selected?[selected]:owned.filter(job=>state.followedJobs.has(job.id)&&!state.dismissedJobs.has(job.id)).slice(0,1);if(latest&&!state.historyClosed&&!visible.length){const last=owned.find(job=>!state.dismissedJobs.has(job.id));if(last)visible.push(last);}
    return {ordered,owned,live,visible};
  }
  function jobs(workspace = leaf,{latest=false,compact=false}={}) {
    const {ordered,owned,live,visible}=visibleJobs(workspace,{latest});
    const updateRunning = workspace === 'custom-nodes' && ordered.some(job => active(job) && classifyComfyJobWorkspace(job) === 'updates');
    const current = visible.length ? `<section class="cm-current-operation" aria-label="${tr(live.length?'currentOperation':'operationResult')}">${compact?'':`<div class="cm-current-heading"><h3>${tr(live.length ? 'currentOperation' : 'operationResult')}</h3>${live.length ? '' : button(tr('closeResult'), 'close-result', visible[0].id)}</div>`}${visible.map(job => {
      const withWarnings = job.status === 'complete' && job.dependencyCheck?.status === 'warning' && job.dependencyCheck?.phase === 'after';
      const label = withWarnings ? 'completeWithWarnings' : job.status === 'failed' ? 'operationFailed' : job.status;
      const stage = jobStage(job);
      const explained = ['dependency_conflicts', 'dependency_check_unverified'].includes(job.errorCode) && job.dependencyCheck && job.recovery !== 'blocked';
      return `<details class="cm-job" data-cm-detail="${esc(job.id)}" open><summary><strong>${esc(job.name)}</strong><span class="status-pill cm-status-${withWarnings ? 'warning' : esc(job.status)}" title="${esc(tr(label))}">${esc(tr(compact&&withWarnings?'completeWarningsShort':label))}</span>${compact&&!active(job)?`<button type="button" class="button cm-close-operation" data-cm="close-result" data-value="${esc(job.id)}" aria-label="${tr('closeResult')}" title="${tr('closeResult')}"${state.busy?' disabled':''}>${icon('x')}</button>`:''}</summary>${active(job) && workspace === 'updates' ? jobProgress(job) : stage ? `<p class="cm-job-stage">${tr('progress')}: ${esc(stage)}</p>` : ''}${dependencyResult(job,{compact})}${job.error && !explained ? `<details class="cm-error cm-operation-error" data-cm-detail="${esc(job.id)}:error"><summary>${tr('failureReason')}</summary><pre>${esc(job.error)}</pre></details>` : ''}${jobRecovery(job)}${active(job) ? `<details class="cm-job-log" data-cm-detail="${esc(job.id)}:log"${workspace === 'updates' ? ' open' : ''}><summary>${tr('commandLog')}</summary><pre role="log" data-cm-log="${esc(job.id)}">${esc(job.output || tr(workspace === 'updates' ? 'waitingCommandOutput' : 'emptyCommandLog'))}</pre></details>` : compact?'':`<p class="muted small">${tr('outputInActivity')}</p>`}${job.canCancel && active(job) ? button(tr('cancel'), 'cancel-job', job.id) : ''}</details>`;
    }).join('')}</section>` : '';
    const recoverable = workspace === 'custom-nodes' ? recoverableRemovals(owned) : [];
    const recovery = recoverable.length ? `<details class="cm-recoverable" data-cm-detail="recoverable"><summary>${tr('recoverablePackages', { count:recoverable.length })}</summary><p class="muted small">${tr('recoverableHelp')}</p>${recoverable.map(job => removedNodeRow(job, { tr, esc, button, canReview, asking: state.purgeAsk === job.id })).join('')}</details>` : '';
    const admitting = workspace === 'updates' && state.busy && state.busyAction === 'applying' && !visible.length ? jobProgress() : '';
    const reconnecting = workspace === 'updates' && live.length && state.progressReadError ? `<p class="cm-job-connection" role="status">${tr('progressReconnecting')}</p>` : '';
    return `${updateRunning ? `<div class="cm-cross-workspace-activity" role="status"><span>${tr('activeUpdateElsewhere')}</span>${button(tr('viewUpdates'), 'go-updates')}</div>` : ''}${reconnecting}${current}${admitting}${recovery}`;
  }
  function review() {
    const plan = state.plan; if (!plan) return '';
    const evidence = [...(plan.dependencyFiles || []), ...(plan.targets || []).flatMap(item => (item.dependencyFiles || []).map(file => ({ ...file, path: item.name + '/' + file.path })))];
    const dependencies = evidence.length || plan.dependencies?.length ? `<details><summary>${tr('dependencies')}</summary>${plan.dependencies?.length ? `<pre>${esc(plan.dependencies.join('\n'))}</pre>` : ''}${evidence.map(file => `<strong>${esc(file.path)}</strong><pre>${esc(file.text)}</pre>`).join('')}</details>` : '';
    // A single node being switched, moved or restored is said in plain words; the raw plan stays in the folds below.
    const talk = planTalk(plan), planKind = planKindOf(plan);
    return `<dialog class="cm-review" data-kind="${esc(planKind)}" data-plain="${Boolean(talk)}" aria-labelledby="cm-review-title"><div class="cm-detail-heading"><h2 id="cm-review-title">${tr('review')}</h2>${button(tr('close'), 'close-review')}</div><div class="cm-review-body"><div data-cm-review-jobs>${jobs(classifyComfyJobWorkspace(plan) || leaf)}</div><div data-cm-readiness>${operationNotice(true)}</div>${state.error?`<p class="cm-error" role="alert">${esc(state.error)}</p>`:''}<h3>${esc(talk ? talk.title : plan.description)}</h3>${talk ? `<p class="cm-review-what">${esc(talk.help)}</p>` : ''}<p class="small cm-review-target-path">${tr('target')}: ${esc(plan.destination || plan.target || plan.root)}</p>${plan.archiveSha256 ? `<p class="small">${tr('exactVersion')}: ${esc(plan.version)} · ${(plan.archiveBytes / 1024 ** 2).toFixed(1)} MiB</p><code class="cm-hash">SHA-256 ${esc(plan.archiveSha256)}</code>` : ''}${plan.targets?.length?`<h4>${tr('reviewTargets',{count:plan.targets.length})}</h4>`:''}${plan.targets?.map(item => `<details class="cm-review-target"><summary>${esc(item.name)} · ${updateVersions(item)}</summary><pre>${esc((item.changed||[]).join('\n'))}</pre></details>`).join('') || ''}${dependencies}<ul>${(plan.warnings||[]).filter(value => !(talk && saidInPlainWords.has(String(value)))).map(value => `<li>${esc(value)}</li>`).join('')}</ul>${plan.runInstallScript || plan.targets?.some(item => item.runInstallScript) ? `<p class="cm-notice">${tr('recoveryScope')}</p>` : ''}<details><summary>${tr('commands')}</summary><pre>${esc((plan.commands||[]).map(parts => parts.join(' ')).join('\n'))}</pre></details></div><div class="cm-review-footer">${button(tr('refreshReadiness'),'refresh-readiness')}${button(tr('cancel'), 'close-review')}${button(applyLabel(), 'apply', plan.id, !canApplyReviewed(), true)}</div></dialog>`;
  }
  function sourceReview(){
    const review=state.sourceReview;if(!review)return '';
    const data=review.data,node=sourceNode(),tracked=data?.trackedChanges||[],untracked=data?.untrackedChanges||[],gitSource=data?.sourceKind==='git';
    const reason=blocker=>tr(({local_changes:'sourceLocalChangesBlocker',detached_head:'sourceDetachedBlocker'})[blocker.code]||'')||blocker.message||blocker.code;
    const blockers=(data?.blockers||[]).map(blocker=>({code:blocker.code,text:['local_changes','detached_head'].includes(blocker.code)?reason(blocker):blocker.message||blocker.code}));
    const fileList=(label,files)=>'<section><h3>'+tr(label)+' <small>'+esc(gitSource?files.length:tr('sourceUnverified'))+'</small></h3>'+(files.length?'<ul>'+files.map(file=>'<li><code>'+esc(file)+'</code></li>').join('')+'</ul>':'')+'</section>';
    const patch=String(data?.patch||'');
    const patchView=patch?'<pre class="cm-source-patch" data-cm-scroll="source-patch" tabindex="0" aria-label="'+tr('sourcePatch')+'">'+patch.split('\n').map(line=>'<span data-diff="'+(/^(?:diff|index|---|\+\+\+|@@)/.test(line)?'header':line.startsWith('+')?'added':line.startsWith('-')?'removed':'context')+'">'+esc(line)+'</span>').join('\n')+'</pre>':'<p class="cm-empty">'+tr('sourceNoPatch')+'</p>';
    const available=Boolean(data?.readOnly===true&&data.nodeId===review.nodeId&&Boolean(node));
    return '<dialog class="cm-source-review" aria-labelledby="cm-source-title"><header class="cm-source-review-heading"><div><h2 id="cm-source-title">'+tr('sourceReviewTitle')+'</h2><span>'+esc(data?.name||node?.name||review.nodeId)+'</span></div>'+button(icon('x'),'close-source','',false,false).replace('<button ','<button aria-label="'+tr('close')+'" title="'+tr('close')+'" ')+'</header>'+
      (review.loading?'<div class="cm-source-loading" role="status">'+tr('sourceLoading')+'</div>':review.error?'<div class="cm-source-loading"><p class="cm-error" role="alert">'+esc(review.error)+'</p>'+button(tr('refresh'),'review-source',review.nodeId)+'</div>':data?'<div class="cm-source-review-body"><aside class="cm-source-files" data-cm-scroll="source-files"><dl class="cm-source-identity"><dt>'+tr('revision')+'</dt><dd><code title="'+esc(data.head||'')+'">'+esc(data.head?.slice(0,12)||'—')+'</code></dd><dt>'+tr('source')+'</dt><dd>'+esc(gitSource?data.branch||tr('sourceDetachedShort'):tr('sourceLocalFolder'))+'</dd></dl>'+fileList('sourceTrackedFiles',tracked)+fileList('sourceUntrackedFiles',untracked)+(gitSource&&!tracked.length&&!untracked.length?'<p class="muted small">'+tr('sourceNoFiles')+'</p>':'')+(blockers.length?'<section class="cm-source-blockers"><h3>'+tr('sourceBlockedTitle')+'</h3><ul>'+blockers.map(blocker=>'<li data-blocker="'+esc(blocker.code)+'">'+esc(blocker.text)+'</li>').join('')+'</ul></section>':'')+'</aside><section class="cm-source-diff"><header><h3>'+tr('sourcePatch')+'</h3>'+button(tr('refresh'),'review-source',review.nodeId)+'</header>'+patchView+'<p class="cm-source-patch-note">'+esc(data.patchUnavailableReason||tr(data.patchTruncated||data.changesTruncated?'sourcePatchTruncated':data.patchComplete===false?'sourcePatchUnavailable':'sourcePatchScope'))+'</p></section></div>':'')+
      '<footer class="cm-source-review-footer"><div class="cm-source-next"><p>'+tr('sourceRecoveryHelp')+'</p><div data-cm-source-readiness>'+sourceRecoveryNotice()+'</div></div><div class="cm-source-review-actions">'+button(icon('download')+tr('sourceDownloadPatch'),'save-source-patch',review.nodeId,!available||!patch||data.patchTruncated||data.patchComplete!==true,false)+button(tr('sourceRecoveryReview'),'source-recovery',review.nodeId,!available||!sourceRecoveryAllowed())+button(tr('update'),'source-update',review.nodeId,!available||!data.canUpdate||!canReview(),true)+'</div></footer></dialog>';
  }
  function bindSourceDialog(dialog){if(dialog){dialog.showModal();dialog.addEventListener('cancel',event=>{event.preventDefault();closeSourceReview();},{once:true});}}
  function paintSourceReview(){
    if(!sourceHost){paint();return;}
    const markup=sourceReview();if(sourceHost.cmSourceMarkup===markup)return;
    const previous=sourceHost.querySelector('.cm-source-review'),view=previous?rememberBrowserView():null;
    previous?.close();sourceHost.innerHTML=markup;sourceHost.cmSourceMarkup=markup;bindSourceDialog(sourceHost.querySelector('.cm-source-review'));if(view&&markup)restoreBrowserView(view);
  }
  function closeSourceReview({repaint=true}={}){
    sourceReadSerial++;state.sourceReview=null;sourceHost?.querySelector('.cm-source-review')?.close();
    if(sourceHost){sourceHost.replaceChildren();sourceHost.cmSourceMarkup='';}else if(repaint)paint();
    const focus=sourceReturnFocus;sourceReturnFocus=null;if(repaint&&focus?.isConnected&&!focus.disabled)focus.focus({preventScroll:true});
  }
  async function openSourceReview(nodeId){
    if(state.plan||state.busy)return;
    const node=state.data?.nodes?.find(item=>item.id===nodeId);if(!node){toast(tr('sourceMissingNode'));return;}
    if(!state.sourceReview)sourceReturnFocus=host?.contains(document.activeElement)?document.activeElement:null;
    const serial=++sourceReadSerial;state.sourceReview={nodeId,loading:true,data:null,error:''};paintSourceReview();
    try{const data=await request('nodes/'+encodeURIComponent(nodeId)+'/changes',undefined,'GET');if(serial!==sourceReadSerial||!host?.isConnected)return;if(data?.nodeId!==nodeId||data?.readOnly!==true||!Array.isArray(data.trackedChanges)||!Array.isArray(data.untrackedChanges)||typeof data.patch!=='string'||typeof data.patchComplete!=='boolean'||!Array.isArray(data.blockers))throw new Error(tr('sourceInvalidReceipt'));state.sourceReview={nodeId,loading:false,data,error:''};}
    catch(error){if(serial!==sourceReadSerial||!host?.isConnected||error.name==='AbortError')return;state.sourceReview={nodeId,loading:false,data:null,error:error.message||tr('sourceReadError')};}
    if(serial===sourceReadSerial&&host?.isConnected)paintSourceReview();
  }
  async function downloadSourcePatch(nodeId){
    const data=state.sourceReview?.data;if(!data||data.readOnly!==true||data.nodeId!==nodeId||nodeId!==state.sourceReview.nodeId||data.patchTruncated||data.patchComplete!==true||!data.patch||!sourceNode())return;
    const name=String(sourceNode().name||nodeId).replace(/[^\p{L}\p{N}._-]/gu,'-').slice(0,100)||'node';
    try{await savePatch(data.patch,name+'-local-changes.patch');}catch(error){toast(error.message||tr('error'));}
  }
  function render() {
    if (!environmentId) return `<p class="cm-empty">${tr('noEnvironment')}</p>`;
    // Inventory can fail before updates() can render its normal controls.
    // Keep a retry on this screen instead of stranding it at "waiting".
    if (leaf === 'updates' && state.data === null) return `<div class="cm-manager" data-cm-leaf="updates">${layout.waiting({error:state.error||'',retry:state.error?button(tr('refreshInstalled'),'refresh'):'',side:state.jobs.length?historyPanel():''})}</div>`;
    return `<div class="cm-manager" data-cm-leaf="${leaf}">${state.error&&!state.plan ? `<div class="cm-error" role="alert">${esc(state.error)}</div>` : ''}${state.data === null ? layout.nodesWaiting({error:''}) : !state.data.root ? `<div class="cm-content-empty"><p class="cm-empty">${tr('noRoot')}</p></div>` : leaf === 'updates' ? updates() : installed()}${state.data?.truncated ? `<p class="cm-notice">${tr('truncated')}</p>` : ''}${review()}${sourceHost?'':sourceReview()}</div>`;
  }
  function rememberJobView(container) {
    return { open: new Map([...(container?.querySelectorAll?.('[data-cm-detail]') || [])].map(node => [node.dataset.cmDetail, node.open])), scroll: new Map([...(container?.querySelectorAll?.('[data-cm-log]') || [])].map(node => [node.dataset.cmLog, node.scrollTop])) };
  }
  function restoreJobView(container, view) {
    for (const node of container?.querySelectorAll?.('[data-cm-detail]') || []) if (view.open.has(node.dataset.cmDetail)) node.open = view.open.get(node.dataset.cmDetail);
    for (const node of container?.querySelectorAll?.('[data-cm-log]') || []) if (view.scroll.has(node.dataset.cmLog)) node.scrollTop = view.scroll.get(node.dataset.cmLog);
  }
  function paintJobs() {
    for (const [container, workspace] of [[host?.querySelector('.cm-jobs-host'), leaf], [host?.querySelector('[data-cm-review-jobs]'), classifyComfyJobWorkspace(state.plan) || leaf]]) {
      if (!container) continue;
      const markup = container===host?.querySelector('.cm-jobs-host')?historyPanel():jobs(workspace); if (container.cmJobsMarkup === markup) continue;
      const view = rememberJobView(container); container.innerHTML = markup; container.cmJobsMarkup = markup; restoreJobView(container, view);
    }
  }
  function rememberBrowserView() {
    const focused = host.contains?.(document.activeElement) ? document.activeElement : null;
    const context = focused?.closest?.('[data-comfy-region-key],[data-cm-expansion],[data-cm-form]');
    const attributes = node => [...(node?.attributes || [])].filter(attr => attr.name.startsWith('data-') || attr.name === 'name').map(attr => [attr.name, attr.value]);
    const focus = focused ? { tag: focused.tagName, attributes: attributes(focused), context: attributes(context), selection: typeof focused.selectionStart === 'number' ? [focused.selectionStart, focused.selectionEnd, focused.selectionDirection] : null } : null;
    if (focus) focus.index = [...host.querySelectorAll(focus.tag)].filter(node => focus.attributes.every(([name, value]) => node.getAttribute(name) === value) && (!focus.context.length || focus.context.every(([name, value]) => node.closest(`[${name}]`)?.getAttribute(name) === value))).indexOf(focused);
    return {
      focus,
      scrolls: new Map([...host.querySelectorAll('[data-cm-scroll]')].map(node => [node.dataset.cmScroll, [node.scrollTop, node.scrollLeft]])),
      expansions: new Map([...host.querySelectorAll('[data-cm-expansion]')].map(node => [node.dataset.cmExpansion, node.open])),
    };
  }
  function restoreBrowserView(view) {
    for (const node of host.querySelectorAll('[data-cm-expansion]')) if (view.expansions.has(node.dataset.cmExpansion)) node.open = view.expansions.get(node.dataset.cmExpansion);
    const focus = view.focus;
    if (focus) {
      const targets = [...host.querySelectorAll(focus.tag)].filter(node => focus.attributes.every(([name, value]) => node.getAttribute(name) === value) && (!focus.context.length || focus.context.every(([name, value]) => node.closest(`[${name}]`)?.getAttribute(name) === value)));
      const target = targets[focus.index];
      if (target && !target.disabled && !target.closest('[hidden]')) {
        target.focus({ preventScroll: true });
        if (focus.selection) try { target.setSelectionRange(...focus.selection); } catch { /* Some controls do not support text selection. */ }
      }
    }
    for (const node of host.querySelectorAll('[data-cm-scroll]')) {
      const position = view.scrolls.get(node.dataset.cmScroll);
      if (position) { node.scrollTop = position[0]; node.scrollLeft = position[1]; }
    }
  }
  // With many nodes the names are one strip that swells where the pointer is.
  let lensY = null;
  function nodesLens() {
    const view = host?.querySelector?.('.nx[data-many="true"]'), strip = view?.querySelector?.('.nx-strip'), list = view?.querySelector?.('.nx-rows');
    if (!strip || !list?.getBoundingClientRect) return;
    // The boxes and the pointer are in screen pixels, the 40px row pitch is a page length: distances are divided by the page zoom.
    const box = list.getBoundingClientRect(), top = strip.getBoundingClientRect().top, focus = lensY === null ? box.top + box.height * .4 : lensY, A = .95, S = 84, zoom = pageZoom();
    let index = 0;
    for (const row of strip.querySelectorAll('.nx-row')) { const d = (top - focus) / zoom + index++ * 40 + 20, g = Math.exp(-(d * d) / (2 * S * S)); row.style.transform = 'translateY(' + (A * S * 1.2533 * Math.tanh(1.2 * d / (S * 1.4142))).toFixed(1) + 'px) scale(' + (1 + A * g).toFixed(3) + ')'; row.style.opacity = (.38 + .62 * Math.exp(-(d * d) / (2 * 260 * 260))).toFixed(2); row.style.zIndex = String(Math.round(g * 10)); }
  }
  function paint() {
    if (!host?.isConnected) return;
    const view = jobViewReady ? rememberJobView(host) : null, browserView = rememberBrowserView();
    host.querySelector('.cm-review')?.close(); (viewHost||host).innerHTML = render();
    if(headerControls&&leaf!=='updates'){const toolbar=host.querySelector('.cm-header,.cm-update-toolbar,.cm-check-toolbar');if(toolbar){toolbar.classList.add('cm-manager-header');headerControls.replaceChildren(toolbar);}}
    if (view) restoreJobView(host, view); restoreBrowserView(browserView);
    jobViewReady = state.data !== null;
    const jobHost = host.querySelector('.cm-jobs-host'); if (jobHost) jobHost.cmJobsMarkup = historyPanel();
    nodesLens();
    const reviewJobs = host.querySelector('[data-cm-review-jobs]'); if (reviewJobs) reviewJobs.cmJobsMarkup = jobs(classifyComfyJobWorkspace(state.plan) || leaf);
    for (const [selector, markup] of [['[data-cm-operation]', operationNotice()], ['[data-cm-readiness]', operationNotice(true)]]) { const node = host.querySelector(selector); if (node) node.cmOperationMarkup = markup; }
    if(sourceHost)paintSourceReview();else bindSourceDialog(host.querySelector('.cm-source-review'));
    const dialog = host.querySelector('.cm-review');
    if (dialog) { dialog.showModal(); dialog.addEventListener('cancel', event => { event.preventDefault(); state.plan = null; paint(); }, { once: true }); }
  }
  async function load() {
    const revision = readRevision, data = await request('management');
    if (revision !== readRevision) return false;
    state.data = data; state.operation = data.operation || null; receiveJobs(data.jobs); state.inventoryPending = false;
    if (leaf === 'updates') void loadBackups();
    const valid = new Set(data.nodes?.map(node => node.id)); if (!valid.has(state.selected)) state.selected = data.nodes?.[0]?.id || '';
    const reviewable = new Set(availableRows().map(row => row.id)); state.selection = new Set([...state.selection].filter(id => reviewable.has(id)));
    return true;
  }
  async function work(callback,busyAction='waiting') { if (state.busy) return; const generation = epoch; readRevision++; state.busy = true; state.busyAction=busyAction; state.error = ''; paint(); try { await callback(); } catch (error) { if (generation === epoch && error.name !== 'AbortError') state.error = error.message || tr('error'); } finally { if (generation === epoch) { state.busy = false; paint(); } } }
  async function packageDetail(id) { state.mode = 'install'; state.source = 'registry'; state.package = null; state.version = null; state.script = false; paint(); state.package = await request(`registry/${encodeURIComponent(id)}/versions`); const selected = state.package.versions.find(value => value.status === 'NodeVersionStatusActive' && !value.deprecated) || state.package.versions[0]; if (selected) state.version = await request(`registry/${encodeURIComponent(id)}/versions/${encodeURIComponent(selected.version)}`); }
  const plan = body => {if(!canReview()){paintOperation();return Promise.resolve();}return request('review', { ...body, runInstallScript: state.script }).then(value => { state.plan = value;if(value.operation)state.operation=value.operation; });};
  async function refreshReadiness(){const revision=readRevision,result=await request('jobs');if(revision!==readRevision)return;receiveJobs(result.jobs);if(result.operation)state.operation=result.operation;paintOperation();paintJobs();}
  async function loadEntry() {
    if (leaf === 'updates') {
      try {
        await refreshReadiness();
        if (state.jobs.some(job => active(job) && classifyComfyJobWorkspace(job) === 'updates')) { state.inventoryPending = true; return; }
      } catch (error) { if (error.name === 'AbortError') throw error; }
    }
    await load();
  }
  async function applyReviewed(value) {
    const destination = classifyComfyJobWorkspace(state.plan), stopRuntime = canStopForUpdate();
    const applied = await request('apply', { planId: value, ...(stopRuntime ? { stopRuntime:true } : {}) });
    // The admitted job is already available. Do not hide it behind a full Git,
    // package and Python inventory refresh while the operation is running.
    readRevision++;
    if (applied?.id) {
      state.followedJobs.add(applied.id);state.historyClosed=false;
      receiveJobs([...state.jobs.filter(job => job.id !== applied.id), applied]);
      if (active(applied)) state.operation = { ...operation(), canReview:false, canApply:false, blocker:{ kind:'management' } };
    }
    state.plan = null; state.inventoryPending = true;
    // Once a reviewed installation is admitted, reveal its real job/recovery
    // owner rather than leaving progress behind the install drawer.
    if(leaf==='custom-nodes')state.mode='installed';
    paint();
    if (destination !== 'updates') await load();
    toast(tr('running'));
    if (leaf === 'custom-nodes' && destination === 'updates') navigate('comfy', 'updates');
  }
  function unmount() { epoch++;clearTimeout(backupTimer);backupsOpen=false;backupPick=new Set();sourceReadSerial++;state.sourceReview=null;host?.querySelector('.cm-source-review')?.close(); controller?.abort(); nodePack?.unmount();nodePack=null;headerControls?.remove();headerControls=null;packHost=null;viewHost=null;sourceHost=null;sourceReturnFocus=null;packState=null;picker.cancel?.(); clearInterval(timer); host?.querySelector('.cm-review')?.close(); host = null; polling = false; state.busy = false; state.picking = false; jobViewReady = false; }
  function mount(element, options = {}) {
    unmount(); host = element; viewHost=host; if(host.ownerDocument?.createElement){viewHost=host.ownerDocument.createElement('div');viewHost.className='cm-manager-content';packHost=host.ownerDocument.createElement('div');packHost.className='cm-node-pack-host';sourceHost=host.ownerDocument.createElement('div');sourceHost.className='cm-source-review-host';host.replaceChildren(viewHost,packHost,sourceHost);} environmentId = options.environmentId || ''; leaf = options.leaf || 'custom-nodes'; environments=Array.isArray(options.environments)?options.environments:[]; selectEnvironment=options.onSelectEnvironment||null; environmentName=options.environment?.name||''; envOpen=false; controller = new AbortController();
    if (!document.querySelector('link[data-comfy-manager-style]')) { const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = '/src/comfy-manager.css'; style.dataset.comfyManagerStyle = 'true'; document.head.append(style); }
    Object.assign(state, { data: null, operation:null, jobs: [], followedJobs: new Set(), dismissedJobs:new Set(), inventoryPending:false, progressReadError:false, error: '', selection: new Set(), plan: null, sourceReview:null, package: null, version: null, selected: '', mode: 'installed',selectedJob:'',historyClosed:false,updateFilter:'all',script:false, results:[], query:'', registryState:'idle' });
    state.installDrafts = freshInstallDrafts();
    const listener = { signal: controller.signal };
    const headerSlot=options.getHeaderHost?.()||getHeaderHost?.();if(headerSlot?.ownerDocument){headerControls=headerSlot.ownerDocument.createElement('div');headerControls.className='cm-header-portal';headerSlot.append(headerControls);}
    host.addEventListener('input', event => { if (event.target.matches('[data-cm-search]')) { state.search = event.target.value; { const text = state.search.trim(), kind = findKind(text); if (kind === 'git' || kind === 'local') { state.source = kind; state.installDrafts[kind].source = kind === 'git' && /^github\.com\//i.test(text) ? 'https://' + text : text; } else state.source = 'registry'; } const position = event.target.selectionStart; const list = host.querySelector('[data-cm-scroll="installed-list"]'); if (list) list.scrollTop = 0; paint(); const input = host.querySelector('[data-cm-search]'); input.focus(); input.setSelectionRange(position, position); } }, listener);
    host.addEventListener('input', event => { const key = event.target.dataset?.cmInstallField; if (!['source','name'].includes(key) || !state.installDrafts[state.source]) return; state.installDrafts[state.source][key] = event.target.value; paintInstallDestination(); }, listener);
    host.addEventListener('toggle', event => { if (event.target.matches?.('[data-cm-install-advanced]') && state.installDrafts[state.source]) state.installDrafts[state.source].advanced = event.target.open; }, { ...listener, capture:true });
    host.addEventListener('change', event => { const target = event.target; if (target.matches('[data-cm-filter]')) { state.filter = target.value; const list = host.querySelector('[data-cm-scroll="installed-list"]'); if (list) list.scrollTop = 0; paint(); } if (target.matches('[data-cm-target]')) { if(!availableRows().some(row=>row.id===target.dataset.cmTarget)||!canReview())return;target.checked ? state.selection.add(target.dataset.cmTarget) : state.selection.delete(target.dataset.cmTarget); paintSelection(); } if (target.matches('[data-cm-script]')) state.script = target.checked; }, listener);
    if (leaf === 'custom-nodes') {
      host.addEventListener('pointermove', event => { if (!event.target.closest?.('.nx-rows')) return; lensY = event.clientY; nodesLens(); }, listener);
      host.addEventListener('pointerleave', () => { lensY = null; nodesLens(); }, listener);
      host.addEventListener('scroll', event => { if (event.target.classList?.contains('nx-rows')) nodesLens(); }, { ...listener, capture:true, passive:true });
      // Escape works wherever the focus is, as long as this screen is the one showing.
      (host.ownerDocument?.addEventListener ? host.ownerDocument : host).addEventListener('keydown', event => { if (event.key === 'Escape' && state.opened && host.isConnected !== false && !host.querySelector('dialog[open]')) { state.opened = ''; paint(); } }, listener);
    }
    host.addEventListener('submit', event => {
      const form = event.target.closest('[data-cm-form]'); if (!form) return; event.preventDefault(); if (state.busy || state.picking) return;
      const body = Object.fromEntries(new FormData(form));
      if (['node-git-install','node-local-install'].includes(form.dataset.cmForm)) {
        const kind = form.dataset.cmForm === 'node-git-install' ? 'git' : 'local';
        const source = String(body[kind === 'git' ? 'repository' : 'source'] || '').trim();
        const preview = nodeInstallPreview({ ...state.data,kind,source,name:String(body.name || '') });
        if (!preview.valid || preview.collision) { state.error = tr(preview.collision ? 'installFolderExists' : 'invalidInstallSource'); paint(); return; }
        body[kind === 'git' ? 'repository' : 'source'] = source;
        if (String(body.name || '').trim()) body.name = String(body.name).trim(); else delete body.name;
      }
      if (form.dataset.cmForm === 'search' && findKind(body.query) !== 'name') return;
      if (form.dataset.cmForm === 'search') {
        // A package selected in an earlier search must never look like the
        // result of this query, including while loading or after a failure.
        state.query = String(body.query || '').trim();
        state.results = []; state.package = null; state.version = null; state.script = false;
        state.registryState = 'searching';
      }
      work(async () => {
        if (form.dataset.cmForm === 'search') {
          const generation = epoch;
          try {
            const result = await request('registry', { ...body, query:state.query });
            state.results = (Array.isArray(result) ? result : result.nodes || result.items || []).slice(0, 30);
            state.registryState = 'complete';
          } catch (error) { if (generation === epoch) state.registryState = 'failed'; throw error; }
        } else if (form.dataset.cmForm === 'version') state.version = await request(`registry/${encodeURIComponent(state.package.node.id)}/versions/${encodeURIComponent(body.version)}`);
        else await plan({ ...body, kind: form.dataset.cmForm });
      });
    }, listener);
    const handleManagerClick=event => { const target = event.target.closest('[data-cm]');
      // The message line goes away when pressed; an opened node closes when an empty part of the page is pressed.
      if (!target && event.target.closest?.('.cm-manager>.cm-error')) { state.error = ''; paint(); return; }
      if (!target && state.opened && event.target.matches?.('.nx-one,.nx-one>.cm-detail-heading,.nx-state,.cm-package-detail-body,.nx-facts,.nx-does,.cm-facts')) { state.opened = ''; paint(); return; }
      if (!target || target.disabled) return; const action = target.dataset.cm, value = target.dataset.value;
      if(action==='environments'){envOpen=!envOpen;paint();return;}if(action==='pick-environment'){envOpen=false;if(value!==environmentId)selectEnvironment?.(value);else paint();return;}
      if(action==='review-source'){void openSourceReview(value);return;}if(action==='close-source'){closeSourceReview();return;}if(action==='save-source-patch'){void downloadSourcePatch(value);return;}
      if(action==='source-recovery'||action==='source-update'){const data=state.sourceReview?.data;if(!data||data.nodeId!==value||data.readOnly!==true||!sourceNode()||state.busy||!canReview()||(action==='source-recovery'?!sourceRecoveryAllowed():!data.canUpdate))return;const kind=action==='source-recovery'?'node-remove':'git-update';closeSourceReview({repaint:false});void work(()=>plan({kind,name:value}),'preparingReview');return;}
      if(action==='go-launcher'){closeSourceReview({repaint:false});navigate('comfy','launcher');return;}if(action==='go-console'){closeSourceReview({repaint:false});navigate('comfy','console');return;}if(action==='go-updates'){navigate('comfy','updates');return;}
      if(action==='node-pack'){nodePack?.open();return;}if(action==='history-job'){state.selectedJob=value;state.historyClosed=false;state.dismissedJobs.delete(value);paintJobs();for(const plate of host.querySelectorAll('.upx-old[data-cm="history-job"]'))plate.setAttribute('aria-pressed',String(plate.dataset.value===value));return;}if(action==='show-recovery'){if(state.mode==='install'){state.mode='installed';paint();}const section=host.querySelector('.cm-recoverable');for(let parent=section;parent&&parent!==host;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;section?.scrollIntoView?.({block:'nearest'});return;}if(action==='filter'||action==='update-filter'){state[action==='filter'?'filter':'updateFilter']=value;paint();return;}
      if(action==='browse-source'){void browseSource();return;}
      if(action==='backups'){backupsOpen=!backupsOpen;backupPick=new Set(backupsOpen?(state.backups?.backups||[]).filter(row=>row.removable).map(row=>row.id):[]);paintBackups();if(backupsOpen)void loadBackups();return;}
      if(action==='backup-pick'){if(backupPick.has(value))backupPick.delete(value);else backupPick.add(value);paintBackups();return;}
      if(action==='backups-remove'){void removeBackups();return;}
      if(action==='purge-ask'||action==='purge-cancel'){state.purgeAsk=action==='purge-ask'?value:'';paint();return;}
      if(action==='purge'){work(async()=>{await request('recovery-backups/purge-node',{jobId:value});state.purgeAsk='';await load();toast(tr('purgeDone'),{kind:'success'});},'purging');return;}
      if(action==='close-result'){state.dismissedJobs.add(value);state.selectedJob='';state.historyClosed=true;state.followedJobs = new Set(state.jobs.filter(active).map(job => job.id));paint();return;}
      if(action==='refresh-readiness'){if(polling)return;const generation=epoch;polling=true;target.disabled=true;void refreshReadiness().catch(error=>{if(generation===epoch&&error.name!=='AbortError')toast(error.message);}).finally(()=>{if(generation===epoch){polling=false;target.disabled=false;}});return;}
      if(action==='apply'&&!canApplyReviewed()){paintOperation();return;}
      if (action === 'select') { state.selected = value; state.opened = value; state.mode='installed';paint(); return; } if (action === 'close-node') { state.opened = ''; paint(); return; } if (action === 'mode') { state.mode = value; paint(); return; } if (action === 'source') { state.source = value; paint(); return; } if (action === 'close-package') { state.package = null; state.version = null; paint(); return; } if (action === 'close-review') { state.plan = null; paint(); return; }
      if (action === 'select-updates') {if(!canReview())return;state.selection = new Set(availableRows().map(row=>row.id)); paintSelection(); return; } if (action === 'clear-updates') { state.selection.clear(); paintSelection(); return; }
      work(async () => { if (action === 'refresh') await load(); else if (action === 'check') { state.data.check = await request('update-check', {}); state.selection.clear(); } else if (action === 'registry-detail') await packageDetail(value); else if (action === 'pick-version') state.version = await request(`registry/${encodeURIComponent(state.package.node.id)}/versions/${encodeURIComponent(value)}`); else if (action === 'registry-install') await plan({ kind: 'node-registry-install', nodeId: state.package.node.id, version: state.version.version.version }); else if (action === 'core-update') await plan({ kind: 'core-update' }); else if (action === 'batch-update') {const valid=new Set(availableRows().map(row=>row.id)),names=[...state.selection].filter(id=>valid.has(id));if(names.length)await plan({ kind: 'nodes-update', names });} else if (action === 'apply') await applyReviewed(value); else if (action === 'cancel-job') { await request('cancel-job', { jobId: value }); await refreshReadiness(); } else if (action === 'restore') await plan({ kind: 'node-restore', jobId: value }); else { const kinds = { enable: 'node-enable', disable: 'node-disable', remove: 'node-remove', dependencies: 'node-dependencies', update: 'git-update' }; if (kinds[action]) await plan({ kind: kinds[action], name: value }); } },action==='check'?'checking':action==='apply'?'applying':['batch-update','core-update','update','registry-install','restore','dependencies','enable','disable','remove'].includes(action)?'preparingReview':'waiting');
    };
    host.addEventListener('click',handleManagerClick,listener);
    // Updates picture: a line of light and its row of words light each other up.
    const lightUp=id=>{const figure=host.querySelector('.upx-figure'),rows=host.querySelector('.upx-nodes');if(!figure)return;figure.classList.toggle('dim',Boolean(id));rows?.classList.toggle('dim',Boolean(id)&&[...rows.querySelectorAll('[data-cm-update-row]')].some(row=>row.dataset.cmUpdateRow===id));for(const part of host.querySelectorAll('[data-cm-strand],[data-cm-update-row]'))part.classList.toggle('hot',Boolean(id)&&(part.dataset.cmStrand||part.dataset.cmUpdateRow)===id);};
    host.addEventListener('pointerover',event=>{if(leaf!=='updates')return;const part=event.target.closest?.('[data-cm-strand],[data-cm-update-row]');lightUp(part?(part.dataset.cmStrand||part.dataset.cmUpdateRow):'');},listener);
    headerControls?.addEventListener('click',handleManagerClick,listener);
    if (environmentId) void work(loadEntry); else paint();
    if(packHost&&environmentId){nodePack=createComfyNodePack({api,esc,toast,onLauncher:()=>navigate('comfy','launcher'),onReload:()=>navigate('comfy','workspace'),onStatus:value=>{packState=value;paintPack();}});nodePack.mount(packHost,{environment:options.environment||environmentId});}
    timer = setInterval(async () => {
      if (!host?.isConnected || document.hidden || state.busy && state.busyAction !== 'applying' || polling || !environmentId) return;
      const generation = epoch, revision = readRevision; polling = true;
      try {
        const result = await request('jobs');
        // Explicit Refresh, Review, Apply or Cancel owns the newer state even
        // when this background read started first and finishes last.
        if (generation !== epoch || revision !== readRevision) return;
        receiveJobs(result.jobs); if (result.operation) state.operation = result.operation;
        paintOperation(); paintJobs();
        if (state.inventoryPending && !state.plan && !state.busy && !state.jobs.some(active)) {
          const loaded = await load();
          if (loaded && generation === epoch && revision === readRevision) paint();
        }
      } catch (error) {
        // Keep the last known stage and log, but do not imply the read is fresh.
        // Late failures from an old environment or explicit action are ignored.
        if (generation === epoch && revision === readRevision && error.name !== 'AbortError' && state.jobs.some(job => active(job) && classifyComfyJobWorkspace(job) === 'updates')) {
          state.progressReadError = true; paintJobs();
        }
        // inventoryPending remains available for the next successful read.
      }
      finally { if (generation === epoch) polling = false; }
    }, 3000);
  }
  return { mount, unmount };
}
