// Single byte ranges cover browser media seeking. Unsupported units, malformed
// ranges and multipart requests fall back to a full representation (RFC 9110).
export function singleByteRange(value, size) {
  if (typeof value !== 'string' || !Number.isSafeInteger(size) || size < 0) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value.trim());
  if (!match || !match[1] && !match[2]) return null;
  const length = BigInt(size);
  if (!match[1]) {
    const suffix = BigInt(match[2]);
    if (!suffix || !length) return { unsatisfiable: true };
    const start = suffix >= length ? 0n : length - suffix;
    return { start: Number(start), end: size - 1, length: Number(length - start) };
  }
  const start = BigInt(match[1]);
  let end = match[2] ? BigInt(match[2]) : length - 1n;
  if (match[2] && end < start) return null;
  if (start >= length) return { unsatisfiable: true };
  if (end >= length) end = length - 1n;
  return { start: Number(start), end: Number(end), length: Number(end - start + 1n) };
}
