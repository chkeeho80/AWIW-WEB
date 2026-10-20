import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createUtilities } from '../src/utilities.js';
import { setLocale } from '../src/i18n.js';

const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function until(predicate) { for (let i = 0; i < 100 && !predicate(); i++) await tick(); assert.ok(predicate(), 'Expected connection settings state should arrive'); }
function setup(t, handler) {
  const keys = ['fetch', 'window', 'document', 'CustomEvent'], originals = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const dom = new JSDOM('<!doctype html><html><body><main></main></body></html>', { url: 'http://127.0.0.1/' });
  for (const key of keys.filter(key => key !== 'fetch')) Object.defineProperty(globalThis, key, { configurable: true, value: key === 'window' ? dom.window : dom.window[key] });
  setLocale('en');
  const calls = [], notifications = [], root = dom.window.document.querySelector('main');
  globalThis.fetch = async (url, options = {}) => {
    const call = { url: String(url), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined, signal: options.signal };
    calls.push(call); return handler(call);
  };
  const e = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
  const ui = createUtilities({ escapeHtml: e,toast:(message,options)=>notifications.push({message,...options}) });
  const mount = (leaf = 'civitai') => { root.innerHTML = ui.render('settings', leaf); ui.mount(root, 'settings', leaf); };
  const click = action => { const button = root.querySelector(`[data-u-action="${action}"]`); assert.ok(button); button.click(); };
  const key = value => { const input = root.querySelector('#u-api-key'); input.value = value; input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  const media = value => { const input = root.querySelector('#u-media'); input.checked = value; input.dispatchEvent(new dom.window.Event('change', { bubbles: true })); };
  t.after(() => { ui.unmount(); setLocale('en'); dom.window.close(); for (const [key, descriptor] of originals) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; });
  mount();
  return { calls, root, ui, mount, click, key, media, notifications, posts: () => calls.filter(call => call.method === 'POST') };
}

test('initial connection read failure keeps writes disabled until retry establishes the saved settings', async t => {
  let reads = 0;
  const f = setup(t, call => { assert.equal(call.method, 'GET'); return ++reads === 1 ? Response.json({ error: { message: 'Settings database unavailable' } }, { status: 503 }) : Response.json({ configured: true, source: 'local', mediaEnabled: false }); });
  assert.equal(f.root.querySelector('[data-u-action="save-key"]').disabled, true);
  await until(() => f.root.textContent.includes('Settings database unavailable'));
  assert.equal(f.root.querySelector('#u-media').disabled, true);
  assert.doesNotMatch(f.root.textContent, /No API key/);
  f.click('save-key'); f.media(true); assert.equal(f.posts().length, 0);
  f.click('reload'); await until(() => f.root.textContent.includes('API key saved'));
  assert.equal(f.root.querySelector('#u-media').checked, false);
  assert.equal(f.root.querySelector('[data-u-action="save-key"]').disabled, false);
  assert.doesNotMatch(f.root.textContent, /Settings database unavailable/);
  assert.deepEqual(f.notifications, [], 'Initial loading and read retries use their inline state');
});

test('visit domain uses the shared setting, saves only that preference and preserves an entered replacement key', async t => {
  const wait = deferred();
  const f = setup(t, call => call.method === 'GET'
    ? Response.json({ configured: true, source: 'local', mediaEnabled: false, preferredDomain: 'civitai.com' }) : wait.promise);
  await until(() => !f.root.querySelector('#u-civitai-domain').disabled);
  f.key('unsaved-replacement');
  const events = [];
  document.addEventListener('awiw:civitai-settings-changed', event => events.push(event.detail));
  const select = f.root.querySelector('#u-civitai-domain'); select.value = 'civitai.red';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.deepEqual(f.posts().map(call => call.body), [{ preferredDomain: 'civitai.red' }]);
  assert.equal(f.root.querySelector('#u-civitai-domain').disabled, true);
  wait.resolve(Response.json({ configured: true, source: 'local', mediaEnabled: false, preferredDomain: 'civitai.red' }));
  await until(() => !f.root.querySelector('#u-civitai-domain').disabled);
  assert.equal(f.root.querySelector('#u-civitai-domain').value, 'civitai.red');
  assert.equal(f.root.querySelector('#u-media').checked, false);
  assert.equal(f.root.querySelector('#u-api-key').value, 'unsaved-replacement');
  assert.deepEqual(events, [{ preferredDomain: 'civitai.red' }]);
  assert.equal(f.notifications.at(-1).message, 'Civitai website preference saved.');
});

test('a rejected domain change restores the saved domain without notifying link consumers', async t => {
  const f = setup(t, call => call.method === 'GET'
    ? Response.json({ configured: false, preferredDomain: 'civitai.red' })
    : Response.json({ error: { message: 'Preference store is unavailable' } }, { status: 503 }));
  await until(() => !f.root.querySelector('#u-civitai-domain').disabled);
  const events = [];
  document.addEventListener('awiw:civitai-settings-changed', event => events.push(event.detail));
  const select = f.root.querySelector('#u-civitai-domain'); select.value = 'civitai.com';
  select.dispatchEvent(new window.Event('change', { bubbles: true }));
  await until(() => f.root.textContent.includes('Preference store is unavailable'));
  assert.equal(f.root.querySelector('#u-civitai-domain').value, 'civitai.red');
  assert.deepEqual(events, []);
});

test('an old connection read is aborted and cannot overwrite another mount or General settings', async t => {
  const old = deferred(); let reads = 0;
  const f = setup(t, () => ++reads === 1 ? old.promise : Response.json({ configured: true, mediaEnabled: false }));
  f.mount(); await until(() => f.root.textContent.includes('API key saved'));
  assert.equal(f.calls[0].signal.aborted, true);
  old.resolve(Response.json({ configured: false, mediaEnabled: true })); await tick(); await tick();
  assert.match(f.root.textContent, /API key saved/); assert.equal(f.root.querySelector('#u-media').checked, false);
  f.mount('general'); assert.ok(f.root.querySelector('#language-select')); assert.ok(f.root.querySelector('#reduce-motion'));
  assert.equal(f.calls.filter(call => call.url === '/api/settings/civitai').length, 2, 'General settings does not read Civitai preferences');
  assert.equal(f.calls.filter(call => call.url === '/api/app/runtime').length, 1, 'General settings reads its local server status');
});

test('a delayed preview write prevents concurrent key changes and failure restores the checkbox while preserving entered key input', async t => {
  const wait = deferred(); let writes = 0;
  const f = setup(t, call => call.method === 'GET' ? Response.json({ configured: true, mediaEnabled: false }) : ++writes === 1 ? wait.promise : Response.json({ configured: true, mediaEnabled: true }));
  await until(() => !f.root.querySelector('#u-api-key').disabled);
  f.key('replacement-key'); f.media(true);
  assert.deepEqual(f.notifications, [], 'A pending preference write is not a success');
  assert.equal(f.root.querySelector('[data-u-action="save-key"]').disabled, true);
  f.click('save-key'); f.click('check'); f.media(false); assert.equal(f.posts().length, 1);
  wait.resolve(Response.json({ error: { message: 'Preview preference could not be stored' } }, { status: 503 }));
  await until(() => f.root.textContent.includes('Preview preference could not be stored'));
  assert.equal(f.root.querySelector('#u-media').checked, false);
  assert.equal(f.root.querySelector('#u-api-key').value, 'replacement-key');
  assert.deepEqual(f.notifications, [{message:'Preview preference could not be stored',kind:'error'}]);
  assert.doesNotMatch(f.root.innerHTML, /replacement-key/, 'Key drafts are not serialized into page markup');
  f.media(true); await until(() => f.posts().length === 2 && !f.root.querySelector('#u-media').disabled);
  assert.equal(f.root.querySelector('#u-media').checked, true); assert.equal(f.root.querySelector('#u-api-key').value, 'replacement-key');
  assert.deepEqual(f.notifications.map(item=>item.kind), ['error','success']);
  assert.equal(f.notifications.at(-1).message, 'Preview preference saved.');
});

test('failed key saves remain retryable and successful response clears the draft without a second settings read', async t => {
  let writes = 0;
  const f = setup(t, call => call.method === 'GET' ? Response.json({ configured: false, mediaEnabled: true }) : ++writes === 1 ? Response.json({ error: { message: 'Credential store is busy' } }, { status: 503 }) : Response.json({ configured: true, source: 'local', mediaEnabled: true, lastCheck: null }));
  await until(() => !f.root.querySelector('#u-api-key').disabled);
  f.key('new-key'); f.click('save-key'); await until(() => f.root.textContent.includes('Credential store is busy'));
  assert.equal(f.root.querySelector('#u-api-key').value, 'new-key'); assert.equal(f.root.querySelector('[data-u-action="save-key"]').disabled, false);
  f.click('save-key'); await until(() => f.root.textContent.includes('API key saved'));
  assert.deepEqual(f.posts().map(call => call.body), [{ apiKey: 'new-key' }, { apiKey: 'new-key' }]);
  assert.equal(f.root.querySelector('#u-api-key').value, ''); assert.equal(f.calls.filter(call => call.method === 'GET').length, 1);
  assert.deepEqual(f.notifications, [{message:'Credential store is busy',kind:'error'},{message:'API key saved.',kind:'success'}]);
  assert.doesNotMatch(JSON.stringify(f.notifications), /new-key/);
});

test('a committed key save refreshes stored settings, clears the accepted key, and retains its view-refresh warning', async t => {
  let reads = 0;
  const warning = 'The settings were saved, but related views could not be refreshed.';
  const f = setup(t, call => call.method === 'GET' ? Response.json({ configured: ++reads > 1, mediaEnabled: true }) : Response.json({ error: { message: warning, committed: true } }, { status: 503 }));
  await until(() => !f.root.querySelector('#u-api-key').disabled);
  f.key('accepted-key'); f.click('save-key'); await until(() => reads === 2 && !f.root.querySelector('#u-api-key').disabled);
  assert.match(f.root.textContent, /API key saved/); assert.ok(f.root.textContent.includes(warning));
  assert.equal(f.root.querySelector('#u-api-key').value, ''); assert.equal(f.posts().length, 1);
  assert.deepEqual(f.notifications, [{message:warning,kind:'error'}], 'An accepted write with a refresh warning never claims complete success');
});

test('a connection check uses its response while preserving an unsaved replacement key', async t => {
  const f = setup(t, call => call.method === 'GET' ? Response.json({ configured: true, mediaEnabled: true }) : Response.json({ status: 'reachable', at: '2026-10-01T01:00:00Z', note: 'Catalog responded' }));
  await until(() => !f.root.querySelector('#u-api-key').disabled);
  f.key('draft-key'); f.click('check'); await until(() => f.root.textContent.includes('Catalog responded'));
  assert.equal(f.posts()[0].url, '/api/settings/civitai/check'); assert.deepEqual(f.posts()[0].body, {});
  assert.equal(f.root.querySelector('#u-api-key').value, 'draft-key'); assert.equal(f.calls.filter(call => call.method === 'GET').length, 1);
  assert.deepEqual(f.notifications, [{message:'Civitai connection verified.',kind:'success'}]);
});

test('blank key validation reports an error without sending a settings write', async t => {
  const f=setup(t,()=>Response.json({configured:false,mediaEnabled:true}));
  await until(()=>!f.root.querySelector('#u-api-key').disabled);
  f.key('   ');f.click('save-key');
  assert.equal(f.posts().length,0);assert.match(f.root.textContent,/Enter a key first/);
  assert.deepEqual(f.notifications,[{message:'Enter a key first.',kind:'error'}]);
});

test('key removal reports successful storage only after its response', async t => {
  const pending=deferred();
  const f=setup(t,call=>call.method==='GET'?Response.json({configured:true,source:'local',mediaEnabled:true}):pending.promise);
  await until(()=>!f.root.querySelector('#u-api-key').disabled);
  f.click('remove-key');assert.deepEqual(f.notifications,[]);assert.deepEqual(f.posts()[0].body,{apiKey:''});
  pending.resolve(Response.json({configured:false,mediaEnabled:true}));await until(()=>f.root.textContent.includes('No API key'));
  assert.deepEqual(f.notifications,[{message:'Saved API key removed.',kind:'success'}]);
});

test('a completed connection check carrying an error reports its reason rather than success', async t => {
  const f=setup(t,call=>call.method==='GET'?Response.json({configured:true,mediaEnabled:true}):Response.json({status:'error',error:'Catalog access denied',at:'2026-10-04T01:00:00Z'}));
  await until(()=>!f.root.querySelector('#u-api-key').disabled);
  f.key('kept-draft-key');f.click('check');await until(()=>f.root.textContent.includes('Catalog access denied'));
  assert.deepEqual(f.notifications,[{message:'Catalog access denied',kind:'error'}]);
  assert.equal(f.root.querySelector('#u-api-key').value,'kept-draft-key');assert.equal(f.posts().length,1);
});

test('late key-save success and failure after unmount cannot announce stale completion', async t => {
  for (const success of [true,false]) await t.test(success?'successful write':'failed write',async t=>{
    const pending=deferred();
    const f=setup(t,call=>call.method==='GET'?Response.json({configured:false,mediaEnabled:true}):pending.promise);
    await until(()=>!f.root.querySelector('#u-api-key').disabled);
    f.key('private-draft-key');f.click('save-key');await until(()=>f.posts().length===1);f.ui.unmount();
    assert.equal(f.posts()[0].signal.aborted,true);
    pending.resolve(success?Response.json({configured:true,mediaEnabled:true}):Response.json({error:{message:'Stale save failure'}},{status:503}));await tick();await tick();
    assert.deepEqual(f.notifications,[]);
  });
});

test('leaving during committed-save recovery cannot announce the old warning after its read completes', async t => {
  const recovery=deferred();let reads=0;
  const f=setup(t,call=>call.method==='GET'?(++reads===1?Response.json({configured:false,mediaEnabled:true}):recovery.promise):Response.json({error:{message:'Saved, but refresh failed',committed:true}},{status:503}));
  await until(()=>!f.root.querySelector('#u-api-key').disabled);
  f.key('accepted-private-key');f.click('save-key');await until(()=>reads===2);
  assert.deepEqual(f.notifications,[]);f.ui.unmount();assert.equal(f.calls.at(-1).signal.aborted,true);
  recovery.resolve(Response.json({configured:true,mediaEnabled:true}));await tick();await tick();
  assert.deepEqual(f.notifications,[]);
});

test('preview updates keep the independently scrolled connection regions and narrow layout position', async t => {
  const update = deferred();
  const f = setup(t, call => call.method === 'GET' ? Response.json({ configured: true, mediaEnabled: false }) : update.promise);
  await until(() => !f.root.querySelector('#u-media').disabled);
  const positions = { connections: 230, key: 91, status: 147 };
  const scrollPosition = name => f.root.querySelector(`[data-u-scroll="${name}"]`);
  for (const [name, value] of Object.entries(positions)) scrollPosition(name).scrollTop = value;
  f.key('unsaved-replacement'); f.media(true);
  for (const [name, value] of Object.entries(positions)) assert.equal(scrollPosition(name).scrollTop, value, `Keep ${name} position during the write`);
  update.resolve(Response.json({ configured: true, mediaEnabled: true }));
  await until(() => !f.root.querySelector('#u-media').disabled);
  for (const [name, value] of Object.entries(positions)) assert.equal(scrollPosition(name).scrollTop, value, `Keep ${name} position after the write`);
  assert.equal(f.root.querySelector('#u-api-key').value, 'unsaved-replacement');
  assert.deepEqual(f.posts().map(call => call.body), [{ mediaEnabled: true }]);
});
