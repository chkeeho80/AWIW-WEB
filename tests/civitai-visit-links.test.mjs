import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { civitaiVisitUrl, mapCivitaiVisitLinks, mountCivitaiVisitLinks } from '../src/civitai-visit-links.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
test('visit preference preserves exact page identity, query and fragment in both directions', () => {
  for (const path of ['/', '/models/25?modelVersionId=77#images', '/images/10', '/posts/31769110', '/articles/15', '/user/a%20b', '/collections/5205910', '/changelog?id=99']) {
    assert.equal(civitaiVisitUrl('https://civitai.com' + path, 'civitai.red'), 'https://civitai.red' + path);
    assert.equal(civitaiVisitUrl('https://civitai.red' + path, 'civitai.com'), 'https://civitai.com' + path);
  }
  assert.equal(civitaiVisitUrl('https://civitai.red/posts/2', 'invalid'), 'https://civitai.com/posts/2');
});

test('API, download, upload, media, other hosts and unsafe URLs never change', () => {
  for (const url of ['https://civitai.com/api/v1/models', 'https://civitai.com/api/download/models/7?token=unchanged',
    'https://civitai.com/download/models/7', 'https://civitai.com/login', 'https://image.civitai.com/a/original=true/a.png',
    'https://upload.civitai.com/file', 'https://civitai.com.evil.test/posts/2', 'https://civitai.com@evil.test/posts/2',
    'http://civitai.com/posts/2', 'https://civitai.com:8443/posts/2', '/api/civitai/media/abc', 'javascript:alert(1)']) {
    assert.equal(civitaiVisitUrl(url, 'civitai.red'), url);
  }
});

test('result projection updates nested visit fields without changing stored authored data or input', () => {
  const authored = { url: 'https://civitai.com/posts/8', text: 'https://civitai.com/posts/8' };
  const original = { result: { remote: { pageUrl: 'https://civitai.com/posts/9' } },
    items: [{ source: { pageUrl: 'https://civitai.com/images/10' }, url: 'https://civitai.com/api/download/models/7' }],
    settings: authored, metadata: authored, description: authored.text, text: authored.text };
  const snapshot = structuredClone(original), result = mapCivitaiVisitLinks(original, 'civitai.red');
  assert.equal(result.result.remote.pageUrl, 'https://civitai.red/posts/9');
  assert.equal(result.items[0].source.pageUrl, 'https://civitai.red/images/10');
  assert.equal(result.items[0].url, snapshot.items[0].url);
  assert.deepEqual(result.settings, authored); assert.deepEqual(result.metadata, authored);
  assert.equal(result.description, snapshot.description); assert.equal(result.text, snapshot.text);
  assert.deepEqual(original, snapshot);
});

function fixture(t, fetchImpl) {
  const dom = new JSDOM('<main><a id="visit" href="https://civitai.com/posts/31769110">Open draft</a><a id="download" href="https://civitai.com/api/download/models/7">Download</a></main>', { url: 'http://127.0.0.1:4173' });
  const controller = new AbortController(), ui = mountCivitaiVisitLinks({ root: dom.window.document, fetchImpl, signal: controller.signal });
  t.after(() => { controller.abort(); dom.window.close(); });
  return { dom, doc: dom.window.document, ui, controller };
}

test('one browser policy applies stored selection, new links, same-window save and other-browser focus refresh', async t => {
  let stored = 'civitai.red', calls = 0;
  const f = fixture(t, async () => { calls++; return Response.json({ preferredDomain: stored }); });
  await tick();
  assert.equal(f.doc.querySelector('#visit').href, 'https://civitai.red/posts/31769110');
  assert.equal(f.doc.querySelector('#download').href, 'https://civitai.com/api/download/models/7');
  f.doc.querySelector('main').insertAdjacentHTML('beforeend', '<a id="new" href="https://civitai.com/user/creator">Creator</a>');
  await tick(); assert.equal(f.doc.querySelector('#new').href, 'https://civitai.red/user/creator');
  f.doc.dispatchEvent(new f.dom.window.CustomEvent('awiw:civitai-settings-changed', { detail: { preferredDomain: 'civitai.com' } }));
  assert.equal(f.doc.querySelector('#visit').href, 'https://civitai.com/posts/31769110');
  f.dom.window.dispatchEvent(new f.dom.window.Event('focus')); await tick();
  assert.equal(f.doc.querySelector('#visit').href, 'https://civitai.red/posts/31769110');
  assert.equal(calls, 2);
});

test('an earlier settings read cannot replace a newly saved preference', async t => {
  let resolve;
  const f = fixture(t, () => new Promise(done => { resolve = done; }));
  f.doc.dispatchEvent(new f.dom.window.CustomEvent('awiw:civitai-settings-changed', { detail: { preferredDomain: 'civitai.red' } }));
  resolve(Response.json({ preferredDomain: 'civitai.com' })); await tick();
  assert.equal(f.ui.domain, 'civitai.red');
  assert.equal(f.doc.querySelector('#visit').href, 'https://civitai.red/posts/31769110');
});

test('failed refresh keeps the saved visit preference and teardown stops observer and listeners', async t => {
  let failed = false;
  const f = fixture(t, async () => { if (failed) throw Error('offline'); return Response.json({ preferredDomain: 'civitai.red' }); });
  await tick(); failed = true; await f.ui.refresh(); assert.equal(f.ui.domain, 'civitai.red');
  f.controller.abort(); f.doc.querySelector('main').insertAdjacentHTML('beforeend', '<a id="after" href="https://civitai.com/posts/3">After</a>');
  await tick(); assert.equal(f.doc.querySelector('#after').href, 'https://civitai.com/posts/3');
});
