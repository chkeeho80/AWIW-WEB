import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import * as z from 'zod/v4';
import { CHARACTER_REFERENCE_ROLES, CHARACTER_STORED_REFERENCE_ROLES, characterIsDeleted, characterIsPurged } from '../src/character-studio-state.js';

import { GENERATION_OUTPUT_FOLDERS, OWNED_OUTPUT_FOLDERS } from '../src/generation-output-folders.js';
import { fail as appFail } from './app-error.mjs';
export { GENERATION_OUTPUT_FOLDERS, OWNED_OUTPUT_FOLDERS, datedOutputFolder, localDateFolder } from '../src/generation-output-folders.js';
const identifier = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/);
const outputContextSchema = roles => z.strictObject({
  characterId: identifier, purpose: z.enum(['candidate', 'reference', 'edit']),
  role: z.enum(['canonical', ...roles]).optional(), canonicalId: identifier.optional(), sourceAssetId: identifier.optional(),
  expectedLifecycleVersion: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
}).superRefine((value, ctx) => {
  const invalid = value.purpose === 'candidate' ? value.role || value.canonicalId || value.sourceAssetId || value.expectedLifecycleVersion !== undefined
    : !value.role || !value.canonicalId || value.purpose === 'reference' && value.role === 'canonical'
      || value.purpose === 'edit' && (!value.sourceAssetId || value.expectedLifecycleVersion === undefined);
  if (invalid) ctx.addIssue({ code: 'custom', message: 'Use the exact Character generation or editing target.' });
});
export const characterOutputContextSchema = outputContextSchema(CHARACTER_REFERENCE_ROLES);
const storedCharacterOutputContextSchema = outputContextSchema(CHARACTER_STORED_REFERENCE_ROLES);
const fail = message => appFail(409, message, 'CHARACTER_OUTPUT_INVALID');
export function outputIdentitySegment(value) {
  if (!identifier.safeParse(value).success) throw fail('Choose an existing output owner.');
  const safe = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(value) ? 'id-' + value : value;
  return safe.length <= 80 ? safe : safe.slice(0, 55) + '-' + createHash('sha256').update(value).digest('hex').slice(0, 16);
}
export function characterOutputFolder(context, { retained = false } = {}) {
  const value = (retained ? storedCharacterOutputContextSchema : characterOutputContextSchema).parse(context), root = OWNED_OUTPUT_FOLDERS.characters + '/' + outputIdentitySegment(value.characterId);
  return root + (value.purpose === 'candidate' ? '/Candidates' : value.role === 'canonical' ? '/Portrait' : '/References/' + value.role);
}
export function verifiedCharacterOutput(value) {
  if (!value || value.authority !== 'character-output-owner-v1') throw fail('The Character output owner was not confirmed.');
  const parsed = storedCharacterOutputContextSchema.safeParse(value.context);
  if (!parsed.success || value.folder !== characterOutputFolder(parsed.data, { retained: true })) throw fail('The Character output folder changed.');
  return value;
}
/** A category is selected by its existing Character record, never by a caller path. */
export function createCharacterOutputResolver({ characterStudio } = {}) {
  return async (input, request = {}) => {
    const parsed = characterOutputContextSchema.safeParse(input);
    if (!parsed.success || typeof characterStudio?.get !== 'function') throw fail('Use an existing Character output target.');
    const context = parsed.data, snapshot = await characterStudio.get(), character = snapshot.state?.items?.find(row => row.id === context.characterId);
    if (!character || characterIsDeleted(character) || characterIsPurged(character)) throw fail('This Character is unavailable; no new output was created.');
    if (context.purpose === 'candidate' || context.purpose === 'reference') {
      const job = character.jobs?.find(row => row.requestId === request.requestId && row.environmentId === request.environmentId && row.kind === context.purpose);
      if (!job || ['failed', 'canceled', 'complete'].includes(job.status) || context.purpose === 'candidate' && character.canonicalId
        || context.purpose === 'reference' && (job.role !== context.role || job.canonicalId !== context.canonicalId || character.canonicalId !== context.canonicalId
          || request.sourceAssetId && job.sourceAssetId !== request.sourceAssetId)) throw fail('Read and retain this exact Character generation request before submitting it.');
    } else {
      const source = context.role === 'canonical' ? character.candidates.find(row => row.assetId === character.canonicalId) : character.references?.[context.role];
      if (character.canonicalId !== context.canonicalId || (character.lifecycleVersion || 0) !== context.expectedLifecycleVersion || source?.assetId !== context.sourceAssetId
        || request.sourceAssetId && request.sourceAssetId !== context.sourceAssetId || context.role === 'canonical' && !character.parentId) throw fail('The Character editing target changed; reopen its current image.');
    }
    return { authority: 'character-output-owner-v1', context, folder: characterOutputFolder(context) };
  };
}
/** Create/check every component below a fixed owner root without following links. */
export async function managedOutputDirectory(root, folder) {
  if (!path.isAbsolute(root) || !folder || folder.length > 180 || /[\\:\x00-\x1f]/.test(folder) || folder.split('/').some(part => !part || ['.', '..'].includes(part))) throw fail('Use a managed category output folder.');
  const base = path.resolve(root), target = path.resolve(base, ...folder.split('/'));
  if (path.relative(base, target).startsWith('..') || path.isAbsolute(path.relative(base, target))) throw fail('The output folder is outside its owner.');
  let current = path.parse(target).root;
  for (const part of path.relative(current, target).split(path.sep)) {
    current = path.join(current, part);
    try { await fs.mkdir(current); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    const info = await fs.lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink() || path.resolve(await fs.realpath(current)).toLowerCase() !== current.toLowerCase()) throw fail('The output folder was redirected.');
  }
  return target;
}
