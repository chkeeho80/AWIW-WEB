import { inflateSync } from 'node:zlib';
import { AUDIO_FORMATS } from './gallery-media-types.mjs';
import { isObject as object } from './plain-values.mjs';

export const GALLERY_METADATA_REVISION = 2;
export const GALLERY_EXIF_METADATA_REVISION = 3;
export const GALLERY_AUDIO_METADATA_REVISION = 3;
export const GALLERY_AVIF_METADATA_REVISION = 4;
export const galleryMetadataRevision = format => String(format).toLowerCase()==='avif' ? GALLERY_AVIF_METADATA_REVISION : /^(webp|jpe?g)$/i.test(String(format)) ? GALLERY_EXIF_METADATA_REVISION : AUDIO_FORMATS.includes(String(format).toLowerCase()) ? GALLERY_AUDIO_METADATA_REVISION : GALLERY_METADATA_REVISION;
export const galleryMetadataRevisionSql = (prefix = '') => `CASE WHEN lower(${prefix}format)='avif' THEN ${GALLERY_AVIF_METADATA_REVISION} WHEN lower(${prefix}format) IN ('webp','jpg','jpeg') THEN ${GALLERY_EXIF_METADATA_REVISION} WHEN lower(${prefix}format) IN (${AUDIO_FORMATS.map(format => `'${format}'`).join(',')}) THEN ${GALLERY_AUDIO_METADATA_REVISION} ELSE ${GALLERY_METADATA_REVISION} END`;

const MAX_TEXT = 1024 * 1024;
const MAX_TOTAL = 8 * MAX_TEXT;
const MAX_CHUNKS = 65536;
const fail = message => Object.assign(new Error(message), { code: 'INVALID_METADATA' });
const bounded = (v, n = 32768) => typeof v === 'string' ? v.replaceAll('\0', '').trim().slice(0, n) : '';
export const parseGenerationJson = value => {
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch {
    // Python JSON writers used by Comfy nodes may emit bare nonfinite values
    // (e.g. is_changed:[NaN]). Preserve graph structure and quoted prompt text.
    const normalized=value.replace(/"(?:[^"\\]|\\[\s\S])*"|\bNaN\b|-?\bInfinity\b/g,token=>token.startsWith('"')?token:'null');
    if(normalized===value)return null;
    try { return JSON.parse(normalized); } catch { return null; }
  }
};
const parse = parseGenerationJson;
const scalar = value => ['string', 'number', 'boolean'].includes(typeof value) ? String(value).slice(0, 2048) : '';

function decode(buf, unicode = false, bigEndian = false) {
  if (buf.subarray(0, 8).toString('ascii') === 'ASCII\0\0\0') return buf.subarray(8).toString('utf8');
  if (buf.subarray(0, 8).toString('ascii') === 'UNICODE\0') { buf = buf.subarray(8); unicode = true; }
  if (unicode) {
    if (buf[0] === 0xff && buf[1] === 0xfe) { buf = buf.subarray(2); bigEndian = false; }
    else if (buf[0] === 0xfe && buf[1] === 0xff) { buf = buf.subarray(2); bigEndian = true; }
    else { let even = 0, odd = 0; for (let i = 0; i < Math.min(buf.length, 100); i++) if (!buf[i]) i % 2 ? odd++ : even++; if (even !== odd) bigEndian = even > odd; }
    if (bigEndian) { buf = Buffer.from(buf.subarray(0, buf.length - buf.length % 2)); buf.swap16(); }
    return buf.toString('utf16le');
  }
  return buf.toString('utf8');
}

function exif(buf, put) {
  if (buf.subarray(0, 6).toString('binary') === 'Exif\0\0') buf = buf.subarray(6);
  if (buf.length < 8) return;
  const little = buf.subarray(0, 2).toString('ascii') === 'II';
  if (!little && buf.subarray(0, 2).toString('ascii') !== 'MM') return;
  const u16 = p => p + 2 <= buf.length ? little ? buf.readUInt16LE(p) : buf.readUInt16BE(p) : -1;
  const u32 = p => p + 4 <= buf.length ? little ? buf.readUInt32LE(p) : buf.readUInt32BE(p) : -1;
  if (u16(2) !== 42) return;
  const queue = [u32(4)], visited = new Set();
  while (queue.length && visited.size < 8) {
    const offset = queue.shift(); if (offset < 8 || visited.has(offset)) continue; visited.add(offset);
    const count = u16(offset); if (count < 0 || count > 512) continue;
    for (let i = 0; i < count; i++) {
      const p = offset + 2 + i * 12; if (p + 12 > buf.length) break;
      const tag = u16(p), type = u16(p + 2), n = u32(p + 4);
      if (tag === 0x8769) { queue.push(u32(p + 8)); continue; }
      const size = n * ({ 1: 1, 2: 1, 3: 2, 4: 4, 7: 1 }[type] || 0);
      const start = size <= 4 ? p + 8 : u32(p + 8);
      if (!size || start < 0 || start + size > buf.length) continue;
      if (size > MAX_TEXT) {
        if ([1,2,7].includes(type) && /^\uFEFF?\s*(workflow|prompt|parameters|anythingwhatiwant_generation_archive)\s*:/i.test(decode(buf.subarray(start,start+128),tag===0x9c9c,!little))) throw fail('Embedded text exceeds the metadata limit.');
        continue;
      }
      const value = buf.subarray(start, start + size);
      if (![1,2,7].includes(type)) continue;
      const text = decode(value, tag === 0x9c9c, !little);
      // ComfyUI stores WebP/JPEG graphs in EXIF text tags such as Make and
      // Model. Only explicit keys are generation data; camera names are not.
      const embedded = text.match(/^\uFEFF?\s*(workflow|prompt|parameters|anythingwhatiwant_generation_archive)\s*:([\s\S]*)$/i);
      if (embedded) {
        const key=embedded[1].toLowerCase(),payload=embedded[2].replace(/\0+$/, '').trim();
        if(key==='workflow'){
          const graph=parse(payload);
          if(!object(graph)||!Array.isArray(graph.nodes)||graph.nodes.length>4096)throw fail('Embedded workflow could not be read.');
        }
        put(key,payload);
      }
      else if (tag === 0x9286) put('UserComment', text);
      else if (tag === 0x010e) put('ImageDescription', text);
      else if (tag === 0x9c9c) put('XPComment', text);
    }
  }
}

// Walk containers without allocating or decoding image pixel data. File handles are
// already authorized against a registered root by gallery.mjs.
export async function readImageMetadata(handle, size, options = {}) {
  const values = Object.create(null); let total = 0, width = 0, height = 0, format = '';
  const read = async (position, length) => {
    if (!Number.isSafeInteger(length) || length < 0 || length > 4 * MAX_TEXT || position < 0 || position + length > size) throw fail('Invalid or oversized image metadata.');
    const buf = Buffer.alloc(length); const got = await handle.read(buf, 0, length, position);
    if (got.bytesRead !== length) throw fail('The image changed while metadata was read.'); return buf;
  };
  const put = (key, value) => {
    if (typeof value !== 'string') return;
    if (Buffer.byteLength(value) > MAX_TEXT) throw fail('Embedded text exceeds the metadata limit.');
    total += Buffer.byteLength(value); if (total > MAX_TOTAL) throw fail('Image metadata exceeds the total limit.');
    if (Object.keys(values).length < 64 && key && value) values[bounded(key, 128)] = value.replace(/\0+$/, '');
  };
  const unpack = buf => inflateSync(buf, { maxOutputLength: MAX_TEXT }).toString('utf8');
  try {
    const head = await read(0, Math.min(32, size));
    if (head.length >= 24 && head.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) {
      format = 'PNG'; width = head.readUInt32BE(16); height = head.readUInt32BE(20);
      let pos = 8;
      for (let chunks = 0; pos + 12 <= size && chunks < MAX_CHUNKS; chunks++) {
        const header = await read(pos, 8), n = header.readUInt32BE(0), type = header.toString('ascii', 4, 8);
        if (pos + 12 + n > size) throw fail('Truncated PNG chunk.');
        if (['tEXt','zTXt','iTXt','eXIf'].includes(type)) {
          const data = await read(pos + 8, n);
          if (type === 'eXIf') exif(data, put);
          else {
            const split = data.indexOf(0); if (split <= 0 || split > 79) throw fail('Invalid PNG text key.');
            const key = data.toString('latin1', 0, split);
            if (type === 'tEXt') put(key, data.subarray(split + 1).toString('utf8'));
            if (type === 'zTXt') { if (data[split + 1] !== 0) throw fail('Unsupported text compression.'); put(key, unpack(data.subarray(split + 2))); }
            if (type === 'iTXt') {
              const flag = data[split + 1], method = data[split + 2]; let start = split + 3;
              for (let i = 0; i < 2; i++) { start = data.indexOf(0, start); if (start < 0) throw fail('Invalid international text.'); start++; }
              if (flag > 1 || method !== 0) throw fail('Unsupported text compression.');
              put(key, flag ? unpack(data.subarray(start)) : data.subarray(start).toString('utf8'));
            }
          }
        }
        pos += n + 12; if (type === 'IEND') break;
      }
    } else if (head.length >= 12 && head.toString('ascii',0,4) === 'RIFF' && head.toString('ascii',8,12) === 'WEBP') {
      format = 'WebP'; let pos = 12;
      for (let chunks = 0; pos + 8 <= size && chunks < MAX_CHUNKS; chunks++) {
        const header = await read(pos,8), type = header.toString('ascii',0,4), n = header.readUInt32LE(4);
        if (pos + 8 + n > size) throw fail('Truncated WebP chunk.');
        if (type === 'EXIF') exif(await read(pos+8,n), put);
        else if (type === 'XMP ') put('XMP', (await read(pos+8,n)).toString('utf8'));
        else if (type === 'VP8X' && n >= 10) { const b = await read(pos+8,10); width = b.readUIntLE(4,3)+1; height = b.readUIntLE(7,3)+1; }
        else if (type === 'VP8 ' && n >= 10) { const b=await read(pos+8,10); width=b.readUInt16LE(6)&16383; height=b.readUInt16LE(8)&16383; }
        else if (type === 'VP8L' && n >= 5) { const b=await read(pos+8,5); width=1+(((b[2]&63)<<8)|b[1]); height=1+(((b[4]&15)<<10)|(b[3]<<2)|(b[2]>>6)); }
        pos += 8+n+(n%2);
      }
    } else if (head[0] === 0xff && head[1] === 0xd8) {
      format = 'JPEG'; let pos = 2;
      for (let chunks = 0; pos + 4 <= size && chunks < MAX_CHUNKS; chunks++) {
        let marker = await read(pos,2); if (marker[0] !== 0xff) throw fail('Invalid JPEG marker.');
        if (marker[1] === 0xff) { pos++; continue; }
        if ([0xda,0xd9].includes(marker[1])) break;
        if (marker[1] === 1 || marker[1] >= 0xd0 && marker[1] <= 0xd7) { pos+=2; continue; }
        const n=(await read(pos+2,2)).readUInt16BE(0); if(n<2||pos+2+n>size)throw fail('Truncated JPEG segment.');
        if (marker[1] === 0xe1) { const b=await read(pos+4,n-2); if(b.toString('ascii',0,4)==='Exif')exif(b,put); else if(b.toString('ascii',0,28).includes('adobe.com'))put('XMP',b.toString('utf8')); }
        if (marker[1] === 0xfe) put('Comment',(await read(pos+4,n-2)).toString('utf8'));
        if ([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker[1]) && n >= 7) {const b=await read(pos+4,5);height=b.readUInt16BE(1);width=b.readUInt16BE(3);}
        pos+=2+n;
      }
    } else if(head.length>=12&&head.toString('ascii',4,8)==='ftyp'&&['avif','avis','mif1'].includes(head.toString('ascii',8,12))){
      // libheif reads AVIF dimensions/EXIF without decoding pixel data. Keep the
      // buffer bounded; PNG/JPEG/WebP continue using their streaming parsers.
      if(size>64*1024*1024)throw fail('AVIF metadata input exceeds the 64 MiB limit.');
      const bytes=Buffer.allocUnsafe(size);let offset=0;
      while(offset<size){const count=Math.min(MAX_TEXT,size-offset),part=await read(offset,count);part.copy(bytes,offset);offset+=count;}
      const {default:sharp}=await import('sharp'),metadata=await sharp(bytes,{animated:false,failOn:'error',limitInputPixels:100000000}).metadata();
      if(metadata.format!=='heif'||metadata.compression!=='av1'||(metadata.pages||1)!==1)throw fail('Choose a single-frame AVIF image.');
      format='AVIF';width=metadata.width||0;height=metadata.height||0;
      if(metadata.exif)exif(metadata.exif,put);
      const result={...normalizeGeneration(values,options),width,height,format,bitDepth:metadata.bitsPerSample||8};
      return result;
    } else return { ...normalizeGeneration({}), status:'unsupported', width, height, format };
    return { ...normalizeGeneration(values, options), width, height, format };
  } catch (error) {
    return { ...normalizeGeneration({}), status: 'invalid', error: error.message, width, height, format };
  }
}

const PARAMS = { seed:'Seed',noise_seed:'Seed',steps:'Steps',cfg:'CFG','cfg scale':'CFG',cfg_scale:'CFG',sampler:'Sampler',sampler_name:'Sampler',scheduler:'Scheduler','schedule type':'Scheduler',scheduler_name:'Scheduler',denoise:'Denoise','denoising strength':'Denoise','clip skip':'Clip skip',size:'Size' };
function referenceKind(value) {
  const s=String(value||'').toLowerCase().replace(/[\s_-]+/g,'');
  // A tensor filename/extension is not a role: CLIP, VAE, upscalers and
  // diffusion models can all be safetensors. Keep explicit support roles.
  if(s.includes('vae'))return 'vae';
  if(/textencoder|clip(?:vision|loader|model)|^clip$/.test(s))return 'text_encoder';
  if(/upscale|superresolution|esrgan/.test(s))return 'upscaler';
  if(/controlnet|controlmodel/.test(s))return 'controlnet';
  if(/embedding|textualinversion/.test(s))return 'embedding';
  if(/ipadapter|t2iadapter|^adapter$/.test(s))return 'adapter';
  return s.includes('lora')||s.includes('locon')||s.includes('lycoris')?'lora':s.includes('checkpoint')?'checkpoint':s.includes('diffusion')||s.includes('unet')?'diffusion':'model';
}

const RESOURCE_FOLDERS={checkpoints:'checkpoint',diffusion_models:'diffusion',unet:'diffusion',loras:'lora',vae:'vae',text_encoders:'text_encoder',clip:'text_encoder',clip_vision:'text_encoder',upscale_models:'upscaler',controlnet:'controlnet',embeddings:'embedding',ipadapter:'adapter',model_patches:'adapter'};
function resourceKind(value,airKind) {
  const explicit=referenceKind(value.type||value.resourceType||value.kind||airKind||(value.weight!==undefined?'lora':'model'));
  // `folder` is an embedded resource category, not the user's disk path.
  return explicit==='model'?RESOURCE_FOLDERS[String(value.folder||'').toLowerCase()]||explicit:explicit;
}
function inputReferenceKind(field,nodeType) {
  if(/^(?:ckpt|checkpoint)_name$/.test(field))return 'checkpoint';
  if(/^(?:secondary_)?(?:unet|diffusion)_name$/.test(field))return 'diffusion';
  if(field==='vae_name')return 'vae';
  if(field==='clip_name'&&nodeType==='CLIPLoader')return 'text_encoder';
  if(field==='name'&&nodeType==='ModelPatchLoader')return 'adapter';
  if(field==='model_name')return referenceKind(nodeType);
  return '';
}

const escapePattern = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const unwrap = value => object(value) && Object.hasOwn(value, '__value__') ? value.__value__ : value;

// Read only deterministic, known node operations. Never run embedded Python,
// regex programs, wildcard expansion, or arbitrary custom-node code from an image.
// Node semantics: bradsec/ComfyUI_StringEssentials (string_strip_node.py and
// string_multi_replace_node.py), moonwhaler/comfyui-moonpack, and
// willmiao/ComfyUI-Lora-Manager/py/nodes/{prompt,trigger_word_toggle,lora_loader}.py,
// yolain/ComfyUI-Easy-Use (prompt.py, logic.py), kijai/ComfyUI-KJNodes (nodes.py), Impact Pack (util_nodes.py).
// What a switch lets through: the input's name.
const switched = {
  'easy textSwitch': get => get('input') === 1 ? 'text1' : 'text2',
  ImpactSwitch: get => 'input' + get('select'),
  LazySwitchKJ: get => get('switch') ? 'on_true' : 'on_false',
};
// Where a text is gathered past a node that is not known: what is no wording of the picture, and the nodes that hold none.
const noWording = /^__|^(?:clip|model|vae|noise|sigmas|seed|options|connectivity|control_net|format|category|tags|url|task|title)$|image|latent|samples|mask|negative|system|instruct|separat|delimit|prefix|suffix|template|replace|remove|find|search|rules|mode|weights|name|path|lora/i;
const noText = /loader|sampler|seed|resolution|latent|image|options|connectivity|library/i;
const wording = /text|prompt|string|value|caption|positive|content|populated|append|prepend|^input|message/i;

function comfyValues(nodes, workflow) {
  const cache = new Map(), visiting = new Set(); let budget = 8192;
  const isLink = value => Array.isArray(value) && value.length === 2 && Number.isInteger(value[1]) && value[1] >= 0 && object(nodes[String(value[0])]);
  const resolve = (value, depth = 0) => {
    if (--budget < 0 || depth > 64) return undefined;
    if (['string', 'number', 'boolean'].includes(typeof value)) return typeof value === 'string' && value.length > 32768 ? undefined : value;
    if (!isLink(value)) return undefined;
    const key = `${value[0]}:${value[1]}`;
    if (visiting.has(key)) return undefined;
    if (cache.has(key)) return cache.get(key);
    visiting.add(key);
    const node = nodes[String(value[0])], type = node.class_type || '', input = node.inputs || {}, port = value[1];
    const get = field => resolve(unwrap(input[field]), depth + 1);
    const join = values => values.every(v => typeof v === 'string') ? [...new Set(values)].filter(Boolean).join('\n') : undefined;
    let output;
    if (port === 0 && switched[type]) output = get(switched[type](get));
    else if (port === 0 && type === 'StringConcatenate') { const parts = [get('string_a'), get('string_b')], between = get('delimiter') ?? ''; if ([...parts, between].every(v => typeof v === 'string')) output = parts.join(between); }
    else if (port === 0 && type === 'easy promptConcat') {
      const parts = ['prompt1', 'separator', 'prompt2'].map(k => Object.hasOwn(input, k) ? get(k) : '');
      if (parts.every(v => v !== undefined)) output = parts.join('');
    } else if (port === 0 && type === 'easy promptReplace') {
      output = get('prompt');
      for (const n of [1, 2, 3]) {
        const find = get('find' + n) ?? '', put = get('replace' + n) ?? '';
        if (typeof output !== 'string' || typeof find !== 'string' || typeof put !== 'string' || !find && put) { output = undefined; break; }
        if (find) output = output.replaceAll(find, () => put);
      }
    } else if (port === 0 && type === 'JoinStringMulti' && input.return_list === false) {
      const count = get('inputcount'), parts = Array.from({ length: Math.min(count, 64) || 0 }, (_, n) => input['string_' + (n + 1)] === undefined ? '' : get('string_' + (n + 1)));
      if (count <= 64 && parts.every(v => typeof v === 'string')) output = parts.filter((v, n) => !n || v).join(get('delimiter') ?? '');
    } else if (port === 0 && type === 'CR Text') output = get('text');
    // These write what they showed into the workflow that is saved with the picture: it is what came out of the nodes before them.
    else if (port === 0 && /^(?:easy showAnything|ShowText\|pysssss)$/.test(type)) {
      output = get(type === 'easy showAnything' ? 'anything' : 'text');
      const shown = workflow?.nodes?.find?.(n => String(n?.id) === String(value[0]))?.widgets_values;
      const text = Array.isArray(shown) ? shown.flat(2) : [];
      if (output === undefined && text.length === 1 && typeof text[0] === 'string' && text[0]) output = text[0];
    }
    else if (port === 0 && /^(PrimitiveString(?:Multiline)?|PrimitiveInt|PrimitiveFloat|PrimitiveBoolean)$/.test(type)) output = get('value');
    else if (port === 0 && type === 'Seed (rgthree)') { const seed = get('seed'); if (Number.isSafeInteger(seed) && seed >= 0) output = seed; }
    else if (port === 0 && /^(Int|Float|Cfg|Seed) Literal \(Image Saver\)$/.test(type)) output = get(type.split(' ')[0].toLowerCase());
    else if (port === 0 && /^(Sampler|Scheduler) Selector \(Image Saver\)$/.test(type)) output = get(type.startsWith('Sampler') ? 'sampler_name' : 'scheduler');
    else if (port === 0 && type === 'KSamplerSelect') output = get('sampler_name');
    else if (port === 0 && type === 'Reroute') output = get(Object.keys(input)[0]);
    else if (port === 0 && /^CLIPTextEncode(?:SDXL|SDXLRefiner|Flux)?$/.test(type)) {
      output = Object.hasOwn(input, 'text') ? get('text') : join(['text_g', 'text_l', 'clip_l', 't5xxl'].filter(k => Object.hasOwn(input, k)).map(get));
    } else if ([0, 1, 2, 3].includes(port) && type === 'Anythingwhatiwant_PromptEncoder') {
      // Native PromptEncoder's string outputs are the effective encoded text.
      // Connected generators/LoRA text must resolve; widget previews are stale.
      const positive = port === 0 || port === 2;
      const linked = positive ? 'positive_in' : 'negative_in';
      const body = input[linked] == null ? get(positive ? 'positive_prompt' : 'negative_prompt') : get(linked);
      if (positive) {
        const enabled = input.lora_prompt_enabled ?? true;
        const addition = enabled === false || input.lora_prompt == null ? '' : enabled === true ? get('lora_prompt') : undefined;
        if (typeof body === 'string' && typeof addition === 'string') {
          const tail = addition.trim().replace(/^[ ,]+/, ''), head = body.trimEnd();
          output = !addition.trim() ? body : !body.trim() ? addition.trim() : !tail ? head : head + (/[,;:]$/.test(head) ? ' ' : ', ') + tail;
        }
      } else if (typeof body === 'string' && (port === 3 || (input.negative_mode ?? 'normal') === 'normal')) output = body;
    } else if ((port === 0 || port === 1) && type === 'TextEncodeQwenImage21') output = get(port === 0 ? 'prompt' : 'negative_prompt');
    // Native reference editing appends image latents without changing the
    // encoded caption. The third output is an empty latent, never text.
    else if ((port === 0 || port === 1) && type === 'ReferenceMultiLatent') output = get(port === 0 || input.negative == null ? 'positive' : 'negative');
    else if (port === 0 && type === 'ConditioningZeroOut') output = '';
    else if (port === 0 && type === 'ConditioningCombine') output = join([get('conditioning_1'), get('conditioning_2')]);
    else if (port === 0 && type === 'ConditioningConcat') output = join([get('conditioning_to'), get('conditioning_from')]);
    else if (port === 0 && ['StringStrip', 'StringMultiReplace'].includes(type)) {
      const source = get('input_string'), strip = type === 'StringStrip', rules = get(strip ? 'strings_to_remove' : 'replacement_pairs'), delimiter = get('replacement_delimiter') ?? '::';
      const flagsKnown = ['match_case','match_whole_string','preserve_punctuation','remove_extra_spaces','sort_by_length','use_regex'].every(k => input[k] === undefined || typeof input[k] === 'boolean');
      if (flagsKnown && typeof source === 'string' && typeof rules === 'string' && !input.use_regex && typeof delimiter === 'string' && delimiter) {
        const pairs = rules.split(/\r?\n/).map(line => { const at = line.indexOf(delimiter); return strip ? [line.trim(), ''] : at < 0 ? ['', ''] : [line.slice(0, at).trim(), line.slice(at + delimiter.length)]; }).filter(([search]) => search);
        if (pairs.length <= 256) {
          if (strip || input.sort_by_length !== false) pairs.sort((a,b) => b[0].length - a[0].length || (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0));
          output = source;
          // Python's word boundaries are Unicode-aware; JS \b is ASCII-only.
          const word = '[\\p{L}\\p{N}_]', boundary = `(?:(?<=${word})(?!${word})|(?<!${word})(?=${word}))`;
          for (const [search, replacement] of pairs) {
            const whole = input.match_whole_string ?? strip, preserve = input.preserve_punctuation !== false;
            let pattern = escapePattern(search);
            if (whole) pattern = preserve ? boundary + pattern + boundary : `(?:${boundary}|(?<=\\s)|^)${pattern}(?:[,;:.])?(?=\\s|$)`;
            else if (!preserve) pattern += '(?:[,;:.])?';
            output = output.replace(new RegExp(pattern, input.match_case ? 'gu' : 'giu'), () => replacement);
            if (output.length > 32768) { output = undefined; break; }
          }
          if (output !== undefined && input.remove_extra_spaces !== false) output = output.replace(/\s+([,;:.])/g, '$1').replace(/\s{2,}/g, ' ').trim();
        }
      }
    } else if (port === 0 && ['DynamicStringConcat', 'MoonPack_DynamicStringConcat'].includes(type)) {
      const keys = Object.keys(input).filter(k => /^input_\d+$/.test(k)).sort((a,b) => Number(a.slice(6)) - Number(b.slice(6)));
      const values = keys.map(get), separator = get('separator') ?? '', prefix = get('prefix') ?? '', suffix = get('suffix') ?? '', template = get('template') ?? '';
      // Template formatting has Python-specific behavior; retain the graph if used.
      if (!template && [separator, prefix, suffix, ...values].every(v => typeof v === 'string')) {
        const parts = values.map(v => input.strip_whitespace ? v.trim() : v).filter(v => !input.ignore_empty || v);
        output = prefix + parts.join(separator) + suffix;
      }
    } else if ([2, 3].includes(port) && type === 'Lora Loader (LoraManager)') {
      const loras = unwrap(input.loras);
      // Active trigger words require external LoRA metadata unavailable in the PNG.
      if (Array.isArray(loras) && loras.every(v => object(v) && v.active === false) && !input.lora_stack) output = '';
    } else if (port === 0 && type === 'TriggerWord Toggle (LoraManager)') {
      const original = get('orinalMessage') ?? '', override = Object.hasOwn(input, 'trigger_words') ? get('trigger_words') : '', toggles = unwrap(input.toggle_trigger_words);
      const words = v => [...new Set(v.split(',').map(s => s.trim()).filter(Boolean))].sort().join(',');
      if (typeof original === 'string' && typeof override === 'string') {
        if (override && words(override) !== words(original)) output = override;
        else if (!toggles || Array.isArray(toggles) && !toggles.length) output = original;
        else if (Array.isArray(toggles) && !input.allow_strength_adjustment && toggles.every(v => object(v) && !v.items)) output = toggles.filter(v => v.active && typeof v.text === 'string').map(v => v.text.trim()).filter(Boolean).join(', ');
      }
    } else if ([0, 1].includes(port) && type === 'Prompt (LoraManager)') {
      const text = get('text'), triggers = Object.keys(input).filter(k => /^trigger_words(?:_?\d+)?$/.test(k)).map(get);
      if (typeof text === 'string' && !/__[^\n]*?__|\{[^\n}]*\|/.test(text) && triggers.every(v => typeof v === 'string')) output = [...triggers.filter(Boolean), text].join(', ');
    }
    // Whatever else is done to an encoded text (an area, a reference, noise), its words stay as they are.
    else if (port < 2 && !Object.keys(input).some(name => /text|prompt/i.test(name))) {
      const through = port === 1 ? 'negative' : isLink(input.positive) ? 'positive' : 'conditioning';
      if (isLink(input[through])) output = get(through);
    }
    if (typeof output === 'string' && output.length > 32768) output = undefined;
    visiting.delete(key); cache.set(key, output); return output;
  };
  // Past a node that is not known its wording is still there, in what goes into it: every piece in order. Not word for word what was used.
  const gather = value => {
    const seen = new Set(), pieces = new Set();
    const walk = (link, depth) => {
      const known = resolve(link);
      if (typeof known === 'string') { if (known.trim()) pieces.add(known.trim()); return; }
      if (!isLink(link) || depth > 64 || seen.has(link.join())) return;
      seen.add(link.join());
      const { class_type: type = '', inputs: input = {} } = nodes[String(link[0])];
      const through = ['positive', 'conditioning'].find(name => isLink(input[name]));
      if (through && !Object.keys(input).some(name => /text|prompt/i.test(name))) { if (link[1] < 2) walk(input[through], depth + 1); return; }
      if (noText.test(type)) return;
      if (switched[type]) { walk(input[switched[type](k => resolve(unwrap(input[k])))], depth + 1); return; }
      if (typeof input.populated_text === 'string' && input.populated_text.trim()) { pieces.add(input.populated_text.trim()); return; }
      for (const [name, held] of Object.entries(input)) {
        if (noWording.test(name) || name === 'positive_prompt' && isLink(input.positive_in)) continue;
        const own = unwrap(held);
        if (isLink(own)) walk(own, depth + 1);
        else if (typeof own === 'string' && own.length <= 32768 && /\p{L}{2}/u.test(own) && (wording.test(name) || own.length > 11 && /\s/.test(own.trim()))) pieces.add(own.trim());
      }
    };
    walk(value, 0);
    return [...pieces].join('\n');
  };
  return { resolve, isLink, gather };
}

export function comfySelection(nodes, filename, workflow) {
  const { resolve, isLink, gather } = comfyValues(nodes, workflow);
  const upstream = (value, seen = new Set(), depth = 0) => {
    if (depth > 64 || !isLink(value)) return seen;
    const id = String(value[0]); if (seen.has(id) || seen.size >= 4096) return seen;
    seen.add(id); for (const v of Object.values(nodes[id].inputs || {})) upstream(v, seen, depth + 1); return seen;
  };
  // A class such as "Sampler Selector (Image Saver)" is not an image output.
  let outputs = Object.entries(nodes).filter(([,n]) => object(n) && /save|preview|output/i.test(n.class_type || '') && ['images', 'image'].some(k => isLink(n.inputs?.[k])));
  const basename = value => typeof value === 'string' ? value.replaceAll('\\', '/').split('/').at(-1) : '';
  const name = basename(filename);
  if (name) {
    const matching = outputs.filter(([,n]) => {
      const prefix = basename(resolve(n.inputs?.filename_prefix));
      return prefix && new RegExp(`^${escapePattern(prefix)}_\\d+_?\\.[^.]+$`, 'i').test(name);
    });
    if (matching.length) outputs = matching;
  }
  const scopes = outputs.length ? outputs.map(([id]) => upstream([id,0])) : [new Set(Object.keys(nodes))];
  const used = new Set(scopes.flatMap(scope => [...scope]));
  const entries = Object.entries(nodes).filter(([id,n]) => object(n) && used.has(id));
  const candidates = entries.filter(([,n]) => /sampler|detailer|ultimatesdupscale/i.test(n.class_type || '') && (n.inputs?.positive !== undefined || n.inputs?.negative !== undefined));
  const terminals = scopes.map(scope => {
    const scoped = candidates.filter(([id]) => scope.has(id)), preceding = new Set();
    for (const [id,n] of scoped) for (const v of Object.values(n.inputs || {})) for (const u of upstream(v)) if (u !== id) preceding.add(u);
    return scoped.filter(([id]) => !preceding.has(id));
  });
  // Multiple output branches must agree on the generation node. Downstream
  // depth/segmentation samplers never replace a text-conditioned generation.
  const selected = terminals.length && terminals.every(t => t.length === 1 && t[0][0] === terminals[0][0]?.[0]) ? terminals[0][0] : null;
  // The wording where it cannot be read for certain: of the chosen generation, or else of the one that the others start from.
  const gathered = () => {
    if (selected) return gather(selected[1].inputs.positive);
    const said = entries.map(([id, n]) => [id, n.inputs?.positive ?? (/guider/i.test(n.class_type || '') ? n.inputs?.conditioning : undefined)]).filter(([, v]) => isLink(v));
    const ids = new Set(said.map(([id]) => id)), texts = new Set();
    for (const [id, v] of said) if (![...Object.values(nodes[id].inputs)].some(link => [...upstream(link)].some(from => ids.has(from)))) texts.add(gather(v));
    texts.delete('');
    return texts.size === 1 ? [...texts][0] : '';
  };
  return { entries, selected, resolve, gathered };
}

function manualSigmaSteps(nodes, link, resolve) {
  if (!Array.isArray(link) || link.length !== 2 || link[1] !== 0 || nodes[String(link[0])]?.class_type !== 'ManualSigmas') return null;
  const text = resolve(unwrap(nodes[String(link[0])].inputs?.sigmas));
  // Only a literal decimal list is reconstructable. Comfy's ManualSigmas
  // parser does not support scientific notation, and unknown scheduler code
  // or its displayed node title must not become guessed generation settings.
  if (typeof text !== 'string' || text.length > 32768) return null;
  const tokens = text.trim().split(/[\s,]+/);
  if (tokens.length < 2 || tokens.length > 10001 || tokens.some(token => !/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(token))) return null;
  const sigmas = tokens.map(Number);
  if (sigmas.some((value, index) => !Number.isFinite(value) || value < 0 || index > 0 && value >= sigmas[index - 1])) return null;
  return sigmas.length - 1;
}

// Read the same text block for gallery indexing and on-demand lookups of
// archived resource weights. Older gallery caches retain the raw comment.
const lowerKeys=raw=>Object.fromEntries(Object.entries(raw).map(([k,v])=>[k.toLowerCase(),v]));
const generationText=folded=>folded.parameters||folded.usercomment||folded.comment||folded.xpcomment||folded.imagedescription;
function parameterText(text) {
  const p=text.search(/(?:^|\n)Steps:\s*\d/i),prompt=p>=0?text.slice(0,p).trim():text, facts=p>=0?text.slice(p).trim():'';
  const entries=facts.split(/,\s*(?=[A-Za-z][A-Za-z0-9 _./-]{0,48}:)/).map(token=>{const i=token.indexOf(':');return i<0?['','']:[token.slice(0,i).trim().toLowerCase(),token.slice(i+1).trim()];});
  return {prompt,entries};
}

export function embeddedCivitaiResources(metadata) {
  if (metadata.metadataFormat!=='parameters-text') return [];
  const text=generationText(lowerKeys(metadata.raw||{}));
  if (typeof text!=='string' || text.length>MAX_TEXT || !/civitai resources:/i.test(text)) return [];
  const fields=parameterText(text).entries.filter(([key])=>key==='civitai resources');
  if (fields.length!==1) return [];
  const list=parse(fields[0][1]);
  return Array.isArray(list) && list.length<=64 ? list : [];
}

export function normalizeGeneration(raw, options = {}) {
  const result={status:'not_found',source:'',metadataFormat:'unknown',positive:'',negative:'',parameters:[],references:[],workflow:null,promptGraph:null,keys:Object.keys(raw).slice(0,64),raw};
  const params=new Map(), refs=new Map();
  const addParam=(key,value)=>{const label=PARAMS[key.toLowerCase()];if(label&&scalar(value)!=='')params.set(label,scalar(value));};
  const addRef=ref=>{
    if(refs.size>=64)return; ref={...ref,kind:referenceKind(ref.kind),name:bounded(ref.name,512)};
    if(!ref.name&&!ref.hash&&!ref.air&&!ref.versionId&&!ref.modelId)return;
    const key=[ref.kind,ref.name,ref.hash,ref.air,ref.versionId,ref.modelId].join('|');refs.set(key,ref);
  };
  let budget=8192;
  function resources(value,context=false,depth=0){
    if(depth>12||--budget<0)return;
    if(typeof value==='string'){if(value.length<=MAX_TEXT)resources(parse(value),context,depth+1);return;}
    if(Array.isArray(value)){for(const item of value.slice(0,4096))resources(item,context,depth+1);return;}
    if(!object(value))return;
    if(context){
      const air=bounded(value.air,512),match=air.match(/^urn:air:[^:]+:([^:]+):civitai:(\d+)@(\d+)(?:\..*)?$/i);
      const hashes=object(value.hashes)?Object.entries(value.hashes).filter(([,h])=>typeof h==='string'&&/^[\da-f]{8,128}$/i.test(h)).map(([algorithm,digest])=>({algorithm:algorithm.toUpperCase(),digest:digest.toUpperCase()})):[];
      const hash=bounded(value.hash||value.modelHash,128)||hashes[0]?.digest||'';
      const id=value.modelVersionId||value.versionId||match?.[3]; const mid=value.modelId||match?.[2];
      addRef({kind:resourceKind(value,match?.[1]),name:value.fileName||value.filename||value.modelName||value.name||value.versionName||'',hash: /^[\da-f]{8,128}$/i.test(hash)?hash.toUpperCase():'',algorithm:value.hashAlgorithm||hashes[0]?.algorithm||'',hashes,air,versionId:/^\d+$/.test(String(id))?String(id):'',modelId:/^\d+$/.test(String(mid))?String(mid):'',fileId:value.fileId?String(value.fileId):'',url:bounded(value.url,2048)});
    }
    for(const [key,nested]of Object.entries(value).slice(0,256))if(nested&&typeof nested==='object'||typeof nested==='string'&&/resources|metadata|civitai/i.test(key))resources(nested,/resources|civitai/i.test(key),depth+1);
  }
  const folded=lowerKeys(raw);
  const text=generationText(folded);
  if(typeof text==='string'){
    const parsed=parse(text);
    if(object(parsed)){resources(parsed,true);for(const [k,v]of Object.entries(parsed))addParam(k,v);result.positive=bounded(parsed.prompt||parsed.positive);result.negative=bounded(parsed.negativePrompt||parsed.negative);result.source='Structured metadata';result.metadataFormat='structured';}
    else if(!text.trim().startsWith('<')){
      const {prompt,entries}=parameterText(text);
      const neg=prompt.search(/(?:^|\n)Negative prompt:\s*/i);
      result.positive=bounded(neg<0?prompt:prompt.slice(0,neg));result.negative=bounded(neg<0?'':prompt.slice(neg).replace(/^\s*Negative prompt:\s*/i,''));result.source='Generation parameters';result.metadataFormat='parameters-text';
      const map=Object.fromEntries(entries);
      for(const[k,v]of Object.entries(map))addParam(k,v);
      // A1111 sd_models.CheckpointInfo uses SHA-256[:10] for Model hash.
      // This does not identify arbitrary short hashes (or LoRA/addnet hashes).
      if(map.model||map['model hash'])addRef({kind:'checkpoint',name:map.model||'',hash:map['model hash']||'',algorithm:/^[\da-f]{10}$/i.test(map['model hash']||'')?'AUTOV2':''});
      for(const[k,v]of Object.entries(map))if(/resources/.test(k))resources(v,true);
      if(map['lora hashes'])for(const pair of map['lora hashes'].replace(/^"|"$/g,'').split(/,\s*/)){const m=pair.match(/^(.+):\s*([\da-f]{8,64})$/i);if(m)addRef({kind:'lora',name:m[1],hash:m[2].toUpperCase(),algorithm:''});}
    }
  }
  // Native archive parameters describe the executed text (including generated
  // prompts), while its graph can contain authoring widgets and LoRA tags.
  const archive=parse(folded.anythingwhatiwant_generation_archive);
  const nativeParameters=result.metadataFormat==='parameters-text'&&archive?.schema_version===1&&object(archive.fields);
  const graph=parse(folded.prompt);
  if(object(graph)&&Object.keys(graph).length<=4096&&Object.values(graph).some(n=>object(n)&&n.class_type)){
    result.promptGraph=graph;result.source='ComfyUI API graph';result.metadataFormat='comfy-api';
    const nodes=graph;
    const saved = parse(folded.workflow), { entries, selected, resolve, gathered } = comfySelection(nodes, options.filename, object(saved) ? saved : undefined);
    if(selected){
      const inputs=selected[1].inputs||{},positive=resolve(inputs.positive),negative=resolve(inputs.negative);
      // Unsupported graph nodes cannot erase text already saved in the file.
      if(!nativeParameters&&typeof positive==='string')result.positive=bounded(positive);
      if(!nativeParameters&&typeof negative==='string')result.negative=bounded(negative);
      for(const[k,v]of Object.entries(inputs))if(PARAMS[k.toLowerCase()])addParam(k,resolve(v));
      if(selected[1].class_type==='SamplerCustom'){
        const steps=manualSigmaSteps(nodes,inputs.sigmas,resolve);
        if(steps!==null){addParam('steps',steps);addParam('scheduler','Manual sigmas');}
      }
    }
    if(!nativeParameters&&!result.positive.trim()&&!(selected&&typeof resolve(selected[1].inputs?.positive)==='string')){
      const words=bounded(gathered());
      if(words){result.positive=words;result.gathered=true;}
    }
    const loraNames=(value,depth=0)=>{
      if(depth>8)return;
      if(typeof value==='string'){if(value&&!/^(none|null|disabled|off)$/i.test(value))addRef({kind:'lora',name:value});return;}
      if(Array.isArray(value)){
        if(value.length===2&&nodes[String(value[0])]&&Number.isInteger(value[1]))return;
        if(typeof value[0]==='string'&&typeof value[1]==='number'){if(value[1]!==0||typeof value[2]==='number'&&value[2]!==0)loraNames(value[0],depth+1);return;}
        for(const entry of value.slice(0,64))loraNames(entry,depth+1);return;
      }
      if(object(value)){
        if(Object.hasOwn(value,'__value__')){loraNames(value.__value__,depth+1);return;}
        if(value.active===false||value.on===false||value.enabled===false||value.enable===false||value.strength===0||value.strength_model===0&&value.strength_clip===0)return;
        const name=value.lora||value.lora_name||value.name||value.filename;
        if(typeof name==='string')loraNames(name,depth+1);
        else for(const[k,v]of Object.entries(value).slice(0,64))if(/lora|stack/i.test(k))loraNames(v,depth+1);
      }
    };
    for(const[,n]of entries){
      const inputs=n.inputs||{};
      for(const[k,v]of Object.entries(inputs)){
        const kind=inputReferenceKind(k,n.class_type);
        if(kind&&typeof v==='string'&&v&&!/^(none|null|disabled)$/i.test(v))addRef({kind,name:v});
      }
      for(const[k,v]of Object.entries(inputs)){
        const folded=k.toLowerCase().replace(/[_ -]/g,'');
        if(!/^lora(?:name|s|stack)?\d*$/.test(folded))continue;
        const number=folded.match(/\d+$/)?.[0];
        if(inputs.enabled===false||inputs.on===false||inputs.strength_model===0&&inputs.strength_clip===0)continue;
        if(number&&(inputs['lora_enabled_'+number]===false||inputs['switch_'+number]==='Off'||inputs['lora_strength_'+number]===0))continue;
        loraNames(v);
      }
    }
  }else if(typeof folded.prompt==='string'&&!result.positive&&!object(graph)){result.positive=bounded(folded.prompt);result.source='Embedded prompt';result.metadataFormat='prompt-text';}
  const workflow=parse(folded.workflow);if(object(workflow)&&Array.isArray(workflow.nodes)&&workflow.nodes.length<=4096){result.workflow=workflow;if(!result.promptGraph){result.source='ComfyUI workflow';result.metadataFormat='comfy-workflow';}}
  if(!result.negative)result.negative=bounded(folded.negative||folded['negative prompt']);
  for(const value of Object.values(raw))resources(value,false);
  for(const[key,value]of Object.entries(raw))if(/resources|civitai/i.test(key))resources(value,true);
  for(const match of result.positive.matchAll(/<lora:([^:>]+)(?::[^>]*)?>/gi))addRef({kind:'lora',name:match[1]});
  result.references=[...refs.values()];result.parameters=[...params].map(([label,value])=>({label,value}));
  if(result.positive||result.negative||result.parameters.length||result.references.length||result.workflow||result.promptGraph)result.status='available';
  if(result.metadataFormat==='unknown'&&result.references.length){result.source='Structured metadata';result.metadataFormat='structured';}
  return result;
}

const FORMAT_LABELS={'parameters-text':'Generation parameters','comfy-api':'ComfyUI API graph','comfy-workflow':'ComfyUI workflow',structured:'Structured metadata','prompt-text':'Embedded prompt',unknown:''};

function repairCachedComfyGeneration(metadata, raw, options, reparsed) {
  const embedded=Object.entries(raw).find(([key])=>key.toLowerCase()==='prompt')?.[1];
  const graph=metadata.promptGraph||(typeof embedded==='string'&&embedded.length>MAX_TEXT?null:parse(embedded));
  if(!object(graph)||Object.keys(graph).length>4096||!(typeof metadata.positive!=='string'||!metadata.positive.trim()||Object.values(graph).some(node=>object(node)&&['TextEncodeQwenImage21','Anythingwhatiwant_PromptEncoder','ReferenceMultiLatent'].includes(node.class_type))))return metadata;
  const fresh=reparsed||normalizeGeneration({...raw,prompt:graph,...(metadata.workflow?{workflow:metadata.workflow}:{})},options);
  const empty=value=>value===undefined||value===null||typeof value==='string'&&!value.trim();
  const patch={};
  for(const key of ['positive','negative'])if(empty(metadata[key])&&!empty(fresh[key]))patch[key]=fresh[key];
  if(patch.positive&&fresh.gathered)patch.gathered=true;
  const parameters=Array.isArray(metadata.parameters)?[...metadata.parameters]:[];
  let newParameters=false;
  for(const fact of fresh.parameters){
    const matching=parameters.filter(value=>value?.label===fact.label);
    if(matching.some(value=>!empty(value.value)))continue;
    const index=parameters.findIndex(value=>value?.label===fact.label);
    if(index<0)parameters.push(fact);
    else parameters[index]={...parameters[index],value:fact.value};
    newParameters=true;
  }
  if(newParameters)patch.parameters=parameters;
  const references=Array.isArray(metadata.references)?[...metadata.references]:[];
  const identity=ref=>[referenceKind(ref.kind),ref.name||ref.hash||ref.air||ref.versionId||ref.modelId].join('|');
  const known=new Set(references.map(identity));
  for(const ref of fresh.references){const key=identity(ref);if(!known.has(key)){known.add(key);references.push(ref);}}
  if(references.length!==(metadata.references?.length||0))patch.references=references;
  // Only missing facts are repaired. Hand-curated prompts/parameters, resource
  // annotations and the preserved graph/raw objects remain authoritative.
  return Object.keys(patch).length?{...metadata,...patch}:metadata;
}

// Correct presentation/roles from the already cached embedded text. This does
// not touch the original image, rebuild thumbnails or invalidate 40k scan rows.
// Preserve cached prompt reconstruction, annotations, raw text and graph objects.
export function normalizeCachedGeneration(metadata, options = {}) {
  if(!object(metadata))return metadata;
  const raw=object(metadata.raw)?metadata.raw:{};
  if(Object.hasOwn(FORMAT_LABELS,metadata.metadataFormat))return repairCachedComfyGeneration(metadata,raw,options);
  const reparsed=normalizeGeneration({...raw,...(metadata.promptGraph?{prompt:metadata.promptGraph}:{}),...(metadata.workflow?{workflow:metadata.workflow}:{})},options);
  let metadataFormat=reparsed.metadataFormat;
  if(metadataFormat==='unknown'){
    if(/A1111|Forge|Generation parameters/i.test(metadata.source||''))metadataFormat='parameters-text';
    else if(metadata.source==='Structured metadata')metadataFormat='structured';
    else if(metadata.source==='Embedded prompt')metadataFormat='prompt-text';
  }
  const references=reparsed.references.length?reparsed.references:(metadata.references||[]).map(ref=>({...ref,kind:referenceKind(ref.kind)}));
  return repairCachedComfyGeneration({...metadata,source:FORMAT_LABELS[metadataFormat],metadataFormat,references},raw,options,reparsed);
}

// Generic model references are lookup candidates, not confirmed generation
// models. The relation consumer must require a checkpoint/diffusion/LoRA match
// before showing them. Explicit support files never enter that lookup flow.
export function generationModelReferences(metadata) {
  return (metadata?.references||[]).filter(ref=>['checkpoint','diffusion','lora','model'].includes(referenceKind(ref.kind)));
}
