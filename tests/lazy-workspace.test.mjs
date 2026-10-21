import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';
import { createLazyWorkspace, loadWorkspaceStyles } from '../src/lazy-workspace.js';
import { setLocale, t } from '../src/i18n.js';
import '../src/locales/shell.js';

const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(context, options = {}) {
  const dom = new JSDOM('<!doctype html><head></head><body><main></main></body>');
  const document = dom.window.document, host = document.querySelector('main');
  const calls = [], module = {}, ui = {
    mount: target => { calls.push(['mount']); target.textContent = 'Ready'; },
    unmount: () => calls.push(['unmount']),
    openAsset: value => { calls.push(['asset', value]); return true; },
    openWork: value => { calls.push(['work', value]); return true; },
  };
  const lazy = createLazyWorkspace({ document, load: async () => { calls.push(['load']); return module; },
    styleLoader: async () => { calls.push(['styles']); }, create: actual => { assert.equal(actual, module); calls.push(['create']); return ui; },
    text: key => t('shell.' + key), onError: message => calls.push(['error', message]), ...options });
  context.after(() => { lazy.unmount(); dom.window.close(); setLocale('en'); });
  return { dom, document, host, calls, lazy, module, ui };
}

test('unused experimental workspaces do not import, create drafts, or load CSS; repeat visits reuse one instance', async context => {
  const f = fixture(context);
  assert.deepEqual(f.calls, []);
  await f.lazy.mount(f.host);
  assert.deepEqual(f.calls, [['load'], ['styles'], ['create'], ['mount']]);
  f.lazy.unmount();
  await f.lazy.mount(f.host);
  assert.deepEqual(f.calls, [['load'], ['styles'], ['create'], ['mount'], ['unmount'], ['mount']]);
  assert.equal(f.host.textContent, 'Ready');
});

test('mount waits for both code and CSS and leaving the route prevents a late create or mount', async context => {
  const code = deferred(), css = deferred();
  const f = fixture(context, { load: () => code.promise, styleLoader: () => css.promise });
  const pending = f.lazy.mount(f.host);
  assert.match(f.host.textContent, /Loading workspace/);
  code.resolve(f.module); await tick();
  assert.deepEqual(f.calls, []);
  f.lazy.unmount(); f.host.textContent = 'Another route';
  css.resolve(); await pending;
  assert.equal(f.host.textContent, 'Another route'); assert.deepEqual(f.calls, []);
  await f.lazy.mount(f.host);
  assert.deepEqual(f.calls, [['create'], ['mount']]);
});

test('Gallery and Music handoffs load before the first route visit and retain exact asset, work, and radio settings', async context => {
  const f = fixture(context), radio = { settings: { language: 'Korean', cast: [{ name: 'Saved narrator' }] }, title: 'Saved work' };
  for (const value of [{ assetId: 'song-asset' }, radio]) assert.equal(await f.lazy.openAsset(value), true);
  assert.equal(await f.lazy.openWork('saved-mv-work'), true);
  assert.deepEqual(f.calls, [['load'], ['styles'], ['create'], ['asset', { assetId: 'song-asset' }], ['asset', radio], ['work', 'saved-mv-work']]);
  await f.lazy.mount(f.host);
  assert.equal(f.calls.filter(([name]) => name === 'create').length, 1);
});

test('a pending handoff cannot navigate back after the user leaves and failed handoffs can be retried', async context => {
  const code = deferred(), f = fixture(context, { load: () => code.promise });
  const pending = f.lazy.openWork('saved-mv-work');
  f.lazy.unmount(); code.resolve(f.module);
  assert.equal(await pending, false); assert.deepEqual(f.calls, [['styles']]);
  assert.equal(await f.lazy.openWork('saved-mv-work'), true);
  assert.deepEqual(f.calls.at(-1), ['work', 'saved-mv-work']);
});

test('loading failure shows a localized retry and later failures cannot overwrite a different route', async context => {
  const first = deferred(); let attempts = 0;
  const f = fixture(context, { load: () => ++attempts === 1 ? first.promise : Promise.resolve(f.module) });
  setLocale('ko'); const pending = f.lazy.mount(f.host);
  assert.match(f.host.textContent, /작업 공간을 불러오는 중/);
  first.reject(new Error('offline')); await pending;
  assert.equal(f.host.querySelector('[role="alert"]').textContent, '작업 공간을 불러오지 못했어요. 다시 시도해 주세요.다시 시도');
  f.host.querySelector('button').click(); await tick();
  assert.equal(f.host.textContent, 'Ready'); assert.equal(attempts, 2);
  const late = deferred(), g = fixture(context, { load: () => late.promise });
  const other = g.lazy.mount(g.host); g.lazy.unmount(); g.host.textContent = 'New page';
  late.reject(new Error('late failure')); await other;
  assert.equal(g.host.textContent, 'New page');
});

test('language remount during pending loading mounts only the current host and uses current text', async context => {
  const code = deferred(), f = fixture(context, { load: () => code.promise });
  const english = f.lazy.mount(f.host);
  setLocale('ko'); const korean = f.lazy.mount(f.host);
  assert.match(f.host.textContent, /작업 공간을 불러오는 중/);
  code.resolve(f.module); await Promise.all([english, korean]);
  assert.deepEqual(f.calls.filter(([name]) => ['create', 'mount'].includes(name)), [['create'], ['mount']]);
});

test('an async mount failure releases partial listeners before retry and a handoff load error is handled', async context => {
  const f = fixture(context); let attempts = 0;
  f.ui.mount = () => { if (++attempts === 1) return Promise.reject(new Error('read failed')); f.host.textContent = 'Recovered'; };
  await f.lazy.mount(f.host);
  assert.equal(f.calls.filter(([name]) => name === 'unmount').length, 1);
  assert.ok(f.host.querySelector('button'));
  f.host.querySelector('button').click(); await tick(); assert.equal(f.host.textContent, 'Recovered');
  const g = fixture(context, { load: async () => { throw new Error('offline'); } });
  assert.equal(await g.lazy.openAsset({ assetId: 'kept' }), false);
  assert.match(g.calls.at(-1)[1], /workspace could not be loaded/);
});

test('lazy styles keep their original cascade slots regardless of entry order, share loads, and retry failed files', async context => {
  const f = fixture(context);
  f.document.head.innerHTML = '<link rel="stylesheet" href="/base.css"><meta data-workspace-style="/radio.css"><link rel="stylesheet" href="/shared.css"><meta data-workspace-style="/director.css"><link rel="stylesheet" href="/panels.css">';
  const director = loadWorkspaceStyles(f.document, ['/director.css']);
  f.document.querySelector('link[href="/director.css"]').dispatchEvent(new f.dom.window.Event('load'));
  await director;
  const radio = loadWorkspaceStyles(f.document, ['/radio.css']);
  const same = loadWorkspaceStyles(f.document, ['/radio.css']);
  assert.equal(f.document.querySelectorAll('link[href="/radio.css"]').length, 1);
  f.document.querySelector('link[href="/radio.css"]').dispatchEvent(new f.dom.window.Event('error'));
  await Promise.all([assert.rejects(radio, /could not be loaded/), assert.rejects(same, /could not be loaded/)]);
  const retry = loadWorkspaceStyles(f.document, ['/radio.css']);
  f.document.querySelector('link[href="/radio.css"]').dispatchEvent(new f.dom.window.Event('load')); await retry;
  assert.deepEqual([...f.document.querySelectorAll('link')].map(node => node.getAttribute('href')), ['/base.css', '/radio.css', '/shared.css', '/director.css', '/panels.css']);
  await loadWorkspaceStyles(f.document, ['/director.css', '/radio.css']);
  assert.equal(f.document.querySelectorAll('link').length, 5);
  await assert.rejects(loadWorkspaceStyles(f.document, ['/missing.css']), /position is missing/);
});

test('the actual shell startup graph excludes all three experimental modules and reserves their original CSS order', async context => {
  const root = fileURLToPath(new URL('..', import.meta.url)), visited = new Set();
  const { metafile } = await build({ absWorkingDir: root, entryPoints: ['src/app.js'], bundle: true,
    write: false, metafile: true, format: 'esm', platform: 'browser', external: ['/public/*'], logLevel: 'silent' });
  function walk(file) {
    if (visited.has(file)) return; visited.add(file);
    for (const item of metafile.inputs[file]?.imports || []) {
      if (!item.external && item.kind !== 'dynamic-import') walk(item.path);
    }
  }
  walk('src/app.js');
  for (const name of ['composer-director.js', 'composer-music-video.js', 'composer-radio.js']) {
    assert.equal(visited.has('src/' + name), false, name + ' must remain outside the startup import graph');
  }
  const source = await readFile(resolve(root, 'index.html'), 'utf8'), dom = new JSDOM(source);
  context.after(() => dom.window.close());
  const head = [...dom.window.document.head.children];
  const position = name => head.findIndex(node => node.getAttribute('href') === '/src/' + name || node.dataset.workspaceStyle === '/src/' + name);
  for (const name of ['composer-director.css', 'composer-music-video.css', 'composer-radio.css', 'studio-radio.css']) {
    assert.ok(dom.window.document.querySelector('[data-workspace-style="/src/' + name + '"]'));
    assert.equal(dom.window.document.querySelector('link[href="/src/' + name + '"]'), null);
  }
  assert.ok(position('composer-music.css') < position('composer-music-video.css'));
  assert.ok(position('composer-music-video.css') < position('composer-radio.css'));
  assert.ok(position('composer-radio.css') < position('composer-voice.css'));
  assert.ok(position('studio-music.css') < position('studio-radio.css'));
  assert.ok(position('studio-radio.css') < position('studio-comfy.css'));
  assert.ok(position('studio-dialogs.css') < position('composer-director.css'));
  assert.ok(position('composer-director.css') < position('panel-layout.css'));
});
