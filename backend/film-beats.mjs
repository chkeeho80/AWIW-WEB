// Beats: what the video model renders in one go. The capability tests of
// 2026-11-12 showed that one FastH3 Omni clip can hold up to three shots with
// correct sides and eyelines, spoken lines and matching lips — but only ONE
// voice follows a reference. So consecutive shots of a scene are packed into
// clips of at most one take with at most one speaking voice.
import { FILM_DEFAULT_STYLE, FILM_FRAMINGS, FILM_MOVEMENTS, FILM_NARRATOR, filmDigest, filmShotFrames } from './film-plan.mjs';
import { speechMatches } from './film-audio.mjs';

export const FILM_BEAT = Object.freeze({ shots: 3, seconds: 15, shortSeconds: 5, pictures: 9, castPictures: 3, cutScore: 0.25, cutSlackSeconds: 1.5, leadSeconds: 2 });
export const FILM_BEAT_NO_TEXT = 'The picture has no subtitles, captions or any on-screen text.';
// Writing the script spells out between quotes (a sign, a screen) is the one
// exception; everything else the model would invent comes out as fake letters.
export const FILM_BEAT_WRITTEN_TEXT = 'The picture has no subtitles or captions. The only writing anywhere in the picture is the text quoted above, spelled exactly as written and sharp; every other surface is blank, with no letters or numbers.';
const QUOTED = /"[^"\n]{1,40}"|\u201c[^\u201d\n]{1,40}\u201d/u;
export const filmBeatWriting = beat => beat.shots.some(shot => QUOTED.test(shot.prompt || ''));
// Inside a multi-shot clip a close view keeps a little of what is beside the
// person (a shoulder, a bag): that is what carries the scene's geography.
const FRAMING = { ...FILM_FRAMINGS, 'medium-close': 'Medium close-up', 'close-up': 'Close-up', 'two-shot': 'Medium two-shot, both people seen from the waist up and together filling the frame',
  full: 'Full-body shot, the people fill the height of the frame' };
const MASTERS = new Set(['extreme-wide', 'wide', 'full', 'two-shot']);
export const FILM_BEAT_MASTERS = MASTERS;
// A clip made only of close views of people loses its place in the scene: the
// model seats the person somewhere new. Such a clip is rendered behind a
// short wide lead-in taken from the layout picture, which is cut off again
// when the film is assembled.
export function filmBeatLead(beat, { layoutSourceId } = {}) {
  if (!layoutSourceId || !beat.shots.some(shot => shot.castIds.length) || WIDE.has(beat.shots[0].framing)) return 0;
  const room = FILM_BEAT.seconds - beat.duration; return room >= 1 ? Math.min(FILM_BEAT.leadSeconds, Math.floor(room * 10) / 10) : 0;
}
const TIGHT = new Set(['medium-close', 'close-up', 'extreme-close-up', 'over-shoulder']);
// The first shot of a clip is drawn from where the reference picture was taken, whatever its framing says.
const WIDE = new Set(['extreme-wide', 'wide', 'full']);
const REVEALING = new Set(['pull-out', 'pan-left', 'pan-right', 'crane-up', 'orbit']);
const MID = new Set(['medium', 'two-shot']); // views of people that must not be taken from where the place picture was taken
const LOWER_BODY = /\b(trousers|pants|jeans|slacks|chinos|shorts|skirt|dress|leggings|joggers|sweatpants|overalls|jumpsuit|suit|robe|gown|hanbok|uniform)\b/i;

const speakerOf = shot => shot.line ? shot.line.speaker : null;
const sentence = value => { const trimmed = String(value || '').trim(); return !trimmed ? '' : /[.!?。！？"”>]$/u.test(trimmed) ? trimmed : trimmed + '.'; };
const list = names => names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);
const lower = value => value ? value[0].toLowerCase() + value.slice(1) : value;
const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const stamp = seconds => { const ms = Math.round(seconds * 1000);
  return `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms % 60000 / 1000)).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`; };
const half = value => Math.max(256, Math.round(value / 64) * 32);

// Consecutive shots of one scene, greedily: up to three shots, one take long,
// one speaker. A lone short shot at the end of a run takes the previous
// clip's last shot with it, so a line is not rendered as a bare 4-second clip.
export function packFilmBeats(scene, { maxSeconds = FILM_BEAT.seconds } = {}) {
  const beats = []; let open = null;
  const fits = (beat, shot) => beat.shots.length < FILM_BEAT.shots && beat.duration + shot.duration <= maxSeconds + 1e-9
    && (!speakerOf(shot) || !beat.speaker || beat.speaker === speakerOf(shot));
  for (const shot of scene.shots) {
    if (!open || !fits(open, shot)) { open = { shots: [], duration: 0, speaker: null }; beats.push(open); }
    open.shots.push(shot); open.duration += shot.duration; open.speaker ||= speakerOf(shot);
  }
  for (let index = 1; index < beats.length; index++) {
    const beat = beats[index], before = beats[index - 1];
    if (beat.shots.length !== 1 || beat.duration >= FILM_BEAT.shortSeconds || before.shots.length < 2) continue;
    const moved = before.shots.at(-1), speakers = new Set([speakerOf(moved), beat.speaker].filter(Boolean));
    if (speakers.size > 1 || beat.duration + moved.duration > maxSeconds + 1e-9) continue;
    before.shots.pop(); before.duration -= moved.duration; before.speaker = before.shots.map(speakerOf).find(Boolean) || null;
    beat.shots.unshift(moved); beat.duration += moved.duration; beat.speaker = [...speakers][0] || null;
  }
  return beats.map((beat, index) => ({ id: filmDigest(beat.shots.map(shot => shot.id)).slice(0, 24), sceneId: scene.id, index, shotIds: beat.shots.map(shot => shot.id),
    shots: beat.shots, speaker: beat.speaker, duration: Math.round(beat.duration * 1000) / 1000 }));
}
export const filmBeats = (work, options) => (work.scenes || []).flatMap((scene, sceneIndex) => packFilmBeats(scene, options).map(beat => ({ ...beat, scene, sceneIndex })));

// <Picture N> order: the people of the clip, the place, then the scene's
// layout picture (a wide frame of the scene's first clip).
export function filmBeatReferences(work, scene, beat, { layoutSourceId } = {}) {
  const members = [...new Set(beat.shots.flatMap(shot => shot.castIds))].map(id => work.cast.find(row => row.id === id)).filter(Boolean);
  const location = work.locations.find(row => row.id === scene.locationId) || null, place = location?.references?.[0] || null;
  const room = FILM_BEAT.pictures - (place ? 1 : 0) - (layoutSourceId ? 1 : 0);
  const each = members.length ? Math.max(1, Math.min(FILM_BEAT.castPictures, Math.floor(room / members.length))) : 0, pictures = [];
  for (const member of members) for (const reference of member.references.slice(0, each)) if (pictures.length < room) pictures.push({ kind: 'cast', id: member.id, sourceId: reference.sourceId });
  if (place) pictures.push({ kind: 'location', id: location.id, sourceId: place.sourceId });
  if (layoutSourceId) pictures.push({ kind: 'layout', id: scene.id, sourceId: layoutSourceId });
  return { members, location, pictures };
}

// "Mina: beige coat. Jun: navy sweater." → the notes written for one person.
const notesOf = (notes, name) => String(notes || '').split(/(?<=[.;!?])\s+|\n+/).map(part => part.trim())
  .filter(part => part.toLowerCase().startsWith(name.toLowerCase() + ':')).map(part => part.slice(name.length + 1).trim().replace(/[.;\s]+$/, '')).filter(Boolean).join('; ');
// Notes addressed to nobody. A note written for someone who is not in the clip
// is left out: naming a person puts that person in the picture.
const general = (notes, cast) => String(notes || '').split(/(?<=[.;!?])\s+|\n+/).map(part => part.trim())
  .filter(part => part && !cast.some(member => part.toLowerCase().startsWith(member.name.toLowerCase() + ':'))).join(' ');

// The direction the video model reads for one clip, in MiniMax H3's own
// labels: <Subject N>, <Picture N>, <Audio 1>, [Shot N] At MM:SS.mmm and
// <d>[Language] …</d>. Everything constant is repeated in every clip, because
// a clip remembers nothing of the others.
export function compileFilmBeatPrompt(work, scene, beat, { layoutSourceId, voiceSourceId } = {}) {
  const { members, location, pictures } = filmBeatReferences(work, scene, beat, { layoutSourceId });
  const numbered = pictures.map((picture, index) => ({ ...picture, tag: `<Picture ${index + 1}>` }));
  const subjects = members.map((member, index) => ({ member, tag: `<Subject ${index + 1}>` }));
  const names = [...subjects].sort((a, b) => b.member.name.length - a.member.name.length);
  const tagged = value => names.reduce((result, { member, tag }) => result.replace(new RegExp(/^[\x20-\x7e]+$/.test(member.name) ? `\\b${escape(member.name)}\\b` : escape(member.name), 'g'), tag), String(value || ''));
  const tagOf = id => subjects.find(row => row.member.id === id)?.tag;
  const narrated = beat.speaker === FILM_NARRATOR, voice = beat.speaker ? narrated ? 'the unseen narrator' : tagOf(beat.speaker) : null;
  const parts = [`[reference generation${voice && voiceSourceId ? ' + audio reference' : ''}] ${sentence(work.story.style.trim() || FILM_DEFAULT_STYLE)}`];
  for (const { member, tag } of subjects) {
    const tags = numbered.filter(picture => picture.kind === 'cast' && picture.id === member.id).map(picture => picture.tag);
    const look = member.description.trim() ? `, ${member.description.trim().replace(/[.\s]+$/, '')}` : '', wear = notesOf(scene.wardrobe, member.name);
    parts.push(`${tag} is ${member.name}${look}${tags.length ? `, shown in ${list(tags)}: keep exactly this face, hair and build` : ''}.${wear ? ` In this scene ${tag} wears ${wear}.` : ''}`);
  }
  const place = numbered.find(picture => picture.kind === 'location'), layout = numbered.find(picture => picture.kind === 'layout');
  if (location) parts.push(`${place ? `${place.tag} shows the location, ${location.name}: keep its layout, materials, colors and light. ` : `Location: ${location.name}. `}${sentence(location.description)}`.trim());
  if (layout) parts.push(`${layout.tag} shows the established layout of this scene: keep the same places, clothes, props and light as in ${layout.tag}.`);
  const setting = [scene.time.trim() && `Time: ${scene.time.trim().replace(/[.\s]+$/, '')}`, scene.mood.trim() && `Mood: ${scene.mood.trim().replace(/[.\s]+$/, '')}`, general(scene.wardrobe, work.cast)].filter(Boolean);
  if (setting.length) parts.push(sentence(tagged(setting.join('. '))));
  const blocking = members.map(member => { const note = notesOf(scene.blocking, member.name); return note ? `${tagOf(member.id)} ${tagged(note)}` : ''; }).filter(Boolean);
  const loose = general(scene.blocking, work.cast);
  if (blocking.length || loose) parts.push(sentence(`Positions in this scene: ${[...blocking, tagged(loose)].filter(Boolean).join('. ')}`)
    + (beat.shots.length > 1 || layout ? ' The camera stays on the same side of the people in every shot: what is on the left of the frame stays on the left, and what is on the right stays on the right.' : ''));
  if (voice && voiceSourceId) parts.push(`<Audio 1> is the voice-timbre reference for ${voice} (S1). Only the voice timbre is referenced; no words of the reference audio are repeated.`);
  const lead = layout ? filmBeatLead(beat, { layoutSourceId }) : 0;
  if (lead) parts.push(`[Shot 1] Wide shot exactly as in ${layout.tag}, locked-off static camera: everyone is at the place ${layout.tag} shows, and nobody speaks yet.`);
  let offset = lead;
  beat.shots.forEach((shot, order) => { const index = order + (lead ? 1 : 0);
    const camera = [FRAMING[shot.framing], FILM_MOVEMENTS[shot.movement]].filter(Boolean).join(', ');
    const detail = shot.framing === 'insert' && shot.castIds.length ? ' Only the hands and the object are in the frame, seen from very close; no face and no whole body is visible.' : '';
    const manner = shot.line?.direction.trim() ? ` (${shot.line.direction.trim()})` : '', spoken = shot.line ? `<d>[${work.story.language}] ${shot.line.text}</d>` : '';
    const line = !shot.line ? '' : shot.line.speaker === FILM_NARRATOR
      ? ` Over the picture, an unseen narrator (S1) who never appears speaks as a voice-over${manner}: ${spoken}`
      : ` ${tagOf(shot.line.speaker) || 'The speaker'} (S1) says${manner}: ${spoken}`;
    const head = index ? `[Shot ${index + 1}] At ${stamp(offset)}, ${lower(camera) || 'the next shot'}.` : `[Shot 1] ${camera ? sentence(camera) : ''}`;
    // The layout picture is a wide view and pulls every shot toward it; a close shot has to say that it is closer.
    const people = shot.castIds.map(tagOf).filter(Boolean);
    const closer = layout && TIGHT.has(shot.framing) && people.length ? ` The camera is much closer than in ${layout.tag}: ${list(people)} ${people.length > 1 ? 'fill' : 'fills'} most of the frame, still at the place ${layout.tag} shows, and behind is only what is behind that place.`
      : !layout && place && MID.has(shot.framing) && people.length ? ` The camera is much closer than in ${place.tag}: ${list(people)} ${people.length > 1 ? 'fill' : 'fills'} most of the frame.` : '';
    // A shot of fewer people than the clip: without this the others drift in at a place of their own.
    const absent = members.filter(member => !shot.castIds.includes(member.id)).map(member => tagOf(member.id)).filter(Boolean);
    const alone = people.length && absent.length && !MASTERS.has(shot.framing) && shot.framing !== 'insert' ? ` Only ${list(people)} ${people.length > 1 ? 'are' : 'is'} in this shot; ${list(absent)} ${absent.length > 1 ? 'are' : 'is'} out of frame.` : '';
    parts.push(`${head}${closer} ${sentence(tagged(shot.prompt))}${alone}${detail}${line}`.replace(/\s+/g, ' ').trim());
    offset += shot.duration;
  });
  parts.push(!beat.speaker ? 'Nobody speaks in this video; mouths stay closed.' : narrated ? 'Only the unseen narrator is heard speaking; nobody on screen speaks.'
    : `Only ${voice} speaks in this video; everyone else stays silent with a closed mouth.`);
  parts.push(`Sound: ${work.sound?.ambience === false ? 'no background sound' : 'the natural sound of this place and of every movement in the action, clearly audible'}, ${beat.speaker ? 'one voice only' : 'no voices'}, no music. ${filmBeatWriting(beat) ? FILM_BEAT_WRITTEN_TEXT : FILM_BEAT_NO_TEXT}`);
  return parts.filter(Boolean).join('\n');
}

// One clip's request for the existing Video composer. A draft is the same
// request at a quarter of the picture area.
export function filmBeatSettings(work, scene, beat, recipe, { draft = false, layoutSourceId, voiceSourceId } = {}) {
  const { pictures } = filmBeatReferences(work, scene, beat, { layoutSourceId }), fps = work.settings.fps || 24;
  return { ...structuredClone(work.settings), ...(draft ? { width: half(work.settings.width), height: half(work.settings.height) } : {}), mode: 'reference',
    prompt: compileFilmBeatPrompt(work, scene, beat, { layoutSourceId, voiceSourceId }), frames: filmShotFrames(beat.duration + filmBeatLead(beat, { layoutSourceId }), fps, recipe),
    referenceSourceIds: pictures.map(picture => picture.sourceId), referenceVideoSourceIds: [], referenceAudioSourceIds: beat.speaker && voiceSourceId ? [voiceSourceId] : [], generateAudio: true };
}

// What can be told before anything is rendered.
export function lintFilmBeats(work, { voices = {} } = {}) {
  const issues = [];
  for (const scene of work.scenes || []) {
    const beats = packFilmBeats(scene);
    if (beats.length && beats[0].shots.some(shot => shot.castIds.length) && !WIDE.has(beats[0].shots[0].framing)) issues.push({ code: 'no-establishing-shot', sceneId: scene.id, message: `${scene.title || 'A scene'}: open on a short wide shot of everyone. The first shot of a scene is drawn as a wide view whatever its framing says, and later clips keep its layout.` });
    for (const id of new Set(scene.shots.flatMap(shot => shot.castIds))) { const member = work.cast.find(row => row.id === id); if (!member) continue;
      const wear = notesOf(scene.wardrobe, member.name);
      if (!wear || !LOWER_BODY.test(wear)) issues.push({ code: 'outfit-incomplete', sceneId: scene.id, castId: id, message: `${scene.title || 'A scene'}: describe ${member.name}'s clothes from head to toe; what is not written is invented.` }); }
    for (const beat of beats) if (!filmBeatReferences(work, scene, beat).pictures.length) issues.push({ code: 'picture-missing', sceneId: scene.id, beatId: beat.id, message: `${scene.title || 'A scene'}: a clip here has no picture of a person or of the place; add a picture of its location.` });
    // A camera that leaves the location picture shows ground the model has to invent, and invented streets come with fake signs.
    if (scene.locationId && work.locations.find(row => row.id === scene.locationId)?.references.length) for (const shot of scene.shots) if (REVEALING.has(shot.movement))
      issues.push({ code: 'camera-leaves-picture', sceneId: scene.id, shotId: shot.id, advisory: true, message: `${scene.title || 'A scene'}: this camera move shows more than the location picture holds, and what it reveals is invented (signs come out as fake writing). Push in or hold the camera, or use a wider picture.` });
    for (const beat of beats) if (beat.speaker && !voices[beat.speaker]) issues.push({ code: 'voice-missing', sceneId: scene.id, beatId: beat.id, speaker: beat.speaker, message: `Choose a voice for ${beat.speaker === FILM_NARRATOR ? 'the narrator' : work.cast.find(row => row.id === beat.speaker)?.name || beat.speaker}; without one every character speaks with the same voice.` });
  }
  return issues;
}

// A finished clip against its plan: where it cut and what was said.
export function judgeFilmBeat({ beat, cuts = null, heard = null, lead = 0 }) {
  const issues = [], planned = lead ? [lead] : []; let at = lead;
  for (const shot of beat.shots.slice(0, -1)) { at += shot.duration; planned.push(Math.round(at * 1000) / 1000); }
  if (Array.isArray(cuts)) {
    if (cuts.length !== planned.length) issues.push({ code: 'cut-count', expected: planned.length, found: cuts.length });
    else planned.forEach((time, index) => { if (Math.abs(cuts[index] - time) > FILM_BEAT.cutSlackSeconds) issues.push({ code: 'cut-time', advisory: true, expected: time, found: cuts[index] }); });
  }
  const lines = beat.shots.map(shot => shot.line?.text).filter(Boolean).join(' ');
  if (typeof heard === 'string') {
    if (lines && !speechMatches(lines, heard)) issues.push({ code: 'words', expected: lines, heard });
    if (!lines && heard.replace(/[^\p{L}\p{N}]/gu, '').length > 3) issues.push({ code: 'unexpected-speech', heard });
  }
  return { ok: !issues.some(issue => !issue.advisory), issues };
}

// Voice casting. A candidate is the speaker saying a few neutral sentences in
// one plain shot; the words must have nothing to do with the story, because a
// reference clip whose words resemble a line gets its own words repeated.
export const FILM_CASTING_TEXT = Object.freeze({ Korean: '안녕하세요. 만나서 반갑습니다. 요즘은 아침마다 동네 공원을 한 바퀴씩 돌고 있어요.',
  English: 'Hello, it is good to meet you. These days I take a slow walk around the park every morning.' });
export const filmCastingText = (work, text) => String(text || '').trim() || FILM_CASTING_TEXT[work.story.language] || FILM_CASTING_TEXT.English;
export function filmCastingReferences(work, speaker) {
  if (speaker === FILM_NARRATOR) { const place = work.locations.flatMap(row => row.references)[0] || work.cast.flatMap(row => row.references)[0]; return { member: null, pictures: place ? [{ sourceId: place.sourceId }] : [] }; }
  const member = work.cast.find(row => row.id === speaker) || null;
  return { member, pictures: (member?.references || []).slice(0, FILM_BEAT.castPictures).map(reference => ({ sourceId: reference.sourceId })) };
}
export function compileFilmCastingPrompt(work, speaker, { text, voiceSourceId } = {}) {
  const { member, pictures } = filmCastingReferences(work, speaker), tags = pictures.map((picture, index) => `<Picture ${index + 1}>`), spoken = `<d>[${work.story.language}] ${filmCastingText(work, text)}</d>`;
  const parts = [`[reference generation${voiceSourceId ? ' + audio reference' : ''}] ${sentence(work.story.style.trim() || FILM_DEFAULT_STYLE)}`];
  if (member) parts.push(`<Subject 1> is ${member.name}${member.description.trim() ? `, ${member.description.trim().replace(/[.\s]+$/, '')}` : ''}${tags.length ? `, shown in ${list(tags)}: keep exactly this face, hair and build` : ''}.`);
  else if (tags.length) parts.push(`${tags[0]} shows a quiet place.`);
  if (voiceSourceId) parts.push(`<Audio 1> is the voice-timbre reference for ${member ? '<Subject 1>' : 'the unseen narrator'} (S1). Only the voice timbre is referenced; no words of the reference audio are repeated.`);
  parts.push(member ? `[Shot 1] Medium close-up, locked-off static camera, one continuous shot. <Subject 1> (S1) is alone in a quiet plain place, facing the camera, and speaks calmly and naturally: ${spoken}`
    : `[Shot 1] Wide shot, locked-off static camera, one continuous shot of the quiet place${tags.length ? ` in ${tags[0]}` : ''}; nobody is seen speaking. Over the picture, an unseen narrator (S1) who never appears speaks as a voice-over, calmly and naturally: ${spoken}`);
  parts.push(`Sound: only this one voice, clear and close, with almost no background noise. No music. ${FILM_BEAT_NO_TEXT}`);
  return parts.join('\n');
}
// A casting clip is always a draft: only its sound matters.
export function filmCastingSettings(work, speaker, recipe, { text, voiceSourceId } = {}) {
  const spoken = filmCastingText(work, text), seconds = Math.max(6, Math.min(12, [...spoken.replace(/[^\p{L}\p{N}]/gu, '')].length / 5 + 3));
  return { ...structuredClone(work.settings), width: half(work.settings.width), height: half(work.settings.height), mode: 'reference', prompt: compileFilmCastingPrompt(work, speaker, { text, voiceSourceId }),
    frames: filmShotFrames(seconds, work.settings.fps || 24, recipe), referenceSourceIds: filmCastingReferences(work, speaker).pictures.map(picture => picture.sourceId), referenceVideoSourceIds: [],
    referenceAudioSourceIds: voiceSourceId ? [voiceSourceId] : [], generateAudio: true };
}
