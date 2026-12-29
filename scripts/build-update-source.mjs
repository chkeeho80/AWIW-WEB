// Publisher utility: snapshot only the reviewed Git index, never local data.
// With --check nothing is written: it says whether the catalog still matches the index.
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { isUpdateProductPath } from '../backend/app-update-files.mjs';

const exec = promisify(execFile), manifest = 'resources/app-update-source-files.json';
export async function buildUpdateSourceManifest({ root = resolve(fileURLToPath(new URL('..', import.meta.url))), check = false } = {}) {
  const git = async args => (await exec('git', ['-C', root, ...args], { encoding: 'buffer', maxBuffer: 512 * 1024 * 1024, windowsHide: true })).stdout;
  const entries = (await git(['ls-files', '--stage', '-z'])).toString('utf8').split('\0').filter(Boolean).map(row => {
    const separator = row.indexOf('\t'), head = row.slice(0, separator), path = row.slice(separator + 1), [mode, oid, stage] = head.split(' ');
    if (stage !== '0' || mode !== '100644') throw new Error('Only ordinary, merged product source files can enter the update manifest.');
    if (!isUpdateProductPath(path)) throw new Error('The index contains a path outside the product update contract: ' + path);
    return { path, oid };
  }).filter(entry => entry.path !== manifest);
  const seen = new Set();
  for (const entry of entries) {
    const key = entry.path.toLowerCase();
    if (seen.has(key)) throw new Error('The source index contains duplicate or case-colliding paths.');
    seen.add(key);
  }
  const batch = (args, input) => new Promise((resolvePromise, reject) => {
    const child = spawn('git', ['-C', root, ...args], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    const chunks = []; let size = 0;
    child.stdout.on('data', bytes => { size += bytes.length; if (size > 512 * 1024 * 1024) { child.kill(); reject(new Error('The indexed source exceeds the manifest builder limit.')); } else chunks.push(bytes); });
    child.once('error', reject); child.once('close', code => code === 0 ? resolvePromise(Buffer.concat(chunks)) : reject(new Error('Git could not read the reviewed source index.')));
    child.stdin.on('error', reject); child.stdin.end(input);
  });
  const blobs = await batch(['cat-file', '--batch'], entries.map(entry => entry.oid).join('\n') + '\n');
  const attributes = (await batch(['check-attr', '--cached', '--stdin', '-z', 'text'], entries.map(entry => entry.path).join('\0') + '\0')).toString('utf8').split('\0');
  const textAttributes = new Map();
  for (let index = 0; index + 2 < attributes.length; index += 3) textAttributes.set(attributes[index], attributes[index + 2]);
  const files = [];
  let offset = 0;
  for (const entry of entries) {
    const newline = blobs.indexOf(10, offset), header = blobs.subarray(offset, newline).toString('utf8').split(' ');
    const size = Number(header[2]);
    if (newline < 0 || header[0] !== entry.oid || header[1] !== 'blob' || !Number.isSafeInteger(size) || size < 0 || newline + size + 2 > blobs.length) throw new Error('Git returned an invalid source blob.');
    const bytes = blobs.subarray(newline + 1, newline + 1 + size); offset = newline + size + 2;
    let text = textAttributes.get(entry.path) !== 'unset' && !bytes.includes(0);
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = false; }
    const canonical = text ? Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n')) : bytes;
    files.push({ path: entry.path, sha256: createHash('sha256').update(canonical).digest('hex'), size: canonical.length, text });
  }
  files.sort((left, right) => left.path.localeCompare(right.path, 'en'));
  const catalog = JSON.stringify({ protocol: 1, files }, null, 2) + '\n';
  if (check) {
    if ((await readFile(resolve(root, manifest), 'utf8')).replace(/\r\n/g, '\n') !== catalog) throw new Error('The update file catalog is out of date. Run node scripts/build-update-source.mjs, then stage ' + manifest + '.');
    return { files: files.length, path: manifest, current: true };
  }
  await writeFile(resolve(root, manifest), catalog);
  return { files: files.length, path: manifest };
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await buildUpdateSourceManifest({ check: process.argv.includes('--check') }))); }
  catch (error) { console.error('update-source: ' + error.message); process.exitCode = 1; }
}
