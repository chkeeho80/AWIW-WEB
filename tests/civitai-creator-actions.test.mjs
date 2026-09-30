import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createCreatorFeedPicker, renderCivitaiCreatorActions } from '../src/civitai-creator-actions.js';
import { getLocale, setLocale } from '../src/i18n.js';

const decode = value => String(value ?? '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function settle() { for (let i = 0; i < 10; i++) await tick(); }
const feed = (id, extra = {}) => ({ id, name: `Feed ${id}`, revision: 1, mature: false, rules: { creators: [], resources: [], baseModels: [] }, ...extra });

// Only the native dialog behavior used by the picker is modeled. Requests do
// not automatically honor abort, so stale-response guards are tested as well.
class Dialog {
  isConnected = false; open = false; html = ''; listeners = new Map(); buttons = []; fields = new Map();
  setAttribute() {}
  set innerHTML(value) {
    this.html = value; this.buttons = []; this.fields = new Map();
    for (const match of value.matchAll(/<button\b([^>]*)>/g)) {
      const attributes = match[1], data = new Map();
      for (const item of attributes.matchAll(/\b(data-feed-[a-z-]+)(?:="([^"]*)")?/g)) data.set(item[1], decode(item[2] || ''));
      this.buttons.push({ disabled: /\bdisabled\b/.test(attributes), dataset: { feedAdd: data.get('data-feed-add') }, closest(selector) { return data.has(selector.slice(1, -1)) ? this : null; } });
    }
    for (const match of value.matchAll(/<input\b([^>]*\bname="([^"]+)"[^>]*)>/g)) {
      const field = { name: match[2], value: decode(match[1].match(/\bvalue="([^"]*)"/)?.[1]), disabled: /\bdisabled\b/.test(match[1]), focused: false, focus() { this.focused = true; } };
      this.fields.set(field.name, field);
    }
    this.list = value.includes('class="creator-feed-list"') ? { scrollTop: 0 } : null;
  }
  get innerHTML() { return this.html; }
  querySelector(selector) { return selector === '.creator-feed-list' ? this.list : selector === 'input[name="name"]' ? this.fields.get('name') || null : null; }
  addEventListener(type, listener) { const listeners = this.listeners.get(type) || []; listeners.push(listener); this.listeners.set(type, listeners); }
  fire(type, target = {}) { const event = { target, prevented: false, preventDefault() { this.prevented = true; } }; for (const listener of this.listeners.get(type) || []) listener(event); return event; }
  button(attribute, value) { return this.buttons.find(button => button.closest(`[${attribute}]`) && (value === undefined || button.dataset.feedAdd === value)); }
  click(attribute, value) { const button = this.button(attribute, value); assert.ok(button, `Missing ${attribute} ${value ?? ''}`); if (!button.disabled) this.fire('click', button); return button; }
  input(value) { const field = this.fields.get('name'); assert.ok(field); assert.equal(field.disabled, false); field.value = value; this.fire('input', field); }
  submit() { this.fire('submit', { matches: selector => selector === '[data-feed-create]' }); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  remove() { this.isConnected = false; }
}

function fixture(t, handler) {
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document'), originalFetch = globalThis.fetch, locale = getLocale();
  const dialogs = [], calls = [], saved = [], toasts = [];
  const trigger = { isConnected: true, focusCount: 0, focus() { this.focusCount++; } };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { activeElement: trigger, documentElement: {}, createElement(tag) { assert.equal(tag, 'dialog'); return new Dialog(); }, body: { append(dialog) { dialog.isConnected = true; dialogs.push(dialog); } } } });
  globalThis.fetch = async (url, options) => {
    const call = { path: String(url).replace('/api/civitai/curate/', ''), method: options.method, body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers, signal: options.signal };
    calls.push(call); const data = await handler(call);
    return data instanceof Response ? data : Response.json(data);
  };
  setLocale('en');
  const picker = createCreatorFeedPicker({ onSaved: (...args) => saved.push(args), toast: text => toasts.push(text) });
  t.after(() => { picker.destroy(); globalThis.fetch = originalFetch; if (documentDescriptor) Object.defineProperty(globalThis, 'document', documentDescriptor); else delete globalThis.document; setLocale(locale); });
  return { picker, calls, dialogs, saved, toasts, trigger, get dialog() { return dialogs.at(-1); }, async open(username = 'Artist') { picker.open(username, trigger); await settle(); return dialogs.at(-1); } };
}

test('picker reloads saved feeds for every opening and adds only the captured creator through the dedicated endpoint', async t => {
  let count = 0;
  const chosen = feed('chosen', { name: 'Latest feed', favorite: true, revision: 7 });
  const f = fixture(t, call => {
    if (call.method === 'GET') return { items: ++count === 1 ? [feed('old')] : [feed('ordinary'), chosen] };
    assert.equal(call.path, 'feeds/chosen/creators'); assert.deepEqual(call.body, { username: 'Artist' });
    return { feed: { ...chosen, revision: 8 }, added: true };
  });
  await f.open(); assert.match(f.dialog.html, /Feed old/); f.picker.close();
  await f.open('@Artist'); assert.doesNotMatch(f.dialog.html, /Feed old/); assert.ok(f.dialog.html.indexOf('Latest feed') < f.dialog.html.indexOf('Feed ordinary'));
  f.dialog.click('data-feed-add', 'chosen'); await settle();
  assert.equal(f.calls.filter(call => call.method === 'GET').length, 2);
  assert.equal(f.calls.at(-1).headers['X-AWIW-Request'], '1'); assert.equal(f.saved.length, 1); assert.equal(f.saved[0][0].revision, 8); assert.equal(f.saved[0][1], true);
  assert.equal(f.picker.isOpen(), false); assert.match(f.toasts[0], /Latest feed/); assert.ok(f.trigger.focusCount > 0);
});

test('picker blocks duplicate creators but allows more than eight and large filter combinations', async t => {
  const entries = [
    feed('duplicate', { rules: { creators: [{ username: 'Straße' }] } }),
    feed('full', { rules: { creators: Array.from({ length: 8 }, (_, i) => ({ username: `Other${i}` })) } }),
    feed('combination', { rules: { creators: [{ username: 'One' }, { username: 'Two' }], resources: [1, 2, 3, 4], baseModels: ['A', 'B', 'C'] } }),
    feed('eligible', { rules: { creators: [{ username: 'Other' }], resources: [1, 2, 3], baseModels: ['A', 'B', 'C'] } }),
  ];
  const f = fixture(t, call => call.method === 'GET' ? { items: entries } : { feed: entries.find(item => call.path.includes('/' + item.id + '/')), added: true }); await f.open('STRASSE');
  assert.equal(f.dialog.button('data-feed-add', 'duplicate').disabled, true);
  for (const id of ['full', 'combination']) assert.equal(f.dialog.button('data-feed-add', id).disabled, false);
  assert.equal(f.dialog.button('data-feed-add', 'eligible').disabled, false);
  assert.match(f.dialog.html, /Already added/); assert.match(f.dialog.html, /8 creators/); assert.doesNotMatch(f.dialog.html, /\/ 8|creators · full|Filter combination limit/i);
  f.dialog.click('data-feed-add', 'full'); await settle();
  assert.equal(f.calls.at(-1).path, 'feeds/full/creators');
  await f.open('STRASSE'); f.dialog.click('data-feed-add', 'combination'); await settle();
  assert.equal(f.calls.at(-1).path, 'feeds/combination/creators'); assert.equal(f.saved.length, 2);
});

test('new creator feeds use explicit independent defaults and a user supplied name', async t => {
  const f = fixture(t, call => call.method === 'GET' ? { items: [] } : { ...feed('new'), ...call.body });
  await f.open('@Artist'); f.dialog.click('data-feed-new');
  assert.equal(f.dialog.fields.get('name').value, '@Artist'); assert.equal(f.dialog.fields.get('name').focused, true);
  f.dialog.input('  Painting references  '); f.dialog.submit(); await settle();
  assert.equal(f.calls.at(-1).path, 'feeds');
  assert.deepEqual(f.calls.at(-1).body, { name: 'Painting references', rules: { creators: [{ username: 'Artist' }], sort: 'Newest', period: 'AllTime' } });
  assert.equal(f.saved[0][0].name, 'Painting references'); assert.equal(f.saved[0][1], true);
});

test('closing a loading picker aborts its request and cannot populate a later creator dialog', async t => {
  const old = deferred(); let getCount = 0;
  const f = fixture(t, () => ++getCount === 1 ? old.promise : { items: [feed('new')] });
  f.picker.open('Old artist'.replace(' ', '')); const firstDialog = f.dialog; await tick();
  firstDialog.click('data-feed-close'); assert.equal(f.calls[0].signal.aborted, true); assert.equal(firstDialog.isConnected, false);
  await f.open('NewArtist'); old.resolve({ items: [feed('old')] }); await settle();
  assert.match(f.dialog.html, /@NewArtist/); assert.match(f.dialog.html, /Feed new/); assert.doesNotMatch(f.dialog.html, /Feed old/); assert.equal(f.saved.length, 0);
});

test('navigation teardown aborts an in-flight save and rejects late success callbacks', async t => {
  const pending = deferred(), f = fixture(t, call => call.method === 'GET' ? { items: [feed('one')] } : pending.promise);
  await f.open(); f.dialog.click('data-feed-add', 'one'); await tick(); const savingDialog = f.dialog;
  assert.equal(savingDialog.button('data-feed-close').disabled, true); assert.equal(savingDialog.fire('cancel').prevented, true); assert.equal(f.picker.isOpen(), true);
  f.picker.destroy(); assert.equal(f.calls.at(-1).signal.aborted, true); assert.equal(f.picker.isOpen(), false);
  pending.resolve({ feed: feed('one'), added: true }); await settle();
  assert.deepEqual(f.saved, []); assert.deepEqual(f.toasts, []); assert.equal(savingDialog.isConnected, false);
});

test('failed feed loading stays in the dialog with an explicit retry', async t => {
  let fails = true;
  const f = fixture(t, () => fails ? Response.json({ error: { message: 'Local library unavailable' } }, { status: 503 }) : { items: [feed('recovered')] });
  await f.open(); assert.equal(f.picker.isOpen(), true); assert.match(f.dialog.html, /Local library unavailable/); assert.ok(f.dialog.button('data-feed-retry'));
  fails = false; f.dialog.click('data-feed-retry'); await settle();
  assert.match(f.dialog.html, /Feed recovered/); assert.doesNotMatch(f.dialog.html, /Local library unavailable/); assert.equal(f.calls.length, 2);
});

test('a save failure preserves the chosen creator and new-feed draft for retry', async t => {
  let failSave = true;
  const f = fixture(t, call => call.method === 'GET' ? { items: [] } : failSave ? Response.json({ error: { message: 'Disk temporarily unavailable' } }, { status: 503 }) : { ...feed('recovered'), ...call.body });
  await f.open('CapturedArtist'); f.dialog.click('data-feed-new'); f.dialog.input('My unfinished name'); f.dialog.submit(); await settle();
  assert.equal(f.picker.isOpen(), true); assert.match(f.dialog.html, /Disk temporarily unavailable/); assert.equal(f.dialog.fields.get('name').value, 'My unfinished name'); assert.equal(f.dialog.fields.get('name').disabled, false); assert.equal(f.saved.length, 0);
  failSave = false; f.dialog.submit(); await settle();
  assert.equal(f.saved.length, 1); assert.deepEqual(f.calls.at(-1).body.rules.creators, [{ username: 'CapturedArtist' }]); assert.equal(f.saved[0][0].name, 'My unfinished name');
});

test('already-added server responses close successfully without claiming a new addition', async t => {
  const f = fixture(t, call => call.method === 'GET' ? { items: [feed('one')] } : { feed: feed('one'), added: false });
  await f.open(); f.dialog.click('data-feed-add', 'one'); await settle();
  assert.equal(f.saved[0][1], false); assert.match(f.toasts[0], /already/); assert.equal(f.picker.isOpen(), false);
});

test('creator actions escape text and route segments and omit unknown creator or image links', () => {
  const rendered = renderCivitaiCreatorActions({ username: `Artist<&"'/?#`, imageId: 42, creatorLabel: '<Image creator>' });
  assert.match(rendered, /@Artist&lt;&amp;&quot;&#39;\/\?#/); assert.match(rendered, /&lt;Image creator&gt;/);
  assert.match(rendered, /https:\/\/civitai\.com\/user\/Artist%3C%26%22&#39;%2F%3F%23/);
  assert.match(rendered, /href="https:\/\/civitai\.com\/images\/42"/); assert.match(rendered, /rel="noopener noreferrer"/);
  assert.doesNotMatch(rendered, /<Image creator>|@Artist</);
  const imageOnly = renderCivitaiCreatorActions({ imageId: 7 });
  assert.match(imageOnly, /\/images\/7/); assert.doesNotMatch(imageOnly, /data-creator-username|Add to feed|\/user\//);
  const creatorOnly = renderCivitaiCreatorActions({ username: '@Artist', imageId: true });
  assert.match(creatorOnly, /data-creator-username="Artist"/); assert.doesNotMatch(creatorOnly, /\/images\//);
  for (const value of [undefined, null, 0, -1, 1.2, true, '../42', 'javascript:42']) assert.equal(renderCivitaiCreatorActions({ imageId: value }), '');
  for (const username of ['', '.', '..', 'space name', 'name\u0000', 'x'.repeat(97)]) assert.equal(renderCivitaiCreatorActions({ username }), '');
});
