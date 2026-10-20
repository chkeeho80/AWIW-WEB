import { t } from './i18n.js';
import './locales/comfy-manager.js';
import { classifyComfyJobWorkspace } from './comfy-job-scope.js';
import { createFolderPicker } from './folder-picker.js';
import { nodeInstallPreview } from './comfy-install-path.js';
import { createComfyRegionPanel } from './comfy-region-panel.js';
const tr = (key, values) => t('comfyManager.' + key, values);
const active = job => ['running', 'queued'].includes(job.status);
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
export function createComfyManager({ api, esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])), icon = () => '', toast = () => {}, navigate = () => {}, chooseFolder, folderPicker }) {
  let host, controller, timer, epoch = 0, readRevision = 0, polling = false, environmentId = '', leaf = 'custom-nodes', jobViewReady = false;
  const state = { data: null, operation:null, jobs: [], followedJobs: new Set(), inventoryPending:false, progressReadError:false, error: '', busy: false, busyAction:'waiting', search: '', filter: 'all', selected: '', selection: new Set(), mode: 'installed', source: 'registry', results: [], registryState:'idle', package: null, version: null, plan: null, query: '', script: false };
  const freshInstallDrafts = () => ({ git:{source:'',name:'',advanced:false},local:{source:'',name:'',advanced:false} });
  state.installDrafts = freshInstallDrafts(); state.picking = false;
  const picker = folderPicker || createFolderPicker({ esc, icon });
  const installedRegion = createComfyRegionPanel({ key: 'custom-nodes-installed', label: () => tr('installed'), defaultWidth: 420, min: 260, max: 720, maxRatio: .6 });
  const registryRegion = createComfyRegionPanel({ key: 'custom-nodes-registry', label: () => tr('registryResults'), defaultWidth: 420, min: 260, max: 720, maxRatio: .6 });
  const pickFolder = chooseFolder || (options => picker.choose(options));
  const route = action => `/environments/${encodeURIComponent(environmentId)}/${action}`;
  const request = async (action, body, method) => { const generation = epoch; const path = route(action) + (['management', 'jobs'].includes(action) ? '?includeCompletedOutput=0' : ''); const result = await api(path, body, method); if (generation !== epoch) throw new DOMException('The selected environment changed.', 'AbortError'); return result; };
  const button = (label, action, value = '', disabled = false, primary = false, pressed) => `<button type="button" class="button${primary ? ' primary' : ''}" data-cm="${action}" data-value="${esc(value)}"${pressed === undefined ? '' : ` aria-pressed="${pressed}"`} ${disabled || state.busy ? 'disabled' : ''}>${label}</button>`;
  const status = value => `<span class="status-pill cm-status-${esc(value)}">${esc(tr(value))}</span>`;
  const activityLink = () => `<a class="button cm-activity-link" href="#activity/all?domain=comfy&amp;scope=${leaf === 'updates' ? 'comfy-updates' : 'comfy-nodes'}">${tr('activityHistory')}</a>`;
  function receiveJobs(records) {
    state.progressReadError = false;
    const before = new Map(state.jobs.map(job => [job.id, job.status]));
    // Keep the refresh owed by a completed operation until inventory loads.
    // A failed load must not consume the only running -> terminal transition.
    if ((records || []).some(job => before.get(job.id) !== job.status && !active(job))) state.inventoryPending = true;
    state.jobs = records || [];
    // Observe live work, without turning a screen visit into a second history viewer.
    for (const job of state.jobs) if (active(job)) state.followedJobs.add(job.id);
  }
  const field = (label, name, value = '', type = 'text') => `<label class="field"><span>${tr(label)}</span><input name="${name}" type="${type}" value="${esc(value)}" required></label>`;
  const link = value => { try { const u = new URL(value); return ['https:', 'http:'].includes(u.protocol) && !u.username && !u.password ? `<a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer">${esc(value)}</a>` : esc(value); } catch { return esc(value || '—'); } };
  const current = () => state.data?.nodes?.find(node => node.id === state.selected);
  const operation = () => state.operation || state.plan?.operation || state.data?.operation || {canReview:true,canApply:true,blocker:null};
  const canReview = () => operation().canReview !== false;
  const canApply = () => operation().canApply !== false && !operation().blocker;
  const canStopForUpdate = () => operation().canStopForUpdate === true && classifyComfyJobWorkspace(state.plan) === 'updates' && !canApply();
  const canApplyReviewed = () => canApply() || canStopForUpdate();
  const applyLabel = () => tr(canStopForUpdate() ? 'stopAndUpdate' : 'apply');
  const availability = row => row?.availability || row?.state || 'unknown';
  const rowReviewable = row => availability(row)==='available' && (row.canReview ?? row.state==='available');
  const availableRows = () => (state.data?.check?.rows||[]).filter(row=>row.id!=='core'&&rowReviewable(row));
  function versionLabel(version, revision) {
    const hash = /^[a-f0-9]{7,64}$/i.test(revision || '') ? String(revision) : '';
    return `<span class="cm-version-identity"><span>${esc(version || tr('versionNotDeclared'))}</span>${hash ? ` <span class="cm-version-revision" title="${esc(tr('revision') + ': ' + hash)}">(${esc(hash.slice(0, 8))})</span>` : ''}</span>`;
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
    return `<div class="cm-operation-notice" role="status"><span>${esc(message)}</span>${kind==='runtime'&&!stopHere?button(tr('goLauncher'),'go-launcher'):kind==='console'?button(tr('goConsole'),'go-console'):''}</div>`;
  }
  function paintOperation() {
    const notice=host?.querySelector('[data-cm-operation]'),readiness=host?.querySelector('[data-cm-readiness]');
    for(const [node,markup] of [[notice,operationNotice()],[readiness,operationNotice(true)]])if(node&&node.cmOperationMarkup!==markup){node.innerHTML=markup;node.cmOperationMarkup=markup;}
    const apply=host?.querySelector('[data-cm="apply"]');if(apply){apply.disabled=state.busy||!canApplyReviewed();apply.textContent=applyLabel();}
    const core=host?.querySelector('[data-cm="core-update"]');if(core)core.disabled=state.busy||!canReview()||!rowReviewable(state.data?.check?.rows?.find(row=>row.id==='core')||{});
    const batch=host?.querySelector('[data-cm="batch-update"]');if(batch)batch.disabled=state.busy||!canReview()||!state.selection.size;
    const select=host?.querySelector('[data-cm="select-updates"]');if(select)select.disabled=state.busy||!canReview()||!availableRows().length;
    for(const checkbox of host?.querySelectorAll?.('[data-cm-target]')||[])checkbox.disabled=state.busy||!canReview();
  }
  function paintSelection() {
    const batch=host?.querySelector('[data-cm="batch-update"]');if(batch){batch.textContent=tr('selectedUpdates',{count:state.selection.size});batch.disabled=state.busy||!canReview()||!state.selection.size;}
    const clear=host?.querySelector('[data-cm="clear-updates"]');if(clear)clear.disabled=state.busy||!state.selection.size;
    for(const checkbox of host?.querySelectorAll?.('[data-cm-target]')||[])checkbox.checked=state.selection.has(checkbox.dataset.cmTarget);
  }
  function localChanges(row) {
    const tracked=row?.trackedChanges||[],untracked=row?.untrackedChanges||[];
    const item=value=>typeof value==='string'?value:value?.path||value?.name||JSON.stringify(value);
    if(!tracked.length&&!untracked.length)return '';
    return `<details class="cm-local-changes" data-cm-expansion="${esc('local-' + (row.id || row.name || 'core'))}"><summary>${tr(tracked.length?'localFiles':'preservedLocalFiles',{count:tracked.length+untracked.length})}</summary>${tracked.length?`<h4>${tr('trackedFiles')}</h4><pre>${esc(tracked.map(item).join('\n'))}</pre>`:''}${untracked.length?`<h4>${tr('untrackedFiles')}</h4><p class="muted small">${tr('untrackedPreservationHelp')}</p><pre>${esc(untracked.map(item).join('\n'))}</pre>`:''}${row.changesTruncated?`<p class="muted small">${tr('filesTruncated')}</p>`:''}</details>`;
  }
  function updateReason(row) {
    if(!row)return '';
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
  function details() {
    const node = current(); if (!node) return `<div class="cm-detail-heading"><h3>${tr('detail')}</h3></div><div class="cm-package-detail-body"><div class="cm-empty">${tr('select')}</div></div>`;
    const files = comfyNodeFileState(node);
    const sourceLabel = files.modified ? 'nodeModifiedFiles' : files.unclassified ? 'nodeFileReview' : files.untracked.length ? 'nodeAdditionalFilesOnly' : 'nodeSourceUnchanged';
    const sourceHelp = files.modified ? 'nodeModifiedHelp' : files.unclassified ? 'nodeFileReviewHelp' : files.untracked.length ? 'nodeAdditionalHelp' : '';
    return `<div class="cm-detail-heading"><h3>${esc(node.name)}</h3>${status(node.disabled ? 'disabled' : 'enabled')}</div>
      <div class="cm-package-detail-body" data-cm-scroll="${esc('installed-detail-' + node.id)}"><p class="cm-node-enablement">${tr(node.disabled ? 'nodeDisabledHelp' : 'nodeEnabledHelp')}</p>${node.conflict ? `<p class="cm-notice">${tr('conflict')}</p>` : ''}${node.linked ? `<p class="cm-notice">${tr('linked')}</p>` : ''}<dl class="cm-facts"><dt>${tr('source')}</dt><dd>${esc(node.sourceKind)}</dd>${node.version ? `<dt>${tr('version')}</dt><dd>${esc(node.version)}</dd>` : ''}<dt>${tr('location')}</dt><dd>${esc(node.path)}</dd><dt>${tr('repository')}</dt><dd>${link(node.remote)}</dd>${node.git ? `<dt>${tr('revision')}</dt><dd>${esc(node.branch || 'detached')}<br>${esc(node.head)}</dd><dt>${tr('workingTree')}</dt><dd>${tr(sourceLabel)}</dd>` : ''}<dt>${tr('dependencies')}</dt><dd>${node.dependencies.map(esc).join(', ') || '—'}</dd></dl>${sourceHelp ? `<p class="cm-node-source-help${files.modified || files.unclassified ? ' cm-node-source-warning' : ''}">${tr(sourceHelp)}</p>` : ''}${localChanges({...node, trackedChanges:files.tracked, untrackedChanges:files.untracked})}</div>
      <div class="cm-actions cm-package-detail-actions">${button(tr(node.disabled ? 'enable' : 'disable'), node.disabled ? 'enable' : 'disable', node.id, !node.capabilities[node.disabled ? 'canEnable' : 'canDisable'])}${node.capabilities.canUpdate ? button(tr('update'), 'update', node.id) : ''}${node.dependencies.includes('requirements.txt') ? button(tr('dependencyInstall'), 'dependencies', node.id, node.linked) : ''}${node.registryId ? button(tr('published'), 'registry-detail', node.registryId) : ''}${button(tr('remove'), 'remove', node.id, !node.capabilities.canRemove)}</div>`;
  }
  function installed() {
    const nodes = filterComfyPackages(state.data?.nodes || [], state.search, state.filter);
    if (!nodes.some(node => node.id === state.selected)) state.selected = nodes[0]?.id || '';
    const content = `<div class="cm-list-heading"><h3>${tr('installed')}</h3><span class="cm-library-count">${state.data.nodes.length}</span></div><div class="cm-list-toolbar"><input type="search" data-cm-search placeholder="${tr('search')}" aria-label="${tr('search')}" value="${esc(state.search)}"><select data-cm-filter aria-label="${tr('status')}">${['all', 'enabled', 'disabled', 'reviewStatus'].map(value => `<option value="${value}" ${value === state.filter ? 'selected' : ''}>${tr(value)}</option>`).join('')}</select>${installedRegion.headerToggle({ id: 'cm-installed-list' })}</div><div class="cm-package-list" data-cm-scroll="installed-list" aria-label="${tr('installed')}">${nodes.map(node => `<button type="button" class="cm-package ${node.id === state.selected ? 'selected' : ''}" data-cm="select" data-value="${esc(node.id)}" aria-pressed="${node.id === state.selected}"><span><strong>${esc(node.name)}</strong><small>${versionLabel(node.version, node.head)}</small>${nodeFlags(node)}</span>${status(node.disabled ? 'disabled' : 'enabled')}</button>`).join('') || `<p class="cm-empty">${tr('empty')}</p>`}</div><footer class="cm-list-status" role="status">${tr('packageCount', { count: nodes.length, total: state.data.nodes.length })}</footer>`;
    return `<div class="cm-split" ${installedRegion.layoutAttributes()}>${installedRegion.render({ id: 'cm-installed-list', content, heading: false })}<aside class="cm-package-detail" aria-label="${tr('detail')}">${details()}</aside></div>`;
  }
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
    const content = `<div class="cm-list-heading"><h3>${tr('registryResults')}</h3>${state.registryState === 'complete' ? `<span class="cm-library-count">${state.results.length}</span>` : ''}</div><form data-cm-form="search" class="cm-search-form cm-list-toolbar">${field('query', 'query', state.query, 'search')}<button class="button primary" ${state.busy ? 'disabled' : ''}>${tr('registrySearch')}</button>${registryRegion.headerToggle({ id: 'cm-registry-list' })}</form><div class="cm-package-list" data-cm-scroll="registry-list" aria-label="${tr('registryResults')}">${state.results.map(item => `<button type="button" class="cm-package${state.package?.node.id === item.id ? ' selected' : ''}" aria-pressed="${state.package?.node.id === item.id}" data-cm="registry-detail" data-value="${esc(item.id)}" ${state.busy ? 'disabled' : ''}><span><strong>${esc(item.name || item.id)}</strong><small class="cm-registry-identity">${esc([registryPublisher(item), item.id].filter(Boolean).join(' · '))}</small>${item.repository ? `<small class="cm-registry-repository">${esc(registryRepository(item))}</small>` : ''}<small class="cm-registry-description">${esc(item.description || '')}</small></span>${icon('chevron-right')}</button>`).join('') || `<p class="cm-empty cm-registry-search-state" role="status">${esc(tr(label, {query:state.query, count:0}))}</p>`}</div>${state.results.length ? `<footer class="cm-list-status"><p class="cm-registry-search-state" role="status">${esc(tr(label, {query:state.query, count:state.results.length}))}</p></footer>` : ''}`;
    return `<div class="cm-registry-layout" ${registryRegion.layoutAttributes()}>${registryRegion.render({ id: 'cm-registry-list', content, heading: false })}${versionDetails() || `<div class="cm-registry-placeholder"><strong>${tr('detail')}</strong><p>${tr('registryChooseResult')}</p></div>`}</div>`;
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
        <form data-cm-form="version" class="cm-version-form"><label class="field"><span>${tr('exactVersion')}</span><select name="version">${data.versions.map(item => `<option value="${esc(item.version)}" ${version?.version === item.version ? 'selected' : ''}>${esc(item.version)}${item.status !== 'NodeVersionStatusActive' || item.deprecated ? ' · ' + tr('unavailable') : ''}</option>`).join('')}</select></label><button class="button" ${state.busy ? 'disabled' : ''}>${tr('selectVersion')}</button></form>
        ${version ? `<div class="cm-registry-version-info">${version.changelog ? `<p>${esc(version.changelog)}</p>` : ''}<p class="small">${tr('dependencies')}: ${(version.dependencies || []).map(esc).join(', ') || '—'}</p>${!acceptable ? `<p class="cm-notice">${tr('inactive')}</p>` : ''}<details><summary>${tr('included')} (${detail.includedNodes?.length || 0})</summary>${detail.includedNodesUnavailable ? `<p>${tr('detailsUnavailable')}</p>` : `<ul>${(detail.includedNodes || []).map(item => `<li>${esc(item.display_name || item.name || item.comfy_node_name || item.id)}</li>`).join('')}</ul>`}</details><label class="cm-check"><input type="checkbox" data-cm-script ${state.script ? 'checked' : ''}>${tr('script')}</label><p class="muted small">${tr('scriptHelp')}</p></div>` : ''}
      </div>
      ${version ? `<div class="cm-registry-detail-actions"><span>${tr('exactVersion')}: <strong>${esc(version.version)}</strong></span>${button(tr('reviewInstall'), 'registry-install', '', !acceptable, true)}</div>` : ''}
    </section>`;
  }
  function install() {
    const sources = `<div class="segmented cm-source" role="group" aria-label="${tr('installSource')}">${['registry', 'git', 'local'].map(value => button(tr(value), 'source', value, false, state.source === value, state.source === value)).join('')}</div>`;
    return `<div class="cm-install-workspace${state.source === 'registry' ? '' : ' cm-source-workspace'}" ${state.source === 'registry' ? '' : `data-cm-scroll="install-${state.source}"`}><section class="cm-install-controls"><div class="cm-install-source-row">${sources}<p>${tr(state.source === 'registry' ? 'registryScope' : 'sourceOnly')}</p></div>${state.source === 'registry' ? '' : sourceInstallForm()}</section>${state.source === 'registry' ? registryResults() : ''}</div>`;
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
    if (state.busy || state.picking || state.source !== 'local') return;
    const generation = epoch; state.picking = true; paint();
    try {
      const path = await pickFolder({ initialPath:state.installDrafts.local.source || state.data?.root || '', title:tr('chooseNodeSource'), signal:controller?.signal });
      if (generation === epoch && state.source === 'local' && path) state.installDrafts.local.source = path;
    } catch (error) { if (generation === epoch && error.name !== 'AbortError') state.error = error.message || tr('error'); }
    finally { if (generation === epoch) { state.picking = false; paint(); } }
  }
  function updates() {
    const check=state.data.check,rows=check?.rows||[],core=rows.find(row=>row.id==='core'),available=availableRows();
    const nodes=check?rows.filter(row=>row.id!=='core'):(state.data.nodes||[]).map(node=>({...node,installed:node.version||node.head?.slice(0,12),installedVersion:node.version||null,installedRevision:node.head||null,state:'unknown'}));
    const currentNodes=nodes.filter(row=>['current','ahead'].includes(availability(row))&&row.state!=='excluded');
    const otherNodes=nodes.filter(row=>!available.includes(row)&&!currentNodes.includes(row));
    const rowView=(row,selectable)=>`<div class="cm-update-row">${selectable?`<input type="checkbox" aria-label="${esc(tr('selectUpdate',{name:row.name}))}" data-cm-target="${esc(row.id)}" ${state.selection.has(row.id)?'checked':''} ${state.busy||!canReview()?'disabled':''}>`:''}<div class="cm-update-row-main"><strong>${esc(row.name)}</strong><div class="cm-update-versions">${updateVersions(row)}</div>${updateReason(row)?`<p class="cm-update-reason">${esc(updateReason(row))}</p>`:''}${localChanges(row)}</div>${status(!check?'updateNotChecked':row.state==='failed'?'failed':availability(row))}</div>`;
    const group=(label,list)=>list.length?`<details class="cm-update-group" data-cm-expansion="${label}"><summary>${tr(label,{count:list.length})}</summary><div class="cm-update-list">${list.map(row=>rowView(row,false)).join('')}</div></details>`:'';
    return `<div class="cm-update-heading cm-check-toolbar"><div><h2>${tr('updateTitle')}</h2><span class="muted small">${check?tr('checked',{time:new Date(check.checkedAt).toLocaleString()}):tr('unchecked')}</span></div><div class="cm-actions">${activityLink()}${button(tr('refreshInstalled'),'refresh')}${button(tr(state.busy&&state.busyAction==='checking'?'checking':'check'),'check','',false,true)}</div></div>
      <div class="cm-jobs-host" data-cm-scroll="jobs">${jobs()}</div><div class="cm-updates-content" data-cm-scroll="updates"><p class="cm-update-help muted small">${tr('updateHelp')}</p>${state.busy?`<p class="cm-working" role="status">${tr(state.busyAction)}</p>`:''}<div data-cm-operation>${operationNotice()}</div><section class="cm-core-update"><div class="cm-core-summary"><div class="cm-detail-heading"><h3>ComfyUI</h3>${core?status(availability(core)):''}</div><dl class="cm-core-versions"><div><dt>${tr('installedVersion')}</dt><dd>${esc(core?.installed||state.data.core?.version||state.data.core?.head?.slice(0,12)||'—')}</dd></div><div><dt>${tr('latestStable')}</dt><dd>${esc(core?.latest||'—')}</dd></div></dl>${updateReason(core)?`<p class="cm-update-reason">${esc(updateReason(core))}</p>`:!check?`<p class="muted small">${tr('checkCoreFirst')}</p>`:''}${localChanges(core)}</div><div class="cm-core-action">${button(tr('coreUpdate'),'core-update','',!core||!rowReviewable(core)||!canReview(),true)}</div></section><section class="cm-available-updates"><div class="cm-update-heading"><h3>${tr('availableNodes',{count:available.length})}</h3><div class="cm-update-actions">${button(tr('selectAvailable'),'select-updates','',!available.length||!canReview())}${button(tr('clearSelection'),'clear-updates','',!state.selection.size)}${button(tr('selectedUpdates',{count:state.selection.size}),'batch-update','',!state.selection.size||!canReview(),true)}</div></div>${available.length?`<div class="cm-update-list">${available.map(row=>rowView(row,true)).join('')}</div>`:`<p class="muted small">${tr(check?'noAvailableUpdates':'unchecked')}</p>`}</section>${group('otherNodes',otherNodes)}${group('currentNodes',currentNodes)}<details class="cm-update-advanced" data-cm-expansion="update-advanced"><summary>${tr('advancedUpdateOptions')}</summary><label class="cm-check"><input type="checkbox" data-cm-script ${state.script?'checked':''}>${tr('script')}</label><p class="muted small">${tr('scriptHelp')}</p></details>${state.data.components?.length?`<details class="cm-components" data-cm-expansion="update-components"><summary>${tr('componentTitle')}</summary><p class="muted small">${tr('componentHelp')}</p>${state.data.components.map(item=>`<p>${esc(item.name)} · ${esc(item.version||'—')} · ${esc(item.status)}</p>`).join('')}</details>`:''}</div>`;
  }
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
  function dependencyResult(job) {
    const check = job.dependencyCheck;
    if (!check) return job.status === 'failed' && ['core-update', 'nodes-update', 'git-update', 'node-registry-install', 'node-dependencies'].includes(job.kind)
      ? `<p class="cm-legacy-check muted small">${tr('dependencyLegacy')}</p>` : '';
    const list = key => Array.isArray(check[key]) ? check[key] : [];
    const details = (key, label, open = false) => list(key).length ? `<details class="cm-dependency-items" data-cm-detail="${esc(job.id)}:${key}" ${open ? 'open' : ''}><summary>${tr(label, { count: list(key).length })}</summary><ul>${list(key).map(item => `<li>${esc(item)}</li>`).join('')}</ul></details>` : '';
    const known = check.status === 'checking' && !active(job) ? 'unverified' : ['checking', 'passed', 'warning', 'failed', 'unverified'].includes(check.status) ? check.status : 'unverified';
    const baselineOnly = check.phase === 'before' && ['passed', 'warning'].includes(known);
    const title = baselineOnly ? tr('dependencyBaselineRecorded') : known === 'checking' ? tr(check.phase === 'before' ? 'stageDependenciesBefore' : 'stageDependenciesAfter') : tr('dependency' + known[0].toUpperCase() + known.slice(1));
    const help = baselineOnly ? tr('dependencyBaselineHelp') : known === 'warning' ? tr('dependencyWarningHelp') : known === 'failed' ? tr('dependencyFailedHelp') : known === 'unverified' ? tr(check.phase === 'before' ? 'dependencyUnverifiedBefore' : 'dependencyUnverifiedAfter') : known === 'passed' ? tr('dependencyPassedHelp') : '';
    return `<section class="cm-dependency-result cm-dependency-${baselineOnly ? 'checking' : known}" aria-label="${tr('dependencyResult')}"><strong>${title}</strong>${help ? `<p>${help}</p>` : ''}${baselineOnly ? details('before', 'dependencyBaseline') : details('introduced', 'dependencyIntroduced', true) + details('unchanged', 'dependencyUnchanged') + details('resolved', 'dependencyResolved')}${known === 'unverified' ? details('before', 'dependencyBaseline') : ''}${check.error ? `<p class="cm-dependency-error">${esc(check.error)}</p>` : ''}</section>`;
  }
  function jobRecovery(job) {
    if (!job.recovery && !job.backup) return '';
    const labels = { restored: 'recoveryRestored', blocked: 'recoveryBlocked', retained: 'recoveryRetained', preparing: 'recoveryPreparing', copying: 'stageBackup', ready: 'recoveryReady', 'not-needed': 'recoveryNotNeeded' };
    if (!active(job)) for (const state of ['preparing', 'copying', 'ready']) labels[state] = 'recoveryUnconfirmed';
    return `<div class="cm-job-recovery ${job.recovery === 'blocked' ? 'cm-recovery-blocked' : ''}">${job.recovery ? `<p>${esc(labels[job.recovery] ? tr(labels[job.recovery]) : job.recovery)}</p>` : ''}${job.backup ? `<details data-cm-detail="${esc(job.id)}:backup"><summary>${tr('backup')}</summary><code>${esc(job.backup)}</code></details>` : ''}</div>`;
  }
  function jobs(workspace = leaf) {
    const ordered = [...state.jobs].reverse();
    const owned = ordered.filter(job => classifyComfyJobWorkspace(job) === workspace);
    const live = owned.filter(active);
    const visible = live.length ? live : owned.filter(job => state.followedJobs.has(job.id)).slice(0, 1);
    const updateRunning = workspace === 'custom-nodes' && ordered.some(job => active(job) && classifyComfyJobWorkspace(job) === 'updates');
    const current = visible.length ? `<section class="cm-current-operation" aria-label="${tr('currentOperation')}"><div class="cm-current-heading"><h3>${tr(live.length ? 'currentOperation' : 'operationResult')}</h3>${live.length ? '' : button(tr('closeResult'), 'close-result', visible[0].id)}</div>${visible.map(job => {
      const withWarnings = job.status === 'complete' && job.dependencyCheck?.status === 'warning' && job.dependencyCheck?.phase === 'after';
      const label = withWarnings ? 'completeWithWarnings' : job.status === 'failed' ? 'operationFailed' : job.status;
      const stage = jobStage(job);
      const explained = ['dependency_conflicts', 'dependency_check_unverified'].includes(job.errorCode) && job.dependencyCheck && job.recovery !== 'blocked';
      return `<details class="cm-job" data-cm-detail="${esc(job.id)}" open><summary><strong>${esc(job.name)}</strong><span class="status-pill cm-status-${withWarnings ? 'warning' : esc(job.status)}">${esc(tr(label))}</span></summary>${active(job) && workspace === 'updates' ? jobProgress(job) : stage ? `<p class="cm-job-stage">${tr('progress')}: ${esc(stage)}</p>` : ''}${dependencyResult(job)}${job.error && !explained ? `<p class="cm-error"><strong>${tr('failureReason')}</strong><br>${esc(job.error)}</p>` : ''}${jobRecovery(job)}${active(job) ? `<details class="cm-job-log" data-cm-detail="${esc(job.id)}:log"${workspace === 'updates' ? ' open' : ''}><summary>${tr('commandLog')}</summary><pre role="log" data-cm-log="${esc(job.id)}">${esc(job.output || tr(workspace === 'updates' ? 'waitingCommandOutput' : 'emptyCommandLog'))}</pre></details>` : `<p class="muted small">${tr('outputInActivity')}</p>`}${job.canCancel && active(job) ? button(tr('cancel'), 'cancel-job', job.id) : ''}</details>`;
    }).join('')}</section>` : '';
    const restoredTargets = new Set(ordered.filter(job => job.kind === 'node-restore' && job.status === 'complete').map(job => job.target));
    const recoverable = workspace === 'custom-nodes' ? owned.filter(job => job.kind === 'node-remove' && job.status === 'complete' && job.backup && !restoredTargets.has(job.backup)) : [];
    const recovery = recoverable.length ? `<details class="cm-recoverable" data-cm-detail="recoverable"><summary>${tr('recoverablePackages', { count:recoverable.length })}</summary><p class="muted small">${tr('recoverableHelp')}</p>${recoverable.map(job => `<div class="cm-recoverable-row"><span>${esc(job.name)}</span>${button(tr('restore'), 'restore', job.id, !canReview())}</div>`).join('')}</details>` : '';
    const admitting = workspace === 'updates' && state.busy && state.busyAction === 'applying' && !visible.length ? jobProgress() : '';
    const reconnecting = workspace === 'updates' && live.length && state.progressReadError ? `<p class="cm-job-connection" role="status">${tr('progressReconnecting')}</p>` : '';
    return `${updateRunning ? `<div class="cm-cross-workspace-activity" role="status"><span>${tr('activeUpdateElsewhere')}</span>${button(tr('viewUpdates'), 'go-updates')}</div>` : ''}${reconnecting}${current}${admitting}${recovery}`;
  }
  function review() {
    const plan = state.plan; if (!plan) return '';
    const evidence = [...(plan.dependencyFiles || []), ...(plan.targets || []).flatMap(item => (item.dependencyFiles || []).map(file => ({ ...file, path: item.name + '/' + file.path })))];
    const dependencies = evidence.length || plan.dependencies?.length ? `<details><summary>${tr('dependencies')}</summary>${plan.dependencies?.length ? `<pre>${esc(plan.dependencies.join('\n'))}</pre>` : ''}${evidence.map(file => `<strong>${esc(file.path)}</strong><pre>${esc(file.text)}</pre>`).join('')}</details>` : '';
    return `<dialog class="cm-review" aria-labelledby="cm-review-title"><div class="cm-detail-heading"><h2 id="cm-review-title">${tr('review')}</h2>${button(tr('close'), 'close-review')}</div><div class="cm-review-body"><div data-cm-review-jobs>${jobs(classifyComfyJobWorkspace(plan) || leaf)}</div><div data-cm-readiness>${operationNotice(true)}</div>${state.error?`<p class="cm-error" role="alert">${esc(state.error)}</p>`:''}<h3>${esc(plan.description)}</h3><p class="small">${tr('target')}: ${esc(plan.destination || plan.target || plan.root)}</p>${plan.archiveSha256 ? `<p class="small">${tr('exactVersion')}: ${esc(plan.version)} · ${(plan.archiveBytes / 1024 ** 2).toFixed(1)} MiB</p><code class="cm-hash">SHA-256 ${esc(plan.archiveSha256)}</code>` : ''}${plan.targets?.length?`<h4>${tr('reviewTargets',{count:plan.targets.length})}</h4>`:''}${plan.targets?.map(item => `<details class="cm-review-target"><summary>${esc(item.name)} · ${updateVersions(item)}</summary><pre>${esc((item.changed||[]).join('\n'))}</pre></details>`).join('') || ''}${dependencies}<ul>${(plan.warnings||[]).map(value => `<li>${esc(value)}</li>`).join('')}</ul>${plan.runInstallScript || plan.targets?.some(item => item.runInstallScript) ? `<p class="cm-notice">${tr('recoveryScope')}</p>` : ''}<details><summary>${tr('commands')}</summary><pre>${esc((plan.commands||[]).map(parts => parts.join(' ')).join('\n'))}</pre></details></div><div class="cm-review-footer">${button(tr('refreshReadiness'),'refresh-readiness')}${button(tr('cancel'), 'close-review')}${button(applyLabel(), 'apply', plan.id, !canApplyReviewed(), true)}</div></dialog>`;
  }
  function render() {
    if (!environmentId) return `<p class="cm-empty">${tr('noEnvironment')}</p>`;
    // Inventory can fail before updates() can render its normal controls.
    // Keep a retry on this screen instead of stranding it at "waiting".
    if (leaf === 'updates' && state.data === null) return `<div class="cm-manager" data-cm-leaf="updates"><div class="cm-update-heading cm-check-toolbar"><div><h2>${tr('updateTitle')}</h2></div><div class="cm-actions">${activityLink()}${button(tr('refreshInstalled'), 'refresh')}</div></div><div class="cm-jobs-host" data-cm-scroll="jobs">${jobs()}</div><div class="cm-updates-content" data-cm-scroll="updates"><p class="cm-update-help muted small">${tr('updateHelp')}</p>${state.error ? `<div class="cm-error" role="alert">${esc(state.error)}</div>` : `<p class="cm-empty" role="status">${tr(state.jobs.some(active) ? 'inventoryAfterUpdate' : 'waiting')}</p>`}</div></div>`;
    return `<div class="cm-manager" data-cm-leaf="${leaf}">${state.error&&!state.plan ? `<div class="cm-error" role="alert">${esc(state.error)}</div>` : ''}${leaf==='custom-nodes'?`<div class="cm-header"><div class="segmented">${button(tr('installed'), 'mode', 'installed', false, state.mode === 'installed')}${button(tr('install'), 'mode', 'install', false, state.mode === 'install')}</div><div class="toolbar">${activityLink()}${state.busy ? `<span role="status" class="muted small">${tr(state.busyAction)}</span>` : ''}${button(tr('refresh'), 'refresh')}</div></div><div data-cm-operation>${operationNotice()}</div>`:''}${state.data === null ? `<div class="cm-content-empty"><p class="cm-empty" role="status">${tr('waiting')}</p></div>` : !state.data.root ? `<div class="cm-content-empty"><p class="cm-empty">${tr('noRoot')}</p></div>` : leaf === 'updates' ? updates() : state.mode === 'installed' ? installed() : install()}${state.data?.truncated ? `<p class="cm-notice">${tr('truncated')}</p>` : ''}${leaf === 'updates' ? '' : `<div class="cm-jobs-host" data-cm-scroll="jobs">${jobs()}</div>`}${review()}</div>`;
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
      const markup = jobs(workspace); if (container.cmJobsMarkup === markup) continue;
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
  function paint() {
    if (!host?.isConnected) return;
    const view = jobViewReady ? rememberJobView(host) : null, browserView = rememberBrowserView();
    host.querySelector('dialog')?.close(); host.innerHTML = render();
    installedRegion.restore(host); registryRegion.restore(host);
    if (view) restoreJobView(host, view); restoreBrowserView(browserView);
    jobViewReady = state.data !== null;
    const jobHost = host.querySelector('.cm-jobs-host'); if (jobHost) jobHost.cmJobsMarkup = jobs();
    const reviewJobs = host.querySelector('[data-cm-review-jobs]'); if (reviewJobs) reviewJobs.cmJobsMarkup = jobs(classifyComfyJobWorkspace(state.plan) || leaf);
    for (const [selector, markup] of [['[data-cm-operation]', operationNotice()], ['[data-cm-readiness]', operationNotice(true)]]) { const node = host.querySelector(selector); if (node) node.cmOperationMarkup = markup; }
    const dialog = host.querySelector('dialog');
    if (dialog) { dialog.showModal(); dialog.addEventListener('cancel', event => { event.preventDefault(); state.plan = null; paint(); }, { once: true }); }
  }
  async function load() {
    const revision = readRevision, data = await request('management');
    if (revision !== readRevision) return false;
    state.data = data; state.operation = data.operation || null; receiveJobs(data.jobs); state.inventoryPending = false;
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
      state.followedJobs.add(applied.id);
      receiveJobs([...state.jobs.filter(job => job.id !== applied.id), applied]);
      if (active(applied)) state.operation = { ...operation(), canReview:false, canApply:false, blocker:{ kind:'management' } };
    }
    state.plan = null; state.inventoryPending = true; paint();
    if (destination !== 'updates') await load();
    toast(tr('running'));
    if (leaf === 'custom-nodes' && destination === 'updates') navigate('comfy', 'updates');
  }
  function unmount() { epoch++; controller?.abort(); installedRegion.dispose(); registryRegion.dispose(); picker.cancel?.(); clearInterval(timer); host?.querySelector('dialog')?.close(); host = null; polling = false; state.busy = false; state.picking = false; jobViewReady = false; }
  function mount(element, options = {}) {
    unmount(); host = element; environmentId = options.environmentId || ''; leaf = options.leaf || 'custom-nodes'; controller = new AbortController();
    if (!document.querySelector('link[data-comfy-manager-style]')) { const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = new URL('./comfy-manager.css', import.meta.url).href; style.dataset.comfyManagerStyle = 'true'; document.head.append(style); }
    Object.assign(state, { data: null, operation:null, jobs: [], followedJobs: new Set(), inventoryPending:false, progressReadError:false, error: '', selection: new Set(), plan: null, package: null, version: null, selected: '', mode: 'installed',script:false, results:[], query:'', registryState:'idle' });
    state.installDrafts = freshInstallDrafts();
    const listener = { signal: controller.signal };
    installedRegion.mount(host, listener); registryRegion.mount(host, listener);
    host.addEventListener('input', event => { if (event.target.matches('[data-cm-search]')) { state.search = event.target.value; const position = event.target.selectionStart; const list = host.querySelector('[data-cm-scroll="installed-list"]'); if (list) list.scrollTop = 0; paint(); const input = host.querySelector('[data-cm-search]'); input.focus(); input.setSelectionRange(position, position); } }, listener);
    host.addEventListener('input', event => { const key = event.target.dataset?.cmInstallField; if (!['source','name'].includes(key) || !state.installDrafts[state.source]) return; state.installDrafts[state.source][key] = event.target.value; paintInstallDestination(); }, listener);
    host.addEventListener('toggle', event => { if (event.target.matches?.('[data-cm-install-advanced]') && state.installDrafts[state.source]) state.installDrafts[state.source].advanced = event.target.open; }, { ...listener, capture:true });
    host.addEventListener('change', event => { const target = event.target; if (target.matches('[data-cm-filter]')) { state.filter = target.value; const list = host.querySelector('[data-cm-scroll="installed-list"]'); if (list) list.scrollTop = 0; paint(); } if (target.matches('[data-cm-target]')) { if(!availableRows().some(row=>row.id===target.dataset.cmTarget)||!canReview())return;target.checked ? state.selection.add(target.dataset.cmTarget) : state.selection.delete(target.dataset.cmTarget); paintSelection(); } if (target.matches('[data-cm-script]')) state.script = target.checked; }, listener);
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
    host.addEventListener('click', event => { const target = event.target.closest('[data-cm]'); if (!target || target.disabled) return; const action = target.dataset.cm, value = target.dataset.value;
      if(action==='go-launcher'){navigate('comfy','launcher');return;}if(action==='go-console'){navigate('comfy','console');return;}if(action==='go-updates'){navigate('comfy','updates');return;}
      if(action==='browse-source'){void browseSource();return;}
      if(action==='close-result'){state.followedJobs = new Set(state.jobs.filter(active).map(job => job.id));paint();return;}
      if(action==='refresh-readiness'){if(polling)return;const generation=epoch;polling=true;target.disabled=true;void refreshReadiness().catch(error=>{if(generation===epoch&&error.name!=='AbortError')toast(error.message);}).finally(()=>{if(generation===epoch){polling=false;target.disabled=false;}});return;}
      if(action==='apply'&&!canApplyReviewed()){paintOperation();return;}
      if (action === 'select') { state.selected = value; paint(); return; } if (action === 'mode') { state.mode = value; paint(); return; } if (action === 'source') { state.source = value; paint(); return; } if (action === 'close-package') { state.package = null; state.version = null; paint(); return; } if (action === 'close-review') { state.plan = null; paint(); return; }
      if (action === 'select-updates') {if(!canReview())return;state.selection = new Set(availableRows().map(row=>row.id)); paintSelection(); return; } if (action === 'clear-updates') { state.selection.clear(); paintSelection(); return; }
      work(async () => { if (action === 'refresh') await load(); else if (action === 'check') { state.data.check = await request('update-check', {}); state.selection.clear(); } else if (action === 'registry-detail') await packageDetail(value); else if (action === 'registry-install') await plan({ kind: 'node-registry-install', nodeId: state.package.node.id, version: state.version.version.version }); else if (action === 'core-update') await plan({ kind: 'core-update' }); else if (action === 'batch-update') {const valid=new Set(availableRows().map(row=>row.id)),names=[...state.selection].filter(id=>valid.has(id));if(names.length)await plan({ kind: 'nodes-update', names });} else if (action === 'apply') await applyReviewed(value); else if (action === 'cancel-job') { await request('cancel-job', { jobId: value }); await refreshReadiness(); } else if (action === 'restore') await plan({ kind: 'node-restore', jobId: value }); else { const kinds = { enable: 'node-enable', disable: 'node-disable', remove: 'node-remove', dependencies: 'node-dependencies', update: 'git-update' }; if (kinds[action]) await plan({ kind: kinds[action], name: value }); } },action==='check'?'checking':action==='apply'?'applying':['batch-update','core-update','update','registry-install','restore','dependencies','enable','disable','remove'].includes(action)?'preparingReview':'waiting');
    }, listener);
    if (environmentId) void work(loadEntry); else paint();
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
