import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createActivity } from '../src/activity.js';
import { setLocale } from '../src/i18n.js';

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function until(predicate) { for (let i = 0; i < 100 && !predicate(); i++) await tick(); assert.ok(predicate(), 'Expected activity state should arrive'); }
const task = (id, override = {}) => ({
  id, domain: 'assets', action: 'scan', titleEn: 'Prepare gallery', titleKo: '갤러리 준비', target: 'D:/Pictures', status: 'running',
  createdAt: '2026-09-25T04:00:00Z', updatedAt: '2026-09-25T04:02:00Z', startedAt: '2026-09-25T04:00:00Z',
  progress: { completed: 12, total: 40, unit: 'images' }, route: '#assets/gallery', controls: [], ...override,
});
const result = (items, extra = {}) => ({ items, total: items.length, counts: { active: items.filter(item => item.status === 'running').length, attention: items.filter(item => item.status === 'failed').length, recent: items.filter(item => item.status === 'complete').length, history: items.length }, nextCursor: null, ...extra });

function setup(t, { items = [task('private-uuid')], view = 'tasks', params, language = 'en', onList, onDetail, onPost, fakeClock = false } = {}) {
  const keys = ['window', 'document', 'CustomEvent', 'fetch'], original = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  setLocale(language);
  const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', { url: 'http://127.0.0.1:4173/' });
  for (const key of ['window', 'document', 'CustomEvent']) Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
  if (fakeClock) t.mock.timers.enable({ apis: ['setTimeout'] });
  const calls = [], navigation = [], toasts = [], openedModels = [];
  const data = { items };
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(url, 'http://127.0.0.1:4173/'), call = { path: parsed.pathname, query: parsed.searchParams, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null, headers: options.headers, signal: options.signal };
    calls.push(call);
    if (call.path === '/api/activity' && call.method === 'GET') return Response.json(onList ? await onList(call, data) : result(data.items));
    if (call.path.startsWith('/api/activity/') && call.method === 'GET') {
      const item = data.items.find(item => item.id === decodeURIComponent(call.path.slice('/api/activity/'.length)));
      return Response.json(onDetail ? await onDetail(call, data) : { ...item, detail: { facts: [{ labelEn: 'Folder', labelKo: '폴더', value: item?.target }], log: 'Indexing files\nReady' } });
    }
    if (call.method === 'POST') {
      if (onPost) { const response = await onPost(call, data); return response instanceof Response ? response : Response.json(response); }
      const id = decodeURIComponent(call.path.split('/').at(-2)); data.items = data.items.filter(item => item.id !== id); return Response.json({ ok: true });
    }
    assert.fail('Unexpected request ' + call.method + ' ' + url);
  };
  const root = dom.window.document.querySelector('#host'), ui = createActivity({ toast: value => toasts.push(value), navigate: value => navigation.push(value), openModel: value => openedModels.push(value) });
  root.innerHTML = ui.render(view, params); ui.mount(root, view, params);
  t.after(() => { ui.unmount(); dom.window.close(); for (const [key, descriptor] of original) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; setLocale('en'); });
  const click = selector => { const target = root.querySelector(selector); assert.ok(target, selector); target.click(); return target; };
  const input = (field, value, event = 'input') => { const target = root.querySelector(`[data-ac-field="${field}"]`); assert.ok(target); target.value = value; target.dispatchEvent(new dom.window.Event(event, { bubbles: true })); return target; };
  const submit = () => root.querySelector('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
  return { root, ui, calls, navigation, openedModels, toasts, data, click, input, submit, dom, lists: () => calls.filter(call => call.path === '/api/activity'), posts: () => calls.filter(call => call.method === 'POST') };
}

test('a single human-readable list expands details only on demand and opens the relevant workspace', async t => {
  const f = setup(t, { items: [task('private-uuid', { titleEn: 'Prepare <gallery>' })] });
  await until(() => f.root.querySelector('[data-ac-item]'));
  assert.ok(f.root.textContent.includes('Prepare <gallery>'));
  assert.ok(!f.root.textContent.includes('private-uuid'));
  assert.match(f.root.querySelector('.activity-tools').textContent, /^1 record(?!s)/);
  assert.equal(f.root.querySelectorAll('[data-ac-detail]').length, 0);
  assert.equal(f.calls.filter(call => call.path !== '/api/activity').length, 0);
  assert.equal(f.root.querySelector('progress').value, 12);
  assert.equal(f.root.querySelector('progress').max, 40);
  const toggle = f.click('[data-ac-action="select"]');
  await until(() => f.root.querySelector('.activity-facts'));
  assert.equal(f.root.querySelector('[data-ac-action="select"]').getAttribute('aria-expanded'), 'true');
  assert.ok(!f.root.querySelector('[data-ac-detail] [data-ac-action="dismiss"]'), 'Running work cannot be dismissed');
  f.click('[data-ac-action="open"]'); assert.deepEqual(f.navigation, ['assets/images']);
  f.click('[data-ac-action="select"]'); assert.equal(f.root.querySelector('[data-ac-detail]'), null);
  f.click('[data-ac-action="select"]'); assert.ok(f.root.querySelector('.activity-facts'));
  assert.equal(f.calls.filter(call => call.path.endsWith('/private-uuid')).length, 1, 'Unchanged details are reused');
  assert.equal(toggle.isConnected, false, 'Row replacement is expected only for updated contents');
});

test('Composer activity opens Prompt, Music, Radio and saved destinations from its action', async t => {
  const destinations = { ai: 'composer/prompt', 'music-ai': 'composer/music', 'radio-ai': 'composer/radio', 'prompt-saved': 'assets/prompts', 'prompt-updated': 'assets/prompts', 'prompt-removed': 'assets/prompts' };
  const items = Object.keys(destinations).map(action => task(action, {
    domain: 'prompts', action, status: 'complete', route: action.startsWith('prompt-') ? '#prompts/saved' : '#prompts/compose',
  }));
  const f = setup(t, { items, view: 'history' });
  await until(() => f.root.querySelectorAll('[data-ac-item]').length === items.length);
  for (const item of items) {
    f.click(`[data-ac-action="select"][data-ac-id="${item.id}"]`);
    await until(() => f.root.querySelector(`[data-ac-detail="${item.id}"] .activity-facts`));
    f.click(`[data-ac-action="open"][data-ac-id="${item.id}"]`);
    assert.equal(f.navigation.at(-1), destinations[item.action]);
    assert.equal(item.route, item.action.startsWith('prompt-') ? '#prompts/saved' : '#prompts/compose', 'Opening does not rewrite persisted activity records');
  }
});

test('Music and Radio AI scoped history uses Composer filters and localized labels', async t => {
  for (const language of ['en', 'ko']) await t.test(language, async t => {
    const labels = language === 'ko'
      ? { 'music-ai': '음악 AI 기록', 'radio-ai': '라디오 대본 AI 기록' }
      : { 'music-ai': 'Music AI history', 'radio-ai': 'Radio script AI history' };
    const f = setup(t, { view: 'history', language, params: 'scope=music-ai&domain=assets' });
    for (const [scope, label] of Object.entries(labels)) {
      f.ui.unmount(); f.root.innerHTML = f.ui.render('history', { scope, domain: 'assets' }); f.ui.mount(f.root, 'history', { scope, domain: 'assets' });
      await until(() => f.lists().at(-1).query.get('scope') === scope && f.root.querySelector('[data-ac-item]'));
      assert.equal(f.lists().at(-1).query.get('domain'), 'prompts');
      assert.equal(f.root.querySelector('[data-ac-field="domain"]').value, 'prompts');
      assert.ok(f.root.querySelector('[data-ac-part="scope"]').textContent.includes(label));
      assert.doesNotMatch(f.root.textContent, /Unknown activity scope|알 수 없는 기록 범위/);
    }
  });
});

test('Music and Radio candidate progress gives the count a localized meaning', async t => {
  for (const language of ['en', 'ko']) await t.test(language, async t => {
    const items = ['music-ai', 'radio-ai'].map(action => task(action, { domain: 'prompts', action, progress: { completed: 2, total: 3, unit: 'candidates' } }));
    const f = setup(t, { items, language });
    await until(() => f.root.querySelectorAll('.activity-progress').length === 2);
    for (const progress of f.root.querySelectorAll('.activity-progress')) {
      assert.equal(progress.querySelector('progress').value, 2);assert.equal(progress.querySelector('progress').max, 3);
      assert.equal(progress.querySelector('span').textContent, language === 'ko' ? '2 / 3 후보' : '2 / 3 candidates');
    }
  });
});

test('operation details localize messages and values while preserving legacy facts', async t => {
  const f = setup(t, { language: 'ko', onDetail: () => ({ detail: {
    facts: [{ labelEn: 'Result', labelKo: '결과', value: 'Existing conflict', valueEn: 'Existing conflict', valueKo: '기존 충돌' }, { labelEn: 'Target', labelKo: '대상', value: 'node-a' }],
    message: 'Old message', messageEn: 'Existing warnings do not fail this update.', messageKo: '기존 경고만으로 업데이트를 실패 처리하지 않아요.',
    errors: [{ message: 'Old error', messageEn: 'Recovery blocked', messageKo: '복구에 확인이 필요해요.' }],
  } }) });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="select"]');
  await until(() => f.root.querySelector('.activity-facts'));
  assert.match(f.root.textContent, /기존 충돌/);
  assert.match(f.root.textContent, /node-a/);
  assert.match(f.root.textContent, /기존 경고만으로 업데이트를 실패 처리하지 않아요/);
  assert.match(f.root.textContent, /복구에 확인이 필요해요/);
  assert.doesNotMatch(f.root.textContent, /Old message|Old error|Existing conflict/);
});

test('polling updates progress while preserving typed search, selection, details and scroll', async t => {
  const f = setup(t, { fakeClock: true });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="select"]'); await until(() => f.root.querySelector('.activity-facts'));
  f.root.querySelector('[data-ac-log]').open = true;
  f.root.querySelector('[data-ac-detail]').scrollTop = 45;
  f.root.querySelector('[data-ac-scroll]').scrollTop = 140;
  const search = f.input('q', 'unfinished search'); search.focus(); search.setSelectionRange(3, 7);
  f.data.items[0] = { ...f.data.items[0], progress: { completed: 25, total: 40, unit: 'images' }, updatedAt: '2026-09-25T04:03:00Z' };
  t.mock.timers.tick(2500);
  await until(() => f.root.querySelector('progress').value === 25 && f.calls.filter(call => call.path.endsWith('/private-uuid')).length === 2);
  await tick();
  assert.equal(f.dom.window.document.activeElement, search);
  assert.equal(search.value, 'unfinished search'); assert.equal(search.selectionStart, 3); assert.equal(search.selectionEnd, 7);
  assert.equal(f.root.querySelector('[data-ac-scroll]').scrollTop, 140);
  assert.equal(f.root.querySelector('[data-ac-detail]').scrollTop, 45);
  assert.equal(f.root.querySelector('[data-ac-log]').open, true);
  assert.equal(f.root.querySelector('[data-ac-action="select"]').getAttribute('aria-expanded'), 'true');
  assert.equal(f.lists().at(-1).query.get('q'), '', 'Unsubmitted search text must not change the active query');
});

test('a newer search wins even when an older response resolves last', async t => {
  const requests = [];
  const f = setup(t, { onList: call => { if (!call.query.get('q')) return result([task('initial')]); const request = deferred(); requests.push(request); return request.promise; } });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.input('q', 'alpha'); f.submit(); await until(() => requests.length === 1);
  f.input('q', 'beta'); f.submit(); await until(() => requests.length === 2);
  requests[1].resolve(result([task('beta', { titleEn: 'Beta match' })])); await until(() => f.root.textContent.includes('Beta match'));
  requests[0].resolve(result([task('alpha', { titleEn: 'Stale alpha match' })])); await tick(); await tick();
  assert.ok(!f.root.textContent.includes('Stale alpha match'));
  assert.equal(f.root.querySelector('[data-ac-field="q"]').value, 'beta');
  assert.equal(f.root.querySelectorAll('[data-ac-item]').length, 1);
});

test('history loads more in place, deduplicates records, and starts a fresh page after filtering', async t => {
  const f = setup(t, { view: 'history', onList: call => call.query.get('domain') === 'comfy'
    ? result([task('comfy', { titleEn: 'Comfy update', domain: 'comfy' })])
    : call.query.has('before')
      ? result([task('second', { titleEn: 'Second updated' }), task('third', { titleEn: 'Third' })], { total: 3 })
      : result([task('first', { titleEn: 'First' }), task('second', { titleEn: 'Second' })], { total: 3, nextCursor: 'older-page' }) });
  await until(() => f.root.querySelector('[data-ac-action="more"]'));
  f.root.querySelector('[data-ac-scroll]').scrollTop = 80;
  f.click('[data-ac-action="more"]'); await until(() => f.root.querySelectorAll('[data-ac-item]').length === 3);
  assert.equal(f.lists().at(-1).query.get('before'), 'older-page');
  assert.equal(f.root.querySelectorAll('[data-ac-item="second"]').length, 1);
  assert.ok(f.root.textContent.includes('Second updated'));
  assert.equal(f.root.querySelector('[data-ac-scroll]').scrollTop, 80);
  assert.equal(f.root.querySelector('[data-ac-action="more"]'), null);
  f.input('domain', 'comfy', 'change'); await until(() => f.root.textContent.includes('Comfy update'));
  assert.equal(f.root.querySelectorAll('[data-ac-item]').length, 1);
  assert.equal(f.lists().at(-1).query.has('before'), false);
  assert.equal(f.root.querySelector('[data-ac-scroll]').scrollTop, 0);
});

test('Tasks polling refreshes every visible page and removes expired or dismissed terminal rows', async t => {
  const items = Array.from({ length: 60 }, (_, index) => task('done-' + index, { status: 'complete', titleEn: `Completed scan ${index}` }));
  const f = setup(t, { fakeClock: true, items, onList: (call, data) => {
    const limit = Number(call.query.get('limit'));
    return result(data.items.slice(0, limit), { total: data.items.length, nextCursor: data.items.length > limit ? 'more-current-tasks' : null });
  } });
  await until(() => f.root.querySelectorAll('[data-ac-item]').length === 50);
  f.click('[data-ac-action="more"]'); await until(() => f.root.querySelectorAll('[data-ac-item]').length === 60);
  assert.equal(f.lists().at(-1).query.get('limit'), '100');
  f.data.items = [];
  t.mock.timers.tick(2500);
  await until(() => f.root.querySelectorAll('[data-ac-item]').length === 0);
  assert.equal(f.lists().at(-1).query.get('limit'), '100');
  assert.ok(f.root.textContent.includes('No tasks need your attention'));
  assert.equal(f.root.querySelector('[data-ac-action="more"]'), null);
});

test('timeline dates show when the record began; later completion dates stay in details', async t => {
  const f = setup(t, { view: 'history', items: [task('long-job', { createdAt: '2026-09-22T01:00:00Z', finishedAt: '2026-09-25T04:05:00Z', status: 'complete' })] });
  await until(() => f.root.querySelector('[data-ac-item]'));
  assert.equal(f.root.querySelector('.activity-row time').getAttribute('datetime'), '2026-09-22T01:00:00Z');
  f.click('[data-ac-action="select"]'); await until(() => f.root.querySelector('.activity-facts'));
  assert.ok(f.root.querySelector('.activity-facts').textContent.includes('Finished'));
});

test('supported controls submit the exact local operation once and update the task status', async t => {
  const waiting = deferred();
  const f = setup(t, { items: [task('scan', { controls: [{ action: 'pause', labelEn: 'Pause', labelKo: '일시 정지', method: 'POST', url: '/api/gallery/sources/source-one/pause', body: { reason: 'user' } }] })], onPost: async (call, data) => { await waiting.promise; data.items = [task('scan', { status: 'paused', controls: [] })]; return { ok: true }; } });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="select"]'); await until(() => f.root.querySelector('.activity-facts'));
  f.click('[data-ac-action="control"]'); f.click('[data-ac-action="control"]');
  assert.equal(f.posts().length, 1); assert.equal(f.posts()[0].path, '/api/gallery/sources/source-one/pause');
  assert.equal(f.posts()[0].headers['X-AWIW-Request'], '1'); assert.deepEqual(f.posts()[0].body, { reason: 'user' });
  assert.equal(f.root.querySelector('[data-ac-action="control"]').disabled, true);
  waiting.resolve(); await until(() => f.root.querySelector('.activity-state').textContent === 'Paused');
  assert.equal(f.root.querySelector('[data-ac-action="control"]'), null);
});

test('errors explain what happened; dismiss hides only a terminal task and history remains reachable', async t => {
  const f = setup(t, { items: [task('failed', { status: 'failed', progress: null })], onDetail: () => ({ ...task('failed', { status: 'failed' }), detail: { errors: [{ target: 'large.webp', message: 'Decoder could not read the image header.' }] } }) });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="select"]'); await until(() => f.root.querySelector('.activity-problems'));
  assert.ok(f.root.textContent.includes('large.webp')); assert.ok(f.root.textContent.includes('Decoder could not read the image header.'));
  f.click('[data-ac-action="dismiss"]'); await until(() => !f.root.querySelector('[data-ac-item]'));
  assert.equal(f.posts()[0].path, '/api/activity/failed/dismiss');
  f.click('[data-ac-action="switch-view"]'); assert.deepEqual(f.navigation, ['activity/all']);
});

test('failed actions retain the record, explain the failure and allow another attempt', async t => {
  const f = setup(t, { items: [task('done', { status: 'complete' })], onPost: () => Response.json({ error: { message: 'The local database is busy.' } }, { status: 503 }) });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="dismiss-completed"]'); await until(() => f.root.querySelector('[role="alert"]'));
  assert.ok(f.root.textContent.includes('The local database is busy.')); assert.equal(f.root.querySelectorAll('[data-ac-item]').length, 1);
  assert.equal(f.root.querySelector('[data-ac-action="dismiss-completed"]').disabled, false);
  f.click('[data-ac-action="dismiss-completed"]'); await until(() => f.posts().length === 2);
});

test('switching views and unmounting aborts requests and prevents older results from repainting', async t => {
  const old = deferred();
  const f = setup(t, { onList: call => call.query.get('view') === 'tasks' ? old.promise : result([task('history', { titleEn: 'History only' })]) });
  const oldCall = f.lists()[0];
  f.ui.unmount(); f.root.innerHTML = f.ui.render('history'); f.ui.mount(f.root, 'history');
  await until(() => f.root.textContent.includes('History only'));
  assert.equal(oldCall.signal.aborted, true);
  old.resolve(result([task('stale', { titleEn: 'Stale tasks' })])); await tick(); await tick();
  assert.ok(!f.root.textContent.includes('Stale tasks'));
  f.ui.unmount(); f.root.innerHTML = '<h2>Settings</h2>';
  assert.equal(f.root.onclick, null); assert.equal(f.root.onchange, null); assert.equal(f.root.onsubmit, null);
  assert.equal(f.root.textContent, 'Settings');
});

test('Korean history controls submit category and date filters, with reversed dates blocked locally', async t => {
  const f = setup(t, { language: 'ko', view: 'history' });
  await until(() => f.root.querySelector('[data-ac-item]'));
  for (const text of ['전체 활동', '갤러리 준비', '모든 카테고리', '시작일', '종료일']) assert.ok(f.root.textContent.includes(text), text);
  assert.equal(f.root.querySelectorAll('.activity-count').length, 0, 'History does not repeat current-task counters');
  assert.ok(f.root.querySelector('.activity-tools').textContent.includes('1개 기록'));
  assert.equal(f.root.querySelector('[data-ac-field="status"] option[value="recent"]').textContent, '최근 10분 내 종료');
  f.input('from', '2026-09-01', 'change'); await until(() => f.lists().at(-1).query.get('from') === new Date('2026-09-01T00:00:00').toISOString());
  f.input('to', '2026-09-20', 'change'); await until(() => f.lists().at(-1).query.get('to') === new Date('2026-09-20T23:59:59.999').toISOString());
  const count = f.lists().length; f.input('to', '2026-08-01', 'change');
  assert.equal(f.lists().length, count); assert.ok(f.root.textContent.includes('종료일은 시작일과 같거나 이후여야 합니다.'));
});

test('Activity deep links replace stale filters, select exact records, and generic navigation restores ordinary filters', async t => {
  const item=task('a'.repeat(32),{domain:'comfy',action:'nodes-update',status:'complete'});
  const f=setup(t,{view:'history',items:[item]});
  await until(()=>f.root.querySelector('[data-ac-item]'));
  f.input('q','previous search');f.submit();
  await until(()=>f.lists().at(-1).query.get('q')==='previous search');
  const navigate=params=>{f.ui.unmount();f.root.innerHTML=f.ui.render('history',params);f.ui.mount(f.root,'history',params);};
  navigate(new URLSearchParams({scope:'comfy-updates',id:item.id}));
  await until(()=>f.root.querySelector('.activity-facts'));
  assert.equal(f.lists().at(-1).query.get('scope'),'comfy-updates');
  assert.equal(f.lists().at(-1).query.get('domain'),'comfy');
  assert.equal(f.lists().at(-1).query.get('q'),'');
  assert.equal(f.lists().at(-1).query.get('id'),item.id);
  assert.equal(f.root.querySelector('[data-ac-field="q"]').value,'');
  assert.ok(f.root.querySelector('[data-ac-part="scope"]').textContent.includes('Selected activity record'));
  navigate('scope=model-files&domain=assets');
  await until(()=>f.lists().at(-1).query.get('scope')==='model-files');
  assert.equal(f.lists().at(-1).query.has('id'),false);
  assert.equal(f.root.querySelector('[data-ac-field="domain"]').value,'assets');
  assert.ok(f.root.querySelector('[data-ac-part="scope"]').textContent.includes('Model file history'));
  navigate(new URLSearchParams());
  await until(()=>f.lists().at(-1).query.get('q')==='previous search');
  assert.equal(f.lists().at(-1).query.has('scope'),false);
  assert.equal(f.lists().at(-1).query.get('domain'),'');
  assert.equal(f.root.querySelector('[data-ac-part="scope"]').textContent,'');
});

test('browser Back re-applies the previous Activity link and scoped reset opens all history', async t => {
  const f=setup(t,{view:'history'});
  await until(()=>f.root.querySelector('[data-ac-item]'));
  const renderRoute=()=>{const params=new URLSearchParams(f.dom.window.location.hash.split('?')[1]||'');f.ui.unmount();f.root.innerHTML=f.ui.render('history',params);f.ui.mount(f.root,'history',params);};
  f.dom.window.addEventListener('popstate',renderRoute);
  f.dom.window.history.replaceState({},'', '#activity/all?scope=model-files');renderRoute();
  await until(()=>f.lists().at(-1).query.get('scope')==='model-files');
  f.dom.window.history.pushState({},'', '#activity/all?scope=comfy-runtime');renderRoute();
  await until(()=>f.lists().at(-1).query.get('scope')==='comfy-runtime');
  const popped=new Promise(resolve=>f.dom.window.addEventListener('popstate',resolve,{once:true}));
  f.dom.window.history.back();await popped;
  await until(()=>f.lists().at(-1).query.get('scope')==='model-files');
  assert.equal(f.root.querySelector('[data-ac-field="domain"]').value,'assets');
  f.click('[data-ac-action="clear-scope"]');
  assert.equal(f.navigation.at(-1),'activity/all');
  f.dom.window.history.replaceState({},'', '#activity/all');renderRoute();
  await until(()=>!f.lists().at(-1).query.has('scope'));
  assert.equal(f.lists().at(-1).query.get('domain'),'');
  f.dom.window.removeEventListener('popstate',renderRoute);
});
