import { readFile, stat } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { dirname, extname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import MarkdownIt from 'markdown-it';

const markdown = new MarkdownIt({ html: true });
const workspaceRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// This file belongs to a pinned upstream bundle. Report its omission separately;
// do not rewrite the bundle or conceal any other missing link.
export const knownUpstreamOmissions = [{
  from: 'resources/awiw-comfy-nodes/docs/DEVELOPMENT_CONTRACT.md',
  href: 'wireless_subgraph_broadcast_v3_2026-07-22.md',
  reason: 'The pinned upstream bundle does not include this historical source document.'
}];

function visit(tokens, callback) {
  for (const token of tokens) {
    callback(token);
    if (token.children) visit(token.children, callback);
  }
}

export function markdownLinks(source) {
  const result = [];
  visit(markdown.parse(source, {}), token => {
    if (token.type === 'link_open') result.push(token.attrGet('href'));
    if (token.type === 'image') result.push(token.attrGet('src'));
    if (token.type === 'html_inline' || token.type === 'html_block') {
      for (const match of token.content.matchAll(/\b(?:href|src)\s*=\s*["']([^"']+)["']/gi)) result.push(match[1]);
    }
  });
  return result.filter(Boolean);
}

export function headingSlug(text) {
  return text.toLowerCase().replace(/[^\p{L}\p{N}\p{M}_\-\s]/gu, '').replace(/\s/g, '-');
}

export function markdownAnchors(source) {
  const anchors = new Set(), headingIds = new Set(), tokens = markdown.parse(source, {});
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token.type === 'heading_open') {
      const inline = tokens[index + 1];
      const text = (inline?.children || []).filter(item => ['text', 'code_inline', 'emoji'].includes(item.type)).map(item => item.content).join('');
      const base = headingSlug(text);
      let id = base, suffix = 0;
      while (headingIds.has(id)) id = `${base}-${++suffix}`;
      headingIds.add(id);
      anchors.add(id);
    }
  }
  visit(tokens, token => {
    if (token.type !== 'html_block' && token.type !== 'html_inline') return;
    for (const match of token.content.matchAll(/\b(?:id|name)\s*=\s*["']([^"']+)["']/gi)) anchors.add(match[1]);
  });
  return anchors;
}

export function resolveLocalLink(root, from, href) {
  if ((/^[a-z][a-z0-9+.-]*:/i.test(href) && !/^[a-z]:[\\/]/i.test(href)) || href.startsWith('//')) return null;
  const hashIndex = href.indexOf('#'), queryIndex = href.indexOf('?');
  const end = Math.min(...[hashIndex, queryIndex, href.length].filter(index => index >= 0));
  let pathname, fragment;
  try {
    pathname = decodeURIComponent(href.slice(0, end));
    fragment = hashIndex >= 0 ? decodeURIComponent(href.slice(hashIndex + 1)) : '';
  } catch {
    return { malformed: true };
  }
  pathname = pathname.replace(/^\/([a-z]:[\\/])/i, '$1').replace(/:\d+(?::\d+)?$/, '');
  const target = pathname ? resolve(root, dirname(from), pathname) : resolve(root, from);
  const local = relative(root, target);
  return { target, fragment, withinWorkspace: !isAbsolute(local) && local !== '..' && !local.startsWith('..\\') && !local.startsWith('../'), absolute: /^[a-z]:[\\/]/i.test(pathname) || isAbsolute(pathname) };
}

export function repositoryMarkdownFiles(root = workspaceRoot) {
  return [...new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0'))]
    .filter(file => file.endsWith('.md')).sort();
}

export async function checkDocumentationLinks({ root = workspaceRoot, files = repositoryMarkdownFiles(root), knownOmissions = knownUpstreamOmissions } = {}) {
  const report = { documents: 0, localLinks: 0, checkedAnchors: 0, missing: [], knownOmissions: [], localEvidence: [], nonportable: [] };
  const anchorCache = new Map();
  for (const from of files) {
    let source;
    try { source = await readFile(resolve(root, from), 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; } // Moved tracked sources remain in the index until commit.
    report.documents++;
    for (const href of markdownLinks(source)) {
      const link = resolveLocalLink(root, from, href);
      if (!link) continue;
      report.localLinks++;
      const item = { from, href };
      if (link.malformed) { report.missing.push({ ...item, reason: 'Malformed URL encoding.' }); continue; }
      if (link.absolute) report.nonportable.push(item);
      if (!link.withinWorkspace || /^(?:\.development|output|docs\/(?:screenshots|verification))\//.test(relative(root, link.target).replaceAll('\\', '/'))) report.localEvidence.push(item);
      let info;
      try { info = await stat(link.target); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        const known = knownOmissions.find(omission => omission.from === from && omission.href === href);
        if (known) report.knownOmissions.push({ ...item, reason: known.reason });
        else report.missing.push({ ...item, reason: 'File does not exist.' });
        continue;
      }
      if (info.isFile() && extname(link.target).toLowerCase() === '.md' && link.fragment && !/^L\d+(?:-L\d+)?$/.test(link.fragment)) {
        report.checkedAnchors++;
        if (!anchorCache.has(link.target)) anchorCache.set(link.target, markdownAnchors(await readFile(link.target, 'utf8')));
        if (!anchorCache.get(link.target).has(link.fragment)) report.missing.push({ ...item, reason: 'Markdown anchor does not exist.' });
      }
    }
  }
  return { ...report, passed: report.missing.length === 0 };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await checkDocumentationLinks();
  if (process.argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`${report.documents} Markdown files; ${report.localLinks} local links; ${report.checkedAnchors} Markdown anchors checked.`);
    console.log(`${report.missing.length} broken links; ${report.knownOmissions.length} pre-existing upstream omissions; ${report.localEvidence.length} local evidence references; ${report.nonportable.length} absolute local links.`);
    for (const item of [...report.missing, ...report.knownOmissions]) console.log(`${item.from}: ${item.href} — ${item.reason}`);
  }
  if (!report.passed) process.exitCode = 1;
}
