import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createServerControls } from '../src/server-controls.js';
import { setLocale } from '../src/i18n.js';

const runtime = patch => ({ instanceId: 'first', managed: true, canRestart: true, canStop: true, state: 'running', activeTasks: [], shutdownEffects: { ownedComfy: [{ name: 'Image studio' }], externalComfyCount: 1 }, ...patch });
const accepted = action => Response.json({ accepted: true, action, instanceId: 'first' }, { status: 202 });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function until(predicate) { for (let i = 0; i < 80 && !predicate(); i++) await tick(); assert.ok(predicate(), 'The expected server state should arrive.'); }
function fixture(t, handler, options = {}) {
  setLocale('en');
  const dom = new JSDOM('<!doctype html><html><body><input id="draft" value="unsaved work"><main></main></body></html>', { url: 'http://127.0.0.1:4173/' });
  const root = dom.window.document.querySelector('main'), calls = [], restarted = [];
  const ui = createServerControls({ pollIntervalMs: 100, pollTimeoutMs: 1000, requestTimeoutMs: 800, fetchImpl: (url, init = {}) => {
    const call = { url, method: init.method || 'GET', body: init.body && JSON.parse(init.body), headers: init.headers, signal: init.signal, cache: init.cache }; calls.push(call); return handler(call);
  }, onRestarted: result => restarted.push(result), ...options });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  root.innerHTML = ui.render(); const mounted = ui.mount(root);
  const find = selector => root.querySelector(selector), button = action => find(`[data-server-action="${action}"]`);
  t.after(() => { ui.unmount(); dom.window.close(); setLocale('en'); });
  return { ui, dom, root, calls, restarted, mounted, find, button, click: action => { assert.ok(button(action)); button(action).click(); }, state: () => find('[data-server-state]')?.dataset.serverState, advance: milliseconds => t.mock.timers.tick(milliseconds), posts: () => calls.filter(call => call.method === 'POST') };
}

test('status loads once without polling or control requests until a user acts', async t => {
  const f = fixture(t, () => Response.json(runtime())); await f.mounted;
  assert.equal(f.state(), 'running'); assert.equal(f.find('[data-server-status]').textContent, 'Running');
  assert.equal(f.button('restart').disabled, false); assert.equal(f.button('review-stop').disabled, false);
  f.advance(60000); await tick(); assert.equal(f.calls.length, 1); assert.equal(f.posts().length, 0); assert.equal(f.calls[0].cache, 'no-store');
  f.click('refresh'); await until(() => f.state() === 'running'); assert.equal(f.calls.length, 2);
});

test('refreshing server status keeps the control region scroll position before and after the read', async t => {
  const refreshed = deferred(); let reads = 0;
  const f = fixture(t, () => ++reads === 1 ? Response.json(runtime()) : refreshed.promise);
  await f.mounted;
  f.find('[data-server-scroll]').scrollTop = 215;
  f.click('refresh');
  assert.equal(f.state(), 'loading'); assert.equal(f.find('[data-server-scroll]').scrollTop, 215);
  refreshed.resolve(Response.json(runtime()));
  await until(() => f.state() === 'running');
  assert.equal(f.find('[data-server-scroll]').scrollTop, 215);
  assert.equal(f.posts().length, 0);
});

test('a directly started server makes restart unavailable while allowing reviewed stop', async t => {
  const f = fixture(t, () => Response.json(runtime({ managed: false, canRestart: false }))); await f.mounted;
  assert.equal(f.button('restart').disabled, true); assert.equal(f.button('review-stop').disabled, false);
  assert.match(f.root.textContent, /background launcher/); f.click('restart'); assert.equal(f.posts().length, 0);
});

test('a stale restart capability cannot enable restart for an unmanaged server', async t => {
  const f = fixture(t, () => Response.json(runtime({ managed: false, canRestart: true }))); await f.mounted;
  assert.equal(f.button('restart').disabled, true); assert.match(f.root.textContent, /background launcher/);
  f.click('restart'); assert.equal(f.posts().length, 0);
});

test('active tasks block both actions and task names render as text', async t => {
  let data = runtime({ activeTasks: [{ name: '<img src=x onerror=bad()>' }, { name: 'Download model' }] });
  const f = fixture(t, () => Response.json(data)); await f.mounted;
  assert.equal(f.button('restart').disabled, true); assert.equal(f.button('review-stop').disabled, true); assert.equal(f.find('img'), null);
  assert.match(f.root.textContent, /Wait for active work/); f.click('restart'); f.click('review-stop'); assert.equal(f.posts().length, 0);
  data = runtime(); f.click('refresh'); await until(() => !f.button('restart').disabled); assert.equal(f.button('review-stop').disabled, false);
});

test('runtime task titles use the current locale and show queue verification reasons safely', async t => {
  const data = runtime({ activeTaskCount: 2, activeTasks: [
    { id: 'queue-unavailable', action: 'comfy-queue-check', status: 'running', titleEn: 'Check the Comfy queue before controlling the server', titleKo: 'Comfy 작업 대기열을 확인한 후 서버를 제어하세요' },
    { id: 'generation', action: 'generate', status: 'running', titleEn: '<img src=x onerror=bad()>', titleKo: '이미지 생성 중' },
  ] });
  const f = fixture(t, () => Response.json(data)); await f.mounted;
  assert.match(f.root.textContent, /Check the Comfy queue before controlling the server/); assert.match(f.root.textContent, /<img src=x onerror=bad\(\)>/);
  assert.equal(f.find('img'), null); assert.doesNotMatch(f.root.textContent, /Active task/);
  setLocale('ko'); f.click('refresh'); await until(() => f.state() === 'running');
  assert.match(f.root.textContent, /Comfy 작업 대기열을 확인한 후 서버를 제어하세요/); assert.match(f.root.textContent, /이미지 생성 중/);
  assert.doesNotMatch(f.root.textContent, /Check the Comfy queue/); assert.equal(f.button('restart').disabled, true);
});

test('the total active-task count blocks controls even if a limited status omits task entries', async t => {
  const f = fixture(t, () => Response.json(runtime({ activeTaskCount: 1, activeTasks: [] }))); await f.mounted;
  assert.equal(f.button('restart').disabled, true); assert.equal(f.button('review-stop').disabled, true); assert.match(f.root.textContent, /Wait for active work/);
});

test('stop review explains owned Comfy effects and cancel or Escape performs no mutation', async t => {
  const f = fixture(t, () => Response.json(runtime())); await f.mounted; f.click('review-stop');
  assert.ok(f.find('[data-server-review]')); assert.equal(f.dom.window.document.activeElement, f.find('[data-server-review]'));
  assert.match(f.root.textContent, /Comfy processes started by AWIW also stop/); assert.match(f.root.textContent, /started separately keep running/); assert.match(f.root.textContent, /Image studio/);
  f.click('cancel-stop'); assert.equal(f.find('[data-server-review]'), null); assert.equal(f.posts().length, 0);
  f.click('review-stop'); f.root.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(f.find('[data-server-review]'), null); assert.equal(f.posts().length, 0); assert.equal(f.dom.window.document.activeElement, f.button('review-stop'));
});

test('restart waits for a different live instance and preserves page drafts', async t => {
  let reads = 0;
  const f = fixture(t, call => call.method === 'POST' ? accepted('restart') : Response.json(runtime({ instanceId: ++reads < 3 ? 'first' : 'second' })));
  await f.mounted; f.click('restart'); await until(() => f.state() === 'restarting');
  assert.equal(f.posts().length, 1); assert.equal(f.posts()[0].url, '/api/app/runtime/restart'); assert.equal(f.posts()[0].headers['X-AWIW-Request'], '1');
  assert.deepEqual(f.posts()[0].body, {}); assert.equal(f.button('restart').disabled, true); f.click('restart'); assert.equal(f.posts().length, 1);
  f.advance(100); await tick(); assert.equal(f.state(), 'restarting'); assert.equal(f.restarted.length, 0);
  f.advance(100); await until(() => f.state() === 'running'); assert.equal(f.restarted[0].instanceId, 'second');
  assert.equal(f.dom.window.document.getElementById('draft').value, 'unsaved work'); assert.equal(f.dom.window.location.href, 'http://127.0.0.1:4173/'); assert.match(f.root.textContent, /Server restarted/);
  const count = f.calls.length; f.advance(60000); await tick(); assert.equal(f.calls.length, count);
});

test('restart tolerates temporary disconnection but never treats the old instance as success', async t => {
  let reads = 0;
  const f = fixture(t, call => {
    if (call.method === 'POST') return accepted('restart');
    if (++reads === 2) throw new TypeError('Failed to fetch');
    return Response.json(runtime());
  });
  await f.mounted; f.click('restart'); await until(() => f.state() === 'restarting');
  f.advance(100); await tick(); assert.equal(f.state(), 'restarting');
  f.advance(100); await tick(); assert.equal(f.state(), 'restarting');
  f.advance(800); await until(() => f.state() === 'restart-timeout');
  assert.equal(f.restarted.length, 0); assert.match(f.root.textContent, /Restart has not been confirmed/); assert.equal(f.button('refresh').disabled, false);
  const count = f.calls.length; f.advance(60000); await tick(); assert.equal(f.calls.length, count);
  f.click('refresh'); await until(() => f.state() === 'running'); assert.equal(f.restarted.length, 0);
});

test('confirmed stop waits for loss of response, then offers manual reconnect without polling', async t => {
  let stopped = false;
  const f = fixture(t, call => {
    if (call.method === 'POST') { stopped = true; return accepted('stop'); }
    if (stopped) throw new TypeError('Failed to fetch');
    return Response.json(runtime());
  });
  await f.mounted; f.click('review-stop'); assert.equal(f.posts().length, 0); f.click('confirm-stop'); await until(() => f.state() === 'stopping');
  assert.equal(f.posts()[0].url, '/api/app/runtime/stop'); assert.equal(f.posts()[0].headers['X-AWIW-Request'], '1');
  f.advance(100); await until(() => f.state() === 'stopped'); assert.match(f.root.textContent, /Run AWIW again to start the server/);
  assert.equal(f.button('restart').disabled, true); const count = f.calls.length; f.advance(60000); await tick(); assert.equal(f.calls.length, count);
  stopped = false; f.click('refresh'); await until(() => f.state() === 'running'); assert.equal(f.button('restart').disabled, false);
});

test('stop is not reported complete while the same server is still responding', async t => {
  const f = fixture(t, call => call.method === 'POST' ? accepted('stop') : Response.json(runtime())); await f.mounted;
  f.click('review-stop'); f.click('confirm-stop'); await until(() => f.state() === 'stopping');
  f.advance(100); await tick(); assert.equal(f.state(), 'stopping'); f.advance(900); await until(() => f.state() === 'stop-timeout');
  assert.match(f.root.textContent, /Stop completion has not been confirmed/); assert.equal(f.button('refresh').disabled, false);
});

test('a task starting before the control request is rejected and its latest status blocks controls', async t => {
  let posted = false;
  const f = fixture(t, call => {
    if (call.method === 'POST') { posted = true; return Response.json({ error: { code: 'runtime_busy', message: 'busy' } }, { status: 409 }); }
    return Response.json(runtime({ activeTasks: posted ? [{ name: 'Generating image' }] : [] }));
  });
  await f.mounted; f.click('restart'); await until(() => f.state() === 'running' && f.root.textContent.includes('Generating image'));
  assert.match(f.root.textContent, /Active work prevents/); assert.equal(f.button('restart').disabled, true); assert.equal(f.button('review-stop').disabled, true);
  assert.equal(f.posts().length, 1); assert.equal(f.calls.length, 3);
});

test('restart-unavailable conflict explains the launcher requirement and refreshes capabilities', async t => {
  let posted = false;
  const f = fixture(t, call => {
    if (call.method === 'POST') { posted = true; return Response.json({ error: { code: 'runtime_restart_unavailable', message: 'Restart is unavailable' } }, { status: 409 }); }
    return Response.json(runtime({ canRestart: !posted }));
  });
  await f.mounted; f.click('restart'); await until(() => f.state() === 'running' && f.button('restart').disabled);
  assert.match(f.find('[role="alert"]').textContent, /background launcher/); assert.doesNotMatch(f.root.textContent, /Active work prevents/);
  assert.equal(f.button('review-stop').disabled, false); assert.equal(f.calls.length, 3);
});

test('stop-unavailable conflict explains this session capability without claiming active work', async t => {
  let posted = false;
  const f = fixture(t, call => {
    if (call.method === 'POST') { posted = true; return Response.json({ error: { code: 'runtime_stop_unavailable', message: 'Control is unavailable' } }, { status: 409 }); }
    return Response.json(runtime({ canStop: !posted, canRestart: !posted }));
  });
  await f.mounted; f.click('review-stop'); f.click('confirm-stop'); await until(() => f.state() === 'running' && f.button('review-stop').disabled);
  assert.match(f.find('[role="alert"]').textContent, /unavailable for this session/); assert.doesNotMatch(f.root.textContent, /Active work prevents/); assert.equal(f.button('restart').disabled, true);
});

test('action-pending conflict shows the actual shutdown state and allows a manual status check', async t => {
  let pending = false;
  const f = fixture(t, call => {
    if (call.method === 'POST') { pending = true; return Response.json({ error: { code: 'runtime_action_pending', message: 'A server action is already in progress.' } }, { status: 409 }); }
    return Response.json(runtime({ state: pending ? 'stopping' : 'running' }));
  });
  await f.mounted; f.click('restart'); await until(() => f.state() === 'stopping');
  assert.equal(f.find('[data-server-status]').textContent, 'Stopping…'); assert.match(f.find('[role="alert"]').textContent, /already in progress/);
  assert.doesNotMatch(f.root.textContent, /Active work prevents/); assert.equal(f.button('refresh').disabled, false); assert.equal(f.button('restart').disabled, true);
  const count = f.calls.length; f.advance(60000); await tick(); assert.equal(f.calls.length, count);
  pending = false; f.click('refresh'); await until(() => f.state() === 'running'); assert.equal(f.button('restart').disabled, false);
});

test('a reported lifecycle failure stops restart polling without reporting success', async t => {
  let posted = false;
  const f = fixture(t, call => {
    if (call.method === 'POST') { posted = true; return accepted('restart'); }
    return Response.json(runtime({ lastError: posted ? 'The server action could not be completed.' : null }));
  });
  await f.mounted; f.click('restart'); await until(() => f.state() === 'restarting'); f.advance(100); await until(() => f.state() === 'running');
  assert.match(f.find('[role="alert"]').textContent, /could not be completed/); assert.equal(f.restarted.length, 0); assert.doesNotMatch(f.root.textContent, /Server restarted/);
  const count = f.calls.length; f.advance(60000); await tick(); assert.equal(f.calls.length, count);
});

test('a manual status read distinguishes a restart already in progress from stopping', async t => {
  const f = fixture(t, () => Response.json(runtime({ state: 'restarting' }))); await f.mounted;
  assert.equal(f.state(), 'restarting'); assert.equal(f.find('[data-server-status]').textContent, 'Restarting…'); assert.equal(f.button('refresh').disabled, false);
  assert.equal(f.button('restart').disabled, true); assert.equal(f.button('review-stop').disabled, true);
});

test('offline or malformed status keeps controls disabled and offers a safe manual retry', async t => {
  let mode = 'offline';
  const f = fixture(t, () => {
    if (mode === 'offline') throw new TypeError('Failed to fetch');
    return Response.json(mode === 'bad' ? { state: 'running' } : runtime());
  }); await f.mounted;
  assert.equal(f.state(), 'offline'); assert.match(f.root.textContent, /local server is not responding/); assert.equal(f.button('restart').disabled, true);
  mode = 'bad'; f.click('refresh'); await until(() => f.state() === 'error'); assert.equal(f.button('restart').disabled, true); assert.match(f.root.textContent, /unreadable status/);
  mode = 'live'; f.click('refresh'); await until(() => f.state() === 'running'); assert.equal(f.button('restart').disabled, false);
});

test('a lost control response is not presumed accepted or automatically submitted again', async t => {
  const f = fixture(t, call => { if (call.method === 'POST') throw new TypeError('Failed to fetch'); return Response.json(runtime()); });
  await f.mounted; f.click('restart'); await until(() => f.state() === 'offline'); assert.match(f.root.textContent, /request could not be confirmed/);
  assert.equal(f.posts().length, 1); f.advance(60000); await tick(); assert.equal(f.calls.length, 2); assert.equal(f.restarted.length, 0);
});

test('a stalled status request times out and allows another manual check', async t => {
  let reads = 0, signal;
  const f = fixture(t, call => {
    signal = call.signal;
    if (++reads > 1) return Response.json(runtime());
    return new Promise((_resolve, reject) => call.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
  });
  f.advance(799); assert.equal(signal.aborted, false); f.advance(1); await f.mounted;
  assert.equal(signal.aborted, true); assert.equal(f.state(), 'offline'); assert.equal(f.button('refresh').disabled, false);
  f.click('refresh'); await until(() => f.state() === 'running'); assert.equal(reads, 2);
});

test('unmount aborts pending reads and ignores their late responses', async t => {
  const pending = deferred(); const f = fixture(t, () => pending.promise); const signal = f.calls[0].signal;
  f.ui.unmount(); const before = f.root.innerHTML; assert.equal(signal.aborted, true); pending.resolve(Response.json(runtime())); await f.mounted;
  assert.equal(f.root.innerHTML, before); assert.equal(f.root.onclick, null); f.advance(60000); await tick(); assert.equal(f.calls.length, 1);
});

test('Korean controls and recovery help are rendered in the current language', async t => {
  setLocale('ko'); const f = fixture(t, () => Response.json(runtime())); setLocale('ko'); await f.mounted;
  assert.equal(f.button('restart').textContent, '서버 재시작'); assert.equal(f.find('[data-server-status]').textContent, '실행 중');
  f.click('review-stop'); assert.match(f.root.textContent, /AWIW에서 실행한 Comfy 프로세스도 함께 중지/);
  assert.equal(f.button('confirm-stop').textContent, '지금 중지');
});
