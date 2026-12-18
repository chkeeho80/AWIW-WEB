import { promises as fs } from 'node:fs';
import path from 'node:path';
import { mediaToolPath as tool } from './media-tools.mjs';
import { spawn } from 'node:child_process';
import { parseVideoEditSrt, videoEditRange } from './edit-video-settings.mjs';
import { videoColorTransformFilter } from './comfy-video-color-transform.mjs';
import { fail } from './app-error.mjs';
import { FFMPEG_TIME_PER_SECOND_MS, FFMPEG_STALL_MS } from './ffmpeg-watch.mjs';

const fraction = value => { const [a, b = 1] = String(value || '').split('/').map(Number); return a / b; };
const hex = value => value.replace('#', '0x');
export const escapeVideoFilterPath = value => String(value).replaceAll('\\', '/').replaceAll(':', '\\:').replaceAll("'", "'\\''").replaceAll('[', '\\[').replaceAll(']', '\\]');

// Only this owner emits ASS syntax. Literal backslashes are separated from
// following text (as in FFmpeg's plain-text ASS encoder), and braces use
// libass literal escapes. User SRT cannot introduce styling or positioning.
const literalAssText = value => value.replaceAll('\\', '\\\u2060').replaceAll('{', '\\{').replaceAll('}', '\\}').replaceAll('\n', '\\N');
function subtitleDocument(cues, subs, face, size, start, duration) {
  const stamp = value => { const cs = Math.round(Math.max(0, value) * 100); return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
  const rgb = subs.color.slice(1), colour = '&H00' + rgb.slice(4, 6) + rgb.slice(2, 4) + rgb.slice(0, 2);
  const family = String(face.family || face.name).replace(/[\r\n,]/g, ' ');
  const position = subs.position ? `{\\an2\\pos(${Math.round(subs.position.x * size.width)},${Math.round(subs.position.y * size.height)})}` : '';
  const events = cues.flatMap(cue => {
    const from = Math.max(0, cue.start - start), to = Math.min(duration, cue.end - start);
    return to <= from ? [] : [`Dialogue: 0,${stamp(from)},${stamp(to)},Default,,0,0,0,,${position}${literalAssText(cue.text)}`];
  });
  if (!events.length) return null;
  // Script dimensions, font size, outline and margins all use output pixels.
  // With no explicit position this matches the prior bottom-centred SRT style.
  return `[Script Info]\nScriptType: v4.00+\nPlayResX: ${size.width}\nPlayResY: ${size.height}\nScaledBorderAndShadow: yes\nYCbCr Matrix: None\nWrapStyle: 0\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,${family},${subs.fontSize * (face.assScale || 1)},${colour},${colour},&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,${subs.outline},0,2,10,10,${Math.round(subs.margin * size.height)},1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${events.join('\n')}\n`;
}

// FreeType drawtext sizes the EM; libass sizes the ascender/descender line box.
// Reading the registered font's own metrics keeps one UI pixel size consistent
// across titles and subtitles instead of assuming every font has a 1:1 box.
export async function readVideoEditFontInfo(filename) {
  const buffer = await fs.readFile(filename);
  if (buffer.length < 12 || buffer.length > 32 * 1024 ** 2) return { assScale: 1 };
  const tables = {}, count = buffer.readUInt16BE(4);
  if (12 + count * 16 > buffer.length) return { assScale: 1 };
  for (let i = 0; i < count; i++) { const at = 12 + i * 16, offset = buffer.readUInt32BE(at + 8), length = buffer.readUInt32BE(at + 12); if (offset + length <= buffer.length) tables[buffer.toString('ascii', at, at + 4)] = { offset, length }; }
  let assScale = 1;
  if (tables.head?.length >= 20 && tables.hhea?.length >= 10) {
    const units = buffer.readUInt16BE(tables.head.offset + 18), hhea = tables.hhea.offset, os = tables['OS/2'];
    const typo = os?.length >= 74 && (buffer.readUInt16BE(os.offset + 62) & 128) !== 0;
    const ascent = buffer.readInt16BE(typo ? os.offset + 68 : hhea + 4), descent = buffer.readInt16BE(typo ? os.offset + 70 : hhea + 6);
    const ratio = units ? (ascent - descent) / units : 1; if (ratio >= 0.5 && ratio <= 3) assScale = ratio;
  }
  let family;
  if (tables.name?.length >= 6) {
    const base = tables.name.offset, count = buffer.readUInt16BE(base + 2), stringBase = base + buffer.readUInt16BE(base + 4), names = [];
    if (6 + count * 12 <= tables.name.length) for (let i = 0; i < count; i++) {
      const at = base + 6 + i * 12, platform = buffer.readUInt16BE(at), language = buffer.readUInt16BE(at + 4), nameId = buffer.readUInt16BE(at + 6), length = buffer.readUInt16BE(at + 8), offset = stringBase + buffer.readUInt16BE(at + 10);
      if (![1, 16].includes(nameId) || offset + length > base + tables.name.length || length > 512) continue;
      let value;
      if ([0, 3].includes(platform) && length % 2 === 0) value = Buffer.from(buffer.subarray(offset, offset + length)).swap16().toString('utf16le');
      else if (platform === 1) value = buffer.toString('latin1', offset, offset + length);
      if (value && !/[\x00-\x1f,='\\]/.test(value)) names.push({ value, score: (nameId === 16 ? 10 : 0) + (language === 0x409 ? 5 : platform === 0 ? 3 : 0) });
    }
    family = names.sort((a, b) => b.score - a.score)[0]?.value;
  }
  return { assScale, ...(family ? { family } : {}) };
}

export function createVideoEditMedia({ ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'), spawnProcess = spawn, processTimeoutMs = 1800000 } = {}) {
  const processes = new Set();
  let closed = false;
  // A run that reports progress (a render of `seconds` of video) may take processTimeoutMs plus time in step with its length
  // (ffmpeg-watch.mjs), and is stopped once it stops reporting progress for FFMPEG_STALL_MS; a short probe keeps the fixed limit.
  function execute(binary, args, { signal, limit = 2 * 1024 ** 2, progress, seconds = 0 } = {}) {
    if (closed || signal?.aborted) return Promise.reject(fail(499, 'Video editing was stopped.'));
    return new Promise((resolve, reject) => {
      let child, settled = false, stopped, bytes = 0, errorBytes = 0, tail = '';
      const output = [], errors = [];
      const finish = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); clearTimeout(stall); signal?.removeEventListener('abort', abort); processes.delete(stop); error ? reject(error) : resolve(result); };
      const stop = error => { if (stopped) return; stopped = error; child?.kill('SIGKILL'); };
      const abort = () => stop(fail(499, 'Video editing was canceled.'));
      const timer = setTimeout(() => stop(fail(408, 'Video editing exceeded its processing time limit.')), processTimeoutMs + (progress && seconds > 0 ? seconds * FFMPEG_TIME_PER_SECOND_MS : 0));
      let stall; const still = () => { if (!progress || settled) return; clearTimeout(stall); stall = setTimeout(() => stop(fail(408, 'Video editing stopped making progress for two minutes, so it was stopped.')), FFMPEG_STALL_MS); };
      still();
      signal?.addEventListener('abort', abort, { once: true }); processes.add(stop);
      try { child = spawnProcess(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
      catch (error) { finish(error); return; }
      child.stdout.on('data', part => {
        if (progress) {
          tail += part.toString('utf8'); const lines = tail.split(/\r?\n/); tail = lines.pop() || '';
          for (const line of lines) { if (/^[a-z_0-9]+=/.test(line)) still(); const match = /^out_time_us=(\d+)$/.exec(line); if (match) progress(Number(match[1]) / 1000000); }
          if (tail.length > 8192) tail = '';
        } else { bytes += part.length; if (bytes > limit) stop(fail(413, 'The media response exceeds its size limit.')); else output.push(part); }
      });
      child.stderr.on('data', part => { const next = part.subarray(0, Math.max(0, 12000 - errorBytes)); if (next.length) { errorBytes += next.length; errors.push(next); } });
      child.on('error', error => finish(error.code === 'ENOENT' ? fail(503, 'The bundled FFmpeg tools are unavailable. Restore AWIW application dependencies.') : error));
      child.on('close', code => {
        if (stopped) finish(stopped);
        else if (code !== 0) finish(fail(422, 'The video could not be processed. ' + Buffer.concat(errors).toString('utf8').trim().slice(-1600)));
        else finish(null, Buffer.concat(output));
      });
    });
  }
  async function probe(filename, signal) {
    const buffer = await execute(ffprobePath, ['-v', 'error', '-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,webm,avi', '-show_entries', 'stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,sample_aspect_ratio,duration,color_space,color_range,color_transfer,color_primaries,bit_rate,sample_rate,channels,channel_layout:stream_side_data=rotation:format=duration', '-of', 'json', filename], { signal });
    let info; try { info = JSON.parse(buffer.toString('utf8')); } catch { throw fail(422, 'The imported video metadata could not be decoded.'); }
    const video = info.streams?.find(item => item.codec_type === 'video');
    if (!video || !Number.isInteger(video.width) || !Number.isInteger(video.height) || video.width < 2 || video.height < 2 || video.width * video.height > 100000000) throw fail(422, 'Choose a readable video under 100 megapixels per frame.');
    const duration = Number(info.format?.duration || video.duration), fps = fraction(video.avg_frame_rate);
    if (!Number.isFinite(duration) || duration <= 0 || duration > 86400 || !Number.isFinite(fps) || fps <= 0 || fps > 240) throw fail(422, 'Choose a video with a readable duration and frame rate.');
    const rotation = Number(video.side_data_list?.find(item => item.rotation !== undefined)?.rotation || 0);
    const [width, height] = Math.abs(rotation) % 180 === 90 ? [video.height, video.width] : [video.width, video.height];
    const audio=info.streams.find(item=>item.codec_type==='audio'),positiveInteger=value=>Number.isSafeInteger(Number(value))&&Number(value)>0?Number(value):undefined;
    const codec=value=>typeof value==='string'&&/^[A-Za-z0-9_+-]{1,80}$/.test(value)?value:undefined;
    return { width, height, duration, fps, hasAudio: Boolean(audio), codec: codec(video.codec_name), rotation,
      squarePixels: !video.sample_aspect_ratio || ['1:1', '0:1'].includes(video.sample_aspect_ratio), constantRate: fraction(video.r_frame_rate) === fps,
      ...(positiveInteger(video.bit_rate)?{videoBitrate:positiveInteger(video.bit_rate)}:{}),
      ...(codec(audio?.codec_name)?{audioCodec:codec(audio.codec_name)}:{}),
      ...(positiveInteger(audio?.sample_rate)?{audioSampleRate:positiveInteger(audio.sample_rate)}:{}),
      ...(positiveInteger(audio?.channels)?{audioChannels:positiveInteger(audio.channels)}:{}),
      ...(typeof audio?.channel_layout==='string'&&/^[A-Za-z0-9 .()+_-]{1,80}$/.test(audio.channel_layout)?{audioChannelLayout:audio.channel_layout}:{}),
      colorSpace: video.color_space, colorRange: video.color_range, colorTransfer: video.color_transfer, colorPrimaries: video.color_primaries,
      hdr: ['smpte2084', 'arib-std-b67'].includes(video.color_transfer) };
  }
  async function poster(filename, signal, at = 0) {
    return execute(ffmpegPath, ['-v', 'error', '-nostdin', '-threads', '1', '-protocol_whitelist', 'file,pipe', '-ss', String(at), '-i', filename, '-map', '0:v:0', '-frames:v', '1', '-an', '-sn', '-dn', '-vf', "scale=w='min(640,iw)':h='min(640,ih)':force_original_aspect_ratio=decrease", '-c:v', 'png', '-threads', '1', '-f', 'image2pipe', 'pipe:1'], { signal, limit: 8 * 1024 ** 2 });
  }
  async function render({ source, settings, outputFile, scratchDirectory, fonts, watermark, signatureLayer, mode, start, duration, signal, onProgress = () => {} }) {
    const selection = videoEditRange(settings, source), preview = mode === 'preview';
    const offset = preview ? Math.max(0, Math.min(start ?? 0, selection.duration - 0.01)) : 0;
    const seconds = preview ? Math.min(duration ?? 5, 30, selection.duration - offset) : selection.duration;
    if (!Number.isFinite(seconds) || seconds <= 0) throw fail(400, 'Choose a non-empty preview range.');
    if (source.hdr) throw fail(400, 'This editor currently exports SDR video. Convert HDR media to SDR before using these edits.');
    const size = settings.canvas.width ? { width: settings.canvas.width, height: settings.canvas.height } : { width: Math.floor(source.width / 2) * 2, height: Math.floor(source.height / 2) * 2 };
    if (size.width > 4096 || size.height > 4096) throw fail(400, 'Choose an output size up to 4096 pixels per side.');
    const fps = settings.output.fps || source.fps, filters = [], filterGraph = [];
    const crop = settings.crop;
    // A pure RTX upscale does not need an extra H.264/AAC generation before
    // restoration. Preserve its encoded source picture and song packets; all
    // actual edits continue through the renderer below.
    const c = settings.color, audio = settings.audio;
    const unchanged = settings.upscale?.enabled && settings.upscale.engine === 'rtx-vsr' && !preview
      && selection.start === 0 && selection.duration === source.duration && settings.output.format === 'mp4'
      && size.width === source.width && size.height === source.height && fps === source.fps
      && !crop.x && !crop.y && crop.width === 1 && crop.height === 1
      && !c.brightness && c.contrast === 1 && c.saturation === 1 && c.gamma === 1 && !settings.colorTransform
      && !settings.letterbox.enabled && !settings.title.enabled && !settings.watermark.enabled && !settings.subtitles.enabled
      && !audio.muted && !audio.gainDb && !audio.fadeIn && !audio.fadeOut;
    if (unchanged) {
      const current = await probe(source.path, signal);
      if (current.codec === 'h264' && (!current.hasAudio || current.audioCodec === 'aac') && current.rotation === 0 && current.squarePixels && current.constantRate
        && current.width === size.width && current.height === size.height && current.fps === fps) {
        await source.assertCurrent?.();
        await execute(ffmpegPath, ['-v', 'error', '-nostdin', '-n', '-protocol_whitelist', 'file,pipe', '-i', source.path,
          '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-sn', '-dn', '-map_metadata', '-1', '-map_chapters', '-1', '-movflags', '+faststart', outputFile], { signal });
        await source.assertCurrent?.(); onProgress(.99);
        return { ...await probe(outputFile, signal), format: 'mp4', mode, sourceStart: 0 };
      }
    }
    if (Math.floor(source.width * crop.width / 2) * 2 < 2 || Math.floor(source.height * crop.height / 2) * 2 < 2) throw fail(400, 'The crop must retain at least two pixels on each side.');
    if (crop.x || crop.y || crop.width !== 1 || crop.height !== 1) filters.push(`crop=trunc(iw*${crop.width}/2)*2:trunc(ih*${crop.height}/2)*2:trunc(iw*${crop.x}/2)*2:trunc(ih*${crop.y}/2)*2`);
    filters.push(`scale=${size.width}:${size.height}:force_original_aspect_ratio=${settings.canvas.fit === 'cover' ? 'increase' : 'decrease'}:force_divisible_by=2`);
    if (settings.canvas.fit === 'cover') filters.push(`crop=${size.width}:${size.height}`);
    else filters.push(`pad=${size.width}:${size.height}:(ow-iw)/2:(oh-ih)/2:color=${hex(settings.canvas.background)}`);
    filters.push('setsar=1', 'setpts=PTS-STARTPTS');
    if (c.brightness || c.contrast !== 1 || c.saturation !== 1 || c.gamma !== 1) filters.push(`eq=brightness=${c.brightness}:contrast=${c.contrast}:saturation=${c.saturation}:gamma=${c.gamma}`);
    if (settings.colorTransform) filters.push(videoColorTransformFilter(settings.colorTransform, source));
    if (settings.letterbox.enabled && settings.letterbox.size) {
      const h = Math.round(size.height * settings.letterbox.size);
      filters.push(`drawbox=x=0:y=0:w=iw:h=${h}:color=${hex(settings.letterbox.color)}:t=fill`, `drawbox=x=0:y=ih-${h}:w=iw:h=${h}:color=${hex(settings.letterbox.color)}:t=fill`);
    }
    let textIndex = 0;
    async function drawText(content, options, enable) {
      const face = fonts.find(item => item.id === options.font) || (options.font === 'default' ? fonts[0] : null);
      if (!face) throw fail(503, 'The selected text font is unavailable. Choose an installed font in editing settings.');
      const filename = path.join(scratchDirectory, `text-${textIndex++}.txt`);
      await fs.writeFile(filename, content, { flag: 'wx', mode: 0o600 });
      const opacity = options.opacity ?? 1, background = options.backgroundOpacity || 0;
      const outline = options.outline || 0;
      filters.push(`drawtext=fontfile='${escapeVideoFilterPath(face.path)}':textfile='${escapeVideoFilterPath(filename)}':expansion=none:fontsize=${options.fontSize}:fontcolor=${hex(options.color)}@${opacity}:x=(w-text_w)*${options.x}:y=(h-text_h)*${options.y}:fix_bounds=1${background ? `:box=1:boxcolor=black@${background}:boxborderw=8` : ''}${outline ? `:borderw=${outline}:bordercolor=black` : ''}${enable ? `:enable='${enable}'` : ''}`);
    }
    if (settings.title.enabled && settings.title.text.trim()) await drawText(settings.title.text, settings.title);
    if (settings.watermark.enabled && settings.watermark.type === 'text' && settings.watermark.text.trim()) await drawText(settings.watermark.text, settings.watermark);
    if (settings.subtitles.enabled) {
      const cues = parseVideoEditSrt(settings.subtitles.srt), subs = settings.subtitles;
      const face = fonts.find(item => item.id === subs.font) || (subs.font === 'default' ? fonts[0] : null);
      if (!face) throw fail(503, 'The selected subtitle font is unavailable.');
      const document = subtitleDocument(cues, subs, face, size, selection.start + offset, seconds);
      if (document) {
        const filename = path.join(scratchDirectory, 'subtitles.ass'); await fs.writeFile(filename, document, { flag: 'wx', mode: 0o600 });
        filters.push(`subtitles=filename='${escapeVideoFilterPath(filename)}':charenc=UTF-8:fontsdir='${escapeVideoFilterPath(path.dirname(face.path))}'`);
      }
    }
    const args = ['-v', 'error', '-nostdin', '-n', '-threads', '2', '-filter_complex_threads', '1', '-protocol_whitelist', 'file,pipe', '-ss', String(selection.start + offset), '-i', source.path];
    // My signature: drawn once for the whole video at its output size. An automatic colour reads five evenly spaced
    // frames of the edited picture (the same for a preview and the export) and uses their average brightness.
    let signed = null;
    if (settings.watermark.enabled && settings.watermark.type === 'signature' && settings.watermark.signature) {
      if (typeof signatureLayer !== 'function') throw fail(503, 'Signatures are unavailable right now.');
      const frames = [];
      if (settings.watermark.signature.tone === 'auto') for (let index = 0; index < 5; index++) {
        const at = selection.start + selection.duration * (index + 0.5) / 5, file = path.join(scratchDirectory, `signature-frame-${index}.png`);
        await execute(ffmpegPath, ['-v', 'error', '-nostdin', '-n', '-protocol_whitelist', 'file,pipe', '-ss', String(at), '-i', source.path, '-frames:v', '1', '-vf', filters.join(','), file], { signal });
        frames.push(await fs.readFile(file));
      }
      const layer = await signatureLayer(settings.watermark.signature, { width: size.width, height: size.height, frames });
      const file = path.join(scratchDirectory, 'signature.png'); await fs.writeFile(file, layer.buffer, { flag: 'wx', mode: 0o600 });
      signed = { path: file, left: layer.left, top: layer.top, tone: layer.tone, brightness: layer.brightness };
    }
    if (signed) {
      args.push('-loop', '1', '-i', signed.path);
      filterGraph.push(`[0:v:0]${filters.join(',')}[base]`, '[1:v:0]format=rgba[mark]', `[base][mark]overlay=x=${signed.left}:y=${signed.top}:eof_action=repeat:shortest=1,format=yuv420p[outv]`);
    } else if (watermark && settings.watermark.enabled && settings.watermark.type === 'image') {
      args.push('-loop', '1', '-i', watermark.path);
      filterGraph.push(`[0:v:0]${filters.join(',')}[base]`);
      const mark = settings.watermark, width = Math.max(2, Math.round(size.width * mark.width / 2) * 2);
      filterGraph.push(`[1:v:0]format=rgba,scale=${width}:${size.height}:force_original_aspect_ratio=decrease,colorchannelmixer=aa=${mark.opacity}[mark]`);
      filterGraph.push(`[base][mark]overlay=x=(main_w-overlay_w)*${mark.x}:y=(main_h-overlay_h)*${mark.y}:eof_action=repeat:shortest=1,format=yuv420p[outv]`);
    } else filterGraph.push(`[0:v:0]${filters.join(',')},format=yuv420p[outv]`);
    args.push('-filter_complex', filterGraph.join(';'), '-map', '[outv]');
    if (source.hasAudio && !settings.audio.muted) {
      args.push('-map', '0:a:0'); const audio = settings.audio, audioFilters = ['asetpts=PTS-STARTPTS'];
      if (audio.gainDb) audioFilters.push(`volume=${audio.gainDb}dB`);
      // Evaluate fades on the complete edited timeline even when rendering a
      // later preview. Starting a preview must not restart the audio fade.
      if (audio.fadeIn || audio.fadeOut) {
        const fadeIn = audio.fadeIn ? `min(1,max(0,(t+${offset})/${audio.fadeIn}))` : '1';
        const fadeOut = audio.fadeOut ? `min(1,max(0,(${selection.duration}-t-${offset})/${audio.fadeOut}))` : '1';
        audioFilters.push(`volume='if(isnan(t),0,${fadeIn}*${fadeOut})':eval=frame`);
      }
      args.push('-af', audioFilters.join(','), '-c:a', settings.output.format === 'webm' ? 'libopus' : 'aac', '-b:a', '192k');
    } else args.push('-an');
    args.push('-sn', '-dn', '-t', String(seconds), '-r', String(fps));
    if (settings.output.format === 'webm') args.push('-c:v', 'libvpx-vp9', '-crf', settings.output.quality === 'high' ? '20' : '30', '-b:v', '0', '-row-mt', '1');
    else args.push('-c:v', 'libx264', '-preset', preview ? 'veryfast' : 'medium', '-crf', settings.output.quality === 'high' ? '17' : '21', '-movflags', '+faststart');
    // Only enumerated decoder metadata is copied; no arbitrary container tags,
    // attachments, source paths or generation instructions are inherited.
    if (['bt709', 'bt470bg', 'smpte170m', 'smpte240m', 'bt2020nc'].includes(source.colorSpace)) args.push('-colorspace', source.colorSpace);
    if (['pc', 'tv'].includes(source.colorRange)) args.push('-color_range', source.colorRange);
    args.push('-map_metadata', '-1', '-progress', 'pipe:1', '-nostats', outputFile);
    await execute(ffmpegPath, args, { signal, seconds, progress: time => onProgress(Math.max(0, Math.min(0.99, time / seconds))) });
    return { ...await probe(outputFile, signal), format: settings.output.format, mode, sourceStart: selection.start + offset, ...(signed ? { signature: { tone: signed.tone, brightness: signed.brightness } } : {}) };
  }
  async function finishUpscale({processed,editedFile,outputFile,settings,signal,onProgress=()=>{}}){
    const args=['-v','error','-nostdin','-n','-threads','2','-protocol_whitelist','file,pipe','-i',processed.path,'-i',editedFile,'-map','0:v:0','-map','1:a:0?','-c:a','copy','-sn','-dn','-map_metadata','-1','-t',String(processed.duration)];
    if(settings.output.format==='webm')args.push('-c:v','libvpx-vp9','-crf',settings.output.quality==='high'?'20':'30','-b:v','0','-row-mt','1');
    else args.push('-c:v','copy','-movflags','+faststart');
    args.push('-progress','pipe:1','-nostats',outputFile);
    await execute(ffmpegPath,args,{signal,seconds:processed.duration,progress:time=>onProgress(Math.min(.99,time/processed.duration))});
    const result=await probe(outputFile,signal);
    if(result.width!==processed.width||result.height!==processed.height||Math.abs(result.fps-processed.fps)>.0001||Math.abs(result.duration-processed.duration)>Math.max(.1,1/processed.fps))throw fail(422,'The final upscale must preserve its exact processed size, frame rate and duration.');
    return result;
  }
  // Timeline assembly uses the same bounded subprocess owner as editing. A
  // caller supplies only verified local sources and typed trim/output values.
  async function assemble({clips,outputFile,width,height,fps=24,format='mp4',preview=false,signal,onProgress=()=>{}}){
    if(!Array.isArray(clips)||!clips.length||clips.length>32||!['mp4','webm'].includes(format)||![width,height].every(value=>Number.isSafeInteger(value)&&value>=2&&value<=4096&&value%2===0)||!Number.isFinite(fps)||fps<1||fps>60)throw fail(400,'Choose a bounded video timeline and supported output size.');
    const rows=clips.map(clip=>{const start=clip.start??0,end=clip.end??clip.duration,duration=end-start;if(!path.isAbsolute(clip.path)||clip.path.includes('\0')||!Number.isFinite(start)||start<0||!Number.isFinite(duration)||duration<=0||duration>3600||end>clip.duration+.001||clip.hdr)throw fail(400,'Choose readable SDR cuts with a non-empty trim inside each source.');return {...clip,start,end,duration};});
    const duration=rows.reduce((sum,row)=>sum+row.duration,0);// One hour, the longest source the editor takes in (edit-video.mjs); the render time grows with it (execute).
    if(duration>3600)throw fail(400,'Assemble a timeline up to one hour.');
    const hasAudio=rows.some(row=>row.hasAudio),args=['-v','error','-nostdin','-n','-threads','2','-filter_complex_threads','1'],filters=[],labels=[];
    for(const row of rows)args.push('-protocol_whitelist','file,pipe','-i',row.path);
    rows.forEach((row,index)=>{
      filters.push(`[${index}:v:0]trim=start=${row.start}:duration=${row.duration},setpts=PTS-STARTPTS,fps=${fps},scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p,settb=AVTB[v${index}]`);labels.push(`[v${index}]`);
      if(hasAudio){
        if(row.hasAudio)filters.push(`[${index}:a:0]atrim=start=${row.start}:duration=${row.duration},asetpts=PTS-STARTPTS,aresample=48000:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo,apad,atrim=duration=${row.duration}[a${index}]`);
        else filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${row.duration},asetpts=PTS-STARTPTS[a${index}]`);
        labels.push(`[a${index}]`);
      }
    });
    filters.push(`${labels.join('')}concat=n=${rows.length}:v=1:a=${hasAudio?1:0}[outv]${hasAudio?'[outa]':''}`);args.push('-filter_complex',filters.join(';'),'-map','[outv]');
    if(hasAudio)args.push('-map','[outa]','-c:a',format==='webm'?'libopus':'aac','-b:a','192k','-ar','48000','-ac','2');else args.push('-an');
    args.push('-sn','-dn','-map_metadata','-1','-t',String(duration),'-r',String(fps));
    if(format==='webm')args.push('-c:v','libvpx-vp9','-crf','25','-b:v','0','-row-mt','1');else args.push('-c:v','libx264','-preset',preview?'veryfast':'medium','-crf','20','-movflags','+faststart');
    args.push('-progress','pipe:1','-nostats',outputFile);await execute(ffmpegPath,args,{signal,seconds:duration,progress:time=>onProgress(Math.min(.99,time/duration))});
    const result=await probe(outputFile,signal);if(result.width!==width||result.height!==height||Math.abs(result.fps-fps)>.01||Math.abs(result.duration-duration)>Math.max(.2,2/fps)||result.hasAudio!==hasAudio)throw fail(422,'The assembled timeline did not preserve its expected size, duration or audio streams.');
    return {...result,format};
  }
  const close = () => { closed = true; for (const stop of processes) stop(fail(499, 'Video editing was stopped.')); };
  return { probe, poster, render, finishUpscale, assemble, execute, close, ffmpegPath };
}
