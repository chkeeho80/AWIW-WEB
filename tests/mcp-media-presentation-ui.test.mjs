import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { MEDIA_UI_HTML } from '../mcp/media-ui.mjs';

const revision = 'a'.repeat(64);
const audio = Buffer.from('selected-media-bytes');
const pixels = ['first-native-image', 'second-native-image'].map(value => Buffer.from(value).toString('base64'));
const imageItems = [
  { assetId: 'first', title: 'First original title', label: 'A', mediaType: 'image', imageIndex: 0,
    generation: { modelName: 'recorded/krea2.safetensors', steps: 28, seed: 0, prompt: 'Original common prompt' } },
  { assetId: 'second', title: 'Second original title', label: 'B', mediaType: 'image', imageIndex: 1,
    generation: { modelName: 'recorded/flux3.safetensors', steps: 4, seed: 7, prompt: 'Original common prompt' } },
];
const audioItem = { assetId: 'music', title: 'Saved music', mediaType: 'audio', bytes: audio.length,
  mimeType: 'audio/mpeg', revision, chunkBytes: 1024 * 1024 };
const nativeImages = () => pixels.map(data => ({ type: 'image', mimeType: 'image/webp', data }));
const settle = async () => { for (let i = 0; i < 5; i++) await tick(); };

function widget(t) {
  let win;
  const calls = [], messages = [], loads = [], revoked = [], layout = { height: 190 };
  const reply = data => win.dispatchEvent(new win.MessageEvent('message', { source: win.parent, data }));
  const dom = new JSDOM(MEDIA_UI_HTML, { runScripts: 'dangerously', url: 'https://widget.example.test/', beforeParse(window) {
    win = window;
    window.Element.prototype.getBoundingClientRect = function () { return { height: this.id === 'results' ? layout.height : 0 }; };
    Object.defineProperty(window.Element.prototype, 'scrollHeight', { configurable: true, get() { return this.id === 'results' ? layout.height : 900; } });
    window.Blob = Blob;
    window.URL.createObjectURL = () => 'blob:https://widget.example.test/selected';
    window.URL.revokeObjectURL = value => revoked.push(value);
    window.HTMLMediaElement.prototype.load = function () { loads.push(this.tagName); };
    window.openai = { async callTool(name, args) {
      calls.push({ name, args });
      const bytes = audio.subarray(args.offset, args.offset + args.length);
      return { _meta: { awiwMediaChunk: { ...args, length: bytes.length, data: bytes.toString('base64') } } };
    } };
    window.postMessage = message => {
      messages.push(message);
      if (message.method === 'ui/initialize') queueMicrotask(() => reply({ jsonrpc: '2.0', id: message.id, result: {} }));
    };
  } });
  t.after(() => { win.dispatchEvent(new win.Event('pagehide')); dom.window.close(); });
  return { win, calls, messages, loads, revoked, layout,
    render(data, content, meta) { reply({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: { data }, content, _meta: meta } }); },
    globals(data, content) { win.dispatchEvent(new win.CustomEvent('openai:set_globals', { detail: { globals: {
      toolOutput: { data }, toolResponseMetadata: { mcp_tool_result: { structuredContent: { data }, content } },
    } } })); },
  };
}

// JSDOM has no pixel layout or responsive viewport. Read the actual stylesheet
// cascade at each host width to check which grid rule is eligible, rather than
// treating a rendered class name as proof that a single item uses the row.
function responsiveStyle(node, property, width) {
  let value = '';
  function visit(rules) {
    for (const rule of rules) {
      if (rule.conditionText) {
        const minimum = /\(min-width:\s*(\d+)px\)/.exec(rule.conditionText);
        if (minimum && width >= Number(minimum[1])) visit(rule.cssRules);
      } else if (rule.selectorText && node.matches(rule.selectorText)) {
        value = rule.style.getPropertyValue(property) || value;
      }
    }
  }
  for (const sheet of node.ownerDocument.styleSheets) visit(sheet.cssRules);
  return value;
}

test('AI groups and member order are independent from authoritative native image order and recorded metadata', async t => {
  const f = widget(t); await settle();
  const presentation = { title: '요청에 맞춘 비교', description: '관찰한 차이로 묶었어요.', groups: [
    { title: '선명한 결과', description: '비교에서 먼저 볼 이미지', layout: 'list', items: [{ assetId: 'second', caption: '유리 표면이 더 또렷해요.' }] },
    { title: '분위기 중심', layout: 'grid', items: [{ assetId: 'first', caption: '차분하고 어두운 분위기예요.' }] },
  ] };
  f.render({ items: imageItems, presentation }, nativeImages());
  const doc = f.win.document, cards = [...doc.querySelectorAll('.card')], groups = [...doc.querySelectorAll('.media-group')];
  assert.equal(doc.querySelector('h1').textContent, presentation.title);
  assert.equal(doc.querySelectorAll('.presentation-note').length, 1);
  assert.equal(doc.querySelector('.presentation-note').textContent, 'AI 구성');
  assert.deepEqual(groups.map(group => group.querySelector('h2').textContent), ['선명한 결과', '분위기 중심']);
  assert.deepEqual(cards.map(card => card.dataset.assetId), ['second', 'first']);
  assert.deepEqual(cards.map(card => card.querySelector('img').src), [pixels[1], pixels[0]].map(data => 'data:image/webp;base64,' + data));
  assert.deepEqual(cards.map(card => card.querySelector('.model').textContent), ['flux3.safetensors', 'krea2.safetensors']);
  assert.deepEqual(cards.map(card => card.querySelector('h2').textContent), ['B · Second original title', 'A · First original title']);
  assert.match(cards[0].querySelector('.settings-brief').textContent, /4 steps.*Seed 7/);
  assert.equal(cards[0].querySelector('.prompt-text').textContent, 'Original common prompt');
  assert.equal(cards[0].querySelector('.ai-caption-label').textContent, 'AI 설명');
  assert.match(cards[0].querySelector('.ai-caption').textContent, /유리 표면이 더 또렷/);
  assert.equal(f.calls.length, 0, 'composition uses existing results without AV loading or generation');
});

test('presentation text is rendered as text and cannot inject links, actions or replacement authoritative metadata', async t => {
  const f = widget(t); await settle();
  const markup = '<a href="https://untrusted.test" onclick="alert(1)">fake model</a>';
  f.render({ items: imageItems, presentation: { title: markup, description: markup, groups: [
    { title: markup, description: markup, layout: 'auto', items: [{ assetId: 'first', caption: markup }, { assetId: 'second' }] },
  ] } }, nativeImages());
  const doc = f.win.document;
  assert.equal(doc.querySelector('h1').textContent, markup);
  assert.equal(doc.querySelector('.group-description').textContent, markup);
  assert.ok(doc.querySelector('.ai-caption').textContent.endsWith(markup));
  assert.equal(doc.querySelector('a,[onclick],[href]'), null);
  assert.deepEqual([...doc.querySelectorAll('.model')].map(node => node.textContent), ['krea2.safetensors', 'flux3.safetensors']);
});

test('UI-only composed results hydrate selected metadata images after grouping independently from native content', async t => {
  const f = widget(t); await settle();
  const data = { items: imageItems, presentation: { groups: [
    { title: '먼저 볼 결과', layout: 'list', items: [{ assetId: 'second', revision }] },
    { title: '다음 결과', layout: 'list', items: [{ assetId: 'first', revision }] },
  ] } };
  f.render(data, undefined, { awiwMedia: { images: {
    first: { mimeType: 'image/webp', data: pixels[0] }, second: { mimeType: 'image/webp', data: pixels[1] },
  } } });
  const cards = [...f.win.document.querySelectorAll('.card')];
  assert.deepEqual(cards.map(card => card.dataset.assetId), ['second', 'first']);
  assert.deepEqual(cards.map(card => card.querySelector('img').src), [pixels[1], pixels[0]].map(data => 'data:image/webp;base64,' + data));
  assert.deepEqual(cards.map(card => card.querySelector('.model').textContent), ['flux3.safetensors', 'krea2.safetensors']);
  assert.equal(f.calls.length, 0, 'a UI-only presentation reuses its selected bytes without asking for new model content');
});

test('layout choices support automatic image comparison, explicit mixed grids and one-column lists', async t => {
  const f = widget(t); await settle();
  const third = { ...audioItem, assetId: 'music3' }, fourth = { ...audioItem, assetId: 'music4' };
  f.render({ items: [...imageItems, third, fourth], presentation: { groups: [
    { layout: 'auto', items: [{ assetId: 'first' }, { assetId: 'second' }] },
    { layout: 'grid', items: [{ assetId: 'music3' }] },
    { layout: 'list', items: [{ assetId: 'music4' }] },
  ] } }, nativeImages());
  const grids = [...f.win.document.querySelectorAll('.group-items')];
  assert.deepEqual(grids.map(node => node.className), ['group-items layout-auto multiple-items image-only', 'group-items layout-grid', 'group-items layout-list']);
  assert.deepEqual(grids.map(node => responsiveStyle(node, 'grid-template-columns', 700)), ['repeat(2,minmax(0,1fr))', 'minmax(0,1fr)', 'minmax(0,1fr)']);
  assert.equal(f.win.document.querySelectorAll('[autoplay]').length, 0);
  assert.equal(f.calls.length, 0);
});

test('single results fill their group at narrow and wide chat widths, including explicitly requested grids', async t => {
  const f = widget(t); await settle();
  f.render({ items: imageItems, presentation: { groups: [
    { title: 'Single automatic image', layout: 'auto', items: [{ assetId: 'second', caption: 'Selected result' }] },
    { title: 'Single grid image', layout: 'grid', items: [{ assetId: 'first' }] },
  ] } }, nativeImages());
  const doc = f.win.document, grids = [...doc.querySelectorAll('.group-items')];
  for (const width of [320, 700, 1200]) {
    assert.deepEqual(grids.map(grid => responsiveStyle(grid, 'grid-template-columns', width)), ['minmax(0,1fr)', 'minmax(0,1fr)'],
      `each single-result group uses its whole row at ${width}px instead of reserving an empty second column`);
  }
  const cards = [...doc.querySelectorAll('.card')];
  assert.deepEqual(cards.map(card => card.dataset.assetId), ['second', 'first']);
  assert.deepEqual(cards.map(card => card.querySelector('.model').textContent), ['flux3.safetensors', 'krea2.safetensors']);
  assert.deepEqual(cards.map(card => card.querySelector('img').src), [pixels[1], pixels[0]].map(data => 'data:image/webp;base64,' + data));
  assert.match(cards[0].querySelector('.ai-caption').textContent, /Selected result/);
  const image = cards[0].querySelector('img');
  assert.equal(responsiveStyle(image, 'width', 700), '100%');
  assert.equal(responsiveStyle(image, 'height', 700), 'auto');
  assert.equal(responsiveStyle(image, 'object-fit', 700), 'contain', 'portrait and landscape media retain their aspect ratio');
  assert.equal(f.calls.length, 0, 'sizing existing results never generates or fetches additional media');
});

test('multi-result comparison becomes two columns only when the host is wide, while lists stay full width', async t => {
  const f = widget(t); await settle();
  for (const layout of ['auto', 'grid', 'list']) {
    f.render({ items: imageItems, presentation: { groups: [{ layout, items: [{ assetId: 'first' }, { assetId: 'second' }] }] } }, nativeImages());
    const grid = f.win.document.querySelector('.group-items');
    assert.equal(responsiveStyle(grid, 'grid-template-columns', 320), 'minmax(0,1fr)');
    assert.equal(responsiveStyle(grid, 'grid-template-columns', 679), 'minmax(0,1fr)');
    assert.equal(responsiveStyle(grid, 'grid-template-columns', 700), layout === 'list' ? 'minmax(0,1fr)' : 'repeat(2,minmax(0,1fr))');
    assert.deepEqual([...grid.querySelectorAll('.card')].map(card => card.dataset.assetId), ['first', 'second']);
  }
  const doc = f.win.document;
  for (const node of [doc.documentElement, doc.body, doc.getElementById('results'), doc.querySelector('.group-items'), doc.querySelector('.card')]) {
    assert.equal(responsiveStyle(node, 'height', 700), '', 'no fixed-height preview panel introduces a second vertical scroll region');
    assert.equal(responsiveStyle(node, 'overflow', 700), '', 'content stays naturally sized without a nested scroller or clipping');
    assert.equal(responsiveStyle(node, 'overflow-y', 700), '');
  }
  assert.equal(f.calls.length, 0);
});

test('legacy selected-result payloads retain automatic cards and image comparison without an AI composition header', async t => {
  const f = widget(t); await settle();
  f.render({ items: imageItems }, nativeImages());
  const doc = f.win.document, root = doc.getElementById('results');
  assert.equal(root.classList.contains('comparison'), true);
  assert.equal(doc.querySelector('.media-group,.presentation-header,.ai-caption'), null);
  assert.deepEqual([...root.children].map(node => node.dataset.assetId), ['first', 'second']);
  assert.equal(doc.querySelectorAll('img').length, 2);
});

test('late native image hydration and repeated host events preserve loaded AV and open metadata within a composed result', async t => {
  const f = widget(t); await settle();
  const data = { items: [...imageItems, audioItem], presentation: { groups: [
    { title: 'Listen first', layout: 'list', items: [{ assetId: 'music' }] },
    { title: 'Then compare', layout: 'auto', items: [{ assetId: 'second' }, { assetId: 'first' }] },
  ] } };
  f.render(data);
  const doc = f.win.document, player = doc.querySelector('audio'), details = doc.querySelector('details');
  details.open = true;
  doc.querySelector('button').click(); await settle();
  assert.equal(f.calls.length, 1); assert.equal(f.loads.length, 1); assert.equal(player.hidden, false);
  const cards = [...doc.querySelectorAll('.card')], source = player.src;
  f.render(structuredClone(data), nativeImages());
  f.globals(structuredClone(data), nativeImages()); await settle();
  assert.equal(doc.querySelector('audio'), player); assert.equal(player.src, source);
  assert.deepEqual([...doc.querySelectorAll('.card')], cards);
  assert.equal(details.open, true); assert.equal(f.loads.length, 1); assert.equal(f.calls.length, 1);
  assert.equal(f.revoked.length, 0);
  assert.deepEqual([...doc.querySelectorAll('img')].map(node => node.src), [pixels[1], pixels[0]].map(data => 'data:image/webp;base64,' + data));
});

test('changing only the presentation updates groups and captions rather than treating the result as a duplicate', async t => {
  const f = widget(t); await settle();
  const data = { items: imageItems, presentation: { groups: [
    { title: 'Before', layout: 'list', items: [{ assetId: 'first' }, { assetId: 'second' }] },
  ] } };
  f.render(data, nativeImages());
  const changed = structuredClone(data);
  changed.presentation.groups[0] = { title: 'After', layout: 'grid', items: [{ assetId: 'second', caption: '이 결과를 먼저 보세요.' }, { assetId: 'first' }] };
  f.render(changed, nativeImages());
  const doc = f.win.document;
  assert.equal(doc.querySelector('.media-group>h2').textContent, 'After');
  assert.deepEqual([...doc.querySelectorAll('.card')].map(node => node.dataset.assetId), ['second', 'first']);
  assert.equal(doc.querySelector('img').src, 'data:image/webp;base64,' + pixels[1]);
  assert.match(doc.querySelector('.ai-caption').textContent, /이 결과를 먼저 보세요/);
  f.layout.height = 420;
  const details = doc.querySelector('details'); details.open = true; details.dispatchEvent(new f.win.Event('toggle'));
  assert.equal(f.messages.filter(row => row.method === 'ui/notifications/size-changed').at(-1).params.height, 420);
});
