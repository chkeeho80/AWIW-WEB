import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { enhanceChoicePickers } from '../src/choice-picker.js';
import { createComfy } from '../src/comfy.js';
import { readFileSync } from 'node:fs';

const settle = async () => { for (let n = 0; n < 3; n++) await new Promise(resolve => setImmediate(resolve)); };
function setup(t, markup = '<option value="one">First environment</option><option value="two">Second environment</option>') {
  const dom = new JSDOM(`<main><form><label>Environment<select name="environment" data-choice-picker>${markup}</select></label><button type="button" id="outside">Other action</button></form></main>`, { pretendToBeVisual: true });
  const { document } = dom.window, root = document.querySelector('main'), select = root.querySelector('select');
  const abort = new dom.window.AbortController();
  const controller = enhanceChoicePickers(root, { signal: abort.signal });
  t.after(() => { controller.destroy(); dom.window.close(); });
  const button = () => root.querySelector('.choice-picker-trigger');
  const key = value => button().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }));
  return { dom, document, root, select, abort, controller, button, key, popup: () => document.querySelector('[role="listbox"]') };
}

test('one real choice is plain text and preserves the original form/value contract', t => {
  const x = setup(t, '<option value="home">MyComfyUI</option>');
  assert.equal(x.select.hidden, true);
  assert.equal(x.select.tabIndex, -1);
  assert.equal(x.select.getAttribute('aria-hidden'), 'true');
  assert.equal(x.root.querySelector('.choice-picker-name').textContent, 'MyComfyUI');
  assert.equal(x.button().hidden, true);
  assert.equal(new x.dom.window.FormData(x.select.form).get('environment'), 'home');
  assert.equal(enhanceChoicePickers(x.root), x.controller);
  assert.equal(x.root.querySelectorAll('.choice-picker').length, 1);
  x.controller.destroy();
  assert.equal(x.select.hidden, false);
  assert.equal(x.select.getAttribute('tabindex'), null);
  assert.equal(x.select.getAttribute('aria-hidden'), null);
  assert.equal(x.select.hasAttribute('data-choice-picker-native'), false);
  assert.equal(x.root.querySelector('.choice-picker'), null);
});

test('standalone picker stylesheet hides the native control and single-choice trigger without global app CSS', t => {
  const x = setup(t, '<option value="home">MyComfyUI</option>');
  const style = x.document.createElement('style');
  style.textContent = readFileSync(new URL('../src/choice-picker.css', import.meta.url), 'utf8');
  x.document.head.append(style);
  assert.equal(x.dom.window.getComputedStyle(x.select).display, 'none');
  assert.equal(x.dom.window.getComputedStyle(x.button()).display, 'none');
  assert.equal(x.dom.window.getComputedStyle(x.root.querySelector('.choice-picker-name')).display, 'block');
});

test('click selection emits native bubbling input/change once and keeps focus on the labelled trigger', t => {
  const x = setup(t), events = [];
  x.root.addEventListener('input', event => events.push(['input', event.target, event.target.value]));
  x.root.addEventListener('change', event => events.push(['change', event.target, event.target.value]));
  x.button().click();
  assert.equal(x.button().getAttribute('aria-label'), 'Environment');
  assert.equal(x.button().getAttribute('aria-expanded'), 'true');
  assert.equal(x.popup().parentNode, x.document.body, 'popup escapes an overflow-clipped toolbar');
  assert.equal(x.popup().getAttribute('aria-label'), 'Environment');
  x.popup().querySelector('[data-index="1"]').click();
  assert.deepEqual(events, [['input', x.select, 'two'], ['change', x.select, 'two']]);
  assert.equal(x.document.activeElement, x.button());
  assert.equal(x.popup(), null);
  assert.equal(x.button().textContent, 'Second environment');
  x.button().click();
  x.popup().querySelector('[data-index="1"]').click();
  assert.equal(events.length, 2, 'reselecting the current value does not reinitialize its workspace');
});

test('keyboard skips unavailable options and supports Home/End, typeahead, selection, Escape and Tab', t => {
  const x = setup(t, '<option value="a">Alpha</option><option value="b" disabled>Beta</option><optgroup disabled label="Not ready"><option value="c">Charlie</option></optgroup><option value="d" hidden>Delta</option><option value="e">Echo</option><option value="f">Foxtrot</option>');
  x.button().focus();
  x.key('ArrowDown');
  x.key('ArrowDown');
  assert.match(x.button().getAttribute('aria-activedescendant'), /-4$/);
  x.key('End');
  assert.match(x.button().getAttribute('aria-activedescendant'), /-5$/);
  x.key('Home');
  assert.match(x.button().getAttribute('aria-activedescendant'), /-0$/);
  x.key('e');
  x.key('Enter');
  assert.equal(x.select.value, 'e');
  x.key('ArrowUp');
  x.key('ArrowUp');
  x.key('Escape');
  assert.equal(x.select.value, 'e', 'Escape does not commit highlighted values');
  assert.equal(x.popup(), null);
  assert.equal(x.document.activeElement, x.button());
  x.key(' ');
  x.key('Tab');
  assert.equal(x.popup(), null);
});

test('outside pointer/focus close the popup without stealing focus or changing values', t => {
  const x = setup(t);
  x.button().click();
  x.document.querySelector('#outside').dispatchEvent(new x.dom.window.Event('pointerdown', { bubbles: true }));
  assert.equal(x.popup(), null);
  x.button().click();
  x.document.querySelector('#outside').focus();
  assert.equal(x.popup(), null);
  assert.equal(x.document.activeElement.id, 'outside');
  assert.equal(x.select.value, 'one');
});

test('option/disabled changes and programmatic value sync stay current without reopening', async t => {
  const x = setup(t, '<option value="a">Alpha</option>');
  x.select.add(new x.dom.window.Option('Beta', 'b'));
  await settle();
  assert.equal(x.button().hidden, false);
  x.select.value = 'b';
  enhanceChoicePickers(x.root);
  assert.equal(x.button().textContent, 'Beta');
  x.button().click();
  x.select.options[1].label = 'Updated Beta';
  await settle();
  assert.equal(x.popup().querySelector('[aria-selected="true"]').textContent, 'Updated Beta');
  x.select.disabled = true;
  await settle();
  assert.equal(x.popup(), null);
  assert.equal(x.button().disabled, true);
  x.select.disabled = false;
  x.select.options[0].remove();
  await settle();
  assert.equal(x.button().hidden, true);
  assert.equal(x.root.querySelector('.choice-picker-name').textContent, 'Updated Beta');
  x.select.replaceChildren();
  await settle();
  assert.equal(x.button().hidden, true);
  assert.equal(x.root.querySelector('.choice-picker-name').textContent, '');
});

test('disabled placeholder cannot trap its only available choice; form reset restores visible selection', async t => {
  const x = setup(t, '<option value="" selected disabled>Choose an environment</option><option value="one">Only environment</option>');
  assert.equal(x.button().hidden, false);
  x.button().click();
  x.popup().querySelector('[data-index="1"]').click();
  assert.equal(x.select.value, 'one');
  assert.equal(x.button().hidden, true);
  x.select.form.reset();
  await settle();
  assert.equal(x.select.value, '');
  assert.equal(x.button().hidden, false);
  assert.equal(x.button().textContent, 'Choose an environment');
});

test('replacement options/DOM clean up old popup and abort removes listeners, observers and restores native controls', async t => {
  const x = setup(t), old = x.select;
  x.button().click();
  x.root.querySelector('label').innerHTML = 'Project<select data-choice-picker><option value="new">New project</option></select>';
  await settle();
  assert.equal(x.popup(), null);
  assert.equal(old.hidden, false);
  assert.equal(x.root.querySelectorAll('.choice-picker').length, 1);
  const next = x.root.querySelector('select');
  assert.equal(next.hidden, true);
  x.abort.abort();
  assert.equal(next.hidden, false);
  assert.equal(x.root.querySelector('.choice-picker'), null);
  next.add(new x.dom.window.Option('Other', 'other'));
  await settle();
  assert.equal(x.root.querySelector('.choice-picker'), null);
  const fresh = enhanceChoicePickers(x.root);
  assert.notEqual(fresh, x.controller);
  assert.equal(x.root.querySelectorAll('.choice-picker').length, 1);
  fresh.destroy();
});

test('popup stays inside viewport, opens upward near the bottom, and tracks a moved anchor', t => {
  const x = setup(t, Array.from({ length: 25 }, (_, i) => `<option value="${i}">Long environment ${i}</option>`).join(''));
  Object.defineProperty(x.dom.window, 'innerWidth', { value: 320 });
  Object.defineProperty(x.dom.window, 'innerHeight', { value: 480 });
  let rectangle = { left: 230, right: 310, top: 420, bottom: 456, width: 80, height: 36 };
  x.button().getBoundingClientRect = () => rectangle;
  x.button().click();
  assert.equal(x.popup().dataset.placement, 'above');
  assert.equal(parseFloat(x.popup().style.width), 200);
  assert.ok(parseFloat(x.popup().style.left) + parseFloat(x.popup().style.width) <= 312);
  assert.ok(parseFloat(x.popup().style.top) >= 8);
  assert.ok(parseFloat(x.popup().style.maxHeight) <= 320);
  rectangle = { left: 10, right: 180, top: 10, bottom: 46, width: 170, height: 36 };
  x.document.dispatchEvent(new x.dom.window.Event('scroll'));
  assert.equal(x.popup().dataset.placement, 'below');
  assert.equal(parseFloat(x.popup().style.left), 10);
  assert.equal(parseFloat(x.popup().style.top), 51);
});

test('popup remains inside an open dialog top layer and option captions are rendered as text', t => {
  const x = setup(t);
  const dialog = x.document.createElement('dialog');
  dialog.setAttribute('open', '');
  x.document.body.append(dialog);
  dialog.append(x.root);
  x.select.options[1].textContent = '<img src=x onerror=alert(1)>';
  x.controller.sync();
  x.button().click();
  assert.equal(x.popup().parentElement, dialog);
  assert.equal(x.popup().querySelector('img'), null);
  assert.equal(x.popup().querySelector('[data-index="1"]').textContent, '<img src=x onerror=alert(1)>');
});

test('Comfy shows the shared environment picker in Launcher and preserves its selection across other leaves', async t => {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost:4173/#comfy/model-hub', pretendToBeVisual: true });
  const keys = ['window', 'document', 'location', 'AbortController', 'CustomEvent', 'localStorage', 'fetch'];
  const saved = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of keys.filter(key => key !== 'fetch')) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] });
  let environments = [{ id: 'home', name: 'Home Comfy', connection: 'connected' }];
  globalThis.fetch = async url => {
    if (url === '/api/comfy/setup/managed') return { ok: true, json: async () => ({ builtin: null }) };
    assert.equal(url, '/api/comfy/environments');
    return { ok: true, json: async () => ({ items: environments }) };
  };
  const mounts = [], stub = { mount(host, options) { mounts.push(options); }, unmount() {} };
  const launcher = { mount(host, options) { mounts.push(options); host.innerHTML = options.renderEnvironment(); }, unmount() {} };
  const comfy = createComfy({ components: { launcher, workspace: stub, manager: stub, terminal: stub, modelHub: stub } });
  t.after(() => { comfy.unmount(); dom.window.close(); for (const [key, descriptor] of saved) descriptor ? Object.defineProperty(globalThis, key, descriptor) : delete globalThis[key]; });
  const root = document.querySelector('main');
  comfy.mount(root, 'launcher');
  await settle();
  assert.equal(root.querySelector('[data-comfy-env]').value, 'home');
  assert.ok(root.querySelector('[data-comfy-env]').closest('.comfy-launcher-environment'));
  assert.equal(root.querySelector('.choice-picker-name').textContent, 'Home Comfy');
  assert.equal(root.querySelector('.choice-picker-trigger').hidden, true);
  assert.equal(root.querySelector('[data-comfy-env]').hidden, true);
  for (const leaf of ['workspace', 'console', 'model-hub', 'custom-nodes', 'updates']) {
    comfy.mount(root, leaf);
    await settle();
    assert.equal(root.querySelector('[data-comfy-env]'), null);
    assert.equal(root.querySelector('.choice-picker'), null);
    assert.equal(mounts.at(-1).environmentId, 'home');
  }
  environments = [...environments, { id: 'remote', name: 'Remote Comfy', connection: 'disconnected' }];
  comfy.mount(root, 'launcher');
  await settle();
  root.querySelector('.choice-picker-trigger').click();
  document.querySelector('.choice-picker-option[data-index="1"]').click();
  await settle();
  assert.equal(mounts.at(-1).environmentId, 'remote');
  assert.equal(root.querySelector('.choice-picker-trigger').textContent, 'Remote Comfy');
  assert.equal(document.querySelectorAll('.choice-picker').length, 1);
  for (const leaf of ['workspace', 'console', 'model-hub', 'custom-nodes', 'updates']) {
    comfy.mount(root, leaf);
    await settle();
    assert.equal(root.querySelector('[data-comfy-env]'), null);
    assert.equal(document.querySelector('.choice-picker'), null);
    assert.equal(mounts.at(-1).environmentId, 'remote');
  }
  comfy.mount(root, 'launcher');
  await settle();
  assert.equal(root.querySelector('.choice-picker-trigger').textContent, 'Remote Comfy');
  comfy.unmount();
  assert.equal(document.querySelector('.choice-picker'), null);
});
