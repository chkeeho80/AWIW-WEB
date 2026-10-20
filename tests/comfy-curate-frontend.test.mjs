import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfy } from '../src/comfy.js';
import { createCivitaiCurate as createUnconfiguredCurate } from '../src/civitai-curate.js';
import { getLocale, setLocale } from '../src/i18n.js';

const ratingPrefs = { configured: true, levels: ['PG'], mask: 1, revision: 1 };
function createCivitaiCurate(options) { const ui = createUnconfiguredCurate(options); ui.setContentRatings(ratingPrefs); return ui; }

const tick = () => new Promise(resolve => setImmediate(resolve));
async function settle() { for (let i = 0; i < 8; i++) await tick(); }
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
class Host {
  isConnected = true; innerHTML = ''; listeners = new Map(); opened = 0;
  addEventListener(type, listener, { signal } = {}) {
    const list = this.listeners.get(type) || new Set(); list.add(listener); this.listeners.set(type, list);
    signal?.addEventListener('abort', () => list.delete(listener), { once: true });
  }
  fire(type, target) { for (const listener of this.listeners.get(type) || []) listener({ target, preventDefault() {} }); }
  click(module, action, value = '') { const target = { dataset: { [module]: action, value }, closest() { return this; } }; this.fire('click', target); }
  change(selector, value) { this.fire('change', { value, dataset: {}, matches: candidate => candidate === selector }); }
  input(key, value) { this.fire('input', { value, dataset: { curateField: key } }); }
  collectionInput(key, value) { this.fire('input', { value, dataset: { curateCollectionField: key } }); }
  checkbox(selector, checked) { this.fire('change', { checked, type: 'checkbox', dataset: {}, matches: candidate => candidate === selector }); }
  submit(name, fields) { const form = { dataset: { curateForm: name }, fields, closest() { return this; } }; this.fire('submit', form); }
  querySelector(selector) {
    if (selector === '[data-comfy-component]') return new Host();
    if ((selector === '.comfy-result-preview' || selector === 'dialog') && this.innerHTML.includes('<dialog')) return { showModal: () => this.opened++, close() {}, addEventListener() {} };
    return null;
  }
}
function mockBrowser(t, handler, { desktop = true, filterPreference, pollClock = false } = {}) {
  const original = { fetch: globalThis.fetch, document: globalThis.document, setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout, FormData: globalThis.FormData };
  const storageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const mediaDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
  const storage = new Map(filterPreference ? [['awiw.curate.filters-visible', filterPreference]] : []);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, String(value)) } });
  Object.defineProperty(globalThis, 'matchMedia', { configurable: true, value: () => ({ matches: desktop }) });
  const calls = [], timers = [], polls = new Map(); let nextTimer = 0;
  if (pollClock) { globalThis.setTimeout = (fn, ms) => { const id = ++nextTimer; polls.set(id, { fn, ms }); return id; }; globalThis.clearTimeout = id => polls.delete(id); }
  globalThis.fetch = async (url, init) => { const call = { path: String(url).replace(/^\/api\/(?:comfy|civitai\/curate)/, ''), body: init.body ? JSON.parse(init.body) : undefined, signal: init.signal, method: init.method || 'GET' }; calls.push(call); const data = await handler(call); return { ok: data?.httpError == null, status: data?.status || (data?.httpError ? 400 : 200), json: async () => data?.httpError ? { error: { message: data.httpError } } : data }; };
  globalThis.FormData = class { constructor(form) { this.fields = form.fields; } *[Symbol.iterator]() { yield* Object.entries(this.fields); } };
  globalThis.document = { hidden: false, activeElement: null, documentElement: {}, createElement: () => ({ click() {} }) };
  globalThis.setInterval = fn => { timers.push(fn); return timers.length; };
  globalThis.clearInterval = () => {};
  t.after(() => {
    Object.assign(globalThis, original);
    if (storageDescriptor) Object.defineProperty(globalThis, 'localStorage', storageDescriptor); else delete globalThis.localStorage;
    if (mediaDescriptor) Object.defineProperty(globalThis, 'matchMedia', mediaDescriptor); else delete globalThis.matchMedia;
  });
  return { calls, timers, storage, polls, async poll() { const entry = polls.entries().next().value; assert.ok(entry, 'Expected a scheduled status poll.'); const [id, { fn, ms }] = entry; assert.ok(ms >= 500 && ms <= 1000); polls.delete(id); fn(); await settle(); } };
}
const environments = [
  { id: 'a', name: 'Environment A', url: 'http://127.0.0.1:8188', root: 'fixture-a' },
  { id: 'b', name: 'Environment B', url: 'http://127.0.0.1:8189', root: 'fixture-b' },
];
function components() {
  const calls=[];
  const component=name=>({mount(host,options){calls.push({name,options});},unmount(){},openWorkflow(data){calls.push({name,workflow:data});},forget(){}});
  return {calls,launcher:component('launcher'),workspace:component('workspace'),manager:component('manager'),terminal:component('terminal')};
}
test('Comfy route changes ignore stale environment loads and mount only the selected component', async t => {
  const late=deferred();let count=0;
  const browser=mockBrowser(t,async ({path})=>{assert.equal(path,'/environments');return ++count===1?late.promise:{items:[environments[1]]};});
  const modules=components(),ui=createComfy({components:modules}),host=new Host();t.after(()=>ui.unmount());
  ui.mount(host,'launcher');ui.mount(host,'workspace');await settle();
  late.resolve({items:[environments[0]]});await settle();
  assert.equal(browser.calls[0].signal.aborted,true);
  assert.deepEqual(modules.calls.map(c=>[c.name,c.options.environmentId]),[['workspace','b']]);
  assert.doesNotMatch(host.innerHTML,/Environment A/);
});
test('Comfy environment switching tears down old requests without replacing native workspace with a card editor',async t=>{
  const late=deferred();const browser=mockBrowser(t,async ({path})=>{
    if(path==='/environments')return {items:environments};
    if(path==='/environments/a/check')return late.promise;
    throw new Error(path);
  });
  const modules=components(),ui=createComfy({components:modules}),host=new Host();t.after(()=>ui.unmount());
  ui.mount(host,'workspace');await settle();host.click('comfy','check');host.change('[data-comfy-env]','b');
  late.resolve({...environments[0],connection:'connected'});await settle();
  assert.equal(browser.calls.find(c=>c.path.endsWith('/a/check')).signal.aborted,true);
  assert.equal(modules.calls.at(-1).options.environmentId,'b');
  assert.doesNotMatch(host.innerHTML,/data-node=|data-comfy-json|node-library/);
});
test('Gallery handoff preserves the exact workflow and routes it to the native workspace',()=>{
  const modules=components(),routes=[],ui=createComfy({components:modules,navigate:(...route)=>routes.push(route)});
  const graph={name:'Original',workflow:{nodes:[{id:1,type:'Fixture',pos:[12,34]}],links:[],extra:{scale:1.25}}};
  ui.openWorkflow(graph);
  assert.equal(modules.calls[0].workflow,graph);
  assert.deepEqual(routes,[['comfy','workspace']]);
});

test('Gallery metadata handoff opens the workspace only after its review draft is accepted',()=>{
  const modules=components(),routes=[],draft={source:{type:'gallery',id:'image-one'},positive:'Saved local prompt'};
  let accepted=true;
  modules.workspace.openMetadataWorkflow=value=>{modules.calls.push({draft:value});return accepted;};
  const ui=createComfy({components:modules,navigate:(...route)=>routes.push(route)});
  ui.openMetadataWorkflow(draft);
  assert.equal(modules.calls[0].draft,draft);
  assert.deepEqual(routes,[['comfy','workspace']]);
  accepted=false;ui.openMetadataWorkflow({...draft,positive:'Another image'});
  assert.equal(modules.calls.length,2);
  assert.equal(routes.length,1,'A rejected handoff must not navigate away from Gallery');
});
const rules = { creators: [], resources: [], baseModels: [], includeTerms: [], excludeTerms: [], sort: 'Newest', period: 'Week' };
const feeds = [{ id: 'feed-a', name: 'Feed A', revision: 1, rules, mature: false }, { id: 'feed-b', name: 'Feed B', revision: 1, rules, mature: false }];
const result = username => ({ items: [{ id: username === 'A image' ? 1 : 2, username, previewUrl: '/media/fixture', createdAt: '2026-09-22', resources: [], prompt: 'original' }], streamCount: 1, scannedCount: 1, nextCursor: null });
const catalog = { baseModels: [], sorts: ['Newest'], periods: ['Week'] };

test('Curate detail links use the image author and adding to a feed preserves unsaved filters', async t => {
  const initial = structuredClone(feeds[0]); let saved = initial;
  const page = result('image_artist');
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds' && !body) return { items: [saved], selectedId: saved.id };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path.endsWith('/cache')) return { result: page };
    if (path === '/query') return page;
    if (path === '/resources') return { items: [], references: [] };
    if (path === '/feeds/feed-a/creators') { assert.deepEqual(body, { username: 'image_artist' }); saved = { ...saved, revision: 2, rules: { ...saved.rules, creators: [{ username: 'image_artist' }] } }; return { feed: saved, added: true }; }
    if (path === '/feeds' && body) { assert.equal(body.name, 'Unsaved draft name'); assert.equal(body.revision, 1, 'Dirty draft must not pretend to be the newer saved revision.'); return { httpError: 'This feed changed. Reload it before saving.', status: 409 }; }
    throw new Error(path);
  });
  const dialogs = [];
  document.body = { append: d => dialogs.push(d) };
  document.createElement = () => ({ innerHTML: '', listeners: {}, setAttribute() {}, addEventListener(name, fn) { this.listeners[name] = fn; }, querySelector() { return null; }, showModal() {}, close() {}, remove() {} });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.input('name', 'Unsaved draft name'); host.click('curate', 'image', '2'); await settle();
  assert.match(host.innerHTML, /https:\/\/civitai.com\/images\/2/);
  assert.match(host.innerHTML, /https:\/\/civitai.com\/user\/image_artist/);
  assert.match(host.innerHTML, /data-curate="creator-feed"/);
  host.click('curate', 'creator-feed'); await settle();
  const row = { dataset: { feedAdd: 'feed-a' }, disabled: false };
  dialogs[0].listeners.click({ target: { closest: selector => selector === '[data-feed-add]' ? row : null } }); await settle();
  host.click('curate', 'close-image'); host.click('curate', 'show-filters');
  assert.match(host.innerHTML, /value="Unsaved draft name"/);
  host.click('curate', 'save'); await settle();
  assert.match(host.innerHTML, /This feed changed/);
  assert.equal(browser.calls.filter(call => call.path.endsWith('/creators')).length, 1);
});

test('Returning from Search reloads a changed saved feed instead of restoring an obsolete snapshot', async t => {
  let saved = structuredClone(feeds[0]); let queries = 0;
  mockBrowser(t, async ({ path }) => {
    if (path === '/feeds') return { items: [saved], selectedId: saved.id };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path.endsWith('/cache')) return { result: result('cached') };
    if (path === '/query') { queries++; return result(queries === 1 ? 'before_add' : 'after_add'); }
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle(); ui.unmount();
  saved = { ...saved, revision: 2, rules: { ...saved.rules, creators: [{ username: 'new_creator' }] } };
  ui.mount(host); await settle();
  assert.equal(queries, 2); assert.match(host.innerHTML, /after_add/); assert.doesNotMatch(host.innerHTML, /before_add/);
});

test('Curate metadata badges distinguish unavailable from unconfirmed cached metadata without extra requests', async t => {
  const page = { ...result('A image'), items: [
    { id: 1, metadataStatus: 'present', prompt: 'public prompt' },
    { id: 2, metadataStatus: 'none', prompt: '', meta: {} },
    { id: 3, metadataStatus: 'unknown' },
    { id: 4, prompt: '', meta: {} },
    { id: 5, prompt: '', meta: { seed: 0 } },
    { id: 6, prompt: '', meta: { modelVersionId: 77 } },
  ] };
  const browser = mockBrowser(t, async ({ path }) => {
    if (path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path.endsWith('/cache')) return { result: page };
    if (path === '/query') return page;
    throw new Error('Unexpected metadata request: ' + path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  const rendered = ui.render();
  assert.equal((rendered.match(/curate-metadata-badge present/g) || []).length, 2);
  assert.equal((rendered.match(/curate-metadata-badge none/g) || []).length, 1);
  assert.equal((rendered.match(/curate-metadata-badge unknown/g) || []).length, 3);
  assert.match(rendered, /No public metadata/); assert.match(rendered, /aria-describedby="curate-metadata-2"/);
  assert.equal(browser.calls.length, 5); assert.ok(!browser.calls.some(call => call.path.includes('resources')));
  const previousLocale = getLocale();
  try { setLocale('ko'); assert.match(ui.render(), /공개 메타데이터 없음/); assert.match(ui.render(), /미확인/); }
  finally { setLocale(previousLocale); }
});

test('Curate defaults to large thumbnails and remembers size changes without requerying images', async t => {
  const browser = mockBrowser(t, async ({ path }) => {
    if (path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path.endsWith('/cache')) return { result: null };
    if (path === '/query') return result('A image');
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  assert.match(ui.render(), /class="curate-image-grid large"/);
  const calls = browser.calls.length;
  host.click('curate', 'view', 'small'); await settle();
  assert.match(ui.render(), /class="curate-image-grid small"/);
  assert.equal(browser.calls.length, calls);
  assert.equal(browser.storage.get('awiw.curate.view'), 'small');
  const reopened = createCivitaiCurate(), reopenedHost = new Host(); t.after(() => reopened.unmount()); reopened.mount(reopenedHost); await settle();
  assert.match(reopened.render(), /class="curate-image-grid small"/);
  reopenedHost.click('curate', 'view', 'large');
  assert.match(reopened.render(), /class="curate-image-grid large"/);
});
test('Curate selection aborts old requests and cannot display feed A results under feed B', async t => {
  const late = deferred();
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: feeds };
    if (path === '/catalog') return catalog;
    if (path === '/selection') return { selectedId: body.id };
    if (path === '/query') return body.feedId === 'feed-a' ? late.promise : result('B image');
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.change('[data-curate-feed]', 'feed-a'); await settle();
  host.change('[data-curate-feed]', 'feed-b'); await settle();
  late.resolve(result('A image')); await settle();
  assert.match(host.innerHTML, /B image/); assert.doesNotMatch(host.innerHTML, /A image/);
  assert.equal(browser.calls.find(call => call.body?.feedId === 'feed-a').signal.aborted, true);
});
test('Curate previews preserve last successful result identity on failure and restore saved rules without saving', async t => {
  let previewFails = false;
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: feeds };
    if (path === '/catalog') return catalog;
    if (path === '/selection') return { selectedId: body.id };
    if (path === '/query') return body.feedId ? result('A image') : previewFails ? { httpError: 'Provider unavailable' } : result('Preview image');
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.change('[data-curate-feed]', 'feed-a'); await settle();
  host.input('name', 'Unapplied name'); host.input('includeTerms', 'a new term'); previewFails = true;
  host.click('curate', 'load'); await settle();
  assert.match(host.innerHTML, /<h2>Feed A<\/h2>/); assert.match(host.innerHTML, /A image/); assert.match(host.innerHTML, /Provider unavailable/);
  previewFails = false; host.click('curate', 'load'); await settle();
  assert.match(host.innerHTML, /Unsaved preview/); assert.match(host.innerHTML, /Preview image/);
  host.click('curate', 'restore'); await settle();
  assert.match(host.innerHTML, /<h2>Feed A<\/h2>/); assert.match(host.innerHTML, /A image/); assert.doesNotMatch(host.innerHTML, /Unsaved preview|a new term|Unapplied name/);
  assert.equal(browser.calls.filter(call => call.path === '/feeds' && call.body).length, 0);
  assert.deepEqual(browser.calls.filter(call => call.path === '/query').at(-1).body, { feedId: 'feed-a', limit: 24, background: true });
});

test('Curate restores the saved selection and keeps feed rules collapsible', async t => {
  const browser=mockBrowser(t,async({path,body})=>{
    if(path==='/feeds')return {items:feeds,selectedId:'feed-b'};
    if(path==='/catalog')return catalog;
    if(path==='/query'){assert.equal(body.feedId,'feed-b');return result('B image');}
    throw new Error(path);
  });
  const ui=createCivitaiCurate(),host=new Host();t.after(()=>ui.unmount());ui.mount(host);await settle();
  assert.match(host.innerHTML,/B image/);assert.doesNotMatch(host.innerHTML,/class="panel curate-rules"/);
  host.click('curate','editor');assert.match(host.innerHTML,/data-curate-form="creator"/);assert.match(host.innerHTML,/curate-layout editing/);
  host.click('curate','editor');assert.doesNotMatch(host.innerHTML,/data-curate-form="creator"/);
  assert.equal(browser.calls.filter(call=>call.path==='/query').length,1);
});

test('Curate makes filters visible on an empty desktop visit and remembers a deliberate collapse', async t => {
  const browser = mockBrowser(t, async ({ path }) => {
    if (path === '/feeds') return { items: [] };
    if (path === '/catalog') return catalog;
    if (path === '/query') return result('A image');
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount());
  ui.mount(host); await settle();
  assert.match(host.innerHTML, /class="segmented curate-region-tabs"/);
  assert.match(host.innerHTML, /data-curate="editor" aria-pressed="true"/);
  assert.match(host.innerHTML, /id="curate-filters"/);
  assert.doesNotMatch(host.innerHTML, /Edit rules|Hide rules|data-curate="show-filters"/);
  host.click('curate', 'editor');
  assert.equal(browser.storage.get('awiw.curate.filters-visible'), 'closed');
  assert.doesNotMatch(host.innerHTML, /id="curate-filters"/);
  host.click('curate', 'load'); await settle();
  assert.doesNotMatch(host.innerHTML, /id="curate-filters"/);
  ui.unmount(); ui.mount(host); await settle();
  assert.doesNotMatch(host.innerHTML, /id="curate-filters"/);
  const reloaded = createCivitaiCurate(), other = new Host(); t.after(() => reloaded.unmount());
  reloaded.mount(other); await settle();
  assert.doesNotMatch(other.innerHTML, /id="curate-filters"/);
  other.click('curate', 'show-filters');
  assert.match(other.innerHTML, /id="curate-filters"/);
  other.click('curate', 'show-filters');
  assert.match(other.innerHTML, /id="curate-filters"/);
  assert.equal(browser.storage.get('awiw.curate.filters-visible'), 'open');
});

test('Curate keeps a first narrow screen focused on the feed and opens filters deliberately', async t => {
  mockBrowser(t, async ({ path }) => {
    if (path === '/feeds') return { items: [] };
    if (path === '/catalog') return catalog;
    if (path === '/selection') return { selectedId: null };
    throw new Error(path);
  }, { desktop: false });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  assert.doesNotMatch(host.innerHTML, /id="curate-filters"/);
  assert.match(host.innerHTML, /data-curate="show-filters"/);
  assert.match(host.innerHTML, /Filter by creator, model, base model or prompt terms/);
  host.click('curate', 'new'); await settle();
  assert.match(host.innerHTML, /id="curate-filters"/);
});

test('Curate does not reopen filters if the user collapses them before initial data returns', async t => {
  const late = deferred();
  mockBrowser(t, async ({ path }) => path === '/feeds' ? late.promise : catalog, { filterPreference: 'open' });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host);
  host.click('curate', 'show-filters'); host.click('curate', 'editor');
  late.resolve({ items: [] }); await settle();
  assert.doesNotMatch(host.innerHTML, /id="curate-filters"/);
  assert.match(host.innerHTML, /data-curate="editor" aria-pressed="false"/);
});

test('Curate summarizes selected filters and distinguishes pending edits from applied results in both languages', async t => {
  mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/query') return result('A image');
    if (path === '/creators') return { items: [{ userId: body.query === 'alice' ? 101 : 102, username: body.query }] };
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.click('curate', 'show-filters');
  for (const query of ['alice', 'bob']) { host.submit('creator', { query }); await settle(); host.click('curate', 'add-creator', '0'); await settle(); }
  host.input('includeTerms', 'forest, night');
  assert.match(ui.render(), /data-curate-filter-count>4</);
  assert.match(ui.render(), /Creators 2 · Required terms 2/);
  assert.match(ui.render(), /Changes not applied/);
  const previousLocale = getLocale();
  setLocale('ko');
  try {
    assert.match(ui.render(), /data-curate="editor" aria-pressed="true"[^>]*>필터/);
    assert.match(ui.render(), /제작자 2명 · 포함 단어 2개/);
    assert.match(ui.render(), /변경사항 미적용/);
  } finally { setLocale(previousLocale); }
  host.click('curate', 'load'); await settle();
  assert.doesNotMatch(ui.render(), /Changes not applied/);
  assert.match(ui.render(), /data-curate-filter-count>4</);
});

test('removing creator chips preserves remaining identities and other rules in Apply and Save requests', async t => {
  const original = { ...structuredClone(feeds[0]), mature: true, rules: { ...structuredClone(rules), creators: [{ userId: 101, username: 'alice' }, { userId: 102, username: 'bob' }, { userId: 103, username: 'carol' }], resources: [{ kind: 'version', modelId: 10, modelVersionId: 11, name: 'Selected model' }], baseModels: ['Pony'], includeTerms: ['forest'], excludeTerms: ['night'] } };
  let stored = structuredClone(original);
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds' && !body) return { items: [stored], selectedId: stored.id };
    if (path === '/feeds' && body) { stored = { ...structuredClone(body), revision: body.revision + 1 }; return stored; }
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path.endsWith('/cache')) return { result: null };
    if (path === '/query') return result('A image');
    if (path === '/selection') return { selectedId: body.id };
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle(); host.click('curate', 'show-filters');
  const queriesBeforeEdit = browser.calls.filter(call => call.path === '/query').length;
  host.click('curate', 'remove-creator', '1'); await settle();
  assert.equal(browser.calls.filter(call => call.path === '/query').length, queriesBeforeEdit, 'Removing a chip is a draft edit until Apply or Save.');
  assert.equal(browser.calls.filter(call => call.path === '/feeds' && call.body).length, 0);
  const expectedRules = { ...original.rules, creators: [original.rules.creators[0], original.rules.creators[2]] };
  host.click('curate', 'load'); await settle();
  assert.deepEqual(browser.calls.filter(call => call.path === '/query').at(-1).body, { rules: expectedRules, limit: 24, background: true, refresh: true });
  host.click('curate', 'save'); await settle();
  const save = browser.calls.find(call => call.path === '/feeds' && call.body).body;
  assert.deepEqual(save.rules, expectedRules); assert.equal(save.mature, true); assert.equal(save.revision, original.revision); assert.equal(save.name, original.name);
  assert.deepEqual(browser.calls.filter(call => call.path === '/query').at(-1).body, { feedId: stored.id, limit: 24, background: true });
  host.click('curate', 'remove-creator', '1'); await settle(); host.click('curate', 'remove-creator', '0'); await settle(); host.click('curate', 'load'); await settle();
  assert.deepEqual(browser.calls.filter(call => call.path === '/query').at(-1).body.rules, { ...expectedRules, creators: [] }, 'Removing the last chip clears only the creator filter.');
});
test('Curate detail moves between loaded images without blocking on resource lookup or accepting stale results', async t=>{
  const late=deferred(),browser=mockBrowser(t,async({path,body})=>{
    if(path==='/feeds')return {items:feeds,selectedId:'feed-a'};
    if(path==='/catalog')return catalog;
    if(path==='/query')return {...result('A image'),items:[...result('A image').items,...result('B image').items]};
    if(path==='/resources')return body.imageId===1?late.promise:{references:[{versionId:12}],items:[{remote:{name:'Second model',version:'v2'},candidates:[]}],warnings:[]};
    throw new Error(path);
  });
  const ui=createCivitaiCurate(),host=new Host();t.after(()=>ui.unmount());ui.mount(host);await settle();
  host.click('curate','image','1');await settle();assert.match(ui.render(),/Back to feed/);assert.match(ui.render(),/Checking linked models/);
  host.click('curate','next-image');await settle();assert.match(ui.render(),/Second model/);
  late.resolve({references:[{versionId:11}],items:[{remote:{name:'Late first model'}}]});await settle();
  assert.doesNotMatch(ui.render(),/Late first model/);assert.match(ui.render(),/Second model/);
  host.click('curate','close-image');await settle();assert.match(host.innerHTML,/curate-image-grid/);
  host.click('curate','image','2');await settle();assert.match(ui.render(),/Second model/);
  assert.equal(browser.calls.filter(call=>call.path==='/resources'&&call.body.imageId===2).length,1);
});
test('Curate exposes resource lookup failures and a retry without hiding the image prompt', async t=>{
  let fails=true;mockBrowser(t,async({path})=>{
    if(path==='/feeds')return {items:feeds,selectedId:'feed-a'};
    if(path==='/catalog')return catalog;
    if(path==='/query')return result('A image');
    if(path==='/resources')return fails?{httpError:'Provider offline'}:{references:[{versionId:3}],items:[{reference:{versionId:3},candidates:[{id:'owned',name:'Owned model',confidence:'resource'}]}]};
    throw new Error(path);
  });
  const ui=createCivitaiCurate(),host=new Host();t.after(()=>ui.unmount());ui.mount(host);await settle();
  host.click('curate','image','1');await settle();assert.match(ui.render(),/Provider offline/);assert.match(ui.render(),/original/);assert.match(ui.render(),/retry-resources/);
  fails=false;host.click('curate','retry-resources');await settle();assert.doesNotMatch(ui.render(),/Provider offline/);assert.match(ui.render(),/In your assets/);assert.match(ui.render(),/Open model/);
});

const collections = [{ id: 21, name: 'Night collection', creator: 'fixture', type: 'Image', itemCount: 80 }, { id: 22, name: 'Forest collection', creator: 'fixture', type: 'Image', itemCount: 60 }];
const collectionPage = (offset = 0, count = 24, cursor = 'next') => ({ items: Array.from({ length: count }, (_, index) => ({ id: 100 + offset + index, username: 'Collection image ' + (offset + index), createdAt: '2026-09-25', resources: [], prompt: 'collection prompt' })), nextCursor: cursor });

test('Curate pins favorite feeds only once and preserves an edited active feed when starring it', async t => {
  let stored = structuredClone(feeds);
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: stored, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: collections };
    if (path.endsWith('/cache')) return { result: null };
    if (path === '/query') return result('A image');
    if (path === '/feeds/feed-a/favorite') { stored[0] = { ...stored[0], favorite: body.favorite }; return stored[0]; }
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.click('curate', 'editor'); host.input('name', 'Unfinished edit');
  host.click('curate', 'favorite', 'feed-a'); await settle();
  assert.equal((ui.render().match(/data-curate="select-feed" data-value="feed-a"/g) || []).length, 1);
  assert.match(ui.render(), /curate-star favorite/); assert.match(ui.render(), /value="Unfinished edit"/);
  assert.deepEqual(browser.calls.find(call => call.path.endsWith('/favorite')).body, { favorite: true });
  const other = createCivitaiCurate(), otherHost = new Host(); t.after(() => other.unmount()); other.mount(otherHost); await settle();
  assert.match(other.render(), /curate-star favorite/);
  assert.match(other.render(), /Image collections/); assert.match(other.render(), /Night collection/);
});

test('Curate shows cached collection images before refresh and retains all loaded pages across source switching', async t => {
  const late = deferred(); let queried = false;
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: collections };
    if (path === '/selection') return {};
    if (path === '/feeds/feed-a/cache') return { result: null };
    if (path === '/query') return result('A image');
    if (path === '/collections/21/cache') return { result: collectionPage(0, 24, null) };
    if (path === '/collections/21/query') { assert.equal(body.mature, undefined); if (body.cursor) return collectionPage(24); assert.equal(body.refresh, true); queried = true; return late.promise; }
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.input('includeTerms', 'my pending draft');
  host.click('curate', 'select-collection', '21'); await settle();
  assert.equal(queried, true); assert.match(ui.render(), /Collection image 0/); assert.match(ui.render(), /Refreshing in the background/);
  late.resolve(collectionPage()); await settle(); host.click('curate', 'more'); await settle();
  assert.equal((ui.render().match(/data-curate="image"/g) || []).length, 48);
  host.click('curate', 'select-feed', 'feed-a'); await settle(); host.click('curate', 'editor');
  assert.match(ui.render(), /my pending draft/);
  host.click('curate', 'select-collection', '21'); await settle();
  assert.equal((ui.render().match(/data-curate="image"/g) || []).length, 48);
  assert.match(ui.render(), /data-curate="more"/);
  assert.equal(browser.calls.filter(call => call.path === '/collections/21/query').length, 2);
});

test('Curate ignores a late collection response after selecting another source and keeps the library in image detail', async t => {
  const late = deferred();
  const browser = mockBrowser(t, async ({ path }) => {
    if (path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: collections };
    if (path.includes('/cache')) return { result: null };
    if (path === '/query') return result('A image');
    if (path === '/selection') return {};
    if (path === '/collections/21/query') return late.promise;
    if (path === '/collections/22/query') return { ...collectionPage(60, 1, null), collection: { ...collections[1], previewUrl: '/collection-cover/22', previewStatus: 'available' } };
    if (path === '/resources') return { items: [], references: [] };
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.click('curate', 'select-collection', '21'); await settle(); host.click('curate', 'select-collection', '22'); await settle();
  late.resolve({ ...collectionPage(0, 1, null), collection: { ...collections[0], previewUrl: '/collection-cover/21', previewStatus: 'available' } }); await settle();
  assert.match(ui.render(), /Collection image 60/); assert.doesNotMatch(ui.render(), /Collection image 0/);
  assert.match(ui.render(), /src="\/collection-cover\/22"/); assert.doesNotMatch(ui.render(), /src="\/collection-cover\/21"/);
  assert.equal(browser.calls.find(call => call.path === '/collections/21/query').signal.aborted, true);
  host.click('curate', 'image', '160'); await settle();
  assert.match(ui.render(), /Back to collection/); assert.match(ui.render(), /id="curate-library"/); assert.match(ui.render(), /collection prompt/);
});

test('Curate updates registered thumbnails from cached and fresh collection pages and keeps them while switching sources', async t => {
  const late = deferred();
  const projected = previewUrl => ({ ...collections[0], previewUrl, previewStatus: 'available' });
  const browser = mockBrowser(t, async ({ path }) => {
    if (path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [{ ...collections[0], previewUrl: null, previewStatus: 'unavailable' }, collections[1]] };
    if (path === '/selection') return {};
    if (path === '/feeds/feed-a/cache') return { result: null };
    if (path === '/query') return result('A image');
    if (path === '/collections/21/cache') return { result: { ...collectionPage(0, 1, null), collection: projected('/collection-cover/cached') } };
    if (path === '/collections/21/query') return late.promise;
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  assert.doesNotMatch(ui.render(), /src="\/collection-cover\//);
  host.click('curate', 'select-collection', '21'); await settle();
  assert.match(ui.render(), /data-value="21"[^>]*><img src="\/collection-cover\/cached"/);
  late.resolve({ ...collectionPage(1, 1, null), collection: projected('/collection-cover/fresh') }); await settle();
  assert.match(ui.render(), /data-value="21"[^>]*><img src="\/collection-cover\/fresh"/);
  assert.doesNotMatch(ui.render(), /src="\/collection-cover\/cached"/);
  host.click('curate', 'select-feed', 'feed-a'); await settle();
  host.click('curate', 'select-collection', '21'); await settle();
  assert.match(ui.render(), /data-value="21"[^>]*><img src="\/collection-cover\/fresh"/);
  assert.equal(browser.calls.filter(call => call.path === '/collections/21/query').length, 1, 'Returning to a loaded collection keeps its authoritative thumbnail without another request.');
});

test('Curate uses common content ratings for collections and clears old snapshots immediately', async t => {
  let mask = 1; const pending = deferred();
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: feeds };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: collections };
    if (path.endsWith('/cache')) return { result: null };
    if (path === '/collections/21/query') { assert.equal(body.mature, undefined); return mask === 1 ? { ...collectionPage(0, 1, 'old-cursor'), collection: { ...collections[0], previewUrl: '/collection-cover/old-ratings', previewStatus: 'available' } } : pending.promise; }
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.click('curate', 'select-collection', '21'); await settle(); assert.match(host.innerHTML, /Collection image 0/); assert.match(host.innerHTML, /src="\/collection-cover\/old-ratings"/);
  mask = 31; const updated = ui.setContentRatings({ configured: true, levels: ['PG', 'X'], mask, revision: 2 });
  assert.doesNotMatch(host.innerHTML, /Collection image 0|data-curate="more"|Include mature images|data-curate-collection-mature|src="\/collection-cover\/old-ratings"/);
  pending.resolve({ ...collectionPage(80, 1, null), collection: { ...collections[0], previewUrl: '/collection-cover/new-ratings', previewStatus: 'available' } }); await updated; await settle(); assert.match(host.innerHTML, /Collection image 80/);
  assert.match(host.innerHTML, /src="\/collection-cover\/new-ratings"/); assert.doesNotMatch(host.innerHTML, /src="\/collection-cover\/old-ratings"/);
  assert.equal(browser.calls.filter(call => call.path === '/collections/21/query').length, 2);
  assert.ok(browser.calls.every(call => !call.path.includes('?mature=')));
});

test('Curate collection registration shows authentication recovery, filters out model collections, and ignores closed-dialog search results', async t => {
  const late = deferred(); let fail = true;
  const routes = [], browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: [] };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path === '/collections/register') return fail ? { httpError: 'A Civitai API key is required.', status: 401 } : collections[0];
    if (path.includes('/cache')) return { result: null };
    if (path === '/collections/21/query') return collectionPage(0, 1, null);
    if (path === '/collections/search') { assert.equal(body.mature, undefined); return body.query === 'late' ? late.promise : { items: [collections[0], { id: 90, type: 'Model', name: 'Hidden model collection' }], nextCursor: 'ignored-ranked-cursor' }; }
    throw new Error(path);
  });
  const ui = createCivitaiCurate({ navigate: (...route) => routes.push(route) }), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.click('curate', 'add-collection'); host.submit('collection-register', { identity: 'https://civitai.com/collections/21' }); await settle();
  assert.match(ui.render(), /A Civitai API key is required/); assert.match(ui.render(), /Civitai key settings/);
  host.click('curate', 'key-settings'); assert.deepEqual(routes, [['settings', 'civitai']]);
  host.click('curate', 'add-collection'); host.submit('collection-search', { query: 'night', sort: 'Most Followers' }); await settle();
  assert.match(ui.render(), /Night collection/); assert.doesNotMatch(ui.render(), /Hidden model collection|data-curate="collection-search-more"/);
  fail = false; host.click('curate', 'register-collection', '21'); await settle();
  assert.match(ui.render(), /Collection image 0/); assert.doesNotMatch(ui.render(), /curate-collection-dialog/);
  host.click('curate', 'add-collection'); host.submit('collection-search', { query: 'late', sort: 'Newest' }); await settle();
  host.collectionInput('collectionQuery', 'changed while busy');
  host.click('curate', 'close-collection-dialog'); late.resolve({ items: [collections[1]], nextCursor: 'late' }); await settle();
  host.click('curate', 'add-collection');
  assert.doesNotMatch(ui.render(), /Forest collection/);
  assert.match(ui.render(), /value="late"/);
  assert.equal(browser.calls.filter(call => call.path === '/collections/register').length, 2);
});

test('Curate discards a preview snapshot together with rejected feed edits instead of restoring it under saved rules', async t => {
  const originalConfirm = globalThis.confirm; globalThis.confirm = () => true; t.after(() => { globalThis.confirm = originalConfirm; });
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: collections };
    if (path.endsWith('/cache')) return { result: null };
    if (path === '/selection') return {};
    if (path === '/query') return body.rules ? result('Discard this preview') : result(body.feedId === 'feed-a' ? 'A image' : 'B image');
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.input('includeTerms', 'discard this term'); host.click('curate', 'load'); await settle();
  assert.match(ui.render(), /Discard this preview/);
  host.click('curate', 'select-feed', 'feed-b'); await settle();
  host.click('curate', 'select-feed', 'feed-a'); await settle();
  assert.match(ui.render(), /A image/); assert.doesNotMatch(ui.render(), /Discard this preview|discard this term|Unsaved preview/);
  assert.equal(browser.calls.filter(call => call.path === '/query' && call.body.feedId === 'feed-a').length, 2);
  host.input('includeTerms', 'another rejected term'); host.click('curate', 'load'); await settle();
  host.click('curate', 'new'); await settle(); host.click('curate', 'select-feed', 'feed-a'); await settle();
  assert.match(ui.render(), /A image/); assert.doesNotMatch(ui.render(), /Discard this preview|another rejected term|Unsaved preview/);
});

test('Curate invalidates a collection search cursor when the query changes and requires a fresh search', async t => {
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: [] };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path === '/collections/search') return { items: [body.query === 'forest' ? collections[1] : collections[0]], nextCursor: body.query + '-cursor' };
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.click('curate', 'add-collection'); host.submit('collection-search', { query: 'forest', sort: 'Newest' }); await settle();
  assert.match(ui.render(), /data-curate="collection-search-more"/);
  host.collectionInput('collectionQuery', 'city');
  assert.doesNotMatch(ui.render(), /data-curate="collection-search-more"/); assert.match(ui.render(), /Search options changed/);
  host.click('curate', 'collection-search-more'); await settle();
  assert.equal(browser.calls.filter(call => call.path === '/collections/search').length, 1);
  host.submit('collection-search', { query: 'city', sort: 'Newest' }); await settle();
  assert.doesNotMatch(ui.render(), /Search options changed|Forest collection/); assert.match(ui.render(), /Night collection/);
  assert.deepEqual(browser.calls.filter(call => call.path === '/collections/search').at(-1).body, { query: 'city', sort: 'Newest' });
});


function progressivePage(ids, partial = false, nextCursor = null) {
  return { items: ids.map(id => ({ id, username: `Source image ${id}`, previewUrl: '/fixture.webp', prompt: `Prompt ${id}`, resources: [] })), partial, nextCursor, streamCount: 12, scannedCount: ids.length };
}
function progressiveSetup(t, handler, { cached = null, catalogRequest = catalog } = {}) {
  const browser = mockBrowser(t, async call => {
    if (call.path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (call.path === '/catalog') return catalogRequest;
    if (call.path === '/collections') return { items: [] };
    if (call.path.endsWith('/cache')) return { result: call.path.includes('feed-a') ? cached : null };
    if (call.path === '/selection') return {};
    if (call.path === '/resources') return { references: [], items: [] };
    if (call.method === 'DELETE') return {};
    return handler(call);
  }, { pollClock: true });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount());
  ui.mount(host); return { ...browser, ui, host };
}

test('Curate displays cold provisional images and source progress before final ordering and pagination', async t => {
  let polls = 0;
  const f = progressiveSetup(t, ({ path, body }) => {
    if (path === '/query') { assert.equal(body.background, true); return { jobId: 'cold', status: 'running', progress: { completed: 1, total: 12 }, result: progressivePage([1], true) }; }
    assert.equal(path, '/queries/cold');
    return ++polls === 1
      ? { jobId: 'cold', status: 'running', progress: { completed: 7, total: 12 }, result: progressivePage([2, 1], true) }
      : { jobId: 'cold', status: 'done', progress: { completed: 12, total: 12 }, result: progressivePage([3, 2, 1], false, 'next-page') };
  });
  await settle();
  assert.match(f.host.innerHTML, /Source image 1/); assert.match(f.host.innerHTML, /Sources 1 \/ 12/);
  assert.match(f.host.innerHTML, /order can change/); assert.doesNotMatch(f.host.innerHTML, /data-curate="more"/);
  assert.equal(f.calls.filter(call => call.path.startsWith('/queries/')).length, 0, 'No busy polling before the timer.');
  const scroll = { scrollTop: 125 }; const querySelector = f.host.querySelector.bind(f.host);
  f.host.querySelector = selector => selector === '[data-curate-scroll="feed"]' ? scroll : querySelector(selector);
  await f.poll(); assert.match(f.host.innerHTML, /Sources 7 \/ 12/); assert.equal(scroll.scrollTop, 125, 'Polling preserves the scroll through provisional images.');
  assert.equal((f.ui.render().match(/data-curate="image"/g) || []).length, 2);
  await f.poll(); assert.match(f.host.innerHTML, /data-curate="more"/);
  assert.equal((f.ui.render().match(/data-curate="image"/g) || []).length, 3); assert.equal(f.polls.size, 0);
  assert.doesNotMatch(f.host.innerHTML, /data-curate="cancel-query"/);
});

test('Curate paints cached images without waiting for catalog and keeps them on provisional refresh and failure', async t => {
  const catalogWait = deferred(); let queryCount = 0;
  const f = progressiveSetup(t, ({ path, body }) => {
    if (path === '/query') { assert.equal(body.refresh, queryCount ? true : undefined); return ++queryCount === 1
      ? { jobId: 'cached', status: 'running', progress: { completed: 1, total: 12 }, result: progressivePage([7], true) }
      : { jobId: 'retry', status: 'done', progress: { completed: 12, total: 12 }, result: progressivePage([9]) }; }
    assert.equal(path, '/queries/cached'); return { jobId: 'cached', status: 'failed', error: 'Provider temporarily unavailable', progress: { completed: 4, total: 12 } };
  }, { cached: progressivePage([1, 2, 3]), catalogRequest: catalogWait.promise });
  await settle();
  assert.equal((f.host.innerHTML.match(/data-curate="image"/g) || []).length, 3);
  assert.match(f.host.innerHTML, /Showing previous results/); assert.doesNotMatch(f.host.innerHTML, /Source image 7/);
  await f.poll(); assert.match(f.host.innerHTML, /Provider temporarily unavailable/); assert.match(f.host.innerHTML, /Retry/);
  assert.equal((f.host.innerHTML.match(/data-curate="image"/g) || []).length, 3);
  f.host.click('curate', 'load'); await settle(); assert.match(f.host.innerHTML, /Source image 9/);
  assert.doesNotMatch(f.host.innerHTML, /Provider temporarily unavailable/);
  catalogWait.resolve(catalog); await settle();
});

test('Curate merges each progressive next-page snapshot with the original page only', async t => {
  let polls = 0;
  const f = progressiveSetup(t, ({ path, body }) => {
    if (path === '/query' && !body.cursor) return progressivePage([1, 2], false, 'page-2');
    if (path === '/query') { assert.equal(body.cursor, 'page-2'); return { jobId: 'more', status: 'running', progress: { completed: 1, total: 3 }, result: progressivePage([2, 3], true) }; }
    assert.equal(path, '/queries/more');
    return ++polls === 1
      ? { jobId: 'more', status: 'running', progress: { completed: 2, total: 3 }, result: progressivePage([4, 3], true) }
      : { jobId: 'more', status: 'done', progress: { completed: 3, total: 3 }, result: progressivePage([5, 4], false, 'page-3') };
  });
  await settle(); f.host.click('curate', 'more'); await settle();
  assert.equal((f.ui.render().match(/data-curate="image"/g) || []).length, 3);
  await f.poll(); assert.equal((f.ui.render().match(/data-curate="image"/g) || []).length, 4);
  await f.poll();
  assert.equal((f.ui.render().match(/data-curate="image"/g) || []).length, 4);
  assert.match(f.ui.render(), /Source image 1/); assert.match(f.ui.render(), /Source image 5/);
  assert.doesNotMatch(f.ui.render(), /Source image 3/); assert.match(f.ui.render(), /data-curate="more"/);
});

test('Curate permits inspecting provisional images without rebuilding detail DOM on subsequent polls', async t => {
  let polls = 0;
  const f = progressiveSetup(t, ({ path }) => {
    if (path === '/query') return { jobId: 'detail', status: 'running', progress: { completed: 1, total: 3 }, result: progressivePage([1], true) };
    return { jobId: 'detail', status: ++polls === 2 ? 'done' : 'running', progress: { completed: polls + 1, total: 3 }, result: progressivePage([1, 2], polls !== 2) };
  });
  await settle(); f.host.click('curate', 'image', '1'); await settle();
  assert.match(f.host.innerHTML, /Prompt 1/); const detailDOM = f.host.innerHTML;
  await f.poll(); assert.equal(f.host.innerHTML, detailDOM, 'Only the dedicated status region may update, not the detail media.');
  await f.poll(); assert.equal(f.host.innerHTML, detailDOM, 'Final completion must not rebuild the inspected image.');
  f.host.click('curate', 'close-image');
  assert.equal((f.host.innerHTML.match(/data-curate="image"/g) || []).length, 2);
  assert.doesNotMatch(f.host.innerHTML, /data-curate="cancel-query"/);
});

test('Curate switches sources by aborting and deleting the old job, ignoring late poll results', async t => {
  const late = deferred();
  const f = progressiveSetup(t, ({ path, body }) => {
    if (path === '/query') return body.feedId === 'feed-a'
      ? { jobId: 'old-feed', status: 'running', progress: { completed: 1, total: 2 }, result: progressivePage([1], true) }
      : progressivePage([9]);
    assert.equal(path, '/queries/old-feed'); return late.promise;
  });
  await settle(); await f.poll();
  f.host.click('curate', 'select-feed', 'feed-b'); await settle();
  assert.equal(f.calls.find(call => call.path === '/queries/old-feed' && call.method === 'GET').signal.aborted, true);
  assert.ok(f.calls.some(call => call.path === '/queries/old-feed' && call.method === 'DELETE'));
  late.resolve({ jobId: 'old-feed', status: 'done', result: progressivePage([7]), progress: { completed: 2, total: 2 } }); await settle();
  assert.match(f.host.innerHTML, /Source image 9/); assert.doesNotMatch(f.host.innerHTML, /Source image 7/);
  assert.equal(f.polls.size, 0);
});

test('Curate cleans up a job learned after navigation and cancels pending polling on unmount', async t => {
  const late = deferred();
  const f = progressiveSetup(t, ({ path, body }) => {
    if (path === '/query' && body.feedId === 'feed-a') return late.promise;
    if (path === '/query') return { jobId: 'current', status: 'running', result: progressivePage([2], true), progress: { completed: 1, total: 2 } };
    throw new Error(path);
  });
  await settle(); f.host.click('curate', 'select-feed', 'feed-b'); await settle();
  late.resolve({ jobId: 'late-job', status: 'running', result: progressivePage([1], true), progress: { completed: 1, total: 2 } }); await settle();
  assert.ok(f.calls.some(call => call.path === '/queries/late-job' && call.method === 'DELETE'));
  assert.equal(f.polls.size, 1); f.ui.unmount(); await settle();
  assert.equal(f.polls.size, 0); assert.ok(f.calls.some(call => call.path === '/queries/current' && call.method === 'DELETE'));
});

test('Curate can stop a query and resumes an interrupted view on remount', async t => {
  let queries = 0;
  const f = progressiveSetup(t, ({ path }) => {
    if (path === '/query') return ++queries === 1
      ? { jobId: 'stop', status: 'running', result: progressivePage([1], true), progress: { completed: 1, total: 2 } }
      : progressivePage([2]);
    throw new Error(path);
  });
  await settle(); f.host.click('curate', 'cancel-query'); await settle();
  assert.equal(f.polls.size, 0); assert.ok(f.calls.some(call => call.path === '/queries/stop' && call.method === 'DELETE'));
  assert.match(f.host.innerHTML, /Source image 1/); assert.doesNotMatch(f.host.innerHTML, /data-curate="more"/);
  f.ui.unmount(); f.ui.mount(f.host); await settle();
  assert.equal(queries, 2); assert.match(f.host.innerHTML, /Source image 2/);
});

test('Curate creator chips accept a ninth creator without imposing a combination limit', async t => {
  const many = { ...structuredClone(feeds[0]), rules: { ...structuredClone(rules), creators: Array.from({ length: 8 }, (_, i) => ({ username: `Artist${i}` })), resources: [{ kind: 'model', modelId: 1 }, { kind: 'model', modelId: 2 }], baseModels: ['A', 'B', 'C'] } };
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: [many], selectedId: many.id };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path.endsWith('/cache')) return { result: null };
    if (path === '/creators') return { items: [{ username: 'NinthArtist' }] };
    if (path === '/query') return result('A image');
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.click('curate', 'show-filters'); host.submit('creator', { query: 'NinthArtist' }); await settle();
  host.click('curate', 'add-creator', '0'); host.click('curate', 'load'); await settle();
  assert.equal(browser.calls.filter(call => call.path === '/query').at(-1).body.rules.creators.length, 9);
  assert.match(ui.render(), /<span>9<\/span>/); assert.doesNotMatch(ui.render(), /9 \/ 8/);
});


test('Curate gates browsing until a common content rating choice is provided', async t => {
  let opened = 0;
  const browser = mockBrowser(t, async ({ path }) => {
    if (path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path.endsWith('/cache')) return { result: null };
    if (path === '/query') return result('A image');
    throw new Error(path);
  });
  const ui = createUnconfiguredCurate({ openContentRatings: () => opened++ }), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  assert.match(host.innerHTML, /Choose content ratings to browse Civitai/); assert.equal(browser.calls.length, 0);
  host.click('curate', 'content-ratings'); assert.equal(opened, 1); host.click('curate', 'load'); await settle(); assert.equal(browser.calls.length, 0);
  await ui.setContentRatings(ratingPrefs); assert.match(host.innerHTML, /A image/);
  assert.doesNotMatch(host.innerHTML, /Include mature images|Mature included/);
});

test('Curate rating changes preserve dirty filters but clear cached detail, cursors, and stale image responses', async t => {
  let requests = 0; const late = deferred();
  const browser = mockBrowser(t, async ({ path, body }) => {
    if (path === '/feeds') return { items: feeds, selectedId: 'feed-a' };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [] };
    if (path.endsWith('/cache')) return { result: null };
    if (path === '/resources') return { references: [], items: [] };
    if (path === '/query') {
      requests++;
      if (requests === 1) return progressivePage([1], false, 'old-cursor');
      if (requests === 2) return late.promise;
      assert.equal(body.mature, undefined); assert.equal(body.cursor, undefined); assert.deepEqual(body.rules.includeTerms, ['my edited term']); return progressivePage([3]);
    }
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  host.input('includeTerms', 'my edited term'); host.click('curate', 'load'); await settle();
  host.click('curate', 'image', '1'); await settle(); assert.match(host.innerHTML, /Prompt 1/);
  const update = ui.setContentRatings({ configured: true, levels: ['PG', 'PG13'], mask: 3, revision: 2 });
  assert.doesNotMatch(host.innerHTML, /Prompt 1|Source image 1|data-curate="more"/);
  await update; late.resolve(progressivePage([2])); await settle();
  assert.match(host.innerHTML, /Source image 3/); assert.doesNotMatch(host.innerHTML, /Source image 2/);
  assert.match(ui.render(), /Changes are not saved|Required terms 1/);
  assert.equal(browser.calls.filter(call => call.path === '/query')[1].signal.aborted, true);
  assert.equal(browser.calls.filter(call => call.path === '/feeds' && call.body).length, 0, 'Common ratings must not save or overwrite an edited feed.');
  const count = requests; await ui.setContentRatings({ configured: true, mask: 3, revision: 2 }); assert.equal(requests, count);
  await ui.setContentRatings({ configured: false, mask: 0, revision: 3 }); assert.doesNotMatch(host.innerHTML, /Source image 3|<img/);
});


test('Curate explains missing collection covers from server rating status', async t => {
  mockBrowser(t, async ({ path }) => {
    if (path === '/feeds') return { items: [] };
    if (path === '/catalog') return catalog;
    if (path === '/collections') return { items: [{ ...collections[0], previewUrl: null, previewStatus: 'filtered' }, { ...collections[1], previewUrl: null, previewStatus: 'unrated' }] };
    throw new Error(path);
  });
  const ui = createCivitaiCurate(), host = new Host(); t.after(() => ui.unmount()); ui.mount(host); await settle();
  assert.match(host.innerHTML, /Hidden by content ratings/); assert.match(host.innerHTML, /Content rating unavailable/);
  assert.doesNotMatch(host.innerHTML, /Include mature images/);
});
