// Pixels of one finished, possibly unsaved, generated image output (or a video take's frame sheet). The owner returns a
// bounded WebP; the AI receives it as a native image block, never as base64 inside JSON.
const invalid = () => Object.assign(new Error('The generated image preview is invalid.'), { statusCode: 502 });
const base64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const size = value => Number.isInteger(value) && value >= 1 && value <= 768;

function checked(value, input) {
  const preview = value?.preview;
  if (!value || ['requestId', 'promptId', 'fileIndex'].some(key => input[key] !== undefined && value[key] !== input[key]) || preview?.mimeType !== 'image/webp'
    || typeof preview.data !== 'string' || !preview.data.length || preview.data.length > 349528 || !base64.test(preview.data)
    || !size(preview.width) || !size(preview.height)) throw invalid();
  const bytes = Buffer.from(preview.data, 'base64');
  if (bytes.length > 256 * 1024 || preview.bytes !== bytes.length) throw invalid();
  return value;
}

export function imageOutputPreviewResult(value, input) {
  const { data: pixels, ...preview } = checked(value, input).preview;
  const data = { ...value, preview, ...(Object.hasOwn(value, 'savedAssetId') ? { saved: Boolean(value.savedAssetId) } : {}), perceptionVerified: false };
  return { structuredContent: { data }, content: [{ type: 'text', text: JSON.stringify({ data }) }, { type: 'image', mimeType: 'image/webp', data: pixels }] };
}
