import { createHash } from 'node:crypto';

export const LUT_MAX_BYTES = 16 * 1024 * 1024;
const fail = message => Object.assign(new Error(message), { statusCode: 400 });
const number = token => {
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(token)) throw fail('The LUT contains an invalid number.');
  const value = Number(token);
  if (!Number.isFinite(value) || Math.abs(value) > 65536) throw fail('The LUT contains an unsupported value.');
  return value;
};

// Parse, validate and rewrite the CUBE payload rather than passing uploaded
// text, paths or filter expressions to FFmpeg. 1D and combined LUTs are not 3D.
export function parseCubeLut(content, name = 'Look.cube') {
  if (typeof content !== 'string' || !content.trim() || Buffer.byteLength(content) > LUT_MAX_BYTES || content.includes('\0')) throw fail('Choose a CUBE LUT up to 16 MiB.');
  let size = null, title = '', domainMin = [0, 0, 0], domainMax = [1, 1, 1], samplesStarted = false;
  const domains = new Set(), rows = [];
  for (const raw of content.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim(); if (!line || line.startsWith('#')) continue;
    const titleMatch = line.match(/^TITLE\s+"([^"\r\n]*)"\s*(?:#.*)?$/i);
    if (titleMatch && !samplesStarted && !title) { title = titleMatch[1].replace(/[\x00-\x1f]/g, '').slice(0, 200); continue; }
    const tokens = line.split('#')[0].trim().split(/\s+/), directive = tokens[0].toUpperCase();
    if (directive === 'LUT_3D_SIZE') {
      if (samplesStarted || size !== null || tokens.length !== 2 || !/^\d+$/.test(tokens[1])) throw fail('The LUT must declare one 3D size before its samples.');
      size = Number(tokens[1]); if (size < 2 || size > 65) throw fail('Choose a 3D LUT with a size from 2 to 65.'); continue;
    }
    if (directive === 'DOMAIN_MIN' || directive === 'DOMAIN_MAX') {
      if (samplesStarted || domains.has(directive) || tokens.length !== 4) throw fail('The LUT input domain is invalid.');
      domains.add(directive); const values = tokens.slice(1).map(number);
      if (directive === 'DOMAIN_MIN') domainMin = values; else domainMax = values; continue;
    }
    if (!size || tokens.length !== 3 || /^[A-Za-z_]/.test(tokens[0])) throw fail('Use a standalone LUT_3D_SIZE CUBE file.');
    samplesStarted = true; rows.push(tokens.map(number));
    if (rows.length > size ** 3) throw fail('The LUT contains too many samples.');
  }
  if (!size || rows.length !== size ** 3 || domainMin.some((value, index) => value >= domainMax[index])) throw fail('The LUT samples or input domain are incomplete.');
  const normalized = `LUT_3D_SIZE ${size}\nDOMAIN_MIN ${domainMin.join(' ')}\nDOMAIN_MAX ${domainMax.join(' ')}\n${rows.map(row => row.join(' ')).join('\n')}\n`;
  const filename = String(name).split(/[\\/]/).at(-1).replace(/[\x00-\x1f]/g, '').slice(0, 200) || 'Look.cube';
  return { name: filename, title: title || filename.replace(/\.cube$/i, ''), size, digest: createHash('sha256').update(normalized).digest('hex'), content: normalized };
}
