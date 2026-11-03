import { createHash } from 'node:crypto';

const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;

// Authoring intent only. Native progress, saved results and other works' revisions
// must not change the conversation's authoring binding.
export const influencerIntentDigest = (workId, item) => createHash('sha256').update(JSON.stringify(canonical({
  workId, title: item?.title || '', draft: item?.snapshot?.draft || {},
}))).digest('hex');
