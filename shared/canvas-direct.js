// Cards a person makes by hand on a canvas: what can be wired into them and what for, the models that make them, and what can be
// asked to be minded. Each of those is a sentence added to the card's words only while it is ticked, and the card shows the whole
// of what is sent. The screen and the server both read it from here.
import { needsEnglish, spoken } from './spoken-lines.js';

/** What a card is here: a sound is a song, a voice or a sound effect, and a video may be several joined. */
export const kindOf = card => card.kind === 'audio' ? ({ music: 'song', sound: 'sound' })[card.mode] || 'voice' : card.kind === 'video' && card.mode === 'join' ? 'join' : card.kind === 'character' ? 'person' : card.kind;
/** What goes into each kind of card, and what it can be for there; the first that is free is taken. */
export const DIRECT_ROLES = Object.freeze({
  image: { image: ['base', 'ref'], video: ['base', 'ref'], person: ['person'] },
  video: { image: ['start', 'end', 'ref'], person: ['person'], video: ['from', 'motion', 'swap', 'speech'], song: ['song'], voice: ['speech'] },
  voice: { person: ['voice'], voice: ['voice'] },
  join: { video: ['clip'], song: ['song'], sound: ['bed'], voice: ['bed'] },
});
/** Only one wire of a card can be this; a video begins either on a picture or where another video ends. */
const PLACE = { base: 'base', start: 'start', from: 'start', end: 'end', motion: 'motion', swap: 'swap', song: 'song', voice: 'voice' };
// (Videos joined into one are a video to every other card.)
export const rolesFor = (from, to) => DIRECT_ROLES[kindOf(to)]?.[kindOf(from) === 'join' ? 'video' : kindOf(from)] || [];
/** What a wire is for: as asked, or by what is wired. null: it cannot go in. */
export function wireRole(wire, from, to, wires) {
  const roles = rolesFor(from, to), taken = new Set(wires.filter(other => other.id !== wire.id && other.to === to.id).map(other => PLACE[other.role]).filter(place => place && !(place === 'song' && kindOf(to) === 'join')));
  const free = role => !PLACE[role] || !taken.has(PLACE[role]);
  // (Beside a person, or something else a video takes from, a picture is taken from too — their clothes, the place — until it is said to be where the video begins.)
  const beside = kindOf(to) === 'video' && roles.includes('ref') && wires.some(other => other.id !== wire.id && other.to === to.id && ['person', 'ref'].includes(other.role));
  return roles.includes(wire.role) && free(wire.role) ? wire.role : beside ? 'ref' : roles.find(free) || null;
}
/** Another use for a wire; the one that had it takes this one's, or the next that is free. */
export function changeRole(wires, wire, role, cardOf) {
  const was = wire.role, other = PLACE[role] && wires.find(row => row !== wire && row.to === wire.to && PLACE[row.role] === PLACE[role]); wire.role = role;
  if (other) { other.role = was; other.role = wireRole(other, cardOf(other.from), cardOf(other.to), wires) || was; }
}
/** Which moment of a video goes in, and which part of it is looked at: `at` a frame (none: the last one used), `box` [left, top, width,
 * height] in parts of the picture (none: all of it). null: neither is said. */
export function cleanView(view) {
  if (!view || typeof view !== 'object') return null;
  const at = Number.isSafeInteger(view.at) && view.at >= 0 ? view.at : undefined, near = value => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000, box = Array.isArray(view.box) && view.box.length === 4 && view.box.every(Number.isFinite) ? view.box.map(near) : null;
  if (box) { for (const side of [2, 3]) box[side] = Math.max(LEAST_VIEW, box[side]); for (const side of [0, 1]) box[side] = near(Math.min(box[side], 1 - box[side + 2])); }
  const part = box && (box[2] < .995 || box[3] < .995) ? box : null;
  return at === undefined && !part ? null : { ...(at === undefined ? {} : { at }), ...(part ? { box: part } : {}) };
}
/** The smallest part of a picture that can be come closer to: less than this is too few pixels to draw it sharp from. */
export const LEAST_VIEW = .25;
/** What a wire hands on, by name: another take, or another stretch or moment of it, is something else. */
export const inputKey = (role, key, use, view) => view ? `${key}@${view.at ?? 'end' + (use ? use[1] : '')}${view.box ? ':' + view.box.join(',') : ''}` : use && ['from', 'base', 'motion', 'swap', 'ref', 'speech'].includes(role) ? `${key}@${['from', 'base'].includes(role) ? use[1] : use.join('-')}` : key;

// --- models --------------------------------------------------------------------------------------------------------------
/** What a model that changes pictures takes besides the pictures: its steps, a painted part, a size and LoRAs of its own. */
export const EDITORS = Object.freeze({
  'flux3-reference-edit': { steps: 16, paint: true, size: true, loras: true },
  'ideogram-reference-edit': { steps: 12, paint: true, size: true },
  'reference-edit': { steps: 20, paint: true },
  'moss-reference-edit': { steps: 30, whole: true },
});
/** What changes a picture where no model is chosen: it leaves alone what it is not told to change. REDRAWER draws the
 * whole anew, and takes LoRAs. */
export const EDITOR = 'ideogram-reference-edit', REDRAWER = 'flux3-reference-edit', MOST_PICTURES = 4;
export const engineOf = (settings = {}) => settings.editEngine || (settings.loras?.length ? REDRAWER : EDITOR);

/** What makes a video, by what it takes; the first that can is taken, so the quick one (8 steps) goes before MiniMax H3 (20), which
 * is left what only it does: words alone, and a last picture. `follow`: as long as the video put in, with its sound. */
export const VIDEO_MAKERS = Object.freeze({
  'scail-2': { takes: ['start', 'person', 'motion'], needs: ['motion', 'start|person'], most: { pictures: 1 }, follow: true, seconds: [3.4, 30] },
  'fasth3-omni': { takes: ['start', 'from', 'person', 'ref', 'song', 'speech', 'motion'], needs: ['start|from|person|ref|motion'], most: { pictures: 9, sounds: 3, all: 12 } },
  'minimax-h3': { takes: ['start', 'from', 'end', 'song'] },
  'h3-swap': { takes: ['swap', 'person', 'ref', 'start'], needs: ['swap', 'person|ref|start'], most: { pictures: 1 }, follow: true, seconds: [2, 60] },
});
/** A song a video is made on goes in as long as this at most, in seconds. */
export const SONG_STRETCH = 15.1;
const VISUAL = ['base', 'start', 'from', 'end', 'person', 'ref'];
/** Why a model cannot make a video of what is wired in: { why: 'refuses' | 'needs' | 'many', … }, or null. */
export function makerTrouble(id, roles) {
  const maker = VIDEO_MAKERS[id], refused = [...new Set(roles.filter(role => !maker.takes.includes(role)))];
  if (refused.length) return { why: 'refuses', roles: refused };
  const missing = roles.length || maker.follow || id === 'fasth3-omni' ? (maker.needs || []).filter(any => !any.split('|').some(role => roles.includes(role))) : [];
  if (missing.length) return { why: 'needs', roles: missing.map(any => any.split('|')[0]) };
  if (roles.includes('end') && !roles.some(role => PLACE[role] === 'start')) return { why: 'needs', roles: ['start'] };
  const count = list => roles.filter(role => list.includes(role)).length, { pictures = 99, sounds = 99, all = 99 } = maker.most || {};
  return count(VISUAL) > pictures || count(['speech']) > sounds || roles.length > all ? { why: 'many', n: Math.min(pictures, all) } : null;
}
/** The model for what is wired in, among those allowed. */
export const fittingMaker = (roles, allowed = Object.keys(VIDEO_MAKERS)) => Object.keys(VIDEO_MAKERS).find(id => allowed.includes(id) && !makerTrouble(id, roles)) || '';

const EDGE = 32, SIDES = [256, 1344], MOST_PIXELS = 1032192;
/** A size the video models take: this shape, about this long on its long side. */
export function videoSize([w, h], long = SIDES[1]) {
  const fit = Math.min(Math.max(long, SIDES[0]), SIDES[1]) / Math.max(w, h), over = Math.min(1, Math.sqrt(MOST_PIXELS / (w * h * fit * fit))), side = value => Math.min(SIDES[1], Math.max(SIDES[0], (over < 1 ? Math.floor : Math.round)(value * fit * over / EDGE + 1e-6) * EDGE));
  const size = [side(w), side(h)]; if (size[0] * size[1] > MOST_PIXELS) size[size[0] > size[1] ? 0 : 1] -= EDGE;
  return size;
}
/** A length the model makes, nearest to the one asked for: its frames and seconds. */
export function videoLength(seconds, { min, max, step, offset = 1 }, fps = 24) {
  const least = offset + Math.ceil((min - offset) / step) * step, frames = Math.min(offset + Math.floor((max - offset) / step) * step, Math.max(least, offset + Math.round((seconds * fps - offset) / step) * step));
  return { frames, seconds: Math.round(frames / fps * 100) / 100 };
}

// --- words ---------------------------------------------------------------------------------------------------------------
const opens = has => has('start') || has('from');
/** Said with the words for a painted part. The editor is handed the part with a little around it, and drew that view anew without this. */
export const MEND_KEEP = 'Only that changes. Everything else in the picture stays exactly where it is and as it is: the same camera, framing and size, the same objects, edges, background and light.';
// (Two cuts of one film put a different maker's mark on the same plain shirt. "No logo" drew one clearer still, so the word is not
// said. What keeps the marks away is each garment named for what it is: see wornIn, and the clothes in canvas-direct-english.mjs.)
const NO_LOGO = 'Clothes and shoes are plain, smooth, unprinted fabric wherever no pattern is named for them.';
/** What the clothes in a picture made with the clothes card are, in the words it was made with; nothing for any other picture. */
export const wornIn = prompt => /^\s*(.+?),? alone, laid out flat/s.exec(prompt || '')?.[1].trim() || '';
/** `on`: ticked when a card is new. `when`: offered only for what goes in (`has` a role), what is written (`lines`), what makes it. */
export const CARE = Object.freeze({
  image: [
    { id: 'skin', on: true, say: 'Every person has clean, clear, smooth skin: no blemishes, blotches, grime or stains.' },
    { id: 'matte', say: 'Skin is matte, with no oily shine.' },
    { id: 'kept', on: true, when: ({ count }) => count > 0, say: 'Keep the picture as clean and sharp as the picture being changed: the same colours, contrast and light, with no specks, grain or noise.' },
    { id: 'nologo', say: NO_LOGO },
    { id: 'behind', when: ({ count }) => count > 0, say: 'A person behind a counter or table stands behind it: its near edge passes in front of their body, and no part of the body goes into or through it.' },
  ],
  video: [
    { id: 'carry', on: true, when: ({ has, follow }) => opens(has) && !follow, say: 'The video carries its first picture on in one continuous take, without a cut: the same framing to begin with, the same people, clothes, place and light.' },
    { id: 'near', when: ({ has, follow }) => opens(has) && !follow, say: 'The framing of the first picture is held: the faces stay at least as large in the frame as they are there, and the camera does not move back.' },
    { id: 'sung', on: true, when: ({ has }) => has('song'), say: 'The soundtrack of this video is fixed: it is the real song. Whoever sings in this video sings exactly this vocal — lips, jaw and breath follow it from the first frame to the last; nobody speaks. No other sound is added.' },
    { id: 'only', on: true, when: ({ lines, has, follow }) => lines > 0 && !has('song') && !follow, say: 'Only the lines given are spoken, once and exactly as written; before, between and after them nobody speaks, and everyone else stays silent with a closed mouth. No music.' },
    // (No sentence of its own: the voice kept with the person goes in as a sound, and PART says what it is for.)
    { id: 'voice', on: true, when: ({ lines, voices, has, follow }) => lines > 0 && voices > 0 && !has('speech') && !follow, say: '' },
    { id: 'quiet', when: ({ lines, has, follow }) => !lines && !has('song') && !follow, say: 'Nobody in this video speaks or sings; every mouth stays closed and still from the first frame to the last.' },
    { id: 'nomusic', on: true, when: ({ lines, has, follow }) => !lines && !has('song') && !follow, say: 'No music of any kind: only the sounds of the place and of what happens in it.' },
    { id: 'nologo', on: true, when: ({ follow }) => !follow, say: NO_LOGO },
    { id: 'nocap', on: true, when: ({ follow }) => !follow, say: 'No captions, subtitles or on-screen text.' },
  ],
  // (Not sentences: what is done to the cuts when they are made into one film.)
  join: [{ id: 'even', on: true }, { id: 'tone', on: true }, { id: 'first', on: true }, { id: 'duck', on: true }, { id: 'tight' }].map(row => ({ ...row, say: '' })),
});
/** What can be asked to be minded for a card as it is now.
 * @param {string} kind @param {{ roles?: string[], lines?: number, voices?: number, maker?: string }} [now] */
export const careFor = (kind, { roles = [], lines = 0, voices = 0, maker = '' } = {}) => (CARE[kind] || []).filter(row => !row.when || row.when({ count: roles.length, has: role => roles.includes(role), lines, voices, follow: Boolean(VIDEO_MAKERS[maker]?.follow) }));
export const startingCare = kind => (CARE[kind] || []).filter(row => row.on).map(row => row.id);

/** What something put in is for, said to the model by its number. */
const PART = {
  image: {
    base: n => `Picture ${n} is the picture to change.`,
    ref: (n, name) => `Picture ${n} shows ${name || 'something to take from'}.`,
    person: (n, name) => `Picture ${n} shows the face of ${name || 'the person'}.`,
    body: (n, name) => `Picture ${n} shows the build of ${name || 'the same person'}: only the shape of the body. ${name || 'The person'} is dressed, in what the other pictures and the words give.`,
  },
  video: {
    start: n => `The video begins on <Image ${n}> and continues from it.`,
    from: n => `The video begins on <Image ${n}> and continues from it.`,
    ref: (n, name, _who, worn) => `<Image ${n}> shows ${name || 'something seen in the video'}${worn ? ` (${worn})` : ''}: it looks exactly as it does there.`,
    person: (n, name) => `<Image ${n}> shows the face of ${name || 'the person'}: keep this face and hair.`,
    body: (n, name) => `<Image ${n}> shows the build of ${name || 'the same person'}: only the shape of the body. ${name || 'The person'} is dressed, in what the other pictures and the words give.`,
    motion: n => `The movement follows <Video ${n}>: only how the body moves is taken from it, not who is in it or where.`,
    speech: (n, name, who) => `<Audio ${n}> is the voice-timbre reference for ${name || 'the person who speaks'} (S${who || 1}). Only the voice timbre is referenced; no words of the reference audio are repeated.`,
  },
};
const COUNTED = { motion: 'video', speech: 'sound' };
// (The editor reads a name only in Latin letters; one written otherwise goes along when the words are put into English anyway.)
const latin = name => /^[A-Za-z][A-Za-z0-9 .'-]{0,60}$/.test(name || '') ? name : '';

/** The words a card sends, whole: what was written, what goes in, and what was ticked. A part said by nothing (a first picture handed
 * to a model that takes it as such) is left out by the caller.
 * @param {{ kind: string, text?: string, care?: string[], own?: string[], parts?: { as: string, name?: string, who?: number, worn?: string }[], roles?: string[], voices?: number, maker?: string, people?: string[] }} card */
export function wordsSent({ kind, text = '', care = [], own = [], parts = [], roles = parts.map(part => part.as), voices = 0, maker = '', people = [] }) {
  const video = kind === 'video', said = video ? spoken(text.trim(), people) : { text: text.trim(), lines: [] };
  const ticked = careFor(kind, { roles, lines: said.lines.length, voices, maker }).filter(row => care.includes(row.id)).map(row => row.say), count = { image: 0, video: 0, sound: 0 };
  const named = name => video ? name : latin(name) || (needsEnglish(text) ? name : '');
  const told = parts.map(part => PART[kind][part.as](++count[COUNTED[part.as] || 'image'], named(part.name || ''), part.who, care.includes('nologo') ? part.worn : ''));
  return [said.text, video || parts.length > 1 ? told.join(' ') : '', [...ticked, ...own.map(line => line.trim())].filter(Boolean).join(' ')].filter(Boolean).join('\n\n');
}
/** The take a larger one was made from, as long as it is kept among the takes of its card. */
export const beforeLarger = (takes = [], take) => { while (take?.larger && take.did === 'enlarge') { const { of } = take; take = takes.find(row => row.id === of); } return take; };
