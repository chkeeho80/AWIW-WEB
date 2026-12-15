import { createHash } from 'node:crypto';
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
export const revisionKey = (id,signature) =>
  createHash('sha256').update(JSON.stringify([id,signature])).digest('hex');

// Both saved-work feedback and a new picture review must refer to the
// finished output of this exact job, never a preview or download.
export function completedOutput(job,kind,index,asset) {
  const file=job?.files?.[index],registered=job?.assetRegistrations?.[index];
  return job?.status==='complete' && !job.madeBy?.test && ['composer','canvas'].includes(job.madeBy?.feature) &&
    job.origin==='composer-'+kind && !!job.settings && !!file && file.role!=='download' &&
    (!registered || registered.assetId===asset);
}

export async function verifiedTests(dataDir) {
  let raw;
  try { raw = await readFile(join(dataDir,'reminique-test-outputs.json'),'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return new Set(); throw error; }
  const list=JSON.parse(raw);
  if (!Array.isArray(list) || !list.every(k=>typeof k==='string' && /^[a-f0-9]{64}$/.test(k)))
    throw new Error('Invalid Reminique test revisions.');
  return new Set(list);
}

// Old receipts did not retain madeBy. Claim them only for an exact job,
// in its original environment, with the same creation time.
export function jobEvidence(jobs) {
  const known=new Map();
  const key=(env,prompt,at)=>JSON.stringify([env,prompt,at]);
  for (const job of jobs) {
    if (!job.environmentId || !job.promptId || !job.submittedAt) continue;
    const source=creationSource(job.madeBy);
    if (source) known.set(key(job.environmentId,job.promptId,job.submittedAt),source);
  }
  return info=>info.environmentId && info.promptId && info.createdAt ?
    known.get(key(info.environmentId,info.promptId,info.createdAt)) : undefined;
}

const priority={test:4,automatic:3,canvas:2,project:1};
export function evidenceSources(tests,lookup) {
  const sources=new Map();
  function tag(id,source) {
    if (Object.hasOwn(priority,source) && priority[source]>(priority[sources.get(id)]||0))
      sources.set(id,source);
  }
  function receipt(id,info) {
    tag(id,info.creationSource);
    tag(id,lookup?.(info));
  }
  function catalog({id,signature,feature,role}) {
    if (tests.size && signature && tests.has(revisionKey(id,signature))) tag(id,'test');
    tag(id,creationSource({feature}));
    if (role) tag(id,role.startsWith('canvas-')?'canvas':'project');
  }
  function basis(id,topic) {
    const source=sources.get(id);
    if (source==='test') return 'test';
    if (source==='canvas') return topic==='sound'?'automatic':'project';
    return source || 'unknown';
  }
  function combine(ids) {
    let top;
    for (const id of ids) {
      const source=sources.get(id);
      if (priority[source]>(priority[top]||0)) top=source;
    }
    if (top) for (const id of ids) tag(id,top);
  }
  return {tag,receipt,catalog,basis,combine,checkRevisions:tests.size>0};
}

// Generated settings show a workflow. Only the ordinary, unassigned
// observations can support a tentative personal pattern, never a project
// constraint or an automated job. Medium describes activity itself.
export function dayVote(topic,records) {
  const votes=new Map();
  for (const {value,basis} of records) {
    if (topic!=='medium' && (basis==='automatic'||basis==='project')) continue;
    votes.set(value,(votes.get(value)||0)+1);
  }
  for (const [value,n] of votes) if (n>records.length/2) return value;
  return null;
}
