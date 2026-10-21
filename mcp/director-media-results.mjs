import { createHash } from 'node:crypto';

const fail = () => Object.assign(new Error('The exact Film evidence part is unavailable.'), { statusCode: 502 });

// Forward actual native media blocks through either direct or gateway MCP.
// The structured receipt deliberately contains no duplicate binary payload.
export function directorEvidenceResult(value) {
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
  const data = Object.fromEntries(['evidenceId', 'basisFingerprint', 'part', 'issued'].map(key => [key, value[key]]));
  if (Buffer.byteLength(JSON.stringify(data)) > 200000) throw fail();
  return { content: [{ type: 'text', text: JSON.stringify({ data }) }, { type: media.type, mimeType: media.mimeType, data: media.data }],
    structuredContent: { data } };
}
