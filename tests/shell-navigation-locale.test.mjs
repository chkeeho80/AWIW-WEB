import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { categories, categoryName, leafName, navigationTitles, navigationGroups, canonicalWorkspaceRoute } from '../src/shell-navigation.js';
import { assetLeavesWithComponents } from '../src/component-preferences.js';
import { setLocale, t, translateDocument } from '../src/i18n.js';

const expected = {
  en: [
    ['Assets', ['Models', 'Components', 'Images', 'Videos', 'Music', 'Prompts']],
    ['Composer', ['Prompt', 'Image', 'Video', 'Music', 'Voice']],
    ['Experimental', ['Film', 'Music Video', 'Radio Drama']],
    ['ComfyUI', ['Launcher', 'Workspace', 'Model Hub', 'Updates', 'Custom Nodes', 'Console']],
    ['Civitai', ['Curate', 'Search', 'Studio', 'Updates']],
    ['Tasks', ['Tasks']], ['Activity', ['Activity']], ['Settings', ['General', 'AI connections', 'Civitai', 'Downloads']],
  ],
  ko: [
    ['자산', ['모델', '보조 모델', '이미지', '영상', '음악', '프롬프트']],
    ['컴포저', ['프롬프트', '이미지', '영상', '음악', '음성']],
    ['실험실', ['필름', '뮤직비디오', '라디오 드라마']],
    ['ComfyUI', ['실행 환경', '작업 공간', '모델 허브', '업데이트', '커스텀 노드', '콘솔']],
    ['Civitai', ['큐레이션', '검색', '스튜디오', '업데이트']],
    ['작업', ['작업']], ['활동 기록', ['활동 기록']], ['설정', ['일반', '외부 AI 연결', 'Civitai', '다운로드']],
  ],
};

test('every navigation label, route heading and browser title follows the selected language', () => {
  try {
    for (const locale of ['en', 'ko']) {
      setLocale(locale);
      assert.deepEqual(categories.map(category => [categoryName(category), category.leaves.map(leafName)]), expected[locale]);
      categories.forEach((category, index) => category.leaves.forEach((leaf, leafIndex) => {
        const [categoryTitle, leaves] = expected[locale][index], pageTitle = leaves[leafIndex];
        const isUtility = ['tasks', 'activity'].includes(category.id);
        assert.deepEqual(navigationTitles(category, leaf), {
          categoryTitle, pageTitle, documentTitle: (isUtility ? [pageTitle, 'AWIW'] : [pageTitle, categoryTitle, 'AWIW']).join(' · '),
        }, `${locale} ${category.id}/${leaf[0]}`);
        assert.notEqual(t('shell.' + leaf[2]), 'shell.' + leaf[2], 'Workspace help must also resolve');
      }));
    }
  } finally { setLocale('en'); }
});

test('language changes retain all route IDs and component visibility choices', () => {
  const routes = [
    ['assets', ['models', 'components', 'images', 'videos', 'music', 'prompts']],
    ['composer', ['prompt', 'image', 'video', 'music', 'voice']],
    ['director', ['film', 'music-video', 'radio']],
    ['comfy', ['launcher', 'workspace', 'model-hub', 'updates', 'custom-nodes', 'console']],
    ['civitai', ['curate', 'search', 'studio', 'updates']],
    ['tasks', ['all']], ['activity', ['all']], ['settings', ['general', 'ai-connections', 'civitai', 'downloads']],
  ];
  try {
    for (const locale of ['ko', 'en', 'ko']) {
      setLocale(locale);
      assert.deepEqual(categories.map(category => [category.id, category.leaves.map(leaf => leaf[0])]), routes);
      assert.deepEqual(assetLeavesWithComponents(categories[0].leaves, false).map(leaf => leaf[0]), ['models', 'images', 'videos', 'music', 'prompts']);
      assert.deepEqual(assetLeavesWithComponents(categories[0].leaves, true).map(leaf => leaf[0]), routes[0][1]);
    }
  } finally { setLocale('en'); }
});

test('Director belongs immediately after Composer and utilities never depend on a fixed category count', () => {
  const groups = navigationGroups();
  assert.deepEqual(groups.workspaces.map(category => category.id), ['assets', 'composer', 'director', 'comfy', 'civitai']);
  assert.deepEqual(groups.utilities.map(category => category.id), ['tasks', 'activity', 'settings']);
  assert.deepEqual(categories.find(category => category.id === 'director').leaves.map(leaf => leaf[0]), ['film', 'music-video', 'radio']);
  const reordered = [categories.at(-1), ...categories.slice(0, -1)];
  const next = navigationGroups(reordered);
  assert.deepEqual(next.workspaces.map(category => category.id), groups.workspaces.map(category => category.id));
  assert.deepEqual(next.utilities.map(category => category.id), ['settings', 'tasks', 'activity']);
  assert.equal(next.workspaces.length + next.utilities.length, categories.length);
});

test('saved Composer MV links retain their exact query when redirected into Experimental', () => {
  assert.equal(canonicalWorkspaceRoute('#composer/music-video?work=kept-work&asset=kept-asset'), 'director/music-video?work=kept-work&asset=kept-asset');
  assert.equal(canonicalWorkspaceRoute('composer/music-video'), 'director/music-video');
  for (const route of ['director/music-video?work=kept-work', 'composer/music', 'composer/video', 'assets/videos?asset=kept-asset', 'composer/music-video-other']) {
    assert.equal(canonicalWorkspaceRoute('#' + route), route);
  }
});

test('static shell labels and accessible navigation names switch together', async testContext => {
  const source = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const dom = new JSDOM(source, {url: 'http://127.0.0.1:4173/'}), original = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {configurable: true, value: dom.window.document});
  testContext.after(() => {
    setLocale('en');
    if (original) Object.defineProperty(globalThis, 'document', original); else delete globalThis.document;
    dom.window.close();
  });
  setLocale('ko'); translateDocument();
  assert.equal(document.documentElement.lang, 'ko');
  assert.equal(document.title, '자산 · AWIW');
  assert.equal(document.querySelector('.skip-link').textContent, '작업 영역으로 건너뛰기');
  assert.equal(document.querySelector('#navigation').getAttribute('aria-label'), '작업 공간');
  assert.equal(document.querySelector('#utility-navigation').getAttribute('aria-label'), '공통 도구');
  assert.equal(document.querySelector('#section-navigation').getAttribute('aria-label'), '세부 기능');
  for (const node of document.querySelectorAll('[data-i18n], [data-i18n-aria-label]')) {
    const key = node.dataset.i18n || node.getAttribute('data-i18n-aria-label');
    assert.notEqual(t(key), key);
  }
  setLocale('en'); translateDocument();
  assert.equal(document.title, 'Assets · AWIW');
  assert.equal(document.querySelector('#navigation').getAttribute('aria-label'), 'Workspaces');
});

test('saved Radio links move to Experimental without changing query context or matching unrelated routes', () => {
  assert.equal(canonicalWorkspaceRoute('#composer/radio?work=existing&asset=audio1'), 'director/radio?work=existing&asset=audio1');
  assert.equal(canonicalWorkspaceRoute('composer/radio'), 'director/radio');
  for (const route of ['director/radio?work=existing', 'composer/radio-other', 'composer/music']) {
    assert.equal(canonicalWorkspaceRoute('#' + route), route);
  }
});
