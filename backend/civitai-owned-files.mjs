import { modelHashes, referenceHash } from './resource-evidence.mjs';

// Build once per catalog result, using current local evidence. Do not retain
// this index across requests: availability and verified hashes can change.
export function createCivitaiOwnedFilesIndex(models) {
  const index = new Map();
  for (const model of models) {
    if (model.availability !== 'available') continue;
    const digest = modelHashes(model).SHA256;
    if (!digest) continue;
    const copies = index.get(digest) || [];
    copies.push(Object.freeze({ id: model.id, path: model.path }));
    index.set(digest, copies);
  }
  for (const copies of index.values()) Object.freeze(copies);
  return index;
}

export function decorateCivitaiOwnedFiles(version, index) {
  const result = structuredClone(version);
  result.files = result.files.map(file => {
    const digest = referenceHash('SHA256', file.hashes?.SHA256)?.digest;
    const copies = digest ? index.get(digest) || [] : [];
    return {
      ...file,
      ownedIds: copies.map(copy => copy.id),
      ownedCopies: copies.map(copy => ({ ...copy })),
    };
  });
  return result;
}
