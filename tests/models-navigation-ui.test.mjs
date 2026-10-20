import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createModels } from '../src/models.js';
import { setLocale } from '../src/i18n.js';

const flush = async () => { for (let index = 0; index < 12; index++) await tick(); };

function fixture(t, { extraSources = [], folderFacets = [], modelItems } = {}) {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost:4173/#assets/models', pretendToBeVisual: true });
  const names = ['window', 'document', 'AbortController', 'AbortSignal', 'CustomEvent', 'localStorage', 'fetch', 'setTimeout', 'clearTimeout'];
  const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const name of ['window', 'document', 'AbortController', 'AbortSignal', 'CustomEvent', 'localStorage']) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: dom.window[name] });
  dom.window.scrollTo = () => {};
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  const timers = new Map(); let serial = 0;
  globalThis.setTimeout = (fn, ms) => { const id = ++serial; timers.set(id, { fn, ms }); return id; };
  globalThis.clearTimeout = id => timers.delete(id);
  const source = { id: 'models', name: 'Models', path: 'D:/Models', status: 'ready', watchEnabled: true, modelCount: 2 };
  const items = modelItems || ['Alpha', 'Beta'].map((name, index) => ({ id: `model_${index}`, name, file: `${name}.safetensors`, group: 'loras', kind: 'LoRA', family: 'IL', sourceId: source.id, availability: 'available', synced: true }));
  const calls = [];
  globalThis.fetch = async url => {
    const parsed = new URL(url, 'http://localhost'); calls.push(parsed);
    if (parsed.pathname === '/api/model-assets/sources') return Response.json({ items: [source, ...extraSources] });
    assert.equal(parsed.pathname, '/api/model-assets');
    const selected = items.filter(item => {
      const query = parsed.searchParams, selectedSource = query.get('sourceId'), folder = query.get('folder');
      return (!query.get('q') || item.name.includes(query.get('q')))
        && (!modelItems || !selectedSource || selectedSource === 'all' || item.sourceId === selectedSource)
        && (!modelItems || !folder || item.folder === folder || item.folder?.startsWith(folder + '\\'));
    });
    return Response.json({ items: selected, total: selected.length, facets: { total: items.length, groups: [{ id: 'loras', count: items.length }], statuses: [{ id: 'available', count: items.length }], familyGroups: [{ group: 'loras', family: 'IL', count: items.length }], folders: folderFacets } });
  };
  setLocale('en');
  const host = dom.window.document.querySelector('main'), ui = createModels({ icon: name => `<svg data-glyph="${name}" aria-hidden="true"></svg>` });
  host.innerHTML = ui.render(); ui.mount(host);
  t.after(() => { ui.unmount(); setLocale('en'); dom.window.close(); for (const [name, descriptor] of originals) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; });
  return { dom, host, ui, calls, items,
    click(selector) { const element = host.querySelector(selector); assert.ok(element, selector); element.click(); },
    change(selector, value) { const element = host.querySelector(selector); assert.ok(element, selector); element.value = value; element.dispatchEvent(new dom.window.Event('change', { bubbles: true })); },
    async timer(ms) { const entry = [...timers].find(([, timer]) => timer.ms === ms); assert.ok(entry, `Expected timer ${ms}`); timers.delete(entry[0]); await entry[1].fn(); await flush(); },
  };
}

test('Models navigation collapse and background refresh retain filters, selection and list view', async t => {
  const f = fixture(t); await flush();
  f.click('[data-m-group="loras"]'); await flush();
  f.change('[data-m-filter="metadata"]', 'synced'); await flush();
  f.change('[data-m-filter="status"]', 'available'); await flush();
  f.change('[data-m-filter="sort"]', 'name'); await flush();
  const search = f.host.querySelector('[data-m-field="query"]');
  search.value = 'Alpha'; search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  await f.timer(300);
  f.click('[data-m-action="selection-mode"]'); f.click('[data-m-select="model_0"]'); f.click('[data-m-view="list"]');
  const toggle = () => f.host.querySelector('.scope-rail [data-asset-navigation-toggle]');
  assert.equal(toggle().getAttribute('aria-expanded'), 'true'); toggle().click();
  assert.equal(toggle().getAttribute('aria-expanded'), 'false');
  f.items[0].displayName = 'Refreshed Alpha'; await f.timer(3000);
  assert.equal(toggle().getAttribute('aria-expanded'), 'false');
  toggle().click(); assert.equal(toggle().getAttribute('aria-expanded'), 'true');
  assert.equal(f.host.querySelector('[data-m-field="query"]'), search, 'The search input stays attached across collapse and refresh');
  assert.equal(search.value, 'Alpha');
  for (const [field, value] of [['metadata', 'synced'], ['status', 'available'], ['sort', 'name']]) assert.equal(f.host.querySelector(`[data-m-filter="${field}"]`).value, value);
  assert.equal(f.host.querySelector('[data-m-group="loras"]').getAttribute('aria-pressed'), 'true');
  assert.equal(f.host.querySelector('[data-m-select-item="model_0"]').checked, true);
  assert.ok(f.host.querySelector('.model-view-list'));
  const query = f.calls.filter(url => url.pathname === '/api/model-assets').at(-1).searchParams;
  assert.equal(query.get('q'), 'Alpha'); assert.equal(query.get('group'), 'loras'); assert.equal(query.get('metadata'), 'synced'); assert.equal(query.get('sort'), 'name');
});

test('Models keeps management in navigation and orders search, selection, view and filters together', async t => {
  const f = fixture(t); await flush();
  assert.equal(f.host.querySelector('.assets-top-actions'), null);
  const navigation = f.host.querySelector('.scope-rail');
  navigation.querySelector('.asset-navigation-content').scrollTop = 160;
  assert.ok(navigation.querySelector('[data-m-action="manage"]'));
  for (const action of ['file-recovery', 'manage-civitai', 'refresh']) assert.ok(navigation.querySelector(`details [data-m-action="${action}"]`));
  const tools = navigation.querySelector('details'); tools.open = true;
  const scroller = f.host.querySelector('.asset-library-scroll'), footer = f.host.querySelector('.asset-list-footer');
  assert.equal(scroller.querySelector('.results-meta,.model-pagination'), null, 'Scrolling the cards cannot carry status or paging controls out of view');
  assert.ok(footer.querySelector('.results-meta') && footer.querySelector('.model-pagination'));
  const controls = f.host.querySelector('.asset-browse-controls');
  const search = controls.querySelector('[data-m-field="query"]'), selection = controls.querySelector('[data-m-action="selection-mode"]'), views = controls.querySelector('.asset-view-switch'), filters = controls.querySelector('.asset-library-filters');
  const follows = (before, after) => Boolean(before.compareDocumentPosition(after) & f.dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.ok(follows(search, selection) && follows(selection, views) && follows(views, filters));
  await f.timer(3000); assert.equal(f.host.querySelector('[data-model-navigation-tools]').open, true);
  assert.equal(f.host.querySelector('.asset-navigation-content').scrollTop, 160);
  f.click('.scope-rail [data-m-action="manage"]');
  assert.ok(f.host.querySelector('[data-m-dialog="sources"][open]'), 'Folder management still opens from the navigation footer');
});

test('Models polling keeps navigation controls attached and restores focused browse filters', async t => {
  const f = fixture(t); await flush();
  const navigation=f.host.querySelector('[data-asset-navigation-panel]'),gap=f.host.querySelector('[data-asset-navigation-gap]');
  const toggle=navigation.querySelector('[data-asset-navigation-toggle]'),handle=gap.querySelector('[data-asset-navigation-resize]');
  assert.equal(navigation.querySelector('[data-asset-navigation-resize]'),null,'The resize hit area belongs to the existing gap outside the sidebar card');
  assert.equal(navigation.nextElementSibling,gap);
  assert.ok(gap.nextElementSibling.matches('.asset-results'));
  assert.equal(handle.getAttribute('aria-controls'),'models-navigation');
  const grow=()=>f.items.push({...f.items[0],id:'model_'+f.items.length,name:'New model '+f.items.length});
  for(const control of [toggle,handle]){
    control.focus();grow();await f.timer(3000);
    assert.equal(control.isConnected,true,'Polling cannot interrupt a focused navigation control by detaching its rail');
    assert.equal(document.activeElement,control);
    assert.equal(f.host.querySelectorAll('[data-asset-navigation-gap]').length,1,'Refreshing navigation counts cannot duplicate its sibling resize gap');
    assert.equal(f.host.querySelector('[data-asset-navigation-gap] [data-asset-navigation-resize]'),handle);
  }
  f.change('[data-m-filter="status"]','available');await flush();
  const status=f.host.querySelector('[data-m-filter="status"]');status.focus();grow();await f.timer(3000);
  assert.equal(document.activeElement,f.host.querySelector('[data-m-filter="status"]'));
  assert.equal(document.activeElement.value,'available','Refreshing status counts keeps the selected status');
});

test('Models folder sorting changes only navigation order and persists with selected folder and focus', async t => {
  const f = fixture(t, { extraSources: [{ id: 'z', name: 'Folder 10', path: 'D:/Folder10', modelCount: 8 }, { id: 'a', name: 'Folder 2', path: 'D:/Folder2', modelCount: 8 }] });
  await flush();
  assert.equal(f.host.querySelector('[data-asset-folder-sort]'), null, 'Classification categories keep their fixed order.');
  f.click('[data-m-scope="folders"]'); await flush();
  const order = () => [...f.host.querySelectorAll('[data-m-source]')].map(node => node.dataset.mSource);
  assert.deepEqual(order(), ['all', 'a', 'z', 'models']);
  f.click('[data-m-source="z"]'); await flush();
  const before = f.calls.length, selector = '[data-asset-folder-sort="models"]';
  f.host.querySelector(selector).focus(); f.change(selector, 'count-desc'); await flush();
  assert.equal(f.calls.length, before, 'Folder sorting never re-queries or changes model result ordering.');
  assert.deepEqual(order(), ['all', 'a', 'z', 'models']);
  assert.equal(f.host.querySelector('[data-m-source="z"]').getAttribute('aria-pressed'), 'true');
  assert.equal(document.activeElement, f.host.querySelector(selector));
  assert.equal(localStorage.getItem('awiw.asset-folder-sort.models'), 'count-desc');
  f.change(selector, 'count'); await flush(); assert.deepEqual(order(), ['all', 'models', 'a', 'z']);
  await f.timer(3000);
  assert.equal(f.host.querySelector(selector).value, 'count');
  assert.equal(document.activeElement, f.host.querySelector(selector));
  f.ui.unmount(); const next = createModels({}); f.host.innerHTML = next.render(); next.mount(f.host); await flush();
  f.host.querySelector('[data-m-scope="folders"]').click(); await flush();
  assert.equal(f.host.querySelector(selector).value, 'count');
  assert.deepEqual(order(), ['all', 'models', 'a', 'z']); next.unmount();
});

test('Models folder date sorting uses scoped file modification ranges and puts undated roots last',async t=>{
  const f=fixture(t,{extraSources:[
    {id:'a',name:'Folder A',path:'D:/FolderA',modelCount:2,latestModified:'2025-01-01',oldestModified:'2023-01-01'},
    {id:'z',name:'Folder Z',path:'D:/FolderZ',modelCount:2,latestModified:'2026-01-01',oldestModified:'2024-01-01'},
  ]});
  await flush();f.click('[data-m-scope="folders"]');await flush();
  const order=()=>[...f.host.querySelectorAll('[data-m-source]')].map(node=>node.dataset.mSource),before=f.calls.length;
  f.change('[data-asset-folder-sort="models"]','recent');await flush();assert.deepEqual(order(),['all','z','a','models']);
  f.change('[data-asset-folder-sort="models"]','oldest');await flush();assert.deepEqual(order(),['all','a','z','models']);
  assert.equal(f.calls.length,before);
});

function nestedFixture(t) {
  const definitions = [
    ['root', 'models', ''], ['parent', 'models', 'Parent'],
    ['leaf', 'models', 'Parent\\Leaf'], ['child', 'models', 'Parent\\Leaf\\Child'],
    ['prefix', 'models', 'Parent\\Leafish'], ['all', 'models', 'all'],
    ['other', 'c', 'Parent\\Leaf'],
  ];
  return fixture(t, {
    extraSources: [{ id: 'c', name: 'Models', path: 'C:\\Models', modelCount: 1 }],
    folderFacets: definitions.map(([, sourceId, folder]) => ({ sourceId, folder, count: 1, latestModified: '2026-10-01', oldestModified: '2025-01-01' })),
    modelItems: definitions.map(([id, sourceId, folder]) => ({ id, name: id, file: id + '.safetensors', sourceId, folder, group: 'loras', kind: 'LoRA', family: 'IL', availability: 'available', synced: true })),
  });
}
function folderControl(f, action, folder, sourceId = 'models') {
  const key = JSON.stringify([sourceId, folder]);
  const node = [...f.host.querySelectorAll(action === 'select' ? '[data-m-folder-select]' : '[data-m-action="toggle-model-folder"]')]
    .find(node => (action === 'select' ? node.dataset.mFolderSelect : node.dataset.value) === key);
  assert.ok(node, `Expected ${action} control for ${key}`); return node;
}
const lastModelsQuery = f => f.calls.filter(url => url.pathname === '/api/model-assets').at(-1).searchParams;

test('Models folder mode groups drives and filters exact selected subfolders with descendants and complete context', async t => {
  const f = nestedFixture(t); await flush(); f.click('[data-m-scope="folders"]'); await flush();
  assert.deepEqual([...f.host.querySelectorAll('[data-model-drive]')].map(node => node.dataset.modelDrive), ['C:', 'D:']);
  for (const drive of f.host.querySelectorAll('.model-drive-toggle')) assert.equal(drive.getAttribute('aria-expanded'), 'true');
  assert.equal(f.host.querySelectorAll('[data-m-folder-select]').length, 0, 'Registered roots start collapsed');
  const toggle = folderControl(f, 'toggle', '');
  assert.equal(toggle.querySelector('svg').dataset.glyph, 'chevron-right');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  const before = f.calls.length; toggle.click(); await flush();
  assert.equal(f.calls.length, before, 'Expanding a folder only changes presentation');
  assert.equal(folderControl(f, 'toggle', '').querySelector('svg').dataset.glyph, 'chevron-down');
  assert.equal(folderControl(f, 'select', 'Parent').querySelector('small').textContent, '4');
  folderControl(f, 'toggle', 'Parent').click(); await flush();
  const selected = folderControl(f, 'select', 'Parent\\Leaf'); selected.click(); await flush();
  assert.equal(lastModelsQuery(f).get('sourceId'), 'models'); assert.equal(lastModelsQuery(f).get('folder'), 'Parent\\Leaf');
  assert.deepEqual([...f.host.querySelectorAll('[data-model-card]')].map(node => node.dataset.modelCard), ['leaf', 'child']);
  assert.equal(folderControl(f, 'select', 'Parent\\Leaf').getAttribute('aria-pressed'), 'true');
  assert.equal(f.host.querySelector('[data-m-source="models"]').getAttribute('aria-pressed'), 'false');
  assert.equal(folderControl(f, 'toggle', 'Parent\\Leaf').getAttribute('aria-expanded'), 'true', 'Selecting a parent exposes its descendants');
  assert.equal(folderControl(f, 'select', 'Parent\\Leaf\\Child').dataset.assetMovePath, 'Parent\\Leaf\\Child');
  assert.equal(folderControl(f, 'select', 'Parent\\Leaf\\Child').dataset.assetMoveSource, 'models');
  assert.equal(folderControl(f, 'select', 'Parent\\Leaf\\Child').title, 'D:/Models/Parent/Leaf/Child');
  assert.equal(f.host.querySelector('.asset-list-footer .results-meta').textContent, 'Models / Parent / Leaf');
  assert.equal(f.host.querySelector('.asset-list-footer .results-meta').title, 'Models / Parent / Leaf');

  folderControl(f, 'select', 'all').click(); await flush();
  assert.equal(lastModelsQuery(f).get('folder'), 'all', 'A real folder named all never becomes a sentinel');
  assert.deepEqual([...f.host.querySelectorAll('[data-model-card]')].map(node => node.dataset.modelCard), ['all']);
  f.click('[data-m-source="models"]'); await flush();
  assert.equal(lastModelsQuery(f).has('folder'), false); assert.equal(lastModelsQuery(f).get('sourceId'), 'models');
  assert.equal(f.host.querySelector('.asset-list-footer .results-meta').textContent, 'Models');
  assert.equal(f.host.querySelectorAll('[data-model-card]').length, 6);
  folderControl(f, 'select', 'Parent\\Leaf').click(); await flush();
  f.click('[data-m-source="all"]'); await flush();
  assert.equal(lastModelsQuery(f).has('folder'), false); assert.equal(f.host.querySelectorAll('[data-model-card]').length, 7);
  folderControl(f, 'select', 'Parent\\Leaf').click(); await flush();
  f.click('[data-m-scope="classification"]'); await flush();
  assert.equal(lastModelsQuery(f).has('folder'), false); assert.equal(lastModelsQuery(f).get('sourceId'), 'all');
});

test('Models preserves nested folder selection, expanded ancestors, drive collapse and focus through polling and sorting', async t => {
  const f = nestedFixture(t); await flush(); f.click('[data-m-scope="folders"]'); await flush();
  f.click('[data-m-source="models"]'); await flush();
  folderControl(f, 'select', 'Parent').click(); await flush();
  folderControl(f, 'select', 'Parent\\Leaf').click(); await flush();
  folderControl(f, 'select', 'Parent\\Leaf').focus();
  f.items.find(item => item.id === 'leaf').displayName = 'Refreshed leaf'; await f.timer(3000);
  assert.equal(document.activeElement, folderControl(f, 'select', 'Parent\\Leaf'));
  assert.equal(document.activeElement.getAttribute('aria-pressed'), 'true');
  for (const path of ['', 'Parent', 'Parent\\Leaf']) assert.equal(folderControl(f, 'toggle', path).getAttribute('aria-expanded'), 'true');
  folderControl(f, 'toggle', 'Parent').focus(); await f.timer(3000);
  assert.equal(document.activeElement, folderControl(f, 'toggle', 'Parent'));
  const before = f.calls.length;
  f.change('[data-asset-folder-sort="models"]', 'count-desc'); await flush();
  assert.equal(f.calls.length, before); assert.equal(folderControl(f, 'select', 'Parent\\Leaf').getAttribute('aria-pressed'), 'true');
  assert.equal(folderControl(f, 'toggle', 'Parent').getAttribute('aria-expanded'), 'true');
  const drive = () => f.host.querySelector('[data-m-action="toggle-drive"][data-value="D:"]');
  drive().focus(); drive().click(); await flush();
  assert.equal(drive().getAttribute('aria-expanded'), 'false'); assert.equal(drive().querySelector('svg').dataset.glyph, 'chevron-right');
  await f.timer(3000);
  assert.equal(drive().getAttribute('aria-expanded'), 'false'); assert.equal(document.activeElement, drive());
  assert.equal(lastModelsQuery(f).get('folder'), 'Parent\\Leaf');
  drive().click(); await flush();
  assert.equal(folderControl(f, 'select', 'Parent\\Leaf').getAttribute('aria-pressed'), 'true');
  assert.equal(folderControl(f, 'toggle', 'Parent').getAttribute('aria-expanded'), 'true');

  const search = f.host.querySelector('[data-m-field="query"]');
  search.value = 'no match'; search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true })); await f.timer(300);
  f.click('[data-m-action="reset-filters"]'); await flush();
  assert.equal(lastModelsQuery(f).has('folder'), false); assert.equal(lastModelsQuery(f).get('sourceId'), 'all');
  assert.equal(f.host.querySelectorAll('[data-model-card]').length, 7);
});
