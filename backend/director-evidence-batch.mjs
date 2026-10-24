const invalid = () => Object.assign(Error('Choose one to four distinct ascending part indices from one exact evidence manifest.'),
  { statusCode: 400, code: 'director_film_evidence_batch_invalid' });

// Bounded transport packing of existing parts, not reduced sampling or a review.
export async function readDirectorEvidenceBatch({ projectId, evidenceId, indices, load, issue, byteLimit = 2_500_000 }) {
  if (!Array.isArray(indices) || !indices.length || indices.length > 4 || indices.some((index, at) =>
    !Number.isSafeInteger(index) || index < 0 || at > 0 && index <= indices[at - 1])
    || !Number.isSafeInteger(byteLimit) || byteLimit < 1 || byteLimit > 2_500_000) throw invalid();
  const loaded = [];
  let bytes = 0;
  for (const index of indices) {
    const value = await load(index);
    if (value?.issued?.index !== index || value.issued.evidenceId !== evidenceId || value.response?.part?.index !== index
      || value.response.part.recipeDigest !== value.issued.recipeDigest || typeof value.basisFingerprint !== 'string'
      || !/^[a-f0-9]{64}$/.test(value.basisFingerprint) || loaded.length && value.basisFingerprint !== loaded[0].basisFingerprint
      || !Array.isArray(value.response?.content) || !value.response.content.length) throw invalid();
    const size = value.response.content.reduce((total, block) => total + (typeof block.data === 'string' ? Buffer.from(block.data, 'base64').length : 0), 0);
    if (size <= 0) throw invalid();
    if (bytes + size > byteLimit) {
      if (!loaded.length) throw Object.assign(Error('Read this original part individually within the native media response limit.'),
        { statusCode: 413, code: 'director_film_evidence_batch_too_large' });
      break;
    }
    bytes += size; loaded.push(value);
  }
  await issue(loaded.map(value => value.issued));
  const delivered = loaded.map(value => value.issued.index), remaining = indices.slice(delivered.length);
  const content = [], parts = [];
  for (const value of loaded) {
    const contentStart = content.length;
    content.push(...value.response.content);
    parts.push({ evidenceId, basisFingerprint: value.basisFingerprint, part: value.response.part, issued: value.issued,
      contentStart, contentCount: value.response.content.length });
  }
  return { evidenceId, parts, content, batch: { requestedPartIndices: [...indices], deliveredPartIndices: delivered,
    remainingPartIndices: remaining, requestedPartCount: indices.length, deliveredPartCount: delivered.length,
    complete: !remaining.length, bytes, fullOriginalParts: true, samplingChanged: false,
    issuedIsPerception: false, currentBasisVerifiedByBatch: false,
    nextReadReference: remaining.length ? { toolName: 'awiw_app_director_evidence_part_get',
      arguments: { projectId, evidenceId, partIndices: remaining } } : null } };
}
