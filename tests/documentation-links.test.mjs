import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checkDocumentationLinks, markdownAnchors, markdownLinks, resolveLocalLink } from '../tools/check-doc-links.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

test('documentation parser reads references, images and HTML without treating code examples as links', () => {
  const source = '[guide][ref]\n\n[ref]: guide.md#section\n\n![image](image.png)\n\n<a href="other.md">other</a><img src="raw.png">\n\n`[example](missing-inline.md)`\n\n```md\n[example](missing-fenced.md)\n<a href="missing-html.md">x</a>\n```';
  assert.deepEqual(markdownLinks(source), ['guide.md#section', 'image.png', 'other.md', 'raw.png']);
});

test('documentation anchors retain Korean, duplicate headings and explicit legacy IDs', () => {
  const source = '# Voice / 음성 컴포저\n\n## Same\n\n## Same\n\n## Same-1\n\n<a id="old-entry"></a>\n\n`<a id="code-example"></a>`';
  const anchors = markdownAnchors(source);
  for (const id of ['voice--음성-컴포저', 'same', 'same-1', 'same-1-1', 'old-entry']) assert.ok(anchors.has(id), id);
  assert.equal(anchors.has('code-example'), false);
});

test('local link resolution handles encoded spaces, fragments, queries and remote URLs', () => {
  const root = resolve('.development', 'fixture');
  const result = resolveLocalLink(root, 'docs/guide.md', '../media/a%20b.png?download=1#frame');
  assert.equal(result.target, resolve(root, 'media', 'a b.png'));
  assert.equal(result.fragment, 'frame');
  assert.equal(result.withinWorkspace, true);
  assert.equal(resolveLocalLink(root, 'docs/guide.md', '../../../external.md').withinWorkspace, false);
  assert.deepEqual(resolveLocalLink(root, 'docs/guide.md', 'bad%zz.md'), { malformed: true });
  for (const href of ['https://example.com/x', 'mailto:example@example.com', 'data:image/png,abc', '//example.com/x']) assert.equal(resolveLocalLink(root, 'docs/guide.md', href), null);
});

test('documentation checker separates exact upstream omissions from new file and anchor failures', async () => {
  const root = await ensureDevelopmentDirectory(undefined, 'runs', 'structural-cleanup-2026-10-21', 'docs-link-fixtures', randomUUID());
  await mkdir(join(root, 'archive'));
  await writeFile(join(root, 'guide.md'), '# Start\n\n[old](archive/log.md#old)\n[bad anchor](archive/log.md#gone)\n[new missing](new.md)\n[upstream missing](upstream.md)\n[bad encoding](bad%zz.md)\n');
  await writeFile(join(root, 'archive', 'log.md'), '# Log\n\n<a id="old"></a>\n');
  await writeFile(join(root, 'manifest.json'), JSON.stringify({ test: true, purpose: 'Documentation link parser boundary fixture', files: ['guide.md', 'archive/log.md'], registeredAssets: [] }, null, 2) + '\n');
  const report = await checkDocumentationLinks({ root, files: ['guide.md', 'archive/log.md'], knownOmissions: [{ from: 'guide.md', href: 'upstream.md', reason: 'Pinned upstream omission.' }] });
  assert.equal(report.documents, 2);
  assert.equal(report.checkedAnchors, 2);
  assert.deepEqual(report.missing.map(item => item.href), ['archive/log.md#gone', 'new.md', 'bad%25zz.md']);
  assert.equal(report.knownOmissions.length, 1);
  assert.equal(report.passed, false);
  const wrongSource = await checkDocumentationLinks({ root, files: ['guide.md'], knownOmissions: [{ from: 'another.md', href: 'upstream.md', reason: 'Not a match.' }] });
  assert.equal(wrongSource.knownOmissions.length, 0);
  assert.ok(wrongSource.missing.some(item => item.href === 'upstream.md'));
});

test('the design history index preserves every original heading anchor and redirects to archived entries', async () => {
  const source = await readFile(new URL('../design-qa.md', import.meta.url), 'utf8');
  const root = fileURLToPath(new URL('..', import.meta.url));
  const links = markdownLinks(source).filter(href => /^docs\/archive\/2026-\d\d\/design-qa\.md#/.test(href));
  assert.equal(links.length, 39);
  const anchors = markdownAnchors(source);
  for (const href of links) assert.ok(anchors.has(decodeURIComponent(href.split('#')[1])), href);
  const report = await checkDocumentationLinks({ root, files: ['design-qa.md'], knownOmissions: [] });
  assert.deepEqual(report.missing, []);
});
