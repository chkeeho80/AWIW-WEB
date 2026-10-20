import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComfyStatus } from '../src/comfy-status.js';
import { setLocale } from '../src/i18n.js';

const response = data => ({ ok: true, status: 200, json: async () => data });
const health = (environmentId, status = 'online') => ({ environmentId, status, checkedAt: '2026-10-04T04:00:00Z' });
const flush = async () => { for (let index = 0; index < 6; index++) await tick(); };
function fixture(t, { environmentId = 'first', autoDiscover = true, fetchImpl } = {}) {
  setLocale('en');
  const dom = new JSDOM('<!doctype html><aside class="sidebar"><section id="status"></section></aside>', { url: 'http://localhost:4173/', pretendToBeVisual: true });
  const doc = dom.window.document, element = doc.querySelector('#status');
  let hidden = false;
  Object.defineProperty(doc, 'hidden', { configurable: true, get: () => hidden });
  const calls = [], changes = [], state = { health: 'online', items: [{ id: 'first', name: 'Fixture ComfyUI', connection: 'disconnected' }] };
  const fetchStatus = (url, options) => {
    calls.push({ url, options });
    if (fetchImpl) return fetchImpl(url, options, state);
    return Promise.resolve(response(url === '/api/comfy/environments' ? { items: state.items } : health(decodeURIComponent(url.split('/').at(-2)), state.health)));
  };
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let control = createComfyStatus({ element, environmentId, autoDiscover, fetchImpl: fetchStatus, onChange: value => changes.push(value) });
  t.after(() => { control.dispose(); dom.window.close(); setLocale('en'); });
  return { dom, doc, element, calls, changes, state,
    get control() { return control; },
    advance: milliseconds => t.mock.timers.tick(milliseconds),
    visibility(value) { hidden = value; doc.dispatchEvent(new dom.window.Event('visibilitychange')); },
    remount(id = 'first') { control = createComfyStatus({ element, environmentId: id, fetchImpl: fetchStatus }); return control; },
  };
}

test('sidebar status card discovers a registration then probes health, using a connection icon and descriptive Launcher link', async t => {
  const f = fixture(t, { environmentId: '' }); await flush();
  assert.deepEqual(f.calls.map(call => call.url), ['/api/comfy/environments', '/api/comfy/environments/first/health']);
  assert.ok(f.calls.every(call => call.options.method === 'GET' && call.options.cache === 'no-store' && !call.options.body));
  assert.equal(f.control.getEnvironment(), 'first'); assert.equal(f.element.dataset.state, 'online');
  const link = f.element.querySelector('.nav-item');
  assert.equal(link.getAttribute('href'), '#comfy/launcher'); assert.ok(link.querySelector('.nav-name'));
  const icon = link.querySelector('.comfy-status-icon .icon');
  assert.equal(icon.getAttribute('src'), '/public/icons/plug-zap.svg', 'Health has its own connection glyph rather than the Comfy category workflow glyph');
  assert.equal(icon.getAttribute('alt'), '', 'The translated link supplies the accessible name');
  assert.ok(link.querySelector('.comfy-status-signal[aria-hidden=true]'));
  assert.equal(f.element.querySelector('[data-comfy-status-title]').textContent, 'ComfyUI');
  assert.match(link.getAttribute('aria-label'), /Fixture ComfyUI.*Online/);
  assert.equal(link.getAttribute('title'), link.getAttribute('aria-label'), 'Hover describes status and Launcher destination even with the sidebar collapsed');
  assert.equal(f.element.querySelector('[role=status]').textContent, 'Online');
  assert.equal(link.hasAttribute('aria-current'), false, 'Health is a small signal, without a selected-page background');
  assert.equal(f.changes.at(-1).status, 'online');
});

test('no registrations stay neutral and discovery can recover later without a connection mutation', async t => {
  const f = fixture(t, { environmentId: '', fetchImpl: (url, _options, state) => Promise.resolve(response(url === '/api/comfy/environments' ? { items: state.items } : health('first'))) });
  f.state.items.length = 0; await flush();
  assert.equal(f.control.getEnvironment(), ''); assert.equal(f.element.dataset.state, 'unknown');
  assert.equal(f.element.querySelector('[role=status]').textContent, 'No registered environment');
  f.state.items = [{ id: 'first' }]; f.advance(15000); await flush();
  assert.equal(f.control.getEnvironment(), 'first'); assert.equal(f.element.dataset.state, 'online');
  assert.ok(f.calls.every(call => !call.url.includes('/check')));
});

test('a transient environment list error stays neutral and retries discovery instead of showing offline', async t => {
  let attempts = 0;
  const f = fixture(t, { environmentId: '', fetchImpl: (url, _options, state) => {
    if (url === '/api/comfy/environments' && ++attempts === 1) throw new Error('Temporary API interruption');
    return Promise.resolve(response(url === '/api/comfy/environments' ? { items: state.items } : health('first')));
  } });
  await flush(); assert.equal(f.control.getEnvironment(), ''); assert.equal(f.element.dataset.state, 'unknown');
  assert.match(f.element.textContent, /Status unavailable/);
  f.advance(15000); await flush(); assert.equal(f.control.getEnvironment(), 'first'); assert.equal(f.element.dataset.state, 'online');
});

test('shell follows the live runtime on every poll instead of pinning a stopped saved default', async t => {
  const observed = '2026-10-07T04:00:00Z';
  const f = fixture(t, { environmentId: '', fetchImpl: async (_url, _options, state) => { await tick(); return response({items:state.items}); } });
  f.state.items = [
    {id:'old',name:'Stopped built-in',defaultForNewWork:true,runtimeState:'offline',runtimeCheckedAt:observed,currentForNewWork:false},
    {id:'live',name:'Running external',defaultForNewWork:false,runtimeState:'ready',runtimeCheckedAt:observed,currentForNewWork:true},
  ];
  await flush(); assert.equal(f.control.getEnvironment(),'live'); assert.equal(f.element.dataset.state,'online'); assert.match(f.element.querySelector('a').title,/Running external/);
  f.state.items[0] = {...f.state.items[0],runtimeState:'ready',currentForNewWork:true};
  f.state.items[1] = {...f.state.items[1],runtimeState:'offline',currentForNewWork:false,connection:'connected'};
  f.advance(5000); await flush(); assert.equal(f.control.getEnvironment(),'old'); assert.equal(f.element.dataset.state,'online');
  f.state.items[0] = {...f.state.items[0],runtimeState:'offline',currentForNewWork:false,connection:'connected'};
  f.advance(5000); await flush(); assert.equal(f.element.dataset.state,'offline','a stale websocket connection cannot override a fresh offline observation');
  assert.ok(f.calls.every(call=>call.url==='/api/comfy/environments'),'uses the common runtime observation without a second independent endpoint probe');
});

test('a failed runtime refresh clears the shell online signal and later recovers its current target', async t => {
  let fail = false;
  const f = fixture(t, {environmentId:'',fetchImpl:()=>{if(fail)throw new Error('API unavailable');return response({items:[{id:'live',name:'Live',currentForNewWork:true,runtimeState:'ready',runtimeCheckedAt:'2026-10-07T04:00:00Z'}]});}});
  await flush(); assert.equal(f.element.dataset.state,'online'); fail=true; await f.control.refresh(); assert.equal(f.element.dataset.state,'unknown');
  fail=false; await f.control.refresh(); assert.equal(f.element.dataset.state,'online');
});

test('one in-flight health request is shared by explicit refreshes and polling starts only after it finishes', async t => {
  let finish;
  const f = fixture(t, { fetchImpl: () => new Promise(resolve => { finish = resolve; }) });
  const first = f.control.refresh(), second = f.control.refresh();
  assert.equal(first, second); f.advance(5000); assert.equal(f.calls.length, 1);
  finish(response(health('first'))); await first; await flush();
  f.advance(4999); assert.equal(f.calls.length, 1); f.advance(1); assert.equal(f.calls.length, 2);
});

test('changing environment aborts its previous request and rejects its late success or failure', async t => {
  const pending = new Map();
  const f = fixture(t, { fetchImpl: (url, options) => new Promise(resolve => pending.set(url.split('/').at(-2), { resolve, signal: options.signal })) });
  const old = pending.get('first'); const next = f.control.setEnvironment('second', 'Second ComfyUI');
  assert.equal(old.signal.aborted, true);
  pending.get('second').resolve(response(health('second', 'offline'))); await next;
  old.resolve(response(health('first', 'online'))); await flush();
  assert.equal(f.control.getEnvironment(), 'second'); assert.equal(f.element.dataset.state, 'offline');
  assert.match(f.element.querySelector('a').getAttribute('aria-label'), /Second ComfyUI.*Offline/);
  assert.equal(f.element.querySelector('a').title, f.element.querySelector('a').getAttribute('aria-label'));
  assert.equal(f.element.querySelector('[role=status]').textContent, 'Offline');
});

test('visibility pauses and aborts polling, drops stale green evidence and reads again on return', async t => {
  const pending = [];
  const f = fixture(t, { fetchImpl: (_url, options) => new Promise(resolve => pending.push({ resolve, signal: options.signal })) });
  pending[0].resolve(response(health('first'))); await flush(); assert.equal(f.element.dataset.state, 'online');
  const read = f.control.refresh(); f.visibility(true); assert.equal(pending[1].signal.aborted, true);
  assert.equal(f.element.dataset.state, 'unknown'); assert.match(f.element.textContent, /Waiting to refresh/);
  f.advance(60000); assert.equal(f.calls.length, 2);
  f.visibility(false); assert.equal(f.calls.length, 3); pending[2].resolve(response(health('first'))); await flush();
  pending[1].resolve(response(health('first', 'offline'))); await read; await flush();
  assert.equal(f.element.dataset.state, 'online');
});

test('timeouts release an abort-ignoring fetch and late answers cannot overwrite the next health observation', async t => {
  let late, attempts = 0;
  const f = fixture(t, { fetchImpl: () => ++attempts > 1 ? Promise.resolve(response(health('first', 'offline'))) : new Promise(resolve => { late = resolve; }) });
  f.advance(8000); await flush(); assert.equal(f.calls[0].options.signal.aborted, true);
  assert.equal(f.element.dataset.state, 'unknown'); assert.match(f.element.textContent, /Status unavailable/);
  f.advance(15000); await flush(); assert.equal(f.calls.length, 2); assert.equal(f.element.dataset.state, 'offline');
  late(response(health('first'))); await flush(); assert.equal(f.element.dataset.state, 'offline');
});

test('offline checks back off and online recovery returns to the normal interval', async t => {
  const f = fixture(t); await flush(); f.state.health = 'offline'; await f.control.refresh();
  f.advance(14999); assert.equal(f.calls.length, 2); f.advance(1); await flush(); assert.equal(f.calls.length, 3);
  f.advance(29999); assert.equal(f.calls.length, 3); f.advance(1); await flush(); assert.equal(f.calls.length, 4);
  f.state.health = 'online'; f.advance(60000); await flush(); assert.equal(f.calls.length, 5);
  f.advance(5000); await flush(); assert.equal(f.calls.length, 6);
});

test('explicit clearing, disposal and remount never keep a second poller or permit late discovery to pick an environment', async t => {
  let late;
  const f = fixture(t, { environmentId: '', fetchImpl: () => new Promise(resolve => { late = resolve; }) });
  await f.control.setEnvironment(''); assert.equal(f.calls[0].options.signal.aborted, true);
  late(response({ items: [{ id: 'first' }] })); await flush(); f.advance(60000);
  assert.equal(f.control.getEnvironment(), ''); assert.equal(f.calls.length, 1);
  const previous = f.control; f.remount(); assert.equal(f.calls.length, 2); assert.equal(f.calls[0].options.signal.aborted, true);
  previous.dispose(); f.control.dispose(); late(response(health('first'))); await flush(); f.advance(60000);
  assert.equal(f.calls.length, 2); assert.equal(f.element.dataset.state, 'unknown');
});

test('labels translate and malformed or unavailable API replies never produce a green signal', async t => {
  let value = { environmentId: 'wrong', status: 'online', checkedAt: 'invalid' };
  const f = fixture(t, { fetchImpl: async () => response(value) }); await flush();
  assert.equal(f.element.dataset.state, 'unknown');
  value = health('first'); await f.control.refresh();
  setLocale('ko'); f.dom.window.dispatchEvent(new f.dom.window.Event('awiw:languagechange'));
  assert.equal(f.element.querySelector('[role=status]').textContent, '연결됨'); assert.match(f.element.querySelector('a').getAttribute('aria-label'), /런처 열기.*연결됨/);
  value = null; await f.control.refresh(); assert.equal(f.element.dataset.state, 'unknown');
});
