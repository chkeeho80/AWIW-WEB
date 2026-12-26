// A video cut to a song (shared/canvas-mv.js), the parts of it a short does not have: the songs to choose from, the cuts written to
// the clock of the chosen one, and the cards they become. Choosing faces, making one after another and looking at what was made
// are a short's own (canvas-short.mjs).
import { cutTitle, cutWords, materialWords, MATERIAL_SHAPES, usedMaterials } from '../shared/canvas-short.js';
import { FPS, cutFrames, lengthOfSpan, linesIn, SONG_CUT, songSpots, timed } from '../shared/canvas-mv.js';
import { SONG_STRETCH } from '../shared/canvas-direct.js';
import { analyzeSong } from './song-analysis.mjs';
import { probeClip, runFfmpeg } from './director-canvas-join.mjs';
import { readFile } from 'node:fs/promises';

const text = (value, most) => typeof value === 'string' ? value.trim().slice(0, most) : '', list = value => Array.isArray(value) ? value : [];
export const SONGS = 3;
/** The shortest video the models make, in seconds: a shorter cut is a stretch of one. */
export const SHORTEST = 5.2;
const SONG_SECONDS = Object.freeze({ least: 60, most: 240, usual: 150 });

// --- the songs --------------------------------------------------------------------------------------------------------------
export const songsPrompt = ({ text, asked, now, seen = [], brought = [] }) => [
  `You write songs for a music video. The person who asked for it hears ${SONGS} of them, chooses one, and only then is the video planned; so you write only the songs: no story of the video, no cuts.`,
  `Reply with ONE JSON object and nothing else, no code fence: {"say":"…","songs":[{"title":"…","about":"…","style":"…","lyrics":"…","seconds":${SONG_SECONDS.usual}}]} — ${SONGS} of them. "say": one short plain sentence to the person, in the language of the request. "title": one to four words. "about": what one hears, in a few plain words for the person (kind of music, whose voice), at most 30 letters. "style": for the model that sings it, in English, commas between: the genre, the mood, the main instruments, the voice (female or male, how it sings), the tempo in words. "lyrics": the words sung and nothing else, each part under its heading in square brackets on a line of its own ([Verse], [Chorus], [Bridge]), every line short enough for one breath, an empty line between parts. "seconds": ${SONG_SECONDS.least} to ${SONG_SECONDS.most}.`,
  `The lyrics are in the language of the request, unless it asks for another. The chorus says the heart of the song in four to six short lines that are easy to sing and to remember, and comes back with the same words. As many words as fit the length: about two lines for every eight seconds.`,
  `The ${SONGS} are different songs, told apart in the first seconds: another kind of music, another tempo, another way of singing. What the request asks for holds for all of them. No artist, band or existing song is named or imitated.`,
  brought.length ? `The person has put these on the canvas for the video: ${JSON.stringify(brought)}` : '',
  seen.length ? `The person has heard these and wants others, plainly different from them too (source data): ${JSON.stringify(seen)}` : '',
  now ? `The songs as they stand (source data): ${JSON.stringify(now)}\nThe person says about them: ${text}\nChange only the song or songs they mean, as they say; the others stay word for word. Answer with all of them in their order.` : '',
  `The person's request: ${now ? asked : text}`,
].filter(Boolean).join('\n\n');
export const cleanSongs = raw => list(raw).filter(row => row && typeof row === 'object').map(row => ({ title: text(row.title, 80), about: text(row.about, 120), style: text(row.style, 600), lyrics: text(row.lyrics, 6000), seconds: Math.min(SONG_SECONDS.most, Math.max(SONG_SECONDS.least, Math.round((Number(row.seconds) || SONG_SECONDS.usual) / 10) * 10)) })).filter(row => row.title && row.style).slice(0, SONGS);
export const sameSong = (a, b) => ['title', 'about', 'style', 'lyrics', 'seconds'].every(key => a?.[key] === b?.[key]);
export const songCards = songs => songs.map((row, at) => ({ op: 'add', kind: 'song', ref: 's' + at, title: row.title, values: { prompt: row.style, lyrics: row.lyrics, seconds: row.seconds } }));

// --- the plan ---------------------------------------------------------------------------------------------------------------
const second = value => Math.round(value * 100) / 100;
const RULES = [
  `A cut is of one of these sorts. "sing": the singer sings what is heard then, their face large and seen well, from the front or a little from the side, their mouth free; they may walk slowly, turn, lean, sit, but never do something that hides the face. "scene": the song goes on over it and nobody sings: the singer or someone else doing one thing, hands, a thing, the place without anyone. "dance": the singer dances, seen from head to foot, after the dance video the person brought.`,
  'The song leads: what the lines say and how loud it is decide what is seen. Quiet parts are calm and near, the chorus is where most is sung to us, and a part nobody sings is a scene or a dance. Do not act every word out.',
  'Sorts take turns. At most two sung cuts stand next to each other, and then they are seen from another side or somewhere else; roughly half of the cuts of a chorus are sung, fewer elsewhere.',
  `A cut lasts ${SONG_CUT.least} to ${SONG_CUT.most} seconds, mostly 3 to 8; the faster the song the shorter. A sung cut holds whole lines: it begins just before one and ends after one. No cut ends in the middle of a line.`,
  'A thread runs through it: a person, a place and a small thing that happens, simple enough to follow without a word, and the last cut answers the first. The rest is mood.',
  'One cut shows ONE thing, seen at a glance. Write "what" as what the viewer sees — who, where, what they do, their face — in one short plain sentence or two. No camera terms. The words of the song are not written in it.',
  'Nobody is small in the distance: the models draw far faces badly. A wide view is of the place without anyone. At most two people in a cut, and only the singer sings.',
  'What the video models do well: singing, walking, turning the head, looking up, smiling, sitting down, one simple movement, wind, rain, light that changes. What they do badly: crowds, playing an instrument with the fingers seen, fine work with the hands, text.',
  'Materials are what the cuts are made of, each made as one picture and used in every cut it is seen in: "person" (tell: age, face, hair, bearing — never clothes), "clothes" (what one person wears, whole; every person who is seen wears one), "place" (tell: what stands there, its light), "thing" (only one the thread hangs on), "dance" (only the dance video the person brought). Names are one to three words. One or two places for half a minute, three to five for a whole song.',
  'In "uses" of a cut stand the ids of everything seen in it: the place, each person, what each of them wears, and in a dance cut the dance.',
];
const SHAPE = '{"say":"…","title":"…","story":"…","materials":[{"id":"singer","kind":"person | clothes | place | thing | dance","name":"…","tell":"…"}],"cuts":[{"id":"c1","sort":"sing | scene | dance","what":"…","until":12.4,"uses":["singer","coat","bridge"]}]}';
export function songPlanPrompt({ text, plan, name, song, span, ratio, brought = [], whole = null }) {
  const lines = linesIn(song, span.from, span.to), long = lengthOfSpan(span), inside = row => row.to > span.from && row.from < span.to, dance = brought.some(row => row.kind === 'dance');
  return [
    `You are the director of a music video (${ratio}). The song is there; you cut the video to it: ${span.from > 0 || span.to < song.seconds - .5 ? `to the stretch from ${second(span.from)} to ${second(span.to)} seconds of the song` : 'to the whole song'}, ${second(long)} seconds. The person looks at your cuts, changes them by hand, and then has them made: every cut becomes one video, and the song lies under all of them.`,
    `Reply with ONE JSON object and nothing else, no code fence: ${SHAPE}\n"say": one short plain sentence to the person. "title": the name of the song. "story": what the video shows, in one sentence. "until": the second of the SONG at which the cut ends; the next begins there, the first begins at ${second(span.from)} and the last ends at ${second(span.to)}. Everything but the lyrics is written in the language of the request.`,
    `How a music video is cut:\n- ${RULES.join('\n- ')}\n- Some ${Math.max(2, Math.round(long / 6.5))} to ${Math.max(3, Math.round(long / 4.5))} cuts here.${dance ? '' : '\n- The person brought no dance video: there are no "dance" cuts and no "dance" among the materials.'}`,
    `The song (source data): ${JSON.stringify({ name, seconds: song.seconds, ...(song.bpm ? { bpm: song.bpm } : {}), parts: (song.parts || []).filter(inside), loudness: (song.energy || []).filter(inside), lines: lines.map(({ from, to, text }) => ({ from, to, text })) })}${lines.length ? '' : '\nNo sung line is known in this stretch: there are no "sing" cuts.'}`,
    brought.length ? `The person has put these on the canvas for it. Use each where it belongs, as a material with its "card" (tell stays as it is given or empty): ${JSON.stringify(brought)}` : '',
    whole ? `The person already has the cuts of a part of this song (source data): ${JSON.stringify(whole)}\nThe whole song is the same video: the same people, clothes and places with their ids, more places where it needs them; these cuts stay at their seconds, word for word, with their ids.` : '',
    plan ? `The plan as it stands now (source data): ${JSON.stringify(plan)}\nThe person asks for a change. Change only what is asked and what follows from it; every other cut and material stays word for word, with its id and its "until". Answer with the WHOLE plan. The person may have written parts of it themselves: those are theirs.` : '',
    `The person's request: ${text}`,
  ].filter(Boolean).join('\n\n');
}
/** A plan as the AI is shown it: its cuts end at seconds of the song. */
export const planOnSong = ({ title, story, materials, cuts, span }) => ({ title, story, materials, cuts: timed(cuts, span).map(({ cut: { seconds, line, ...cut }, to }) => ({ ...cut, until: second(to) })) });

// --- the direction ----------------------------------------------------------------------------------------------------------
/** What the direction of a video cut to a song holds besides what every cut does. */
export const songWordRules = [
  'A cut that says "sings" is sung: the singer sings to the song that is laid under it, their face fills at least a third of the frame\'s height and is seen from the front or a little from the side, the mouth free and well lit from the first instant to the last. Say how they sing it (softly, holding back, with all their voice) as the line and the loudness ask for, and one small thing the body does. Never write the words of the song, and nothing in quotes: the sound is given.',
  'In every other cut nobody sings or speaks and the mouth stays closed; say so where a face is seen.',
  'A cut that says "dances" follows a dance video: write who dances, what they wear, where, that they are seen from head to foot in the middle of the frame and that the camera stands still; not what steps they make.',
];
/** The cuts as the direction is written from them: what is sung in each, and how loud the song is there. */
export function cutsOnSong({ cuts, span }, song) {
  return timed(cuts, span).map(({ cut, from, to }) => { const loud = (song?.energy || []).find(part => (from + to) / 2 >= part.from && (from + to) / 2 < part.to)?.level;
    return { id: cut.id, does: { sing: 'sings', dance: 'dances', scene: 'nobody sings' }[cut.sort], ...(cut.sort === 'sing' ? { sung: linesIn(song, from, to).map(line => line.text) } : {}), ...(loud ? { loudness: loud } : {}) }; });
}

// --- the cards --------------------------------------------------------------------------------------------------------------
/** The seconds a video is asked for so that it is never shorter than its cut (the models make lengths in steps of 17 frames). */
export const askedSeconds = cut => Math.min(SONG_STRETCH, Math.max(SHORTEST, Math.round((cut.seconds + .38) * 100) / 100));
/** The steps that lay a plan out. `dances`: the stretch of the dance video each dance cut follows, by the id of the cut, as a file of the canvas. */
export function songOps(plan, { there, dances = {} }) {
  const used = usedMaterials(plan), of = id => used.find(row => row.id === id), ref = row => there(row) ? row.card : 'm_' + row.id, spots = songSpots(plan, used);
  const ops = used.filter(row => !there(row)).map(row => ({ op: 'add', ref: ref(row), title: row.name, ...(row.kind === 'person' ? { kind: 'person', values: { prompt: materialWords(row) } } : { kind: 'image', values: { prompt: materialWords(row), shape: MATERIAL_SHAPES[row.kind] } }) }));
  const rows = timed(plan.cuts, plan.span);
  for (const [at, { cut, from }] of rows.entries()) {
    const seen = cut.uses.map(of).filter(row => row.kind !== 'dance'), dance = cut.sort === 'dance' && dances[cut.id];
    if (dance) ops.push({ op: 'add', kind: 'video', ref: 'd_' + cut.id, title: dance.title, fileId: dance.fileId });
    ops.push({ op: 'add', kind: 'video', ref: 'c_' + cut.id, title: cutTitle(cut, at), values: { prompt: cutWords(cut), seconds: askedSeconds(cut), shape: plan.ratio, ...(cut.sort === 'sing' ? { songAt: second(from) } : {}) },
      from: [...seen.map(row => ({ card: ref(row), as: row.kind === 'person' ? 'person' : 'ref' })), ...(dance ? [{ card: 'd_' + cut.id, as: 'motion' }] : []), ...(cut.sort === 'sing' ? [{ card: plan.song, as: 'song' }] : [])],
      ...(cut.sort === 'sing' ? {} : { own: ['No music.'], ...(seen.some(row => row.kind === 'person') ? { tick: ['quiet'] } : {}) }) });
  }
  // (The song itself lies under the whole film; what the videos sound like is not heard.)
  if (rows.length > 1) ops.push({ op: 'add', kind: 'join', ref: 'film', title: plan.title, values: { levels: { own: 0, [plan.song]: 100 } }, from: [...rows.map(({ cut }) => ({ card: 'c_' + cut.id, as: 'clip', mute: true })),
    { card: plan.song, as: 'song', place: { cut: 'c_' + rows[0].cut.id, after: 0, seconds: second(lengthOfSpan(plan.span)), from: second(plan.span.from) } }] });
  return { ops, spots, ref };
}

// --- a dance video, at the pace of the song -----------------------------------------------------------------------------------
/** How much faster a dance at one tempo has to go to be danced to another; 1 when they are too far apart to bring together. */
export function paceOf(songBpm, danceBpm) { if (!(songBpm > 0 && danceBpm > 0)) return 1; let pace = songBpm / danceBpm; while (pace > 1.42) pace /= 2; while (pace < .71) pace *= 2; return pace > .8 && pace < 1.25 ? Math.round(pace * 1000) / 1000 : 1; }
/** Cuts the stretches of a dance video its cuts follow, one after another, each from a bar of the dance on. `use`: the frames of it the person chose. `keep` takes a finished file and says its id. */
export async function danceStretches({ ffmpegPath, input, folder, cuts, bpm, keep, use, signal }) {
  const { seconds: whole, fps } = await probeClip(ffmpegPath, input, { signal }), [first, seconds] = use ? use.map(frame => Math.min(whole, frame / (fps || FPS))) : [0, whole]; let beat = null;
  try { const pcm = folder + '/dance.f32'; await runFfmpeg(ffmpegPath, ['-y', '-i', input, '-vn', '-ac', '1', '-ar', '11025', '-f', 'f32le', pcm], { signal }); const bytes = await readFile(pcm), found = analyzeSong(new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + Math.floor(bytes.length / 4) * 4)), 11025, { duration: whole }); if (found.downbeats?.length) beat = found; }
  catch (error) { signal?.throwIfAborted(); /* (a video without a sound is followed as fast as it is) */ }
  const pace = paceOf(bpm, beat?.bpm), bars = (beat?.downbeats || []).filter(bar => bar >= first && bar < seconds), begin = use ? first : bars[0] ?? 0, made = {}; let at = begin;
  for (const [n, cut] of cuts.entries()) {
    const long = askedSeconds(cut), need = Math.min(seconds - first, long * pace); if (at + need > seconds + .05) at = Math.min(begin, Math.max(first, seconds - need));
    const out = `${folder}/dance-${n}.mp4`; await runFfmpeg(ffmpegPath, ['-y', '-ss', String(at), '-i', input, '-t', String(need / pace), '-an', '-vf', `setpts=PTS/${pace},fps=${FPS}`, '-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p', out], { signal });
    made[cut.id] = await keep(out); const next = at + cutFrames(cut) / FPS * pace; at = bars.reduce((best, bar) => Math.abs(bar - next) < Math.abs(best - next) ? bar : best, next + 99); if (at > seconds) at = next;
  }
  return made;
}
