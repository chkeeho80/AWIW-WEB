import { getLocale } from './i18n.js';
import { createFolderPicker } from './folder-picker.js';
import { iconPath } from './icons.js';
import { resolveTaskPolicy } from './synavique-task-policy.js';
import { inspectCommandRule } from './synavique-command-policy.js';
import { renderSynaviqueMarkdown } from './synavique-markdown.js';
import { createSynaviqueMediaPreviews } from './synavique-media-previews.js';
import { createSynaviqueAssetPicker } from './synavique-asset-picker.js';
import { createSynaviqueTopics } from './synavique-topics.js';
import { consumeHomeChatDraft, homeConversationId } from './home-dashboard-actions.js';
import { attachmentLimits, attachmentAccept, inspectAttachmentFile, readAttachmentChunk, attachmentChunkBase64, attachmentMediaURL, executionContextSummary, isRoomHistoryContinuation } from './synavique-materials-ui.js';

const API = '/api/synavique';
import { SYNAVIQUE_PROVIDERS, SYNAVIQUE_PEERS, synaviqueProviderName, synaviqueProviderMark } from './synavique-provider-ids.js';
const PROVIDERS = SYNAVIQUE_PROVIDERS;
const FOLLOWUP_MODES = ['discussion', 'review', 'mention'];
const VIEW_PREFERENCES_KEY = 'awiw.synavique.view.v1';
function readViewPreferences() {
  try {
    const value = JSON.parse(window.localStorage.getItem(VIEW_PREFERENCES_KEY) || '{}');
    return { autoScroll: value?.autoScroll !== false, review: value?.review === true, followupMode: FOLLOWUP_MODES.includes(value?.followupMode) ? value.followupMode : 'discussion',
      automaticLimit: Number.isInteger(value?.automaticLimit) && value.automaticLimit >= 1 && value.automaticLimit <= 8 ? value.automaticLimit : 1,
      target: PROVIDERS.includes(value?.target) || value?.target === 'both' ? value.target : 'both' };
  } catch { return { autoScroll: true, review: false, automaticLimit: 1, target: 'both', followupMode: 'discussion' }; }
}
const providerName = synaviqueProviderName;
const string = value => typeof value === 'string' ? value : '';
const lines = value => [...new Set(string(value).split(/\r?\n/).map(line => line.trim()).filter(Boolean))];
const folderKey = value => {
  const path = string(value).trim();
  return /^(?:[a-z]:[\\/]|\\\\|\/\/)/i.test(path)
    ? path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
    : path.length > 1 ? path.replace(/\/+$/, '') : path;
};
const tr = (en, ko) => getLocale() === 'ko' ? ko : en;
const followupLabel = mode => mode === 'review' ? tr('Cross-review', '교차 검토') : mode === 'mention' ? tr('Auto-mention', '자동 멘션') : tr('Discussion', '상호 논의');
const appApprovalValue = value => ['ask', 'read', 'actions'].includes(value) ? value : 'ask';
const appApprovalLabel = value => appApprovalValue(value) === 'actions' ? tr('Ordinary actions allowed', '일반 작업 허용') : appApprovalValue(value) === 'read' ? tr('Reading allowed', '읽기 허용') : tr('Ask every time', '매번 확인');
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
const normalizeSettings = value => ({
  projectPath: string(value?.projectPath),
  editAgent: PROVIDERS.includes(value?.editAgent) ? value.editAgent : 'auto',
  models: Object.fromEntries(PROVIDERS.map(id => [id, string(value?.models?.[id])])),
  reasoning: Object.fromEntries(PROVIDERS.map(id => [id, string(value?.reasoning?.[id])])),
  permissions: {
    mode: value?.permissions?.mode === 'work' ? 'work' : 'read', web: value?.permissions?.web !== false,
    appApproval: appApprovalValue(value?.permissions?.appApproval),
    allowedDirectories: Array.isArray(value?.permissions?.allowedDirectories) ? value.permissions.allowedDirectories.filter(item => typeof item === 'string') : [],
    commands: Array.isArray(value?.permissions?.commands) ? value.permissions.commands.filter(item => typeof item === 'string') : [],
    mcpTools: Array.isArray(value?.permissions?.mcpTools) ? value.permissions.mcpTools.filter(item => typeof item === 'string') : [],
  },
  commands: Object.fromEntries(PROVIDERS.map(id => [id, string(value?.commands?.[id])])),
});

function node(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}
function setText(element, text) { if (element.textContent !== text) element.textContent = text; }
function actionButton(action, text, className = '', title = '') {
  const button = node('button', `synavique-button ${className}`.trim(), text);
  button.type = 'button'; button.dataset.synAction = action;
  if (title) button.title = title;
  return button;
}
function field(label, input) {
  const wrapper = node('label', 'synavique-field');
  wrapper.append(node('span', '', label), input);
  return wrapper;
}
function input(type, name, placeholder = '') {
  const element = node('input'); element.type = type; element.name = name;
  element.autocomplete = 'off'; element.placeholder = placeholder;
  return element;
}
function area(name, rows, placeholder = '') {
  const element = node('textarea'); element.name = name; element.rows = rows;
  element.placeholder = placeholder; element.spellcheck = false;
  return element;
}
const dateFormatters = new Map(), numberFormatters = new Map();
function formatNumber(value, decimals = null) {
  const locale = getLocale() === 'ko' ? 'ko-KR' : 'en-US', key = locale + ':' + decimals;
  if (!numberFormatters.has(key)) numberFormatters.set(key, new Intl.NumberFormat(locale, decimals === null ? {} : { maximumFractionDigits: decimals }));
  return numberFormatters.get(key).format(value);
}
function formatDate(value, timeOnly = false) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  const locale = getLocale() === 'ko' ? 'ko-KR' : 'en-US', key = locale + ':' + timeOnly;
  if (!dateFormatters.has(key)) dateFormatters.set(key, new Intl.DateTimeFormat(locale, timeOnly
    ? { hour: '2-digit', minute: '2-digit' } : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }));
  return dateFormatters.get(key).format(date);
}
function roomDate(value) {
  const date = new Date(value), age = Date.now() - date.getTime();
  if (!Number.isFinite(age)) return '';
  if (age >= 0 && age < 60000) return tr('Just now', '방금');
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(date); day.setHours(0, 0, 0, 0);
  const days = Math.round((today.getTime() - day.getTime()) / 86400000);
  if (days === 0) return tr('Today', '오늘');
  if (days === 1) return tr('Yesterday', '어제');
  if (days > 1 && days < 7) return tr(`${days} days ago`, `${days}일 전`);
  const locale = getLocale() === 'ko' ? 'ko-KR' : 'en-US', key = locale + ':room-date';
  if (!dateFormatters.has(key)) dateFormatters.set(key, new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }));
  return dateFormatters.get(key).format(date);
}

// The workspace controls only published CLI processes through the local backend.
// Account credentials and provider sign-in remain with the CLI.
export function createSynaviqueWorkspace({ icon, escapeHtml = escape, toast = () => {}, navigate = () => {} } = {}) {
  const preferences = readViewPreferences();
  const picker = createFolderPicker({ esc: escapeHtml, ...(icon ? { icon } : {}) });
  const assetPicker = createSynaviqueAssetPicker({ onChoose: items => stageAssetAttachments(items) });
  let topics = null;
  const drafts = new Map(), attachmentDrafts = new Map(), settingDrafts = new Map(), commandCandidateDrafts = new Map(), messageNodes = new Map(), interactionNodes = new Map();
  const draftAttachmentNodes = new Map();
  let attachmentPreview = null, attachmentPreviewOpener = null;
  let nextAttachmentId = 0, exporting = false;
  let host, root, refs = {}, lifecycle = 0, requestController, events, stream;
  const mediaPreviews = createSynaviqueMediaPreviews({ getRoot: () => root, labels: key => ({
    image: tr('Image', '이미지'), video: tr('Video', '영상'), audio: tr('Audio', '오디오'), open: tr('View larger', '크게 보기'), close: tr('Close', '닫기'),
    unavailable: tr('Preview unavailable. The original record is preserved.', '미리보기를 불러올 수 없습니다. 원본 기록은 유지됩니다.'),
  }[key]) });
  let rooms = [], selectedId = '', room = null, messages = [], running = false, health = null;
  let selectInitialRoom = true;
  let trashedRooms = [], showingTrash = false, loadingTrash = false, trashError = '', roomMutation = '', listRevision = 0, trashRevision = 0;
  let { target, review, automaticLimit, autoScroll, followupMode } = preferences;
  let titleEdit = null, titleComposing = false, titleRevision = 0;
  let settingsOpen = false, roomsOpen = false;
  let loadingRooms = false, loadingRoom = false, checkingHealth = false, sending = false, saving = false, stopping = false;
  let roomError = '', healthError = '', listError = '', activity = '', streamState = '';
  let searchQuery = '', searchResults = [], searching = false, searchError = '', searchRevision = 0, roomRevision = 0, deltaRevision = 0;
  let loginPending = null, loginPollTimer = null;
  let searchTimer, refreshTimer, fallbackTimer, highlightTimer, roomRefreshPending = false, roomRefreshAgain = false;
  let messageRenderTimer, lastStreamRender = 0, pendingFullRender = false;
  const dirtyMessageIds = new Set(), parentMessages = new Map(), detailRequests = new Map();
  let timelinePage = null, timelineAnchor = '', loadingEarlier = false, timelineRangeRevision = 0;
  let nearBottom = true, highlightId = '', composition = false, focusAfterLoad = false;
  let searchController, healthController, healthRevision = 0, healthPending = null, healthCheckedAt = 0, reconcileStreaming = false;
  let roomConfig = null, roomConfigLoading = false, roomConfigError = '', roomConfigController, roomConfigRevision = 0;
  let defaultConfig = null, defaultDraft = null, defaultDirty = false, defaultLoading = false, defaultSaving = false, defaultError = '';
  let defaultConfigController, defaultConfigRevision = 0, defaultReturnFocus = null;
  let usage = null, usageLoading = false, usageError = '', usageController, usageRevision = 0, usageTimer;
  let quickProvider = '', quickDraft = null, quickDirty = false, quickSaving = false, quickError = '', quickContext = '', quickRevision = 0, quickController;
  let commandCandidatesController, commandCandidatesRevision = 0;
  const mounted = epoch => Boolean(root && lifecycle === epoch);
  function saveViewPreferences() {
    try { window.localStorage.setItem(VIEW_PREFERENCES_KEY, JSON.stringify({ autoScroll, review, automaticLimit, target, followupMode })); } catch { /* Storage may be unavailable; the current view still works. */ }
  }
  function supportsFollowupMode(mode = followupMode) {
    const capability = (roomConfig || defaultConfig)?.automaticConversation;
    return mode === 'discussion' || capability?.version >= 3 && capability.modes?.includes(mode);
  }
  function scheduleMessageRender({ terminal = false, messageId = null } = {}) {
    if (!root) return;
    if (messageId) dirtyMessageIds.add(messageId); else pendingFullRender = true;
    const flush = () => {
      clearTimeout(messageRenderTimer); messageRenderTimer = null; lastStreamRender = Date.now();
      const ids = pendingFullRender ? null : new Set(dirtyMessageIds); pendingFullRender = false; dirtyMessageIds.clear();
      renderMessages({ dirtyIds: ids });
    };
    const remaining = 50 - (Date.now() - lastStreamRender);
    if (terminal || remaining <= 0) flush();
    else if (!messageRenderTimer) { const epoch = lifecycle; messageRenderTimer = setTimeout(() => { if (mounted(epoch)) flush(); }, remaining); }
  }
  const currentDraft = () => drafts.get(selectedId || '__new__') || '';
  const currentAttachments = () => attachmentDrafts.get(selectedId || '__new__') || [];
  const formDraft = () => settingDrafts.get(selectedId);
  const provider = id => health?.providers?.find(item => item.id === id);
  const providerReady = id => provider(id)?.installed === true && provider(id)?.authenticated === true
    && !/api|third.party|console|bedrock|vertex|foundry/i.test(string(provider(id)?.authMode));
  function effectiveTarget() {
    const mention = currentDraft().trim().match(/^@(codex|claude|grok|gemini|both|둘다|둘\s*다)\s+/i);
    return mention ? /^둘/.test(mention[1]) ? 'both' : mention[1].toLowerCase() : target;
  }
  const singleOnly = () => ['grok', 'gemini'].includes(effectiveTarget());
  const automaticEnabled = () => review && !singleOnly();
  const requiredProviders = () => effectiveTarget() === 'both' || automaticEnabled() ? SYNAVIQUE_PEERS : [effectiveTarget()];
  const isReady = () => requiredProviders().every(providerReady);
  const busy = () => sending || saving || quickSaving || Boolean(roomMutation) || Boolean(running) || Boolean(topics?.isRunning(selectedId));
  function notify(message, kind = 'success') { toast(message, { kind }); }
  async function request(path, { method = 'GET', body, signal } = {}) {
    const response = await fetch(`${API}${path}`, {
      method, credentials: 'same-origin', signal: signal || requestController?.signal,
      headers: { 'X-AWIW-Request': '1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    let data;
    try { data = await response.json(); } catch { throw new Error(tr('The local server returned an unreadable response.', '로컬 서버의 응답을 읽을 수 없습니다.')); }
    if (!response.ok) throw new Error(string(data?.error?.message) || string(data?.error) || string(data?.message) || `${tr('Request failed', '요청 실패')} (${response.status})`);
    return data;
  }
  function catalogProvider(config, id) { return config?.providers?.find(item => item.id === id); }
  const aiConfig = scope => scope === 'defaults' || scope === 'quick' && !selectedId ? defaultConfig : roomConfig;
  function aiSettings(scope) {
    const settings = normalizeSettings(scope === 'defaults' ? defaultDraft : scope === 'quick' ? room?.settings || defaultConfig?.defaults : formDraft()?.settings || room?.settings);
    if (scope === 'quick' && quickProvider && quickDraft && quickContext === (selectedId || '__defaults__')) {
      settings.models[quickProvider] = quickDraft.model; settings.reasoning[quickProvider] = quickDraft.reasoning;
    }
    return settings;
  }
  function catalogModels(item) { return Array.isArray(item?.models) ? item.models.filter(model => typeof model?.id === 'string' && model.id) : []; }
  function findModel(models, modelId) {
    if (!modelId) return undefined;
    return models.find(model => model.id === modelId)
      || models.find(model => !model.isDefault && model.resolvedModel === modelId)
      || models.find(model => model.resolvedModel === modelId);
  }
  function selectedModel(config, settings, id) {
    const item = catalogProvider(config, id), models = catalogModels(item);
    const modelId = settings.models[id] || string(item?.defaultModel);
    return findModel(models, modelId);
  }
  function selectionIssue(config, settings, baseline, id) {
    const item = catalogProvider(config, id), model = selectedModel(config, settings, id), effort = settings.reasoning[id];
    const efforts = Array.isArray(model?.reasoningEfforts) ? model.reasoningEfforts : [];
    const modelUnavailable = item?.status === 'ready' && Boolean(settings.models[id] && !model);
    const changed = settings.models[id] !== baseline.models[id] || effort !== baseline.reasoning[id];
    const nativeUnconfirmed = !settings.models[id] && !model;
    const invalid = modelUnavailable || item?.status === 'ready' && Boolean(effort && (model ? !efforts.some(value => value.id === effort) : changed));
    return { invalid, modelUnavailable, nativeUnconfirmed, changed };
  }
  function invalidSelection(scope) {
    const config = aiConfig(scope), settings = aiSettings(scope);
    const baseline = normalizeSettings(scope === 'defaults' || scope === 'quick' && !selectedId ? defaultConfig?.defaults : room?.settings);
    return PROVIDERS.some(id => { const issue = selectionIssue(config, settings, baseline, id); return issue.invalid && issue.changed; });
  }
  function selectOptions(select, choices, selected) {
    const values = [...choices];
    if (selected && !values.some(item => item.id === selected)) values.push({ id: selected, name: `${tr('Current setting', '현재 설정')}: ${selected} · ${tr('not in the current list', '현재 목록에 없음')}` });
    select.replaceChildren(...values.map(item => { const option = node('option', '', item.name); option.value = item.id; return option; }));
    select.value = selected;
  }
  function buildAiCard(scope, id) {
    const card = node('section', 'synavique-ai-card'), heading = node('div', 'synavique-ai-card-heading');
    const source = node('p', 'synavique-catalog-source'); source.setAttribute('role', 'status');
    const retry = actionButton(scope === 'defaults' ? 'refresh-default-config' : scope === 'quick' ? 'refresh-quick-config' : 'refresh-room-config', tr('Refresh list', '목록 새로고침'), 'synavique-catalog-retry');
    heading.append(node('h3', '', providerName(id)), retry); card.append(heading, source);
    const prefix = scope === 'defaults' ? 'default-' : scope === 'quick' ? 'quick-' : '';
    const model = node('select'); model.name = `${prefix}model-${id}`;
    const effort = node('select'); effort.name = `${prefix}reasoning-${id}`;
    const description = node('p', 'synavique-field-help');
    const validation = node('p', 'synavique-selection-error'); validation.setAttribute('role', 'alert');
    card.append(field(tr('Model', '모델'), model), description, field(tr('Reasoning effort', '추론 단계'), effort), validation);
    return { card, source, retry, model, effort, description, validation };
  }
  function renderAiControls(scope) {
    const controls = scope === 'defaults' ? refs.defaultAi : scope === 'quick' ? refs.quickAi : refs.roomAi;
    if (!controls) return;
    const config = aiConfig(scope);
    const globalScope = scope === 'defaults' || scope === 'quick' && !selectedId;
    const loading = globalScope ? defaultLoading : roomConfigLoading;
    const error = globalScope ? defaultError : roomConfigError;
    const settings = aiSettings(scope), baseline = normalizeSettings(globalScope ? defaultConfig?.defaults : room?.settings);
    for (const id of PROVIDERS) {
      const ui = controls[id], item = catalogProvider(config, id), models = catalogModels(item);
      const ready = item?.status === 'ready' && !error, currentModel = selectedModel(config, settings, id);
      const nativeId = string(item?.defaultModel);
      const nativeName = findModel(models, nativeId)?.name || nativeId;
      selectOptions(ui.model, [{ id: '', name: `${tr('Follow CLI settings', 'CLI 설정 따름')}${nativeName ? ` · ${nativeName}` : ` · ${tr('model name unconfirmed', '모델명 미확인')}`}` },
        ...models.map(model => ({ id: model.id, name: string(model.name) || model.id }))], settings.models[id]);
      ui.model.disabled = loading || !ready;
      const efforts = Array.isArray(currentModel?.reasoningEfforts) ? currentModel.reasoningEfforts.filter(value => typeof value?.id === 'string' && value.id) : [];
      // A model's recommended effort is not the user's current CLI setting.
      // Only native configuration can name what the CLI-default option means.
      const defaultEffort = !settings.models[id] || nativeId && (currentModel?.id === nativeId || currentModel?.resolvedModel === nativeId)
        ? string(item?.defaultReasoningEffort) : '';
      const defaultEffortName = efforts.find(value => value.id === defaultEffort)?.name || defaultEffort;
      const effortChoices = [{ id: '', name: `${tr('Follow CLI settings', 'CLI 설정 따름')}${defaultEffortName ? ` · ${defaultEffortName}` : ''}` },
        ...efforts.map(value => ({ id: value.id, name: string(value.name) || value.id }))];
      if (!currentModel && settings.reasoning[id]) effortChoices.push({ id: settings.reasoning[id], name: `${tr('Current setting', '현재 설정')}: ${settings.reasoning[id]} · ${tr('support not yet checked', '지원 확인 전')}` });
      selectOptions(ui.effort, effortChoices, settings.reasoning[id]);
      // An unconfirmed native model is not proof that a saved effort is invalid.
      // Keep the saved value and let the user explicitly return to CLI settings.
      ui.effort.disabled = loading || !ready;
      ui.source.textContent = loading ? tr('Reading the CLI model list…', 'CLI 모델 목록을 확인하고 있습니다…')
        : error || (!ready ? string(item?.message) || tr('Could not read this CLI’s model list. Current settings are kept.', 'CLI 모델 목록을 읽지 못했습니다. 현재 설정은 유지합니다.')
          : [`${providerName(id)} CLI`, formatDate(config.checkedAt)].filter(Boolean).join(' · '));
      ui.source.classList.toggle('is-error', Boolean(error || !ready && !loading)); ui.retry.disabled = loading;
      ui.description.textContent = string(currentModel?.description) || (!ready ? tr('Retry the list after checking the saved CLI path.', '저장된 CLI 경로를 확인한 뒤 목록을 다시 불러오세요.')
        : settings.models[id] && !currentModel ? tr('The saved model is not in this list. It will be kept until you choose another value.', '저장된 모델이 현재 목록에 없습니다. 다른 값을 선택하기 전까지 유지합니다.')
          : !currentModel ? tr('The current CLI model is unconfirmed, so reasoning support is not yet checked. Select a model or explicitly follow CLI settings.', '현재 CLI 기본 모델을 확인하지 못해 추론 지원 여부는 확인 전입니다. 모델을 선택하거나 추론 단계를 CLI 설정 따름으로 되돌릴 수 있습니다.') : '');
      const issue = selectionIssue(config, settings, baseline, id);
      ui.validation.hidden = !issue.invalid || issue.modelUnavailable && !issue.changed;
      ui.validation.textContent = issue.nativeUnconfirmed && issue.invalid
        ? tr('Reasoning support cannot be confirmed for the current CLI model. Select a model or explicitly follow CLI settings for reasoning.', '현재 CLI 모델의 추론 지원을 확인하지 못했습니다. 모델을 선택하거나 추론 단계를 CLI 설정 따름으로 직접 되돌리세요.')
        : issue.modelUnavailable && issue.changed
        ? tr('The newly selected model is no longer in the CLI list. Choose an available model or explicitly follow CLI settings.', '새로 선택한 모델이 CLI 목록에서 사라졌습니다. 사용 가능한 모델 또는 CLI 설정 따름을 직접 선택하세요.')
        : issue.invalid ? (issue.changed
        ? tr('This model does not list the selected reasoning effort. Choose a supported effort or explicitly follow CLI settings.', '이 모델은 현재 추론 단계를 지원 목록에 표시하지 않습니다. 지원 단계 또는 CLI 설정 따름을 직접 선택하세요.')
        : tr('The saved reasoning effort is no longer listed. It is preserved; choose a supported effort when you change this model.', '저장된 추론 단계가 현재 목록에 없습니다. 기존 값은 유지하며, 모델을 바꿀 때 지원 단계를 선택하세요.')) : '';
    }
  }
  async function loadRoomConfig({ refresh = false } = {}) {
    if (!root || !selectedId) return;
    roomConfigController?.abort(); const controller = roomConfigController = new AbortController();
    const id = selectedId, epoch = lifecycle, revision = ++roomConfigRevision;
    const current = () => mounted(epoch) && selectedId === id && revision === roomConfigRevision;
    roomConfigLoading = true; roomConfigError = ''; renderAiControls('room'); renderComposer();
    try {
      const data = await request(`/config?roomId=${encodeURIComponent(id)}${refresh ? '&refresh=1' : ''}`, { signal: controller.signal });
      if (current()) roomConfig = data;
    } catch (error) { if (current() && error.name !== 'AbortError') roomConfigError = error.message; }
    finally { if (current()) { roomConfigLoading = false; renderAiControls('room'); renderComposer(); } }
  }
  function renderDefaults() {
    if (!refs.defaultsForm) return;
    renderAiControls('defaults');
    const settings = normalizeSettings(defaultDraft);
    refs.defaultsForm.elements.namedItem('default-appApproval').value = settings.permissions.appApproval;
    for (const id of PROVIDERS) {
      const control = refs.defaultsForm.elements.namedItem(`default-command-${id}`);
      if (document.activeElement !== control) control.value = settings.commands[id];
    }
    refs.defaultFields.disabled = !defaultConfig?.defaults || defaultLoading || defaultSaving || quickSaving || quickDirty;
    refs.defaultSave.disabled = !defaultConfig?.defaults || !defaultDirty || defaultLoading || defaultSaving || quickSaving || quickDirty || invalidSelection('defaults');
    refs.defaultSave.textContent = defaultSaving ? tr('Saving…', '저장 중…') : tr('Save defaults', '기본값 저장');
    refs.defaultStatus.textContent = defaultError || (defaultSaving ? tr('Saving defaults…', '기본값을 저장하고 있습니다…')
      : defaultDirty ? tr('Unsaved changes · applies to new conversations after saving.', '저장하지 않은 변경 사항 · 저장 후 새 대화에 적용합니다.') : '');
    refs.defaultStatus.classList.toggle('is-error', Boolean(defaultError));
    refs.defaultRefresh.disabled = defaultLoading || defaultSaving;
    renderQuick();
  }
  function captureDefaults() {
    if (!defaultConfig?.defaults || defaultSaving) return;
    const form = refs.defaultsForm, value = name => string(form.elements.namedItem(name)?.value);
    const previous = normalizeSettings(defaultDraft);
    defaultDraft = { ...previous,
      models: Object.fromEntries(PROVIDERS.map(id => [id, value('default-model-' + id)])),
      reasoning: Object.fromEntries(PROVIDERS.map(id => [id, value('default-reasoning-' + id)])),
      commands: Object.fromEntries(PROVIDERS.map(id => [id, value('default-command-' + id).trim()])),
      permissions: { ...previous.permissions, appApproval: appApprovalValue(value('default-appApproval')) } };
    defaultDirty = true; defaultError = ''; renderDefaults();
  }
  async function loadDefaultConfig({ refresh = false } = {}) {
    if (!root) return;
    defaultConfigController?.abort(); const controller = defaultConfigController = new AbortController();
    const epoch = lifecycle, revision = ++defaultConfigRevision;
    const current = () => mounted(epoch) && revision === defaultConfigRevision;
    defaultLoading = true; defaultError = ''; renderDefaults();
    try {
      const data = await request(`/config${refresh ? '?refresh=1' : ''}`, { signal: controller.signal });
      if (current()) { defaultConfig = data; if (!defaultDirty || !defaultDraft) defaultDraft = normalizeSettings(data.defaults); }
    } catch (error) { if (current() && error.name !== 'AbortError') defaultError = error.message; }
    finally { if (current()) { defaultLoading = false; renderDefaults(); } }
  }
  function openDefaults() {
    if (!refs.defaultsDialog) return;
    defaultReturnFocus = document.activeElement; refs.defaultsDialog.hidden = false;
    if (!refs.defaultsDialog.open) { if (typeof refs.defaultsDialog.showModal === 'function') refs.defaultsDialog.showModal(); else refs.defaultsDialog.setAttribute('open', ''); }
    refs.defaultHeading.focus(); void loadDefaultConfig();
  }
  function closeDefaults() {
    if (refs.defaultsDialog?.open && typeof refs.defaultsDialog.close === 'function') refs.defaultsDialog.close();
    refs.defaultsDialog?.removeAttribute('open'); if (refs.defaultsDialog) refs.defaultsDialog.hidden = true;
    if (defaultReturnFocus?.isConnected) defaultReturnFocus.focus();
  }
  async function saveDefaults() {
    if (!defaultDirty || !defaultConfig?.defaults || defaultSaving || defaultLoading || quickSaving || quickDirty || invalidSelection('defaults')) return;
    const epoch = lifecycle, settings = normalizeSettings(defaultDraft);
    defaultSaving = true; defaultError = ''; renderDefaults();
    try {
      const changedApproval = settings.permissions.appApproval !== normalizeSettings(defaultConfig.defaults).permissions.appApproval;
      const data = await request('/defaults', { method: 'PUT', body: { settings: { models: settings.models, reasoning: settings.reasoning, commands: settings.commands,
        ...(changedApproval ? { permissions: { appApproval: settings.permissions.appApproval } } : {}) } } });
      if (!mounted(epoch)) return;
      defaultConfig = { ...defaultConfig, defaults: data.defaults }; defaultDraft = normalizeSettings(data.defaults); defaultDirty = false;
      notify(tr('AI defaults saved for new conversations.', '새 대화에 사용할 AI 기본값을 저장했습니다.'));
      await loadDefaultConfig({ refresh: true });
    } catch (error) { if (mounted(epoch) && error.name !== 'AbortError') defaultError = error.message; }
    finally { if (mounted(epoch)) { defaultSaving = false; renderDefaults(); } }
  }
  function quickConflict() { return selectedId ? formDraft()?.dirty === true : defaultDirty; }
  function quickSummary(id) {
    const config = selectedId ? roomConfig : defaultConfig, settings = normalizeSettings(room?.settings || defaultConfig?.defaults);
    const item = catalogProvider(config, id), model = selectedModel(config, settings, id);
    const modelName = settings.models[id] ? string(model?.name) || settings.models[id]
      : string(item?.defaultModel) ? string(model?.name) || item.defaultModel : tr('Follow CLI settings', 'CLI 설정 따름');
    const nativeEffort = !settings.models[id] || string(item?.defaultModel) && (model?.id === item.defaultModel || model?.resolvedModel === item.defaultModel) ? string(item?.defaultReasoningEffort) : '';
    const effortId = settings.reasoning[id] || nativeEffort;
    const effortName = model?.reasoningEfforts?.find(value => value.id === effortId)?.name || effortId || tr('CLI settings', 'CLI 설정');
    return `${providerName(id)} · ${modelName} · ${effortName}`;
  }
  function renderQuick() {
    if (!refs.quickPanel) return;
    renderInspector();
    for (const id of PROVIDERS) {
      const button = refs.quickButtons[id], summary = quickSummary(id);
      button.textContent = summary.slice(providerName(id).length + 3);
      button.title = summary;
      button.setAttribute('aria-label', `${tr('Change model and reasoning', '모델·추론 변경')}: ${summary}`);
      button.setAttribute('aria-expanded', String(quickProvider === id));
      button.disabled = busy() || defaultSaving;
    }
    refs.quickScope.textContent = selectedId ? tr('Models for this conversation', '이 대화의 모델·추론') : tr('AI defaults for new conversations', '새 대화의 기본 모델·추론');
    refs.quickPanel.hidden = !quickProvider;
    if (!quickProvider) return;
    const settings = normalizeSettings(room?.settings || defaultConfig?.defaults);
    if (!quickDirty && !quickSaving) quickDraft = { model: settings.models[quickProvider], reasoning: settings.reasoning[quickProvider] };
    const scopeData = selectedId ? Boolean(room) : Boolean(defaultConfig?.defaults), loading = selectedId ? roomConfigLoading : defaultLoading;
    for (const id of PROVIDERS) refs.quickAi[id].card.hidden = id !== quickProvider;
    renderAiControls('quick');
    refs.quickHeading.textContent = `${providerName(quickProvider)} · ${selectedId ? tr('this conversation', '이 대화') : tr('new conversation defaults', '새 대화 기본값')}`;
    const conflict = quickConflict();
    refs.quickFields.disabled = quickSaving || !scopeData || conflict;
    refs.quickSave.disabled = quickSaving || !quickDirty || !scopeData || loading || Boolean(roomMutation) || Boolean(running) || conflict || invalidSelection('quick');
    refs.quickSave.textContent = quickSaving ? tr('Applying…', '적용 중…') : tr('Apply model settings', '모델 설정 적용');
    refs.quickCancel.disabled = quickSaving;
    refs.quickStatus.textContent = conflict ? tr('Save or discard the other settings changes first.', '다른 설정의 변경 사항을 먼저 저장하거나 되돌리세요.')
      : quickError || (quickSaving ? tr('Saving the selected model and reasoning effort…', '선택한 모델과 추론 단계를 저장하고 있습니다…')
        : quickDirty ? tr('Not applied yet. Apply or cancel before sending.', '아직 적용하지 않았습니다. 적용하거나 취소한 뒤 메시지를 보내세요.')
          : selectedId ? tr('Applies to this conversation. Messages, notes, and tool permissions are kept.', '이 대화에 적용합니다. 메시지·메모·도구 권한은 유지합니다.')
            : tr('Applies to new conversations you create after saving.', '저장 후 새로 만드는 대화에 적용합니다.'));
    refs.quickStatus.classList.toggle('is-error', Boolean(quickError || conflict));
  }
  function openQuick(id) {
    if (!PROVIDERS.includes(id) || busy() || defaultSaving) return;
    if (quickConflict()) {
      if (selectedId) { setError(tr('Save or discard conversation settings before changing models here.', '이곳에서 모델을 바꾸기 전에 대화 설정의 변경 사항을 저장하거나 되돌리세요.')); settingsOpen = true; updateLayout(); refs.settingsSave.focus(); }
      else { openDefaults(); refs.defaultStatus.textContent = tr('Save or discard these changes before using the quick model picker.', '빠른 모델 선택을 사용하기 전에 변경 사항을 저장하거나 되돌리세요.'); }
      return;
    }
    if (quickDirty && quickProvider) { quickError = tr('Apply or cancel the pending model change first.', '진행 중인 모델 변경을 적용하거나 취소하세요.'); renderQuick(); return; }
    quickProvider = id; quickContext = selectedId || '__defaults__'; quickDraft = null; quickDirty = false; quickError = ''; quickRevision++;
    renderComposer(); refs.quickHeading.focus();
    if (!selectedId && !defaultConfig) void loadDefaultConfig();
    else if (selectedId && !roomConfig && !roomConfigLoading) void loadRoomConfig();
  }
  function closeQuick({ force = false, focus = true } = {}) {
    if (quickSaving && !force) return;
    const previous = quickProvider;
    quickController?.abort(); quickRevision++; quickProvider = ''; quickDraft = null; quickDirty = false; quickSaving = false; quickError = ''; quickContext = '';
    if (root) { renderComposer(); if (focus) refs.quickButtons?.[previous]?.focus(); }
  }
  function captureQuick() {
    if (!quickProvider || quickSaving || quickConflict()) return;
    const id = quickProvider, settings = normalizeSettings(room?.settings || defaultConfig?.defaults);
    quickDraft = { model: refs.quickAi[id].model.value, reasoning: refs.quickAi[id].effort.value };
    quickDirty = quickDraft.model !== settings.models[id] || quickDraft.reasoning !== settings.reasoning[id]; quickError = ''; renderComposer();
  }
  async function saveQuick() {
    if (!quickProvider || !quickDraft || !quickDirty || quickSaving || roomMutation || running || quickConflict() || invalidSelection('quick')) return;
    const epoch = lifecycle, context = selectedId || '__defaults__', id = quickProvider, revision = ++quickRevision;
    const current = () => mounted(epoch) && context === (selectedId || '__defaults__') && id === quickProvider && revision === quickRevision;
    const controller = quickController = new AbortController(); quickSaving = true; quickError = ''; renderComposer();
    refs.settingsFields.disabled = true; renderDefaults(); renderRooms();
    try {
      const data = await request(selectedId ? `/rooms/${encodeURIComponent(selectedId)}` : '/defaults', { method: 'PUT',
        body: { settings: { models: { [id]: quickDraft.model }, reasoning: { [id]: quickDraft.reasoning } } }, signal: controller.signal });
      if (!current()) return;
      if (selectedId) {
        room = data.room; const index = rooms.findIndex(item => item.id === selectedId); if (index >= 0) rooms[index] = { ...rooms[index], ...room };
      } else { defaultConfig = { ...defaultConfig, defaults: data.defaults }; defaultDraft = normalizeSettings(data.defaults); defaultDirty = false; }
      closeQuick({ force: true }); loadSettingsForm(); renderDefaults(); renderRooms();
      notify(tr('Model and reasoning settings applied.', '모델·추론 설정을 적용했습니다.'));
    } catch (error) { if (current() && error.name !== 'AbortError') quickError = error.message; }
    finally { if (current()) { quickSaving = false; refs.settingsFields.disabled = !room || saving; renderComposer(); renderDefaults(); renderRooms(); } }
  }
  function updateLayout() {
    if (!root) return;
    root.classList.toggle('synavique-settings-open', settingsOpen);
    root.classList.toggle('synavique-rooms-open', roomsOpen);
    refs.settings.hidden = !settingsOpen;
    if (settingsOpen && !refs.settings.open) refs.settings.showModal();
    else if (!settingsOpen && refs.settings.open) refs.settings.close();
    if(refs.inspector)refs.inspector.hidden=false;
    refs.settingsToggle.setAttribute('aria-expanded', String(settingsOpen));
    refs.roomToggle.setAttribute('aria-expanded', String(roomsOpen));
  }
  function controlIcon(button, name, label) {
    let image = button.querySelector('img');
    if (!image) { image = node('img', 'icon'); image.alt = ''; image.width = 16; image.height = 16; button.replaceChildren(image); }
    image.src = iconPath(name); button.classList.add('synavique-control-icon');
    button.setAttribute('aria-label', label); button.title = label;
  }
  function renderInspector() {
    if (!refs.inspectorFields || !refs.settingsForm) return;
    const draft = formDraft(), settings = normalizeSettings(draft?.settings || room?.settings || defaultConfig?.defaults);
    const roomChanged = refs.inspectorFields.dataset.roomId !== (selectedId || '');
    refs.inspectorFields.dataset.roomId = selectedId || '';
    // Stable controls retain focus and the caret while SSE/usage updates arrive.
    for (const [control, value] of [[refs.inspectorProject, settings.projectPath], [refs.inspectorNote, draft?.note ?? string(room?.note)]]) {
      if ((roomChanged || control !== document.activeElement) && control.value !== value) control.value = value;
    }
    refs.inspectorProject.title = settings.projectPath;
    refs.inspectorMode.checked = settings.permissions.mode === 'work'; refs.inspectorWeb.checked = settings.permissions.web;
    for (const control of refs.inspectorFields.querySelectorAll('[name="inspector-appApproval"]')) control.checked = control.value === settings.permissions.appApproval;
    refs.inspectorFields.disabled = !room || busy() || quickDirty || Boolean(roomMutation);
    refs.inspectorSave.disabled = !room || loadingRoom || busy() || refs.settingsSave.disabled;
    refs.inspectorSave.textContent = saving ? tr('Saving…', '저장 중…') : tr('Save', '저장');
    refs.inspectorStatus.textContent = draft?.dirty ? tr('Unsaved changes', '저장하지 않은 변경') : '';
    refs.inspectorDefaults.hidden = Boolean(room);
  }
  function captureInspector() {
    if (!room || busy() || quickDirty) return;
    const form = refs.settingsForm;
    form.elements.namedItem('projectPath').value = refs.inspectorProject.value;
    form.elements.namedItem('note').value = refs.inspectorNote.value;
    form.elements.namedItem('mode').value = refs.inspectorMode.checked ? 'work' : 'read';
    form.elements.namedItem('web').checked = refs.inspectorWeb.checked;
    form.elements.namedItem('appApproval').value = refs.inspectorFields.querySelector('[name="inspector-appApproval"]:checked')?.value || 'ask';
    captureSettings();
  }
  function setError(message) { roomError = string(message); renderNotice(); }
  function renderNotice() {
    if (!refs.notice) return;
    refs.notice.hidden = !roomError;
    refs.noticeText.textContent = roomError;
  }
  function authState(item) {
    if (item?.installed !== true) return 'unknown';
    const mode = string(item.authMode);
    if (/api|third.party|console|bedrock|vertex|foundry/i.test(mode)) return 'subscription-required';
    if (item.authenticated === true) return 'signed-in';
    return item.authenticated === false && mode && !/unknown|unavailable|error/i.test(mode) ? 'signed-out' : 'unknown';
  }
  function statusText(item) {
    const state = authState(item);
    if (state === 'signed-in') return tr('Signed in', '로그인');
    if (state === 'subscription-required') return tr('Subscription sign-in needed', '구독 로그인 필요');
    if (state === 'signed-out') return tr('Signed out', '미로그인');
    return tr('Unconfirmed', '미확인');
  }
  function usageRows(id) {
    const details = node('div', 'synavique-quota'), current = usage?.providers?.find(item => item.provider === id);
    details.title = tr('Account-wide subscription limits, including use outside SYNAVIQUE.', '시나비크 밖에서 사용한 양도 포함하는 계정 전체 구독 한도입니다.');
    if (current?.checkedAt) details.title += `\n${tr('Checked', '확인')}: ${formatDate(current.checkedAt)}`;
    details.setAttribute('aria-busy', String(usageLoading));
    const windows = current?.status === 'ready' && Array.isArray(current.windows) ? current.windows : [];
    const percent = value => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : null;
    let shown = 0;
    for (const window of windows) {
      const used = percent(window.usedPercent), reported = percent(window.remainingPercent);
      const remaining = reported ?? (used === null ? null : 100 - used);
      if (remaining === null) continue;
      shown++;
      const row = node('div', 'synavique-quota-row'); row.dataset.windowId = string(window.id);
      row.dataset.level = remaining <= 0 ? 'exhausted' : remaining <= 10 ? 'critical' : remaining <= 25 ? 'warning' : 'available';
      const minutes = typeof window.windowMinutes === 'number' ? window.windowMinutes : null;
      const period = minutes === 10080 ? tr('Weekly', '주간') : minutes && minutes % 1440 === 0 ? tr(`${minutes / 1440} days`, `${minutes / 1440}일`)
        : minutes && minutes % 60 === 0 ? tr(`${minutes / 60} hours`, `${minutes / 60}시간`) : '';
      const duplicates = minutes !== null && windows.filter(value => value.windowMinutes === minutes).length > 1;
      const label = period ? `${period}${duplicates ? ` · ${string(window.label) || string(window.id)}` : ''}` : string(window.label) || string(window.id) || tr('Plan limit', '사용 한도');
      const line = node('div', 'synavique-quota-line'), caption = node('div', 'synavique-quota-caption');
      const number = new Intl.NumberFormat(getLocale() === 'ko' ? 'ko-KR' : 'en-US', { maximumFractionDigits: 1 }).format(remaining);
      line.append(node('span', 'synavique-quota-period', label), caption);
      caption.append(node('span', 'synavique-quota-remaining', `${number}% ${tr('remaining', '남음')}`));
      const meter = node('div', 'synavique-quota-meter'); meter.setAttribute('role', 'progressbar');
      meter.setAttribute('aria-label', `${providerName(id)} · ${label} · ${tr('remaining usage', '남은 사용량')}`);
      meter.setAttribute('aria-valuemin', '0'); meter.setAttribute('aria-valuemax', '100'); meter.setAttribute('aria-valuenow', String(remaining));
      const reset = typeof window.resetsAt === 'number' && window.resetsAt < 1e12 ? window.resetsAt * 1000 : window.resetsAt;
      const resetText = window.resetsAt == null ? '' : formatDate(reset);
      meter.setAttribute('aria-valuetext', `${number}% ${tr('remaining', '남음')}${resetText ? ` · ${tr('resets', '초기화')} ${resetText}` : ''}`);
      row.title = `${label}${resetText ? ` · ${tr('Resets', '초기화')}: ${resetText}` : ''}`;
      const fill = node('span'); fill.style.width = `${remaining}%`; meter.append(fill); row.append(line, meter); details.append(row);
      if (resetText) caption.append(node('small', 'synavique-quota-reset', `${tr('Resets', '초기화')} ${resetText}`));
    }
    if (!shown) {
      const cliUsage = !usageLoading && current?.reason === 'interactive_only';
      const note = node('p', 'synavique-quota-unavailable', usageLoading ? tr('Checking usage…', '사용량 확인 중…') : cliUsage ? tr('Check /usage in CLI', 'CLI에서 /usage 확인 권장') : tr('Usage unavailable', '사용량 확인 불가'));
      if (cliUsage) note.append(node('span', 'synavique-quota-explanation', tr('Official usage export unavailable', '공식 자동 사용량 조회 미지원')));
      note.title = usageError || string(current?.message); details.append(note);
    }
    return details;
  }
  function renderHealth() {
    if (!refs.health) return;
    const focusedModel = PROVIDERS.find(id => document.activeElement === refs.quickButtons?.[id]);
    refs.health.replaceChildren();
    for (const id of PROVIDERS) {
      const item = provider(id), card = node('div', 'synavique-provider');
      card.dataset.provider = id;
      card.classList.toggle('is-ready', providerReady(id));
      card.classList.toggle('is-authenticated', authState(item) === 'signed-in');
      card.classList.toggle('is-signed-out', ['signed-out', 'subscription-required'].includes(authState(item)));
      const indicator = node('span', 'synavique-status-dot'); indicator.setAttribute('aria-hidden', 'true');
      const top = node('div', 'synavique-provider-top synavique-participant-top'), login = node('span', 'synavique-login-state', statusText(item));
      const checking = node('span', 'synavique-provider-checking', tr('Checking…', '확인 중…'));
      checking.classList.toggle('is-checking', usageLoading);
      checking.setAttribute('aria-hidden', String(!usageLoading));
      checking.title = tr('Checking usage…', '사용량 확인 중…');
      const mark = node('span', 'synavique-participant-mark', synaviqueProviderMark(id)); mark.setAttribute('aria-hidden', 'true');
      const identity = node('div', 'synavique-participant-identity');
      identity.append(node('strong', '', providerName(id)), node('small', 'synavique-cli-version', [item?.plan || (item?.version ? `CLI ${item.version}` : tr('CLI not detected', 'CLI 미확인')), statusText(item)].join(' · ')));
      const state = node('span', 'synavique-participant-state'); state.hidden = true;
      top.append(mark, identity, state, checking, indicator, login);
      const signedOut = ['signed-out', 'subscription-required'].includes(authState(item));
      if (signedOut || loginPending === id) {
        const signIn = actionButton('cli-login', tr('Sign in', '로그인'), 'synavique-cli-login', tr('Open the official CLI account sign-in window', '공식 CLI 계정 로그인 창 열기'));
        signIn.dataset.provider = id; signIn.disabled = busy() || loginPending === id || !item?.installed;
        if (loginPending === id) signIn.textContent = tr('Signing in…', '로그인 중…');
        top.append(signIn);
      } else {
        const connected = node('span', 'synavique-cli-connection', authState(item) === 'signed-in' ? tr('Connected', '연결됨') : tr('Unconfirmed', '미확인'));
        connected.dataset.state = authState(item); top.append(connected);
      }
      const model = refs.quickButtons[id]; model.classList.add('synavique-participant-model');
      const modelLine = node('div', 'synavique-participant-model-line'); modelLine.append(node('span', 'synavique-participant-model-label', tr('Model · reasoning', '모델·추론')), model);
      card.append(top, modelLine, usageRows(id));
      card.title = [string(item?.commandPath), string(item?.version) ? `${tr('CLI version', 'CLI 버전')}: ${item.version}` : '', string(item?.authMode) ? `${tr('Authentication', '인증')}: ${item.authMode}` : '', string(item?.message)].filter(Boolean).join('\n');
      refs.health.append(card);
    }
    refs.refreshHealth.disabled = checkingHealth || usageLoading;
    refs.healthMessage.textContent = healthError || tr('Uses your installed, signed-in CLI. Provider accounts stay in the CLI.', '설치하고 로그인한 CLI를 사용합니다. AI 서비스 계정은 각 CLI에서 관리합니다.');
    refs.healthMessage.classList.toggle('is-error', Boolean(healthError));
    renderComposer();
    if (focusedModel && !refs.quickButtons[focusedModel].disabled) refs.quickButtons[focusedModel].focus({ preventScroll: true });
  }
  function renderRooms() {
    if (!refs.roomList) return;
    refs.roomList.replaceChildren();
    refs.newRoom.disabled = sending || saving || quickSaving || loadingRooms || Boolean(roomMutation);
    refs.trashToggle.disabled = Boolean(roomMutation);
    refs.trashToggle.setAttribute('aria-pressed', String(showingTrash));
    refs.trashLabel.textContent = showingTrash ? tr('Back to conversations', '대화 목록으로') : tr('Trash', '휴지통');
    refs.trashIcon.src = iconPath(showingTrash ? 'chevron-left' : 'trash-2');
    refs.trashToggle.title = showingTrash ? tr('Show conversations', '대화 목록 보기') : tr('Restore deleted conversations', '삭제한 대화 복구');
    refs.search.disabled = showingTrash || Boolean(roomMutation);
    const queryActive = !showingTrash && Boolean(searchQuery.trim());
    refs.roomList.setAttribute('aria-label', showingTrash ? tr('Deleted conversations', '삭제한 대화') : tr(queryActive ? 'Search results' : 'Conversations', queryActive ? '검색 결과' : '대화 목록'));
    refs.roomCount.textContent = showingTrash ? `${tr('Trash', '휴지통')} ${trashedRooms.length}` : queryActive ? tr('Search results', '검색 결과') : `${tr('Conversations', '대화')} ${rooms.length}`;
    if (showingTrash ? loadingTrash : loadingRooms || queryActive && searching) {
      const status = node('p', 'synavique-list-note', tr('Loading…', '불러오는 중…')); status.setAttribute('role', 'status'); refs.roomList.append(status); return;
    }
    const errorText = showingTrash ? trashError : queryActive ? searchError || listError : listError;
    if (errorText) {
      const error = node('p', 'synavique-list-note is-error', errorText);
      error.setAttribute('role', 'alert'); refs.roomList.append(error, actionButton(showingTrash ? 'reload-trash' : queryActive ? 'search-again' : 'reload-rooms', tr('Retry', '다시 시도'))); return;
    }
    const rows = showingTrash ? trashedRooms : queryActive ? searchResults : [...rooms].sort((a, b) => (new Date(b.updatedAt).getTime() || 0) - (new Date(a.updatedAt).getTime() || 0));
    if (!rows.length) { refs.roomList.append(node('p', 'synavique-list-note', showingTrash ? tr('No deleted conversations.', '삭제한 대화가 없습니다.') : queryActive ? tr('No matching conversations.', '일치하는 대화가 없습니다.') : tr('Your conversations will appear here.', '시작한 대화가 여기에 저장됩니다.'))); return; }
    for (const item of rows) {
      const id = queryActive ? item.roomId : item.id;
      const row = node('div', 'synavique-room-row');
      row.classList.toggle('is-search-result', queryActive);
      const button = showingTrash ? node('div', 'synavique-room is-trashed') : actionButton('open-room', '', 'synavique-room'); button.dataset.roomId = id;
      if (!showingTrash) button.disabled = Boolean(roomMutation);
      if (queryActive) button.dataset.messageId = string(item.messageId);
      if (!showingTrash && selectedId === id) { button.setAttribute('aria-current', 'true'); row.classList.add('is-current'); }
      const title = queryActive ? item.roomTitle : item.title;
      const name = string(title) || tr('Untitled conversation', '제목 없는 대화');
      const preview = queryActive ? item.content : typeof item.lastMessage === 'string' ? item.lastMessage : item.lastMessage?.content;
      button.append(node('strong', '', name));
      const meta = node('span', 'synavique-room-meta');
      if (queryActive && preview) { const excerpt = node('span', 'synavique-room-preview', string(preview).replace(/\s+/g, ' ').slice(0, 160)); excerpt.title = string(preview).slice(0, 500); meta.append(excerpt); }
      if (!queryActive) {
        button.title = string(preview).slice(0, 500);
        const participants = node('span', 'synavique-room-providers');
        for (const provider of PROVIDERS.filter(value => Array.isArray(item.providerIds) && item.providerIds.includes(value))) {
          const mark = node('span', 'synavique-room-provider', synaviqueProviderMark(provider)); mark.dataset.provider = provider; mark.title = providerName(provider); mark.setAttribute('aria-label', providerName(provider)); participants.append(mark);
        }
        if (participants.childElementCount) meta.append(participants);
        if (FOLLOWUP_MODES.includes(item.lastFollowupMode)) meta.append(node('span', 'synavique-room-kind', followupLabel(item.lastFollowupMode)));
      }
      const date = showingTrash ? item.deletedAt : queryActive ? item.createdAt : item.updatedAt;
      const footer = node('span', 'synavique-room-date', queryActive ? formatDate(date) : roomDate(date)); footer.title = formatDate(date);
      if (queryActive && item.provider) footer.prepend(document.createTextNode(`${providerName(item.provider)} · `));
      meta.append(footer); button.append(meta); row.append(button);
      if (!queryActive) {
        const action = showingTrash ? 'restore-room' : 'delete-room';
        const description = `${showingTrash ? tr('Restore conversation', '대화 복구') : tr('Move conversation to trash', '대화 삭제·휴지통으로 이동')}: ${name}`;
        const control = actionButton(action, showingTrash ? '↶' : '×', 'synavique-room-action', description);
        control.dataset.roomId = id; control.setAttribute('aria-label', description);
        const active = Boolean(item.running || rooms.find(entry => entry.id === id)?.running || selectedId === id && running);
        control.disabled = Boolean(roomMutation) || sending || saving || quickSaving || !showingTrash && active;
        if (!showingTrash && active) control.title = tr('Stop the current response before deleting this conversation.', '현재 응답을 중지한 뒤 대화를 삭제하세요.');
        row.append(control);
      }
      refs.roomList.append(row);
    }
  }
  function messageStatus(item) {
    return item.status === 'streaming' ? tr('Responding…', '응답 중…') : item.status === 'cancelled' ? tr('Stopped', '중지됨') : item.status === 'error' ? tr('Failed', '오류') : '';
  }
  function reviewRound(item, byId) {
    if (item.kind !== 'review' && item.execution?.origin !== 'review') return 0;
    if (Number.isInteger(item.execution?.round) && item.execution.round > 0) return item.execution.round;
    let round = 1, current = item;
    const seen = new Set([item.id]);
    for (;;) {
      if (!current.parentId || seen.has(current.parentId)) return null;
      const parent = byId.get(current.parentId);
      if (!parent || parent.partial || parent.contextOnly) return null;
      if (parent.kind !== 'review' && parent.execution?.origin !== 'review') return round;
      seen.add(parent.id); round++; current = parent;
    }
  }
  function messageTurn(item) {
    if (item.role !== 'assistant') return null;
    const execution = item.execution, turn = execution?.turn;
    const automatic = turn?.kind === 'automatic' ? turn : execution?.followupMode === 'mention' && ['discussion', 'mention'].includes(execution?.origin)
      ? { kind: 'automatic', index: execution.round, limit: execution.limit } : null;
    if (automatic && Number.isInteger(automatic.index) && automatic.index > 0 && Number.isInteger(automatic.limit) && automatic.limit >= automatic.index && automatic.limit <= 8) {
      return { kind: 'automatic', label: tr(`Extra ${automatic.index}/${automatic.limit}`, `추가 ${automatic.index}/${automatic.limit}`),
        description: tr('Automatic reply number for this request. Initial replies do not use this limit; pass and failed automatic attempts do.', '이번 요청의 자동 추가 답변 번호입니다. 최초 답변은 한도에 포함되지 않으며 패스·실패한 자동 실행도 포함됩니다.') };
    }
    if (turn?.kind === 'initial' && turn.index === 1 || !turn && execution?.origin === 'user' && execution?.round === 0) {
      return { kind: 'initial', label: tr('Initial reply', '최초 답변'), description: turn?.initialCount === 2 ? tr('Initial requested reply; not counted against the automatic extra-reply limit. Both AIs start from the same room-history snapshot.', '직접 요청한 최초 답변이며 자동 추가 답변 한도에 포함되지 않습니다. 두 AI는 같은 시점의 방 이력으로 시작합니다.') : tr('Initial requested reply; not counted against the automatic extra-reply limit.', '직접 요청한 최초 답변이며 자동 추가 답변 한도에 포함되지 않습니다.') };
    }
    return null;
  }
  function codexHistoryDescription() {
    return tr('Codex starts a temporary native context for each reply and continues from selected SYNAVIQUE room history. No new durable Codex desktop chat is saved. About 60,000 characters of room history, your current request and the room note are supplied; an available room transcript can be read within existing permissions. Earlier native hidden reasoning, tool/session state and compaction checkpoints are not restored. Delivery does not prove reading or understanding.',
      'Codex는 답변마다 임시 네이티브 컨텍스트를 시작하고 선택된 시나비크 방 이력으로 이어갑니다. 새 Codex 데스크톱 대화는 영구 저장하지 않습니다. 방 이력 약 60,000자와 현재 요청·방 메모를 전달하며, 제공된 방 원문 경로가 있으면 기존 권한 안에서 읽을 수 있습니다. 이전 네이티브 세션의 숨은 추론·도구 상태·압축 체크포인트는 복원하지 않습니다. 전달이 실제 읽기나 이해를 증명하지는 않습니다.');
  }
  function discussionDescription(mode = followupMode) {
    if (mode === 'review') return tr('The other AI checks each requested first answer once, within the extra-reply ceiling. Review replies do not trigger another review. Initial answers, native permissions, failed attempts and subscription limits keep their existing rules.', '요청한 첫 답변을 상대 AI가 추가 답변 한도 안에서 한 번씩 검토합니다. 검토 답변으로 재검토를 시작하지 않습니다. 최초 답변·원본 권한·실패한 호출·구독 한도에는 기존 규칙을 적용합니다.');
    if (mode === 'mention') return tr('Only an explicit peer @mention starts another reply, within the extra-reply ceiling. Replies without a peer mention do not return automatically. Pass, failed calls and native permissions keep their existing rules.', '상대 AI를 직접 @멘션한 경우에만 추가 답변 한도 안에서 이어갑니다. 상대 멘션이 없는 답변은 자동으로 되돌려 보내지 않습니다. 패스·실패한 호출·원본 권한에는 기존 규칙을 적용합니다.');
    return tr('This is a maximum, not a number to fill. After the requested initial answers, the AIs can ask each other concrete questions with @mentions, check evidence, and return useful answers within the extra-reply limit. With nothing to add they return [pass]. Project file edits allowed applies to initial and automatic replies alike; an AI follows your request and its native tool policy. Both initial replies start together from the same history snapshot. Later automatic replies follow completed peer answers without a fixed AI priority. Read-only rooms stay read-only. One extra reply does not guarantee both sides a check. Every automatic start, including a pass or failed attempt, uses the allowance. Both CLI plan limits apply.',
      '횟수를 채우는 방식이 아니라 추가 답변의 상한입니다. 요청한 첫 답변 뒤 AI가 @멘션으로 구체적인 확인을 요청하고 근거·결과를 주고받습니다. 더할 내용이 없으면 [pass]로 끝냅니다. 프로젝트 파일 수정 허용은 최초·자동 후속 답변에 동일하게 적용하며, 실제 수정은 사용자 요청과 원본 CLI 도구 정책을 따릅니다. 두 AI의 최초 답변은 같은 시점의 이력으로 동시에 시작합니다. 이후에는 고정 AI 순서 없이 완료된 상대 답변을 따라 추가 논의를 이어가며, 읽기 전용 방은 계속 읽기 전용입니다. 추가 답변 1개로 양쪽 확인이 모두 보장되지는 않습니다. 패스·실패한 자동 실행도 한도를 사용하며 두 CLI 구독 한도가 적용됩니다.');
  }
  const knownNumber = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
  const seconds = milliseconds => `${formatNumber(milliseconds / 1000, 1)}${tr('s', '초')}`;
  const finalDenialSummary = event => /^claude:permission-(?:summary-|denied-)/.test(string(event?.id));
  function reuseJson(previous, incoming) {
    if (previous === incoming) return previous;
    if (!previous || !incoming || typeof previous !== 'object' || typeof incoming !== 'object' || Array.isArray(previous) !== Array.isArray(incoming)) return incoming;
    const keys = Object.keys(incoming); let changed = Object.keys(previous).length !== keys.length;
    const result = Array.isArray(incoming) ? [] : {};
    for (const key of keys) {
      const value = reuseJson(previous[key], incoming[key]);
      if (key === '__proto__') Object.defineProperty(result, key, { value, enumerable: true, writable: true, configurable: true }); else result[key] = value;
      if (!Object.hasOwn(previous, key) || value !== previous[key]) changed = true;
    }
    return changed ? result : previous;
  }
  function mergeActivities(previous, incoming) {
    if (previous === incoming && Array.isArray(previous)) return previous;
    const result = new Map(), terminal = status => ['complete', 'completed', 'success', 'error', 'failed', 'cancelled', 'stopped', 'info'].includes(status);
    for (const item of [...(Array.isArray(previous) ? previous : []), ...(Array.isArray(incoming) ? incoming : [])]) {
      if (!item || typeof item.id !== 'string' || !item.id) continue;
      const old = result.get(item.id), oldAt = Date.parse(old?.updatedAt || old?.createdAt), nextAt = Date.parse(item.updatedAt || item.createdAt);
      if (old && (terminal(old.status) && !terminal(item.status) || Number.isFinite(oldAt) && Number.isFinite(nextAt) && nextAt < oldAt)) continue;
      result.set(item.id, reuseJson(old, { ...old, ...item }));
    }
    return reuseJson(previous, [...result.values()].sort((a, b) => (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0)).slice(-200));
  }
  function mergeExecution(previous, incoming) {
    if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return previous || null;
    if (!previous || previous.runId && incoming.runId && previous.runId !== incoming.runId) return { ...incoming };
    const merged = { ...previous, ...incoming };
    if (previous.failure && incoming.failure == null) merged.failure = previous.failure;
    if (Array.isArray(previous.receivedMessageIds) || Array.isArray(incoming.receivedMessageIds)) merged.receivedMessageIds = [...new Set([...(Array.isArray(previous.receivedMessageIds) ? previous.receivedMessageIds : []), ...(Array.isArray(incoming.receivedMessageIds) ? incoming.receivedMessageIds : [])].filter(value => typeof value === 'string' && value))].slice(-200);
    if (previous.outcome === 'pass' && incoming.outcome == null) merged.outcome = previous.outcome;
    if (previous.finishedAt && !incoming.finishedAt) {
      merged.finishedAt = previous.finishedAt;
      if (knownNumber(previous.durationMs) !== null) merged.durationMs = previous.durationMs;
    }
    return reuseJson(previous, merged);
  }
  function mergeMessage(previous, incoming, keepContent = false) {
    const staleStreaming = incoming.status === 'streaming' && ['complete', 'error', 'cancelled'].includes(previous?.status);
    const activities = incoming.detailsLoaded === false && incoming.activityCount !== 0 ? previous?.activities || [] : mergeActivities(previous?.activities, incoming.activities);
    // Completed tool results are append-only within their saved message. An
    // older HTTP snapshot arriving after SSE must not erase a newer preview.
    const previews = new Map();
    for (const value of [...(previous?.mediaPreviews || []), ...(incoming.mediaPreviews || [])]) if (typeof value?.id === 'string') previews.set(value.id, value);
    return reuseJson(previous, { ...incoming, ...(keepContent || staleStreaming ? { content: previous?.content ?? string(incoming.content) } : {}),
      ...(staleStreaming ? { status: previous.status } : {}),
      ...(incoming.kind === 'chat' && ['review', 'mention', 'discussion'].includes(previous?.kind) ? { kind: previous.kind } : {}),
      parentId: incoming.parentId ?? previous?.parentId ?? null, usage: incoming.usage ?? previous?.usage ?? null,
      attachments: incoming.attachments ?? previous?.attachments ?? [], mediaPreviews: [...previews.values()].slice(-24), activities, execution: mergeExecution(previous?.execution, incoming.execution) });
  }
  function liveMessage(data) {
    let item = messages.find(message => message.id === data.messageId);
    if (!item) {
      item = { id: data.messageId, roomId: selectedId, role: 'assistant', provider: null, kind: 'chat', parentId: null,
        content: '', status: 'streaming', live: true, createdAt: string(data.execution?.startedAt) || new Date().toISOString(), usage: null, activities: [], execution: null };
      messages.push(item);
    }
    if (PROVIDERS.includes(data.provider)) item.provider = data.provider;
    if (['review', 'mention', 'discussion'].includes(data.kind)) item.kind = data.kind;
    if (typeof data.parentId === 'string') item.parentId = data.parentId;
    item.execution = mergeExecution(item.execution, data.execution);
    return item;
  }
  function messageIndex() { return new Map([...parentMessages, ...messages.map(item => [item.id, item])]); }
  function timelineQuery({ beforeSeq = null, aroundId = '', fromSeq = null, toSeq = null } = {}) {
    const query = new URLSearchParams({ view: 'timeline', limit: '40' });
    if (beforeSeq) query.set('beforeSeq', String(beforeSeq));
    if (aroundId) query.set('aroundId', aroundId);
    if (fromSeq) query.set('fromSeq', String(fromSeq));
    if (toSeq) query.set('toSeq', String(toSeq));
    return '?' + query;
  }
  function applyTimeline(data, { prepend = false, keepStreaming = false } = {}) {
    const previous = new Map(messages.map(item => [item.id, item]));
    const incoming = (Array.isArray(data.messages) ? data.messages : []).filter(item => item?.id)
      .map(item => mergeMessage(previous.get(item.id), item, keepStreaming && item.status === 'streaming'));
    if (prepend && data.page) {
      timelineRangeRevision++;
      const incomingIds = new Set(incoming.map(item => item.id));
      messages = [...incoming, ...messages.filter(item => !incomingIds.has(item.id))];
      timelinePage = { ...data.page, lastSeq: timelinePage?.lastSeq || data.page.lastSeq, hasMoreAfter: timelinePage?.hasMoreAfter === true };
    } else { messages = incoming; timelinePage = data.page || null; }
    if (!prepend) parentMessages.clear();
    for (const parent of data.parents || []) if (parent?.id) parentMessages.set(parent.id, reuseJson(parentMessages.get(parent.id), parent));
    renderTimelineControls();
  }
  function renderTimelineControls() {
    if (!refs.earlier) return;
    refs.earlier.hidden = !timelinePage?.hasMoreBefore;
    refs.earlier.disabled = loadingEarlier || loadingRoom;
    refs.earlier.textContent = loadingEarlier ? tr('Loading earlier messages…', '이전 메시지를 불러오는 중…') : tr('Load earlier messages', '이전 메시지 더 보기');
  }
  async function loadEarlier() {
    if (!room || loadingEarlier || !timelinePage?.hasMoreBefore || !timelinePage.firstSeq) return;
    const epoch = lifecycle, revision = roomRevision, rangeRevision = timelineRangeRevision, id = selectedId, firstSeq = timelinePage.firstSeq;
    loadingEarlier = true; renderTimelineControls();
    try {
      const data = await request('/rooms/' + encodeURIComponent(id) + timelineQuery({ beforeSeq: firstSeq }));
      if (!mounted(epoch) || revision !== roomRevision || id !== selectedId || rangeRevision !== timelineRangeRevision) return;
      applyTimeline(data, { prepend: true }); nearBottom = false; renderMessages();
    } catch (error) { if (mounted(epoch) && revision === roomRevision && error.name !== 'AbortError') setError(error.message); }
    finally { if (mounted(epoch) && revision === roomRevision) { loadingEarlier = false; renderTimelineControls(); } }
  }
  async function ensureMessageDetails(id) {
    const item = messages.find(value => value.id === id);
    if (!item || item.detailsLoaded !== false) return item;
    if (detailRequests.has(id)) return detailRequests.get(id).promise;
    const controller = new AbortController(), epoch = lifecycle, revision = roomRevision, roomId = selectedId;
    const record = messageNodes.get(id); if (record) record.detailError = '';
    const promise = (async () => {
      try {
        const data = await request('/rooms/' + encodeURIComponent(roomId) + '/messages/' + encodeURIComponent(id), { signal: controller.signal });
        if (!mounted(epoch) || revision !== roomRevision || roomId !== selectedId) return null;
        if (!data.message || data.message.id !== id || data.message.roomId && data.message.roomId !== roomId) throw new Error(tr('The message detail does not match this conversation.', '이 대화의 메시지 상세가 아닙니다.'));
        const index = messages.findIndex(value => value.id === id); if (index < 0) return null;
        const current = messages[index]; messages[index] = mergeMessage(current, { ...data.message, detailsLoaded: true }, current.status === 'streaming');
        if (record) { record.context = null; renderMessageContext(messages[index], record, messageIndex()); }
        return messages[index];
      } catch (error) {
        if (mounted(epoch) && revision === roomRevision && error.name !== 'AbortError' && record) {
          record.detailError = error.message; record.context = null; renderMessageContext(messages.find(value => value.id === id) || item, record, messageIndex());
        }
        return null;
      } finally { if (detailRequests.get(id)?.controller === controller) detailRequests.delete(id); }
    })();
    detailRequests.set(id, { controller, promise }); return promise;
  }
  function handleDisclosure(event) {
    const element = event.target;
    if (!element?.matches?.('.synavique-message-why,.synavique-message-activities')) return;
    const id = element.closest('.synavique-message')?.dataset.messageId, record = messageNodes.get(id), item = messages.find(value => value.id === id);
    if (!record || !item) return;
    if (!element.open) {
      if (element === record.why) record.whyBody.replaceChildren();
      else { record.activitiesList.replaceChildren(); record.activityNodes.clear(); }
    } else if (element === record.activities) record.detailError = '';
    record.context = null; renderMessageContext(item, record, messageIndex());
  }
  function highlightMessage(id) {
    const record = messageNodes.get(id);
    if (!record) return;
    record.passExpanded = true; record.answerExpanded = true; record.signature = null;
    nearBottom = false; highlightId = id; renderMessages();
    record.article.scrollIntoView({ block: 'center', behavior: 'instant' }); record.article.focus({ preventScroll: true });
    clearTimeout(highlightTimer); highlightTimer = setTimeout(() => { highlightId = ''; messageNodes.get(id)?.article.classList.remove('is-highlighted'); }, 5000);
  }
  function renderMessageContext(item, record, byId) {
    const assistant = item.role === 'assistant', parent = byId.get(item.parentId);
    const context = [item.role, item.kind, item.parentId, parent?.role, parent?.provider, parent?.content, reviewRound(item, byId), JSON.stringify(item.execution || null), JSON.stringify(item.usage || null), item.activities, item.activityCount, item.detailsLoaded, getLocale(), record.why.open, record.activities.open, record.detailError];
    if (record.context?.every((value, index) => value === context[index])) return;
    record.context = context; record.extras.hidden = !assistant;
    record.source.hidden = !assistant || !item.parentId;
    const parentName = parent?.role === 'user' ? tr('your message', '내 메시지') : parent?.provider ? providerName(parent.provider) : tr('an earlier message', '이전 메시지');
    record.sourceLink.dataset.messageId = string(item.parentId); record.sourceLink.disabled = !parent;
    record.sourceLink.title = parent?.contextOnly || parent?.partial ? tr('Excerpt of an earlier message; open the original.', '이전 메시지의 발췌입니다. 눌러 원문을 확인하세요.') : '';
    setText(record.sourceLabel, parent ? tr(`Triggered by ${parentName}`, `${parentName}${parent.role === 'assistant' ? ' 답변' : ''}에서 이어짐`) : tr('Source message unavailable', '원문 메시지를 찾을 수 없습니다'));
    const excerpt = string(parent?.content).replace(/\s+/g, ' ').trim();
    setText(record.sourceQuote, excerpt ? `${excerpt.slice(0, 140)}${excerpt.length > 140 ? '…' : ''}` : parent ? tr('No source text was saved.', '저장된 원문 내용이 없습니다.') : '');
    record.why.hidden = !assistant;
    if (!assistant) return;
    const execution = item.execution, origin = ['user', 'review', 'mention', 'discussion'].includes(execution?.origin) ? execution.origin : ['review', 'mention', 'discussion'].includes(item.kind) ? item.kind : parent?.role === 'user' ? 'user' : '';
    const discussionReasons = {
      sibling: tr('After both initial answers finished, the peer’s answer was delivered for its first check.', '두 AI의 첫 답변이 끝난 뒤 상대 답변을 처음 확인하도록 실행했습니다.'),
      mention: tr('The parent AI explicitly requested the peer with a mention.', '앞선 AI가 명시적 멘션으로 상대 AI의 응답을 요청했습니다.'),
      'answer-return': tr('A reply to this AI’s earlier contribution was delivered back for consideration.', '내 발언에 대한 상대 답변을 다시 확인하도록 실행했습니다.'),
    };
    const reason = origin === 'review' ? tr('Automatic cross-review of the parent answer.', '앞선 답변을 교차 검토하도록 자동 실행했습니다.')
      : origin === 'discussion' ? discussionReasons[execution?.trigger] || tr('A peer answer was delivered for automatic discussion.', '상대 답변을 전달받아 상호 논의를 이어가도록 실행했습니다.')
      : origin === 'mention' ? tr('The parent AI’s final answer explicitly mentioned the peer AI.', '앞선 AI의 최종 답변이 상대 AI를 명시적으로 멘션해 자동 실행했습니다.')
        : origin === 'user' ? tr('Started by your message and selected AI target.', '내 메시지와 지정한 AI 대상으로 실행했습니다.') : tr('This older message has no saved execution reason.', '이전 메시지에는 실행 이유가 저장되어 있지 않습니다.');
    const contextInfo = execution?.context, historyInfo = contextInfo?.history;
    const roomHistory = isRoomHistoryContinuation(execution);
    record.contextSummary.textContent = executionContextSummary(execution, { ko: getLocale() === 'ko' });
    record.contextSummary.title = roomHistory ? codexHistoryDescription() : '';
    record.contextSummary.hidden = !record.contextSummary.textContent;
    if (record.why.open) {
      const facts = [[tr('Reason', '실행 이유'), reason]];
      const turnInfo = messageTurn(item);
      if (turnInfo) facts.push([tr('Reply position', '답변 순서'), turnInfo.label + '. ' + turnInfo.description]);
      if (roomHistory) facts.push([tr('Conversation continuation', '대화 이어가기'), codexHistoryDescription()]);
    if (historyInfo && Number.isInteger(historyInfo.messageCount)) {
      facts.push([tr('Input handoff', '입력 전달 상태'), contextInfo.deliveryState === 'returned'
        ? tr('The CLI returned a response after input handoff; this does not prove task completion or comprehension.', '입력 전달 뒤 CLI가 응답을 반환했습니다. 과제 완료나 이해를 증명하지는 않습니다.')
        : contextInfo.deliveryState === 'submitted' ? tr('Input was submitted to the CLI process. Model reading and understanding are not confirmed.', 'CLI 프로세스에 입력을 전달했습니다. 모델의 실제 읽기·이해 여부는 확인되지 않았습니다.')
          : tr('Input was prepared; delivery to the CLI is not yet confirmed.', '입력을 준비했으며 CLI로의 전달은 아직 확인되지 않았습니다.')]);
      facts.push([tr('Appended room history', '추가 전달한 방 이력'), tr(`${historyInfo.messageCount} messages · ${historyInfo.bodyChars} body characters · ${historyInfo.omittedCount} omitted from ${historyInfo.eligibleCount} eligible messages.`, `${historyInfo.messageCount}개 메시지 · 본문 ${historyInfo.bodyChars}자 · 대상 ${historyInfo.eligibleCount}개 중 ${historyInfo.omittedCount}개 생략.`)]);
      if (Number.isInteger(historyInfo.cursorExcludedCount) && historyInfo.cursorExcludedCount > 0) facts.push([tr('Resume cursor', '재개 세션 기준'), tr(`${historyInfo.cursorExcludedCount} earlier messages are not appended again by the resume selection.`, `재개 세션의 이력 선택 기준에 따라 이전 메시지 ${historyInfo.cursorExcludedCount}개는 다시 추가하지 않았습니다.`)]);
      if (Number.isInteger(historyInfo.nonCompleteExcludedCount) && historyInfo.nonCompleteExcludedCount > 0) facts.push([tr('Incomplete history', '미완료 이력'), tr(`${historyInfo.nonCompleteExcludedCount} failed or interrupted replies are not included in the compact history. Their saved records remain in the room transcript.`, `오류·중단 답변 ${historyInfo.nonCompleteExcludedCount}개는 발췌 이력에 포함하지 않습니다. 저장 원문 기록은 유지합니다.`)]);
      facts.push([tr('History selection limit', '방 이력 선택 범위'), tr(`About ${historyInfo.limit || 60000} characters are selected for additional room history per call. This is not the native CLI session's memory or file-reading limit. The current request and room note are passed separately.`, `매 호출에 추가하는 방 이력은 약 ${historyInfo.limit || 60000}자 범위로 선택합니다. CLI 세션의 기억이나 직접 읽는 파일 총량의 한도가 아닙니다. 현재 요청과 방 메모는 별도로 전달합니다.`)]);
      const sessionMode = contextInfo.sessionMode || execution.sessionMode;
      if (!roomHistory) facts.push([tr('Native CLI session', 'CLI 세션'), sessionMode === 'resume' ? tr('Resumes the saved native CLI session.', '저장된 CLI 세션을 재개합니다.') : sessionMode === 'fresh' ? tr('A separate new session for this execution; the main conversation session is preserved.', '이번 실행은 별도 새 세션이며 일반 대화 세션은 보존합니다.') : tr('Starts a new native CLI session.', '새 CLI 세션에서 시작합니다.')]);
    }
    if (contextInfo?.delivered) {
      const delivered = contextInfo.delivered;
      facts.push([tr('Delivered text breakdown', '전달한 본문 분량'), tr(`${delivered.messageCount} distinct messages · ${delivered.bodyChars} body characters. Current request ${delivered.currentRequestChars}, peer text ${delivered.peerBodyChars}, room note ${delivered.noteChars} characters are separately pinned. Repeated body text may occur; these counts do not measure model memory.`, `서로 다른 메시지 ${delivered.messageCount}개 · 본문 ${delivered.bodyChars}자. 현재 요청 ${delivered.currentRequestChars}자·상대 본문 ${delivered.peerBodyChars}자·방 메모 ${delivered.noteChars}자는 별도로 고정 전달합니다. 본문이 반복될 수 있으며 모델의 기억 용량을 뜻하지 않습니다.`)]);
    }
    if (contextInfo?.transcript) {
      const transcript = contextInfo.transcript;
      facts.push([tr('Room transcript access', '이 방 원문 접근'), transcript.available
        ? tr(`A room-only Markdown snapshot path is within the configured read scope: ${transcript.path}. ${string(transcript.reason)} Actual native read and understanding are not confirmed.`, `이 방만 담은 Markdown 원문 경로가 설정된 읽기 범위 안에 있습니다: ${transcript.path}. ${string(transcript.reason)} CLI의 실제 읽기·이해 여부는 확인되지 않았습니다.`)
        : tr(`Not available in this execution's existing read scope. ${string(transcript.reason)}`, `이번 실행의 기존 읽기 범위에서 접근 가능하지 않습니다. ${string(transcript.reason)}`)]);
    }
    if (contextInfo?.attachments) {
      const submitted = ['submitted', 'returned'].includes(contextInfo.deliveryState);
      facts.push([tr('Attachment input', '첨부 입력'), submitted
        ? tr(`${contextInfo.attachments.deliveredCount || 0} submitted to CLI · ${contextInfo.attachments.omittedCount || 0} omitted. Delivery does not verify understanding.`, `${contextInfo.attachments.deliveredCount || 0}개 CLI 전달 · ${contextInfo.attachments.omittedCount || 0}개 제외. 실제 이해 여부는 확인되지 않았습니다.`)
        : tr(`${contextInfo.attachments.deliveredCount || 0} prepared · ${contextInfo.attachments.omittedCount || 0} omitted. CLI delivery is not confirmed.`, `${contextInfo.attachments.deliveredCount || 0}개 준비 · ${contextInfo.attachments.omittedCount || 0}개 제외. CLI 전달은 확인되지 않았습니다.`)]);
    }
    const workspacePermission = execution?.editMode === 'workspace-permission';
    if (typeof execution?.canEdit === 'boolean') facts.push([workspacePermission ? tr('File permission', '파일 권한') : tr('Task role', '작업 역할'), workspacePermission
      ? execution.canEdit ? tr('Project file edits allowed; the AI follows your request within native tool limits.', '프로젝트 파일 수정 허용 · AI가 원본 도구 제한 안에서 사용자 요청에 따라 판단합니다.') : tr('Read-only; project file edits disabled.', '읽기 전용 · 프로젝트 파일 수정 꺼짐.')
      : execution.canEdit ? tr('Edit the task explicitly requested by you.', '사용자가 명시적으로 요청한 작업 범위에서 수정합니다.') : tr('Read-only review and discussion.', '읽기 전용으로 검토·논의합니다.')]);
    if (item.provider === 'claude' && (contextInfo?.sessionMode || execution?.sessionMode) === 'fresh' && execution?.canEdit === false) facts.push([workspacePermission ? tr('Automatic connections', '자동 실행 연결 범위') : tr('Reviewer connections', '검토 AI 연결 범위'), tr('This separate read-only execution has no external MCP tools. This does not mean the account or the main conversation is disconnected.', '별도 읽기 전용 실행에는 외부 MCP 도구를 전달하지 않습니다. 계정이나 일반 대화의 연결이 해제됐다는 뜻은 아닙니다.')]);
    if (PROVIDERS.includes(execution?.editAgent)) facts.push([tr('AI responsible for edits', '수정 담당 AI'), providerName(execution.editAgent)]);
    if (string(execution?.taskScope)) facts.push([tr('Requested task scope', '요청한 작업 범위'), execution.taskScope.length > 2000 ? `${execution.taskScope.slice(0, 2000)}…` : execution.taskScope]);
    if (parent) facts.push([tr('Parent', '앞선 메시지'), parentName]);
    else if (item.parentId) facts.push([tr('Parent', '앞선 메시지'), tr('The source is not available in this saved conversation.', '저장된 대화에서 원문을 찾을 수 없습니다.')]);
    const automatic = ['review', 'mention', 'discussion'].includes(origin) || knownNumber(execution?.limit) > 0;
    const mode = automatic ? execution?.followupMode || (origin === 'review' ? 'review' : ['mention', 'discussion'].includes(origin) ? 'mention' : '') : '';
    if (execution?.followupVersion >= 3 && FOLLOWUP_MODES.includes(mode)) facts.push([tr('Automatic mode', '자동 대화 방식'), mode === 'review'
      ? tr('Cross-review; each requested first answer is checked once by the other AI within the extra-call limit. No review echo chain.', '교차 검토 · 요청한 첫 답변을 추가 호출 한도 안에서 상대가 한 번씩 검토하며 재검토 왕복을 만들지 않습니다.')
      : mode === 'mention' ? tr('Auto-mention; only an explicit peer mention starts another reply.', '자동 멘션 · 상대 AI를 직접 멘션했을 때만 다음 답변을 실행합니다.')
        : tr('Discussion; peer-answer checks, mentions and useful answer returns share the extra-call limit.', '상호 논의 · 상대 답변 확인·멘션·유용한 답변 반환이 추가 호출 한도를 공유합니다.')]);
    else if (mode === 'review') facts.push([tr('Automatic mode', '자동 대화 방식'), execution?.taskAuthorized
      ? tr('Cross-review; the assigned editor can revise before the read-only reviewer checks the latest result.', '교차 검토 · 수정 담당이 먼저 재수정하고 읽기 전용 검토 AI가 최신 결과를 확인할 수 있습니다.')
      : tr('Cross-review; each round reviews the previous answers.', '교차 검토 · 각 회차에서 앞선 답변을 검토합니다.')]);
    else if (mode === 'mention') facts.push([tr('Automatic mode', '자동 대화 방식'), origin === 'mention'
      ? tr('Legacy mention conversation; explicit peer mentions use the selected extra-call limit.', '이전 멘션 대화 · 명시적 상대 멘션을 선택한 추가 호출 한도 안에서 처리합니다.')
      : tr('Discussion; peer-answer checks, mentions, answer returns and [pass] share the extra-call limit.', '상호 논의 · 상대 답변 확인·멘션·답변 반환과 [pass]가 모두 추가 호출 한도를 사용합니다.')]);
    const round = Number.isInteger(execution?.round) && execution.round > 0 ? execution.round : origin === 'review' ? reviewRound(item, byId) : 0;
    if (round) facts.push([mode === 'mention' ? tr('Extra call', '추가 호출') : tr('Round', '회차'), String(round)]);
    if (Number.isInteger(execution?.limit) && execution.limit > 0) facts.push([tr('Extra call limit', '추가 호출 한도'), String(execution.limit)]);
    if (Number.isInteger(execution?.completionOrder) && execution.completionOrder > 0) facts.push([tr('Completion order', '완료 순서'), String(execution.completionOrder)]);
    if (Array.isArray(execution?.receivedMessageIds)) {
      const count = new Set(execution.receivedMessageIds.filter(value => typeof value === 'string' && value)).size;
      facts.push([tr('Peer messages delivered', '전달받은 상대 메시지'), tr(`${count} delivered into this call; understanding is not verified.`, `${count}개를 이 호출에 전달했습니다. 실제 이해 여부는 확인되지 않았습니다.`)]);
    }
    if (execution?.outcome === 'pass') facts.push([tr('Outcome', '결과'), tr('The provider returned exactly [pass]: no further comment. This call still uses the allowance.', 'AI가 정확히 [pass]를 반환했습니다. 추가 의견이 없으며 이 호출도 한도를 사용합니다.')]);
    const leadingMention = parent?.role === 'user' && string(parent.content).trim().match(/^@(codex|claude|both|둘다|둘\s*다)\s+/i);
    if (leadingMention) facts.push([tr('Target', '대상 지정'), tr('The leading mention in your message selected the AI target.', '내 메시지 맨 앞의 멘션으로 응답할 AI를 지정했습니다.')]);
    const whySignature = JSON.stringify(facts);
    if (record.whySignature !== whySignature || !record.whyBody.childNodes.length) {
      record.whyBody.replaceChildren(...facts.flatMap(([label, value]) => [node('dt', '', label), node('dd', '', value)])); record.whySignature = whySignature;
    }
    }
    let duration = knownNumber(execution?.durationMs);
    if (duration === null && execution?.startedAt && execution?.finishedAt) {
      const difference = new Date(execution.finishedAt).getTime() - new Date(execution.startedAt).getTime();
      if (Number.isFinite(difference) && difference >= 0) duration = difference;
    }
    const metrics = [];
    if (duration !== null) metrics.push(tr(`Elapsed ${seconds(duration)}`, `소요 ${seconds(duration)}`));
    for (const [key, en, ko] of [['input_tokens', 'Input', '입력'], ['output_tokens', 'Output', '출력']]) {
      const value = knownNumber(item.usage?.[key]);
      if (value !== null) metrics.push(`${tr(en, ko)} ${formatNumber(value)} ${tr('tokens', '토큰')}`);
    }
    setText(record.metrics, duration === null ? metrics.length ? tr('Usage', '사용량') : '' : seconds(duration)); record.metrics.hidden = !metrics.length; record.metrics.title = metrics.join(' · ');
    const activities = Array.isArray(item.activities) ? item.activities : [];
    const activityCount = item.detailsLoaded === false && Number.isInteger(item.activityCount) ? Math.max(item.activityCount, activities.length) : activities.length;
    record.activities.hidden = !activityCount;
    const summaryCount = activities.filter(finalDenialSummary).length;
    record.activitiesSummary.textContent = item.detailsLoaded === false
      ? tr(`Activity · ${activityCount} saved entries`, `작업 내역 · 저장 항목 ${activityCount}개`)
      : summaryCount ? tr(`Activity · ${activityCount - summaryCount} · final summaries ${summaryCount}`, `작업 내역 · ${activityCount - summaryCount} · 최종 요약 ${summaryCount}`)
        : tr(`Activity · ${activityCount}`, `작업 내역 · ${activityCount}`);
    record.activityNotice.textContent = record.detailError || (record.activities.open && item.detailsLoaded === false ? tr('Loading activity details…', '작업 내역을 불러오는 중…') : '');
    record.activityNotice.hidden = !record.activityNotice.textContent; record.activityRetry.hidden = !record.detailError;
    if (!record.activities.open) return;
    if (item.detailsLoaded === false && !record.detailError) void ensureMessageDetails(item.id);
    const activeIds = new Set();
    for (const [index, event] of activities.entries()) {
      activeIds.add(event.id); let activityRecord = record.activityNodes.get(event.id);
      if (!activityRecord) {
        const entry = node('li', 'synavique-work-item'), heading = node('div', 'synavique-work-heading');
        const label = node('strong'), status = node('span'), duration = node('span', 'synavique-work-duration');
        heading.append(label, status, duration); const pre = node('pre'), code = node('code'); pre.append(code); entry.append(heading, pre); record.activitiesList.append(entry);
        activityRecord = { entry, label, status, duration, pre, code }; record.activityNodes.set(event.id, activityRecord);
      }
      const labels = { pending: tr('Pending', '대기'), running: tr('Running', '진행 중'), complete: tr('Complete', '완료'), completed: tr('Complete', '완료'), error: tr('Failed', '실패'), failed: tr('Failed', '실패'), cancelled: tr('Stopped', '중지됨') };
      const summary = finalDenialSummary(event);
      activityRecord.entry.dataset.source = summary ? 'final-summary' : 'native-event';
      const labelText = /^claude:permission-denied-/.test(event.id)
        ? tr('Final denial summary · correlation unknown', '최종 거부 요약 · 연결 정보 없음')
        : string(event.label) || string(event.kind) || tr('CLI activity', 'CLI 작업');
      setText(activityRecord.label, labelText);
      setText(activityRecord.status, event.status === 'info' ? event.kind === 'status' ? tr('Info', '안내') : tr('End unconfirmed', '종료 미확인') : labels[event.status] || string(event.status)); activityRecord.entry.dataset.status = string(event.status);
      const elapsed = knownNumber(event.durationMs); setText(activityRecord.duration, elapsed === null ? '' : seconds(elapsed));
      if (activityRecord.code.textContent !== string(event.detail)) activityRecord.code.textContent = string(event.detail);
      activityRecord.pre.hidden = !event.detail;
      activityRecord.entry.title = formatDate(event.updatedAt || event.createdAt);
      if (record.activitiesList.children[index] !== activityRecord.entry) record.activitiesList.insertBefore(activityRecord.entry, record.activitiesList.children[index] || null);
    }
    for (const [id, event] of record.activityNodes) if (!activeIds.has(id)) { event.entry.remove(); record.activityNodes.delete(id); }
  }
  function bodySelected(body) {
    const selection = window.getSelection?.();
    if (!selection || selection.isCollapsed || !selection.rangeCount) return false;
    return body.contains(selection.anchorNode) || body.contains(selection.focusNode) || selection.containsNode?.(body, true);
  }
  function renderMessageBody(record, item, passed) {
    if (record.foldableAnswer && !record.answerExpanded && !record.bodyDeferred) {
      if (record.bodyMode !== 'unloaded') record.body.replaceChildren();
      record.bodyMode = 'unloaded'; record.bodyContent = null; record.codeBlocks = []; return;
    }
    const content = passed ? tr('No further comment.', '추가 의견 없음') : string(item.content);
    const mode = item.role === 'assistant' && item.status !== 'streaming' && !passed ? 'markdown' : 'plain';
    if (record.bodyContent === content && record.bodyMode === mode) { record.bodyDeferred = false; return; }
    // A terminal snapshot may arrive during a drag selection. Keep the visible
    // nodes until the user releases that selection, then render the latest data.
    if (bodySelected(record.body)) { record.bodyDeferred = true; return; }
    record.bodyDeferred = false;
    record.body.classList.toggle('is-markdown', mode === 'markdown');
    if (mode === 'markdown') {
      const rendered = renderSynaviqueMarkdown(content, { copyLabel: tr('Copy code', '코드 복사'), codeLabel: tr('Code', '코드'), tableLabel: tr('Table', '표'), imageLabel: tr('Image', '이미지') });
      record.body.innerHTML = rendered.html.trimEnd();
      record.codeBlocks = rendered.codeBlocks;
    } else {
      // Token streams usually extend the same text. Keep its node instead of
      // replacing and laying out the entire answer after every token.
      if (record.bodyMode === 'plain' && record.body.firstChild?.nodeType === 3 && record.body.childNodes.length === 1 && content.startsWith(record.bodyContent || '')) record.body.firstChild.appendData(content.slice((record.bodyContent || '').length));
      else record.body.textContent = content;
      record.codeBlocks = [];
    }
    record.bodyContent = content; record.bodyMode = mode;
  }
  function renderAnswerDisclosure(record, item, passed) {
    const content = string(item.content);
    const foldable = item.role === 'assistant' && (item.status || 'complete') === 'complete' && !passed
      && (content.length > 1800 || content.split('\n').length > 24) && !record.bodyDeferred;
    // Do not hide a live selection when a streaming answer finishes.
    if (foldable && bodySelected(record.body)) record.answerExpanded = true;
    const expanded = !foldable || record.answerExpanded === true;
    record.foldableAnswer = foldable;
    record.answerToggle.hidden = !foldable;
    record.answerPreview.hidden = expanded;
    record.body.hidden = !expanded;
    record.article.classList.toggle('is-answer-collapsed', foldable && !expanded);
    if (foldable) {
      const preview = `${content.slice(0, 650).trimEnd()}${content.length > 650 ? '…' : ''}`;
      if (record.answerPreview.textContent !== preview) record.answerPreview.textContent = preview;
      record.answerToggle.textContent = expanded ? tr('Collapse answer ▴', '답변 접기 ▴') : tr(`Expand answer · ${content.length.toLocaleString()} characters ▾`, `답변 펼치기 · ${content.length.toLocaleString()}자 ▾`);
      record.answerToggle.setAttribute('aria-expanded', String(expanded));
    }
  }
  function renderPassDisclosure(record, passed) {
    const foldable = passed && !record.bodyDeferred;
    if (foldable) {
      if (record.author.parentNode !== record.passToggle) record.passToggle.prepend(record.author, record.turn, record.pass);
    } else if (record.author.parentNode === record.passToggle) {
      record.heading.insertBefore(record.author, record.label);
      record.heading.insertBefore(record.pass, record.time);
      record.heading.insertBefore(record.turn, record.pass);
    }
    const expanded = !foldable || record.passExpanded === true;
    record.foldablePass = foldable;
    record.passToggle.hidden = !foldable;
    record.panel.hidden = !expanded;
    record.article.classList.toggle('is-pass', foldable);
    record.article.classList.toggle('is-pass-collapsed', foldable && !expanded);
    record.passToggle.setAttribute('aria-expanded', String(expanded));
    record.passToggle.setAttribute('aria-label', `${record.author.textContent}${record.turn.hidden ? '' : ' · ' + record.turn.textContent} · ${tr('No further comment', '추가 의견 없음')} · ${expanded ? tr('Collapse details', '상세 접기') : tr('Expand details', '상세 펼치기')}`);
    record.passChevron.textContent = expanded ? '▾' : '▸';
  }
  function renderMessages({ forceBottom = false, dirtyIds = null } = {}) {
    if (!refs.log) return;
    const scroll = refs.log.scrollTop, selectedBody = [...messageNodes.values()].some(record => bodySelected(record.body));
    const selection = selectedBody ? window.getSelection?.() : null;
    const selectedEndpoints = selection?.rangeCount ? { anchor: selection.anchorNode, anchorOffset: selection.anchorOffset, focus: selection.focusNode, focusOffset: selection.focusOffset,
      ranges: Array.from({ length: selection.rangeCount }, (_, index) => { const range = selection.getRangeAt(index); return { start: range.startContainer, startOffset: range.startOffset, end: range.endContainer, endOffset: range.endOffset }; }) } : null;
    const follow = (forceBottom || autoScroll && nearBottom) && !selectedBody;
    const logTop = refs.log.getBoundingClientRect().top;
    let anchor = null;
    if (!follow) for (const record of messageNodes.values()) {
      const bounds = record.article.getBoundingClientRect();
      if (bounds.bottom > logTop) { anchor = { article: record.article, top: bounds.top }; break; }
    }
    const focused = document.activeElement, preserveFocus = refs.messageList.contains(focused);
    let position = 0;
    refs.empty.hidden = messages.length > 0 || loadingRoom;
    refs.loadingRoom.hidden = !loadingRoom;
    const seen = new Set(), byId = messageIndex();
    if (dirtyIds) for (const item of messages) if (dirtyIds.has(item.parentId)) dirtyIds.add(item.id);
    renderTimelineControls();
    for (const item of messages) {
      if (!item?.id) continue;
      seen.add(item.id);
      let record = messageNodes.get(item.id);
      if (!record) {
        const article = node('article', 'synavique-message'); article.tabIndex = -1;
        const avatar = node('span', 'synavique-message-avatar', item.role === 'user' ? 'U' : item.role === 'system' ? 'S' : synaviqueProviderMark(item.provider)); avatar.setAttribute('aria-hidden', 'true');
        const heading = node('header', 'synavique-message-heading');
        const author = node('strong', 'synavique-message-author'), label = node('span', 'synavique-message-kind'), pass = node('span', 'synavique-message-pass'); pass.hidden = true;
        const turn = node('span', 'synavique-message-turn'); turn.hidden = true;
        const time = node('time', 'synavique-message-time'), copy = actionButton('copy-message', tr('Copy raw', '원문 복사'), 'synavique-copy');
        controlIcon(copy, 'copy', tr('Copy raw', '원문 복사'));
        copy.dataset.messageId = item.id;
        const passToggle = actionButton('toggle-pass', '', 'synavique-pass-toggle'); passToggle.hidden = true; passToggle.dataset.messageId = item.id;
        const passChevron = node('span', 'synavique-pass-chevron'); passChevron.setAttribute('aria-hidden', 'true'); passToggle.append(passChevron);
        const panel = node('div', 'synavique-message-panel'); panel.id = `synavique-pass-${item.id}`; passToggle.setAttribute('aria-controls', panel.id);
        heading.append(passToggle, author, label, turn, pass, time, copy);
        const body = node('div', 'synavique-message-content'), status = node('span', 'synavique-message-status');
        body.id = `synavique-answer-${item.id}`;
        const answerPreview = node('div', 'synavique-answer-preview'); answerPreview.hidden = true;
        const answerToggle = actionButton('toggle-answer', '', 'synavique-answer-toggle'); answerToggle.hidden = true; answerToggle.dataset.messageId = item.id; answerToggle.setAttribute('aria-controls', body.id);
        const attachments = node('ul', 'synavique-message-attachments'); attachments.hidden = true;
        const media = node('div', 'synavique-message-media'); media.hidden = true;
        const failure = node('div', 'synavique-message-failure'), failureCode = node('strong'), failureReason = node('span');
        failure.hidden = true; failure.setAttribute('role', 'status'); failure.append(failureCode, failureReason);
        const source = node('div', 'synavique-message-source'), sourceLink = actionButton('jump-message', '', 'synavique-source-link');
        const sourceLabel = node('span'), sourceQuote = node('q'); sourceLink.append(sourceLabel, sourceQuote); source.append(sourceLink);
        const metrics = node('p', 'synavique-message-metrics'); metrics.hidden = true;
        const contextSummary = node('p', 'synavique-context-summary'); contextSummary.hidden = true;
        const extras = node('div', 'synavique-message-extras'), why = node('details', 'synavique-message-why'), whyBody = node('dl', 'synavique-execution-facts');
        why.append(node('summary', '', tr('Why this ran', '실행 이유')), contextSummary, whyBody);
        const activities = node('details', 'synavique-message-activities'), activitiesSummary = node('summary'), activitiesList = node('ul', 'synavique-work-list'); activities.hidden = true;
        const activityNotice = node('p', 'synavique-detail-status'); activityNotice.hidden = true;
        const activityRetry = actionButton('retry-details', tr('Retry', '다시 시도')); activityRetry.hidden = true; activityRetry.dataset.messageId = item.id;
        const copyActivities = actionButton('copy-activities', tr('Copy activity log', '작업 내역 복사'), 'synavique-work-copy'); copyActivities.dataset.messageId = item.id;
        activities.append(activitiesSummary, activityNotice, activityRetry, copyActivities, activitiesList); extras.append(why, activities);
        heading.insertBefore(metrics, time); panel.append(source, body, answerPreview, answerToggle, media, attachments, failure, status, extras); article.append(avatar, heading, panel); refs.messageList.append(article);
        record = { article, heading, panel, passToggle, passChevron, passExpanded: false, answerExpanded: false, answerToggle, answerPreview, author, label, turn, pass, time, body, media, attachments, contextSummary, failure, failureCode, failureReason, status, copy, source, sourceLink, sourceLabel, sourceQuote, metrics, extras, why, whyBody, activities, activitiesSummary, activitiesList, activityNotice, activityRetry, detailError: '', activityNodes: new Map() }; messageNodes.set(item.id, record);
      }
      const parent = byId.get(item.parentId);
      const signature = [getLocale(), item.role, item.provider, item.status, item.content, item.kind, item.parentId, item.createdAt, item.attachments, item.mediaPreviews, item.activities, item.activityCount, item.detailsLoaded, item.execution, item.usage, parent?.partial, parent?.contextOnly, parent?.content, parent?.role, parent?.provider, highlightId === item.id];
      if (!record.bodyDeferred && (dirtyIds && !dirtyIds.has(item.id) || record.signature?.every((value, index) => value === signature[index]))) {
        const expected = refs.messageList.children[position++];
        if (expected !== record.article) refs.messageList.insertBefore(record.article, expected || null);
        continue;
      }
      record.signature = signature;
      record.article.dataset.messageId = item.id;
      record.article.dataset.role = item.role;
      record.article.dataset.provider = item.provider || '';
      record.article.dataset.status = item.status || 'complete';
      record.article.classList.toggle('is-highlighted', highlightId === item.id);
      record.author.textContent = item.role === 'user' ? tr('You', '나') : item.role === 'system' ? 'SYNAVIQUE' : providerName(item.provider);
      const reviewing = item.kind === 'review' || item.execution?.origin === 'review';
      const round = reviewing ? Number.isInteger(item.execution?.round) && item.execution.round > 0 ? item.execution.round : reviewRound(item, byId) : 0;
      record.label.textContent = item.execution?.origin === 'discussion' || item.kind === 'discussion' ? tr('Discussion', '상호 논의') : item.execution?.origin === 'mention' || item.kind === 'mention' ? tr('Automatic mention', '자동 멘션') : reviewing
        ? item.execution?.followupVersion >= 3 ? tr('Cross-review', '교차 검토') : round ? tr(`Cross-review · round ${round}`, `교차 검토 ${round}회차`) : tr('Cross-review', '교차 검토') : item.kind === 'notice' ? tr('Notice', '안내') : '';
      record.label.hidden = !record.label.textContent;
      const turnInfo = messageTurn(item);
      record.turn.hidden = !turnInfo; record.turn.textContent = turnInfo?.label || ''; record.turn.title = turnInfo?.description || '';
      record.turn.dataset.kind = turnInfo?.kind || '';
      record.time.textContent = formatDate(item.createdAt, true); record.time.dateTime = string(item.createdAt);
      const passed = item.role === 'assistant' && (item.status || 'complete') === 'complete' && item.execution?.outcome === 'pass' && !item.execution?.failure;
      renderAnswerDisclosure(record, item, passed);
      renderMessageBody(record, item, passed);
      const attached = Array.isArray(item.attachments) ? item.attachments : [];
      const attachmentKey = JSON.stringify(attached.map(value => [value.id, value.name, value.kind, value.size, value.previewUrl, value.fileUrl, value.media, value.metadataSummary, value.origin, value.assetId]));
      if (record.attachmentKey !== attachmentKey) {
        record.attachments.replaceChildren(...attached.map(value => attachmentCard(value, { roomId: item.roomId || selectedId })));
        record.attachmentKey = attachmentKey;
      }
      record.attachments.hidden = !attached.length;
      mediaPreviews.render(record.media, item.role === 'assistant' ? item.mediaPreviews : [], { roomId: item.roomId || selectedId, messageId: item.id });
      record.pass.hidden = !passed; record.pass.textContent = passed ? tr('No further comment', '추가 의견 없음') : '';
      const failure = item.execution?.failure, failureCode = string(failure?.code).slice(0, 120), failureReason = string(failure?.message).slice(0, 1600);
      record.failure.hidden = item.role !== 'assistant' || !failureCode && !failureReason;
      record.failure.dataset.cancelled = String(failure?.cancelled === true);
      record.failureCode.textContent = [failure?.cancelled === true ? tr('Stopped', '중지됨') : tr('Failed', '오류'), failureCode].filter(Boolean).join(' · ');
      record.failureReason.textContent = failureReason;
      record.status.textContent = record.failure.hidden ? messageStatus(item) : '';
      record.copy.disabled = !item.content;
      renderMessageContext(item, record, byId);
      renderPassDisclosure(record, passed);
      renderAnswerDisclosure(record, item, passed);
      // A live placeholder can arrive before its earlier saved user message.
      // Reuse the article so open details survive, but follow snapshot order.
      const expected = refs.messageList.children[position++];
      if (expected !== record.article) refs.messageList.insertBefore(record.article, expected || null);
    }
    for (const [id, record] of messageNodes) if (!seen.has(id)) { mediaPreviews.drop(selectedId, id); record.article.remove(); messageNodes.delete(id); }
    if (preserveFocus && focused.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
    // Moving an existing article can collapse a live Range even though its
    // text nodes survive. Restore immutable endpoints after reconciliation.
    if (selectedEndpoints?.anchor?.isConnected && selectedEndpoints.focus?.isConnected
      && (selection.anchorNode !== selectedEndpoints.anchor || selection.anchorOffset !== selectedEndpoints.anchorOffset || selection.focusNode !== selectedEndpoints.focus || selection.focusOffset !== selectedEndpoints.focusOffset)) {
      if (selectedEndpoints.ranges.length === 1 && typeof selection.setBaseAndExtent === 'function') {
        selection.setBaseAndExtent(selectedEndpoints.anchor, selectedEndpoints.anchorOffset, selectedEndpoints.focus, selectedEndpoints.focusOffset);
      } else {
        selection.removeAllRanges();
        for (const saved of selectedEndpoints.ranges) if (saved.start.isConnected && saved.end.isConnected) {
          const range = document.createRange(); range.setStart(saved.start, saved.startOffset); range.setEnd(saved.end, saved.endOffset); selection.addRange(range);
        }
      }
    }
    if (follow) { refs.log.scrollTop = refs.log.scrollHeight; nearBottom = true; }
    else refs.log.scrollTop = scroll + (anchor?.article.isConnected ? anchor.article.getBoundingClientRect().top - anchor.top : 0);
    refs.latest.hidden = !timelinePage?.hasMoreAfter && (nearBottom || !messages.length);
    renderHeading();
  }
  function renderHeading() {
    if (!refs.title) return;
    refs.title.textContent = string(room?.title) || tr('A shared conversation, different perspectives', '하나의 대화, 서로 다른 관점');
    if (titleEdit && titleEdit.roomId !== selectedId) titleEdit = null;
    const editingTitle = Boolean(titleEdit && room && titleEdit.roomId === room.id);
    refs.titleHeading.hidden = editingTitle; refs.titleEditor.hidden = !editingTitle;
    refs.titleButton.disabled = !room || loadingRoom || busy() || quickDirty;
    refs.titleButton.title = room ? tr('Rename conversation', '대화 제목 변경') : '';
    refs.titleButton.setAttribute('aria-label', `${tr('Rename conversation', '대화 제목 변경')}: ${refs.title.textContent}`);
    if (editingTitle) {
      if (refs.titleInput.value !== titleEdit.value) refs.titleInput.value = titleEdit.value;
      refs.titleInput.disabled = Boolean(titleEdit.saving);
      refs.titleSave.disabled = Boolean(titleEdit.saving || busy() || loadingRoom); refs.titleCancel.disabled = Boolean(titleEdit.saving);
      refs.titleError.textContent = titleEdit.error; refs.titleError.hidden = !titleEdit.error;
      refs.titleInput.setAttribute('aria-invalid', String(Boolean(titleEdit.error)));
    }
    const settings = normalizeSettings(room?.settings);
    refs.roomSubtitle.textContent = room ? (settings.projectPath || tr('No project folder selected', '프로젝트 폴더 미지정')) : tr('Choose an AI, or invite both to work through an idea.', '한 AI에게 묻거나, 둘을 불러 함께 아이디어를 발전시켜 보세요.');
    refs.roomSubtitle.title = settings.projectPath;
    refs.modeBadge.hidden = !room;
    refs.exportRoom.disabled = !room || loadingRoom || exporting;
    controlIcon(refs.exportRoom, 'download', exporting ? tr('Exporting…', '내보내는 중…') : tr('Export .md', '.md 내보내기'));
    refs.autoScroll.setAttribute('aria-pressed', String(autoScroll));
    refs.autoScroll.classList.toggle('is-active', autoScroll);
    const followLabel = tr('Auto-scroll', '자동 스크롤'), followState = autoScroll ? tr('On', '켜짐') : tr('Off', '꺼짐');
    refs.autoScrollLabel.textContent = followLabel; refs.autoScrollState.textContent = followState;
    refs.autoScroll.dataset.enabled = String(autoScroll); refs.autoScroll.setAttribute('aria-label', `${followLabel}: ${followState}`);
    refs.autoScroll.title = autoScroll ? tr('On: follow new replies while at the bottom. Scrolling up pauses following. Click to turn off.', '켜짐: 맨 아래에서 새 답변을 따라갑니다. 위로 스크롤하면 잠시 멈춥니다. 누르면 꺼집니다.') : tr('Off: keep your reading position as new replies arrive. Click to turn on.', '꺼짐: 새 답변이 와도 읽는 위치를 유지합니다. 누르면 켜집니다.');
    refs.modeBadge.textContent = settings.permissions.mode === 'work' ? tr('Project file edits allowed', '프로젝트 파일 수정 허용') : tr('Read-only', '읽기 전용');
    refs.modeBadge.classList.toggle('is-work', settings.permissions.mode === 'work');
    const round = Number.isInteger(running?.currentRound) && running.currentRound > 0 && running.currentRound <= 8 ? running.currentRound : 0;
    const rounds = Number.isInteger(running?.reviewRounds) && running.reviewRounds >= round && running.reviewRounds <= 8 ? running.reviewRounds : 0;
    const limit = Number.isInteger(running?.automaticLimit) && running.automaticLimit > 0 && running.automaticLimit <= 8 ? running.automaticLimit : 0;
    const used = Number.isInteger(running?.automaticUsed) && running.automaticUsed >= 0 ? running.automaticUsed : null;
    const progress = running?.followupMode !== 'review' && limit && used !== null ? tr(`Automatic replies · ${used}/${limit} extra AI calls`, `자동 대화 · 추가 AI 호출 ${used}/${limit}회`)
      : round && rounds ? tr(`Cross-review · round ${round}/${rounds}`, `교차 검토 ${round}/${rounds}회차`) : '';
    const currentProvider = PROVIDERS.includes(running?.currentProvider) ? running.currentProvider : null;
    const waiting = Array.isArray(running?.waitingProviders) ? running.waitingProviders.filter(id => PROVIDERS.includes(id) && id !== currentProvider) : [];
    const activeProviders = Array.isArray(running?.activeProviders) ? running.activeProviders.filter(id => PROVIDERS.includes(id)) : currentProvider ? [currentProvider] : Array.isArray(running?.providers) ? running.providers.filter(id => PROVIDERS.includes(id)) : [];
    const stage = [activeProviders.length ? tr(`Running: ${activeProviders.map(providerName).join(', ')}`, `진행: ${activeProviders.map(providerName).join(', ')}`) : '',
      waiting.length ? tr(`Waiting: ${waiting.map(providerName).join(', ')}`, `대기: ${waiting.map(providerName).join(', ')}`) : ''].filter(Boolean).join(' · ');
    refs.activity.textContent = [stage, progress, activity || (!stage && !progress && running ? tr('The CLI is working…', 'CLI가 작업하고 있습니다…') : !running ? streamState : '')].filter(Boolean).join(' · ');
    refs.activity.hidden = !refs.activity.textContent;
    refs.runStatus.hidden = false;
    refs.runStatus.title = running ? refs.activity.textContent : tr('No AI reply is currently running.', '현재 실행 중인 AI 답변이 없습니다.');
    for (const provider of PROVIDERS) {
      const state = refs.providerStatuses[provider]; state.root.hidden = !requiredProviders().includes(provider) && !activeProviders.includes(provider);
      const working = Boolean(running && activeProviders.includes(provider));
      state.root.dataset.state = working ? 'working' : 'waiting'; state.dots.hidden = !working;
      state.label.textContent = `${providerName(provider)} ${working ? tr('Working', '작업 중') : tr('Waiting', '대기')}`;
    }
    for (const card of refs.health.children) {
      const state = card.querySelector('.synavique-participant-state'); if (!state) continue;
      const working = Boolean(running && activeProviders.includes(card.dataset.provider));
      state.dataset.state = working ? 'working' : 'waiting'; state.hidden = false;
      state.textContent = working ? tr('Working', '작업 중') : tr('Waiting', '대기');
    }
    const extraLimit = running ? limit : review ? automaticLimit : 0, extraUsed = running ? used ?? 0 : 0;
    refs.extraProgress.hidden = !extraLimit;
    refs.extraProgressLabel.textContent = tr('Extra replies', '추가 답변'); refs.extraProgressCount.textContent = `${extraUsed}/${extraLimit}`;
    refs.extraProgressMeter.max = extraLimit || 1; refs.extraProgressMeter.value = extraUsed;
    refs.extraProgress.title = tr('Initial answers are not counted. Every automatic reply, including a pass or failed attempt, uses the allowance.', '최초 답변은 제외하며 추가 의견 없음·실패를 포함한 모든 자동 호출이 한도를 사용합니다.');
    renderInspector();
    topics?.updateRun(running);
  }
  function taskPermissionHint(task) {
    return task?.authorized === true
      ? tr('Project file edits allowed · AI follows your request', '프로젝트 파일 수정 허용 · AI가 사용자 요청에 따라 판단')
      : tr('Read-only · project file edits disabled', '읽기 전용 · 프로젝트 파일 수정 꺼짐');
  }
  const attachmentSize = bytes => {
    const unit = bytes >= 1024 ** 3 ? 'GB' : bytes >= 1024 ** 2 ? 'MB' : 'KB', divisor = unit === 'GB' ? 1024 ** 3 : unit === 'MB' ? 1024 ** 2 : 1024;
    return `${formatNumber(bytes / divisor, 1)} ${unit}`;
  };
  const attachmentName = item => string(item.file?.name || item.asset?.file || item.asset?.name || item.descriptor?.name || item.name);
  const attachmentBytes = item => Number(item.file?.size ?? item.asset?.size ?? item.descriptor?.size ?? item.size) || 0;
  function disposeAttachmentPreview(item) {
    if (item.objectUrl) { try { window.URL.revokeObjectURL(item.objectUrl); } catch {} item.objectUrl = ''; }
  }
  function localAttachmentURL(item) {
    if (!item.file || !['image', 'video'].includes(item.kind)) return '';
    if (!item.objectUrl && typeof window.URL?.createObjectURL === 'function') { try { item.objectUrl = window.URL.createObjectURL(item.file); } catch {} }
    return item.objectUrl || '';
  }
  function attachmentInfo(item) {
    const data = item.descriptor || item, media = data.media || item.media || item.asset || {}, summary = data.metadataSummary;
    const dimensions = media.width && media.height ? `${media.width} × ${media.height}` : '';
    const seconds = Number(media.duration);
    const duration = Number.isFinite(seconds) && seconds > 0 ? `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}` : '';
    const state = item.status === 'uploading' ? tr('Uploading…', '업로드 중…') : item.status === 'checking' ? tr('Checking metadata…', '메타데이터 확인 중…') : item.status === 'error' ? tr('Preparation failed · send to retry', '자료 준비 실패 · 다시 보내기')
      : summary ? ['error', 'unavailable', 'failed'].includes(summary.status) ? tr('Metadata unavailable', '메타데이터 확인 불가') : tr('Metadata checked', '메타데이터 확인됨')
        : item.assetId || data.origin === 'asset' ? tr('Asset information linked', '자산 정보 연결') : tr('Metadata checked when sent', '전송 시 메타데이터 확인');
    return { media, summary, dimensions, duration, state };
  }
  function attachmentCard(item, { draft = false, roomId = selectedId } = {}) {
    const data = item.descriptor || item, name = attachmentName(item), kind = item.kind || data.kind || 'text';
    const card = node('li', `synavique-attachment synavique-material-card${kind === 'text' ? ' is-text' : ''}`), info = attachmentInfo(item);
    const visual = actionButton('preview-attachment', '', 'synavique-material-preview', tr(`View ${name}`, `${name} 크게 보기`));
    visual.dataset.localId = draft ? item.localId : ''; visual.dataset.attachmentId = draft ? '' : data.id; visual.dataset.roomId = roomId;
    const saved = attachmentMediaURL(data.previewUrl) || (data.id && kind !== 'text' ? `${API}/rooms/${encodeURIComponent(roomId)}/attachments/${encodeURIComponent(data.id)}/preview` : '');
    const url = draft && item.file ? localAttachmentURL(item) : attachmentMediaURL(item.asset?.thumbnailUrl) || saved;
    if (kind === 'image' && url || kind === 'video' && url && !(draft && item.file)) {
      const image = node('img'); image.src = url; image.alt = name; image.loading = 'lazy'; image.decoding = 'async'; visual.append(image);
      image.addEventListener('error', () => { image.remove(); visual.append(node('span', 'synavique-material-placeholder', kind === 'video' ? '▶' : '▧')); }, { once: true });
      if (draft && item.file) image.addEventListener('load', () => { if (image.naturalWidth && (item.media?.width !== image.naturalWidth || item.media?.height !== image.naturalHeight)) { item.media = { width: image.naturalWidth, height: image.naturalHeight }; renderDraftAttachments(); } }, { once: true });
    } else if (kind === 'video' && url) {
      const video = node('video'); video.src = url; video.preload = 'metadata'; video.muted = true; video.playsInline = true; video.setAttribute('aria-label', name); visual.append(video);
      video.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(video.duration) && video.duration > 0) { try { video.currentTime = Math.min(0.1, video.duration / 2); } catch {} }
        if (video.videoWidth && (item.media?.width !== video.videoWidth || item.media?.height !== video.videoHeight || item.media?.duration !== video.duration)) { item.media = { width: video.videoWidth, height: video.videoHeight, duration: video.duration }; renderDraftAttachments(); }
      }, { once: true });
    } else visual.append(node('span', 'synavique-material-placeholder', kind === 'video' ? '▶' : kind === 'image' ? '▧' : 'TXT'));
    if (kind === 'video') visual.append(node('span', 'synavique-material-video', '▶'));
    const copy = node('span', 'synavique-material-copy'), title = node('strong', '', name); title.title = name;
    const source = item.assetId || data.origin === 'asset' ? tr('Assets', '자산') : tr('Upload', '업로드');
    copy.append(title, node('small', '', [source, info.dimensions, info.duration, attachmentSize(attachmentBytes(item))].filter(Boolean).join(' · ')), node('small', 'synavique-material-state', info.state));
    card.append(visual, copy);
    if (draft) {
      const remove = actionButton('remove-attachment', '×', 'synavique-attachment-remove', tr(`Remove ${name}`, `${name} 첨부 제거`)); remove.dataset.attachmentId = item.localId; remove.disabled = busy(); remove.setAttribute('aria-label', remove.title); card.append(remove);
    }
    return card;
  }
  function closeAttachmentPreview({ focus = true } = {}) {
    const dialog = attachmentPreview, opener = attachmentPreviewOpener; attachmentPreview = null; attachmentPreviewOpener = null;
    if (dialog) { const video = dialog.querySelector('video'); if (video) { try { video.pause(); } catch {} video.removeAttribute('src'); } try { dialog.close(); } catch {} dialog.remove(); }
    if (focus && opener?.isConnected) opener.focus({ preventScroll: true });
  }
  function openAttachmentPreview(button) {
    const item = button.dataset.localId ? currentAttachments().find(value => value.localId === button.dataset.localId)
      : messages.flatMap(message => message.attachments || []).find(value => value.id === button.dataset.attachmentId);
    if (!item || !root) return;
    closeAttachmentPreview({ focus: false }); attachmentPreviewOpener = button;
    const data = item.descriptor || item, kind = item.kind || data.kind, info = attachmentInfo(item);
    const dialog = node('dialog', 'synavique-material-dialog'); attachmentPreview = dialog;
    const heading = node('header', 'synavique-material-heading'), title = node('h2', '', attachmentName(item)), close = actionButton('close-attachment-preview', tr('Close', '닫기')); heading.append(title, close);
    const body = node('div', 'synavique-material-body');
    const url = item.file ? localAttachmentURL(item) : attachmentMediaURL(data.fileUrl) || (item.assetId ? `/api/gallery/images/${encodeURIComponent(item.assetId)}/file` : '') || attachmentMediaURL(data.previewUrl);
    if (url && ['image', 'video'].includes(kind)) { const media = node(kind === 'video' ? 'video' : 'img', 'synavique-material-large'); media.src = url; if (kind === 'video') { media.controls = true; media.preload = 'metadata'; } else media.alt = attachmentName(item); body.append(media); }
    body.append(node('p', 'synavique-material-facts', [info.dimensions, info.duration, attachmentSize(attachmentBytes(item)), info.state].filter(Boolean).join(' · ')));
    if (info.summary) {
      const sectionFor = label => { const section = node('section', 'synavique-material-metadata'); section.append(node('h3', '', label)); body.append(section); return section; };
      for (const [label, value] of [[tr('Prompt', '프롬프트'), info.summary.positive], [tr('Negative prompt', '네거티브 프롬프트'), info.summary.negative]]) {
        if (typeof value === 'string' && value) sectionFor(label).append(node('pre', '', value.slice(0, 24000)));
      }
      const scalar = value => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
      const parameters = (Array.isArray(info.summary.parameters) ? info.summary.parameters : []).filter(value => typeof value?.label === 'string' && scalar(value.value) !== '').slice(0, 32);
      if (parameters.length) {
        const list = node('dl', 'synavique-material-parameters');
        for (const value of parameters) list.append(node('dt', '', value.label), node('dd', '', scalar(value.value)));
        sectionFor(tr('Generation settings', '생성 설정')).append(list);
      }
      const references = (Array.isArray(info.summary.references) ? info.summary.references : []).filter(value => typeof value === 'string' && value || value && typeof value === 'object').slice(0, 32);
      if (references.length) {
        const list = node('ul', 'synavique-material-models');
        for (const value of references) {
          const reference = typeof value === 'string' ? { name: value } : value, model = node('li'), name = string(reference.name || reference.air) || tr('Referenced model', '참조 모델');
          const heading = node('div', 'synavique-material-model-heading'); heading.append(node('strong', '', name));
          const kinds = { lora: 'LoRA', checkpoint: tr('Checkpoint', '체크포인트'), embedding: tr('Embedding', '임베딩'), hypernetwork: 'Hypernetwork' };
          if (reference.kind) { const kind = string(reference.kind), key = kind.toLowerCase(); heading.append(node('small', '', Object.hasOwn(kinds, key) ? kinds[key] : kind.charAt(0).toUpperCase() + kind.slice(1))); }
          model.append(heading);
          const facts = [[tr('Hash', '해시'), reference.hash], [tr('Algorithm', '알고리즘'), reference.algorithm], [tr('Model', '모델'), reference.modelId], [tr('Version', '버전'), reference.versionId], [tr('File', '파일'), reference.fileId], ['AIR', reference.air && reference.air !== name ? reference.air : '']].filter(([, value]) => scalar(value) !== '');
          if (facts.length) { const details = node('details', 'synavique-material-model-identity'), values = node('dl', 'synavique-material-parameters'); details.append(node('summary', '', tr('Model identity', '모델 식별 정보'))); for (const [label, value] of facts) values.append(node('dt', '', label), node('dd', '', scalar(value))); details.append(values); model.append(details); }
          list.append(model);
        }
        sectionFor(tr('Referenced models', '참조 모델')).append(list);
      }
    }
    dialog.append(heading, body); root.append(dialog); dialog.addEventListener('cancel', event => { event.preventDefault(); closeAttachmentPreview(); }, { signal: events.signal });
    try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); } close.focus();
  }
  function renderDraftAttachments() {
    if (!refs.attachments) return;
    const selected = currentAttachments();
    refs.attachments.hidden = !selected.length;
    const ids = new Set(selected.map(item => item.localId));
    for (const [id, value] of draftAttachmentNodes) if (!ids.has(id)) { value.node.remove(); draftAttachmentNodes.delete(id); }
    for (const [index, item] of selected.entries()) {
      const signature = JSON.stringify([item.localId, item.status, item.descriptor, item.media, busy(), getLocale()]);
      let record = draftAttachmentNodes.get(item.localId);
      if (!record || record.signature !== signature) { const card = attachmentCard(item, { draft: true }); record?.node.replaceWith(card); record = { node: card, signature }; draftAttachmentNodes.set(item.localId, record); }
      if (refs.attachments.children[index] !== record.node) refs.attachments.insertBefore(record.node, refs.attachments.children[index] || null);
    }
    refs.attach.disabled = busy(); refs.addFile.disabled = busy(); refs.fileInput.disabled = busy();
    refs.attachmentHint.hidden = !selected.length;
  }
  function stageAttachments(files) {
    if (busy()) return;
    const key = selectedId || '__new__', selected = [...currentAttachments()];
    for (const file of Array.from(files || [])) {
      const result = inspectAttachmentFile(file);
      const issue = result.error === 'name' ? tr('This filename is not supported.', '이 파일 이름은 지원하지 않습니다.')
        : result.error === 'type' ? tr('Choose PNG/JPEG/WebP/AVIF images, MP4/WebM/MOV videos or supported UTF-8 text files.', 'PNG/JPEG/WebP/AVIF 이미지, MP4/WebM/MOV 영상 또는 지원되는 UTF-8 텍스트 파일을 선택하세요.')
          : result.error ? tr('Images: up to 64 MiB; videos: up to 256 MiB; text: up to 1 MiB. Files cannot be empty.', '이미지 64 MiB, 영상 256 MiB, 텍스트 1 MiB 이하이며 빈 파일은 첨부할 수 없습니다.')
            : selected.length >= attachmentLimits.count ? tr('Attach up to 6 files per message.', '메시지마다 최대 6개까지 첨부할 수 있습니다.')
              : selected.reduce((total, item) => total + (item.file?.size || 0), 0) + file.size > attachmentLimits.totalBytes ? tr('Uploaded files can total up to 256 MiB per message.', '업로드 파일은 한 메시지에 합계 256 MiB까지 첨부할 수 있습니다.') : '';
      if (issue) { notify(`${file.name}: ${issue}`, 'error'); continue; }
      selected.push({ localId: String(++nextAttachmentId), file, kind: result.kind, uploadId: '', nextIndex: 0, attachmentId: '', roomId: '', status: '' });
    }
    attachmentDrafts.set(key, selected); renderComposer();
  }
  function stageAssetAttachments(items) {
    if (busy()) return false;
    const key = selectedId || '__new__', selected = [...currentAttachments()];
    for (const asset of items) {
      if (selected.some(item => item.assetId === asset.id)) continue;
      if (selected.length >= attachmentLimits.count) break;
      selected.push({ localId: String(++nextAttachmentId), assetId: asset.id, asset, kind: asset.mediaType, attachmentId: '', roomId: '', status: '' });
    }
    attachmentDrafts.set(key, selected); renderComposer(); return true;
  }
  async function uploadAttachments(id, items) {
    const completed = [];
    for (const item of items) {
      if (item.roomId !== id) { item.roomId = id; item.uploadId = ''; item.nextIndex = 0; item.attachmentId = ''; item.descriptor = null; }
      if (item.attachmentId) { completed.push(item.attachmentId); continue; }
      if (item.assetId) {
        item.status = 'checking'; renderDraftAttachments();
        const data = await request(`/rooms/${encodeURIComponent(id)}/attachments/assets`, { method: 'POST', body: { assetIds: [item.assetId] } });
        const descriptor = data.attachments?.[0]; if (!descriptor?.id || descriptor.assetId !== item.assetId) throw new Error(tr('The asset attachment did not match your selection.', '선택한 자산과 첨부 정보가 일치하지 않습니다.'));
        item.descriptor = descriptor; item.attachmentId = descriptor.id; item.status = 'ready'; completed.push(descriptor.id); renderDraftAttachments(); continue;
      }
      item.status = 'uploading'; renderDraftAttachments();
      if (!item.uploadId) {
        const data = await request(`/rooms/${encodeURIComponent(id)}/attachments`, { method: 'POST', body: { name: item.file.name, mime: item.file.type, size: item.file.size, chunkBytes: attachmentLimits.uploadChunkBytes } });
        item.uploadId = data.upload.id; item.chunkBytes = data.upload.chunkBytes || attachmentLimits.chunkBytes;
      }
      const chunkBytes = item.chunkBytes || attachmentLimits.chunkBytes, count = Math.ceil(item.file.size / chunkBytes);
      while (item.nextIndex < count) {
        const bytes = await readAttachmentChunk(item.file, item.nextIndex, chunkBytes, window.FileReader);
        await request(`/rooms/${encodeURIComponent(id)}/attachments/${encodeURIComponent(item.uploadId)}/chunks`, { method: 'POST', body: { index: item.nextIndex, dataBase64: attachmentChunkBase64(bytes, 0, globalThis.btoa, chunkBytes) } });
        item.nextIndex++;
      }
      item.status = 'checking'; renderDraftAttachments();
      const data = await request(`/rooms/${encodeURIComponent(id)}/attachments/${encodeURIComponent(item.uploadId)}/complete`, { method: 'POST', body: {} });
      item.descriptor = data.attachment; item.attachmentId = data.attachment.id; item.status = 'ready'; completed.push(item.attachmentId); renderDraftAttachments();
    }
    return completed;
  }
  async function exportRoom() {
    if (!selectedId || exporting || loadingRoom) return;
    const epoch = lifecycle, id = selectedId; exporting = true; renderHeading();
    let objectUrl;
    try {
      const data = await request(`/rooms/${encodeURIComponent(id)}/export`); if (!mounted(epoch)) return;
      if (typeof data.markdown !== 'string') throw new Error(tr('The export did not contain Markdown.', '내보낼 Markdown을 받지 못했습니다.'));
      objectUrl = URL.createObjectURL(new Blob([data.markdown], { type: 'text/markdown;charset=utf-8' }));
      const link = node('a'); link.href = objectUrl; link.download = string(data.filename).replace(/[\\/\x00-\x1f]/g, '_') || 'synavique-conversation.md'; link.hidden = true;
      root.append(link); link.click(); link.remove();
      notify(tr('Markdown export downloaded. This is the room record, not a native CLI session restore.', 'Markdown 기록을 내보냈습니다. 원문 기록이며 CLI 세션 복원은 아닙니다.'));
    } catch (error) { if (mounted(epoch) && error.name !== 'AbortError') setError(error.message); }
    finally { if (objectUrl) setTimeout(() => URL.revokeObjectURL(objectUrl), 1000); if (mounted(epoch)) { exporting = false; renderHeading(); } }
  }
  function renderInteractions() {
    if (!refs.interactions) return;
    const pending = Array.isArray(running?.interactions) ? running.interactions.filter(item => string(item?.id) && item.runId === running.id && ['permission', 'question'].includes(item.kind) && PROVIDERS.includes(item.provider)).slice(0, 8) : [];
    const active = new Set(pending.map(item => item.id));
    for (const [id, record] of interactionNodes) if (!active.has(id) || record.roomId !== selectedId) { record.card.remove(); interactionNodes.delete(id); }
    refs.interactions.hidden = !pending.length;
    for (const item of pending) {
      let record = interactionNodes.get(item.id);
      const signature = JSON.stringify(item);
      if (record && record.signature !== signature) { record.card.remove(); interactionNodes.delete(item.id); record = null; }
      if (!record) {
        const card = node('section', 'synavique-interaction'); card.dataset.interactionId = item.id; card.dataset.provider = item.provider;
        const heading = node('div', 'synavique-interaction-heading');
        heading.append(node('strong', 'synavique-interaction-provider', providerName(item.provider)),
          node('span', '', string(item.title) || (item.kind === 'permission' ? tr('Approval needed', '실행 승인 요청') : tr('Your answer is needed', '사용자 답변 필요'))));
        const detail = node('p', 'synavique-interaction-detail', string(item.detail)); detail.hidden = !detail.textContent;
        const tool = node('code', 'synavique-interaction-tool', string(item.toolName)); tool.hidden = !tool.textContent;
        card.append(heading, tool, detail);
        record = { card, signature, roomId: selectedId, request: item, fields: [], sending: false, error: '' };
        if (item.kind === 'question') for (const [index, question] of (Array.isArray(item.questions) ? item.questions : []).slice(0, 4).entries()) {
          const group = node('div', 'synavique-interaction-question'), label = node('label', '', string(question.question));
          const fieldId = 'syn-question-' + item.id + '-' + index;
          const options = Array.isArray(question.options) ? question.options.filter(option => string(option?.label)).slice(0, 20) : [];
          const answer = node('input'); answer.type = 'text'; answer.id = fieldId; answer.maxLength = 2000; answer.autocomplete = 'off'; answer.spellcheck = false;
          const allowFreeText = question.allowFreeText !== false; answer.hidden = !allowFreeText;
          answer.placeholder = options.length ? tr('Or type an answer', '직접 답변 입력') : tr('Type your answer', '답변 입력'); label.htmlFor = fieldId;
          group.append(label);
          let choice;
          if (options.length) {
            choice = node('select'); choice.setAttribute('aria-label', string(question.header) || string(question.question));
            if (!allowFreeText) { choice.id = fieldId + '-choice'; label.htmlFor = choice.id; }
            const empty = node('option', '', tr('Choose an answer…', '답변 선택…')); empty.value = ''; choice.append(empty);
            for (const option of options) { const entry = node('option', '', string(option.label) + (option.description ? ' — ' + string(option.description) : '')); entry.value = option.label; choice.append(entry); }
            choice.addEventListener('change', () => { if (choice.value) answer.value = ''; }, { signal: events.signal });
            answer.addEventListener('input', () => { if (answer.value) choice.value = ''; }, { signal: events.signal });
            group.append(choice);
          }
          group.append(answer); card.append(group); record.fields.push({ id: question.id, answer, choice, allowFreeText });
        }
        const actions = node('div', 'synavique-interaction-actions');
        const allow = actionButton('interaction-reply', item.kind === 'permission' ? tr('Allow once', '이번 호출만 허용') : tr('Send answer', '답변 보내기'), 'is-primary');
        allow.dataset.interactionId = item.id; allow.dataset.decision = item.kind === 'permission' ? 'allow' : 'answer';
        const deny = actionButton('interaction-reply', item.kind === 'permission' ? tr('Deny', '거부') : tr('Skip', '건너뛰기'));
        deny.dataset.interactionId = item.id; deny.dataset.decision = 'deny';
        const scope = node('span', 'synavique-interaction-scope', item.kind === 'permission' ? tr('This call only · does not save an allow rule', '이번 호출에만 적용 · 영구 허용 규칙은 저장하지 않습니다') : tr('Sent only to this waiting CLI request', '대기 중인 이 CLI 요청에만 전달합니다'));
        record.status = node('p', 'synavique-interaction-status'); record.status.setAttribute('role', 'status'); record.status.hidden = true;
        actions.append(allow, deny, scope); card.append(actions, record.status);
        interactionNodes.set(item.id, record);
      }
      for (const control of record.card.querySelectorAll('button,input,select')) control.disabled = record.sending || stopping;
      record.status.textContent = record.sending ? tr('Sending your decision…', '선택을 전달하고 있습니다…') : record.error;
      record.status.hidden = !record.status.textContent;
      if (record.card.parentElement !== refs.interactions) refs.interactions.append(record.card);
    }
  }
  async function replyToInteraction(id, decision) {
    const record = interactionNodes.get(id), item = record?.request;
    if (!record || record.sending || stopping || !running || item.runId !== running.id || record.roomId !== selectedId) return;
    const body = { runId: item.runId, decision };
    if (decision === 'answer') {
      body.answers = Object.fromEntries(record.fields.map(field => [field.id, (field.allowFreeText ? field.answer.value.trim() : '') || field.choice?.value || '']));
      if (!record.fields.length || Object.values(body.answers).some(value => !value)) {
        record.error = tr('Answer each question or skip this request.', '각 질문에 답하거나 이 요청을 건너뛰세요.'); renderInteractions(); return;
      }
    }
    const epoch = lifecycle, roomId = selectedId, runId = running.id;
    record.sending = true; record.error = ''; renderInteractions();
    try {
      await request('/rooms/' + encodeURIComponent(roomId) + '/interactions/' + encodeURIComponent(id), { method: 'POST', body });
      if (!mounted(epoch) || selectedId !== roomId || running?.id !== runId) return;
      deltaRevision++;
      running = { ...running, interactions: (running.interactions || []).filter(item => item.id !== id) };
      renderInteractions();
    } catch (error) {
      if (mounted(epoch) && selectedId === roomId && running?.id === runId && interactionNodes.get(id) === record) { record.error = error.message; void refreshRoom(); }
    } finally {
      if (mounted(epoch) && interactionNodes.get(id) === record) { record.sending = false; renderInteractions(); }
    }
  }
  function renderComposer() {
    renderInteractions();
    if (!refs.send) return;
    for (const button of refs.health.querySelectorAll('[data-syn-action="cli-login"]')) button.disabled = busy() || Boolean(loginPending) || !provider(button.dataset.provider)?.installed;
    for (const button of refs.targets.querySelectorAll('[data-target]')) button.setAttribute('aria-pressed', String(button.dataset.target === target));
    refs.review.checked = automaticEnabled();
    refs.review.disabled = busy() || singleOnly();
    for (const button of refs.followupModes.children) {
      const mode = button.dataset.mode; button.setAttribute('aria-pressed', String(mode === followupMode)); button.disabled = busy() || singleOnly() || !supportsFollowupMode(mode);
      button.title = supportsFollowupMode(mode) ? discussionDescription(mode) : tr('Restart the updated local server to use this conversation mode.', '업데이트된 로컬 서버를 재시작하면 이 방식을 사용할 수 있습니다.');
    }
    refs.automaticLimit.value = String(automaticLimit); refs.automaticLimit.disabled = !automaticEnabled() || busy();
    refs.automaticLimit.title = discussionDescription();
    for (const option of refs.automaticLimit.options) option.textContent = option.value;
    for (const button of refs.targets.querySelectorAll('[data-target]')) button.disabled = busy();
    refs.send.disabled = busy() || quickDirty || loadingRoom || Boolean(selectedId && !room) || (!currentDraft().trim() && !currentAttachments().length) || !isReady() || automaticEnabled() && !supportsFollowupMode();
    refs.send.textContent = sending ? tr('Sending…', '보내는 중…') : tr('Send', '보내기');
    refs.stop.hidden = !running; refs.stop.disabled = stopping;
    refs.stop.textContent = stopping ? tr('Stopping…', '중지 중…') : tr('Stop', '중지');
    refs.composer.setAttribute('aria-busy', String(busy()));
    renderDraftAttachments();
    let help = tr('Enter to send · Shift+Enter for a new line', 'Enter로 보내기 · Shift+Enter로 줄바꿈');
    if (singleOnly()) help = tr('Individual work · follows the room file and command permissions and AWIW approval policy.', '개별 작업 · 방의 파일·명령 권한과 AWIW 승인 설정을 따릅니다.');
    else if (review && !supportsFollowupMode()) help = tr('Restart the updated local server, or select Discussion to use the current server.', '업데이트된 서버를 재시작하거나 현재 서버에서 사용할 상호 논의를 선택하세요.');
    else if (quickDirty) help = tr('Apply or cancel the pending model change before sending.', '모델 변경을 적용하거나 취소한 뒤 메시지를 보내세요.');
    else if (topics?.isRunning(selectedId)) help = tr('Finish or stop organizing points before sending a new message.', '논점 정리를 마치거나 중지한 뒤 새 메시지를 보내세요.');
    else if (saving) help = tr('Saving conversation settings…', '대화 설정을 저장하고 있습니다…');
    else if (!health && !healthError) help = tr('Checking CLI readiness…', 'CLI 준비 상태를 확인하고 있습니다…');
    else if (!isReady()) {
      const missing = requiredProviders().filter(id => !providerReady(id)).map(providerName).join(', ');
      const selected = effectiveTarget();
      help = review && selected !== 'both' && providerReady(selected)
        ? tr(`Automatic follow-up needs both AIs. ${missing} is not ready. Turn off Automatic follow-up to use ${providerName(selected)} only, or check ${missing} CLI sign-in and refresh status.`,
          `자동 대화에는 두 AI가 모두 필요합니다. ${missing} 연결이 준비되지 않았습니다. ${providerName(selected)}만 사용하려면 자동 대화를 끄거나, ${missing} CLI 로그인 확인 후 상태를 새로고침하세요.`)
        : `${missing} · ${tr('Check installation and sign-in in the CLI, then refresh status.', 'CLI 설치·로그인 상태를 확인한 뒤 상태를 새로고침하세요.')}`;
    }
    else if (review) {
      const both = effectiveTarget() === 'both', initial = both ? 2 : 1, total = initial + automaticLimit;
      const who = both ? tr('Both AIs', '두 AI') : `@${providerName(effectiveTarget())}`;
      help = tr(`${who} · up to ${total} replies (${automaticLimit} automatic extra). The AIs can ask each other to check concrete points and finish early. The room file permission applies to every reply; native tool limits and both plan limits apply.`,
        `${who} · 답변 최대 ${total}개(자동 추가 ${automaticLimit}개). 서로 구체적인 확인을 요청하며 더할 내용이 없으면 한도 전에 끝납니다. 방의 파일 권한은 모든 답변에 적용하며 원본 도구 제한과 두 CLI 구독 한도를 따릅니다.`);
    }
    const task = resolveTaskPolicy({ content: currentDraft(), target: effectiveTarget(), settings: normalizeSettings(room?.settings || defaultConfig?.defaults), automaticLimit: automaticEnabled() ? automaticLimit : 0 });
    const taskHelp = taskPermissionHint(task);
    if (running) {
      const activeHint = running.task ? taskPermissionHint(running.task) : tr('Task permissions unavailable', '작업 권한 정보 없음');
      refs.composerHelp.textContent = [tr(`Current run: ${activeHint}`, `진행 중: ${activeHint}`),
        currentDraft().trim() ? tr(`Next message: ${taskHelp}`, `다음 메시지: ${taskHelp}`) : '',
        tr('Stop this run before sending new instructions.', '새 지시를 보내려면 현재 작업을 중지하세요.')].filter(Boolean).join(' · ');
    } else refs.composerHelp.textContent = [taskHelp, help].filter(Boolean).join(' · ');
    refs.composerHelp.title = [review ? discussionDescription() : '', review || effectiveTarget() !== 'claude' ? codexHistoryDescription() : ''].filter(Boolean).join(' ');
    refs.composerHelp.dataset.important=String(!isReady()||quickDirty||saving||Boolean(running)||topics?.isRunning(selectedId)||review&&!supportsFollowupMode());
    refs.composerHint.textContent = running ? tr('Stop or wait for the current replies before sending a new message.', '진행 중인 답변을 중지하거나 끝날 때까지 기다린 뒤 새 메시지를 보내세요.') : refs.composerHelp.dataset.important === 'true' ? refs.composerHelp.textContent : tr('Enter to send · Shift+Enter for a new line', 'Enter로 보내기 · Shift+Enter로 줄바꿈');
    refs.composerHint.dataset.important = refs.composerHelp.dataset.important;
    refs.composerHint.hidden = refs.composerHelp.dataset.important !== 'true';
    refs.send.title = !isReady() ? help : '';
    const appApproval = normalizeSettings(room?.settings || defaultConfig?.defaults).permissions.appApproval;
    refs.appApprovalButton.textContent = `AWIW · ${appApprovalLabel(appApproval)}`;
    refs.appApprovalButton.dataset.policy = appApproval;
    refs.appApprovalButton.title = tr(`AWIW MCP approvals: ${appApprovalLabel(appApproval)}. Open ${selectedId ? 'conversation settings' : 'defaults for new conversations'}. Deletion, installation and external uploads still need individual confirmation.`,
      `AWIW MCP 승인: ${appApprovalLabel(appApproval)}. ${selectedId ? '대화 설정' : '새 대화 기본 설정'} 열기. 삭제·설치·외부 업로드는 계속 개별 확인합니다.`);
    refs.appApprovalButton.setAttribute('aria-label', refs.appApprovalButton.title);
    refs.appApprovalButton.disabled = loadingRoom || saving || quickSaving;
    refs.settingsSave.disabled = saving || quickSaving || quickDirty || Boolean(roomMutation) || Boolean(running) || !selectedId || !formDraft()?.dirty || invalidSelection('room') || commandRuleIssues().invalid.length > 0;
    refs.settingsSave.textContent = saving ? tr('Saving…', '저장 중…') : tr('Save settings', '설정 저장');
    refs.settingsBusy.hidden = !running;
    refs.settingsFields.disabled = !room || saving || quickSaving || quickDirty || Boolean(roomMutation);
    for (const button of refs.roomList.querySelectorAll('[data-syn-action="delete-room"], [data-syn-action="restore-room"]')) {
      const active = button.dataset.synAction === 'delete-room' && (rooms.find(item => item.id === button.dataset.roomId)?.running || selectedId === button.dataset.roomId && running);
      button.disabled = Boolean(roomMutation) || sending || saving || quickSaving || Boolean(active);
    }
    renderHeading(); renderQuick(); renderCommandCandidates();
  }
  function loadSettingsForm() {
    if (!refs.settingsForm) return;
    const draft = formDraft();
    const settings = normalizeSettings(draft?.settings || room?.settings);
    const form = refs.settingsForm;
    const set = (name, value) => { form.elements.namedItem(name).value = value; };
    set('title', draft?.title ?? string(room?.title)); set('note', draft?.note ?? string(room?.note));
    set('projectPath', settings.projectPath); set('mode', settings.permissions.mode);
    form.elements.namedItem('web').checked = settings.permissions.web;
    set('allowedDirectories', settings.permissions.allowedDirectories.join('\n'));
    set('allowedCommands', settings.permissions.commands.join('\n')); set('mcpTools', settings.permissions.mcpTools.join('\n')); set('appApproval', settings.permissions.appApproval);
    renderAiControls('room');
    for (const id of PROVIDERS) { set(`model-${id}`, settings.models[id]); set(`reasoning-${id}`, settings.reasoning[id]); set(`command-${id}`, settings.commands[id]); }
    refs.settingsFields.disabled = !room || saving || quickSaving || quickDirty;
    refs.settingsEmpty.hidden = Boolean(room);
    refs.settingsStatus.textContent = draft?.dirty ? tr('Unsaved changes', '저장하지 않은 변경 사항') : '';
    renderComposer();
  }
  function captureSettings(event) {
    if (event?.target?.matches?.('[data-command-candidate]')) return;
    if (!room) return;
    const form = refs.settingsForm;
    const value = name => string(form.elements.namedItem(name)?.value);
    settingDrafts.set(selectedId, { dirty: true, title: value('title'), note: value('note'), settings: {
      ...normalizeSettings(room.settings), projectPath: value('projectPath').trim(),
      models: Object.fromEntries(PROVIDERS.map(id => [id, value('model-' + id).trim()])),
      reasoning: Object.fromEntries(PROVIDERS.map(id => [id, value('reasoning-' + id)])),
      permissions: { mode: value('mode') === 'work' ? 'work' : 'read', web: form.elements.namedItem('web').checked, appApproval: appApprovalValue(value('appApproval')),
        allowedDirectories: lines(value('allowedDirectories')), commands: lines(value('allowedCommands')), mcpTools: lines(value('mcpTools')) },
      commands: Object.fromEntries(PROVIDERS.map(id => [id, value('command-' + id).trim()])),
    } });
    refs.settingsStatus.textContent = tr('Unsaved changes', '저장하지 않은 변경 사항'); renderAiControls('room'); renderComposer();
  }
  function commandProjectChanged() {
    return Boolean(room && folderKey(formDraft()?.settings?.projectPath ?? room.settings.projectPath) !== folderKey(room.settings.projectPath));
  }
  function commandRuleIssues() {
    const rules = lines(refs.settingsForm?.elements.namedItem('allowedCommands')?.value).map((command, index) => ({ ...inspectCommandRule(command), index }));
    return { invalid: rules.filter(rule => !rule.valid), legacy: rules.filter(rule => rule.kind === 'legacy-pattern') };
  }
  function renderCommandCandidates() {
    if (!refs.commandCandidatesList) return;
    const state = commandCandidateDrafts.get(selectedId), projectChanged = commandProjectChanged();
    const applicable = Boolean(state?.result && state.projectKey === folderKey(room?.settings?.projectPath));
    const locked = !room || busy() || quickDirty || projectChanged || state?.loading;
    const existing = new Set(lines(refs.settingsForm.elements.namedItem('allowedCommands')?.value));
    const issues = commandRuleIssues();
    refs.commandRulesStatus.textContent = issues.invalid.length ? issues.invalid.map(issue => `${tr('Entry', '항목')} ${issue.index + 1}: ${issue.message}`).join('\n')
      : issues.legacy.length ? tr(`${issues.legacy.length} command pattern(s) kept as entered. Patterns may allow additional arguments or a wider command scope; project candidates add individual commands.`, `명령 패턴 ${issues.legacy.length}개를 입력한 그대로 유지합니다. 패턴은 추가 인자나 더 넓은 명령 범위를 허용할 수 있으며 프로젝트 후보는 개별 명령만 추가합니다.`) : '';
    refs.commandRulesStatus.classList.toggle('is-error', issues.invalid.length > 0);
    refs.commandRulesStatus.hidden = !refs.commandRulesStatus.textContent;
    refs.commandCandidatesLoad.disabled = Boolean(locked);
    refs.commandCandidatesLoad.textContent = state?.loading ? tr('Reading project…', '프로젝트 확인 중…') : tr('Read project command candidates', '프로젝트 명령 후보 불러오기');
    refs.commandCandidatesStatus.textContent = projectChanged ? tr('Save the project folder change before reading or adding candidates.', '프로젝트 폴더 변경을 먼저 저장한 뒤 후보를 불러오거나 추가하세요.')
      : state?.error || (state?.loading ? tr('Reading saved project configuration. No commands are executed.', '저장된 프로젝트 설정을 읽습니다. 명령은 실행하지 않습니다.')
        : state?.result && !applicable ? tr('The saved project changed. Read its command candidates again.', '저장된 프로젝트가 바뀌었습니다. 명령 후보를 다시 불러오세요.') : state?.notice || '');
    refs.commandCandidatesStatus.classList.toggle('is-error', Boolean(state?.error && !projectChanged));
    const focused = refs.commandCandidatesList.contains(document.activeElement) ? document.activeElement.dataset.commandCandidate : null;
    refs.commandCandidatesList.replaceChildren(); refs.commandCandidatesWarnings.replaceChildren();
    refs.commandCandidatesProject.textContent = applicable ? state.result.projectPath : '';
    refs.commandCandidatesProject.hidden = !refs.commandCandidatesProject.textContent;
    refs.commandCandidatesNote.textContent = applicable ? state.result.providerNote : '';
    refs.commandCandidatesNote.hidden = !refs.commandCandidatesNote.textContent;
    let selectedCount = 0;
    if (applicable) {
      for (const candidate of state.result.candidates) {
        const added = existing.has(candidate.command), choice = node('label', 'synavique-command-candidate'), checkbox = input('checkbox', 'candidate-command');
        checkbox.dataset.commandCandidate = candidate.id; checkbox.checked = state.selected.has(candidate.id); checkbox.disabled = Boolean(locked || added);
        if (checkbox.checked && !added) selectedCount++;
        const copy = node('span'), command = node('code', '', candidate.command), purpose = node('span', '', candidate.purpose), source = node('small', '', `${tr('Source', '출처')}: ${candidate.source}${candidate.script ? ` · scripts.${candidate.script}` : ''}`);
        copy.append(command, purpose, source);
        if (candidate.description) copy.append(node('small', '', candidate.description));
        if (added) copy.append(node('small', 'synavique-command-added', tr('Already in the command draft', '기존 명령 초안에 포함됨')));
        choice.append(checkbox, copy); refs.commandCandidatesList.append(choice);
      }
      if (!state.result.candidates.length) refs.commandCandidatesList.append(node('p', 'synavique-field-help', tr('No supported local command candidates were found.', '지원하는 로컬 명령 후보가 없습니다.')));
      for (const warning of state.result.warnings) refs.commandCandidatesWarnings.append(node('li', '', warning));
    }
    refs.commandCandidatesWarnings.hidden = !refs.commandCandidatesWarnings.children.length;
    refs.commandCandidatesAdd.hidden = !applicable || !state.result.candidates.length;
    refs.commandCandidatesAdd.disabled = Boolean(locked || !selectedCount);
    refs.commandCandidatesAdd.textContent = selectedCount ? tr(`Add ${selectedCount} selected to draft`, `선택한 ${selectedCount}개를 초안에 추가`) : tr('Add selected to draft', '선택한 명령을 초안에 추가');
    if (focused !== null) [...refs.commandCandidatesList.querySelectorAll('[data-command-candidate]')].find(control => control.dataset.commandCandidate === focused)?.focus();
  }
  async function loadCommandCandidates() {
    if (!room || busy() || quickDirty || commandProjectChanged()) return;
    commandCandidatesController?.abort(); const controller = commandCandidatesController = new AbortController();
    const epoch = lifecycle, id = selectedId, revision = ++commandCandidatesRevision, projectKey = folderKey(room.settings.projectPath);
    const saved = commandCandidateDrafts.get(id), previous = saved?.projectKey === projectKey ? saved : null;
    const state = { ...previous, projectKey, selected: new Set(previous?.selected || []), loading: true, error: '', notice: '' };
    commandCandidateDrafts.set(id, state); renderCommandCandidates();
    const current = () => mounted(epoch) && selectedId === id && revision === commandCandidatesRevision && projectKey === folderKey(room?.settings?.projectPath);
    try {
      const result = await request(`/rooms/${encodeURIComponent(id)}/command-candidates`, { signal: controller.signal });
      if (!current()) return;
      const seen = new Set(), candidates = (Array.isArray(result?.candidates) ? result.candidates : []).filter(candidate => {
        if (!string(candidate?.id) || !string(candidate?.command).trim() || !inspectCommandRule(candidate.command, { exact: true }).valid || seen.has(candidate.id)) return false;
        seen.add(candidate.id); return true;
      }).slice(0, 100).map(candidate => ({ id: candidate.id, command: candidate.command.trim(), purpose: string(candidate.purpose), source: string(candidate.source), script: string(candidate.script), description: string(candidate.description) }));
      state.selected = new Set(candidates.filter(candidate => previous?.selected?.has(candidate.id) && previous?.result?.candidates.some(old => old.id === candidate.id && old.command === candidate.command)).map(candidate => candidate.id));
      state.result = { projectPath: string(result?.projectPath), candidates, warnings: Array.isArray(result?.warnings) ? result.warnings.filter(value => typeof value === 'string') : [], providerNote: string(result?.providerNotes?.claude) };
    } catch (error) { if (current() && error.name !== 'AbortError') state.error = error.message; }
    finally { state.loading = false; if (current()) renderCommandCandidates(); }
  }
  function addCommandCandidates() {
    const state = commandCandidateDrafts.get(selectedId);
    if (!room || busy() || quickDirty || state?.loading || !state?.result || commandProjectChanged() || state.projectKey !== folderKey(room.settings.projectPath)) return;
    const control = refs.settingsForm.elements.namedItem('allowedCommands'), existing = new Set(lines(control.value));
    const chosen = [...new Set(state.result.candidates.filter(candidate => state.selected.has(candidate.id) && !existing.has(candidate.command)).map(candidate => candidate.command))];
    if (!chosen.length) return;
    if (existing.size + chosen.length > 40) { state.error = tr('Keep the command list to 40 entries. Remove an entry before adding more.', '명령 목록은 40개까지 추가할 수 있습니다. 기존 항목을 정리한 뒤 추가하세요.'); renderCommandCandidates(); return; }
    control.value += `${control.value && !/\n$/.test(control.value) ? '\n' : ''}${chosen.join('\n')}`;
    state.selected.clear(); state.error = ''; state.notice = tr('Added to the command draft. Nothing runs or applies until you save settings.', '명령 초안에 추가했습니다. 설정을 저장하기 전에는 실행하거나 적용하지 않습니다.');
    captureSettings();
  }
  function refreshHealth({ quiet = false, refreshUsage: includeUsage = true } = {}) {
    if (!root) return;
    if (includeUsage) void refreshUsage();
    if (healthPending?.id === selectedId) return healthPending.promise;
    healthController?.abort(); const controller = healthController = new AbortController();
    const epoch = lifecycle, id = selectedId, revision = ++healthRevision;
    const current = () => mounted(epoch) && id === selectedId && revision === healthRevision;
    const pending = { id, promise: null }; healthPending = pending; healthCheckedAt = Date.now();
    checkingHealth = true; healthError = ''; if (!quiet) health = null; renderHealth();
    pending.promise = (async () => {
      try {
        const data = await request(`/health?${id ? `roomId=${encodeURIComponent(id)}&` : ''}refresh=1`, { signal: controller.signal });
        if (current()) health = { ...data, providers: Array.isArray(data.providers) ? data.providers : [] };
      } catch (error) { if (current() && error.name !== 'AbortError') { healthError = error.message; health = null; } }
      finally {
        if (healthPending === pending) healthPending = null;
        if (current()) { checkingHealth = false; renderHealth(); }
      }
    })();
    return pending.promise;
  }
  function refreshBackgroundHealth() {
    if (root && !document.hidden && Date.now() - healthCheckedAt >= 30000) void refreshHealth({ quiet: true, refreshUsage: false });
  }
  async function refreshUsage({ refresh = true } = {}) {
    if (!root) return;
    usageController?.abort(); const controller = usageController = new AbortController();
    const epoch = lifecycle, id = selectedId, revision = ++usageRevision;
    const current = () => mounted(epoch) && id === selectedId && revision === usageRevision;
    usageLoading = true; usageError = ''; renderHealth();
    try {
      const query = new URLSearchParams(); if (id) query.set('roomId', id); if (refresh) query.set('refresh', '1');
      const data = await request(`/usage${query.size ? `?${query}` : ''}`, { signal: controller.signal });
      if (current()) usage = { ...data, providers: Array.isArray(data.providers) ? data.providers : [] };
    } catch (error) { if (current() && error.name !== 'AbortError') { usageError = error.message; usage = null; } }
    finally { if (current()) { usageLoading = false; renderHealth(); } }
  }
  async function refreshRooms({ initial = false } = {}) {
    if (!root) return;
    const epoch = lifecycle, revision = ++listRevision;
    if (initial) { loadingRooms = true; renderRooms(); }
    try {
      const data = await request('/rooms'); if (!mounted(epoch) || revision !== listRevision) return;
      rooms = Array.isArray(data.rooms) ? data.rooms : []; listError = '';
      if (initial && selectedId && !rooms.some(item => item.id === selectedId)) clearSelectedRoom();
      if (initial && !selectedId && rooms.length && selectInitialRoom) await selectRoom(rooms[0].id);
      else if (initial && selectedId && rooms.some(item => item.id === selectedId)) await selectRoom(selectedId);
    } catch (error) { if (mounted(epoch) && revision === listRevision && error.name !== 'AbortError') listError = error.message; }
    finally { if (mounted(epoch) && revision === listRevision) { loadingRooms = false; renderRooms(); } }
  }
  async function refreshTrash() {
    if (!root) return;
    const epoch = lifecycle, revision = ++trashRevision;
    loadingTrash = true; trashError = ''; renderRooms();
    try {
      const data = await request('/trash');
      if (mounted(epoch) && revision === trashRevision) trashedRooms = Array.isArray(data.rooms) ? data.rooms : [];
    } catch (error) { if (mounted(epoch) && revision === trashRevision && error.name !== 'AbortError') trashError = error.message; }
    finally { if (mounted(epoch) && revision === trashRevision) { loadingTrash = false; renderRooms(); } }
  }
  function clearSelectedRoom() {
    titleEdit = null; titleComposing = false;
    commandCandidatesController?.abort(); commandCandidatesRevision++;
    picker.cancel(); closeQuick({ force: true, focus: false }); closeStream(); roomRevision++;
    roomConfigController?.abort(); roomConfigRevision++; roomConfig = null; roomConfigLoading = false; roomConfigError = '';
    for (const task of detailRequests.values()) task.controller.abort(); detailRequests.clear(); parentMessages.clear();
    timelineRangeRevision++; timelinePage = null; timelineAnchor = ''; loadingEarlier = false;
    selectedId = ''; room = null; messages = []; running = false; loadingRoom = false;
    topics?.selectRoom('');
    activity = ''; roomError = ''; streamState = ''; highlightId = ''; deltaRevision = 0;
    mediaPreviews.reset(); messageNodes.clear(); refs.messageList.replaceChildren(); refs.prompt.value = currentDraft(); resizePrompt();
    loadSettingsForm(); renderMessages(); renderNotice(); renderComposer(); void refreshHealth();
  }
  async function mutateRoom(id, restore = false) {
    if (!root || !id || roomMutation || sending || saving || quickSaving) return;
    if (!restore && (selectedId === id && running || rooms.find(item => item.id === id)?.running)) return;
    const epoch = lifecycle;
    roomMutation = `${restore ? 'restore' : 'delete'}:${id}`;
    // An older list/search response must not bring a removed room back.
    listRevision++; trashRevision++; searchRevision++; searchController?.abort(); clearTimeout(searchTimer);
    loadingRooms = false; loadingTrash = false; searching = false;
    picker.cancel(); renderRooms(); renderComposer();
    try {
      const data = await request(`/rooms/${encodeURIComponent(id)}${restore ? '/restore' : ''}`, { method: restore ? 'POST' : 'DELETE', body: {} });
      if (!mounted(epoch)) return;
      listRevision++; trashRevision++;
      trashedRooms = trashedRooms.filter(item => item.id !== id);
      searchResults = searchResults.filter(item => item.roomId !== id);
      if (restore) {
        rooms = [data.room, ...rooms.filter(item => item.id !== id)];
        showingTrash = false; searchQuery = ''; searchResults = []; refs.search.value = '';
        await selectRoom(id);
        notify(tr('Conversation restored.', '대화를 복구했습니다.'));
      } else {
        rooms = rooms.filter(item => item.id !== id);
        if (selectedId === id) {
          clearSelectedRoom();
          const next = [...rooms].sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0))[0];
          if (next) await selectRoom(next.id);
        }
        notify(tr('Moved to trash. You can restore it from Trash.', '휴지통으로 이동했습니다. 휴지통에서 복구할 수 있습니다.'));
      }
      if (searchQuery.trim()) void search();
      void refreshRooms();
    } catch (error) {
      if (mounted(epoch) && error.name !== 'AbortError') { setError(error.message); notify(error.message, 'error'); }
    } finally {
      if (mounted(epoch)) { roomMutation = ''; renderRooms(); renderComposer(); }
    }
  }
  function scheduleRefresh(reconcile = false) {
    reconcileStreaming ||= reconcile;
    clearTimeout(refreshTimer); refreshTimer = setTimeout(() => void refreshRoom(), 140);
  }
  async function refreshRoom({ latest = false } = {}) {
    if (!selectedId || !root) return;
    if (latest) { timelineRangeRevision++; timelineAnchor = ''; timelinePage = null; }
    if (roomRefreshPending) { roomRefreshAgain = true; return; }
    const epoch = lifecycle, id = selectedId, revision = roomRevision, rangeRevision = timelineRangeRevision, atDelta = deltaRevision, atTitle = titleRevision, reconcile = reconcileStreaming;
    reconcileStreaming = false; roomRefreshPending = true;
    const window = timelinePage?.firstSeq ? { fromSeq: timelinePage.firstSeq, ...(timelinePage.hasMoreAfter ? { toSeq: timelinePage.lastSeq } : {}) } : timelineAnchor ? { aroundId: timelineAnchor } : {};
    try {
      const data = await request('/rooms/' + encodeURIComponent(id) + timelineQuery(window));
      if (!mounted(epoch) || selectedId !== id || revision !== roomRevision) return;
      if (atTitle !== titleRevision) { roomRefreshAgain = true; return; }
      if (rangeRevision !== timelineRangeRevision) { roomRefreshAgain = true; reconcileStreaming ||= reconcile; return; }
      room = data.room;
      const stale = atDelta !== deltaRevision, live = stale ? messages.filter(item => item.live) : [];
      if (!stale) running = data.running || false;
      applyTimeline(data, { keepStreaming: Boolean(running && (!reconcile || stale)) });
      if (stale && !timelinePage?.hasMoreAfter) {
        const ids = new Set(messages.map(item => item.id)); messages.push(...live.filter(item => !ids.has(item.id)));
      }
      const index = rooms.findIndex(item => item.id === id);
      if (index >= 0) rooms[index] = { ...rooms[index], ...room, running: Boolean(running) };
      renderMessages(); renderRooms(); renderComposer();
    } catch (error) { if (mounted(epoch) && selectedId === id && error.name !== 'AbortError') setError(error.message); }
    finally {
      if (mounted(epoch) && revision === roomRevision) { roomRefreshPending = false; if (roomRefreshAgain) { roomRefreshAgain = false; scheduleRefresh(); } }
    }
  }
  function closeStream() {
    stream?.close(); stream = null; clearInterval(fallbackTimer); fallbackTimer = null;
    clearTimeout(refreshTimer); roomRefreshPending = false; roomRefreshAgain = false; reconcileStreaming = false;
    clearTimeout(messageRenderTimer); messageRenderTimer = null; lastStreamRender = 0; dirtyMessageIds.clear(); pendingFullRender = false;
  }
  function openStream(id) {
    closeStream();
    if (!root || !id) return;
    const epoch = lifecycle;
    const live = () => mounted(epoch) && id === selectedId;
    const fallback = () => { if (!fallbackTimer) fallbackTimer = setInterval(() => { if (live() && !document.hidden) void refreshRoom(); }, 4000); };
    if (typeof EventSource !== 'function') { streamState = tr('Live connection unavailable; refreshing saved messages.', '실시간 연결을 사용할 수 없어 저장된 대화를 주기적으로 확인합니다.'); fallback(); return; }
    stream = new EventSource(`${API}/rooms/${encodeURIComponent(id)}/events`);
    const source = stream;
    source.onopen = () => { if (live()) { streamState = ''; clearInterval(fallbackTimer); fallbackTimer = null; scheduleRefresh(true); renderHeading(); } };
    source.onerror = () => { if (live()) { streamState = tr('Reconnecting… Saved messages remain available.', '다시 연결 중… 저장된 대화는 유지됩니다.'); fallback(); renderHeading(); } };
    const listen = (name, callback) => source.addEventListener(name, event => {
      if (!live()) return;
      let data = {}; try { data = JSON.parse(event.data || '{}'); } catch { return; }
      callback(data);
    });
    listen('changed', () => { scheduleRefresh(); });
    listen('topics-changed', () => { void topics?.refresh(); });
    listen('deleted', () => {
      if (roomMutation === `delete:${id}`) return;
      listRevision++; searchRevision++; searchController?.abort(); clearTimeout(searchTimer);
      rooms = rooms.filter(item => item.id !== id); searchResults = searchResults.filter(item => item.roomId !== id); searching = false;
      clearSelectedRoom(); renderRooms();
      notify(tr('This conversation was moved to trash.', '이 대화가 휴지통으로 이동했습니다.'));
      void refreshRooms({ initial: true }); if (showingTrash) void refreshTrash();
    });
    listen('delta', data => {
      if (!string(data.messageId) || typeof data.text !== 'string') return;
      if (timelinePage?.hasMoreAfter && !messages.some(item => item.id === data.messageId)) { refs.latest.hidden = false; return; }
      const item = liveMessage(data);
      if (['complete', 'error', 'cancelled'].includes(item.status) && !['complete', 'error', 'cancelled'].includes(data.status)) return;
      if (typeof data.content === 'string') item.content = data.content;
      else if (Number.isInteger(data.offset) && Number.isInteger(data.endOffset)) {
        const current = string(item.content), valid = data.offset >= 0 && data.endOffset === data.offset + data.text.length;
        if (!valid || data.offset > current.length) { scheduleRefresh(true); return; }
        if (data.endOffset <= current.length) return;
        item.content = current + data.text.slice(Math.max(0, current.length - data.offset));
      } else item.content = string(item.content) + data.text;
      deltaRevision++;
      if (data.usage && typeof data.usage === 'object') item.usage = data.usage;
      item.status = ['complete', 'error', 'cancelled'].includes(data.status) ? data.status : ['complete', 'error', 'cancelled'].includes(item.status) ? item.status : 'streaming';
      if (item.status !== 'streaming') topics?.invalidate();
      scheduleMessageRender({ terminal: item.status !== 'streaming', messageId: item.id });
    });
    listen('activity', data => {
      const label = string(data.message) || string(data.activity?.label);
      activity = label ? `${data.provider ? `${providerName(data.provider)} · ` : ''}${label}` : '';
      if (timelinePage?.hasMoreAfter && !messages.some(item => item.id === data.messageId)) { refs.latest.hidden = false; renderHeading(); return; }
      if (string(data.messageId) && string(data.activity?.id)) {
        deltaRevision++; const item = liveMessage(data); item.activities = mergeActivities(item.activities, [data.activity]);
      }
      scheduleMessageRender({ messageId: data.messageId || null });
    });
    listen('media-preview', data => {
      if (!string(data.messageId) || !Array.isArray(data.mediaPreviews)) return;
      if (timelinePage?.hasMoreAfter && !messages.some(item => item.id === data.messageId)) { refs.latest.hidden = false; return; }
      deltaRevision++; const item = liveMessage(data); item.mediaPreviews = data.mediaPreviews;
      scheduleMessageRender({ terminal: true, messageId: item.id });
    });
    listen('running', data => { deltaRevision++; running = { id: data.runId, providers: data.providers || [], activeProviders: data.activeProviders, requestedProviders: data.requestedProviders || [], currentProvider: data.currentProvider || null, waitingProviders: data.waitingProviders || [], reviewRounds: data.reviewRounds, currentRound: data.currentRound, followupMode: data.followupMode, automaticUsed: data.automaticUsed, automaticLimit: data.automaticLimit, editAgent: data.editAgent, task: data.task, interactions: Array.isArray(data.interactions) ? data.interactions : [] }; activity = ''; renderComposer(); renderNotice(); });
    listen('done', () => { deltaRevision++; running = false; activity = ''; stopping = false; scheduleMessageRender({ terminal: true }); renderComposer(); scheduleRefresh(); void refreshRooms(); void refreshUsage(); void topics?.refresh(); });
  }
  async function selectRoom(id, messageId = '') {
    if (!root || !id) return;
    titleEdit = null; titleComposing = false;
    assetPicker.close({ focus: false }); closeAttachmentPreview({ focus: false });
    picker.cancel();
    commandCandidatesController?.abort(); commandCandidatesRevision++;
    const epoch = lifecycle, revision = ++roomRevision, atTitle = titleRevision;
    closeQuick({ force: true, focus: false }); usage = null;
    closeStream(); for (const task of detailRequests.values()) task.controller.abort(); detailRequests.clear(); parentMessages.clear();
    timelineRangeRevision++; timelinePage = null; timelineAnchor = messageId; loadingEarlier = false;
    selectedId = id; room = null; messages = []; running = false; loadingRoom = true;
    topics?.selectRoom(id);
    roomConfigController?.abort(); roomConfigRevision++; roomConfig = null; roomConfigLoading = true; roomConfigError = '';
    activity = ''; roomError = ''; streamState = ''; nearBottom = true; highlightId = messageId; deltaRevision = 0;
    void refreshHealth();
    refs.prompt.value = currentDraft(); resizePrompt();
    refs.settingsFields.disabled = true; refs.settingsEmpty.hidden = true;
    mediaPreviews.reset(); messageNodes.clear(); refs.messageList.replaceChildren(); renderNotice(); renderMessages(); renderRooms(); renderComposer();
    try {
      const data = await request('/rooms/' + encodeURIComponent(id) + timelineQuery(messageId ? { aroundId: messageId } : {}));
      if (!mounted(epoch) || revision !== roomRevision) return;
      const savedTitle = atTitle !== titleRevision ? rooms.find(item => item.id === id) : null;
      room = savedTitle && Date.parse(savedTitle.updatedAt) >= Date.parse(data.room.updatedAt)
        ? { ...data.room, title: savedTitle.title, updatedAt: savedTitle.updatedAt } : data.room;
      applyTimeline(data); running = data.running || false;
      const index = rooms.findIndex(item => item.id === id);
      if (index >= 0) rooms[index] = { ...rooms[index], ...room, running: Boolean(running) };
      loadingRoom = false; renderMessages({ forceBottom: !messageId }); loadSettingsForm(); renderComposer(); openStream(id); void loadRoomConfig({ refresh: true });
      if (messageId) highlightMessage(messageId);
      if (focusAfterLoad) { focusAfterLoad = false; refs.prompt.focus(); }
    } catch (error) { if (mounted(epoch) && revision === roomRevision && error.name !== 'AbortError') { loadingRoom = false; setError(error.message); renderMessages(); renderComposer(); } }
  }
  async function createRoom(title) {
    const data = await request('/rooms', { method: 'POST', body: title ? { title } : {} });
    if (!data?.room?.id) throw new Error(tr('The conversation could not be created.', '대화를 만들지 못했습니다.'));
    return data.room;
  }
  async function newRoom() {
    if (sending || saving || quickSaving || roomMutation || !root) return;
    const epoch = lifecycle; sending = true; renderComposer(); refs.newRoom.disabled = true;
    try {
      const created = await createRoom(); if (!mounted(epoch)) return;
      rooms.unshift(created); searchQuery = ''; refs.search.value = ''; searchResults = [];
      showingTrash = false;
      focusAfterLoad = true; roomsOpen = false; updateLayout(); await selectRoom(created.id);
    } catch (error) { if (mounted(epoch) && error.name !== 'AbortError') setError(error.message); }
    finally { if (mounted(epoch)) { sending = false; renderComposer(); renderRooms(); } }
  }
  async function send() {
    const content = currentDraft().trim(), attached = currentAttachments();
    if ((!content && !attached.length) || busy() || loadingRoom || selectedId && !room || !isReady() || review && !supportsFollowupMode()) return;
    if (quickDirty) { quickError = tr('Apply or cancel the model change before sending.', '모델 변경을 적용하거나 취소한 뒤 메시지를 보내세요.'); renderComposer(); return; }
    if (!selectedId && defaultDirty) { openDefaults(); refs.defaultStatus.textContent = tr('Save or discard the default settings changes before sending.', '기본 설정 변경을 저장하거나 되돌린 뒤 메시지를 보내세요.'); return; }
    if (formDraft()?.dirty) { setError(tr('Save or discard your settings changes before sending.', '변경한 설정을 저장하거나 되돌린 뒤 메시지를 보내세요.')); settingsOpen = true; updateLayout(); refs.settingsSave.focus(); return; }
    const epoch = lifecycle, runProviders = requiredProviders(); sending = true; setError(''); renderComposer();
    let id = selectedId;
    try {
      if (!id) {
        const created = await createRoom(content.slice(0, 60)); if (!mounted(epoch)) return;
        rooms.unshift(created); id = created.id;
        drafts.set(id, currentDraft()); drafts.delete('__new__'); await selectRoom(id);
        attachmentDrafts.set(id, attached); attachmentDrafts.delete('__new__'); renderComposer();
        if (!mounted(epoch)) return;
      }
      const attachmentIds = await uploadAttachments(id, attached); if (!mounted(epoch)) return;
      // Existing workers understand bounded mention calls. Never fall back to
      // the old fixed-round review route while new server code awaits restart.
      const automatic = (roomConfig || defaultConfig)?.automaticConversation?.version >= 3
        ? { automaticLimit: automaticEnabled() ? automaticLimit : 0, followupMode }
        : (roomConfig || defaultConfig)?.automaticConversation?.version >= 2 ? { automaticLimit: automaticEnabled() ? automaticLimit : 0 }
        : { review, reviewRounds: automaticLimit, followupMode: 'mention' };
      const data = await request(`/rooms/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { content, target, ...automatic, ...(attachmentIds.length ? { attachmentIds } : {}) } });
      if (!mounted(epoch)) return;
      drafts.delete(id); for (const item of attached) disposeAttachmentPreview(item); attachmentDrafts.delete(id);
      if (selectedId === id) {
        const streamedRun = running?.id === data.runId ? running : null;
        refs.prompt.value = ''; resizePrompt(); deltaRevision++; running = { id: data.runId, providers: runProviders, activeProviders: [], requestedProviders: data.requestedProviders || [], currentProvider: data.currentProvider || null, waitingProviders: data.waitingProviders || [], currentRound: 0, followupMode: review ? followupMode : null, automaticUsed: 0, automaticLimit: automaticEnabled() ? automaticLimit : 0, editAgent: data.editAgent, task: data.task, ...streamedRun }; nearBottom = true;
        await refreshRoom({ latest: true }); refs.prompt.focus();
      }
      void refreshRooms();
    } catch (error) { for (const item of attached) if (['uploading', 'checking'].includes(item.status)) item.status = 'error'; if (mounted(epoch) && error.name !== 'AbortError') setError(error.message); }
    finally { if (mounted(epoch)) { sending = false; renderComposer(); renderRooms(); } }
  }
  async function stop() {
    if (!running || stopping || !selectedId) return;
    const epoch = lifecycle, id = selectedId; stopping = true; renderComposer();
    try {
      await request(`/rooms/${encodeURIComponent(id)}/stop`, { method: 'POST', body: {} });
      if (mounted(epoch) && selectedId === id) { activity = tr('Stop requested. Waiting for the CLI to finish…', '중지를 요청했습니다. CLI가 종료될 때까지 기다립니다…'); scheduleRefresh(); }
    } catch (error) { if (mounted(epoch) && selectedId === id && error.name !== 'AbortError') setError(error.message); }
    finally { if (mounted(epoch) && selectedId === id) { stopping = false; renderComposer(); } }
  }
  function beginTitleEdit() {
    if (!room || loadingRoom || busy() || quickDirty) return;
    titleEdit = { roomId: room.id, value: formDraft()?.title ?? room.title, error: '', saving: false }; titleComposing = false;
    renderHeading(); refs.titleInput.focus(); refs.titleInput.select();
  }
  function cancelTitleEdit({ focus = true } = {}) {
    if (titleEdit?.saving) return;
    titleEdit = null; titleComposing = false; renderHeading(); if (focus) refs.titleButton.focus();
  }
  async function saveTitle() {
    const edit = titleEdit;
    if (!edit || edit.saving || busy() || loadingRoom || !room || room.id !== edit.roomId || selectedId !== edit.roomId) return;
    const title = edit.value.trim();
    if (!title || title.length > 120 || title.includes('\0')) {
      edit.error = tr('Enter a title of 1–120 characters.', '제목을 1~120자로 입력하세요.'); renderHeading(); refs.titleInput.focus(); return;
    }
    const savedRoom = room;
    const syncDraft = (id, saved) => {
      const draft = settingDrafts.get(id);
      if (draft) {
        draft.title = saved.title;
        draft.dirty = draft.note !== saved.note || JSON.stringify(normalizeSettings(draft.settings)) !== JSON.stringify(normalizeSettings(saved.settings));
      }
      if (selectedId === id) {
        refs.settingsForm.elements.namedItem('title').value = saved.title;
        refs.settingsStatus.textContent = draft?.dirty ? tr('Unsaved changes', '저장하지 않은 변경 사항') : '';
      }
    };
    if (title === room.title) { syncDraft(edit.roomId, room); cancelTitleEdit(); renderComposer(); return; }
    const epoch = lifecycle, id = edit.roomId; edit.saving = true; edit.error = ''; saving = true; renderHeading(); renderComposer();
    try {
      const data = await request(`/rooms/${encodeURIComponent(id)}`, { method: 'PUT', body: { title } });
      if (!mounted(epoch)) return;
      if (data?.room?.id !== id || typeof data.room.title !== 'string') throw new Error(tr('The title could not be confirmed. Try saving again.', '제목 저장을 확인하지 못했습니다. 다시 저장하세요.'));
      listRevision++; searchRevision++; titleRevision++;
      rooms = rooms.map(item => item.id === id ? { ...item, title: data.room.title, updatedAt: data.room.updatedAt } : item);
      searchResults = searchResults.map(item => item.roomId === id ? { ...item, roomTitle: data.room.title } : item);
      syncDraft(id, { ...savedRoom, title: data.room.title });
      if (selectedId === id && room?.id === id) {
        room = { ...room, title: data.room.title, updatedAt: data.room.updatedAt };
        if (titleEdit === edit) titleEdit = null;
        renderHeading(); refs.titleButton.focus(); void refreshRoom();
      }
      renderRooms(); void refreshRooms(); if (searchQuery.trim()) void search();
    } catch (error) {
      if (mounted(epoch) && selectedId === id && titleEdit === edit && error.name !== 'AbortError') edit.error = error.message;
    } finally {
      if (mounted(epoch)) { saving = false; edit.saving = false; renderHeading(); renderComposer(); }
    }
  }
  async function saveSettings() {
    const draft = formDraft(); if (!draft?.dirty || saving || quickSaving || quickDirty || roomMutation || running || !room || invalidSelection('room') || commandRuleIssues().invalid.length) return;
    const epoch = lifecycle, id = selectedId; saving = true; renderComposer(); refs.settingsFields.disabled = true;
    try {
      const settings = { ...draft.settings }; delete settings.editAgent;
      const data = await request(`/rooms/${encodeURIComponent(id)}`, { method: 'PUT', body: { title: draft.title, note: draft.note, settings } });
      if (!mounted(epoch)) return;
      settingDrafts.delete(id);
      const candidates = commandCandidateDrafts.get(id);
      if (candidates) candidates.notice = '';
      if (selectedId === id) {
        room = data.room; loadSettingsForm(); renderHeading(); setError('');
        void refreshHealth();
        void loadRoomConfig({ refresh: true });
        refs.settingsStatus.textContent = data.sessionReset
          ? tr('Saved. A new native CLI session will use these settings; your conversation history is kept.', '저장했습니다. 다음 실행은 새 CLI 세션에 설정을 적용하며 대화 기록은 유지합니다.')
          : tr('Settings and notes saved.', '설정과 메모를 저장했습니다.');
      }
      notify(tr('Conversation settings saved.', '대화 설정을 저장했습니다.')); void refreshRooms();
    } catch (error) { if (mounted(epoch) && selectedId === id && error.name !== 'AbortError') { refs.settingsStatus.textContent = error.message; notify(error.message, 'error'); } }
    finally { if (mounted(epoch)) { saving = false; refs.settingsFields.disabled = !room; renderComposer(); } }
  }
  async function search() {
    searchController?.abort(); const controller = searchController = new AbortController();
    const epoch = lifecycle, revision = ++searchRevision, query = searchQuery.trim();
    if (!query) { searching = false; searchResults = []; searchError = ''; renderRooms(); return; }
    searching = true; searchError = ''; renderRooms();
    try {
      const data = await request(`/search?q=${encodeURIComponent(query)}`, { signal: controller.signal });
      if (mounted(epoch) && revision === searchRevision) searchResults = Array.isArray(data.results) ? data.results : [];
    } catch (error) { if (mounted(epoch) && revision === searchRevision && error.name !== 'AbortError') searchError = error.message; }
    finally { if (mounted(epoch) && revision === searchRevision) { searching = false; renderRooms(); } }
  }
  function resizePrompt() {
    if (!refs.prompt) return;
    refs.prompt.style.height = 'auto'; refs.prompt.style.height = `${Math.min(180, Math.max(46, refs.prompt.scrollHeight))}px`;
  }
  async function pickFolder(additional = false) {
    if (!room || saving || quickSaving || quickDirty || roomMutation) return;
    const id = selectedId, epoch = lifecycle, revision = roomRevision;
    const path = refs.settingsForm.elements.namedItem('projectPath'), directories = refs.settingsForm.elements.namedItem('allowedDirectories');
    const selected = await picker.choose({ initialPath: additional ? lines(directories.value).at(-1) || path.value : path.value,
      title: additional ? tr('Select additional folder', '추가 접근 폴더 선택') : tr('Select project folder', '프로젝트 폴더 선택'), signal: events.signal });
    if (!selected || !mounted(epoch) || selectedId !== id || revision !== roomRevision || saving || quickSaving || quickDirty || roomMutation) return;
    if (additional) {
      const current = lines(directories.value), key = folderKey(selected);
      if (current.some(value => folderKey(value) === key) || path.value.trim() && folderKey(path.value) === key) {
        notify(tr('This folder is already included.', '이미 포함된 폴더입니다.')); return;
      }
      if (current.length >= 20) { notify(tr('You can select up to 20 additional folders.', '추가 폴더는 최대 20개까지 선택할 수 있습니다.'), 'error'); return; }
      directories.value = [...current, selected].join('\n');
    } else path.value = selected;
    captureSettings();
  }
  async function handleAction(button) {
    const action = button.dataset.synAction;
    if (action === 'cli-login') {
      const id = button.dataset.provider, epoch = lifecycle;
      if (!PROVIDERS.includes(id) || busy() || loginPending) return;
      loginPending = id; renderHealth();
      try {
        await request('/providers/' + id + '/login', {method:'POST',body:{}});
        notify(tr('The CLI sign-in window is open. Complete sign-in there.', 'CLI 로그인 창을 열었습니다. 해당 창에서 계정 로그인을 완료하세요.'));
        const poll = async () => {
          if (!mounted(epoch)) return;
          try {
            const state = await request('/providers/' + id + '/login');
            if (state.status === 'waiting') { loginPollTimer = setTimeout(poll, 1500); return; }
            loginPending = null; await refreshHealth({refresh:true}); await loadDefaultConfig({refresh:true});
          } catch { loginPending = null; renderHealth(); }
        };
        loginPollTimer = setTimeout(poll, 1500);
      } catch (error) {loginPending = null; setError(error.message); renderHealth();}
      return;
    }
    if (action === 'load-earlier') return loadEarlier();
    if (action === 'settings-tab') { selectSettingsTab(button.dataset.tab); return; }
    if (action === 'retry-details') { const record = messageNodes.get(button.dataset.messageId); if (record) record.detailError = ''; return ensureMessageDetails(button.dataset.messageId); }
    if (action === 'interaction-reply') return replyToInteraction(button.dataset.interactionId, button.dataset.decision);
    if (action === 'toggle-pass') {
      const record = messageNodes.get(button.dataset.messageId);
      if (record?.foldablePass) { record.passExpanded = !record.passExpanded; renderPassDisclosure(record, true); }
      return;
    }
    if (action === 'toggle-answer') {
      const record = messageNodes.get(button.dataset.messageId), item = messages.find(message => message.id === button.dataset.messageId);
      if (record?.foldableAnswer && item) {
        record.answerExpanded = !record.answerExpanded;
        if (!record.answerExpanded && bodySelected(record.body)) record.answerExpanded = true;
        renderAnswerDisclosure(record, item, false); renderMessageBody(record, item, false);
        if (!record.answerExpanded) record.article.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      }
      return;
    }
    if (action === 'toggle-auto-scroll') { autoScroll = !autoScroll; saveViewPreferences(); renderHeading(); return; }
    if (action === 'rename-title') { beginTitleEdit(); return; }
    if (action === 'save-title') return saveTitle();
    if (action === 'cancel-title') { cancelTitleEdit(); return; }
    if (action === 'attach-files') { if (!busy()) refs.fileInput.click(); return; }
    if (action === 'attach-assets') {
      if (currentAttachments().length >= attachmentLimits.count) { notify(tr('Attach up to 6 references per message. Remove one to add another.', '메시지마다 참조를 최대 6개까지 첨부할 수 있습니다. 다른 자료를 추가하려면 하나를 제거하세요.'), 'error'); return; }
      if (!busy()) assetPicker.open({ host: root, source: button, excludedIds: currentAttachments().map(item => item.assetId).filter(Boolean), maxCount: attachmentLimits.count - currentAttachments().length });
      return;
    }
    if (action === 'preview-attachment') { openAttachmentPreview(button); return; }
    if (action === 'close-attachment-preview') { closeAttachmentPreview(); return; }
    if (action === 'remove-attachment') {
      if (!busy()) { const attached = currentAttachments(); const removed = attached.find(item => item.localId === button.dataset.attachmentId); if (removed) disposeAttachmentPreview(removed); attachmentDrafts.set(selectedId || '__new__', attached.filter(item => item !== removed)); renderComposer(); }
      return;
    }
    if (action === 'export-room') return exportRoom();
    if (action === 'defaults') { openDefaults(); return; }
    if (action === 'close-defaults') { closeDefaults(); return; }
    if (action === 'save-defaults') return saveDefaults();
    if (action === 'discard-defaults') { defaultDraft = normalizeSettings(defaultConfig?.defaults); defaultDirty = false; defaultError = ''; renderDefaults(); return; }
    if (action === 'quick-model') { openQuick(button.dataset.provider); return; }
    if (action === 'cancel-quick') { closeQuick(); loadSettingsForm(); return; }
    if (action === 'save-quick') return saveQuick();
    if (action === 'refresh-quick-config') return selectedId ? loadRoomConfig({ refresh: true }) : loadDefaultConfig({ refresh: true });
    if (action === 'refresh-default-config') return loadDefaultConfig({ refresh: true });
    if (action === 'refresh-room-config') return loadRoomConfig({ refresh: true });
    if (action === 'new-room') return newRoom();
    if (action === 'delete-room') return mutateRoom(button.dataset.roomId);
    if (action === 'restore-room') return mutateRoom(button.dataset.roomId, true);
    if (action === 'toggle-trash') { if (roomMutation) return; showingTrash = !showingTrash; renderRooms(); if (showingTrash) await refreshTrash(); return; }
    if (action === 'reload-trash') return refreshTrash();
    if (action === 'open-room') { if (roomMutation) return; if (matchMedia('(max-width: 700px)').matches) roomsOpen = false; updateLayout(); return selectRoom(button.dataset.roomId, button.dataset.messageId); }
    if (action === 'refresh-health') return refreshHealth();
    if (action === 'reload-rooms') return refreshRooms({ initial: true });
    if (action === 'search-again') return search();
    if (action === 'retry-room') { if (selectedId) return selectRoom(selectedId); return refreshRooms({ initial: true }); }
    if (action === 'dismiss-error') { setError(''); return; }
    if (action === 'settings') { settingsOpen = !settingsOpen; updateLayout(); if (settingsOpen) refs.settingsHeading.focus(); return; }
    if (action === 'app-approval-settings') {
      if (selectedId) { selectSettingsTab('general'); settingsOpen = true; updateLayout(); refs.appApprovalGroup.scrollIntoView({ block: 'nearest', behavior: 'instant' }); refs.appApprovalGroup.querySelector('input:checked')?.focus({ preventScroll: true }); }
      else { openDefaults(); refs.defaultAppApprovalGroup.scrollIntoView({ block: 'nearest', behavior: 'instant' }); refs.defaultAppApprovalGroup.querySelector('input:checked')?.focus({ preventScroll: true }); }
      return;
    }
    if (action === 'close-settings') { settingsOpen = false; updateLayout(); refs.settingsToggle.focus(); return; }
    if (action === 'rooms-toggle') { roomsOpen = !roomsOpen; updateLayout(); return; }
    if (action === 'target') { target = button.dataset.target; if (singleOnly()) review = false; saveViewPreferences(); renderComposer(); return; }
    if (action === 'followup-mode') {
      if (!busy() && FOLLOWUP_MODES.includes(button.dataset.mode) && supportsFollowupMode(button.dataset.mode)) { followupMode = button.dataset.mode; review = true; saveViewPreferences(); }
      renderComposer(); return;
    }
    if (action === 'send') return send();
    if (action === 'stop') return stop();
    if (action === 'save-settings') return saveSettings();
    if (action === 'load-command-candidates') return loadCommandCandidates();
    if (action === 'add-command-candidates') return addCommandCandidates();
    if (action === 'discard-settings') { settingDrafts.delete(selectedId); loadSettingsForm(); return; }
    if (action === 'pick-folder') return pickFolder();
    if (action === 'pick-additional-folder') return pickFolder(true);
    if (action === 'latest') { if (timelinePage?.hasMoreAfter) return selectRoom(selectedId); nearBottom = true; refs.log.scrollTop = refs.log.scrollHeight; refs.latest.hidden = true; return; }
    if (action === 'jump-message') { if (!messageNodes.has(button.dataset.messageId)) return selectRoom(selectedId, button.dataset.messageId); highlightMessage(button.dataset.messageId); return; }
    if (action === 'copy-activities') {
      const epoch = lifecycle, revision = roomRevision, roomId = selectedId;
      const item = await ensureMessageDetails(button.dataset.messageId);
      if (!item || !mounted(epoch) || revision !== roomRevision || roomId !== selectedId) return;
      const text = mergeActivities([], item?.activities).map(event => [finalDenialSummary(event)
        ? tr('Final denial summary · correlation unknown', '최종 거부 요약 · 연결 정보 없음')
        : string(event.label) || string(event.kind), string(event.detail)].filter(Boolean).join('\n')).join('\n\n');
      if (text) try { await navigator.clipboard.writeText(text); notify(tr('Activity log copied.', '작업 내역을 복사했습니다.')); } catch { notify(tr('Could not copy. Select and copy the activity text.', '복사하지 못했습니다. 작업 내역을 선택해 복사하세요.'), 'error'); }
      return;
    }
    if (action === 'copy-message') {
      const item = messages.find(message => message.id === button.dataset.messageId);
      if (item?.content) try { await navigator.clipboard.writeText(item.content); notify(tr('Copied.', '복사했습니다.')); } catch { notify(tr('Could not copy. Select and copy the message text.', '복사하지 못했습니다. 메시지 내용을 선택해 복사하세요.'), 'error'); }
    }
    if (action === 'copy-code') {
      const id = button.closest('.synavique-message')?.dataset.messageId;
      const index = /^\d+$/.test(string(button.dataset.codeIndex)) ? Number(button.dataset.codeIndex) : -1;
      const content = messageNodes.get(id)?.codeBlocks?.[index]?.content;
      if (typeof content === 'string') try { await navigator.clipboard.writeText(content); notify(tr('Code copied.', '코드를 복사했습니다.')); }
      catch { notify(tr('Could not copy. Select and copy the code.', '복사하지 못했습니다. 코드를 선택해 복사하세요.'), 'error'); }
      return;
    }
  }
  function buildAppApprovalGroup(name, defaults = false) {
    const group = node('fieldset', 'synavique-permission-options synavique-app-approval-options'); group.append(node('legend', '', tr('AWIW MCP approvals', 'AWIW MCP 승인')));
    for (const [value, label, description] of [
      ['ask', tr('Ask every time', '매번 확인'), tr('Confirm each AWIW MCP tool request.', 'AWIW MCP 도구 요청마다 확인합니다.')],
      ['read', tr('Always allow reading', '읽기 항상 허용'), tr('Allow discovery, information lookup and previews without repeated confirmation.', '탐색·정보 조회·미리보기를 반복 확인 없이 허용합니다.')],
      ['actions', tr('Always allow ordinary actions', '일반 작업 항상 허용'), tr('Also allow generation, saving and ordinary app edits without repeated confirmation.', '읽기와 함께 생성·저장·일반 앱 편집을 반복 확인 없이 허용합니다.')],
    ]) {
      const choice = node('label', 'synavique-permission-choice'), radio = input('radio', name); radio.value = value;
      const copy = node('span'); copy.append(node('strong', '', label), node('small', '', description)); choice.append(radio, copy); group.append(choice);
    }
    group.append(node('p', 'synavique-field-help', tr('Deletion, installation, external uploads and other protected actions still require individual confirmation. This does not change other MCP connections or project file permissions.',
      '삭제·설치·외부 업로드 등 보호된 작업은 계속 개별 확인합니다. 다른 MCP 연결이나 프로젝트 파일 수정 권한은 바뀌지 않습니다.')));
    group.append(node('p', 'synavique-field-help', defaults
      ? tr('After saving, this becomes the default for new conversations only. Existing conversations keep their saved choice.', '저장하면 이후 새로 만드는 대화의 기본값으로만 적용됩니다. 기존 대화의 선택은 바뀌지 않습니다.')
      : tr('Saved with this conversation. Changes apply from the next message after saving.', '이 대화에 기억합니다. 변경 사항은 저장 후 다음 메시지부터 적용됩니다.')));
    return group;
  }
  function buildSettings() {
    const pane = node('dialog', 'synavique-settings synavique-settings-dialog'); pane.id = 'synavique-settings'; pane.setAttribute('aria-label', tr('Conversation settings', '대화 설정'));
    const heading = node('header', 'synavique-pane-heading');
    refs.settingsHeading = node('h2', '', tr('Conversation settings', '대화 설정')); refs.settingsHeading.tabIndex = -1;
    const close = actionButton('close-settings', '×', 'synavique-icon-button', tr('Close settings', '설정 닫기')); close.setAttribute('aria-label', tr('Close settings', '설정 닫기'));
    heading.append(refs.settingsHeading, close); pane.append(heading);
    refs.settingsEmpty = node('p', 'synavique-settings-empty', tr('Create or select a conversation to configure its workspace.', '대화를 만들거나 선택하면 작업 공간을 설정할 수 있습니다.')); pane.append(refs.settingsEmpty);
    refs.settingsForm = node('form', 'synavique-settings-form');
    const fields = refs.settingsFields = node('fieldset', 'synavique-settings-fields');
    const title = input('text', 'title'); title.maxLength = 160;
    fields.append(field(tr('Conversation title', '대화 제목'), title));
    const path = input('text', 'projectPath', tr('Absolute project folder path', '프로젝트 폴더의 전체 경로')); path.spellcheck = false;
    const pathRow = node('div', 'synavique-path-row'); pathRow.append(path, actionButton('pick-folder', tr('Browse', '선택')));
    fields.append(field(tr('Project folder', '프로젝트 폴더'), pathRow));
    const permissionGroup = node('fieldset', 'synavique-permission-options'); permissionGroup.append(node('legend', '', tr('Work permissions', '작업 권한')));
    for (const [value, label, description] of [
      ['read', tr('Read-only', '읽기 전용'), tr('All initial and automatic replies remain unable to edit project files.', '최초·자동 후속 답변 모두 프로젝트 파일을 수정할 수 없습니다.')],
      ['work', tr('Allow project file edits', '프로젝트 파일 수정 허용'), tr('Every initial and automatic reply can edit within the configured project and additional folders, subject to native tool permissions. Each AI follows your request to decide whether to write; a question is not itself an edit instruction. Both initial replies can run together; automatic peer replies follow after them. This switch does not grant remote GitHub/MCP writes.', '최초·자동 후속 답변 모두 프로젝트·추가 폴더와 원본 도구 권한 안에서 수정할 수 있습니다. 실제 수정 여부는 각 AI가 사용자 요청에 따라 판단하며, 질문 자체가 수정 지시는 아닙니다. 두 AI의 최초 답변은 동시에 실행할 수 있고 이후 자동 논의를 이어갑니다. 이 설정으로 GitHub·MCP 원격 쓰기 권한이 추가되지는 않습니다.')],
    ]) {
      const choice = node('label', 'synavique-permission-choice'), radio = input('radio', 'mode'); radio.value = value;
      const text = node('span'); text.append(node('strong', '', label), node('small', '', description)); choice.append(radio, text); permissionGroup.append(choice);
    }
    fields.append(permissionGroup);
    refs.appApprovalGroup = buildAppApprovalGroup('appApproval'); fields.append(refs.appApprovalGroup);
    const web = node('label', 'synavique-check'), webInput = input('checkbox', 'web'); web.append(webInput, node('span', '', tr('Allow web search and page reading', '웹 검색·페이지 읽기 허용'))); fields.append(web);
    fields.append(node('p', 'synavique-field-help', tr('Codex uses its native sandbox and CLI tool policy. Claude uses the permission rules below; tool restrictions differ by provider.', 'Codex는 기본 샌드박스와 CLI 도구 정책을 사용합니다. Claude는 아래 허용 규칙을 사용하며, 제공자별 도구 제한 방식은 다릅니다.')));
    const additional = node('div', 'synavique-additional-folders');
    additional.append(field(tr('Additional folders · one per line', '추가 접근 폴더 · 한 줄에 하나'), area('allowedDirectories', 2, tr('Absolute folder paths', '폴더의 전체 경로'))),
      actionButton('pick-additional-folder', tr('Add folder…', '폴더 추가…')));
    fields.append(additional, node('p', 'synavique-field-help', tr('Choose folders or enter paths. Changes apply after saving settings.', '탐색기로 선택하거나 경로를 입력하세요. 설정을 저장하면 적용합니다.')));
    const claude = node('details', 'synavique-settings-details'); claude.append(node('summary', '', tr('Command and MCP permissions', '명령·MCP 권한')));
    claude.append(node('p', 'synavique-field-help', tr('Exact command rules apply to Claude, Grok and Gemini in work mode. Other Grok/Gemini commands ask for one-call approval. Codex keeps its native policy. Legacy pattern rules and additional MCP tool grants apply to Claude only; AWIW follows the common approval setting above.', '작업 모드의 정확한 명령 규칙은 Claude·Grok·Gemini에 적용됩니다. Grok·Gemini의 그 외 명령은 이번 호출 승인을 요청합니다. Codex는 원본 정책을 유지합니다. 기존 패턴 규칙·추가 MCP 도구 목록은 Claude에만 적용하고, AWIW는 위의 공통 승인 설정을 따릅니다.')));
    claude.append(field(tr('Allowed commands · one per line', '허용할 명령 · 한 줄에 하나'), area('allowedCommands', 3, 'git status\ngit diff *')));
    refs.commandRulesStatus = node('p', 'synavique-field-help synavique-command-rules-status'); refs.commandRulesStatus.setAttribute('role', 'status'); claude.append(refs.commandRulesStatus);
    const candidates = node('section', 'synavique-command-candidates'); candidates.setAttribute('aria-label', tr('Project command candidates for Claude', 'Claude 프로젝트 명령 후보'));
    refs.commandCandidatesLoad = actionButton('load-command-candidates', tr('Read project command candidates', '프로젝트 명령 후보 불러오기')); candidates.append(refs.commandCandidatesLoad);
    candidates.append(node('p', 'synavique-field-help', tr('Read the saved project configuration, select commands and add them to the existing draft. Nothing is selected, saved or executed automatically.', '저장된 프로젝트 설정에서 후보를 읽고 선택한 명령만 기존 초안에 추가합니다. 자동 선택·저장·실행하지 않습니다.')));
    refs.commandCandidatesStatus = node('p', 'synavique-field-help'); refs.commandCandidatesStatus.setAttribute('role', 'status');
    refs.commandCandidatesProject = node('p', 'synavique-command-project'); refs.commandCandidatesProject.hidden = true;
    refs.commandCandidatesList = node('div', 'synavique-command-list');
    refs.commandCandidatesWarnings = node('ul', 'synavique-command-warnings'); refs.commandCandidatesWarnings.hidden = true;
    refs.commandCandidatesNote = node('p', 'synavique-field-help'); refs.commandCandidatesNote.hidden = true;
    refs.commandCandidatesAdd = actionButton('add-command-candidates', tr('Add selected to draft', '선택한 명령을 초안에 추가')); refs.commandCandidatesAdd.hidden = true;
    candidates.append(refs.commandCandidatesStatus, refs.commandCandidatesProject, refs.commandCandidatesList, refs.commandCandidatesWarnings, refs.commandCandidatesNote, refs.commandCandidatesAdd); claude.append(candidates);
    const commandHelp = node('details', 'synavique-command-help'); commandHelp.append(node('summary', '', tr('Command permission scope', '명령 권한 범위')));
    commandHelp.append(node('p', 'synavique-field-help', tr('Read-only rooms never inherit command grants. Grok and Gemini use one-call confirmation for commands without an exact saved match, including compound commands. No permission rule is saved by that confirmation. Claude retains its existing command-tool availability and pattern semantics.', '읽기 전용 방에는 명령 허용을 승계하지 않습니다. Grok·Gemini는 정확히 일치하는 규칙이 없는 명령과 복합 명령을 호출별로 확인하며, 이 승인으로 영구 규칙을 저장하지 않습니다. Claude의 기존 명령 도구 제공 방식과 패턴 의미는 유지합니다.')),
      node('p', 'synavique-field-help', tr('npm scripts, including pre/post hooks, execute project code and are not guaranteed read-only. File-edit and MCP permissions are separate.', 'npm 스크립트와 pre/post 훅은 프로젝트 코드를 실행하므로 읽기 전용을 보장하지 않습니다. 파일 수정·MCP 허용은 별개입니다.')),
      node('p', 'synavique-field-help', tr('Local Git inspection does not grant commit, push or PR permissions. Remote-writing commands are not default candidates. Existing project completion and explicit PR-request rules remain in place.', '로컬 Git 확인은 commit·push·PR 허용과 다릅니다. 원격 쓰기 명령은 기본 후보에 없으며 프로젝트의 기존 완료·게시 규칙과 PR 명시 요청 규칙은 유지합니다.')));
    claude.append(commandHelp, field(tr('Allowed MCP tool names · one per line', '허용할 MCP 도구 이름 · 한 줄에 하나'), area('mcpTools', 3, 'mcp__server__tool')));
    fields.append(claude);
    const models = node('details', 'synavique-settings-details synavique-room-models'); models.open = true;
    models.append(node('summary', '', tr('Models and reasoning · this conversation', '모델·추론 단계 · 이 대화')));
    models.append(node('p', 'synavique-field-help', tr('These selections are saved with this conversation. AI defaults apply when a new conversation is created.', '이 선택은 현재 대화에 저장됩니다. 기본 AI 설정은 새 대화를 만들 때 적용합니다.')));
    refs.roomAi = {};
    for (const id of PROVIDERS) { refs.roomAi[id] = buildAiCard('room', id); models.append(refs.roomAi[id].card); }
    fields.append(models);
    const commands = node('details', 'synavique-settings-details'); commands.append(node('summary', '', tr('CLI executable paths', 'CLI 실행파일 경로')));
    commands.append(node('p', 'synavique-field-help', tr('Optional. Empty paths use auto-detection. Model lists use saved CLI paths; save a changed path before refreshing the list. Do not include command-line flags.', '선택 사항입니다. 비워 두면 자동 탐색합니다. 모델 목록은 저장된 CLI 경로를 사용하므로 경로를 변경했다면 먼저 저장하세요. 명령줄 옵션은 넣지 마세요.')));
    for (const id of PROVIDERS) commands.append(field(`${providerName(id)} · ${tr('executable path', '실행파일 경로')}`, input('text', `command-${id}`, tr('Auto-detect', '자동 탐색'))));
    fields.append(commands);
    fields.append(field(tr('Conversation notes', '대화 메모'), area('note', 5, tr('Keep decisions, goals, and constraints with this conversation.', '결정 사항·목표·제약을 이 대화에 함께 보관하세요.'))));
    fields.append(node('p', 'synavique-field-help', tr('Notes and messages are saved by the local AWIW server. Saving settings keeps the conversation history.', '메모와 메시지는 로컬 AWIW 서버에 저장됩니다. 설정을 저장해도 대화 기록은 유지합니다.')));
    const tabs = node('nav', 'synavique-settings-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', tr('Conversation settings sections', '대화 설정 항목'));
    const sections = node('div', 'synavique-settings-sections'); refs.settingsSections = {};
    for (const [id, label] of [['general', tr('Workspace', '작업 공간')], ['models', tr('Models', '모델')], ['rules', tr('Tool rules', '도구 규칙')], ['cli', 'CLI']]) {
      const tab = actionButton('settings-tab', label, 'synavique-settings-tab'); tab.dataset.tab = id; tab.setAttribute('role', 'tab'); tab.id = `synavique-tab-${id}`; tab.setAttribute('aria-controls', `synavique-section-${id}`);
      const section = node('section', 'synavique-settings-section'); section.dataset.tab = id; section.id = `synavique-section-${id}`; section.setAttribute('role', 'tabpanel'); section.setAttribute('aria-labelledby', tab.id);
      refs.settingsSections[id] = section; tabs.append(tab); sections.append(section);
    }
    const card = (label, ...children) => { const section = node('section', 'synavique-settings-card'); section.append(node('h3', '', label), ...children); return section; };
    const notes = fields.querySelector('[name="note"]').closest('.synavique-field');
    notes.querySelector('textarea').rows = 3; notes.querySelector('textarea').setAttribute('aria-label', tr('Conversation notes', '대화 메모')); notes.querySelector('span')?.remove();
    const workspace = card(tr('Workspace', '작업 공간'), title.closest('.synavique-field'), path.closest('.synavique-field'), additional);
    const scopeHelp = node('details', 'synavique-settings-help'); scopeHelp.append(node('summary', '', tr('Permission details', '권한 범위 안내')));
    for (const choice of [...permissionGroup.querySelectorAll('label'), ...refs.appApprovalGroup.querySelectorAll('label')]) {
      const explanation = choice.querySelector('small'); if (explanation) { choice.title = explanation.textContent; scopeHelp.append(node('p', '', explanation.textContent)); explanation.remove(); }
    }
    const approvalHelp = [...refs.appApprovalGroup.querySelectorAll('.synavique-field-help')];
    for (const help of approvalHelp) scopeHelp.append(help);
    const permissions = card(tr('Work permissions', '작업 권한'), permissionGroup, web, refs.appApprovalGroup, scopeHelp);
    permissionGroup.setAttribute('aria-label', tr('Work permissions', '작업 권한')); permissionGroup.querySelector('legend')?.remove();
    const notesCard = card(tr('Conversation notes', '대화 메모'), notes); notesCard.classList.add('is-full-width', 'synavique-settings-notes');
    refs.settingsSections.general.append(workspace, permissions, notesCard);
    refs.settingsSections.models.append(...PROVIDERS.map(id => refs.roomAi[id].card));
    const allowedCommands = claude.querySelector('[name="allowedCommands"]').closest('.synavique-field'), mcpTools = claude.querySelector('[name="mcpTools"]').closest('.synavique-field');
    const rules = card(tr('Command rules', '명령 규칙'), allowedCommands, refs.commandRulesStatus, mcpTools, commandHelp);
    commandHelp.append(...[...claude.children].filter(child => child.tagName === 'P'));
    const candidatesCard = card(tr('Project command candidates', '프로젝트 명령 후보'), candidates);
    refs.settingsSections.rules.append(rules, candidatesCard);
    const cliCard = card(tr('CLI executable paths', 'CLI 실행파일 경로'), ...[...commands.children].filter(child => !child.matches('summary'))); cliCard.classList.add('is-full-width');
    refs.settingsSections.cli.append(cliCard);
    fields.replaceChildren(sections); refs.settingsForm.append(tabs, fields);
    refs.settingsTabs = tabs; selectSettingsTab('general');
    const footer = node('footer', 'synavique-settings-footer');
    refs.settingsBusy = node('p', 'synavique-field-help', tr('Stop the current run before changing its settings.', '진행 중인 작업을 중지한 뒤 설정을 변경하세요.'));
    refs.settingsStatus = node('p', 'synavique-save-status'); refs.settingsStatus.setAttribute('role', 'status');
    const buttons = node('div', 'synavique-settings-buttons'); refs.settingsSave = actionButton('save-settings', tr('Save settings', '설정 저장'), 'is-primary');
    buttons.append(actionButton('discard-settings', tr('Discard changes', '변경 되돌리기')), refs.settingsSave);
    footer.append(refs.settingsBusy, refs.settingsStatus, buttons); refs.settingsForm.append(footer); pane.append(refs.settingsForm);
    return pane;
  }
  function selectSettingsTab(id) {
    if (!refs.settingsSections?.[id]) return;
    for (const button of refs.settingsTabs.children) { const active = button.dataset.tab === id; button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1; }
    for (const [key, section] of Object.entries(refs.settingsSections)) section.hidden = key !== id;
  }
  function buildDefaults() {
    const dialog = node('dialog', 'synavique-defaults-dialog'); dialog.hidden = true;
    dialog.setAttribute('aria-labelledby', 'synavique-defaults-title');
    const heading = node('header', 'synavique-defaults-heading');
    refs.defaultHeading = node('h2', '', tr('Default AI settings', '기본 AI 설정')); refs.defaultHeading.id = 'synavique-defaults-title'; refs.defaultHeading.tabIndex = -1;
    const close = actionButton('close-defaults', '×', 'synavique-icon-button'); close.setAttribute('aria-label', tr('Close default AI settings', '기본 AI 설정 닫기'));
    heading.append(refs.defaultHeading, close); dialog.append(heading);
    refs.defaultsForm = node('form', 'synavique-defaults-form');
    const introduction = node('div', 'synavique-defaults-intro');
    introduction.append(node('p', '', tr('Choose models, reasoning efforts and AWIW MCP approvals for new conversations. Existing conversations keep their saved settings.', '새 대화에 사용할 모델·추론 단계·AWIW MCP 승인을 선택하세요. 기존 대화는 대화에 저장된 설정을 유지합니다.')));
    refs.defaultRefresh = actionButton('refresh-default-config', tr('Refresh model lists', '모델 목록 새로고침')); introduction.append(refs.defaultRefresh);
    refs.defaultFields = node('fieldset', 'synavique-defaults-fields'); refs.defaultAi = {};
    const cards = node('div', 'synavique-defaults-cards');
    for (const id of PROVIDERS) { refs.defaultAi[id] = buildAiCard('defaults', id); cards.append(refs.defaultAi[id].card); }
    refs.defaultFields.append(cards);
    refs.defaultAppApprovalGroup = buildAppApprovalGroup('default-appApproval', true); refs.defaultFields.append(refs.defaultAppApprovalGroup);
    const commands = node('details', 'synavique-settings-details'); commands.append(node('summary', '', tr('Default CLI executable paths', '기본 CLI 실행파일 경로')));
    commands.append(node('p', 'synavique-field-help', tr('Leave empty for auto-detection. Save a changed path, then refresh to read that CLI’s models. Provider accounts remain in each CLI.', '비워 두면 자동 탐색합니다. 경로를 바꾼 경우 먼저 저장한 뒤 해당 CLI의 모델 목록을 새로고침하세요. 서비스 계정은 각 CLI에서 관리합니다.')));
    for (const id of PROVIDERS) commands.append(field(`${providerName(id)} · ${tr('executable path', '실행파일 경로')}`, input('text', `default-command-${id}`, tr('Auto-detect', '자동 탐색'))));
    refs.defaultFields.append(commands);
    const footer = node('footer', 'synavique-defaults-footer');
    refs.defaultStatus = node('p', 'synavique-save-status'); refs.defaultStatus.setAttribute('role', 'status');
    const buttons = node('div', 'synavique-settings-buttons'); refs.defaultSave = actionButton('save-defaults', tr('Save defaults', '기본값 저장'), 'is-primary');
    buttons.append(actionButton('discard-defaults', tr('Discard changes', '변경 되돌리기')), actionButton('close-defaults', tr('Close', '닫기')), refs.defaultSave); footer.append(refs.defaultStatus, buttons);
    refs.defaultsForm.append(introduction, refs.defaultFields, footer); dialog.append(refs.defaultsForm);
    return dialog;
  }
  function build() {
    root = node('section', 'synavique'); root.setAttribute('aria-label', 'SYNAVIQUE');
    const header = node('header', 'synavique-header');
    const brand = node('div', 'synavique-brand');
    const wordmark = node('div', 'synavique-wordmark'); wordmark.append(node('h1', '', 'SYNAVIQUE'));
    brand.append(wordmark, node('p', '', tr('Think together. Keep the conversation.', '함께 생각하고, 대화를 이어가세요.')));
    const connection = node('div', 'synavique-connection'); refs.health = node('div', 'synavique-health');
    refs.refreshHealth = actionButton('refresh-health', tr('Refresh status', '상태 새로고침'), 'synavique-health-refresh');
    refs.defaultsButton = actionButton('defaults', tr('Default AI settings', '기본 AI 설정'), 'synavique-defaults-toggle');
    connection.title = tr('Uses your installed, signed-in CLI. Provider accounts stay in the CLI.', '설치하고 로그인한 CLI를 사용합니다. AI 서비스 계정은 각 CLI에서 관리합니다.');
    connection.append(refs.health, refs.refreshHealth, refs.defaultsButton); header.append(brand, connection);
    refs.healthMessage = node('p', 'synavique-connection-note'); refs.healthMessage.setAttribute('role', 'status');
    root.append(header, refs.healthMessage);
    const layout = node('div', 'synavique-layout');
    const sidebar = node('aside', 'synavique-rooms'); sidebar.id = 'synavique-rooms'; sidebar.setAttribute('aria-label', tr('Conversation list and search', '대화 목록·검색'));
    refs.newRoom = actionButton('new-room', `+ ${tr('New', '새 대화')}`, 'synavique-new-room');
    refs.search = input('search', 'synavique-search', tr('Search all conversations', '전체 대화 검색')); refs.search.setAttribute('aria-label', tr('Search conversation history', '대화 기록 검색'));
    const searchBox = node('div', 'synavique-search'); searchBox.append(refs.search);
    const roomLabel = node('div', 'synavique-list-heading'); refs.roomCount = node('h2', '', tr('Conversations', '대화'));
    roomLabel.append(refs.roomCount);
    refs.roomList = node('nav', 'synavique-room-list');
    const sidebarFooter = node('footer', 'synavique-rooms-footer');
    refs.trashToggle = actionButton('toggle-trash', '', 'synavique-trash-toggle');
    refs.trashIcon = node('img', 'icon synavique-trash-icon'); refs.trashIcon.alt = ''; refs.trashIcon.width = 16; refs.trashIcon.height = 16;
    refs.trashLabel = node('span'); refs.trashToggle.append(refs.trashIcon, refs.trashLabel);
    sidebarFooter.append(refs.trashToggle, refs.defaultsButton);
    const roomTools = node('div', 'synavique-room-tools'); roomTools.append(searchBox, refs.newRoom);
    sidebar.append(roomTools, roomLabel, refs.roomList, sidebarFooter);
    const chat = node('main', 'synavique-chat');
    const chatHeader = node('header', 'synavique-chat-heading');
    refs.roomToggle = actionButton('rooms-toggle', '☰', 'synavique-icon-button synavique-rooms-toggle', tr('Toggle conversations', '대화 목록 열기·닫기'));
    refs.roomToggle.setAttribute('aria-controls', 'synavique-rooms'); refs.roomToggle.setAttribute('aria-label', tr('Toggle conversations', '대화 목록 열기·닫기'));
    const titleBlock = node('div', 'synavique-chat-title'), titleArea = node('div', 'synavique-title-area');
    refs.titleHeading = node('h2'); refs.titleButton = actionButton('rename-title', '', 'synavique-title-button'); refs.title = node('span', 'synavique-title-text');
    const titlePencil = node('img', 'icon'); titlePencil.src = iconPath('pencil'); titlePencil.alt = ''; titlePencil.width = 13; titlePencil.height = 13;
    refs.titleButton.append(refs.title, titlePencil); refs.titleHeading.append(refs.titleButton);
    refs.titleEditor = node('div', 'synavique-title-editor'); refs.titleEditor.hidden = true; refs.titleEditor.setAttribute('role', 'group'); refs.titleEditor.setAttribute('aria-label', tr('Rename conversation', '대화 제목 변경'));
    refs.titleInput = input('text', 'conversation-title'); refs.titleInput.maxLength = 120; refs.titleInput.setAttribute('aria-label', tr('Conversation title', '대화 제목')); refs.titleInput.setAttribute('aria-describedby', 'synavique-title-error'); refs.titleInput.title = tr('Enter to save · Escape to cancel', 'Enter 저장 · Escape 취소');
    refs.titleSave = actionButton('save-title', '', 'synavique-title-save'); controlIcon(refs.titleSave, 'check', tr('Save title', '제목 저장'));
    refs.titleCancel = actionButton('cancel-title', '', 'synavique-title-cancel'); controlIcon(refs.titleCancel, 'x', tr('Cancel title edit', '제목 수정 취소'));
    refs.titleError = node('span', 'synavique-title-error'); refs.titleError.id = 'synavique-title-error'; refs.titleError.setAttribute('role', 'alert'); refs.titleError.hidden = true;
    refs.titleEditor.append(refs.titleInput, refs.titleSave, refs.titleCancel, refs.titleError); titleArea.append(refs.titleHeading, refs.titleEditor);
    refs.roomSubtitle = node('p'); titleBlock.append(titleArea, refs.roomSubtitle);
    refs.modeBadge = node('span', 'synavique-mode-badge'); refs.settingsToggle = actionButton('settings', tr('Settings & notes', '설정·메모'), 'synavique-settings-toggle'); refs.settingsToggle.setAttribute('aria-controls', 'synavique-settings');
    refs.exportRoom = actionButton('export-room', tr('Export .md', '.md 내보내기'), 'synavique-settings-toggle', tr('Download the room record as Markdown. Attachments remain local file references.', '방 원문을 Markdown으로 내려받습니다. 첨부는 로컬 파일 경로 참조입니다.'));
    refs.autoScroll = actionButton('toggle-auto-scroll', tr('Auto-scroll', '자동 스크롤'), 'synavique-settings-toggle synavique-auto-scroll');
    refs.autoScrollLabel = node('span', 'synavique-auto-scroll-label'); refs.autoScrollState = node('span', 'synavique-auto-scroll-state'); refs.autoScroll.replaceChildren(refs.autoScrollLabel, refs.autoScrollState);
    refs.runStatus = node('span', 'synavique-run-status'); refs.runStatus.setAttribute('role', 'status'); refs.runStatus.setAttribute('aria-label', tr('AI activity', 'AI 작업 상태')); refs.providerStatuses = {};
    for (const provider of PROVIDERS) {
      const state = node('span', 'synavique-provider-status'); state.dataset.provider = provider; state.dataset.state = 'waiting';
      const dots = node('span', 'synavique-working-dots'); dots.setAttribute('aria-hidden', 'true'); dots.hidden = true;
      for (let i = 0; i < 3; i++) dots.append(node('span'));
      const label = node('span', 'synavique-provider-status-label', `${providerName(provider)} ${tr('Waiting', '대기')}`); state.append(dots, label); refs.runStatus.append(state); refs.providerStatuses[provider] = { root: state, dots, label };
    }
    titleBlock.append(refs.modeBadge);
    chatHeader.append(refs.roomToggle, titleBlock, refs.runStatus, refs.autoScroll, refs.exportRoom, refs.settingsToggle); chat.append(chatHeader);
    refs.notice = node('div', 'synavique-error'); refs.notice.setAttribute('role', 'alert'); refs.noticeText = node('span');
    refs.notice.append(refs.noticeText, actionButton('retry-room', tr('Reload', '다시 불러오기')), actionButton('dismiss-error', tr('Dismiss', '닫기'))); chat.append(refs.notice);
    refs.activity = node('p', 'synavique-activity'); refs.activity.setAttribute('role', 'status'); chat.append(refs.activity);
    const logWrap = node('div', 'synavique-log-wrap'); refs.log = node('div', 'synavique-log'); refs.log.tabIndex = 0; refs.log.setAttribute('role', 'log'); refs.log.setAttribute('aria-label', tr('Shared conversation messages', '공동 대화 메시지')); refs.log.setAttribute('aria-live', 'off');
    refs.loadingRoom = node('p', 'synavique-loading', tr('Loading conversation…', '대화를 불러오는 중…')); refs.loadingRoom.setAttribute('role', 'status');
    refs.empty = node('div', 'synavique-welcome');
    refs.empty.append(node('span', 'synavique-welcome-mark', 'S'), node('h3', '', tr('Choose your AI and start a conversation.', '함께할 AI를 선택하고 대화를 시작하세요.')),
      node('p', '', tr('Chat with Codex, Claude, Grok or Gemini. Joint replies and automatic discussion use Codex and Claude.', 'Codex, Claude, Grok, Gemini를 개별 선택해 대화하세요. 함께 답변과 자동 대화는 Codex·Claude가 지원합니다.')));
    const hints = node('div', 'synavique-welcome-hints'); hints.append(node('span', '', tr('Choose who answers below', '아래에서 답변할 AI 선택')), node('span', '', tr('Set a project folder when needed', '필요할 때 프로젝트 폴더 지정')), node('span', '', tr('Return to saved conversations anytime', '저장한 대화에서 계속 이어가기'))); refs.empty.append(hints);
    refs.earlier = actionButton('load-earlier', tr('Load earlier messages', '이전 메시지 더 보기'), 'synavique-earlier'); refs.earlier.hidden = true;
    refs.messageList = node('div', 'synavique-messages'); refs.log.append(refs.loadingRoom, refs.empty, refs.earlier, refs.messageList);
    topics = createSynaviqueTopics({ request, onBusyChange: () => { if (root) renderComposer(); } });
    refs.latest = actionButton('latest', `↓ ${tr('Latest messages', '최신 메시지')}`, 'synavique-latest'); logWrap.append(refs.log, refs.latest); chat.append(topics.element, logWrap);
    refs.interactions = node('div', 'synavique-interactions'); refs.interactions.hidden = true; refs.interactions.setAttribute('role', 'region'); refs.interactions.setAttribute('aria-label', tr('Pending CLI requests', '대기 중인 CLI 요청')); chat.append(refs.interactions);
    refs.composer = node('form', 'synavique-composer');
    const toolbar = node('div', 'synavique-composer-toolbar'); refs.targets = node('div', 'synavique-targets'); refs.targets.setAttribute('role', 'group'); refs.targets.setAttribute('aria-label', tr('Who should answer?', '답변할 AI'));
    refs.targets.append(node('span', 'synavique-target-caption', tr('Reply to', '답변할 AI')));
    refs.quickScope = node('span', 'synavique-quick-scope'); refs.quickScope.id = 'synavique-quick-scope'; refs.quickButtons = {};
    for (const id of [...PROVIDERS, 'both']) {
      const button = actionButton('target', id === 'both' ? tr('@Both', '@함께') : `@${providerName(id)}`, 'synavique-target'); button.dataset.target = id;
      if (id !== 'both') {
        button.setAttribute('aria-label', `@${providerName(id)}`);
        const mark = node('span', 'synavique-target-mark', synaviqueProviderMark(id)); mark.dataset.provider = id; mark.setAttribute('aria-hidden', 'true');
        button.replaceChildren(mark, node('span', '', providerName(id)));
      }
      if (id === 'both') {
        const marks = node('span', 'synavique-target-pair'); marks.setAttribute('aria-hidden', 'true');
        for (const provider of SYNAVIQUE_PEERS) { const mark = node('span', 'synavique-target-mark', synaviqueProviderMark(provider)); mark.dataset.provider = provider; marks.append(mark); }
        button.replaceChildren(marks, node('span', '', tr('@Both', '@함께'))); refs.targets.append(button); continue;
      }
      const seat = node('div', 'synavique-seat');
      const quick = refs.quickButtons[id] = actionButton('quick-model', providerName(id), 'synavique-quick-summary');
      quick.dataset.provider = id; quick.setAttribute('aria-controls', 'synavique-quick-panel'); quick.setAttribute('aria-describedby', refs.quickScope.id);
      seat.append(button); refs.targets.append(seat);
    }
    const reviewControls = node('div', 'synavique-review-controls');
    const reviewLabel = node('label', 'synavique-review synavique-check'); refs.review = input('checkbox', 'review'); refs.review.setAttribute('aria-label', tr('Automatic follow-up', '자동 대화')); reviewLabel.append(refs.review, node('span', 'synavique-followup-label', tr('Auto', '자동 대화')));
    refs.followupModes = node('div', 'synavique-followup-modes'); refs.followupModes.setAttribute('role', 'group'); refs.followupModes.setAttribute('aria-label', tr('Automatic conversation mode', '자동 대화 방식'));
    for (const mode of FOLLOWUP_MODES) { const button = actionButton('followup-mode', followupLabel(mode)); button.dataset.mode = mode; refs.followupModes.append(button); }
    refs.automaticLimit = node('select', 'synavique-review-rounds'); refs.automaticLimit.name = 'automaticLimit'; refs.automaticLimit.setAttribute('aria-label', tr('Maximum extra AI replies', '자동 추가 답변 한도'));
    for (let count = 1; count <= 8; count++) { const option = node('option', '', String(count)); option.value = String(count); refs.automaticLimit.append(option); }
    reviewControls.append(reviewLabel, refs.followupModes);
    refs.extraProgress = node('div', 'synavique-extra-progress'); refs.extraProgressLabel = node('span'); refs.extraProgressMeter = node('progress');
    refs.extraProgressMeter.setAttribute('aria-label', tr('Automatic extra replies used', '자동 추가 답변 사용량'));
    refs.extraProgressCount = node('span', 'synavique-extra-count'); refs.extraProgress.append(refs.extraProgressLabel, refs.automaticLimit, refs.extraProgressMeter, refs.extraProgressCount);
    toolbar.append(refs.targets, refs.quickScope, reviewControls, refs.extraProgress); refs.composer.append(toolbar);
    refs.quickPanel = node('section', 'synavique-quick-panel'); refs.quickPanel.id = 'synavique-quick-panel'; refs.quickPanel.hidden = true;
    refs.quickHeading = node('h3'); refs.quickHeading.tabIndex = -1; refs.quickHeading.id = 'synavique-quick-title'; refs.quickPanel.setAttribute('aria-labelledby', refs.quickHeading.id);
    refs.quickFields = node('fieldset', 'synavique-quick-fields'); refs.quickAi = {};
    for (const id of PROVIDERS) { refs.quickAi[id] = buildAiCard('quick', id); refs.quickFields.append(refs.quickAi[id].card); }
    refs.quickStatus = node('p', 'synavique-save-status'); refs.quickStatus.setAttribute('role', 'status');
    const quickActions = node('div', 'synavique-settings-buttons'); refs.quickCancel = actionButton('cancel-quick', tr('Cancel', '취소'));
    refs.quickSave = actionButton('save-quick', tr('Apply model settings', '모델 설정 적용'), 'is-primary'); quickActions.append(refs.quickCancel, refs.quickSave);
    refs.quickPanel.append(refs.quickHeading, refs.quickFields, refs.quickStatus, quickActions); refs.composer.append(refs.quickPanel);
    refs.prompt = area('message', 1, tr('Ask a question or describe what you want to work through…', '질문이나 함께 해결하고 싶은 일을 적어주세요…')); refs.prompt.setAttribute('aria-label', tr('Message', '메시지')); refs.prompt.maxLength = 50000;
    refs.fileInput = input('file', 'attachments'); refs.fileInput.multiple = true; refs.fileInput.accept = attachmentAccept; refs.fileInput.hidden = true; refs.fileInput.setAttribute('aria-label', tr('Choose images, videos or text files', '이미지·영상·텍스트 파일 선택'));
    refs.attachments = node('ul', 'synavique-draft-attachments'); refs.attachments.hidden = true;
      refs.attachmentHint = node('p', 'synavique-attachment-hint', tr('Up to 6 references · images ≤64 MiB, videos ≤256 MiB, UTF-8 text ≤1 MiB · uploads ≤256 MiB total. Uploaded media is checked when sent; Assets reuse their existing information. You can play a video in the larger preview; only a still frame is sent directly to AI, without motion or audio.', '참조 최대 6개 · 이미지 64 MiB, 영상 256 MiB, UTF-8 텍스트 1 MiB 이하 · 업로드 합계 256 MiB. 업로드한 미디어는 전송할 때 확인하고, 자산은 기존 정보를 연결합니다. 영상은 크게 보기에서 재생할 수 있으며, AI에게는 동작·소리가 아닌 정지 프레임만 직접 전달됩니다.')); refs.attachmentHint.hidden = true;
    const composerMain = node('div', 'synavique-composer-main'), inputBox = node('div', 'synavique-input-box synavique-input-frame');
    inputBox.append(refs.prompt, refs.fileInput, refs.attachments, refs.attachmentHint);
    const footer = node('div', 'synavique-composer-footer'); refs.composerHelp = node('p', 'synavique-composer-help');
    const sendButtons = node('div', 'synavique-send-buttons');
    refs.addFile = actionButton('attach-files', tr('Files', '파일'), 'synavique-file-add', tr('Upload files', '파일 업로드')); refs.addFile.setAttribute('aria-label', refs.addFile.title);
    refs.attach = actionButton('attach-assets', tr('Assets', '자산에서'), 'synavique-asset-add', tr('Add from Assets', '자산에서 추가')); refs.attach.setAttribute('aria-label', refs.attach.title);
    for (const button of [refs.addFile, refs.attach]) { const plus = node('img', 'icon'); plus.src = iconPath('plus'); plus.alt = ''; plus.width = 12; plus.height = 12; button.prepend(plus); }
    refs.appApprovalButton = actionButton('app-approval-settings', '', 'synavique-app-approval-button'); refs.appApprovalButton.setAttribute('aria-controls', 'synavique-settings synavique-defaults-title');
    refs.stop = actionButton('stop', tr('Stop', '중지'), 'is-stop'); refs.send = actionButton('send', tr('Send', '보내기'), 'is-primary'); refs.send.type = 'submit'; sendButtons.append(refs.stop, refs.send);
    const inputTools = node('div', 'synavique-input-tools synavique-composer-input-tools');
    const keyHint = node('span', 'synavique-key-hint', tr('Enter to send · Shift+Enter for a new line', 'Enter 보내기 · Shift+Enter 줄바꿈'));
    inputTools.append(refs.addFile, refs.attach, refs.appApprovalButton, keyHint);
    refs.composerHelp.hidden = true;
    refs.composerHint = node('p', 'synavique-composer-hint');
    inputBox.append(inputTools); composerMain.append(inputBox, sendButtons); footer.append(refs.composerHelp, refs.composerHint);
    refs.composer.append(composerMain, footer); chat.append(refs.composer);
    refs.inspector=node('aside','synavique-inspector');refs.inspector.setAttribute('aria-label',tr('Participants and permissions','참여자·권한'));
    const participantHeading=node('div','synavique-inspector-heading');
    participantHeading.append(node('h3','',tr('Participants','참여자')),refs.refreshHealth);
    const usageNote=node('p','synavique-quota-note',tr('Account-wide limits · includes use outside SYNAVIQUE','계정 전체 한도 · 시나비크 외 사용량 포함'));
    const controls=node('form','synavique-inspector-controls');
    refs.inspectorFields=node('fieldset');
    refs.inspectorProject=input('text','inspector-project',tr('No project folder selected','프로젝트 폴더 미지정'));
    refs.inspectorProject.className='synavique-inspector-project';refs.inspectorProject.spellcheck=false;
    const permissionHeading=node('div','synavique-inspector-heading');permissionHeading.append(node('h3','',tr('Work permissions','작업 권한')),actionButton('settings',tr('More settings','추가 설정'),'synavique-inspector-more'));
    const pathRow=node('div','synavique-inspector-path');pathRow.append(refs.inspectorProject,actionButton('pick-folder',tr('Browse','선택')));
    const editLabel=node('label','synavique-inspector-toggle');refs.inspectorMode=input('checkbox','inspector-mode');editLabel.append(node('span','',tr('Project file edits','프로젝트 파일 수정')),refs.inspectorMode);
    const webLabel=node('label','synavique-inspector-toggle');refs.inspectorWeb=input('checkbox','inspector-web');webLabel.append(node('span','',tr('Web search','웹 검색')),refs.inspectorWeb);
    const approvals=node('fieldset','synavique-inspector-approvals'), approvalOptions=node('div','synavique-inspector-approval-options');approvals.append(node('legend','',tr('AWIW tool approvals','AWIW 도구 승인')),approvalOptions);
    for(const [value,label] of [['ask',tr('Ask','매번 확인')],['read',tr('Reading','읽기 허용')],['actions',tr('Actions','작업 허용')]]){
      const choice=node('label'),radio=input('radio','inspector-appApproval');radio.value=value;choice.append(radio,node('span','',label));approvalOptions.append(choice);
    }
    const protectedNote=node('p','synavique-permission-note',tr('Deletion, installation and external uploads still need individual confirmation.','삭제·설치·외부 업로드는 별도 확인합니다.'));
    refs.inspectorNote=area('inspector-note',4,tr('Goals, decisions and constraints…','목표·결정 사항·제약…'));
    refs.inspectorFields.append(permissionHeading,field(tr('Project folder','프로젝트 폴더'),pathRow),editLabel,webLabel,approvals,protectedNote,field(tr('Conversation notes','대화 메모'),refs.inspectorNote));
    refs.inspectorStatus=node('span','synavique-inspector-status');refs.inspectorStatus.setAttribute('role','status');
    refs.inspectorSave=actionButton('save-settings',tr('Save','저장'),'is-primary');
    const inspectorFooter=node('div','synavique-inspector-save');inspectorFooter.append(refs.inspectorStatus,refs.inspectorSave);
    refs.inspectorDefaults=actionButton('defaults',tr('Configure new conversation defaults','새 대화 기본 설정'));
    controls.append(refs.inspectorFields,inspectorFooter,refs.inspectorDefaults);
    refs.inspector.append(participantHeading,refs.health,usageNote,controls);
    refs.settings = buildSettings(); layout.append(sidebar, chat, refs.inspector); root.append(layout, refs.settings);
    controlIcon(refs.settingsToggle, 'settings-2', tr('Settings & notes', '설정·메모'));
    controlIcon(refs.refreshHealth, 'refresh-cw', tr('Refresh status', '상태 새로고침'));
    refs.defaultsDialog = buildDefaults(); root.append(refs.defaultsDialog); host.replaceChildren(root);
    refs.prompt.value = currentDraft(); updateLayout(); renderNotice(); renderHealth(); renderRooms(); renderMessages(); loadSettingsForm(); renderDefaults(); resizePrompt();
  }
  function mount(targetHost) {
    unmount(); host = targetHost; lifecycle++;
    events = new AbortController(); requestController = new AbortController();
    let handoff = null;
    try { handoff = consumeHomeChatDraft(window.location.hash, window.sessionStorage); } catch { /* Unavailable storage must not block the workspace. */ }
    const requestedRoom = handoff?.room || homeConversationId(window.location.hash);
    if (requestedRoom) selectedId = requestedRoom;
    else if (handoff) selectedId = '';
    // Never submit from a navigation handoff or replace a draft already typed
    // in this workspace. The user's next Send follows normal room approvals.
    if (handoff) {
      target = handoff.target;
      const key = selectedId || '__new__', previous = drafts.get(key) || '';
      drafts.set(key, previous ? previous + '\n\n' + handoff.text : handoff.text);
    }
    selectInitialRoom = !handoff && Boolean(selectedId || !currentDraft());
    if (handoff || requestedRoom) {
      const query = new URLSearchParams(window.location.hash.split('?')[1] || '');
      query.delete('homeDraft'); query.delete('room');
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search + '#synavique/chat' + (query.size ? '?' + query : ''));
    }
    build(); const options = { signal: events.signal };
    root.addEventListener('click', event => {
      const button = event.target.closest?.('button[data-syn-action]');
      if (!button || button.disabled) return;
      // Use the same action for pointer, assistive, and automation clicks.
      // Prevent the submit button's additional native activation from sending twice.
      if (button === refs.send) event.preventDefault();
      void handleAction(button);
    }, options);
    root.addEventListener('submit', event => { event.preventDefault(); if (event.target === refs.composer) void send(); else if (event.target === refs.settingsForm) void saveSettings(); else if (event.target === refs.defaultsForm) void saveDefaults(); }, options);
    refs.prompt.addEventListener('input', () => { drafts.set(selectedId || '__new__', refs.prompt.value); resizePrompt(); renderComposer(); }, options);
    refs.titleInput.addEventListener('input', () => { if (titleEdit && !titleEdit.saving) { titleEdit.value = refs.titleInput.value; titleEdit.error = ''; renderHeading(); } }, options);
    refs.titleInput.addEventListener('compositionstart', () => { titleComposing = true; }, options);
    refs.titleInput.addEventListener('compositionend', () => { titleComposing = false; }, options);
    refs.titleInput.addEventListener('keydown', event => {
      if (event.isComposing || titleComposing || event.keyCode === 229) return;
      if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void saveTitle(); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelTitleEdit(); }
    }, options);
    refs.fileInput.addEventListener('change', () => { stageAttachments(refs.fileInput.files); refs.fileInput.value = ''; }, options);
    refs.prompt.addEventListener('paste', event => {
      const files = Array.from(event.clipboardData?.files || []);
      if (files.length && !busy()) { event.preventDefault(); stageAttachments(files); }
    }, options);
    refs.prompt.addEventListener('compositionstart', () => { composition = true; }, options);
    refs.prompt.addEventListener('compositionend', () => { composition = false; }, options);
    refs.prompt.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !composition && event.keyCode !== 229) { event.preventDefault(); void send(); } }, options);
    refs.review.addEventListener('change', () => { if (!busy()) { review = refs.review.checked; saveViewPreferences(); } renderComposer(); }, options);
    refs.automaticLimit.addEventListener('change', () => { const value = Number(refs.automaticLimit.value); if (!busy() && review && Number.isInteger(value) && value >= 1 && value <= 8) { automaticLimit = value; saveViewPreferences(); } renderComposer(); }, options);
    refs.settingsForm.addEventListener('input', captureSettings, options); refs.settingsForm.addEventListener('change', captureSettings, options);
    refs.inspectorFields.addEventListener('input', captureInspector, options); refs.inspectorFields.addEventListener('change', captureInspector, options);
    refs.commandCandidatesList.addEventListener('change', event => {
      const control = event.target.closest?.('input[data-command-candidate]'), state = commandCandidateDrafts.get(selectedId);
      if (!control || control.disabled || !state || busy() || commandProjectChanged()) return;
      if (control.checked) state.selected.add(control.dataset.commandCandidate); else state.selected.delete(control.dataset.commandCandidate);
      renderCommandCandidates();
    }, options);
    refs.defaultsForm.addEventListener('input', captureDefaults, options); refs.defaultsForm.addEventListener('change', captureDefaults, options);
    refs.quickFields.addEventListener('input', captureQuick, options); refs.quickFields.addEventListener('change', captureQuick, options);
    refs.defaultsDialog.addEventListener('cancel', event => { event.preventDefault(); closeDefaults(); }, options);
    refs.settings.addEventListener('cancel', event => { event.preventDefault(); settingsOpen = false; updateLayout(); refs.settingsToggle.focus(); }, options);
    refs.search.addEventListener('input', () => { searchQuery = refs.search.value; clearTimeout(searchTimer); searchController?.abort(); searchRevision++; searching = Boolean(searchQuery.trim()); renderRooms(); searchTimer = setTimeout(() => void search(), 220); }, options);
    refs.messageList.addEventListener('toggle', handleDisclosure, { ...options, capture: true });
    refs.log.addEventListener('scroll', () => { nearBottom = refs.log.scrollHeight - refs.log.scrollTop - refs.log.clientHeight < 90; refs.latest.hidden = !timelinePage?.hasMoreAfter && (nearBottom || !messages.length); }, { ...options, passive: true });
    document.addEventListener('selectionchange', () => {
      if ([...messageNodes.values()].some(record => record.bodyDeferred && !bodySelected(record.body))) renderMessages();
    }, options);
    root.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || refs.defaultsDialog.open) return;
      if (titleEdit) { event.preventDefault(); cancelTitleEdit(); return; }
      if (attachmentPreview || mediaPreviews.isOpen || root.querySelector('.synavique-asset-dialog[open]')) return;
      if (quickProvider) { event.preventDefault(); closeQuick(); loadSettingsForm(); }
      else if (settingsOpen) { settingsOpen = false; updateLayout(); refs.settingsToggle.focus(); }
    }, options);
    window.addEventListener('awiw:languagechange', () => { const nextHost = host; if (nextHost) mount(nextHost); }, options);
    window.addEventListener('focus', refreshBackgroundHealth, options);
    document.addEventListener('visibilitychange', refreshBackgroundHealth, options);
    void refreshHealth(); void refreshRooms({ initial: true }); void loadDefaultConfig(); if (showingTrash) void refreshTrash();
    usageTimer = setInterval(() => {
      if (root && !document.hidden) {
        if (!usageLoading) void refreshUsage({ refresh: false });
        refreshBackgroundHealth();
      }
    }, 60000);
  }
  function unmount() {
    titleEdit = null; titleComposing = false;
    topics?.destroy(); topics = null;
    lifecycle++; roomRevision++; searchRevision++; listRevision++; trashRevision++;
    assetPicker.close({ focus: false }); closeAttachmentPreview({ focus: false });
    closeDefaults(); closeQuick({ force: true, focus: false }); usageController?.abort(); usageRevision++; usageLoading = false; usage = null;
    roomConfigController?.abort(); defaultConfigController?.abort(); roomConfigRevision++; defaultConfigRevision++;
    commandCandidatesController?.abort(); commandCandidatesRevision++;
    events?.abort(); requestController?.abort(); searchController?.abort(); healthController?.abort(); healthRevision++; healthPending = null; healthCheckedAt = 0; picker.cancel(); closeStream();
    clearTimeout(loginPollTimer); loginPending = null; clearTimeout(searchTimer); clearTimeout(highlightTimer); clearInterval(usageTimer); usageTimer = null;
    loadingRooms = false; loadingRoom = false; checkingHealth = false; sending = false; saving = false; stopping = false; composition = false; exporting = false;
    roomConfigLoading = false; defaultLoading = false; defaultSaving = false;
    roomMutation = ''; loadingTrash = false; trashError = '';
    for (const task of detailRequests.values()) task.controller.abort(); detailRequests.clear(); parentMessages.clear(); timelinePage = null; timelineAnchor = '';
    for (const attached of attachmentDrafts.values()) for (const item of attached) disposeAttachmentPreview(item);
    mediaPreviews.reset(); draftAttachmentNodes.clear(); messageNodes.clear(); interactionNodes.clear(); host = null; root = null; refs = {};
  }
  // Navigation is supplied by the shell for future asset handoffs; this route
  // deliberately does not navigate to account settings or manage provider auth.
  void navigate;
  return { mount, unmount };
}
