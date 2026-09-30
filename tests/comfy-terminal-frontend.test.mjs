import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyTerminal } from '../src/comfy-terminal.js';

const settle = async () => { for (let index = 0; index < 6; index++) await new Promise(resolve => setImmediate(resolve)); };
const deferred = () => { let resolve; const promise = new Promise(done => resolve = done); return { promise, resolve }; };
class Element {
  constructor(selector) { this.selector = selector; this.value = ''; this.dataset = {}; this.textContent = ''; this.innerHTML = ''; this.disabled = false; this.hidden = false; this.scrollTop = 0; this.scrollHeight = 500; this.clientHeight = 100; this.checked = true; }
  matches(selector) { return selector.split(',').some(part => { if (part.trim() === this.selector) return true; const match = part.trim().match(/^\[data-([a-z-]+)(?:="([^"]*)")?\]$/); if (!match) return false; const key = match[1].replace(/-([a-z])/g, (_, character) => character.toUpperCase()); return key in this.dataset && (match[2] === undefined || this.dataset[key] === match[2]); }); }
  closest(selector) { for (let node = this; node; node = node.parent) if (node.matches(selector)) return node; return null; }
  contains(target) { for (let node = target; node; node = node.parent) if (node === this) return true; return false; }
  setAttribute(name, value) { this[name] = value; }
  focus() { this.focused = true; if (globalThis.document) globalThis.document.activeElement = this; }
}
class Host {
  listeners = new Map(); nodes = new Map(); markup = '';
  set innerHTML(value) { this.markup = value; this.nodes.clear(); }
  get innerHTML() { return this.markup; }
  querySelector(selector) { if (!this.nodes.has(selector)) { const node = new Element(selector), attribute = selector.slice(1, -1), tag = this.markup.match(/<[^>]+>/g)?.find(value => value.includes(attribute)); if (tag) { node.hidden = /\shidden(?:\s|>)/.test(tag); const expanded = tag.match(/aria-expanded="([^"]+)"/); if (expanded) node.setAttribute('aria-expanded', expanded[1]); } this.nodes.set(selector, node); } return this.nodes.get(selector); }
  addEventListener(name, handler, { signal } = {}) { const handlers = this.listeners.get(name) || new Set(); handlers.add(handler); this.listeners.set(name, handlers); signal?.addEventListener('abort', () => handlers.delete(handler), { once: true }); }
  async fire(name, target, extras = {}) { await Promise.all([...(this.listeners.get(name) || [])].map(handler => handler({ target, preventDefault() {}, ...extras }))); }
  async click(action) { const target = this.querySelector(`[data-terminal-action="${action}"]`); target.dataset = { terminalAction: action }; await this.fire('click', target); }
  async change(selector, value) { const target = this.querySelector(selector); target.value = value; await this.fire('change', target); }
}
function data({ status = 'ready', output = 'initial\n', id = 'session-a', history = ['echo one', 'echo two'], delta = false, start = 0, end = start + output.length } = {}) {
  const session = { id, title: id, status, cwd: '/fixture/ComfyUI', history, canCommand: status === 'ready', canInput: status === 'running', canInterrupt: status === 'running', canEnd: status !== 'ended', output, outputStart: start, outputEnd: end, retainedFrom: 0, outputIsDelta: delta };
  return { session, sessions: [{ ...session, output: undefined }], savedCommands: [{ id: 'saved', name: 'Saved diagnostic', command: 'echo saved' }], capabilities: { shell: 'cmd.exe', transcriptLimit: 131072 } };
}
function fixture(t, handler) {
  const originalInterval = globalThis.setInterval, originalClear = globalThis.clearInterval, originalDocument = globalThis.document, calls = [], classes = new Set();
  const document = { body: { classList: { add: (...names) => names.forEach(name => classes.add(name)), remove: (...names) => names.forEach(name => classes.delete(name)), contains: name => classes.has(name), toggle(name, force = !classes.has(name)) { force ? classes.add(name) : classes.delete(name); return force; } } } };
  globalThis.document = document;
  globalThis.setInterval = () => 1; globalThis.clearInterval = () => {};
  const api = async (path, body) => { calls.push({ path, body }); return handler(path, body); };
  const ui = createComfyTerminal({ api }), host = new Host();
  t.after(() => { ui.unmount(); globalThis.setInterval = originalInterval; globalThis.clearInterval = originalClear; if (originalDocument === undefined) delete globalThis.document; else globalThis.document = originalDocument; });
  return { ui, host, calls, document };
}

test('polling appends transcript deltas without replacing input; history navigation restores the unsent draft', async t => {
  let count = 0;
  const f = fixture(t, () => ++count === 1 ? data() : data({ output: 'more\n', delta: true, start: 8 }));
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  const input = f.host.querySelector('[data-terminal-command]'); input.value = 'unsent draft';
  await f.ui.refresh();
  assert.equal(input.value, 'unsent draft'); assert.equal(f.host.querySelector('[data-terminal-output]').textContent, 'initial\nmore\n');
  assert.match(f.calls[1].path, /after=8/);
  await f.host.fire('keydown', input, { key: 'ArrowUp' }); assert.equal(input.value, 'echo two');
  await f.host.fire('keydown', input, { key: 'ArrowUp' }); assert.equal(input.value, 'echo one');
  await f.host.fire('keydown', input, { key: 'ArrowDown' }); await f.host.fire('keydown', input, { key: 'ArrowDown' }); assert.equal(input.value, 'unsent draft');
  assert.equal(f.host.querySelector('[data-terminal-notice]').textContent, '', 'incremental cursor is not an indication that output was trimmed');
});

test('templates and saved commands only fill input; running commands receive stdin rather than a second command', async t => {
  let current = data();
  const f = fixture(t, (path, body) => body ? data() : current);
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  await f.host.change('[data-terminal-template]', 'python');
  const input = f.host.querySelector('[data-terminal-command]'); assert.equal(input.value, '"%AWIW_PYTHON%" --version');
  assert.equal(f.calls.filter(call => call.body).length, 0);
  const saved = new Element('saved'); saved.dataset = { terminalUse: 'saved' }; await f.host.fire('click', saved); assert.equal(input.value, 'echo saved');
  assert.equal(f.calls.filter(call => call.body).length, 0);
  current = data({ status: 'running' }); await f.ui.refresh(); input.value = 'interactive answer';
  await f.host.fire('submit', new Element('[data-terminal-form]'));
  assert.deepEqual(f.calls.at(-1).body, { action: 'input', sessionId: 'session-a', text: 'interactive answer' });
  assert.equal(input.value, '');
  assert.equal(f.host.querySelector('[data-terminal-input-label]').textContent, 'Command');
});

test('late environment and pre-action polling responses cannot replace the current session or revive an ended one', async t => {
  const oldEnvironment = deferred(), latePoll = deferred(); let requestsA = 0;
  const f = fixture(t, (path, body) => {
    if (path.includes('/a/')) return oldEnvironment.promise;
    if (body?.action === 'end') return data({ id: 'session-b', status: 'ended', output: 'ended transcript' });
    requestsA++; return requestsA === 1 ? data({ id: 'session-b', output: 'current transcript' }) : latePoll.promise;
  });
  f.ui.mount(f.host, { environmentId: 'a' });
  f.ui.mount(f.host, { environmentId: 'b' }); await settle();
  oldEnvironment.resolve(data({ output: 'stale environment' })); await settle();
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent, 'current transcript');
  const poll = f.ui.refresh(); await f.host.click('end');
  latePoll.resolve(data({ id: 'session-b', status: 'running', output: 'stale running' })); await poll;
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent, 'ended transcript');
  assert.equal(f.host.querySelector('[data-terminal-status]').textContent, 'Ended');
  f.ui.unmount(); assert.equal(f.calls.filter(call => call.body?.action === 'end').length, 1, 'leaving the page must not terminate an owned shell');
});

test('failed command submissions preserve typed text and show the error without replacing the transcript', async t => {
  const f = fixture(t, (path, body) => { if (body) throw new Error('An installation update is running.'); return data(); });
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  const input = f.host.querySelector('[data-terminal-command]'); input.value = 'echo keep me';
  await f.host.fire('submit', new Element('[data-terminal-form]'));
  assert.equal(input.value, 'echo keep me');
  assert.equal(f.host.querySelector('[data-terminal-error]').textContent, 'An installation update is running.');
  assert.equal(f.host.querySelector('[data-terminal-output]').textContent, 'initial\n');
});

test('saved commands can open and close during polling without losing the draft or transcript', async t => {
  let count = 0;
  const f = fixture(t, () => ++count === 1 ? data() : data({ output: 'more\n', delta: true, start: 8 }));
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  const input = f.host.querySelector('[data-terminal-command]'), transcript = f.host.querySelector('[data-terminal-output]'), drawer = f.host.querySelector('[data-terminal-reuse]'), opener = f.host.querySelector('[data-terminal-action="reuse"]'), template = f.host.querySelector('[data-terminal-template]');
  template.parent = drawer;
  input.value = 'unsent command';
  assert.equal(drawer.hidden, true);
  assert.equal(opener['aria-expanded'], 'false');
  await f.host.click('reuse');
  assert.equal(drawer.hidden, false); assert.equal(opener['aria-expanded'], 'true');
  assert.equal(f.document.activeElement, template);
  await f.ui.refresh();
  assert.equal(f.host.querySelector('[data-terminal-output]'), transcript);
  assert.equal(transcript.textContent, 'initial\nmore\n'); assert.equal(input.value, 'unsent command');
  assert.equal(drawer.hidden, false);
  await f.host.click('close-reuse');
  assert.equal(drawer.hidden, true); assert.equal(opener['aria-expanded'], 'false');
  assert.equal(f.document.activeElement, opener);
  await f.host.click('reuse');
  await f.host.fire('keydown', input, { key: 'Escape' });
  assert.equal(drawer.hidden, false, 'Escape outside the saved commands panel leaves it open');
  await f.host.fire('keydown', template, { key: 'Escape' });
  assert.equal(drawer.hidden, true); assert.equal(f.document.activeElement, opener);
  assert.equal(input.value, 'unsent command'); assert.equal(transcript.textContent, 'initial\nmore\n');
  assert.equal(f.calls.filter(call => call.body).length, 0, 'showing saved commands never runs a command or changes the session');
});

test('console viewport layout is removed on unmount without ending the shell', async t => {
  const f = fixture(t, () => data());
  f.document.body.classList.add('unrelated-page-state');
  f.ui.mount(f.host, { environmentId: 'a' }); await settle();
  assert.equal(f.document.body.classList.contains('comfy-console-page'), true);
  f.ui.mount(f.host, { environmentId: 'a' });
  assert.equal(f.document.body.classList.contains('comfy-console-page'), true);
  f.ui.unmount();
  assert.equal(f.document.body.classList.contains('comfy-console-page'), false);
  assert.equal(f.document.body.classList.contains('unrelated-page-state'), true);
  assert.equal(f.calls.filter(call => call.body?.action === 'end').length, 0);
  assert.equal([...f.host.listeners.values()].every(handlers => handlers.size === 0), true);
});
