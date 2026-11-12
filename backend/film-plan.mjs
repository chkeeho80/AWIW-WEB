// Film structure, prompt assembly and timing. Pure functions: no files, no
// network. The film service owns storage, generation and assembly.
import { randomUUID, createHash } from 'node:crypto';

export const FILM_LIMITS = Object.freeze({ scenes: 120, shots: 400, shotsPerScene: 40, reelShots: 90, reelHardShots: 96, cast: 12, locations: 40,
  castReferences: 3, locationReferences: 2, shotCast: 4, references: 8, minShotSeconds: 2, maxShotSeconds: 15, defaultShotSeconds: 6, lineCharacters: 600 });
export const FILM_FRAMINGS = Object.freeze({ '': '', 'extreme-wide': 'Extreme wide establishing shot', wide: 'Wide shot', full: 'Full-body shot', medium: 'Medium shot',
  'medium-close': 'Medium close-up from the chest up, the person fills most of the frame and the surroundings are out of focus', 'close-up': 'Tight close-up, the head and shoulders fill the frame and the background is a soft blur with nothing else readable', 'extreme-close-up': 'Extreme close-up, the face fills the frame', 'over-shoulder': 'Over-the-shoulder shot',
  'two-shot': 'Two-shot', pov: 'Point-of-view shot', insert: 'Insert detail shot' });
export const FILM_MOVEMENTS = Object.freeze({ '': '', static: 'locked-off static camera', 'push-in': 'slow push-in', 'pull-out': 'slow pull-out', 'pan-left': 'slow pan left',
  'pan-right': 'slow pan right', 'tilt-up': 'slow tilt up', 'tilt-down': 'slow tilt down', tracking: 'smooth tracking move following the subject',
  handheld: 'subtle handheld camera', orbit: 'slow arc around the subject', 'crane-up': 'rising crane move' });
export const FILM_DIALOGUE_MODES = Object.freeze(['voice', 'native', 'narration']);
export const FILM_SHOT_SOUNDS = Object.freeze(['auto', 'voice', 'native', 'narration', 'silent']);
export const FILM_NARRATOR = 'narrator';
export const FILM_DEFAULT_STYLE = 'Cinematic live-action film, natural motivated lighting, shallow depth of field, realistic skin and fabric texture, subtle film grain.';
// Silence before a spoken line, so a cut never lands on the first syllable.
// The model leaves a shot nearly silent unless the soundtrack is asked for as
// something heard. Music is added later, so it is always excluded here.
export const FILM_AMBIENCE = 'Audio: a full, clearly audible location soundtrack recorded on set — the room tone or outdoor air of this place, and every footstep, movement of clothing, touch and object in the action, at a natural present level. No music.';
export const FILM_LINE_LEAD_SECONDS = 0.35;
export const FILM_LINE_TAIL_SECONDS = 0.45;

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const clone = value => structuredClone(value);
const canonical = value => Array.isArray(value) ? value.map(canonical) : plain(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
export const filmDigest = value => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');

function text(value, label, maximum, fallback = '') {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'string' || /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(value)) throw fail(400, `Provide ${label} as plain text.`);
  if (value.length > maximum) throw fail(400, `Keep ${label} within ${maximum} characters.`);
  return value;
}
function only(value, keys, label) {
  if (!plain(value)) throw fail(400, `Provide ${label} as an object.`);
  const extra = Object.keys(value).find(key => !keys.includes(key));
  if (extra) throw fail(400, `${label} does not accept "${extra}". Accepted fields: ${keys.join(', ')}.`);
  return value;
}
const identifier = (value, label) => { if (typeof value !== 'string' || !ID.test(value)) throw fail(400, `Choose a valid ${label}.`); return value; };
const ownId = (value, used, label) => { const id = value === undefined ? randomUUID() : identifier(value, label + ' ID'); if (used.has(id)) throw fail(400, `Each ${label} needs its own ID.`); used.add(id); return id; };

export function normalizeFilmStory(value = {}) {
  only(value, ['logline', 'synopsis', 'style', 'language'], 'The story');
  const language = text(value.language, 'the spoken language', 40, 'Korean').trim() || 'Korean';
  if (!/^[A-Za-z][A-Za-z -]{0,39}$/.test(language)) throw fail(400, 'Name the spoken language in English, for example Korean or English.');
  return { logline: text(value.logline, 'the logline', 600), synopsis: text(value.synopsis, 'the synopsis', 12000), style: text(value.style, 'the visual style', 2000), language };
}

export function normalizeFilmSound(value = {}) {
  only(value, ['dialogue', 'ambience', 'narrator', 'musicVolumeDb', 'duckDb'], 'Sound settings');
  const dialogue = value.dialogue ?? 'voice';
  if (!FILM_DIALOGUE_MODES.includes(dialogue)) throw fail(400, `Choose how lines are spoken: ${FILM_DIALOGUE_MODES.join(', ')}.`);
  if (value.ambience !== undefined && typeof value.ambience !== 'boolean') throw fail(400, 'Choose whether shots without speech keep their generated ambience.');
  const level = (input, label, fallback, minimum, maximum) => { const number = input ?? fallback;
    if (!Number.isFinite(number) || number < minimum || number > maximum) throw fail(400, `Choose ${label} between ${minimum} and ${maximum} dB.`); return number; };
  return { dialogue, ambience: value.ambience !== false, narrator: normalizeFilmVoice(value.narrator),
    musicVolumeDb: level(value.musicVolumeDb, 'the music level', -14, -40, 0), duckDb: level(value.duckDb, 'how far music drops under speech', -10, -30, 0) };
}

// A voice is a request for the existing Voice composer. The film service
// checks it against the installed speech models when a line is prepared.
export function normalizeFilmVoice(value) {
  if (value === undefined || value === null) return null;
  only(value, ['modelId', 'voice', 'presetId', 'language', 'instruction', 'seed'], 'A voice');
  const seed = value.seed ?? 0;
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > 2147483647) throw fail(400, 'Choose a voice seed between 0 and 2147483647.');
  const voice = text(value.voice, 'the speaker', 40).trim().toLowerCase();
  if (voice && !/^[a-z][a-z_ -]{0,39}$/.test(voice)) throw fail(400, 'Choose a preset speaker.');
  // presetId names a bundled recorded voice that is cloned for every line.
  const presetId = text(value.presetId, 'the recorded voice', 80).trim();
  if (presetId && !/^[a-z0-9][a-z0-9-]{0,79}$/.test(presetId)) throw fail(400, 'Choose a bundled recorded voice.');
  return { modelId: text(value.modelId, 'the speech model', 80).trim(), voice: presetId ? '' : voice, ...(presetId ? { presetId } : {}), language: text(value.language, 'the voice language', 40).trim(),
    instruction: text(value.instruction, 'the voice direction', 500), seed };
}

function references(rows, maximum, label, keys) {
  if (rows === undefined) return [];
  if (!Array.isArray(rows) || rows.length > maximum) throw fail(400, `${label} can use up to ${maximum} pictures.`);
  return rows.map(row => { only(row, keys, 'A picture');
    return { ...(keys.includes('view') ? { view: text(row.view, 'the picture view', 40) } : {}), assetId: identifier(row.assetId, 'picture asset'), sourceId: identifier(row.sourceId, 'video reference') }; });
}

export function normalizeFilmCast(rows = []) {
  if (!Array.isArray(rows) || rows.length > FILM_LIMITS.cast) throw fail(400, `A film can have up to ${FILM_LIMITS.cast} cast members.`);
  const used = new Set(), names = new Set();
  return rows.map(row => { only(row, ['id', 'name', 'description', 'characterId', 'references', 'voice'], 'A cast member');
    const name = text(row.name, 'the cast name', 80).trim(); if (!name) throw fail(400, 'Name every cast member.');
    if (names.has(name.toLowerCase())) throw fail(400, `Two cast members are named ${name}. Give each a different name.`); names.add(name.toLowerCase());
    return { id: ownId(row.id, used, 'cast member'), name, description: text(row.description, 'the cast description', 1200),
      ...(row.characterId ? { characterId: identifier(row.characterId, 'character') } : {}),
      references: references(row.references, FILM_LIMITS.castReferences, name, ['view', 'assetId', 'sourceId']), voice: normalizeFilmVoice(row.voice) }; });
}

export function normalizeFilmLocations(rows = []) {
  if (!Array.isArray(rows) || rows.length > FILM_LIMITS.locations) throw fail(400, `A film can have up to ${FILM_LIMITS.locations} locations.`);
  const used = new Set();
  return rows.map(row => { only(row, ['id', 'name', 'description', 'references'], 'A location');
    const name = text(row.name, 'the location name', 120).trim(); if (!name) throw fail(400, 'Name every location.');
    return { id: ownId(row.id, used, 'location'), name, description: text(row.description, 'the location description', 1200),
      references: references(row.references, FILM_LIMITS.locationReferences, name, ['assetId', 'sourceId']) }; });
}

function normalizeLine(value, castIds, label) {
  if (value === undefined || value === null) return null;
  only(value, ['speaker', 'text', 'direction'], `${label} line`);
  const spoken = text(value.text, `${label} line`, FILM_LIMITS.lineCharacters).trim();
  if (!spoken) return null;
  if (value.speaker !== FILM_NARRATOR && !castIds.has(value.speaker)) throw fail(400, `${label}: choose who speaks the line — a cast member's ID or "${FILM_NARRATOR}".`);
  return { speaker: value.speaker, text: spoken, direction: text(value.direction, `${label} line direction`, 300) };
}

// Scenes arrive whole from the editor or the director AI. IDs are kept so
// finished takes stay attached; a missing ID makes a new scene or shot.
export function normalizeFilmScenes(rows = [], { cast = [], locations = [], maxShotSeconds = FILM_LIMITS.maxShotSeconds } = {}) {
  if (!Array.isArray(rows) || rows.length > FILM_LIMITS.scenes) throw fail(400, `A film can have up to ${FILM_LIMITS.scenes} scenes.`);
  const castIds = new Set(cast.map(row => row.id)), locationIds = new Set(locations.map(row => row.id)), sceneIds = new Set(), shotIds = new Set();
  let total = 0;
  const scenes = rows.map((row, sceneIndex) => { const label = `Scene ${sceneIndex + 1}`;
    only(row, ['id', 'title', 'summary', 'locationId', 'time', 'mood', 'wardrobe', 'blocking', 'music', 'shots'], label);
    if (row.locationId !== undefined && row.locationId !== null && !locationIds.has(row.locationId)) throw fail(400, `${label}: choose one of this film's locations.`);
    let music = null;
    if (row.music !== undefined && row.music !== null) { only(row.music, ['assetId', 'volumeDb'], `${label} music`);
      const volumeDb = row.music.volumeDb ?? 0; if (!Number.isFinite(volumeDb) || volumeDb < -30 || volumeDb > 12) throw fail(400, `${label}: choose a music trim between -30 and 12 dB.`);
      music = { assetId: identifier(row.music.assetId, 'music asset'), volumeDb }; }
    const shotRows = row.shots ?? [];
    if (!Array.isArray(shotRows) || shotRows.length > FILM_LIMITS.shotsPerScene) throw fail(400, `${label} can have up to ${FILM_LIMITS.shotsPerScene} shots. Split it into two scenes.`);
    total += shotRows.length; if (total > FILM_LIMITS.shots) throw fail(400, `A film can have up to ${FILM_LIMITS.shots} shots.`);
    const shots = shotRows.map((shot, shotIndex) => { const name = `${label}, shot ${shotIndex + 1}`;
      only(shot, ['id', 'title', 'prompt', 'castIds', 'duration', 'framing', 'movement', 'continuity', 'sound', 'line'], name);
      const members = shot.castIds ?? [];
      if (!Array.isArray(members) || members.length > FILM_LIMITS.shotCast || new Set(members).size !== members.length || members.some(id => !castIds.has(id)))
        throw fail(400, `${name}: choose up to ${FILM_LIMITS.shotCast} different cast members of this film.`);
      const duration = shot.duration ?? FILM_LIMITS.defaultShotSeconds;
      if (!Number.isFinite(duration) || duration < FILM_LIMITS.minShotSeconds || duration > maxShotSeconds) throw fail(400, `${name}: choose a length between ${FILM_LIMITS.minShotSeconds} and ${maxShotSeconds} seconds.`);
      const framing = shot.framing ?? '', movement = shot.movement ?? '', continuity = shot.continuity ?? 'cut', sound = shot.sound ?? 'auto';
      if (!Object.hasOwn(FILM_FRAMINGS, framing)) throw fail(400, `${name}: choose a framing: ${Object.keys(FILM_FRAMINGS).filter(Boolean).join(', ')}.`);
      if (!Object.hasOwn(FILM_MOVEMENTS, movement)) throw fail(400, `${name}: choose a camera movement: ${Object.keys(FILM_MOVEMENTS).filter(Boolean).join(', ')}.`);
      if (!['cut', 'continue', 'return'].includes(continuity)) throw fail(400, `${name}: choose "cut", "continue" or "return" for how it starts.`);
      if (continuity !== 'cut' && shotIndex === 0) throw fail(400, `${name}: the first shot of a scene always starts with a cut.`);
      if (!FILM_SHOT_SOUNDS.includes(sound)) throw fail(400, `${name}: choose a sound: ${FILM_SHOT_SOUNDS.join(', ')}.`);
      return { id: ownId(shot.id, shotIds, 'shot'), title: text(shot.title, `${name} title`, 160), prompt: text(shot.prompt, `${name} description`, 6000),
        castIds: [...members], duration: Math.round(duration * 1000) / 1000, framing, movement, continuity, sound, line: normalizeLine(shot.line, castIds, name) }; });
    return { id: ownId(row.id, sceneIds, 'scene'), title: text(row.title, `${label} title`, 160), summary: text(row.summary, `${label} summary`, 2000),
      locationId: row.locationId ?? null, time: text(row.time, `${label} time of day`, 80), mood: text(row.mood, `${label} mood`, 200),
      wardrobe: text(row.wardrobe, `${label} wardrobe`, 1200), blocking: text(row.blocking, `${label} blocking`, 1200), music, shots }; });
  return scenes;
}

// How one shot is heard. A narrator line is always voice-over; otherwise the
// shot's own choice wins over the film-wide dialogue mode.
export function filmShotSound(work, shot) {
  if (shot.sound === 'silent') return 'silent';
  if (!shot.line) return work.sound.ambience ? 'ambience' : 'silent';
  if (shot.line.speaker === FILM_NARRATOR) return 'narration';
  return shot.sound === 'auto' ? work.sound.dialogue : shot.sound;
}
export const filmVoiceFor = (work, shot) => !shot.line ? null : shot.line.speaker === FILM_NARRATOR || filmShotSound(work, shot) === 'narration' && !work.cast.find(row => row.id === shot.line.speaker)?.voice
  ? work.sound.narrator : work.cast.find(row => row.id === shot.line.speaker)?.voice || null;

export function filmShots(work) {
  const rows = []; let number = 0, start = 0;
  for (const [sceneIndex, scene] of (work.scenes || []).entries()) for (const [shotIndex, shot] of scene.shots.entries()) {
    rows.push({ scene, shot, sceneIndex, shotIndex, number: ++number, label: `${sceneIndex + 1}-${shotIndex + 1}`, start, end: start + shot.duration }); start += shot.duration; }
  return rows;
}
export const filmDuration = work => (work.scenes || []).reduce((sum, scene) => sum + scene.shots.reduce((part, shot) => part + shot.duration, 0), 0);

// The model renders on its own frame lattice; the shot is trimmed back to its
// written length when the film is assembled.
export function filmShotFrames(duration, fps, recipe) {
  const bounds = recipe?.limits?.frames;
  if (!Number.isFinite(fps) || fps <= 0 || !bounds || ![bounds.min, bounds.max, bounds.step].every(Number.isFinite) || bounds.step <= 0) throw fail(409, 'The selected video model does not expose usable frame limits.');
  const offset = bounds.offset ?? 1, wanted = Math.ceil(duration * fps - 1e-7);
  const frames = Math.max(bounds.min, offset + Math.ceil((wanted - offset) / bounds.step - 1e-9) * bounds.step);
  if (frames > bounds.max) throw fail(400, `A ${duration}-second shot is longer than the selected model renders in one take.`);
  return frames;
}

// Scenes stay whole inside one reel (one shared video project). A scene keeps
// its earlier reel whenever the order still allows it, so takes stay attached.
export function packFilmReels(scenes, previous = []) {
  const prior = new Map(previous.flatMap(reel => reel.sceneIds.map(id => [id, reel.id]))), used = new Set(), reels = [];
  let open = null;
  for (const scene of scenes) {
    if (!scene.shots.length) continue;
    const before = prior.get(scene.id), same = open && before === open.id, fresh = !before || used.has(before) && !same;
    if (!(open && (same || fresh) && open.shots + scene.shots.length <= (same ? FILM_LIMITS.reelHardShots : FILM_LIMITS.reelShots))) {
      open = { id: before && !used.has(before) ? before : randomUUID(), sceneIds: [], shots: 0 }; used.add(open.id); reels.push(open); }
    open.sceneIds.push(scene.id); open.shots += scene.shots.length;
  }
  return reels.map(({ id, sceneIds }) => ({ id, sceneIds }));
}

// Which pictures a shot sends to the model, in <Picture N> order: the cast in
// the shot first, then the scene's location.
export function filmShotReferences(work, scene, shot) {
  const members = shot.castIds.map(id => work.cast.find(row => row.id === id)).filter(Boolean);
  const each = members.length <= 1 ? FILM_LIMITS.castReferences : members.length === 2 ? 2 : 1, pictures = [];
  for (const member of members) for (const reference of member.references.slice(0, each)) pictures.push({ kind: 'cast', id: member.id, name: member.name, sourceId: reference.sourceId });
  // A detail shot shows an object, not the place: with the location picture
  // attached it opens on a flash of the whole place. It keeps the picture only
  // when nothing else could be sent.
  const detail = ['insert', 'extreme-close-up'].includes(shot.framing) && pictures.length > 0;
  const location = detail ? null : work.locations.find(row => row.id === scene.locationId);
  for (const reference of (location?.references || []).slice(0, Math.max(0, Math.min(FILM_LIMITS.locationReferences, FILM_LIMITS.references - pictures.length))))
    pictures.push({ kind: 'location', id: location.id, name: location.name, sourceId: reference.sourceId });
  return pictures;
}

// Scene notes are written per person ("Mina: beige coat. Jun: navy sweater.").
// A shot repeats only the notes of the people in it; naming someone who is
// not in the shot makes the model put them there.
export function filmNotesFor(work, shot, notes) {
  const absent = work.cast.filter(member => !shot.castIds.includes(member.id)).map(member => member.name.toLowerCase());
  return String(notes || '').split(/(?<=[.;!?])\s+|\n+/).map(part => part.trim()).filter(part => part && !absent.some(name => part.toLowerCase().startsWith(name + ':') || part.toLowerCase().startsWith(name + ' '))).join(' ');
}
const MASTER_FRAMINGS = new Set(['extreme-wide', 'wide', 'full', 'two-shot']);
// The shot whose final frame shows where everyone is: the nearest earlier wide
// shot of the scene, or its opening shot.
// A tight shot is not shown the state frame: the model starts from that
// picture's wide framing and the close-up never arrives.
const TIGHT_FRAMINGS = new Set(['medium-close', 'close-up', 'extreme-close-up', 'insert', 'pov']);
// Coverage: a closer shot of people is not invented from words. It is derived
// from the scene's master (the nearest earlier wide shot that shows everyone
// in it), so each person keeps their side of the frame, the direction they
// face, their clothes and the background behind them.
const COVERAGE_FRAMINGS = new Set(['medium', 'medium-close', 'close-up', 'over-shoulder']);
export function filmLayoutShot(scene, index) {
  const shot = scene.shots[index]; if (!shot || index <= 0 || shot.continuity !== 'cut' || !shot.castIds.length || !COVERAGE_FRAMINGS.has(shot.framing)) return null;
  for (let at = index - 1; at >= 0; at--) { const master = scene.shots[at];
    if (MASTER_FRAMINGS.has(master.framing) && shot.castIds.every(id => master.castIds.includes(id))) return master; }
  return null;
}
// How large the face should be in the first frame of a closer shot, as a
// share of the frame height.
export const FILM_COVERAGE_FACE = Object.freeze({ medium: 0.15, 'medium-close': 0.24, 'close-up': 0.32, 'over-shoulder': 0.2 });
// The part of the master frame that becomes a closer shot: a box around the
// person's face (center x/y and face height in pixels), sized for the framing
// and kept inside the frame. The person keeps their side of the picture.
export function filmCoverageCrop({ width, height, face, framing }) {
  const share = FILM_COVERAGE_FACE[framing] || 0.24, ch = Math.round(Math.min(height, Math.max(height * 0.16, face.height / share)) / 2) * 2, cw = Math.round(ch * width / height / 2) * 2;
  const lean = (face.x / width - 0.5) * 0.5, x = Math.round(Math.min(width - cw, Math.max(0, face.x - cw * (0.5 + lean)))), y = Math.round(Math.min(height - ch, Math.max(0, face.y - ch * 0.42)));
  return { x, y, width: cw, height: ch };
}
// The instruction for redrawing an enlarged piece of the master as a sharp frame.
export function compileFilmRedrawPrompt(work, scene, shot) {
  const subject = work.cast.find(row => row.id === shot.castIds[0]); if (!subject) return '';
  const wardrobe = filmNotesFor(work, shot, scene.wardrobe), look = subject.description.trim() ? `, ${subject.description.trim().replace(/[.\s]+$/, '')}` : '';
  return [`This picture is a soft enlargement of one part of a film frame. Redraw it as a sharp, detailed, photorealistic film still with exactly the same composition: every person and object stays at the same place and the same size, faces the same direction and keeps the same pose, and the background stays the same, softly out of focus.`,
    `The main person, the one whose face is largest${look}, has exactly the face and hair of the person in the reference image.`,
    wardrobe ? `Clothes: ${sentence(wardrobe)}` : '', `Keep the light and color of this picture. Natural skin, sharp eyes, no text.`].filter(Boolean).join(' ');
}
const KEYFRAME_FRAMING = { medium: 'a medium shot from the waist up', 'medium-close': 'a medium close-up from the chest up', 'close-up': 'a close-up of the head and shoulders', 'over-shoulder': 'an over-the-shoulder shot past the nearer person' };
// The instruction the image editor reads to turn the master's last frame into
// the first frame of a closer shot.
export function compileFilmKeyframePrompt(work, scene, shot) {
  const members = shot.castIds.map(id => work.cast.find(row => row.id === id)).filter(Boolean), subject = members[0]; if (!subject) return '';
  const others = scene.shots.flatMap(item => item.castIds).filter((id, at, all) => all.indexOf(id) === at && !shot.castIds.includes(id)).map(id => work.cast.find(row => row.id === id)?.name).filter(Boolean);
  const wear = name => { const note = filmNotesFor(work, { castIds: [work.cast.find(row => row.name === name)?.id] }, scene.wardrobe).replace(new RegExp(`^${name}\\s*:\\s*`, 'i'), '').replace(/[.\s]+$/, ''); return note ? `the person wearing ${note}` : name; };
  const who = wear(subject.name), look = subject.description.trim() ? ` (${subject.description.trim().replace(/[.\s]+$/, '')})` : '';
  return [`This picture is the wide view of a film scene. Move the camera in, without moving anyone, to ${KEYFRAME_FRAMING[shot.framing] || 'a closer shot'} of ${who}${look}.`,
    `That person stays exactly where they are in this picture: on the same side of the other people and objects, with the same body direction, the same clothes, the same things in their hands and the same background that is behind them in this picture, now larger and softly out of focus.`,
    others.length ? `The camera is so close that ${list(others.map(wear))} ${others.length > 1 ? 'are' : 'is'} outside the frame.` : '',
    `What the new picture shows: ${sentence(shot.prompt)}`,
    `The person has exactly the face and hair of the person in the reference image. Keep the light and color of this picture. Photorealistic film still, shallow depth of field, no text.`].filter(Boolean).join(' ');
}
export function filmStateShot(scene, index, { any = false } = {}) {
  if (index <= 0 || !any && TIGHT_FRAMINGS.has(scene.shots[index].framing)) return null;
  for (let at = index - 1; at >= 0; at--) if (MASTER_FRAMINGS.has(scene.shots[at].framing) && scene.shots[at].castIds.length) return scene.shots[at];
  return scene.shots[0];
}
// Without this the model often opens on a wide view of the set and then cuts in.
const FILM_ONE_TAKE = 'One continuous take: this one camera view runs from the very first frame to the last, with no cut to another view and no opening view of the whole place.';
const sentence = value => { const trimmed = value.trim(); return !trimmed ? '' : /[.!?。！？"”]$/u.test(trimmed) ? trimmed : trimmed + '.'; };
const list = names => names.length <= 1 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1);

// The whole direction the video model reads for one shot. Everything the model
// must keep constant across the film is repeated here, because each shot is
// generated on its own and remembers nothing.
export function compileFilmShotPrompt(work, scene, shot, { pictures = filmShotReferences(work, scene, shot), sound = filmShotSound(work, shot), layout = false } = {}) {
  const parts = [sentence(work.story.style.trim() || FILM_DEFAULT_STYLE)];
  const numbered = pictures.map((picture, index) => ({ ...picture, tag: `<Picture ${index + 1}>` }));
  for (const member of shot.castIds.map(id => work.cast.find(row => row.id === id)).filter(Boolean)) {
    const tags = numbered.filter(picture => picture.kind === 'cast' && picture.id === member.id).map(picture => picture.tag);
    const look = member.description.trim() ? ` — ${member.description.trim().replace(/[.\s]+$/, '')}` : '';
    parts.push(tags.length ? `${list(tags)} ${tags.length > 1 ? 'show' : 'shows'} ${member.name}${look}. Keep exactly this face, hair and build.` : `${member.name}${look}.`);
  }
  const location = work.locations.find(row => row.id === scene.locationId), places = numbered.filter(picture => picture.kind === 'location').map(picture => picture.tag);
  // A close view names its place only as a blurred background: a full
  // description of the set makes the model open on a view of the whole set.
  const tight = TIGHT_FRAMINGS.has(shot.framing), detail = shot.framing === 'insert';
  if (location && tight) parts.push(`${places.length ? `${list(places)} ${places.length > 1 ? 'show' : 'shows'} the place this happens in, ${location.name}. ` : ''}Only a small, softly blurred part of ${location.name} is seen behind the subject; the place itself is never shown.`);
  else if (location) parts.push(`${places.length ? `${list(places)} ${places.length > 1 ? 'show' : 'shows'} the location, ${location.name}. Keep its layout, materials, colors and light. ` : `Location: ${location.name}. `}${sentence(location.description)}`.trim());
  const wardrobe = filmNotesFor(work, shot, scene.wardrobe), blocking = filmNotesFor(work, shot, scene.blocking || '');
  const setting = [scene.time.trim() && `Time: ${scene.time.trim()}`, scene.mood.trim() && `Mood: ${scene.mood.trim()}`, wardrobe && `Wardrobe: ${wardrobe}`].filter(Boolean);
  if (setting.length) parts.push(sentence(setting.join('. ')));
  if (blocking && !detail) parts.push(sentence(tight ? `Where they are, for posture and eyeline only (the rest of the place stays out of frame): ${blocking}` : `Positions in this scene: ${blocking}`));
  const people = shot.castIds.map(id => work.cast.find(row => row.id === id)?.name).filter(Boolean);
  // A detail shot shows hands and objects, never a face or a whole figure.
  if (shot.framing === 'insert' && people.length) parts.push(`This is a detail shot: only the hands of ${list(people)} and the object fill the whole frame, seen from very close. No face, no whole body and no other person is visible anywhere, not in the background.`);
  else if (layout && people.length === 1) parts.push(`${people[0]} is the subject of this shot. Anyone else already visible in the first frame stays where they are, still and silent, and nobody new comes into the frame.`);
  else if (people.length === 1) parts.push(`Exactly one person is in the frame: ${people[0]}. No other person is visible anywhere, not partly, not blurred in the background.`);
  // A single in a scene with other people: the frame must be too tight to show
  // the place next to this person, or the others would seem to have vanished.
  if (!layout && tight && !detail && people.length === 1 && scene.shots.some(other => other.castIds.some(id => !shot.castIds.includes(id)))) parts.push(`${people[0]}'s head and shoulders fill the frame edge to edge. The space or seat beside ${people[0]} is outside the frame, so it cannot be seen whether anyone is there.`);
  else if (people.length > 1) parts.push(`Exactly ${people.length} people are in the frame: ${list(people)}. No other person is visible anywhere.`);
  if (shot.continuity === 'continue') parts.push('This shot continues from the final frame of the previous shot without a break: the same people, wardrobe, positions, props and light carry on.');
  if (shot.continuity === 'return') parts.push('This shot opens on the exact final frame of the scene\'s earlier wide shot: the same camera position, people, places on the set, props and light. Nobody has moved from where that frame shows them.');
  const camera = [FILM_FRAMINGS[shot.framing], FILM_MOVEMENTS[shot.movement]].filter(Boolean).join(', ');
  // layout: the shot starts on a prepared first frame taken from the scene's master.
  if (layout) parts.push('The shot starts on the given first frame and stays in that framing: everyone keeps the place, the side of the frame and the direction that frame shows, and the background does not change.');
  parts.push([camera && sentence(camera), sentence(shot.prompt), shot.continuity === 'cut' ? FILM_ONE_TAKE : ''].filter(Boolean).join(' '));
  const speaker = shot.line && shot.line.speaker !== FILM_NARRATOR ? work.cast.find(row => row.id === shot.line.speaker) : null;
  const spoken = shot.line ? `<d>[${work.story.language}] ${shot.line.text}</d>` : '', manner = shot.line?.direction.trim() ? ` (${shot.line.direction.trim()})` : '';
  if (speaker && sound === 'voice') parts.push(`${speaker.name} speaks this line${manner}, lips and jaw matching every syllable of the fixed soundtrack: ${spoken} ${shot.castIds.length > 1 ? 'Everyone else listens with a closed mouth.' : 'No one else speaks.'}`);
  else if (speaker && sound === 'native') parts.push(`${speaker.name} says${manner}: ${spoken} Only ${speaker.name} speaks. ${FILM_AMBIENCE}`);
  else parts.push(`No one speaks; mouths stay closed.${sound === 'ambience' || sound === 'narration' && work.sound.ambience ? ' ' + FILM_AMBIENCE + ' No voices.' : ''}`);
  return parts.filter(Boolean).join('\n');
}

// Everything that decides one shot's picture. A finished take stays current
// only while this stays the same.
export function filmShotFingerprint(work, scene, shot) {
  return filmDigest({ prompt: compileFilmShotPrompt(work, scene, shot), pictures: filmShotReferences(work, scene, shot).map(row => row.sourceId), duration: shot.duration,
    continuity: shot.continuity, sound: filmShotSound(work, shot), line: shot.line && filmShotSound(work, shot) === 'voice' ? { text: shot.line.text, direction: shot.line.direction, voice: filmVoiceFor(work, shot) } : null });
}

// A short, complete view of the film for the director AI and for lists.
export function filmOutline(work) {
  const rows = filmShots(work);
  return { name: work.name, duration: Number(filmDuration(work).toFixed(2)), story: clone(work.story), sound: { dialogue: work.sound.dialogue, ambience: work.sound.ambience },
    cast: work.cast.map(row => ({ id: row.id, name: row.name, description: row.description, pictures: row.references.length, voice: row.voice ? row.voice.voice || row.voice.modelId || 'set' : null })),
    locations: work.locations.map(row => ({ id: row.id, name: row.name, description: row.description, pictures: row.references.length })),
    scenes: work.scenes.map((scene, index) => ({ id: scene.id, number: index + 1, title: scene.title, summary: scene.summary, locationId: scene.locationId, time: scene.time, mood: scene.mood, wardrobe: scene.wardrobe,
      music: scene.music ? scene.music.assetId : null, shots: scene.shots.map(shot => { const row = rows.find(item => item.shot.id === shot.id);
        return { id: shot.id, number: row.label, title: shot.title, start: Number(row.start.toFixed(2)), duration: shot.duration, castIds: shot.castIds, framing: shot.framing, movement: shot.movement,
          continuity: shot.continuity, sound: filmShotSound(work, shot), line: shot.line ? clone(shot.line) : null, prompt: shot.prompt }; }) })) };
}
