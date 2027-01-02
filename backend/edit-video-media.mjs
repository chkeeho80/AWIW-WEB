import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mediaToolPath as tool } from './media-tools.mjs';
import { runMedia } from './media-run.mjs';
import { parseVideoEditSrt, videoEditRange } from './edit-video-settings.mjs';
import { INTRO, introPlace } from '../shared/video-intro.js';
import { captionDocument, captionFont } from './edit-video-captions.mjs';
import { videoEditSoundSpan } from '../shared/edit-video-state.js';
import { videoColorTransformFilter } from './comfy-video-color-transform.mjs';
import { fail } from './app-error.mjs';

const fraction = value => { const [a, b = 1] = String(value || '').split('/').map(Number); return a / b; };
const hex = value => value.replace('#', '0x');
export const escapeVideoFilterPath = value => String(value).replaceAll('\\', '/').replaceAll(':', '\\:').replaceAll("'", "'\\''").replaceAll('[', '\\[').replaceAll(']', '\\]');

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
      if (nameId !== 1 || offset + length > base + tables.name.length || length > 512) continue;
      let value;
      if ([0, 3].includes(platform) && length % 2 === 0) value = Buffer.from(buffer.subarray(offset, offset + length)).swap16().toString('utf16le');
      else if (platform === 1) value = buffer.toString('latin1', offset, offset + length);
      if (value && !/[\x00-\x1f,='\\]/.test(value)) names.push({ value, score: (platform === 3 ? 10 : 0) + (language === 0x409 ? 5 : platform === 0 ? 3 : 0) });
    }
    // libass finds a font by its Windows family name (name 1), not by the typographic one (name 16).
    family = names.sort((a, b) => b.score - a.score)[0]?.value;
  }
  return { assScale, ...(family ? { family } : {}) };
}

const SOUND_RATE = 48000, SOUND_UNREAD = 'The sound could not be read.', VIDEO_UNREAD = 'This video file could not be read. It may be damaged or cut short.';
/** The filters of one voice of the film, from `shift` seconds into the stretch [0, length] its fades belong to: fades are
 *  read on the whole stretch, so a preview that begins later does not start them again. */
function soundLevel({ gainDb, fadeIn, fadeOut }, shift, length) {
  const up = fadeIn ? `min(1,max(0,(t+${shift})/${fadeIn}))` : '1', down = fadeOut ? `min(1,max(0,(${length}-t-${shift})/${fadeOut}))` : '1';
  return ['asetpts=PTS-STARTPTS', ...(gainDb ? [`volume=${gainDb}dB`] : []), ...(fadeIn || fadeOut ? [`volume='if(isnan(t),0,${up}*${down})':eval=frame`] : [])];
}

const INTRO_FILE = fileURLToPath(new URL('..' + INTRO.url, import.meta.url));

export function createVideoEditMedia({ ffmpegPath = tool('ffmpeg'), ffprobePath = tool('ffprobe'), spawnProcess, processTimeoutMs = 1800000 } = {}) {
  const stops = new Set();
  let closed = false;
  // A render of `seconds` of video may take processTimeoutMs plus time in step with its length, and is stopped once it stops
  // reporting progress (ffmpeg-watch.mjs); a short probe keeps the fixed limit.
  const execute = async (binary, args, { signal, limit = 2 * 1024 ** 2, progress, seconds = 0, failed = 'The video could not be processed.' } = {}) => { if (closed) throw fail(499, 'Video editing was stopped.'); return (await runMedia(binary, args, { signal, stops, limit, said: 12000, timeoutMs: processTimeoutMs, seconds, onTime: progress, spawnProcess, faults: {
    stopped: () => fail(499, closed ? 'Video editing was stopped.' : 'Video editing was canceled.'), missing: [503, 'The bundled FFmpeg tools are unavailable. Restore AWIW application dependencies.'], slow: [408, 'Video editing exceeded its processing time limit.'],
    still: [408, 'Video editing stopped making progress for two minutes, so it was stopped.'], large: [413, 'The media response exceeds its size limit.'], failed: [422, failed] } })).output; };
  async function probe(filename, signal) {
    const buffer = await execute(ffprobePath, ['-v', 'error', '-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'mov,matroska,webm,avi', '-show_entries', 'stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate,sample_aspect_ratio,duration,color_space,color_range,color_transfer,color_primaries,bit_rate,sample_rate,channels,channel_layout:stream_side_data=rotation:format=duration', '-of', 'json', filename], { signal, failed: VIDEO_UNREAD });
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
  /** A sound to lay over a film: how long it is and what it holds. */
  async function probeSound(filename, signal) {
    const buffer = await execute(ffprobePath, ['-v', 'error', '-max_alloc', '67108864', '-protocol_whitelist', 'file,pipe', '-format_whitelist', 'flac,mp3,wav,ogg,mov,aac,matroska,webm', '-select_streams', 'a:0', '-show_entries', 'stream=codec_name,sample_rate,channels,duration:format=duration', '-of', 'json', filename], { signal, failed: SOUND_UNREAD });
    let info; try { info = JSON.parse(buffer.toString('utf8')); } catch { throw fail(422, SOUND_UNREAD); }
    const audio = info.streams?.[0], duration = Number(audio?.duration) || Number(info.format?.duration);
    if (!audio || !Number.isFinite(duration) || duration < 0.05) throw fail(422, 'Choose a sound file that can be played.');
    return { duration, audioCodec: String(audio.codec_name || '').slice(0, 80), audioSampleRate: Number(audio.sample_rate) || 0, audioChannels: Number(audio.channels) || 0 };
  }
  async function poster(filename, signal, at = 0) {
    return execute(ffmpegPath, ['-v', 'error', '-nostdin', '-threads', '1', '-protocol_whitelist', 'file,pipe', '-ss', String(at), '-i', filename, '-map', '0:v:0', '-frames:v', '1', '-an', '-sn', '-dn', '-vf', "scale=w='min(640,iw)':h='min(640,ih)':force_original_aspect_ratio=decrease", '-c:v', 'png', '-threads', '1', '-f', 'image2pipe', 'pipe:1'], { signal, limit: 8 * 1024 ** 2 });
  }
  async function render({ source, settings, outputFile, scratchDirectory, fonts, watermark, sound, signatureLayer, mode, start, duration, signal, onProgress = () => {} }) {
    const selection = videoEditRange(settings, source), preview = mode === 'preview';
    const offset = preview ? Math.max(0, Math.min(start ?? 0, selection.duration - 0.01)) : 0;
    const seconds = preview ? Math.min(duration ?? 5, 30, selection.duration - offset) : selection.duration;
    if (!Number.isFinite(seconds) || seconds <= 0) throw fail(400, 'Choose a non-empty preview range.');
    if (source.hdr) throw fail(400, 'This editor currently exports SDR video. Convert HDR media to SDR before using these edits.');
    const size = settings.canvas.width ? { width: settings.canvas.width, height: settings.canvas.height } : { width: Math.floor(source.width / 2) * 2, height: Math.floor(source.height / 2) * 2 };
    if (size.width > 4096 || size.height > 4096) throw fail(400, 'Choose an output size up to 4096 pixels per side.');
    const fps = settings.output.fps || source.fps, filters = [], filterGraph = [];
    const crop = settings.crop;
    // A pure RTX or RelayVSR upscale does not need an extra H.264/AAC generation before
    // restoration. Preserve its encoded source picture and song packets; all
    // actual edits continue through the renderer below.
    const c = settings.color, audio = settings.audio;
    const unchanged = settings.upscale?.enabled && settings.upscale.engine !== 'seedvr2' && !preview
      && selection.start === 0 && selection.duration === source.duration && settings.output.format === 'mp4'
      && size.width === source.width && size.height === source.height && fps === source.fps
      && !crop.x && !crop.y && crop.width === 1 && crop.height === 1
      && !c.brightness && c.contrast === 1 && c.saturation === 1 && c.gamma === 1 && !settings.colorTransform
      && !settings.letterbox.enabled && !settings.title.enabled && !settings.watermark.enabled && !settings.subtitles.enabled
      && !settings.sound && !settings.intro && !audio.muted && !audio.gainDb && !audio.fadeIn && !audio.fadeOut;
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
      const wanted = captionFont(subs), face = fonts.find(item => item.id === wanted) || (wanted === 'default' ? fonts[0] : null);
      if (!face) throw fail(503, 'The selected subtitle font is unavailable.');
      const document = captionDocument(cues, subs, face, size, selection.start + offset, seconds);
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
    // The intro lies over everything else: the film comes up out of black, and the light is added to it in its own colour space.
    if (settings.intro && offset < INTRO.seconds) {
      const last = filterGraph.pop(), input = args.filter(item => item === '-i').length, even = value => 2 * Math.round(value / 2), full = source.colorRange === 'pc';
      const place = introPlace(size.width, size.height), width = even(place.width), height = even(place.height), left = even(place.left), top = even(place.top), low = full ? 0 : 16;
      const matrix = ['bt709', 'bt470bg', 'smpte170m', 'smpte240m'].includes(source.colorSpace) ? source.colorSpace : source.colorSpace === 'bt2020nc' ? 'bt2020' : 'bt709';
      args.push('-protocol_whitelist', 'file,pipe', '-ss', String(offset), '-i', INTRO_FILE);
      const range = `setparams=range=${full ? 'pc' : 'tv'}`;
      filterGraph.push(last.replace('[outv]', `,${range}[film]`),
        `color=c=black:s=${size.width}x${size.height}:r=${fps}:d=${INTRO.seconds},format=yuva420p,lutyuv=y=${low},${range},setpts=PTS+${offset}/TB,fade=t=out:st=${INTRO.rise}:d=${INTRO.rising}:alpha=1,setpts=PTS-${offset}/TB[dark]`,
        '[film][dark]overlay=eof_action=pass:format=yuv420[risen]',
        `[${input}:v:0]scale=${width}:${height},crop=${Math.min(width, size.width)}:${Math.min(height, size.height)}:${Math.max(0, -left)}:${Math.max(0, -top)},pad=${size.width}:${size.height}:${Math.max(0, left)}:${Math.max(0, top)}:black,scale=out_color_matrix=${matrix}:out_range=${full ? 'pc' : 'tv'},setsar=1,format=yuv420p,${range}[light]`,
        `[risen][light]lut2=c0='clip(x+y-${low},0,255)':c1='clip(x+y-128,0,255)':c2='clip(x+y-128,0,255)',format=yuv420p[outv]`);
    }
    const own = source.hasAudio && !audio.muted ? soundLevel(audio, offset, selection.duration) : null;
    // The added sound, if any of it falls into the part being rendered.
    const span = sound && videoEditSoundSpan(settings.sound, sound.duration, selection.start, selection.end), first = selection.start + offset;
    const from = span ? Math.max(span.from, first) : 0, to = span ? Math.min(span.to, first + seconds) : 0;
    const mixedSound = to - from > 1 / SOUND_RATE;
    if (mixedSound) {
      const file = span.file + from - span.from, samples = Math.round(seconds * SOUND_RATE);
      const shape = `aresample=${SOUND_RATE}:async=1:first_pts=0,aformat=sample_fmts=fltp:channel_layouts=stereo`, whole = `apad=whole_len=${samples},atrim=end_sample=${samples}`;
      const added = [`atrim=start=${file}:end=${file + to - from}`, ...soundLevel({ ...settings.sound, fadeIn: span.fadeIn, fadeOut: span.fadeOut }, from - span.from, span.to - span.from), shape, `adelay=${Math.round((from - first) * SOUND_RATE)}S:all=1`, whole];
      const input = args.filter(item => item === '-i').length;
      args.push('-protocol_whitelist', 'file,pipe', '-i', sound.path);
      filterGraph.push(`[${input}:a:0]${added.join(',')}[${own ? 'added' : 'outa'}]`);
      if (own) filterGraph.push(`[0:a:0]${[...own, shape, whole].join(',')}[own]`, '[own][added]amix=inputs=2:duration=longest:dropout_transition=0:normalize=0[outa]');
      args.push('-filter_complex', filterGraph.join(';'), '-map', '[outv]', '-map', '[outa]');
    } else {
      args.push('-filter_complex', filterGraph.join(';'), '-map', '[outv]');
      if (own) args.push('-map', '0:a:0', '-af', own.join(',')); else args.push('-an');
    }
    if (!args.includes('-an')) args.push('-c:a', settings.output.format === 'webm' ? 'libopus' : 'aac', '-b:a', '192k');
    args.push('-sn', '-dn', '-t', String(seconds), '-r', String(fps));
    if (settings.output.format === 'webm') args.push('-c:v', 'libvpx-vp9', '-crf', settings.output.quality === 'high' ? '20' : '30', '-b:v', '0', '-row-mt', '1');
    else args.push('-c:v', 'libx264', '-preset', preview ? 'veryfast' : 'medium', '-crf', settings.output.quality === 'high' ? '17' : '21', '-movflags', '+faststart');
    // Only enumerated decoder metadata is copied; no arbitrary container tags,
    // attachments, source paths or generation instructions are inherited.
    if (['bt709', 'bt470bg', 'smpte170m', 'smpte240m', 'bt2020nc'].includes(source.colorSpace)) args.push('-colorspace', source.colorSpace);
    if (['pc', 'tv'].includes(source.colorRange)) args.push('-color_range', source.colorRange);
    args.push('-map_metadata', '-1', outputFile);
    await execute(ffmpegPath, args, { signal, seconds, progress: time => onProgress(Math.max(0, Math.min(0.99, time / seconds))) });
    return { ...await probe(outputFile, signal), format: settings.output.format, mode, mixedSound, sourceStart: selection.start + offset, ...(signed ? { signature: { tone: signed.tone, brightness: signed.brightness } } : {}) };
  }
  async function finishUpscale({processed,editedFile,outputFile,settings,signal,onProgress=()=>{}}){
    const args=['-v','error','-nostdin','-n','-threads','2','-protocol_whitelist','file,pipe','-i',processed.path,'-i',editedFile,'-map','0:v:0','-map','1:a:0?','-c:a','copy','-sn','-dn','-map_metadata','-1','-t',String(processed.duration)];
    if(settings.output.format==='webm')args.push('-c:v','libvpx-vp9','-crf',settings.output.quality==='high'?'20':'30','-b:v','0','-row-mt','1');
    else args.push('-c:v','copy','-movflags','+faststart');
    args.push(outputFile);
    await execute(ffmpegPath,args,{signal,seconds:processed.duration,progress:time=>onProgress(Math.min(.99,time/processed.duration))});
    const result=await probe(outputFile,signal);
    if(result.width!==processed.width||result.height!==processed.height||Math.abs(result.fps-processed.fps)>.0001||Math.abs(result.duration-processed.duration)>Math.max(.1,1/processed.fps))throw fail(422,'The final upscale must preserve its exact processed size, frame rate and duration.');
    return result;
  }
  const close = () => { closed = true; for (const stop of stops) stop(); };
  return { probe, probeSound, poster, render, finishUpscale, execute, close, ffmpegPath };
}
