import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { renderVideoDurationGuidance } from '../src/composer-video-guidance-view.js';
import { videoGenerationView } from '../src/composer-video-generation.js';
import { composerVideoGuidanceMessages } from '../src/locales/composer-video-guidance.js';
import { setLocale } from '../src/i18n.js';

const GiB = 1073741824;
const guidance = () => ({
  environment: { id: 'execution-env', name: 'Built-in ComfyUI', checkedAt: '2026-10-17T01:00:00Z', hardware: { gpuName: 'Example GPU', vramBytes: 16 * GiB, vramFreeBytes: 10 * GiB, ramBytes: 64 * GiB, ramFreeBytes: 40 * GiB, deviceType: 'cuda' } },
  current: { width: 640, height: 384, fps: 24, frames: 241, seconds: 241 / 24, requestedSeconds: 10, generateAudio: false, memoryMode: 'balanced' },
  appRange: { minSeconds: 9 / 24, maxSeconds: 241 / 24, minFrames: 9, maxFrames: 241, fps: 24 },
  model: { kind: 'ltx-fast', minSeconds: null, maxSeconds: 20, sourceUrl: 'https://ltx.io/model/ltx-2-3', appliesToCurrentPath: false },
  recommendation: null,
  verified: { matching: [], historical: [], maxSeconds: null },
  status: 'unverified', notes: ['history-not-maximum', 'extension-not-connected'],
});
const documentFor = value => new JSDOM(renderVideoDurationGuidance(value)).window.document;
const deepFreeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); } return value; };

test('duration guidance leads with the request and separates preset, official scope and unavailable recommendations', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value = deepFreeze(guidance()), before = structuredClone(value), document = documentFor(value), text = document.body.textContent;
  assert.equal(document.querySelector('details').open, false);
  assert.equal(document.querySelector('details').dataset.cvDetail, 'duration-guidance');
  assert.match(text, /0\.38–10\.04 s · 9–241 frames at 24 fps/);
  assert.match(text, /LTX Fast family workflow · up to 20 s/);
  assert.match(text, /not a support guarantee for the selected checkpoint and generation workflow.*does not change the current preset range/);
  assert.equal(document.querySelector('.cv-duration-guidance-request strong').textContent, 'Requested 10 s · 640 × 384 · 24 fps');
  assert.equal(document.querySelector('.cv-duration-guidance-request span').textContent, 'Not yet verified at these settings');
  assert.match(document.querySelector('.cv-duration-guidance-machine + p').textContent, /No recommended length data for this hardware and settings/);
  assert.equal(document.querySelector('summary').textContent, 'Length & hardware');
  assert.match(text, /Requested 10 s → 10\.04 s · 241 frames/);
  assert.match(text, /Longer video extension is not connected/);
  assert.equal(document.querySelector('[data-cv-action=guidance-apply-start]'), null);
  assert.equal(document.querySelector('.cv-duration-guidance-recommendation'), null);
  assert.deepEqual([...document.querySelectorAll('[data-cv-action]')].map(node => node.dataset.cvAction), ['guidance-refresh']);
  assert.deepEqual(value, before);
});

test('out-of-range requests never appear as a shorter generation or frame-rounding adjustment', t => {
  setLocale('en');t.after(() => setLocale('en'));
  for (const seconds of [241 / 24, 1441 / 24]) {
    const value = guidance();value.current.requestedSeconds = 60;value.current.seconds = seconds;value.current.frames = Math.round(seconds * 24);value.status = 'outside-preset';
    const document = documentFor(value);
    assert.equal(document.querySelector('.cv-duration-guidance-request strong').textContent, 'Requested 60 s · 640 × 384 · 24 fps');
    assert.match(document.querySelector('.cv-duration-guidance-adjustment').textContent, /Requested 60 s exceeds this app’s 10\.04 s single-generation limit.*workflow limit, not the model’s or computer’s absolute limit/);
    assert.doesNotMatch(document.body.textContent, /60 s →/);
    assert.equal(document.querySelector('[data-cv-action=guidance-apply-start]'), null);
  }
  const value = guidance();value.status = 'outside-preset';value.current.requestedSeconds = .1;
  assert.match(documentFor(value).querySelector('.cv-duration-guidance-adjustment').textContent, /allows 0\.38–10\.04 s per generation/);
});

test('frame rounding is explained only within the current app range', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value = guidance();value.current.requestedSeconds = 60;value.current.seconds = 1441 / 24;value.current.frames = 1441;
  value.appRange.maxSeconds = 2401 / 24;value.appRange.maxFrames = 2401;
  assert.match(documentFor(value).querySelector('.cv-duration-guidance-adjustment').textContent, /Requested 60 s → 60\.04 s · 1441 frames/);
});

test('large native bounds stay in technical details and do not become a recommended or hardware-supported maximum', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value=guidance();value.current.requestedSeconds=60;value.current.frames=1441;value.current.seconds=1441/24;
  value.appRange={kind:'node-input',audioLimited:false,minFrames:1,maxFrames:16377,minSeconds:1/24,maxSeconds:16377/24,fps:24};
  value.notes.push('beyond-model-guidance');const document=documentFor(value),aside=document.querySelector('aside');
  assert.equal(aside.dataset.status,'unverified');assert.match(aside.querySelector('.cv-duration-guidance-request').textContent,/Requested 60 s/);
  const expanded=aside.querySelector('details');assert.equal(expanded.open,false);
  assert.match(expanded.textContent,/Node input range.*682\.38 s/);assert.match(expanded.textContent,/Technical bounds.*not a recommended duration/);
  assert.doesNotMatch([...aside.children].filter(node=>node.tagName!=='DETAILS').map(node=>node.textContent).join(' '),/682\.38|16377/);
  assert.match(aside.textContent,/goes beyond the official model-family guidance \(20 s\)/);assert.equal(aside.querySelector('[data-cv-action=guidance-apply-start]'),null);
});

test('a long audio-enabled request names the narrower audio input bound without shortening the request', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value=guidance();value.current.requestedSeconds=60;value.current.frames=1441;value.current.seconds=1441/24;value.current.generateAudio=true;value.status='outside-preset';
  value.appRange={kind:'node-input',audioLimited:true,minFrames:1,maxFrames:993,minSeconds:1/24,maxSeconds:993/24,fps:24};
  let document=documentFor(value);assert.match(document.querySelector('.cv-duration-guidance-adjustment').textContent,/Requested 60 s exceeds the generated-audio input limit of 41\.38 s \(993 frames\).*request has not been shortened/);
  assert.doesNotMatch(document.body.textContent,/60 s →/);
  value.appRange=null;value.notes.push('audio-input-unavailable');document=documentFor(value);
  assert.match(document.querySelector('.cv-duration-guidance-adjustment').textContent,/audio nodes do not provide a compatible frame and FPS range/);
});

test('legacy estimated-start recommendations and status codes never expose an invented length', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value = guidance();value.recommendation = { frames: 49, seconds: 49 / 24, basis: 'initial-preset', memoryMode: 'conservative' };value.status = 'above-start';
  const document = documentFor(value);
  assert.equal(document.querySelector('aside').dataset.status, 'unverified');
  assert.equal(document.querySelector('[data-cv-action=guidance-apply-start]'), null);
  assert.equal(document.querySelector('.cv-duration-guidance-request span').textContent, 'Not yet verified at these settings');
  assert.match(document.querySelector('.cv-duration-guidance-machine + p').textContent, /No recommended length data/);
  assert.equal(document.querySelector('summary').textContent, 'Length & hardware');
  assert.doesNotMatch(document.body.textContent, /2\.04|Suggested start|suggested start|640 × 384 preset|also sets memory mode/);
});

test('matching completions and older records with unverified hardware stay distinct and never become a supported maximum', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value = guidance();
  value.recommendation = { frames: 121, seconds: 121 / 24, basis: 'matching-run', memoryMode: 'balanced' };
  value.verified = { matching: [{ promptId: 'matching', seconds: 121 / 24, finishedAt: '2026-10-17T00:00:00Z' }], historical: [{ promptId: 'older', seconds: 361 / 24, finishedAt: '2026-10-01T00:00:00Z' }], maxSeconds: 121 / 24 };
  value.status = 'observed';
  const document = documentFor(value), sections = [...document.querySelectorAll('.cv-duration-guidance-evidence')];
  assert.match(document.body.textContent, /Completed length · 5\.04 s/);
  assert.equal(document.querySelector('[data-cv-action=guidance-apply-start]').textContent, 'Use 5.04 s');
  assert.doesNotMatch(document.body.textContent, /Suggested start/);
  assert.match(sections[0].textContent, /Matching completed runs.*5\.04 s/);
  assert.doesNotMatch(sections[0].textContent, /15\.04 s/);
  assert.match(sections[1].textContent, /Earlier runs · hardware not verified.*do not verify the current hardware.*15\.04 s/);
  assert.match(document.body.textContent, /not a maximum supported length/);
  assert.doesNotMatch(document.body.textContent, /promptId|matching-run|initial-preset/);
});

test('zero free memory remains visible while absent hardware and unavailable ranges remain unknown', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value = guidance();
  value.environment.hardware.vramFreeBytes = 0;value.environment.hardware.ramFreeBytes = null;
  let text = documentFor(value).body.textContent;
  assert.match(text, /16 GiB total · 0 GiB free/);
  assert.match(text, /System memory64 GiB total/);
  value.environment = {};value.appRange = null;value.recommendation = null;value.model = { kind: 'unknown' };value.status = 'unknown-hardware';
  const document = documentFor(value);text = document.body.textContent;
  assert.match(text, /Execution environment unknown · GPU unknown/);
  assert.match(text, /No duration range is available/);
  assert.match(text, /Hardware not verified/);
  assert.doesNotMatch(text, /NaN|undefined|null|0 GiB/);
  assert.equal(document.querySelector('[data-cv-action=guidance-apply-start]'), null);
});

test('official example and training range copy do not imply a computer-specific maximum', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value = guidance();
  value.model = { kind: 'wan-default', minSeconds: null, maxSeconds: 81 / 16, appliesToCurrentPath: false };
  let text = documentFor(value).body.textContent;
  assert.match(text, /Wan default example · 5\.06 s/);assert.match(text, /An example length, not a maximum supported duration/);
  value.model = { kind: 'h3-trained', minSeconds: 124 / 24, maxSeconds: 362 / 24, appliesToCurrentPath: true };
  text = documentFor(value).body.textContent;
  assert.match(text, /H3 training range · 5\.17–15\.08 s/);assert.match(text, /not the maximum this computer can run/);
  value.model.appliesToCurrentPath = false;text = documentFor(value).body.textContent;
  assert.match(text, /not a support guarantee for the selected checkpoint/);assert.doesNotMatch(text, /different workflow/);
});

test('a memory-mode change is explained before applying an observed completed length', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value = guidance();value.recommendation = { frames: 121, seconds: 121 / 24, basis: 'matching-run', memoryMode: 'conservative' };
  value.verified.matching = [{ promptId: 'matching', seconds: 121 / 24 }];
  let document = documentFor(value);
  assert.match(document.querySelector('.cv-duration-guidance-recommendation').textContent, /Using this length also sets memory mode to Lower memory/);
  assert.match(document.querySelector('.cv-duration-guidance-facts').textContent, /Current memory modeBalanced/);
  value.current.memoryMode = 'conservative';document = documentFor(value);
  assert.doesNotMatch(document.querySelector('.cv-duration-guidance-recommendation').textContent, /also sets memory mode/);
  assert.match(document.querySelector('.cv-duration-guidance-facts').textContent, /Current memory modeLower memory/);
});

test('rendering escapes hardware and environment names, rejects unsafe source links and keeps unknown status codes out of the UI', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const value = guidance();
  value.environment.name = '<img src=x onerror=bad>';value.environment.hardware.gpuName = '<script>bad()</script>';
  value.model.sourceUrl = 'javascript:bad()';value.status = '<script>bad()</script>';value.notes.push('internal-future-code');
  const document = documentFor(value);
  assert.equal(document.querySelector('img,script,a'), null);
  assert.match(document.body.textContent, /<img src=x onerror=bad>/);
  assert.equal(document.querySelector('aside').dataset.status, 'unverified');
  assert.doesNotMatch(document.body.textContent, /internal-future-code|composerVideoGuidance\./);
  value.model.sourceUrl = 'https://ltx.io/model/ltx-2-3';
  const link = documentFor(value).querySelector('a');assert.equal(link.href, value.model.sourceUrl);assert.equal(link.rel, 'noopener noreferrer');
});

test('English and Korean guidance are complete and keep interpolation fields aligned', t => {
  t.after(() => setLocale('en'));
  const { en, ko } = composerVideoGuidanceMessages;
  assert.deepEqual(Object.keys(en).sort(), Object.keys(ko).sort());
  for (const key of Object.keys(en)) {
    assert.equal(typeof ko[key], 'string');assert.ok(ko[key].length);
    assert.deepEqual([...en[key].matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort(), [...ko[key].matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort(), key);
  }
  setLocale('ko');const value = guidance();value.notes = Object.keys(en).filter(key => key.startsWith('note_')).map(key => key.slice(5));
  const text = documentFor(value).body.textContent;
  assert.match(text, /영상 길이와 하드웨어/);assert.match(text, /이 사양·설정의 권장 길이 자료 없음/);
  assert.match(text, /현재 선택한 체크포인트와 생성 경로/);assert.match(text, /하드웨어 새로 확인/);
  assert.doesNotMatch(text, /composerVideoGuidance\.|Suggested start|Official source|Longer video extension/);
  value.current.requestedSeconds = 60;value.current.seconds = 1441 / 24;value.status = 'outside-preset';
  const requestedDocument = documentFor(value);
  assert.match(requestedDocument.querySelector('.cv-duration-guidance-request').textContent, /^요청 60초/);
  assert.match(requestedDocument.querySelector('.cv-duration-guidance-adjustment').textContent, /요청 60초는 현재 앱의 단일 생성 상한 10\.04초.*모델이나 PC의 절대 상한은 아닙니다/);
  assert.doesNotMatch(requestedDocument.body.textContent, /60초 →/);
  assert.equal(renderVideoDurationGuidance(null), '');
});

test('the real timing wrapper spans every size-and-duration track and keeps the closed guidance compact', t => {
  setLocale('en');t.after(() => setLocale('en'));
  const draft = { recipeId: 'ltx23', mode: 'text', prompt: '', negativePrompt: '', width: 640, height: 384, frames: 49, fps: 24, steps: 20, cfg: 3, output: { format: 'mp4' } };
  const markup = videoGenerationView({ draft, recipe: { id: 'ltx23', modes: ['text'] }, catalog: { recipes: [] }, scene: {}, modelChoice: { html: '', current: { missingFields: [] } }, lengthGuidance: renderVideoDurationGuidance(guidance()), tr: key => key, esc: String, button: () => '', number: () => '', check: () => '', choices: () => '' });
  const dom = new JSDOM(`<html data-ui="studio" data-studio-page="video"><main class="video-studio"><form>${markup}</form></main></html>`);
  t.after(() => dom.window.close());
  const { document } = dom.window;
  for (const file of ['composer-video.css', 'studio-video.css', 'composer-video-guidance.css']) {
    const style = document.createElement('style');
    style.textContent = readFileSync(new URL('../src/' + file, import.meta.url), 'utf8').replace(/^@import[^;]+;/gm, '');
    document.head.append(style);
  }
  const timing = document.querySelector('.cv-generation-timing'), wrapper = timing.querySelector(':scope > [data-cv-length-guidance]'), aside = wrapper.querySelector('aside');
  const style = node => dom.window.getComputedStyle(node);
  assert.equal(style(timing).display, 'grid');
  assert.equal(style(wrapper).gridColumn, '1/-1');
  assert.equal(style(wrapper).minWidth, '0px');
  assert.equal(style(wrapper).width, '100%');
  assert.equal(aside.parentElement, wrapper);
  assert.equal(aside.querySelector('details').open, false);
  const summary = aside.querySelector('summary'), title = summary.querySelector('span');
  assert.equal(style(summary).flexWrap, 'wrap');
  assert.equal(style(title).whiteSpace, 'nowrap');
  assert.equal(style(title).flexShrink, '0');
  assert.equal(style(title).marginLeft, '0px');
  const facts = aside.querySelector('.cv-duration-guidance-facts');
  assert.equal(style(facts).gridTemplateColumns, 'repeat(auto-fit,minmax(min(100%,250px),1fr))');
  assert.equal(style(facts.firstElementChild).minWidth, '0px');
});
