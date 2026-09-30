import { t } from './i18n.js';
import { prototypeOption as optionLabel } from './locales/prototype.js';
const tr = (key, values) => t(`prototype.${key}`, values);

// Read-only desktop reference: Main.qml 216-233; Civitai*Page.qml;
// Comfy*Page.qml. All records below are explicitly local prototype fixtures.
export function createIntegrations({ icon = () => '', escapeHtml, toast = () => {}, navigate = () => {}, openPrompt = () => {}, openAsset = () => {} }) {
  const esc = escapeHtml || (value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const models = [
    { id: 'sample-architecture', name: 'Architectural light', creator: 'sample.studio', type: 'LoRA', base: 'SDXL', photo: 'architecture.jpg', get description() { return tr('architectureDescription'); }, words: ['architectural light', 'concrete geometry'], versions: [{ get name() { return tr('versionSample', { version: 'v2' }); }, file: 'architectural-light-v2.safetensors', size: '182 MB', precision: 'fp16', format: 'SafeTensor' }, { get name() { return tr('versionSample', { version: 'v1' }); }, file: 'architectural-light-v1.safetensors', size: '144 MB', precision: 'fp16', format: 'SafeTensor' }] },
    { id: 'sample-landscape', name: 'Alpine atmosphere', creator: 'sample.landscapes', type: 'Checkpoint', base: 'SDXL', photo: 'landscape.jpg', get description() { return tr('landscapeDescription'); }, words: ['alpine atmosphere', 'natural light'], versions: [{ get name() { return tr('versionSample', { version: 'v1' }); }, file: 'alpine-atmosphere.safetensors', size: '6.4 GB', precision: 'fp16', format: 'SafeTensor' }] },
    { id: 'sample-texture', name: 'Natural textures', creator: 'sample.materials', type: 'LoRA', base: 'SDXL', photo: 'botanical.jpg', get description() { return tr('textureDescription'); }, words: ['natural texture', 'organic detail'], versions: [{ get name() { return tr('versionSample', { version: 'v1' }); }, file: 'natural-textures.safetensors', size: '148 MB', precision: 'fp16', format: 'SafeTensor' }] },
  ];
  const images = [
    { id: 'coast', name: 'Quiet coast', image: 'coast.jpg', creator: 'sample.landscapes', model: 'Alpine atmosphere', tags: 'coast landscape light', prompt: 'A quiet coastline, soft natural light, muted colors', negative: 'blurry, oversaturated' },
    { id: 'botanical', name: 'Botanical study', image: 'botanical.jpg', creator: 'sample.materials', model: 'Natural textures', tags: 'botanical texture organic', prompt: 'A botanical still life, organic textures, soft window light', negative: 'blurry' },
    { id: 'city', name: 'City lines', image: 'city.jpg', creator: 'sample.studio', model: 'Architectural light', tags: 'city architecture light', prompt: 'An urban avenue, architectural lines, natural light', negative: 'oversaturated' },
  ];
  const nodes = [
    { name: 'CheckpointLoaderSimple', group: 'loaders', get label() { return tr('nodeLoad'); }, get detail() { return tr('nodeLoadDetail'); } },
    { name: 'CLIPTextEncode', group: 'conditioning', get label() { return tr('nodeEncode'); }, get detail() { return tr('nodeEncodeDetail'); } },
    { name: 'EmptyLatentImage', group: 'latent', get label() { return tr('nodeSize'); }, get detail() { return tr('nodeSizeDetail'); } },
    { name: 'KSampler', group: 'sampling', get label() { return tr('nodeSample'); }, get detail() { return tr('nodeSampleDetail'); } },
    { name: 'VAEDecode', group: 'latent', get label() { return tr('nodeDecode'); }, get detail() { return tr('nodeDecodeDetail'); } },
    { name: 'SaveImage', group: 'image', get label() { return tr('nodeSave'); }, get detail() { return tr('nodeSaveDetail'); } },
  ];
  const updates = [
    { id: 'announcement', get source() { return tr('officialAnnouncement'); }, get title() { return tr('announcementTitle'); }, date: '샘플 날짜', get body() { return tr('announcementBody'); } },
    { id: 'changelog', get source() { return tr('changelog'); }, get title() { return tr('changelogTitle'); }, date: '샘플 날짜', get body() { return tr('changelogBody'); } },
    { id: 'justmaier', get source() { return tr('justMaierArticle'); }, get title() { return tr('authorArticleTitle'); }, date: '샘플 날짜', get body() { return tr('authorArticleBody'); } },
  ];
  const state = {
    search: '', model: models[0].id, version: 0,
    curate: { name: 'Natural light', people: '', model: '', base: 'SDXL', include: '', exclude: '', sort: 'Most reactions', period: 'Week' },
    feeds: [{ name: 'Natural light', include: 'light' }, { name: 'Material study', include: 'texture' }], feed: -1, curateApplied: null, curateDetail: '',
    studioMode: 'images', imageIds: ['coast', 'botanical'], selectedImage: 'coast',
    post: { title: 'A study in natural light', tags: 'landscape, light', description: '세션에 보관하는 이미지 포스트 초안 예시입니다.', positive: images[0].prompt, negative: images[0].negative, seed: '284719', steps: '28', cfg: '6.5', sampler: 'dpmpp_2m' },
    imageEdits: {}, postSaved: null,
    article: { title: '빛을 관찰하는 작은 기록', tags: 'workflow, notes', category: 'Guide · 샘플', rating: 'PG', body: '## 시작하며\n\n관찰한 장면과 사용한 설정을 정리합니다.\n\n## 작업 과정\n\n이미지와 프롬프트, 모델을 함께 기록해 보세요.' },
    articleSaved: null, articlePreview: false, studioReview: false, pendingArticleTemplate: '',
    updateFilter: 'all', updateQuery: '', update: 0,
    environment: 'GPU 작업 환경 · 구성 예시', setup: false, setupTarget: '', setupRuntime: 'Default',
    launch: { preset: 'Default', manager: 'Disabled', memory: 'Automatic', attention: 'Automatic', output: '', modelPath: '', args: '' },
    nodeQuery: '', nodeFavoriteOnly: false, nodeFavorites: new Set(['KSampler']), stage: 3, workflow: ['CheckpointLoaderSimple', 'CLIPTextEncode', 'EmptyLatentImage', 'KSampler', 'VAEDecode', 'SaveImage'],
    workflowFields: { prompt: 'A quiet coast, soft natural light', width: '1024', height: '1024', seed: '284719', steps: '28', cfg: '6.5', sampler: 'dpmpp_2m', scheduler: 'karras', prefix: 'ComfyUI' },
    updateTarget: 'core', updateReview: false,
    nodeMode: 'installed', installSource: 'Registry', nodeSearch: '', nodeReview: '', repository: '', folder: '',
    command: '', helper: 'Quick checks', savedCommands: [], transcriptHidden: false,
  };
  const bound = new WeakMap();
  const btn = (label, action, value = '', cls = '') => `<button type="button" class="button ${cls}" data-int="${esc(action)}" data-value="${esc(value)}"${['studio-mode', 'article-preview', 'node-mode', 'install-source', 'console-helper'].includes(action) ? ` aria-pressed="${cls === 'primary'}"` : ''}>${label}</button>`;
  const offline = label => `<span class="integration-gated">${btn(esc(label), 'offline', '', 'subtle').replace('<button ', '<button disabled ')}<small class="muted">${tr('connectToUse')}</small></span>`;
  const field = (label, key, value, placeholder = '', type = 'text') => `<label class="field"><span>${esc(label)}</span><input data-field="${esc(key)}" type="${type}" value="${esc(value)}" placeholder="${esc(placeholder)}"></label>`;
  const select = (label, key, value, options) => `<label class="field"><span>${esc(label)}</span><select data-field="${esc(key)}">${options.map(o => `<option value="${esc(o)}" ${o === value ? 'selected' : ''}>${esc(optionLabel(o))}</option>`).join('')}</select></label>`;
  const area = (label, key, value, rows = 4) => `<label class="field"><span>${esc(label)}</span><textarea data-field="${esc(key)}" rows="${rows}" spellcheck="false">${esc(value)}</textarea></label>`;
  const tags = values => `<div class="tag-list">${values.map(v => `<span class="status-pill">${esc(v)}</span>`).join('')}</div>`;
  // The outer shell owns the page heading and category navigation.
  const heading = (_title, _description, actions = '') => actions ? `<div class="toolbar integration-heading">${actions}</div>` : '';
  const sampleNote = () => ("<p class=\"muted small integration-note\">" + tr('prototypeNote') + "</p>");
  const panel = (title, content, cls = '') => `<section class="panel ${cls}"><h2>${esc(title)}</h2>${content}</section>`;
  const photo = (filename, alt, style = '') => `<img class="integration-photo" src="/public/media/${esc(filename)}" alt="${esc(alt)}" ${style ? `style="${style}"` : ''}>`;
  const environment = () => `<div class="toolbar integration-context">${icon('workflow')}<strong>${esc(optionLabel(state.environment))}</strong><span class="status-pill">${tr('disconnected')}</span><span class="muted small">${tr('environmentUnchecked')}</span></div>`;
  const row = (title, subtitle, action, value, active = false, leading = '') => `<button type="button" class="record-row ${active ? 'selected' : ''}" data-int="${action}" data-value="${esc(value)}" aria-pressed="${active}">${leading}<span><strong>${esc(title)}</strong><small class="muted">${esc(subtitle)}</small></span>${icon('chevron-right')}</button>`;

  function searchView() {
    const q = state.search.trim().toLowerCase();
    const matches = models.filter(m => [m.name, m.type, m.base, m.creator, m.id, ...m.words].join(' ').toLowerCase().includes(q));
    const model = matches.find(m => m.id === state.model) || matches[0];
    if (state.model !== (model?.id || '')) { state.model = model?.id || ''; state.version = 0; }
    const version = model ? model.versions[state.version] || model.versions[0] : null;
    return heading('Civitai Search', tr('searchDescription')) + sampleNote() +
      `<form data-int-form="search" class="toolbar">${field(tr('searchModels'), 'search', state.search, 'Model name, model ID, version ID, hash, AIR, URL')}${btn(icon('search') + tr('sampleSearch'), 'search', '', 'primary')}</form><p class="muted small">${tr('sampleModelSearchHelp')}</p>` +
      `<div class="split-layout"><section class="panel"><div class="toolbar"><h2>${tr('modelHeading')}</h2><span class="status-pill">${tr('resultCount', { count: matches.length })}</span></div><div class="record-list">${matches.length ? matches.map(m => row(m.name, `${m.type} · ${m.base} · ${m.creator}`, 'select-model', m.id, m.id === state.model, photo(m.photo, '', 'width:64px;height:64px;object-fit:cover;border-radius:8px'))).join('') : ("<p class=\"muted\">" + tr('noSampleModels') + "</p>")}</div></section>` +
      (model ? panel(model.name, `${photo(model.photo, model.name, 'width:100%;max-height:230px;object-fit:cover;border-radius:10px')}<p>${esc(model.description)}</p>${tags([model.type, model.base, model.creator])}<h3>${tr('versionsFiles')}</h3>${select(tr('version'), 'version', String(state.version), model.versions.map((_, i) => String(i))).replace(/<option value="(\d+)"([^>]*)>\d+<\/option>/g, (_, i, attrs) => `<option value="${i}"${attrs}>${esc(model.versions[Number(i)].name)}</option>`)}<div class="panel"><strong>${esc(version.file)}</strong><p class="muted small">PRIMARY · ${esc(version.size)} · ${version.precision} · ${version.format}</p><p class="small">${tr('localOwnershipUnchecked')}</p>${offline(tr('downloadAssets'))}</div><h3>${tr('trainedWords')}</h3>${tags(model.words)}<div class="toolbar">${btn(tr('copyTrainedWords'), 'copy-words')}${btn(tr('useCompose'), 'use-model-words', '', 'subtle')}</div>`) : panel(tr('modelDetails'), ("<p class=\"muted\">" + tr('modelDetailsHelp') + "</p>"))) + '</div>';
  }

  function curateMatches() {
    const f = state.curateApplied || {};
    const required = String(f.include || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    const excluded = String(f.exclude || '').toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
    let result = images.filter(i => { const text = `${i.prompt} ${i.tags}`.toLowerCase(); return required.every(w => text.includes(w)) && !excluded.some(w => text.includes(w)) && (!f.people || i.creator.toLowerCase().includes(f.people.toLowerCase())) && (!f.model || i.model.toLowerCase().includes(f.model.toLowerCase())); });
    if (f.sort === 'Oldest') result = [...result].reverse();
    return result;
  }
  function curateView() {
    const f = state.curate;
    const matches = curateMatches();
    const detail = matches.find(i => i.id === state.curateDetail);
    return heading('Civitai Curate', tr('curateDescription'), btn(tr('newCurate'), 'new-feed', '', 'primary')) + sampleNote() +
      `<div class="split-layout"><div>${panel(tr('savedCurates'), `<div class="record-list">${state.feeds.map((item, i) => row(item.name, item.include ? tr('includeValue', { value: item.include }) : tr('allSamples'), 'select-feed', i, state.feed === i)).join('')}</div>`)}${panel(tr('feedSources'), `<div class="field-grid">${field(tr('feedName'), 'curate.name', f.name)}${field(tr('people'), 'curate.people', f.people, 'sample.landscapes')}${field(tr('modelsVersions'), 'curate.model', f.model, 'Alpine atmosphere')}${select(tr('baseModels'), 'curate.base', f.base, ['SDXL'])}${field(tr('promptInclude'), 'curate.include', f.include, tr('commaExamples'))}${field(tr('promptExclude'), 'curate.exclude', f.exclude, tr('commaSeparated'))}${select(tr('feedOrder'), 'curate.sort', f.sort, ['Most reactions', 'Most comments', 'Most collected', 'Newest', 'Oldest', 'Random'])}${select(tr('timeWindow'), 'curate.period', f.period, ['All time', 'Week', 'Month', 'Year', 'Day'])}</div><p class="muted small">${tr('curateFilterNote')}</p><div class="toolbar">${btn(tr('applySamples'), 'apply-curate', '', 'primary')}${btn(tr('saveCurate'), 'save-feed')}</div>`)}</div>` +
      panel(tr('imageFeed', { count: matches.length }), `<div class="integration-image-grid">${matches.length ? matches.map(i => `<article class="panel">${photo(i.image, i.name, 'width:100%;height:180px;object-fit:cover;border-radius:8px')}<h3>${esc(i.name)}</h3><p class="muted small">${esc(i.creator)} · SDXL</p><p>${esc(i.prompt)}</p>${tags([i.model])}<div class="toolbar">${btn(tr('usePrompt'), 'use-image-prompt', i.id)}${btn(tr('viewDetails'), 'inspect-curate', i.id, 'subtle')}</div></article>`).join('') : ("<p class=\"muted\">" + tr('noMatchingSamples') + "</p>")}</div>${detail ? `<section class="panel"><div class="toolbar"><h3>${esc(detail.name)}</h3>${btn(tr('close'), 'inspect-curate', '')}</div><h4>${tr('whyMatched')}</h4><p class="muted small">${tr('whyMatchedNote')}</p><h4>${tr('modelsUsed')}</h4>${tags([detail.model, 'SDXL'])}<p class="muted small">${tr('ownershipSettingsUnchecked')}</p><h4>${tr('prompt')}</h4><p>${esc(detail.prompt)}</p><h4>${tr('negativePrompt')}</h4><p>${esc(detail.negative)}</p>${btn(tr('useCompose'), 'use-image-prompt', detail.id)}</section>` : ("<p class=\"muted small\">" + tr('selectImageHelp') + "</p>")}`) + '</div>';
  }

  function studioView() {
    const mode = state.studioMode;
    const p = state.post;
    const a = state.article;
    const selected = images.find(i => i.id === state.selectedImage) || images[0];
    const templateNames = { blank: tr('blankArticle'), showcase: tr('imageShowcase'), guide: tr('guideTutorial') };
    const templateConfirmation = mode === 'articles' && state.pendingArticleTemplate ? panel(tr('replaceArticle'), `<p><strong>${esc(templateNames[state.pendingArticleTemplate])}</strong> ${tr('templateReplacementNote')}</p><p class="muted small">${tr('cancelTemplateNote')}</p><div class="toolbar">${btn(tr('keepBody'), 'cancel-article-template')}${btn(tr('applyTemplate'), 'confirm-article-template', '', 'primary')}</div>`, 'integration-confirmation') : '';
    const controls = `<div class="toolbar" role="group" aria-label="${tr('studioType')}">${btn(tr('images'), 'studio-mode', 'images', mode === 'images' ? 'primary' : 'subtle')}${btn(tr('articles'), 'studio-mode', 'articles', mode === 'articles' ? 'primary' : 'subtle')}</div>`;
    let content;
    if (mode === 'images') {
      content = `<div class="split-layout"><div>${panel(tr('imageOrder'), `<div class="record-list">${state.imageIds.map((id, i) => { const item = images.find(x => x.id === id); return row(`${i + 1}. ${item.name}`, tr('sampleImage'), 'studio-image', id, id === state.selectedImage, photo(item.image, '', 'width:56px;height:56px;object-fit:cover;border-radius:6px')); }).join('')}</div><div class="toolbar">${btn(tr('moveEarlier'), 'image-earlier')}${btn(tr('moveLater'), 'image-later')}${btn(tr('addSampleImage'), 'add-image', '', 'subtle')}</div>`)}${panel(tr('selectedImage'), `${photo(selected.image, selected.name, 'width:100%;max-height:310px;object-fit:cover;border-radius:8px')}<p class="muted small">${esc(selected.name)} · ${tr('notUploadedSample')}</p>`)}</div><div>${panel(tr('post'), `<div class="field-grid">${field(tr('optionalTitle'), 'post.title', p.title)}${field(tr('optionalTags'), 'post.tags', p.tags, tr('tagsLimit'))}</div>${area(tr('description'), 'post.description', p.description, 3)}`)}${panel(tr('prompt'), area(tr('positivePrompt'), 'post.positive', p.positive) + area(tr('negativePrompt'), 'post.negative', p.negative, 2))}${panel(tr('resourcesSettings'), `${tags([selected.model, 'SDXL', tr('sampleResources')])}<div class="field-grid">${field(tr('seed'), 'post.seed', p.seed)}${field(tr('steps'), 'post.steps', p.steps, '', 'number')}${field(tr('guidance'), 'post.cfg', p.cfg)}${field(tr('sampler'), 'post.sampler', p.sampler)}</div>${offline(tr('addResource'))}`)}</div></div>`;
    } else {
      content = `<div class="split-layout"><div>${panel(tr('postSettings'), `<div class="field-grid">${field(tr('title'), 'article.title', a.title)}${field(tr('tags'), 'article.tags', a.tags)}${select(tr('contentRating'), 'article.rating', a.rating, ['PG', 'PG13', 'R', 'X', 'XXX', 'Blocked'])}${select(tr('category'), 'article.category', a.category, ['Guide · 샘플', 'Showcase · 샘플', 'None'])}</div><h3>${tr('articleCover')}</h3>${photo('coast.jpg', tr('coverSample'), 'width:100%;max-height:160px;object-fit:cover;border-radius:8px')}<p class="muted small">${tr('coverNote')}</p>${offline(tr('chooseCover'))}<h3>${tr('attachments')}</h3><p class="muted small">${tr('attachmentsNote')}</p>`)}${panel(tr('articleDrafts'), `${btn(tr('blankArticle'), 'article-template', 'blank')}${btn(tr('imageShowcase'), 'article-template', 'showcase')}${btn(tr('guideTutorial'), 'article-template', 'guide')}`)}</div>` +
        panel(tr('writing'), `<div class="toolbar">${btn('Markdown', 'article-preview', 'no', state.articlePreview ? 'subtle' : 'primary')}${btn(tr('textPreview'), 'article-preview', 'yes', state.articlePreview ? 'primary' : 'subtle')}</div>${state.articlePreview ? `<article class="integration-article-preview"><h2>${esc(a.title)}</h2><div style="white-space:pre-wrap;line-height:1.8">${esc(a.body)}</div><p class="muted small">${tr('articlePreviewNote')}</p></article>` : area(tr('articleBody'), 'article.body', a.body, 16)}<p class="muted small">${tr('articleFeatures')}</p>`) + '</div>';
    }
    const saved = mode === 'images' ? state.postSaved : state.articleSaved;
    return heading('Civitai Studio', tr('studioDescription'), controls) + sampleNote() + templateConfirmation + content + `<div class="toolbar integration-footer"><span class="muted small">${saved ? tr('sessionDraftSaved') : tr('sampleDraftEditing')}</span>${btn(tr('saveSessionDraft'), 'save-studio', '', 'primary')}${btn(tr('reviewSubmission'), 'review-studio')}${offline(tr('unpublishedDraft'))}</div>${state.studioReview ? panel(tr('submissionDisconnected'), `<p><strong>${esc(mode === 'images' ? p.title || tr('untitledPost') : a.title || tr('untitledArticle'))}</strong></p><p>${mode === 'images' ? tr('submissionImageCount', { count: state.imageIds.length }) : `${tr('characterCount', { count: a.body.length })} · ${esc(a.rating)} · ${esc(optionLabel(a.category))}`}</p><p class="muted">${tr('submissionNote')}</p>${btn(tr('closeReview'), 'close-studio-review')}`) : ''}`;
  }

  function civitaiUpdatesView() {
    const result = updates.filter(u => (state.updateFilter === 'all' || u.id === state.updateFilter) && `${u.title} ${u.body}`.includes(state.updateQuery));
    const item = result.find(u => u === updates[state.update]) || result[0];
    state.update = item ? updates.indexOf(item) : -1;
    return heading('Civitai Updates', tr('updatesDescription'), offline(tr('refresh'))) + sampleNote() +
      `<div class="toolbar">${select(tr('sources'), 'updateFilter', state.updateFilter, ['all', 'announcement', 'changelog', 'justmaier']).replace('>all<', (">" + tr('allUpdates') + "<")).replace('>announcement<', (">" + tr('officialAnnouncement') + "<")).replace('>changelog<', (">" + tr('changelog') + "<")).replace('>justmaier<', (">" + tr('justMaierArticle') + "<"))}${field(tr('searchTitleBody'), 'updateQuery', state.updateQuery)}${btn(tr('sampleSearch'), 'filter-updates')}</div>` +
      `<div class="split-layout">${panel(tr('timeline'), `<div class="record-list">${result.map(u => row(u.title, u.source, 'select-update', updates.indexOf(u), u === item)).join('') || ("<p class=\"muted\">" + tr('noMatches') + "</p>")}</div>`)}${item ? panel(item.title, `${tags([item.source, tr('sampleContent')])}<p style="line-height:1.9">${esc(item.body)}</p><div class="toolbar">${btn(tr('copyBody'), 'copy-update')}${offline(tr('openCivitai'))}</div>`) : panel(tr('updateDetails'), ("<p class=\"muted\">" + tr('updatesEmpty') + "</p>"))}</div>`;
  }

  function launcherView() {
    const l = state.launch;
    return heading('Comfy Launcher', tr('launcherDescription'), btn(state.setup ? tr('backLauncher') : tr('exploreSetup'), 'toggle-setup', '', 'subtle')) + sampleNote() + environment() +
      (state.setup ? `<div class="split-layout">${panel(tr('comfySetup'), `${tags(['1 PC check', '2 Install plan', '3 Review', '4 Install'].map(optionLabel))}<p>${tr('setupFlow')}</p><div class="field-grid">${field(tr('installLocation'), 'setupTarget', state.setupTarget, tr('installFolderPlaceholder'))}${select(tr('runtime'), 'setupRuntime', state.setupRuntime, ['Default', 'CPU'])}</div><h3>${tr('migrationPreview')}</h3>${tags(['Settings', 'Workflows', 'Model folders', 'Output folders', 'Custom Nodes'].map(optionLabel))}<div class="toolbar">${offline(tr('scanAgain'))}${offline(tr('reviewPlan'))}${offline(tr('installComfy'))}</div>`)}${panel(tr('thisPc'), (("<dl><dt>" + tr('graphicsMemory') + "</dt><dd>") + tr('checkAfterConnection') + ("</dd><dt>" + tr('memoryDrive') + "</dt><dd>") + tr('checkAfterConnection') + ("</dd><dt>" + tr('detectedInstallations') + "</dt><dd>") + tr('notScanned') + "</dd></dl>"))}</div>` :
      `<div class="split-layout"><div>${panel(tr('runtimeEnvironment'), `${select(tr('installation'), 'environment', state.environment, ['GPU 작업 환경 · 구성 예시', 'CPU 작업 환경 · 구성 예시'])}<dl><dt>${tr('runtime')}</dt><dd>${tr('pythonUnchecked')}</dd><dt>${tr('endpoint')}</dt><dd>${tr('noConnection')}</dd><dt>${tr('processOwner')}</dt><dd>${tr('noProcess')}</dd></dl><div class="toolbar">${offline(tr('startComfy'))}${offline(tr('restart'))}${offline(tr('stop'))}${btn(tr('openWorkspace'), 'open-workspace')}</div>`)}${panel(tr('runtimeLog'), ("<p class=\"muted\">" + tr('runtimeLogNote') + "</p>"))}</div>${panel(tr('launchOptions'), `<div class="field-grid">${select(tr('preset'), 'launch.preset', l.preset, ['Default', 'CPU'])}${select(tr('manager'), 'launch.manager', l.manager, ['Disabled', 'Enabled', 'Background only', 'Legacy UI'])}${select(tr('memoryMode'), 'launch.memory', l.memory, ['Automatic', 'High VRAM', 'Conserve VRAM', 'No VRAM', 'CPU', 'GPU only'])}${select(tr('attentionBackend'), 'launch.attention', l.attention, ['Automatic', 'PyTorch', 'Split cross attention', 'Sub-quadratic'])}</div><h3>${tr('pathOverrides')}</h3><div class="field-grid">${field(tr('outputDirectory'), 'launch.output', l.output, 'ComfyUI default')}${field(tr('modelsDirectory'), 'launch.modelPath', l.modelPath, 'ComfyUI default')}</div>${field(tr('advancedArguments'), 'launch.args', l.args, '--reserve-vram 2 --preview-method auto')}<p class="muted small">${tr('launchOptionsNote')}</p>${btn(tr('resetExampleSettings'), 'reset-launch')}`)}</div>`);
  }

  function workspaceView() {
    const nodeName = state.workflow[state.stage] || state.workflow[0];
    const node = nodes.find(n => n.name === nodeName) || nodes[0];
    const catalog = nodes.filter(n => `${n.name} ${n.label} ${n.group}`.toLowerCase().includes(state.nodeQuery.toLowerCase()) && (!state.nodeFavoriteOnly || state.nodeFavorites.has(n.name)));
    const f = state.workflowFields;
    let fields = nodeName === 'CLIPTextEncode' ? area(tr('positivePrompt'), 'workflowFields.prompt', f.prompt, 5) : nodeName === 'EmptyLatentImage' ? field(tr('width'), 'workflowFields.width', f.width, '', 'number') + field(tr('height'), 'workflowFields.height', f.height, '', 'number') : nodeName === 'KSampler' ? `<div class="field-grid">${field(tr('seed'), 'workflowFields.seed', f.seed)}${field(tr('steps'), 'workflowFields.steps', f.steps, '', 'number')}${field('CFG', 'workflowFields.cfg', f.cfg)}${select(tr('sampler'), 'workflowFields.sampler', f.sampler, ['dpmpp_2m', 'euler', 'euler_ancestral'])}${select(tr('scheduler'), 'workflowFields.scheduler', f.scheduler, ['karras', 'normal', 'simple'])}</div>` : nodeName === 'SaveImage' ? field(tr('filenamePrefix'), 'workflowFields.prefix', f.prefix) : nodeName === 'CheckpointLoaderSimple' ? ("<p class=\"muted\">" + tr('checkpointConnectionNote') + "</p>") : ("<p class=\"muted\">" + tr('vaeDecodeNote') + "</p>");
    return heading('Comfy Workspace', tr('workspaceDescription'), offline(tr('connectCanvas'))) + sampleNote() + environment() +
      `<div class="split-layout"><div>${panel(tr('workflowExample'), `<p class="muted small">${tr('workflowNote')}</p><div class="record-list">${state.workflow.map((n, i) => row(`${i + 1}. ${n}`, nodes.find(x => x.name === n)?.label || 'Node', 'workflow-stage', i, i === state.stage)).join('')}</div><div class="toolbar">${offline(tr('queuePrompt'))}${btn(tr('resetExample'), 'reset-workflow', '', 'subtle')}</div>`)}${panel(tr('runtimeStatus'), (("<div class=\"field-grid\"><p>" + tr('device') + "<br><strong>") + tr('unchecked') + ("</strong></p><p>" + tr('queue') + "<br><strong>") + tr('unchecked') + ("</strong></p><p>" + tr('memory') + "<br><strong>") + tr('unchecked') + "</strong></p></div>"))}</div><div>${panel(node.name, `<p class="muted">${esc(node.detail)}</p>${fields}`)}${panel(tr('nodeCatalog'), `<div class="toolbar">${field(tr('searchNodes'), 'nodeQuery', state.nodeQuery, 'KSampler, loader…')}${btn(tr('search'), 'filter-nodes')}${btn(state.nodeFavoriteOnly ? tr('viewAll') : tr('favorites'), 'toggle-node-favorites', '', 'subtle')}</div><div class="record-list">${catalog.map(n => `<div class="record-row"><span><strong>${esc(n.name)}</strong><small class="muted">${esc(n.group)}</small></span>${btn(state.nodeFavorites.has(n.name) ? '★' : '☆', 'favorite-node', n.name, 'subtle')}${btn(tr('addToExample'), 'add-workflow-node', n.name)}</div>`).join('') || ("<p class=\"muted\">" + tr('noNodes') + "</p>")}</div>`)}</div></div>`;
  }

  function comfyUpdatesView() {
    const target = state.updateTarget === 'core' ? 'ComfyUI Core' : tr('customNodeExample');
    return heading('Comfy Updates', tr('comfyUpdatesDescription'), offline(tr('checkUpdates'))) + sampleNote() + environment() +
      `<div class="split-layout">${panel(tr('localInstallation'), `<div class="record-list">${row('ComfyUI Core', tr('versionUnchecked'), 'update-target', 'core', state.updateTarget === 'core')}${row(tr('customNodeExample'), tr('gitUnchecked'), 'update-target', 'node', state.updateTarget === 'node')}</div><h3>${tr('runtimeComponents')}</h3>${tags(['Python', 'Torch', 'torchvision', 'torchaudio'])}<p class="muted">${tr('compatibilityNote')}</p>`)}${panel(target, `<dl><dt>${tr('installedVersion')}</dt><dd>${tr('unchecked')}</dd><dt>${tr('availableVersion')}</dt><dd>${tr('remoteNotChecked')}</dd><dt>${tr('gitState')}</dt><dd>${tr('unchecked')}</dd></dl><div class="toolbar">${btn(tr('reviewItems'), 'review-update', '', 'primary')}${offline(tr('refreshLocal'))}</div>${state.updateReview ? ("<h3>" + tr('reviewPlanExample') + "</h3><ul><li>" + tr('commitsReview') + "</li><li>" + tr('runtimeCompatibility') + "</li><li>" + tr('dependencyChanges') + "</li><li>" + tr('recoveryReview') + "</li></ul><p class=\"muted\">" + tr('noUpdatePlan') + "</p>") + offline(tr('applyUpdate')) : ''}`)}</div>`;
  }

  function customNodesView() {
    const tabs = `<div class="toolbar">${btn(tr('installed'), 'node-mode', 'installed', state.nodeMode === 'installed' ? 'primary' : 'subtle')}${btn(tr('installNode'), 'node-mode', 'install', state.nodeMode === 'install' ? 'primary' : 'subtle')}</div>`;
    const installed = `<div class="split-layout">${panel(tr('installedSamples'), `<div class="record-list">${row('ComfyUI-Example-Tools', tr('enabledExample'), 'inspect-node', 'ComfyUI-Example-Tools', state.nodeReview === 'ComfyUI-Example-Tools')}${row('Local-Image-Helpers', tr('disabledExample'), 'inspect-node', 'Local-Image-Helpers', state.nodeReview === 'Local-Image-Helpers')}</div>`)}${panel(state.nodeReview || tr('selectNode'), `<dl><dt>${tr('installSource')}</dt><dd>${tr('sampleConfiguration')}</dd><dt>${tr('branchCommit')}</dt><dd>${tr('checkAfterConnection')}</dd><dt>${tr('dependenciesInstall')}</dt><dd>${tr('notReviewed')}</dd></dl><div class="toolbar">${offline(tr('reviewEnable'))}${offline(tr('reviewDisable'))}${offline(tr('reviewRemoval'))}</div><p class="muted small">${tr('nodesPrototypeNote')}</p>`)}</div>`;
    const install = panel(tr('installSource'), `<div class="toolbar">${['Registry', 'GitHub URL', 'Local folder'].map(s => btn(esc(optionLabel(s)), 'install-source', s, state.installSource === s ? 'primary' : 'subtle')).join('')}</div>${state.installSource === 'Registry' ? field(tr('findCustomNodes'), 'nodeSearch', state.nodeSearch, 'Search Registry by name or package ID…') + ("<p class=\"muted\">" + tr('packageReview') + "</p>") : state.installSource === 'GitHub URL' ? field(tr('repository'), 'repository', state.repository, 'https://github.com/owner/repository') + ("<p class=\"muted\">" + tr('repositoryReview') + "</p>") : field(tr('localFolder'), 'folder', state.folder, tr('localNodePath')) + ("<p class=\"muted\">" + tr('localNodeReview') + "</p>")}<div class="toolbar">${offline(state.installSource === 'Registry' ? 'Search Registry' : 'Review source')}${offline(tr('installNode'))}</div>`);
    return heading('Comfy Custom Nodes', tr('customNodesDescription'), tabs) + sampleNote() + environment() + (state.nodeMode === 'installed' ? installed : install);
  }

  function consoleView() {
    const checks = [
      [tr('pythonEnvironment'), 'python -c "import sys; print(sys.executable); print(sys.version)"'],
      [tr('dependencyHealth'), 'python -m pip check'],
      [tr('torchCuda'), 'python -c "import torch; print(torch.__version__); print(torch.cuda.is_available())"'],
      [tr('installedPackages'), 'python -m pip list'],
    ];
    const helperItems = state.helper === 'Saved' ? state.savedCommands.map((c, i) => [tr('savedCommand', { count: i + 1 }), c]) : checks;
    return heading('Comfy Console', tr('consoleDescription'), offline(tr('newSession'))) + sampleNote() + environment() +
      `<div class="split-layout">${panel(tr('commandHelper'), `<div class="toolbar">${btn(tr('quickChecks'), 'console-helper', 'Quick checks', state.helper === 'Quick checks' ? 'primary' : 'subtle')}${btn(tr('saved'), 'console-helper', 'Saved', state.helper === 'Saved' ? 'primary' : 'subtle')}</div><p class="muted small">${tr('commandHelperNote')}</p><div class="record-list">${helperItems.map(([label, command]) => row(label, command, 'insert-command', command)).join('') || ("<p class=\"muted\">" + tr('noCommands') + "</p>")}</div>`)}${panel(tr('consoleSession'), `<div class="status-pill">${tr('disconnected')}</div><pre class="integration-transcript" style="white-space:pre-wrap;min-height:190px">${state.transcriptHidden ? '' : tr('consoleSample')}</pre>${area(tr('command'), 'command', state.command, 3)}<div class="toolbar">${offline(tr('run'))}${offline(tr('interrupt'))}${btn(tr('saveSessionCommand'), 'save-command')}${btn(tr('clearDisplay'), 'clear-console', '', 'subtle')}</div>`)}</div>`;
  }

  function render(category, leaf) {
    const views = category === 'civitai' ? { search: searchView, curate: curateView, studio: studioView, updates: civitaiUpdatesView } : { launcher: launcherView, workspace: workspaceView, updates: comfyUpdatesView, 'custom-nodes': customNodesView, console: consoleView };
    return `<div class="integration-workspace">${(views[leaf] || (category === 'civitai' ? curateView : launcherView))()}</div>`;
  }
  function writeField(key, value) {
    const parts = key.split('.');
    if (parts.length === 2 && state[parts[0]] && Object.hasOwn(state[parts[0]], parts[1])) state[parts[0]][parts[1]] = value;
    else if (parts.length === 1 && Object.hasOwn(state, key)) state[key] = key === 'version' ? Number(value) : value;
  }
  function saveSelectedImage() {
    state.imageEdits[state.selectedImage] = Object.fromEntries(['positive', 'negative', 'seed', 'steps', 'cfg', 'sampler'].map(k => [k, state.post[k]]));
  }
  function selectImage(id) {
    saveSelectedImage();
    state.selectedImage = id;
    const image = images.find(i => i.id === id);
    Object.assign(state.post, state.imageEdits[id] || { positive: image.prompt, negative: image.negative, seed: '284719', steps: '28', cfg: '6.5', sampler: 'dpmpp_2m' });
  }
  function applyArticleTemplate(value) {
    const templates = { blank: '', showcase: '## Image showcase\n\n이미지와 작업 의도를 소개하세요.\n\n## Resources\n\n사용한 모델과 설정을 기록하세요.', guide: '## 시작하기\n\n준비물과 목표를 적어보세요.\n\n## 단계별 과정\n\n1. 첫 번째 단계\n2. 두 번째 단계' };
    if (!Object.hasOwn(templates, value)) return;
    state.article.body = templates[value];
    state.articlePreview = false;
    state.studioReview = false;
    state.pendingArticleTemplate = '';
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast(tr('copied')); } catch { toast(tr('clipboardUnavailable')); }
  }
  function mount(root, category, leaf) {
    bound.get(root)?.abort();
    const abort = new AbortController();
    bound.set(root, abort);
    const refresh = () => { root.innerHTML = render(category, leaf); mount(root, category, leaf); };
    const onField = event => {
      const target = event.target.closest('[data-field]');
      if (!target || !root.contains(target)) return;
      writeField(target.dataset.field, target.value);
      if (event.type === 'change' && ['version', 'environment', 'updateFilter'].includes(target.dataset.field)) refresh();
      if (target.dataset.field.startsWith('post.') || target.dataset.field.startsWith('article.')) { state.studioReview = false; }
    };
    root.addEventListener('input', onField, { signal: abort.signal });
    root.addEventListener('change', onField, { signal: abort.signal });
    root.addEventListener('submit', event => { event.preventDefault(); refresh(); }, { signal: abort.signal });
    root.addEventListener('click', event => {
      const button = event.target.closest('[data-int]');
      if (!button || !root.contains(button) || button.disabled) return;
      const action = button.dataset.int;
      const value = button.dataset.value;
      const model = models.find(m => m.id === state.model) || models[0];
      switch (action) {
        case 'search': case 'filter-updates': case 'filter-nodes': break;
        case 'select-model': state.model = value; state.version = 0; break;
        case 'copy-words': copy(model.words.join(', ')); return;
        case 'use-model-words': openPrompt({ positive: model.words.join(', '), negative: '', source: `Civitai · ${tr('sample')} · ${model.name}` }); return;
        case 'new-feed': state.feed = -1; state.curate = { name: '', people: '', model: '', base: 'SDXL', include: '', exclude: '', sort: 'Most reactions', period: 'Week' }; state.curateApplied = null; break;
        case 'select-feed': state.feed = Number(value); state.curate = { ...state.curate, people: '', model: '', exclude: '', ...state.feeds[state.feed] }; state.curateApplied = { ...state.curate }; break;
        case 'apply-curate': state.curateApplied = { ...state.curate }; break;
        case 'save-feed': if (!state.curate.name.trim()) { toast(tr('enterCurateName')); return; } if (state.feed < 0) { state.feeds.push({ ...state.curate }); state.feed = state.feeds.length - 1; } else state.feeds[state.feed] = { ...state.curate }; toast(tr('curateSaved')); break;
        case 'use-image-prompt': { const i = images.find(i => i.id === value); openPrompt({ positive: i.prompt, negative: i.negative, source: `Curate · ${tr('sample')} · ${i.name}` }); return; }
        case 'inspect-curate': state.curateDetail = value; break;
        case 'studio-mode': state.studioMode = value; state.studioReview = false; state.pendingArticleTemplate = ''; break;
        case 'studio-image': selectImage(value); break;
        case 'image-earlier': case 'image-later': { const i = state.imageIds.indexOf(state.selectedImage); const j = i + (action === 'image-earlier' ? -1 : 1); if (j >= 0 && j < state.imageIds.length) [state.imageIds[i], state.imageIds[j]] = [state.imageIds[j], state.imageIds[i]]; break; }
        case 'add-image': { const next = images.find(i => !state.imageIds.includes(i.id)); if (next) { state.imageIds.push(next.id); selectImage(next.id); } else toast(tr('allImagesAdded')); break; }
        case 'article-template': if (state.article.body.trim()) state.pendingArticleTemplate = value; else applyArticleTemplate(value); break;
        case 'cancel-article-template': state.pendingArticleTemplate = ''; break;
        case 'confirm-article-template': applyArticleTemplate(state.pendingArticleTemplate); break;
        case 'article-preview': state.articlePreview = value === 'yes'; break;
        case 'save-studio': if (state.studioMode === 'images') { saveSelectedImage(); state.postSaved = structuredClone({ post: state.post, images: state.imageEdits, order: state.imageIds }); } else state.articleSaved = structuredClone(state.article); toast(tr('sessionSavedNoUpload')); break;
        case 'review-studio': state.studioReview = true; break;
        case 'close-studio-review': state.studioReview = false; break;
        case 'select-update': state.update = Number(value); break;
        case 'copy-update': copy(updates[state.update].body); return;
        case 'toggle-setup': state.setup = !state.setup; break;
        case 'open-workspace': navigate('comfy', 'workspace'); return;
        case 'reset-launch': state.launch = { preset: 'Default', manager: 'Disabled', memory: 'Automatic', attention: 'Automatic', output: '', modelPath: '', args: '' }; break;
        case 'workflow-stage': state.stage = Number(value); break;
        case 'add-workflow-node': state.workflow.push(value); state.stage = state.workflow.length - 1; toast(tr('workflowNodeAdded')); break;
        case 'toggle-node-favorites': state.nodeFavoriteOnly = !state.nodeFavoriteOnly; break;
        case 'favorite-node': state.nodeFavorites.has(value) ? state.nodeFavorites.delete(value) : state.nodeFavorites.add(value); break;
        case 'reset-workflow': state.workflow = nodes.map(n => n.name); state.stage = 3; break;
        case 'update-target': state.updateTarget = value; state.updateReview = false; break;
        case 'review-update': state.updateReview = !state.updateReview; break;
        case 'node-mode': state.nodeMode = value; break;
        case 'install-source': state.installSource = value; break;
        case 'inspect-node': state.nodeReview = value; break;
        case 'console-helper': state.helper = value; break;
        case 'insert-command': state.command = value; break;
        case 'save-command': if (!state.command.trim()) { toast(tr('enterCommand')); return; } if (!state.savedCommands.includes(state.command.trim())) state.savedCommands.push(state.command.trim()); state.helper = 'Saved'; toast(tr('commandSaved')); break;
        case 'clear-console': state.transcriptHidden = true; break;
        default: return;
      }
      refresh();
      if (action === 'article-template' && state.pendingArticleTemplate) {
        root.querySelector?.('[data-int="cancel-article-template"]')?.focus();
      }
    }, { signal: abort.signal });
  }
  return { render, mount };
}
