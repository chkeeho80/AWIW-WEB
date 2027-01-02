// Videos joined by hand into one film: the film is what the card plays before it is made, with the colours, the loudness of the
// voices, the captions and the title worked in as ticked.
import { createHash } from 'node:crypto';
import { rename } from 'node:fs/promises';
import { join } from 'node:path';
import { fail } from './app-error.mjs';
import { blendedStart, clipLevel, closeToLine, cutCaptions, cutTones, joinClips, levelGains, probeClip, runFfmpeg } from './director-canvas-join.mjs';
import { layOver } from './director-canvas-titles.mjs';
import { burnCaptions } from './caption-burn.mjs';
import { captionHigh, captionLines, captionsSaid, cutsOf, cutZero, decibels, FADE, heardSeconds, heardUse, lengthOf, levelOf, soundSpan, soundZero, sungLines } from '../shared/canvas-direct-join.js';

/** What the card joins: `clips` are those that have a video in them, in the order of their wires. */
export function planJoin(card, inputs) {
  const clips = inputs.filter(row => row.role === 'clip'), sounds = inputs.filter(row => row.role !== 'clip').map(row => { const use = heardUse(row.wire, row.use); return { ...row, use, seconds: heardSeconds({ ...row, use }) }; }); if (clips.length < 2) throw fail(409, 'Wire at least two videos to join.', 'canvas_few_clips');
  const settings = card.settings || {}, song = sounds.find(row => row.role === 'song');
  return { way: 'join', settings, words: '', cuts: cutsOf(clips), sounds, care: card.care || [], title: settings.titled && song ? song.name : '' };
}
/** Whether words are written in the film. */
export const captioned = ({ captions } = {}) => Boolean(captions && captions !== 'none');
/** A film without its words, as one line of text: with the same one only the words have to be written again. */
export const bareKey = plan => createHash('sha256').update(JSON.stringify([plan.cuts.map(({ item, a, b, wire }) => [item.key, a, b, wire.seam || 0, Boolean(wire.mute), wire.view?.box || 0]), plan.sounds.map(({ item, use, wire }) => [wire.role, item.key, use || 0, wire.put || 0, levelOf(plan.settings, wire)]), plan.settings.levels?.own ?? 100, Boolean(plan.settings.fade), [...plan.care].sort()])).digest('hex').slice(0, 32);
const sungBeneath = (plan, cuts) => plan.sounds.reduce((sung, sound) => { const span = soundSpan(sound, cuts); return sound.sung && span.seconds > .3 ? sungLines(sound.sung, span, sound.use, sound.fps).map(line => ({ ...line, card: sound.from, sung: true })) : sung; }, []);
const zerosOf = (plan, cuts) => new Map([...cuts.map(cut => [cut.from, cutZero(cut)]), ...plan.sounds.map(sound => [sound.from, soundZero(soundSpan(sound, cuts), sound.use ? sound.use[0] / (sound.fps || 24) : 0)])]);
// (Under a song laid beneath the film its words are those of the song, when they are sung in it; the cuts' own lines stand where it has none.)
const wordsOf = (told, sung) => [...told.filter(line => !sung.some(row => row.from < line.to && row.to > line.from)), ...sung].sort((a, b) => a.from - b.from);
/** The words as they are heard in the film, on the clock of what the card plays before it is made; `said`: as they stand on the card now. */
export async function joinWords(plan, { ffmpegPath, write, align, signal }) {
  const { settings, cuts, title } = plan, [width, height] = cuts[0].size || [16, 9], asked = captioned(settings), heard = [];
  if (asked) for (const [index, { item, from, a, all, seconds, fps, lines, wire }] of cuts.entries()) { const talk = Boolean(lines?.length) && !wire.mute; heard.push({ card: from, path: talk ? await write(item, `clip${index}.mp4`) : '', fps, seconds: all / fps, skip: a, keep: seconds, talk, lines }); }
  const whole = cuts.reduce((sum, cut) => sum + cut.seconds, 0), lines = asked ? wordsOf(await cutCaptions(ffmpegPath, heard, { width, height, seconds: whole, align, signal }), sungBeneath(plan, cuts)) : [];
  return { size: [width, height], title, lines, zeros: zerosOf(plan, cuts), whole };
}
/** Makes the film. `write` puts one of the card's things into the work folder and says where; `translated` puts what waits for it into the
 * chosen language; `large` makes the film larger before its words are written on it, or has it from before (`had`); `keep` is given that
 * larger film without words. */
export async function makeJoin(plan, { ffmpegPath, work, write, fonts, signal, translated, align, large, keep }) {
  const { settings } = plan, ticked = id => plan.care.includes(id), cuts = [];
  for (const [index, { item, from, a, b, all, seconds, fps, lines, made, wire, follows }] of plan.cuts.entries()) {
    const path = await write(item, `clip${index}.mp4`), talk = Boolean(lines?.length) && !wire.mute, cut = { card: from, path, ...await probeClip(ffmpegPath, path, { signal }), skip: a, keep: seconds, mute: wire.mute === true, talk, lines: lines || [], box: wire.view?.box, carries: index > 0 && follows === plan.cuts[index - 1].from && !wire.view?.box && !plan.cuts[index - 1].wire.view?.box };
    if (!a && b >= all) {
      if (ticked('tight') && talk) Object.assign(cut, await closeToLine(ffmpegPath, cut, { signal }));
      else if (ticked('first') && made && await blendedStart(ffmpegPath, path, { signal })) Object.assign(cut, { skip: 1, keep: seconds - 1 / fps }); }
    cuts.push(cut); }
  if (ticked('even') && !large?.had) levelGains(await Promise.all(cuts.map(cut => cut.talk ? clipLevel(ffmpegPath, cut.path, { signal }) : null))).forEach((gain, at) => { cuts[at].gain = gain; });
  if (ticked('tone') && !large?.had) (await cutTones(ffmpegPath, cuts, { signal })).forEach((tone, at) => { cuts[at].tone = tone; });
  // (Only the stretch of a sound its card says is used.)
  const stretch = async ({ item, use, fps = 24 }, index) => { const path = await write(item, `sound${index}`); if (!use) return path; const cut = join(work, `heard${index}.wav`); await runFfmpeg(ffmpegPath, ['-ss', String(use[0] / fps), '-t', String((use[1] - use[0]) / fps), '-i', path, '-vn', cut], { signal }); return cut; };
  // (Seconds are counted anew where a cut was cut closer, so a sound stays with the cut it begins in.)
  const clock = cutsOf(plan.cuts.map((cut, at) => ({ ...cut, wire: { ...cut.wire, use: [cuts[at].skip, cuts[at].skip + Math.round(cuts[at].keep * cut.fps)] } }))), laid = [];
  for (const [index, sound] of plan.sounds.entries()) { const span = soundSpan(sound, clock), level = decibels(levelOf(settings, sound.wire), sound.loud); if (span.seconds > .3) laid.push({ ...span, level, fadeIn: FADE.in, fadeOut: FADE.out, path: await stretch(sound, index) }); }
  const mix = { talk: decibels(settings.levels?.own ?? 100), duck: ticked('duck') ? 8 : 0, seams: plan.cuts.map(cut => cut.wire.seam), laid, ...(settings.fade ? { fade: FADE, lit: Boolean(large || plan.title || captioned(settings)) } : {}) };
  const output = join(work, 'joined.mp4'), { seconds, ...small } = large?.had ? { seconds: lengthOf(clock), width: cuts[0].width, height: cuts[0].height } : await joinClips({ ffmpegPath, cuts, mix, output, signal });
  const zeros = zerosOf(plan, clock), heard = captioned(settings) ? wordsOf(await cutCaptions(ffmpegPath, cuts, { ...small, seconds, align, signal }), sungBeneath(plan, clock)) : [], put = captioned(settings) && await translated(settings, captionLines(heard, settings, zeros, seconds), signal), told = put ? captionsSaid(settings, put) : settings;
  const captions = captioned(settings) ? captionLines(heard, told, zeros, seconds).filter(line => line.text.trim()) : [], { fps } = plan.cuts[0]; let { width, height } = small, input = 'joined.mp4', bare;
  if (large) { const made = large.had || await large.make({ path: output, ...small, fps, frames: Math.round(seconds * fps) }); [width, height] = made.size; input = 'bare.mp4'; if (made.path !== join(work, input)) await rename(made.path, join(work, input)); bare = { path: join(work, input), size: made.size }; }
  const look = captions.length && settings.captionLook && settings.captionLook !== 'plain' ? settings.captionLook : '';
  const fade = mix.lit ? mix.fade : undefined, high = captionHigh(settings, !look), over = (captions.length && !look || plan.title || fade && !look) && await layOver({ ffmpegPath, work, input, output: 'laid.mp4', font: fonts.title, captionFont: fonts.caption, signal, width, height, fps: 24, seconds, title: plan.title, captions: look ? [] : captions, captionAt: high, fade: look ? undefined : fade });
  const film = join(work, over ? 'laid.mp4' : input), written = look && await burnCaptions({ ffmpegPath, work, input: film, output: join(work, 'written.mp4'), captions, look, at: high, width, height, seconds, fade, signal });
  const path = written ? join(work, 'written.mp4') : film, kept = bare && { fileId: large.had?.fileId || (path === bare.path ? '' : await keep(bare)), key: bareKey(plan), target: large.target, size: bare.size };
  return { path, size: [width, height], seconds, ...(kept ? { bare: kept } : {}), ...(put ? { said: put } : {}), cuts: clock.map(cut => ({ from: cut.from, seconds: cut.seconds })) };
}
