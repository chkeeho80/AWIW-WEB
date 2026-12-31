// Videos joined by hand into one film: the film is what the card plays before it is made, with the colours, the loudness of the
// voices, the captions and the title worked in as ticked.
import { join } from 'node:path';
import { fail } from './app-error.mjs';
import { blendedStart, clipLevel, closeToLine, cutCaptions, cutTones, joinClips, levelGains, probeClip, runFfmpeg } from './director-canvas-join.mjs';
import { layOver } from './director-canvas-titles.mjs';
import { burnCaptions } from './caption-burn.mjs';
import { cutsOf, decibels, FADE, heardSeconds, heardUse, levelOf, soundSpan, sungLines } from '../shared/canvas-direct-join.js';

/** What the card joins: `clips` are those that have a video in them, in the order of their wires. */
export function planJoin(card, inputs) {
  const clips = inputs.filter(row => row.role === 'clip'), sounds = inputs.filter(row => row.role !== 'clip').map(row => { const use = heardUse(row.wire, row.use); return { ...row, use, seconds: heardSeconds({ ...row, use }) }; }); if (clips.length < 2) throw fail(409, 'Wire at least two videos to join.', 'canvas_few_clips');
  const settings = card.settings || {}, song = sounds.find(row => row.role === 'song');
  return { way: 'join', settings, words: '', cuts: cutsOf(clips), sounds, care: card.care || [], title: settings.titled && song ? song.name : '' };
}
const sungBeneath = (plan, cuts) => plan.sounds.reduce((sung, sound) => { const span = soundSpan(sound, cuts); return sound.sung && span.seconds > .3 ? sungLines(sound.sung, span, sound.use, sound.fps) : sung; }, []);
// (Under a song laid beneath the film its words are those of the song, when they are sung in it; the cuts' own lines stand where it has none.)
const wordsOf = (told, sung) => [...told.filter(line => !sung.some(row => row.from < line.to && row.to > line.from)), ...sung].sort((a, b) => a.from - b.from);
/** The words that will stand in the film, on the clock of what the card plays before it is made. */
export async function joinWords(plan, { ffmpegPath, write, signal }) {
  const { settings: { captions }, cuts, title } = plan, [width, height] = cuts[0].size || [16, 9], asked = Boolean(captions && captions !== 'none'), heard = [];
  if (asked) for (const [index, { item, a, all, seconds, fps, lines, wire }] of cuts.entries()) { const talk = Boolean(lines?.length) && !wire.mute; heard.push({ path: talk ? await write(item, `clip${index}.mp4`) : '', fps, seconds: all / fps, skip: a, keep: seconds, talk, lines }); }
  return { size: [width, height], title, lines: asked ? wordsOf(await cutCaptions(ffmpegPath, heard, { width, height, seconds: cuts.reduce((sum, cut) => sum + cut.seconds, 0), signal }), sungBeneath(plan, cuts)) : [] };
}
/** Makes the film. `write` puts one of the card's things into the work folder and says where. */
export async function makeJoin(plan, { ffmpegPath, work, write, fonts, signal }) {
  const { settings } = plan, ticked = id => plan.care.includes(id), cuts = [];
  for (const [index, { item, a, b, all, seconds, fps, lines, made, wire, follows }] of plan.cuts.entries()) {
    const path = await write(item, `clip${index}.mp4`), talk = Boolean(lines?.length) && !wire.mute, cut = { path, ...await probeClip(ffmpegPath, path, { signal }), skip: a, keep: seconds, mute: wire.mute === true, talk, lines: lines || [], box: wire.view?.box, carries: index > 0 && follows === plan.cuts[index - 1].from && !wire.view?.box && !plan.cuts[index - 1].wire.view?.box };
    if (!a && b >= all) {
      if (ticked('tight') && talk) Object.assign(cut, await closeToLine(ffmpegPath, cut, { signal }));
      else if (ticked('first') && made && await blendedStart(ffmpegPath, path, { signal })) Object.assign(cut, { skip: 1, keep: seconds - 1 / fps }); }
    cuts.push(cut); }
  if (ticked('even')) levelGains(await Promise.all(cuts.map(cut => cut.talk ? clipLevel(ffmpegPath, cut.path, { signal }) : null))).forEach((gain, at) => { cuts[at].gain = gain; });
  if (ticked('tone')) (await cutTones(ffmpegPath, cuts, { signal })).forEach((tone, at) => { cuts[at].tone = tone; });
  // (Only the stretch of a sound its card says is used.)
  const stretch = async ({ item, use, fps = 24 }, index) => { const path = await write(item, `sound${index}`); if (!use) return path; const cut = join(work, `heard${index}.wav`); await runFfmpeg(ffmpegPath, ['-ss', String(use[0] / fps), '-t', String((use[1] - use[0]) / fps), '-i', path, '-vn', cut], { signal }); return cut; };
  // (Seconds are counted anew where a cut was cut closer, so a sound stays with the cut it begins in.)
  const clock = cutsOf(plan.cuts.map((cut, at) => ({ ...cut, wire: { ...cut.wire, use: [cuts[at].skip, cuts[at].skip + Math.round(cuts[at].keep * cut.fps)] } }))), laid = [];
  for (const [index, sound] of plan.sounds.entries()) { const span = soundSpan(sound, clock), level = decibels(levelOf(settings, sound.wire), sound.loud); if (span.seconds > .3) laid.push({ ...span, level, fadeIn: FADE.in, fadeOut: FADE.out, path: await stretch(sound, index) }); }
  const mix = { talk: decibels(settings.levels?.own ?? 100), duck: ticked('duck') ? 8 : 0, seams: plan.cuts.map(cut => cut.wire.seam), laid, ...(settings.fade ? { fade: FADE, lit: Boolean(plan.title || settings.captions && settings.captions !== 'none') } : {}) };
  const output = join(work, 'joined.mp4'), { width, height, seconds } = await joinClips({ ffmpegPath, cuts, mix, output, signal });
  const told = settings.captions && settings.captions !== 'none' ? await cutCaptions(ffmpegPath, cuts, { width, height, seconds, signal }) : [], captions = settings.captions && settings.captions !== 'none' ? wordsOf(told, sungBeneath(plan, clock)) : [];
  const look = captions.length && settings.captionLook && settings.captionLook !== 'plain' ? settings.captionLook : '';
  const fade = mix.lit ? mix.fade : undefined, over = (captions.length && !look || plan.title || fade && !look) && await layOver({ ffmpegPath, work, input: 'joined.mp4', output: 'laid.mp4', font: fonts.title, captionFont: fonts.caption, signal, width, height, fps: 24, seconds, title: plan.title, captions: look ? [] : captions, captionAt: settings.captions, fade: look ? undefined : fade });
  const film = over ? join(work, 'laid.mp4') : output, written = look && await burnCaptions({ ffmpegPath, work, input: film, output: join(work, 'written.mp4'), captions, look, at: settings.captions, width, height, seconds, fade, signal });
  return { path: written ? join(work, 'written.mp4') : film, size: [width, height], seconds, cuts: clock.map(cut => ({ from: cut.from, seconds: cut.seconds })) };
}
