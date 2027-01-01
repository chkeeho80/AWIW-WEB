import { receiptKey } from './reminique-keys.mjs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Only trust the server's submission envelope. Neither titles, prompts, file
// names, a missing board nor an earlier take say anything about intent.
export function creationSource(who) {
  if (who?.test === true || who?.feature === 'test') return 'test';
  switch (who?.feature) {
    case 'canvas': return 'canvas';
    case 'film': case 'director': case 'set-studio': case 'character': case 'voice': return 'project';
    case 'mcp': case 'internal': case 'ai': return 'automatic';
  }
}

// An optional local list for already verified development outputs that predate
// source tags. Only the exact Library revision matches, never another file at
// the same location. No code paths, development logs or user text are read.
export const revisionKey = (id,signature) => receiptKey([id,signature]);

export async function verifiedTests(dataDir) {
  let raw;
  try { raw = await readFile(join(dataDir,'reminique-test-outputs.json'),'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return new Set(); throw error; }
  const list=JSON.parse(raw);
  if (!Array.isArray(list) || !list.every(k=>typeof k==='string' && /^[a-f0-9]{64}$/.test(k)))
    throw new Error('Invalid Reminique test revisions.');
  return new Set(list);
}
