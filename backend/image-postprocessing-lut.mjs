import { createHash } from 'node:crypto';
import { fail as appFail } from './app-error.mjs';

export const LUT_MAX_BYTES = 16 * 1024 * 1024;
const fail = message => appFail(400, message);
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
  for (const raw of content.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const line = raw.trim(); if (!line || line.startsWith('#')) continue;
    const titleMatch = line.match(/^TITLE\b\s*(?:"([^"]*)"|(.*))/i);
    if (titleMatch && !samplesStarted && !title) { title = (titleMatch[1] ?? titleMatch[2]).trim().replace(/[\x00-\x1f]/g, '').slice(0, 200); continue; }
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
    // DaVinci Resolve writes one range for all three channels.
    if (directive === 'LUT_3D_INPUT_RANGE') {
      if (samplesStarted || domains.size || tokens.length !== 3) throw fail('The LUT input domain is invalid.');
      const [low, high] = tokens.slice(1).map(number);
      domains.add('DOMAIN_MIN').add('DOMAIN_MAX'); domainMin = [low, low, low]; domainMax = [high, high, high]; continue;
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

// A small neutral ramp sampled from the validated table, not an invented look
// thumbnail. Only the resulting 17 RGB samples leave the local service.
export function cubeLutNeutralRamp(lut) {
  const size=lut?.size;if(!Number.isInteger(size)||size<2||size>65||typeof lut.content!=='string')return [];
  let minimum=[0,0,0],maximum=[1,1,1];const rows=[];
  for(const line of lut.content.split('\n')){
    const parts=line.trim().split(/\s+/);
    if(parts[0]==='DOMAIN_MIN')minimum=parts.slice(1).map(Number);
    else if(parts[0]==='DOMAIN_MAX')maximum=parts.slice(1).map(Number);
    else if(parts.length===3&&parts.every(value=>Number.isFinite(Number(value))))rows.push(parts.map(Number));
  }
  if(rows.length!==size**3||minimum.length!==3||maximum.length!==3||minimum.some((value,index)=>!Number.isFinite(value)||!Number.isFinite(maximum[index])||value>=maximum[index]))return [];
  // Match FFmpeg parse_cube's actual domain policy: input * min(1, 1/range).
  // It does not subtract DOMAIN_MIN; the swatch must describe the same output
  // as the existing renderer rather than apply a different domain convention.
  const scales=minimum.map((low,index)=>Math.min(1,1/(maximum[index]-low)));
  return Array.from({length:17},(_,step)=>{
    const coordinates=scales.map(scale=>Math.max(0,Math.min(size-1,step/16*scale*(size-1)))),base=coordinates.map(Math.floor),fraction=coordinates.map((value,index)=>value-base[index]),output=[0,0,0];
    const sample=point=>rows[point[0]+size*point[1]+size*size*point[2]],corner=[...base];
    let previous=sample(corner);for(let channel=0;channel<3;channel++)output[channel]=previous[channel];
    // Match the real lut3d=interp=tetrahedral pipeline: the descending order
    // of the three fractions selects one of six tetrahedra in this cube cell.
    // Its four vertices are reached by advancing one axis at a time.
    for(const axis of [0,1,2].sort((left,right)=>fraction[right]-fraction[left])){
      corner[axis]=Math.min(size-1,corner[axis]+1);const next=sample(corner);
      for(let channel=0;channel<3;channel++)output[channel]+=fraction[axis]*(next[channel]-previous[channel]);
      previous=next;
    }
    return output.map(value=>Math.round(Math.max(0,Math.min(1,value))*255));
  });
}
