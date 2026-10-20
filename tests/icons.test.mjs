import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { JSDOM } from 'jsdom';
import { actionIcons, iconNames, iconPath, navigationIcons, renderIcon, renderNavigationIcon, resolveIconName } from '../src/icons.js';
import { renderComposerIconButton } from '../src/composer-controls.js';

test('all registered icons have a local SVG and every local SVG is registered', async () => {
  const directory = new URL('../public/icons/', import.meta.url);
  const files = (await readdir(directory)).filter(name => name.endsWith('.svg')).map(name => name.slice(0,-4)).sort();
  assert.deepEqual([...iconNames].sort(), files);
  for (const name of iconNames) {
    const svg = await readFile(new URL(name + '.svg', directory), 'utf8');
    assert.match(svg, /<svg\s/);
    assert.doesNotMatch(svg, /<script|onload\s*=/i);
  }
});

test('shell and Composer use the same asset resolution, including the formerly missing names', () => {
  for (const name of ['music','video','radio','file','download','save','undo-2','refresh-cw','copy-check']) {
    const dom = new JSDOM(renderIcon(name) + renderComposerIconButton({icon:name,label:'Accessible action'}));
    const images = [...dom.window.document.querySelectorAll('img')];
    assert.ok(images.every(image => image.getAttribute('src') === iconPath(name)));
    assert.notEqual(resolveIconName(name),'circle-help');
    assert.ok(images.every(image => image.alt === ''));
    assert.equal(dom.window.document.querySelector('button').getAttribute('aria-label'),'Accessible action');
    dom.window.close();
  }
});

test('unknown and unsafe icon names cannot impersonate Civitai or produce arbitrary asset URLs', () => {
  for (const name of ['misspelled-icon', "x');background:url(https://example.invalid)", '../layers', undefined]) {
    const dom = new JSDOM(renderIcon(name) + renderComposerIconButton({icon:name,label:'Unknown action'}));
    assert.equal(resolveIconName(name),'circle-help');
    assert.ok([...dom.window.document.querySelectorAll('img')].every(image => image.getAttribute('src') === '/public/icons/circle-help.svg'));
    assert.equal(dom.window.document.querySelector('button').style.getPropertyValue('--composer-control-icon'), "url('/public/icons/circle-help.svg')");
    dom.window.close();
  }
});

test('category identities are unique and distinct from edit, connection and filter controls', () => {
  const identities = Object.values(navigationIcons);
  assert.equal(new Set(identities).size,8);
  for (const name of ['brush','pencil','workflow','plug-zap','sliders-horizontal','history','layers','refresh-cw','copy-check']) assert.ok(!identities.includes(name));
  for (const [category,name] of Object.entries(navigationIcons)) assert.ok(renderNavigationIcon(category).includes(iconPath(name)));
});

test('Director has a distinct local 24px storyboard clapper matching the shared stroke system', async () => {
  assert.equal(navigationIcons.director, 'director-board');
  assert.notEqual(navigationIcons.director, navigationIcons.composer);
  assert.notEqual(navigationIcons.director, 'video');
  const svg = await readFile(new URL('../public/icons/director-board.svg', import.meta.url), 'utf8');
  const dom = new JSDOM(svg, { contentType: 'image/svg+xml' });
  const root = dom.window.document.documentElement;
  assert.equal(root.getAttribute('viewBox'), '0 0 24 24');
  assert.equal(root.getAttribute('stroke'), 'currentColor');
  assert.equal(root.getAttribute('stroke-width'), '2');
  assert.equal(root.getAttribute('fill'), 'none');
  dom.window.close();
});

test('semantic actions keep identical emitted assets across shell and compact controls', () => {
  for (const [action,glyph] of Object.entries(actionIcons)) {
    const semantic = 'action-' + action;
    assert.ok(iconNames.includes(glyph));
    assert.equal(renderIcon(semantic),renderIcon(glyph));
    assert.equal(renderComposerIconButton({icon:semantic,label:'Action'}),renderComposerIconButton({icon:glyph,label:'Action'}));
  }
  assert.equal(resolveIconName('action-unknown'),'circle-help');
  assert.equal(resolveIconName('action-constructor'),'circle-help');
});

test('literal icon requests across workspaces resolve to registered assets', async () => {
  const directory = new URL('../src/', import.meta.url);
  const files = await readdir(directory,{recursive:true});
  for (const file of files.filter(name => name.endsWith('.js'))) {
    const source = await readFile(new URL(file.replaceAll('\\','/'), directory),'utf8');
    for (const match of source.matchAll(/\b(?:icon|renderIcon)\(\s*'([^']+)'/g)) assert.ok(resolveIconName(match[1]) !== 'circle-help' || match[1] === 'circle-help',`${file}: missing ${match[1]}`);
    for (const match of source.matchAll(/'((?:action-)[a-z-]+)'/g)) assert.notEqual(resolveIconName(match[1]),'circle-help',`${file}: missing action meaning ${match[1]}`);
  }
});
