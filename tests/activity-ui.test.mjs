import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createActivity } from '../src/activity.js';
import { setLocale } from '../src/i18n.js';
import { workspaceRoute } from '../src/activity-view.js';

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function until(predicate) { for (let i = 0; i < 100 && !predicate(); i++) await tick(); assert.ok(predicate(), 'Expected activity state should arrive'); }
const task = (id, override = {}) => ({
  id, domain: 'assets', action: 'scan', titleEn: 'Prepare gallery', titleKo: '갤러리 준비', target: 'D:/Pictures', status: 'running',
  createdAt: '2026-09-25T04:00:00Z', updatedAt: '2026-09-25T04:02:00Z', startedAt: '2026-09-25T04:00:00Z',
  progress: { completed: 12, total: 40, unit: 'images' }, route: '#assets/gallery', controls: [], ...override,
});
const result = (items, extra = {}) => ({ items, total: items.length, counts: { active: items.filter(item => item.status === 'running').length, attention: items.filter(item => item.status === 'failed').length, recent: items.filter(item => item.status === 'complete').length, history: items.length }, nextCursor: null, ...extra });

test('Director planning activity opens its main workspace while other creative tasks retain their destinations', () => {
  assert.equal(workspaceRoute({ domain: 'prompts', action: 'director-ai' }), '#director/film');
  assert.equal(workspaceRoute({ domain: 'prompts', action: 'music-ai' }), '#composer/music');
  assert.equal(workspaceRoute({ domain: 'prompts', action: 'prompt-saved' }), '#assets/prompts');
});

test('external AI history filters MCP calls and renders authenticated identifiers with self-reported names escaped', async t => {
  for (const language of ['en', 'ko']) await t.test(language, async t => {
    const item = task('mcp-call', { domain: 'mcp', action: 'mcp-call', titleEn: 'External AI · Settings', titleKo: '외부 AI · Settings',
      target: 'Grok web', status: 'complete', route: '#settings/ai-connections' });
    const f = setup(t, { items: [item], view: 'history', language, onDetail: () => ({ ...item, detail: { facts: [
      { labelEn: 'OAuth client ID', labelKo: 'OAuth 클라이언트 ID', value: 'fixture-client' },
      { labelEn: 'Client name (self-reported)', labelKo: '클라이언트가 밝힌 이름', value: '<script>claimed-Claude</script>' },
    ] } }) });
    await until(() => f.root.querySelector('[data-ac-item]'));
    f.click('[data-ac-action="scope"][data-ac-id="mcp-calls"]');
    await until(() => f.lists().some(call => call.query.get('scope') === 'mcp-calls'));
    await until(() => f.root.querySelector('[data-ac-action="select"]'));
    f.click('[data-ac-action="select"]');
    await until(() => f.root.querySelector('.activity-facts'));
    assert.match(f.root.querySelector('.activity-facts').textContent, /fixture-client/);
    assert.match(f.root.querySelector('.activity-facts').textContent, /<script>claimed-Claude<\/script>/);
    assert.equal(f.root.querySelector('.activity-facts script'), null);
    f.click('[data-ac-action="open"]');
    assert.deepEqual(f.navigation, ['settings/ai-connections']);
  });
});

test('Tasks selection closes only selected ended records and keeps running work out of the request', async t => {
  const f=setup(t,{items:[task('running'),task('warning',{status:'partial'}),task('failed',{status:'failed'})],onPost:(call,data)=>{
    assert.equal(call.path,'/api/activity/dismiss-selected');
    assert.deepEqual(call.body,{activityIds:['warning','failed']});
    data.items=data.items.filter(item=>!call.body.activityIds.includes(item.id));
    return {dismissed:2,selectedCount:2,groupedCount:0,dismissedIds:call.body.activityIds,historyRetained:true};
  }});
  await until(()=>f.root.querySelectorAll('[data-ac-item]').length===3);
  f.click('[data-ac-action="toggle-selection"]');
  assert.equal(f.root.querySelector('[data-ac-check="running"]'),null);
  f.click('[data-ac-check="all"]');
  assert.equal(f.root.querySelectorAll('.activity-row-check input:checked').length,2);
  f.click('[data-ac-action="dismiss-selected"]');
  await until(()=>f.root.querySelectorAll('[data-ac-item]').length===1&&f.root.querySelector('[data-ac-action="dismiss-selected"]')?.disabled);
  assert.equal(f.root.querySelector('[data-ac-item]').dataset.acItem,'running');
  assert.match(f.toasts.at(-1),/history is kept/);
});

test('scan warning summary explains grouped history and opens a source-filtered history view', async t => {
  const f=setup(t,{items:[task('warning',{status:'partial',messageEn:'File indexing complete · 1 thumbnail failed',scanHistory:{sourceKind:'gallery',sourceId:'folder & one',earlierWarningCount:24}})]});
  await until(()=>f.root.querySelector('.activity-stage-summary'));
  assert.match(f.root.textContent,/1 thumbnail failed/);
  assert.match(f.root.textContent,/24 earlier warning attempts/);
  f.click('[data-ac-action="select"]');
  f.click('[data-ac-action="scan-history"]');
  const params=new URLSearchParams(f.navigation.at(-1).split('?')[1]);
  assert.equal(params.get('sourceId'),'folder & one');assert.equal(params.get('sourceKind'),'gallery');
});

test('history preserves a folder deep link in list requests and exposes a clear-filter action', async t => {
  const f=setup(t,{view:'history',params:'sourceKind=gallery&sourceId=folder-one'});
  await until(()=>f.lists().length>0);
  assert.equal(f.lists()[0].query.get('sourceId'),'folder-one');
  assert.equal(f.lists()[0].query.get('sourceKind'),'gallery');
  assert.match(f.root.querySelector('[data-ac-part="scope"]').textContent,/Scan history for this folder/);
});

test('choosing the current category also clears a folder-specific history deep link', async t => {
  const f=setup(t,{view:'history',params:'domain=assets&sourceKind=gallery&sourceId=folder-one'});
  await until(()=>f.lists().length>0);
  f.click('[data-ac-action="category"][data-ac-id="assets"]');
  await until(()=>f.lists().length>1);
  assert.equal(f.lists().at(-1).query.get('domain'),'assets');
  assert.equal(f.lists().at(-1).query.get('sourceId'),null);
  assert.equal(f.lists().at(-1).query.get('sourceKind'),null);
});

test('Tasks shows sanitized download engines and resumes through the existing retry control in both languages', async t => {
  for (const language of ['en', 'ko']) await t.test(language, async t => {
    const retry = { action: 'retry', labelEn: 'Retry', labelKo: '다시 시도', method: 'POST', url: '/api/civitai/jobs/job-resume/retry' };
    const items = [
      task('resume', { domain: 'civitai', action: 'download', status: 'canceled', resumeAvailable: true, transfer: { engine: 'aria2', version: 'private-version', executable: 'private-executable', providerUrl: 'private-provider-url' }, controls: [retry] }),
      task('active', { domain: 'comfy', action: 'model-download', transfer: { engine: 'aria2', resumed: true } }),
      task('restart', { domain: 'comfy', action: 'model-download', status: 'failed', resumeAvailable: false, transfer: { engine: 'builtin' }, controls: [{ ...retry, url: '/api/comfy/model-hub/jobs/job-restart/retry' }] }),
      task('unknown', { domain: 'civitai', action: 'download', transfer: { engine: '<img src=x onerror=alert(1)>' } }),
    ];
    const f = setup(t, { items, language });
    await until(() => f.root.querySelectorAll('[data-ac-item]').length === 4);
    assert.match(f.root.textContent, language === 'ko' ? /기본 다운로더/ : /Built-in downloader/);
    assert.match(f.root.textContent, language === 'ko' ? /이어받기 가능/ : /Resume available/);
    assert.match(f.root.textContent, language === 'ko' ? /저장된 부분 이어받는 중/ : /Resuming saved data/);
    assert.equal(f.root.querySelector('img:not(.icon),[onerror]'), null); assert.doesNotMatch(f.root.textContent, /private-version|private-executable|private-provider-url|<img/);
    f.click('[data-ac-action="select"][data-ac-id="restart"]'); await until(() => f.root.querySelector('.activity-facts'));
    const restart = f.root.querySelector('[data-ac-control="retry"]');
    assert.equal(restart.textContent, language === 'ko' ? '다시 시도' : 'Retry');
    assert.match(restart.title, language === 'ko' ? /미완료 파일은 처음부터 다시 받아요/ : /Retry restarts incomplete files/);
    f.click('[data-ac-action="select"][data-ac-id="resume"]'); await until(() => f.root.querySelector('[data-ac-detail="resume"] .activity-facts'));
    const resume = f.root.querySelector('[data-ac-control="retry"]');
    assert.equal(resume.textContent, language === 'ko' ? '이어받기' : 'Resume download');
    assert.match(resume.title, language === 'ko' ? /배포 정보를 확인/ : /checks the source/);
    resume.click(); await until(() => f.posts().length === 1);
    assert.equal(f.posts()[0].path, '/api/activity/resume/control'); assert.deepEqual(f.posts()[0].body, { action: 'retry' });
  });
});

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

test('writing activity opens Composer or Experimental destinations from its action', async t => {
  const destinations = { ai: 'composer/prompt', 'music-ai': 'composer/music', 'radio-ai': 'director/radio', 'prompt-saved': 'assets/prompts', 'prompt-updated': 'assets/prompts', 'prompt-removed': 'assets/prompts' };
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

test('saved Radio execution destinations open Experimental without rewriting old activity records', () => {
  const item = {domain:'comfy',action:'execution',route:'#composer/radio?work=retained'};
  assert.equal(workspaceRoute(item),'#director/radio?work=retained');
  assert.equal(item.route,'#composer/radio?work=retained');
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
      assert.equal(f.root.querySelector('[data-ac-action="scope"][aria-current="page"]').dataset.acId, scope);
      assert.ok(f.root.querySelector('[data-ac-part="summary"]').textContent.includes(label));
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

test('background polling preserves footer controls and focus in Tasks and Activity', async t => {
  for (const view of ['tasks', 'history']) await t.test(view, async t => {
    const response = deferred(); let reads = 0;
    const items = [task('warning', { status: 'failed', progress: null })];
    const f = setup(t, { view, fakeClock: true, items, onList: () => ++reads === 2 ? response.promise : result(items) });
    await until(() => f.root.querySelector('[data-ac-item]') && !f.root.querySelector('[data-ac-action="refresh"]').disabled);
    if (view === 'tasks') { f.click('[data-ac-action="toggle-selection"]'); f.click('[data-ac-check="all"]'); }
    const tools = f.root.querySelector('[data-ac-part="tools"]');
    const refresh = tools.querySelector('[data-ac-action="refresh"]');
    const focused = tools.querySelector('[data-ac-check="all"]') || refresh;
    const rowCheck = f.root.querySelector('[data-ac-check="warning"]');
    const markup = tools.innerHTML; focused.focus();
    const assertStable = () => {
      assert.equal(tools.innerHTML, markup);
      assert.equal(tools.querySelector('[data-ac-action="refresh"]'), refresh);
      assert.equal(refresh.textContent, 'Refresh'); assert.equal(refresh.disabled, false);
      assert.equal(f.dom.window.document.activeElement, focused);
      assert.equal(focused.isConnected, true);
      if (rowCheck) {
        assert.equal(tools.querySelector('[data-ac-check="all"]'), focused);
        assert.equal(focused.checked, true);
        assert.equal(f.root.querySelector('[data-ac-check="warning"]'), rowCheck);
        assert.equal(rowCheck.checked, true);
      }
    };
    t.mock.timers.tick(view === 'tasks' ? 2500 : 10000); await until(() => reads === 2);
    assertStable();
    response.resolve(result(items)); await tick(); await tick();
    assertStable();
  });
});

test('background polling keeps an empty result stable while manual Refresh still reports its request', async t => {
  for (const view of ['tasks', 'history']) await t.test(view, async t => {
    const poll = deferred(), manual = deferred(); let reads = 0;
    const f = setup(t, { view, fakeClock: true, items: [], onList: () => ++reads === 2 ? poll.promise : reads === 3 ? manual.promise : result([]) });
    await until(() => f.root.querySelector('.activity-empty') && !f.root.querySelector('[data-ac-action="refresh"]').disabled);
    const empty = f.root.querySelector('.activity-empty'), message = empty.textContent;
    const refresh = f.root.querySelector('[data-ac-action="refresh"]');
    t.mock.timers.tick(view === 'tasks' ? 2500 : 10000); await until(() => reads === 2);
    assert.equal(f.root.querySelector('.activity-empty'), empty);
    assert.equal(empty.textContent, message);
    assert.equal(f.root.querySelector('[data-ac-action="refresh"]'), refresh);
    poll.resolve(result([])); await tick(); await tick();
    assert.equal(f.root.querySelector('.activity-empty'), empty);
    assert.equal(f.root.querySelector('[data-ac-action="refresh"]'), refresh);
    f.click('[data-ac-action="refresh"]'); await until(() => reads === 3);
    assert.equal(f.root.querySelector('[data-ac-action="refresh"]').textContent, 'Refreshing…');
    assert.equal(f.root.querySelector('[data-ac-action="refresh"]').disabled, true);
    manual.resolve(result([])); await until(() => !f.root.querySelector('[data-ac-action="refresh"]').disabled);
    assert.equal(f.root.querySelector('[data-ac-action="refresh"]').textContent, 'Refresh');
    assert.equal(f.root.querySelector('.activity-empty').textContent, message);
  });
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
  f.click('[data-ac-action="category"][data-ac-id="comfy"]'); await until(() => f.root.textContent.includes('Comfy update'));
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

test('supported controls submit one stable activity action and update the task status', async t => {
  const waiting = deferred();
  const f = setup(t, { items: [task('scan', { controls: [{ action: 'pause', labelEn: 'Pause', labelKo: '일시 정지', method: 'POST', url: '/api/gallery/sources/source-one/pause', body: { reason: 'user' } }] })], onPost: async (call, data) => { await waiting.promise; data.items = [task('scan', { status: 'paused', controls: [] })]; return { ok: true }; } });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="select"]'); await until(() => f.root.querySelector('.activity-facts'));
  f.click('[data-ac-action="control"]'); f.click('[data-ac-action="control"]');
  assert.equal(f.posts().length, 1); assert.equal(f.posts()[0].path, '/api/activity/scan/control');
  assert.equal(f.posts()[0].headers['X-AWIW-Request'], '1'); assert.deepEqual(f.posts()[0].body, { action: 'pause' });
  assert.equal(f.root.querySelector('[data-ac-action="control"]').disabled, true);
  waiting.resolve(); await until(() => f.root.querySelector('.activity-state').textContent === 'Paused');
  assert.equal(f.root.querySelector('[data-ac-action="control"]'), null);
});

test('each record keeps its log disclosure and detail scroll after selecting another record', async t => {
  const f = setup(t, { items: [task('first'), task('second')] });
  await until(() => f.root.querySelectorAll('[data-ac-item]').length === 2);
  f.click('[data-ac-action="select"][data-ac-id="first"]'); await until(() => f.root.querySelector('.activity-facts'));
  f.root.querySelector('[data-ac-log]').open = true; f.root.querySelector('[data-ac-detail]').scrollTop = 90;
  f.click('[data-ac-action="select"][data-ac-id="second"]'); await until(() => f.root.querySelector('[data-ac-detail="second"] .activity-facts'));
  assert.equal(f.root.querySelector('[data-ac-log]').open, false);
  f.root.querySelector('[data-ac-detail]').scrollTop = 20;
  f.click('[data-ac-action="select"][data-ac-id="first"]');
  assert.equal(f.root.querySelector('[data-ac-log]').open, true);
  assert.equal(f.root.querySelector('[data-ac-detail]').scrollTop, 90);
  f.root.querySelector('[data-ac-log]').open = false;
  f.click('[data-ac-action="select"][data-ac-id="second"]');
  assert.equal(f.root.querySelector('[data-ac-log]').open, false);
  assert.equal(f.root.querySelector('[data-ac-detail]').scrollTop, 20);
  f.click('[data-ac-action="select"][data-ac-id="first"]');
  assert.equal(f.root.querySelector('[data-ac-log]').open, false, 'Closing a log is retained as well');
});

test('a detail failure waits for explicit retry or a changed record instead of repeating on every poll', async t => {
  let attempts = 0;
  const f = setup(t, { fakeClock: true, onDetail: () => { if (++attempts === 1) throw new Error('Log unavailable'); return { detail: { facts: [], log: 'Recovered log' } }; } });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="select"]'); await until(() => f.root.textContent.includes('Log unavailable'));
  t.mock.timers.tick(2500); await until(() => f.lists().length === 2 && !f.root.querySelector('[data-ac-action="refresh"]').disabled);
  assert.equal(attempts, 1); assert.ok(f.root.textContent.includes('Log unavailable'));
  f.click('[data-ac-action="read"]'); await until(() => f.root.textContent.includes('Recovered log'));
  assert.equal(attempts, 2); assert.doesNotMatch(f.root.textContent, /Log unavailable/);
});

test('changing selection aborts an old detail read and a late response cannot appear under the selected record', async t => {
  const first = deferred();
  const f = setup(t, { items: [task('first'), task('second')], onDetail: call => call.path.endsWith('/first') ? first.promise : { detail: { facts: [], log: 'Second record log' } } });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="select"][data-ac-id="first"]');
  const request = f.calls.find(call => call.path.endsWith('/first'));
  f.click('[data-ac-action="select"][data-ac-id="second"]'); await until(() => f.root.textContent.includes('Second record log'));
  assert.equal(request.signal.aborted, true);
  first.resolve({ detail: { facts: [], log: 'Old record log' } }); await tick(); await tick();
  assert.doesNotMatch(f.root.textContent, /Old record log/);
});

test('hidden Activity pauses polling and returning to it immediately refreshes without overlapping an active read', async t => {
  const second = deferred();
  let reads = 0;
  const f = setup(t, { fakeClock: true, onList: () => ++reads === 2 ? second.promise : result([task('visible')]) });
  let visibility = 'visible'; const doc = f.dom.window.document;
  Object.defineProperty(doc, 'visibilityState', { configurable: true, get: () => visibility });
  await until(() => f.root.querySelector('[data-ac-item]'));
  visibility = 'hidden'; doc.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  t.mock.timers.tick(30000); await tick(); assert.equal(reads, 1);
  visibility = 'visible'; doc.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  await until(() => reads === 2);
  visibility = 'hidden'; doc.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  visibility = 'visible'; doc.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  assert.equal(reads, 2, 'Visibility changes must not overlap the delayed refresh');
  second.resolve(result([task('refreshed')])); await until(() => f.root.querySelector('[data-ac-item="refreshed"]'));
  t.mock.timers.tick(2500); await until(() => reads === 3);
});

test('list failures back off, retain known rows, and recover through explicit refresh', async t => {
  let fail = false;
  const f = setup(t, { fakeClock: true, onList: () => { if (fail) throw new Error('History database busy'); return result([task('known')]); } });
  await until(() => f.root.querySelector('[data-ac-item]')); fail = true;
  const refresh = f.root.querySelector('[data-ac-action="refresh"]');
  t.mock.timers.tick(2500); await until(() => f.root.textContent.includes('History database busy'));
  assert.ok(f.root.querySelector('[data-ac-item="known"]'));
  assert.equal(f.root.querySelector('[data-ac-action="refresh"]'), refresh, 'A failed background read must not replace footer controls');
  assert.equal(refresh.disabled, false); assert.equal(refresh.textContent, 'Refresh');
  t.mock.timers.tick(2500); await tick(); assert.equal(f.lists().length, 2, 'A failed read does not retry at the normal fast interval');
  fail = false; f.click('[data-ac-action="refresh"]');
  assert.equal(f.root.querySelector('[data-ac-action="refresh"]').textContent, 'Refreshing…');
  assert.equal(f.root.querySelector('[data-ac-action="refresh"]').disabled, true);
  await until(() => !f.root.textContent.includes('History database busy') && !f.root.querySelector('[data-ac-action="refresh"]').disabled);
  t.mock.timers.tick(2500); await until(() => f.lists().length === 4);
});

test('failed record controls release their pending state and keep the failure visible across successful polling', async t => {
  const controls = [{ action: 'pause', labelEn: 'Pause', method: 'POST', url: '/api/gallery/sources/one/pause' }];
  const f = setup(t, { fakeClock: true, items: [task('one', { controls }), task('two', { controls })], onPost: () => Response.json({ error: { message: 'This source cannot pause yet.' } }, { status: 409 }) });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="select"][data-ac-id="one"]'); await until(() => f.root.querySelector('.activity-facts'));
  f.click('[data-ac-action="control"]'); await until(() => f.root.textContent.includes('This source cannot pause yet.'));
  assert.equal(f.root.querySelector('[data-ac-action="control"]').disabled, false);
  t.mock.timers.tick(2500); await until(() => f.lists().length === 2 && !f.root.querySelector('[data-ac-action="refresh"]').disabled);
  assert.match(f.root.textContent, /This source cannot pause yet/);
  f.click('[data-ac-action="select"][data-ac-id="two"]'); await until(() => f.root.querySelector('[data-ac-detail="two"] .activity-facts'));
  assert.doesNotMatch(f.root.textContent, /This source cannot pause yet/);
  assert.equal(f.root.querySelector('[data-ac-action="control"]').disabled, false);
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
  f.dom.window.document.dispatchEvent(new f.dom.window.Event('visibilitychange')); f.click('[data-ac-action="refresh"]');
  assert.equal(f.lists().length, count, 'Visibility and manual refresh keep reversed dates blocked');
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
  assert.equal(f.root.querySelector('[data-ac-action="scope"][aria-current="page"]').dataset.acId,'model-files');
  assert.ok(f.root.querySelector('[data-ac-part="summary"]').textContent.includes('Model file history'));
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
  assert.equal(f.root.querySelector('[data-ac-action="scope"][aria-current="page"]').dataset.acId,'model-files');
  f.click('[data-ac-action="category"][data-ac-id=""]');
  await until(()=>!f.lists().at(-1).query.has('scope'));
  assert.equal(f.lists().at(-1).query.get('domain'),'');
  f.dom.window.removeEventListener('popstate',renderRoute);
});

test('category tree filters both views while preserving search, status and dates', async t => {
  for (const view of ['tasks', 'history']) await t.test(view, async t => {
    const f = setup(t, { view });
    await until(() => f.root.querySelector('[data-ac-item]'));
    assert.equal(f.root.querySelector('[data-ac-field="domain"]'), null);
    f.input('q', 'model'); f.submit();
    f.input('status', 'attention', 'change');
    if (view === 'history') f.input('from', '2026-09-01', 'change');
    f.input('q', 'unsubmitted text');
    f.click('[data-ac-action="scope"][data-ac-id="comfy-model-downloads"]');
    await until(() => f.lists().at(-1).query.get('scope') === 'comfy-model-downloads' && f.root.querySelector('[data-ac-item]'));
    const selected = f.root.querySelector('[aria-current="page"]');
    assert.equal(selected.dataset.acId, 'comfy-model-downloads');
    assert.equal(f.lists().at(-1).query.get('domain'), 'comfy');
    assert.equal(f.lists().at(-1).query.get('q'), 'model');
    assert.equal(f.lists().at(-1).query.get('status'), 'attention');
    assert.equal(f.root.querySelector('[data-ac-field="q"]').value, 'unsubmitted text');
    if (view === 'history') assert.equal(f.lists().at(-1).query.get('from'), new Date('2026-09-01T00:00:00').toISOString());
    f.click('[data-ac-action="category"][data-ac-id="comfy"]');
    await until(() => !f.lists().at(-1).query.has('scope') && f.root.querySelector('[data-ac-item]'));
    assert.equal(f.lists().at(-1).query.get('domain'), 'comfy');
    f.click('[data-ac-action="category"][data-ac-id=""]');
    await until(() => f.lists().at(-1).query.get('domain') === '' && f.root.querySelector('[data-ac-item]'));
    assert.equal(f.lists().at(-1).query.get('q'), 'model');
    assert.equal(f.lists().at(-1).query.get('status'), 'attention');
  });
});

test('category presentation survives polling and hiding the sidebar preserves result nodes', async t => {
  const f = setup(t, { fakeClock: true });
  await until(() => f.root.querySelector('[data-ac-item]'));
  const queries = f.lists().length;
  f.click('[data-ac-action="toggle-category"][data-ac-id="comfy"]');
  const disclosure = f.root.querySelector('[data-ac-action="toggle-category"][data-ac-id="comfy"]');
  disclosure.focus();
  f.root.querySelector('.asset-navigation-content').scrollTop = 75;
  t.mock.timers.tick(2500); await until(() => f.lists().length > queries); await tick();
  assert.equal(f.root.querySelector('#activity-category-comfy').hidden, true);
  assert.equal(f.dom.window.document.activeElement, disclosure);
  assert.equal(f.root.querySelector('.asset-navigation-content').scrollTop, 75);
  const row = f.root.querySelector('[data-ac-item]'), search = f.root.querySelector('[data-ac-field="q"]');
  const before = f.lists().length;
  f.click('[data-asset-navigation-toggle]:not([hidden])');
  assert.equal(f.root.querySelector('[data-asset-navigation-body]').hidden, true);
  assert.equal(f.root.querySelector('[data-ac-item]'), row);
  assert.equal(f.root.querySelector('[data-ac-field="q"]'), search);
  assert.equal(f.lists().length, before);
  f.ui.unmount(); f.root.innerHTML = f.ui.render('history'); f.ui.mount(f.root, 'history');
  assert.equal(f.root.querySelector('[data-asset-navigation-body]').hidden, true, 'Tasks and Activity share sidebar presentation');
  f.click('[data-asset-navigation-toggle]:not([hidden])');
  assert.equal(f.root.querySelector('[data-asset-navigation-body]').hidden, false, 'A remount leaves one toggle listener');
});

test('the newest category wins over stale requests and selected scope survives ordinary remounts', async t => {
  const waiting = [];
  const f = setup(t, { onList: call => {
    if (!call.query.get('domain')) return result([task('initial')]);
    const request = deferred(); waiting.push({ request, call }); return request.promise;
  } });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="scope"][data-ac-id="model-files"]');
  f.click('[data-ac-action="scope"][data-ac-id="comfy-runtime"]');
  assert.equal(waiting[0].call.signal.aborted, true);
  waiting[1].request.resolve(result([task('new', { domain: 'comfy', titleEn: 'Current session' })]));
  await until(() => f.root.textContent.includes('Current session'));
  waiting[0].request.resolve(result([task('old', { titleEn: 'Stale model operation' })])); await tick(); await tick();
  assert.doesNotMatch(f.root.textContent, /Stale model operation/);
  f.ui.unmount(); f.root.innerHTML = f.ui.render('tasks'); f.ui.mount(f.root, 'tasks');
  assert.equal(f.lists().at(-1).query.get('scope'), 'comfy-runtime');
  assert.equal(f.root.querySelector('[aria-current="page"]').dataset.acId, 'comfy-runtime');
  waiting.at(-1).request.resolve(result([task('new', { domain: 'comfy' })]));
});

test('returning from an explicit activity link restores the previous local subcategory', async t => {
  const f = setup(t, { view: 'history' });
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="scope"][data-ac-id="comfy-runtime"]');
  await until(() => f.lists().at(-1).query.get('scope') === 'comfy-runtime');
  const remount = params => { f.ui.unmount(); f.root.innerHTML = f.ui.render('history', params); f.ui.mount(f.root, 'history', params); };
  remount('scope=model-files');
  await until(() => f.lists().at(-1).query.get('scope') === 'model-files');
  remount(new URLSearchParams());
  await until(() => f.lists().at(-1).query.get('scope') === 'comfy-runtime');
  assert.equal(f.lists().at(-1).query.get('domain'), 'comfy');
  assert.equal(f.root.querySelector('[aria-current="page"]').dataset.acId, 'comfy-runtime');
});

test('choosing a category leaves a record deep link and remounts the selected category', async t => {
  const f = setup(t, { view: 'history', params: 'scope=model-files&id=private-uuid' });
  f.dom.window.history.replaceState({}, '', '#activity/all?scope=model-files&id=private-uuid');
  await until(() => f.root.querySelector('[data-ac-item]'));
  f.click('[data-ac-action="scope"][data-ac-id="comfy-runtime"]');
  await until(() => f.lists().at(-1).query.get('scope') === 'comfy-runtime');
  assert.equal(f.dom.window.location.hash, '#activity/all');
  assert.equal(f.lists().at(-1).query.has('id'), false);
  assert.equal(f.root.querySelector('[data-ac-part="scope"]').textContent, '');
  const params = new URLSearchParams(f.dom.window.location.hash.split('?')[1] || '');
  f.ui.unmount(); f.root.innerHTML = f.ui.render('history', params); f.ui.mount(f.root, 'history', params);
  await until(() => f.lists().at(-1).query.get('scope') === 'comfy-runtime');
  assert.equal(f.root.querySelector('[aria-current="page"]').dataset.acId, 'comfy-runtime');
});
