import { createHash } from 'node:crypto';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const digest = /^[a-f0-9]{64}$/;
const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const fail = () => Object.assign(new Error('The exact media-analysis part is unavailable.'), { statusCode: 502 });
const time = value => Number.isFinite(value) && value >= 0 && value <= 14400;

// One formatter is used by the original direct callback and therefore also by
// App gateway dispatch. The receipt never repeats binary data or claims that a
// host has received, heard or understood the returned native block.
export function mediaAnalysisPartResult(value, expected) {
  if (!value || !uuid.test(value.requestId || '') || !identifier.test(value.assetId || '')
    || !digest.test(value.sourceRevision || '') || !Number.isInteger(value.partIndex) || value.partIndex < 0 || value.partIndex > 12
    || expected?.requestId !== value.requestId || expected?.partIndex !== value.partIndex
    || !['frame', 'audio'].includes(value.kind) || !Number.isSafeInteger(value.bytes) || value.bytes < 1 || value.bytes > 2_500_000
    || !digest.test(value.sha256 || '') || typeof value.data !== 'string' || !value.data.length || value.data.length > 3_400_000
    || !base64.test(value.data)) throw fail();
  const image = value.kind === 'frame';
  if (image ? !['image/png', 'image/jpeg', 'image/webp'].includes(value.mimeType) || !time(value.time)
    : value.mimeType !== 'audio/wav' || !time(value.start) || !time(value.end) || value.end <= value.start || value.end - value.start > 30) throw fail();
  const bytes = Buffer.from(value.data, 'base64');
  if (bytes.length !== value.bytes || bytes.toString('base64') !== value.data || createHash('sha256').update(bytes).digest('hex') !== value.sha256) throw fail();
  const data = { requestId: value.requestId, assetId: value.assetId, sourceRevision: value.sourceRevision, partIndex: value.partIndex,
    kind: value.kind, ...(image ? { time: value.time } : { start: value.start, end: value.end }),
    mimeType: value.mimeType, bytes: value.bytes, sha256: value.sha256,
    nativeDelivery: { nativeBlockCount: 1, mediaBytes: bytes.length, hostReceptionVerified: false, perceptionVerified: false,
      nextAction: 'inspect-original-native-block-before-reporting-observations', recommendedPartsPerHostExecution: 1 } };
  return { content: [{ type: 'text', text: JSON.stringify({ data }) }, { type: image ? 'image' : 'audio', mimeType: value.mimeType, data: value.data }],
    structuredContent: { data } };
}
