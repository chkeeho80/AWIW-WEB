import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { MEDIA_UI_HTML, MEDIA_UI_URI } from '../mcp/media-ui.mjs';

const revision = 'a'.repeat(64);
const pixels = ['local-image', 'civitai-first-image', 'civitai-second-image'].map(value => Buffer.from(value).toString('base64'));
const local = { assetId: 'image_local', label: 'A', title: 'Saved image', mediaType: 'image', imageIndex: 0,
  generation: { modelName: 'recorded/local-model.safetensors', seed: 5, prompt: 'Recorded prompt' } };
const civitai = (id, imageIndex, label) => ({ resultId: 'civitai_image_' + id, label, title: 'Civitai #' + id,
  mediaType: 'image', revision, imageIndex,
  source: { kind: 'civitai', imageId: id, username: 'registered-creator', baseModel: 'Flux.1 D', pageUrl: 'https://civitai.com/images/' + id } });
const native = () => pixels.map(data => ({ type: 'image', mimeType: 'image/webp', data }));
const audioBytes = Buffer.from('saved-audio-content');
const audio = { assetId: 'saved_music', title: 'Saved music', mediaType: 'audio', bytes: audioBytes.length,
  mimeType: 'audio/mpeg', revision, chunkBytes: 1024 * 1024 };
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };

function widget(t) {
  let win;
  const calls = [], loads = [];
  const reply = data => win.dispatchEvent(new win.MessageEvent('message', { source: win.parent, data }));
  const dom = new JSDOM(MEDIA_UI_HTML, { runScripts: 'dangerously', url: 'https://widget.example.test/', beforeParse(window) {
    win = window;
    window.Element.prototype.getBoundingClientRect = () => ({ height: 220 });
    window.Blob = Blob;
    window.URL.createObjectURL = () => 'blob:https://widget.example.test/selected';
    window.URL.revokeObjectURL = () => {};
    window.HTMLMediaElement.prototype.load = function () { loads.push(this.tagName); };
    window.openai = { async callTool(name, args) {
      calls.push({ name, args });
      const bytes = audioBytes.subarray(args.offset, args.offset + args.length);
      return { _meta: { awiwMediaChunk: { ...args, length: bytes.length, data: bytes.toString('base64') } } };
    } };
    window.postMessage = message => {
      if (message.method === 'ui/initialize') queueMicrotask(() => reply({ jsonrpc: '2.0', id: message.id, result: {} }));
    };
  } });
  t.after(() => { win.dispatchEvent(new win.Event('pagehide')); dom.window.close(); });
  return { win, calls, loads, render(data, content, meta) {
    reply({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { data }, content, _meta: meta } });
  } };
}

test('provider results use the common UI and pair each native image with its result identity', async t => {
  assert.equal(MEDIA_UI_URI, 'ui://awiw/media/v15.html');
  const f = widget(t); await settle();
  f.render({ items: [civitai(11, 1, 'A'), civitai(22, 2, 'B')] }, native());
  const cards = [...f.win.document.querySelectorAll('.card')];
  assert.deepEqual(cards.map(card => card.dataset.resultId), ['civitai_image_11', 'civitai_image_22']);
  assert.ok(cards.every(card => !card.hasAttribute('data-asset-id')));
  assert.deepEqual(cards.map(card => card.querySelector('img').src), pixels.slice(1).map(data => 'data:image/webp;base64,' + data));
  assert.deepEqual(cards.map(card => card.querySelector('.source-facts').textContent), [
    'Civitai · @registered-creator · Flux.1 D', 'Civitai · @registered-creator · Flux.1 D',
  ]);
  assert.equal(f.win.document.getElementById('results').classList.contains('comparison'), true);
  assert.equal(f.win.document.querySelector('button,a,[href]'), null);
  assert.equal(f.calls.length, 0);
});

test('AI presentation reorders and groups selected provider results without changing factual source metadata', async t => {
  const f = widget(t); await settle();
  f.render({ items: [civitai(11, 1, 'A'), civitai(22, 2, 'B')], presentation: { title: '컬렉션에서 고른 결과', groups: [
    { title: '추천', layout: 'list', items: [{ resultId: 'civitai_image_22', caption: '색 대비와 구성이 좋아요.' }] },
    { title: '다른 선택', layout: 'grid', items: [{ resultId: 'civitai_image_11', caption: '부드러운 분위기로 다르게 보여요.' }] },
  ] } }, native());
  const doc = f.win.document, cards = [...doc.querySelectorAll('.card')];
  assert.deepEqual([...doc.querySelectorAll('.media-group>h2')].map(node => node.textContent), ['추천', '다른 선택']);
  assert.deepEqual(cards.map(card => card.dataset.resultId), ['civitai_image_22', 'civitai_image_11']);
  assert.deepEqual(cards.map(card => card.querySelector('img').src), [pixels[2], pixels[1]].map(data => 'data:image/webp;base64,' + data));
  assert.equal(cards[0].querySelector('.ai-caption-label').textContent, 'AI 설명');
  assert.ok(cards[0].querySelector('.ai-caption').textContent.endsWith('색 대비와 구성이 좋아요.'));
  assert.equal(cards[0].querySelector('.source-facts').textContent, 'Civitai · @registered-creator · Flux.1 D');
  assert.equal(cards[0].querySelector('.model,.settings'), null);
});

test('a selected provider subset hydrates UI-only image bytes by resultId', async t => {
  const f = widget(t); await settle();
  const selected = civitai(22, 0, 'B');
  f.render({ items: [selected], presentation: { groups: [
    { title: '한 장 선택', layout: 'list', items: [{ resultId: selected.resultId, revision, caption: '이 결과를 골랐어요.' }] },
  ] } }, undefined, { awiwMedia: { images: { [selected.resultId]: { mimeType: 'image/webp', data: pixels[2] } } } });
  assert.equal(f.win.document.querySelectorAll('.card').length, 1);
  assert.equal(f.win.document.querySelector('img').src, 'data:image/webp;base64,' + pixels[2]);
  assert.equal(f.calls.length, 0);
});

test('local and Civitai results share one group while retaining distinct identities and recorded facts', async t => {
  const f = widget(t); await settle();
  f.render({ items: [local, civitai(11, 1, 'B')], presentation: { groups: [
    { title: '함께 보기', layout: 'auto', items: [{ resultId: 'civitai_image_11' }, { assetId: local.assetId }] },
  ] } }, native());
  const doc = f.win.document, cards = [...doc.querySelectorAll('.card')];
  assert.deepEqual(cards.map(card => card.dataset.resultId ?? card.dataset.assetId), ['civitai_image_11', 'image_local']);
  assert.equal(doc.querySelector('.group-items').className, 'group-items layout-auto multiple-items image-only');
  assert.deepEqual(cards.map(card => card.querySelector('img').src), [pixels[1], pixels[0]].map(data => 'data:image/webp;base64,' + data));
  assert.equal(cards[0].querySelector('.source-facts').textContent, 'Civitai · @registered-creator · Flux.1 D');
  assert.equal(cards[1].querySelector('.model').textContent, 'local-model.safetensors');
  assert.equal(cards[1].querySelector('.prompt-text').textContent, 'Recorded prompt');
});

test('provider source facts and AI captions render as text without arbitrary URLs or HTML actions', async t => {
  const f = widget(t); await settle();
  const item = civitai(11, 1, 'A'), markup = '<img src="https://untrusted.test/a" onerror="alert(1)">';
  item.source.username = markup; item.source.baseModel = markup;
  f.render({ items: [item], presentation: { groups: [
    { layout: 'list', items: [{ resultId: item.resultId, caption: markup }] },
  ] } }, native());
  const doc = f.win.document;
  assert.equal(doc.querySelector('.source-facts').textContent, 'Civitai · @' + markup + ' · ' + markup);
  assert.ok(doc.querySelector('.ai-caption').textContent.endsWith(markup));
  assert.equal(doc.querySelector('a,[href],[onerror]'), null);
  assert.equal(doc.querySelectorAll('img').length, 1);
  assert.ok(doc.querySelector('img').src.startsWith('data:image/webp;base64,'));
});

test('mixing provider images with legacy local audio preserves asset-owned chunk calls and no autoplay', async t => {
  const f = widget(t); await settle();
  const data = { items: [audio, civitai(11, 1, 'A')], presentation: { groups: [
    { title: 'Listen and look', layout: 'list', items: [{ assetId: audio.assetId }, { resultId: 'civitai_image_11' }] },
  ] } };
  f.render(data, native());
  const doc = f.win.document, player = doc.querySelector('audio');
  assert.equal(player.hidden, true); assert.equal(f.calls.length, 0); assert.equal(doc.querySelector('[autoplay]'), null);
  doc.querySelector('button').click(); await settle();
  assert.deepEqual(JSON.parse(JSON.stringify(f.calls)), [{ name: 'awiw_media_chunk', args: { assetId: audio.assetId, revision, offset: 0, length: audioBytes.length } }]);
  assert.equal(player.hidden, false); assert.equal(f.loads.length, 1);
  f.render(structuredClone(data), native());
  assert.equal(doc.querySelector('audio'), player); assert.equal(f.calls.length, 1); assert.equal(f.loads.length, 1);
});
