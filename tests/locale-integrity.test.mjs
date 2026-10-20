import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import vm from 'node:vm';

// Some controllers import message tables; others load modules that register them.
// Check the final merged tables so both paths receive the same coverage checks.
async function localeTables() {
  const folder = new URL('../src/locales/', import.meta.url);
  const tables = new Map();
  for (const filename of (await readdir(folder)).filter(name => name.endsWith('.js'))) {
    const source = await readFile(new URL(filename, folder), 'utf8');
    const registerMessages = (namespace, messages) => {
      const id = `${filename}:${namespace}`;
      if (!tables.has(id)) tables.set(id, { en: {}, ko: {} });
      const table = tables.get(id);
      for (const language of ['en', 'ko']) Object.assign(table[language], messages[language]);
    };
    const exportedTables = [...source.matchAll(/export const (\w+Messages)\b/g)].map(match => match[1]);
    const captureExports = exportedTables.map(name => `;registerMessages('${name}', ${name});`).join('');
    vm.runInNewContext(source.replace(/^import .*$/gm, '').replace(/^export /gm, '') + captureExports,
      { registerMessages, t: () => '' }, { filename });
  }
  assert.ok(tables.size > 0, 'Locale files must provide message tables');
  return tables;
}

const parameters = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

test('every locale table covers both languages and preserves interpolation parameters', async () => {
  for (const [namespace, { en, ko }] of await localeTables()) {
    assert.deepEqual(Object.keys(ko).sort(), Object.keys(en).sort(), `${namespace}: translation coverage`);
    for (const [key, english] of Object.entries(en)) {
      assert.equal(typeof english, 'string', `${namespace}.${key}: English message`);
      assert.equal(typeof ko[key], 'string', `${namespace}.${key}: Korean message`);
      assert.ok(ko[key].trim(), `${namespace}.${key}: Korean message must not be blank`);
      assert.deepEqual(parameters(ko[key]), parameters(english), `${namespace}.${key}: interpolation parameters`);
    }
  }
});

test('Korean menus and instructions use localized workspace names', async () => {
  // Preserve named models and nodes (Qwen Image, LoRA Studio, Model Studio, etc.).
  const englishMenu = /\b(?:Assets|Components|Composer|Compose|Gallery|Models|Prompts|Prompt|Saved|Scratch|Library|Launcher|Workspace|Setup|Console|Curate)\b/u;
  for (const [namespace, { ko }] of await localeTables()) {
    for (const [key, value] of Object.entries(ko)) {
      const uiText = value.replace(/\bPrompt Encoder\b/g, '');
      assert.doesNotMatch(uiText, englishMenu, `${namespace}.${key}: English workspace name in Korean UI`);
      if (key === 'title') assert.doesNotMatch(value, /^(?:Image|Video|Music)$/u, `${namespace}: English page title`);
      // 뮤직비디오 is the established category name; ordinary video stays 영상.
      assert.doesNotMatch(value, /(?<!뮤직)비디오(?!(?:\s*메모리|\s*램|\s*RAM|\s*VRAM))/u, `${namespace}.${key}: use 영상 for ordinary video UI`);
    }
  }
});
