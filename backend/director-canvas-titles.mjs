// What is laid over a joined video for the Director canvas: the title of a song as an effect in the picture — written in
// steam that gathers from below, stands, and drifts up and thins away — and the lines of the song as soft light near the
// bottom. FFmpeg filters only. Everything FFmpeg reads is named relative to the work folder it runs in (the font is copied
// there), so no path of this computer has to be written into a filter graph.
import { spawn } from 'node:child_process';
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const HAIR = ' ', even = value => Math.max(2, Math.floor(value / 2) * 2), fix = value => Number(value).toFixed(2);
// Letters set a little apart, with hair spaces (a space between words stays as it is).
export const spacedLetters = (text, gap = HAIR) => [...String(text)].map(char => char === ' ' ? char : char + gap).join('').replace(new RegExp(gap + '+$'), '');
// A black sheet made by FFmpeg is video black (16) and its white 235: stretched to 0..255, so that nothing is laid where no letter is.
const FULL = "lut=y='clip((val-16)*255/219,0,255)'";

// The filter graph, and the text files it reads. title: '' for none. lines: [{ from, to, text }] in seconds of the video.
export function overlayGraph({ width: W, height: H, fps = 24, seconds, title = '', lines = [], captions = [], captionAt = '' }) {
  // Sized by the shorter side, so a tall (9:16) video keeps its words inside the width.
  const k = Math.min(W, H) / 768, texts = [], graph = []; let last = '[0:v]';
  if (title) {
    const size = Math.round(72 * k), t0 = 0.9, dur = 4.9, cy = 0.33, bh = even(size * 2.4 + 120 * k), y0 = even(Math.max(0, H * cy - bh * 0.62)), ty = H * cy - y0, top = ty - size * 0.5, bottom = ty + size * 0.5;
    const p = 'clip(T/2.2,0,1)', q = 'clip((T-3.3)/1.6,0,1)', ease = x => `((${x})*(${x})*(3-2*(${x})))`, rise = `clip((${fix(bottom)}-Y)/${fix(bottom - top)},-0.5,1.5)`, n = '(B/255)';
    const grow = `(A/255)*${ease(`clip((${p}*1.75-(${rise}*0.55+${n}*0.75))/0.28,0,1)`)}*(0.72+0.42*${n})`, hold = `(A/255)*(0.72+0.42*${n})`;
    const cell = [Math.max(4, Math.round(46 * k)), Math.max(2, Math.round(17 * k))], extra = [Math.round(160 * k), Math.round(300 * k)];
    const noise = (index, seed, speed) => `color=c=black:s=${Math.floor(W / cell[index]) + 3}x${Math.floor((bh + extra[index]) / cell[index]) + 3}:r=${fps}:d=0.1,geq=lum='random(${seed})*255':cb=128:cr=128,trim=end_frame=1,loop=loop=-1:size=1,scale=${W}:${bh + extra[index]}:flags=bicubic,crop=${W}:${bh}:0:'${extra[index] - Math.round(10 * k)}-${fix(speed * k)}*t',format=gray,trim=duration=${dur},setpts=PTS-STARTPTS[n${index + 1}]`;
    texts.push({ name: 'title.txt', text: spacedLetters(title, HAIR + HAIR) });
    graph.push(
      // the letters, soft at the edge
      `color=c=black:s=${W}x${bh}:r=${fps}:d=${dur},drawtext=fontfile=font.otf:textfile=title.txt:fontcolor=white:fontsize=${size}:x=(w-text_w)/2:y=${fix(ty)}-text_h/2,format=gray,${FULL},gblur=sigma=${fix(1.1 * k)},split=3[m0][m1][m2]`,
      // two layers of slow noise travelling upward at their own speeds: what the steam is made of
      noise(0, 1, 26), noise(1, 2, 55), "[n1]lut=y='val*0.65'[n1s]", "[n2]lut=y='val*0.35'[n2s]", '[n1s][n2s]blend=all_mode=addition,split=4[na][nb][nc][nd]',
      // it gathers from the foot of the letters upward, then stands, uneven like vapour
      `[m0][na]blend=all_expr='255*if(lt(T,2.2),${grow},if(lt(T,3.3),${hold},0))'[a1]`,
      // letting go: every wisp rises at its own speed, sways, spreads and thins
      `[nb]geq=lum='clip(128+pow(${q},1.5)*(${fix(48 * k)}+${fix(72 * k)}*p(X,Y)/255),0,255)':cb=128:cr=128[ymap]`,
      `[nc]geq=lum='clip(128+sin(Y/${fix(23 * k)}+T*2.4+p(X,Y)/255*6)*${fix(14 * k)}*${q},0,255)':cb=128:cr=128[xmap]`,
      '[m1][xmap][ymap]displace=edge=blank,split[d0][d1]', `[d0]gblur=sigma=${fix(k)}[ds]`, `[d1]gblur=sigma=${fix(7 * k)}[dw]`, `[ds][dw]blend=all_expr='A*(1-${q})+B*${q}'[moved]`,
      `[moved][nd]blend=all_expr='if(gte(T,3.3),A*(1-${ease(q)})*(1.25-0.5*B/255),0)'[a2]`, '[a1][a2]blend=all_mode=addition,format=gbrp[alpha]', '[m2]nullsink',
      // the title is light the colour of the place behind it, laid on by screen
      `${last}split[v0][vt]`, `[vt]crop=${W}:${bh}:0:${y0},trim=start=${t0}:duration=${dur},setpts=PTS-STARTPTS,format=gbrp,split[tb0][tb1]`, `[tb1]gblur=sigma=${fix(20 * k)}[tlocal]`,
      `color=c=0xF5EDE0:s=${W}x${bh}:r=${fps}:d=${dur},format=gbrp[tcol]`, "[tcol]lutrgb=r='val*0.66':g='val*0.66':b='val*0.66'[tcs]", "[tlocal]lutrgb=r='val*0.55':g='val*0.55':b='val*0.55'[tls]", '[tcs][tls]blend=all_mode=addition[ttint]',
      "[alpha]lutrgb=r='val*0.9':g='val*0.9':b='val*0.9'[alpha9]", '[ttint][alpha9]blend=all_mode=multiply[tlight]', '[tb0][tlight]blend=all_mode=screen,format=yuv420p[tband]',
      `[tband]setpts=PTS+${t0}/TB[tshift]`, `[v0][tshift]overlay=0:${y0}:eof_action=pass:enable='between(t,${t0},${fix(t0 + dur)})'[v1]`);
    last = '[v1]';
  }
  const shown = lines.filter(line => line && typeof line.text === 'string' && line.text.trim() && Number.isFinite(line.from) && Number.isFinite(line.to) && line.to > line.from);
  if (shown.length) {
    const size = Math.round(33 * k), bh = even(110 * k), y0 = even(H * 0.885 - bh / 2), ty = bh / 2, lift = fix(5 * k);
    const drawn = shown.map((line, index) => { const a = fix(line.from - 0.25), b = fix(line.to + 0.35), name = `line-${index}.txt`; texts.push({ name, text: spacedLetters(line.text.trim()) });
      return `drawtext=fontfile=font.otf:textfile=${name}:fontcolor=white:fontsize=${size}:x=(w-text_w)/2:y='${fix(ty)}-text_h/2+${lift}*(1-min(1,max(0,(t-${a})/0.45)))':alpha='if(lt(t,${a}),0,if(lt(t,${a}+0.45),(t-${a})/0.45,if(lt(t,${b}-0.6),1,if(lt(t,${b}),(${b}-t)/0.6,0))))'`; });
    graph.push(
      // one grey layer for all the lines; then a soft dark breath under the letters, and the letters as light
      `color=c=black:s=${W}x${bh}:r=${fps}:d=${fix(seconds)},${drawn.join(',')},format=gray,${FULL},split=3[l0][l1][l2]`,
      `[l0]gblur=sigma=${fix(0.45 * k)},lut=y='val*0.88',format=gbrp[lcore]`, `[l1]gblur=sigma=${fix(7 * k)},lut=y='255-0.42*clip(val*2.2,0,255)',format=gbrp[lhalo]`, `[l2]gblur=sigma=${fix(11 * k)},lut=y='val*0.16',format=gbrp[lglow]`,
      `${last}split[vk][vl]`, `[vl]crop=${W}:${bh}:0:${y0},format=gbrp[lb]`, '[lb][lhalo]blend=all_mode=multiply[lb1]', '[lcore][lglow]blend=all_mode=addition[lsum]',
      `color=c=0xFFF6E6:s=${W}x${bh}:r=${fps}:d=${fix(seconds)},format=gbrp[lcol]`, '[lcol][lsum]blend=all_mode=multiply[llight]', '[lb1][llight]blend=all_mode=screen,format=yuv420p[lband]',
      `[vk][lband]overlay=0:${y0}:eof_action=pass[v2]`);
    last = '[v2]';
  }
  // Spoken lines as short-form captions: plain bold letters with a dark edge, two thirds down a tall picture (above where a
  // phone app lays its own buttons and title), lower on a wide one. Read in caption.otf.
  const said = captions.filter(line => line && typeof line.text === 'string' && line.text.trim() && Number.isFinite(line.from) && Number.isFinite(line.to) && line.to > line.from);
  if (said.length) {
    const size = Math.round(46 * k), edge = fix(Math.max(2, 4 * k)), y = fix(H * ({ top: 0.14, middle: 0.5, bottom: 0.86 }[captionAt] ?? (H > W ? 0.68 : 0.86)));   // where the person asked for them, else two thirds down a tall picture
    const drawn = said.map((line, index) => { const a = fix(line.from), b = fix(line.to), name = `caption-${index}.txt`; texts.push({ name, text: line.text.trim() });
      return `drawtext=fontfile=caption.otf:textfile=${name}:fontcolor=white:fontsize=${size}:borderw=${edge}:bordercolor=black@0.85:shadowx=0:shadowy=${fix(2 * k)}:shadowcolor=black@0.4:x=(w-text_w)/2:y=${y}-text_h/2:alpha='if(lt(t,${a}),0,if(lt(t,${a}+0.12),(t-${a})/0.12,if(lt(t,${b}-0.12),1,if(lt(t,${b}),(${b}-t)/0.12,0))))'`; });
    graph.push(`${last}${drawn.join(',')}[v3]`); last = '[v3]';
  }
  return { graph: graph.join(';\n'), texts, out: last, any: last !== '[0:v]' };
}
// Lays the title and the lines over `input` (a file name inside `work`) and writes `output` (also inside `work`).
export async function layOver({ ffmpegPath, work, input, output, font, captionFont, signal, ...what }) {
  const made = overlayGraph(what); if (!made.any) return false;
  await copyFile(font, join(work, 'font.otf')); if (made.texts.some(row => row.name.startsWith('caption-'))) await copyFile(captionFont || font, join(work, 'caption.otf')); for (const row of made.texts) await writeFile(join(work, row.name), row.text, 'utf8'); await writeFile(join(work, 'graph.txt'), made.graph, 'utf8');
  await new Promise((resolve, reject) => { const errors = [];
    const child = spawn(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-i', input, '-filter_complex_script', 'graph.txt', '-map', made.out, '-map', '0:a?', '-c:v', 'libx264', '-crf', '17', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', output], { cwd: work, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal });
    child.stderr.on('data', chunk => { if (errors.length < 64) errors.push(chunk); });
    child.on('error', error => reject(error.name === 'AbortError' ? error : fail(503, 'FFmpeg could not start, so the title could not be laid over the video.')));
    child.on('close', code => code === 0 ? resolve() : reject(fail(422, 'The title or the lines could not be laid over the video. ' + Buffer.concat(errors).toString('utf8').trim().slice(-400)))); });
  return true;
}
