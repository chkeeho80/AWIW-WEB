// Videos joined by hand into one film: the film is what the card plays before it is made, with the colours, the loudness of the
// voices, the captions and the title worked in as ticked.
import { join } from 'node:path';
import { fail } from './app-error.mjs';
import { blendedStart, clipLevel, closeToLine, cutCaptions, cutTones, lightly, joinClips, levelGains, runFfmpeg } from './director-canvas-join.mjs';
import { layOver } from './director-canvas-titles.mjs';
import { cutsOf, decibels, FADE, heardSeconds, levelOf, soundSpan } from '../shared/canvas-direct-join.js';

/** What the card joins: `clips` are those that have a video in them, in the order of their wires. */
export function planJoin(card, inputs) {
  const clips = inputs.filter(row => row.role === 'clip'), sounds = inputs.filter(row => row.role !== 'clip').map(row => ({ ...row, seconds: heardSeconds(row) })); if (clips.length < 2) throw fail(409, 'Wire at least two videos to join.', 'canvas_few_clips');
  const settings = card.settings || {}, song = sounds.find(row => row.role === 'song');
  return { way: 'join', settings, words: '', cuts: cutsOf(clips), sounds, care: card.care || [], title: settings.titled && song ? song.name : '' };
}
/** Makes the film. `write` puts one of the card's things into the work folder and says where. */
export async function makeJoin(plan, { ffmpegPath, work, write, fonts, signal }) {
  const { settings, care } = plan, ticked = id => care.includes(id), clips = [], leads = [], keeps = [];
  for (const [index, cut] of plan.cuts.entries()) {
    const path = await write(cut.item, `clip${index}.mp4`); clips.push(path); leads.push(cut.a); keeps.push(cut.seconds);
    if (cut.a || cut.b < cut.all) continue;
    if (ticked('tight') && cut.lines?.length && !cut.wire.mute) { const close = await closeToLine(ffmpegPath, path, { signal }); leads[index] = close.lead; keeps[index] = close.keepAfter(close.lead); }
    else if (ticked('first') && cut.made && await blendedStart(ffmpegPath, path, { signal })) { leads[index] = 1; keeps[index] = cut.seconds - 1 / cut.fps; } }
  const heard = plan.cuts.map(cut => Boolean(cut.lines?.length) && !cut.wire.mute), gains = ticked('even') ? levelGains(await Promise.all(clips.map((path, at) => heard[at] ? clipLevel(ffmpegPath, path, { signal }) : null)), heard) : [];
  const tones = ticked('tone') ? await cutTones(ffmpegPath, clips, { leads, keeps, carries: plan.cuts.map((cut, at) => at > 0 && cut.follows === plan.cuts[at - 1].from), strength: lightly, signal }) : [];
  // (Only the stretch of a sound its card says is used.)
  const stretch = async ({ item, use, fps = 24 }, index) => { const path = await write(item, `sound${index}`); if (!use) return path; const cut = join(work, `heard${index}.wav`); await runFfmpeg(ffmpegPath, ['-y', '-ss', String(use[0] / fps), '-t', String((use[1] - use[0]) / fps), '-i', path, '-vn', cut], { signal }); return cut; };
  // (Seconds are counted anew where a cut was cut closer, so a sound stays with the cut it begins in.)
  const clock = cutsOf(plan.cuts.map((cut, at) => ({ ...cut, wire: { ...cut.wire, use: [leads[at], leads[at] + Math.round(keeps[at] * cut.fps)] } }))), laid = [];
  for (const [index, sound] of plan.sounds.entries()) { const span = soundSpan(sound, clock), level = decibels(levelOf(settings, sound.wire), sound.loud); if (span.seconds > .3) laid.push({ ...span, level, fadeIn: FADE.in, fadeOut: FADE.out, path: await stretch(sound, index) }); }
  const mix = { levels: { talk: decibels(settings.levels?.own ?? 100), duck: ticked('duck') ? 8 : 0 }, seams: Object.fromEntries(plan.cuts.map((cut, at) => [at, cut.wire.seam]).filter(([, seam]) => seam)), beds: [], laid };
  const output = join(work, 'joined.mp4'), made = await joinClips({ ffmpegPath, clips, output, skips: leads, keeps, mutes: plan.cuts.map(cut => cut.wire.mute === true), gains, tones, mix, talks: heard, signal });
  const captions = settings.captions && settings.captions !== 'none' ? await cutCaptions(ffmpegPath, clips, { leads, keeps, spoken: plan.cuts.map((cut, at) => heard[at] ? cut.lines : []), width: made.width, height: made.height, seconds: made.seconds, signal }) : [];
  const over = (captions.length || plan.title) && await layOver({ ffmpegPath, work, input: 'joined.mp4', output: 'laid.mp4', font: fonts.title, captionFont: fonts.caption, signal, width: made.width, height: made.height, fps: 24, seconds: made.seconds, title: plan.title, captions, captionAt: settings.captions });
  return { path: over ? join(work, 'laid.mp4') : output, size: [made.width, made.height], seconds: made.seconds };
}
