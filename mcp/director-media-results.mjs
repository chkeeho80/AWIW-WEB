import { createHash } from 'node:crypto';

const fail = () => Object.assign(new Error('The exact Film evidence part is unavailable.'), { statusCode: 502 });

export const DIRECTOR_NATIVE_IMAGE_FORWARDING_EXAMPLE = 'const blocks=Array.isArray(r.content_items)?r.content_items:(Array.isArray(r.content)?r.content:[]); for(const b of blocks)if(b.type==="image")image(b);';
export const DIRECTOR_NATIVE_DELIVERY_GUIDANCE = ' Host-normalized responses may put native blocks in content_items and make content a display string. Check content_items first; use content only when it is an array. Image-forwarding example with the returned result r and an available native image helper: ' + DIRECTOR_NATIVE_IMAGE_FORWARDING_EXAMPLE
  + ' Forward the original block as-is; never parse display strings or reconstruct base64. If no native blocks/helper are available, report the part as not observed. For programmatic hosts, prefer one partIndex per host execution: await that read, forward its original native media block immediately, and return only its compact receipt before requesting another part. Do not collect many native responses with Promise.all, print their base64/whole result objects, or accumulate image blocks across a long execution. partIndices remains a bounded option for hosts whose native multi-block delivery is known to work. After a transport failure, recover the exact existing evidence/part reference and try only the missing native content once individually; an issued receipt alone is not received or observed content. If the same delivery error recurs, stop and report its exact stage and references rather than lowering coverage or inventing a pass.';

const delivery = (mediaBytes, nativeBlockCount) => ({
  mediaBytes, nativeBlockCount, recommendedPartsPerHostExecution: 1,
  fullOriginalParts: true, samplingChanged: false, hostReceptionVerified: false,
  hostBlockSelection: 'content_items-array-first-otherwise-content-array-never-display-string',
  imageForwardingExample: DIRECTOR_NATIVE_IMAGE_FORWARDING_EXAMPLE,
  nextAction: 'forward-current-native-blocks-before-requesting-more-parts',
  aggregation: 'do-not-accumulate-native-media-or-base64-json-across-host-calls',
});

// Forward actual native media blocks through either direct or gateway MCP.
// The structured receipt deliberately contains no duplicate binary payload.
export function directorEvidenceResult(value) {
  if (Array.isArray(value?.parts)) return batchResult(value);
  if (!value || !/^[a-f0-9-]{36}$/.test(value.evidenceId) || !/^[a-f0-9]{64}$/.test(value.basisFingerprint)
    || !Number.isSafeInteger(value.part?.index) || value.part.index < 0 || !Array.isArray(value.content) || value.content.length !== 1
    || value.issued?.mediaDigest !== value.part?.mediaDigest) throw fail();
  const media = value.content[0];
  if (!media || !['image', 'audio'].includes(media.type) || typeof media.data !== 'string' || !media.data.length
    || media.data.length > 3_400_000 || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(media.data)
    || media.type === 'image' && !['image/png', 'image/jpeg', 'image/webp'].includes(media.mimeType)
    || media.type === 'audio' && media.mimeType !== 'audio/wav') throw fail();
  const bytes = Buffer.from(media.data, 'base64');
  if (bytes.length !== value.part.bytes || createHash('sha256').update(bytes).digest('hex') !== value.part.mediaDigest) throw fail();
  if (value.part.mimeType !== media.mimeType) throw fail();
  const data = { ...Object.fromEntries(['evidenceId', 'basisFingerprint', 'part', 'issued'].map(key => [key, value[key]])),
    nativeDelivery: delivery(bytes.length, 1) };
  if (Buffer.byteLength(JSON.stringify(data)) > 200000) throw fail();
  return { content: [{ type: 'text', text: JSON.stringify({ data }) }, { type: media.type, mimeType: media.mimeType, data: media.data }],
    structuredContent: { data } };
}

function batchResult(value) {
  const parts = value.parts, batch = value.batch, requested = batch?.requestedPartIndices;
  if (!parts.length || parts.length > 4 || !Array.isArray(value.content) || value.content.length !== parts.length
    || !Array.isArray(requested) || !requested.length || requested.length > 4
    || requested.some((index, at) => !Number.isSafeInteger(index) || index < 0 || at > 0 && index <= requested[at - 1])
    || batch.fullOriginalParts !== true || batch.samplingChanged !== false || batch.issuedIsPerception !== false) throw fail();
  let bytes = 0;
  const native = parts.map((row, index) => {
    if (row.evidenceId !== value.evidenceId || row.contentStart !== index || row.contentCount !== 1
      || row.part?.index !== requested[index] || row.issued?.evidenceId !== value.evidenceId || row.issued?.index !== row.part.index
      || row.basisFingerprint !== parts[0].basisFingerprint) throw fail();
    const result = directorEvidenceResult({ evidenceId: value.evidenceId, basisFingerprint: row.basisFingerprint,
      part: row.part, issued: row.issued, content: [value.content[index]] });
    bytes += row.part.bytes;
    return result.content[1];
  });
  const delivered = parts.map(row => row.part.index), remaining = requested.slice(parts.length);
  if (bytes > 2_500_000 || batch.bytes !== bytes || batch.requestedPartCount !== requested.length || batch.deliveredPartCount !== parts.length
    || JSON.stringify(batch.deliveredPartIndices) !== JSON.stringify(delivered)
    || JSON.stringify(batch.remainingPartIndices) !== JSON.stringify(remaining) || batch.complete !== !remaining.length) throw fail();
  const data = { evidenceId: value.evidenceId, parts: value.parts, batch,
    nativeDelivery: delivery(bytes, native.length) };
  if (Buffer.byteLength(JSON.stringify(data)) > 200000) throw fail();
  return { content: [{ type: 'text', text: JSON.stringify({ data }) }, ...native], structuredContent: { data } };
}
