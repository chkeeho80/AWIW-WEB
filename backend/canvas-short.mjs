// A short on a canvas of cards made by hand (shared/canvas-short.js): an AI offers three stories, cuts the chosen one up and, once the person has it as they want
// it, the English direction on its cards; the canvas lays the cards, makes them one after another and joins the film. It stops
// only where the person chooses: a story, a face, a place.
import { choicesOf, choosingStory, CUT, cleanPlan, cleanStories, cutTitle, cutWords, isSong, MATERIAL_SHAPES, materialWords, nextOfShort, planSeconds, SHORT_LENGTHS, shortCards, shortProgress, shortSpots, STORIES, usedMaterials } from '../shared/canvas-short.js';
import { cutFrames, fitCuts, settled, songSpan, timed } from '../shared/canvas-mv.js';
import { cleanSongs, cutsOnSong, planOnSong, sameSong, songCards, songOps, songPlanPrompt, SHORTEST, SONGS, songsPrompt, songWordRules } from './canvas-mv.mjs';
import { chosenTake } from './canvas-direct.mjs';
import { spoken } from '../shared/spoken-lines.js';
import { kindOf, wornIn } from '../shared/canvas-direct.js';
import { canvasRecipe } from '../shared/canvas-recipes.js';

const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value), short = (value, most) => typeof value === 'string' ? value.trim().slice(0, most) : '';
/** The JSON object in an answer; null when there is none. */
function readJson(raw) { const text = String(raw || ''), start = text.indexOf('{'), end = text.lastIndexOf('}'); if (start < 0 || end <= start) return null; try { const value = JSON.parse(text.slice(start, end + 1)); return plain(value) ? value : null; } catch { return null; } }
const PROVIDERS = ['claude', 'codex', 'grok', 'gemini'];
const FPS = 24;

// --- the stories ------------------------------------------------------------------------------------------------------------
/** Three stories to choose from; `now`: those there are, one of which the person wants otherwise; `seen`: those they did not want. */
export const storiesPrompt = ({ text, asked, now, seen = [], limit, brought = [], characters = [] }) => [
  `You think up stories for a short upright film of about ${limit} seconds: some ${Math.round(limit / 5.5)} to ${Math.round(limit / 4)} cuts, one thing happening in each. The person who asked for it chooses one of ${STORIES} and only then is it cut up; so you write only the bare story: no cuts, no camera, no details of places or clothes.`,
  `Reply with ONE JSON object and nothing else, no code fence: {"say":"…","stories":[{"title":"…","story":"…","end":"…"}]} — ${STORIES} of them. "say": one short plain sentence to the person. "title": two to five words. "story": how it begins and what turns it, two short sentences, together at most 80 letters (in English 150), readable in a breath; what the request already says is not said again, only what is new in this story. "end": the last thing one sees or hears, one short sentence of at most 45 letters (in English 80). Everything in the language of the request, in plain everyday words.`,
  `The ${STORIES} are different films, told apart at a glance: another person who matters, another turn, another feeling at the end (one may be warm, one funny or strange, one may ache) — never one story with several endings. What the request asks for is in all of them; when it tells a whole story with its end, the first is just that.
Each is understood by someone who sees it without a word of explanation. Each really ends: what the beginning opened is answered by something people DO, and one would not ask "and then?".
What matters is seen or said, not read: long handwriting cannot be read on the screen.`,
  brought.length ? `The person has put these on the canvas for it; they are in every story: ${JSON.stringify(brought)}` : '',
  characters.length ? `(Characters the person keeps, only to be named if the request names them: ${characters.map(row => row.name).join(', ')}.)` : '',
  seen.length ? `The person has seen these and wants others, plainly different from them too (source data): ${JSON.stringify(seen)}` : '',
  now ? `The stories as they stand (source data): ${JSON.stringify(now)}\nThe person says about them: ${text}\nChange only the story or stories they mean, as they say; the others stay word for word. Answer with all of them in their order.` : '',
  `The person's request: ${now ? asked : text}`,
].filter(Boolean).join('\n\n');

// --- the plan ---------------------------------------------------------------------------------------------------------------
const PLAN_RULES = [
  'One cut shows ONE thing happening, seen at a glance and over within its seconds. Write "what" as what the viewer sees — who, where, what they do, their face — in one or two short plain sentences. No camera terms, no feelings that cannot be seen, no crossing of distances.',
  'The first cut makes one want to go on watching; something changes on the way; the last cut answers the first. Do not lay the best moment and then hurry the end.',
  'The viewer knows only what is seen and said in the cuts: the story in your head, "story" and "tell" are not on the screen. Whatever a turn or the end hangs on — who someone is to this person, why a thing matters to them, why now — has been seen or heard before it, in something understood at once or in a few words they would really say. A line answers what the viewer saw or heard.',
  'Things live in the real world: what was washed, soaked, burnt or left behind looks like it, and is still where it was put. When the request itself asks for what cannot be, keep what it is after, find the way it can be, and say so in "say".',
  'The viewer always knows where everyone is. Who goes from one place to another is seen leaving or arriving — out of that door — and then goes away from it; say which way.',
  'Nobody is small in the distance: the models draw far faces badly. Whoever is seen is near, or as large as the frame is high; a wide view is of the place without anyone.',
  'Vary what is seen: a person near (their face readable), hands or a thing near, the place without anyone. Two cuts in a row are not seen the same way. At most two people in a cut, and near each other.',
  `Seconds: ${CUT.least} to ${CUT.most}, mostly 3 to 7. A cut with a line lasts as long as the line takes to say (Korean: about five syllables a second) and one and a half seconds more. A cut without a line rarely needs more than 5.`,
  'Lines are few and short, the way that person would really say it at that moment; never a line that tells what is seen anyway. Many cuts have none.',
  'What the video models do well: looking up, turning the head, smiling, holding back tears, sitting down, drinking, taking or putting down one thing, a few steps, rain, steam, wind, speaking. What they do badly, so tell it another way: fine work with fingers and tools, a door swinging open, crowds, fights, reading text.',
  'Materials are what the cuts are made of, each made as one picture and used in every cut it is seen in: "person" (tell: age, face, hair, bearing — never clothes), "clothes" (what one person wears, whole: every person who is seen wears one; other clothes only when the time or the place of the story changes), "place" (tell: what stands there, its light; one for each place, also when it is seen at another hour), "thing" (only a thing the story turns on). Names are one to three words.',
  'In "uses" of a cut stand the ids of everything seen in it: the place, each person, and what each of them wears.',
];
const planShape = '{"say":"…","title":"…","story":"…","materials":[{"id":"man","kind":"person | clothes | place | thing","name":"…","tell":"…"}],"cuts":[{"id":"c1","what":"…","line":"…","who":"id of the person who says it","seconds":4,"uses":["man","coat","street"]}]}';

export function planPrompt({ text, chosen, plan, off, limit, brought = [], characters = [] }) {
  return [
    `You are the writer and director of a short upright film (9:16) of about ${limit} seconds. The person who asked for it looks at your cuts, changes them by hand, and then has them made: every cut becomes one video. You write only the plan.`,
    `Reply with ONE JSON object and nothing else, no code fence: ${planShape}\n"say": one short plain sentence to the person. "story": the story in one or two sentences. "line": the words spoken, without quotes, or "". Everything is written in the language of the request.`,
    `How a short is cut:\n- ${PLAN_RULES.join('\n- ')}\n- All cuts together last about ${limit} seconds, never more than ${Math.round(limit * 1.1)}: some ${Math.round(limit / 5.5)} to ${Math.round(limit / 4)} cuts.`,
    brought.length ? `The person has put these on the canvas for it. Use each where it belongs, as a material with its "card" (tell stays as it is given or empty): ${JSON.stringify(brought)}` : '',
    characters.length ? `(Characters the person keeps, only to be named if the request names them: ${characters.map(row => row.name).join(', ')}.)` : '',
    off ? `The plan you wrote for this request (source data): ${JSON.stringify(plan)}\nSomeone who knew nothing of the story read only its cuts, and stumbled here (source data): ${JSON.stringify(off)}\nPut this right in what is seen and said, in the simplest way that holds for all of it together: a cut changed, a cut in place of another, a line. Better a simpler story that is understood than more explaining; the length stays. What was fine stays as it is, with its id. Answer with the WHOLE plan.` : plan ? `The plan as it stands now (source data): ${JSON.stringify(plan)}\nThe person asks for a change. Change only what is asked and what follows from it; every other cut and material stays word for word, with its id. Answer with the WHOLE plan. The person may have written parts of it themselves: those are theirs.` : '',
    chosen ? `Of several stories the person chose this one (source data): ${JSON.stringify(chosen)}\nThe cuts tell this story, and the last of them is its end, seen whole and given its time. "title" stays as it is.` : '',
    `The person's request: ${text}`,
  ].filter(Boolean).join('\n\n');
}

/** A plan read by someone who knows nothing of it: what is on the screen, and not what its writer meant. */
export const readerPrompt = ({ materials, cuts }) => { const name = id => materials.find(row => row.id === id)?.name; return [
  'You see a short film for the first time and know nothing about it but what is on the screen: these cuts, in this order, and the words said in them. You are the viewer who laughs out loud at what makes no sense.',
  `How the things in it look (source data): ${JSON.stringify(materials.map(row => ({ name: row.name, looks: row.tell })))}`,
  `The cuts (source data): ${JSON.stringify(cuts.map((cut, at) => ({ cut: at + 1, seen: cut.what, ...(cut.line ? { said: cut.line, by: name(cut.who) } : {}), sees: cut.uses.map(name) })))}`,
  `Go through the cuts in order and write for each:
- "why": what the person does or says here, and which earlier cut SHOWS or SAYS the reason. A guess is not a reason: when you can only suppose it (who is on the phone? why now? why does this thing matter to them?), write "unknown: …".
- "things": what must have happened to each thing before this moment by ordinary knowledge of the world (washed, soaked, burnt, left behind, still closed), and whether it can then look and be used as it is here; and whether what was put somewhere earlier is still there.
- "place": where each person was at the end of the cut before, how they got here, and which way they go now, seen from the place they left. When the cut does not say it and it could be shown wrongly (coming from elsewhere instead of out of the door just left), write "unsaid: …".`,
  'Then "off": what the film has to put right. Every "unknown" on which the story turns, everything that cannot be, every "unsaid" that could be shown wrongly. Not taste, not small open questions that a viewer enjoys.',
  'Reply with ONE JSON object and nothing else: {"cuts":[{"cut":1,"why":"…","things":"…","place":"…"}],"off":[{"cut":1,"why":"one plain sentence"}]} — few words each, in the language of the cuts.',
].join('\n\n'); };

/** What the person put on the canvas for the film, and pictures of it for the AI to see. */
async function broughtTo(entry, board, kinds, { shown, readPicture }) {
  const held = board.nodes.filter(card => card.characterId || card.assetId || card.fileId).slice(0, 8), brought = held.map(card => ({ card: card.id, kind: kindOf(card), name: card.title || '' })).filter(row => kinds.includes(row.kind));
  const pictures = (await Promise.all(held.filter(card => brought.some(row => row.card === card.id && row.kind !== 'video')).slice(0, 6).map(async card => { const picture = await shown(await Promise.resolve().then(() => readPicture(board, card)).catch(() => null), entry); return picture && { label: card.id, ...picture }; }))).filter(Boolean);
  entry.saw = pictures.length; brought.forEach(row => { const at = pictures.findIndex(picture => picture.label === row.card); if (at >= 0) row.shownAs = `Image ${at + 1}`; });
  return { brought, pictures };
}
/** The same for a video cut to a song: the songs to choose from, or the cuts on the chosen one. */
async function writeSongPlan(entry, { owned, update, consult, shown, readPicture, songsWritten }) {
  const board = owned(entry.boardId), now = board.short, by = { provider: entry.provider, model: entry.model, reasoning: entry.reasoning }, { brought, pictures } = await broughtTo(entry, board, ['image', 'person', 'video'], { shown, readPicture });
  brought.forEach(row => { if (row.kind === 'video') row.kind = 'dance'; });
  if (!now?.song) {
    const { songs, asked = entry.text, seen = [] } = now || {}, bare = (songs || []).map(({ card, ...song }) => song), past = entry.others ? [...seen, ...bare.map(({ title, about, style }) => ({ title, about, style }))].slice(-12) : seen;
    const prompt = songsPrompt({ text: entry.others ? asked : entry.text, asked, now: entry.others || !songs ? null : bare, seen: past, brought });
    let answer = null, made = []; for (let tries = 0; tries < 2 && made.length < SONGS; tries += 1) { answer = readJson(await consult(entry, prompt, pictures)); made = cleanSongs(answer?.songs); }
    if (made.length < SONGS) throw fail(502, 'The AI did not write the songs. Ask once more, or ask another AI.', 'canvas_short_empty');
    entry.say = songs && !entry.others ? short(answer.say, 600) : '';
    await update(entry.boardId, next => { next.short = { again: true, ...cleanPlan({ kind: 'mv', ratio: entry.options?.ratio }), ...next.short, by, laid: false, asked, seen: past, songs: made.map((row, at) => { const old = songs?.[at]; return !entry.others && old && sameSong(old, row) ? old : row; }) }; });
    await songsWritten(entry.boardId); return;
  }
  const song = board.songs?.[now.song], name = board.nodes.find(card => card.id === now.song)?.title || '', was = now.cuts.length ? now : null, other = now.whole && now.plans?.part, ask = () => consult(entry, songPlanPrompt({ text: entry.text, plan: was && planOnSong(was), name, song, span: now.span, ratio: now.ratio, brought, whole: !was && other ? planOnSong(other) : null }), pictures);
  let answer = readJson(await ask()); if (!answer?.cuts?.length) answer = readJson(await ask());
  const cards = board.nodes.map(card => card.id), plan = cleanPlan({ ...answer, kind: 'mv', ratio: now.ratio }, cards); if (!plan.cuts.length) throw fail(502, 'The AI did not write any cuts. Ask once more, or ask another AI.', 'canvas_short_empty');
  plan.cuts = fitCuts(plan.cuts, song, now.span, { dance: plan.materials.some(row => row.kind === 'dance') });
  await update(entry.boardId, next => { next.short = { ...next.short, ...plan, title: name || plan.title, by, laid: false }; }); entry.say = was ? short(answer.say, 600) : '';
}
/** An AI writes what a canvas's short needs next: stories to choose from, or the cuts of the chosen one; or changes them as asked. */
export async function writePlan(entry, { owned, update, consult, shown, readPicture, characters, songsWritten }) {
  if (entry.preset === 'mv' || isSong(owned(entry.boardId).short)) return writeSongPlan(entry, { owned, update, consult, shown, readPicture, songsWritten });
  const board = owned(entry.boardId), was = board.short?.cuts?.length ? board.short : null, limit = board.short?.limit || (SHORT_LENGTHS.includes(entry.options?.seconds) ? entry.options.seconds : SHORT_LENGTHS[0]);
  const { brought, pictures } = await broughtTo(entry, board, ['image', 'person'], { shown, readPicture });
  const by = { provider: entry.provider, model: entry.model, reasoning: entry.reasoning }, picked = Number.isInteger(entry.pick) ? board.short?.stories?.[entry.pick] : null;
  if (!was && !picked) {
    const { stories, asked = entry.text, seen = [] } = board.short || {}, bare = (stories || []).map(({ title, story, end }) => ({ title, story, end })), past = entry.others ? [...seen, ...bare].slice(-12) : seen;
    const prompt = storiesPrompt({ text: entry.others ? asked : entry.text, asked, now: entry.others || !stories ? null : bare, seen: past, limit: board.short?.limit || limit, brought, characters });
    let answer = null, made = []; for (let tries = 0; tries < 2 && made.length < STORIES; tries += 1) { answer = readJson(await consult(entry, prompt, pictures)); made = cleanStories(answer?.stories); }
    if (made.length < STORIES) throw fail(502, 'The AI did not write the stories. Ask once more, or ask another AI.', 'canvas_short_empty');
    entry.say = stories && !entry.others ? short(answer.say, 600) : '';
    // (A story that stayed as it was keeps the cuts it had.)
    await update(entry.boardId, next => { next.short = { again: true, ...cleanPlan({ limit }), ...next.short, by, laid: false, asked, seen: past, stories: made.map((row, at) => { const old = stories?.[at]; return !entry.others && old && old.title === row.title && old.story === row.story && old.end === row.end ? old : row; }) }; });
    return;
  }
  const text = picked ? board.short.asked || picked.story : entry.text, chosen = picked && { title: picked.title, story: picked.story, end: picked.end };
  const { title, story, materials, cuts } = was || {}, ask = () => consult(entry, planPrompt({ text, chosen, plan: was && { title, story, materials, cuts }, limit, brought, characters }), pictures);
  let answer = readJson(await ask()); if (!answer?.cuts?.length) answer = readJson(await ask());
  const cards = brought.map(row => row.card); let plan = cleanPlan({ ...answer, limit }, cards); if (!plan.cuts.length) throw fail(502, 'The AI did not write any cuts. Ask once more, or ask another AI.', 'canvas_short_empty');
  const keeps = () => update(entry.boardId, next => { next.short = { ...next.short, ...plan, ...(picked ? { title: picked.title, story: [picked.story, picked.end].filter(Boolean).join(' '), chosen: entry.pick } : {}), by, laid: false }; });
  // (The person sees the cuts at once; what the reading changes is changed before their eyes.)
  await keeps(); if (was) { entry.say = short(answer.say, 600); return; }
  // A new plan is read once with a stranger's eyes and put right. (A change the person asked for is theirs. Without the reading the plan stands as written.)
  entry.status = 'checking'; const quiet = async (prompt, seen) => { try { return readJson(await consult(entry, prompt, seen)); } catch (error) { entry.controller.signal.throwIfAborted(); return null; } };
  const off = ((await quiet(readerPrompt(plan), []))?.off || []).filter(row => plain(row) && short(row.why, 1)).slice(0, 12).map(row => ({ cut: row.cut, why: short(row.why, 300) }));
  if (off.length) { const { title, story, materials, cuts } = plan, mended = await quiet(planPrompt({ text, chosen, plan: { title, story, materials, cuts }, off, limit, brought, characters }), pictures), next = cleanPlan({ ...mended, limit }, cards); if (next.cuts.length) { answer = mended; plan = next; await keeps(); } }
  entry.say = short(answer.say, 600);
}

// --- the direction ----------------------------------------------------------------------------------------------------------
const WORD_RULES = [
  'A cut\'s prompt is concrete visual English in the present tense, 50 to 110 words: how near we are (a face fills a third of the frame when it matters), where the person is and what they face, the light and the hour, then the ONE thing that happens from its first instant to its last, and the look on the face. Then the sound of the place in a few words.',
  'The pictures named under "sees" go in with it: the face, the clothes, the place. Say who wears what and what of the place stands behind them, and do not describe those pictures over again. The place picture is not the framing: say what of it is seen from here. Say it when the hour or the weather differs from that picture.',
  'What happens begins at once. A video is at least five seconds long and the cut is a stretch of it: the thing asked for happens within the cut\'s seconds, and after it the person simply stays in the moment.',
  'The camera stands still or makes one slow move. Nothing appears, vanishes or changes that is not said.',
  'Nobody looks into the lens, unless the story is told to it. Say what the eyes rest on — a person, a thing, the floor — well to one side of the frame, and see the face from a little to the side; "towards us", "at someone beside the camera" come out as a look into the lens. Whoever is not among what the cut "sees" is not named at all, not even as out of sight: they would be drawn into it. Say only which way the eyes go.',
  'Feelings come out larger than they are written: "a weak smile", "half laughing" at a sad moment becomes a cheerful face. Write what the face really does then — tired eyes that stay low, a corner of the mouth that lifts and drops — and smile or laugh only where someone is truly glad.',
  'What the cuts before showed still holds: someone who left a place comes out of its door or has it behind them and goes away from it — say from where to where, seen from here; what was put down is still there.',
  'A line stands exactly as given, in double quotes, right after who says it, in which language and how: He says in Korean, low and close to laughing: "…". When two people are in the cut, call each by the name of their material.',
  'Rain, snow, steam and smoke are said in the video\'s prompt, as movement; never in the picture of a place.',
  '"person": one plain sentence or two on age, face, hair and bearing; no clothes, no scene. "clothes": only the garments and shoes one after another, each with its cut, colour and material (a pattern only where the tell names one; shoes of one colour, their sides smooth), as a list with commas and nothing else: the words that lay them out alone are added. "place": the empty place, nobody in it, wide enough to see where things stand, with its light and hour; the picture is wider than high. "thing": the thing alone on a plain ground.',
];
/** What three pictures of one place are to be: three real choices, whatever is chosen the cuts still fit. */
const LOOKS_RULE = 'A place is written three times, for the person to choose from: three plainly different places at first sight — another kind of building or room, another age, other materials and colours, another light — and never one place in other words. Whatever the cuts need is in all three and stands in the same part of the picture, so that every cut fits whichever is chosen; so a cut\'s prompt names of its place only what all three have.';
const isLooks = value => Array.isArray(value) && value.length === 3 && value.every(words => typeof words === 'string' && words.trim());
export const otherLooksPrompt = ({ short: { title, story, cuts }, place, seen }) => [
  'You write what a picture model makes the picture of a place from, for a short film. The person saw three pictures of the place and wants none of them.',
  'Reply with ONE JSON object and nothing else, no code fence: {"looks":["prompt","prompt","prompt"]}',
  `${LOOKS_RULE} All three are plainly different from those already seen too. Visual English in the present tense, 50 to 110 words each; the empty place, nobody in it, wider than high, with its light and hour; no falling rain or snow, no smoke; no readable signs.`,
  `The film "${title}": ${story}`, `The place (source data): ${JSON.stringify({ name: place.name, tell: place.tell })}`,
  `What happens there (source data): ${JSON.stringify(cuts.filter(cut => cut.uses.includes(place.id)).map(cut => cut.what))}`, `Already seen (source data): ${JSON.stringify(seen)}`,
].join('\n\n');
export function wordsPrompt({ short: { title, story, materials, cuts, ...more }, made, lessons = [], song = null }) {
  const mv = isSong(more), onSong = mv ? cutsOnSong({ cuts, span: more.span }, song) : [];
  const name = id => { const row = materials.find(one => one.id === id); return row ? `${row.name} (${row.kind})` : id; };
  return [
    `You write the direction of ${mv ? 'a music video' : 'a short upright film'}: the words from which picture and video models make each of its pictures and cuts. The person has settled what happens; you turn it into words the models follow, and add nothing to the story.`,
    'Reply with ONE JSON object and nothing else, no code fence: {"materials":{"<id>":"prompt"},"cuts":{"<id>":"prompt"}} — every id below, once; a material that is a place has three: "<id>":["prompt","prompt","prompt"].',
    `How it is written:\n- ${[...(mv ? WORD_RULES.filter(rule => !rule.startsWith('A line stands') && !rule.startsWith('Nobody looks into')) : WORD_RULES), ...(mv ? songWordRules : []), ...(made.some(row => row.kind === 'place') ? [LOOKS_RULE] : [])].join('\n- ')}`,
    lessons.length ? `Known about the models from earlier work:\n- ${lessons.join('\n- ')}` : '',
    `The film "${title}": ${story}`,
    `Materials (source data): ${JSON.stringify(made.map(({ id, kind, name, tell }) => ({ id, kind, name, tell })))}`,
    `Cuts in order (source data): ${JSON.stringify(cuts.map((cut, at) => ({ ...(mv ? onSong[at] : { id: cut.id }), seconds: Math.round(cut.seconds * 10) / 10, what: cut.what, ...(cut.line ? { line: cut.line, ...(cut.who ? { who: name(cut.who) } : {}) } : {}), sees: cut.uses.map(name) })))}`,
  ].filter(Boolean).join('\n\n');
}
/** The picture of clothes is made as the clothes card makes it: a video that wears them is then told garment by garment what they are (wornIn). */
export const clothesAlone = garments => wornIn(garments) ? garments : canvasRecipe('outfit').prompt.replace('[which clothes]', () => garments.trim().replace(/[\s.]+$/, '')).replace('the whole garment in view', 'each piece once, whole and beside the others');
/** The direction with the person's line in it, exactly as they wrote it, whatever became of it on the way. */
export function heldLine(prompt, cut, name) {
  if (!cut.line) return prompt; const said = spoken(prompt).lines; if (said.length === 1 && said[0].line === cut.line) return prompt;
  const without = said.reduce((text, { line }) => text.replace(new RegExp(`[^.!?]*["“]${line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["”][.]?`), ''), prompt).trim();
  return `${without} ${name || 'The person'} says: "${cut.line}"`.trim();
}

// --- a look at what was made ------------------------------------------------------------------------------------------------
/** `free`: a video without a line, longer than its cut: which stretch of it is used is chosen here too. */
export const lookPrompt = ({ what, line, heard, language, face, free, sung }) => [
  sung ? 'It is a cut of a music video: the person in it sings to a song, and the mouth opens and closes with the words.' : '',
  `Image 1 shows six moments of a video, from its start to its end.${face ? ' Image 2 shows the face the person in it must have.' : ''} It was to show: ${what}`,
  free ? `The six moments stand at ${Array.from({ length: 6 }, (_, at) => (.05 + (free.long - .3) * at / 5).toFixed(1)).join(', ')} seconds. The film uses only ${free.seconds} seconds of these ${free.long.toFixed(1)}. "from" is the second at which they begin (0 to ${(free.long - free.seconds).toFixed(1)}), so that what was to happen is seen as whole as it can be, to its end; 0 when it makes no difference. Judge only those seconds.` : '',
  line ? `The line to be said: "${line}". ${heard ? `What was heard: "${heard.heard || '(nothing)'}"${heard.ok ? ' (it fits)' : ''}.` : 'It could not be listened to: judge only what is seen.'}` : sung ? 'The mouth staying shut, or hidden, is wrong.' : 'Nobody was to speak.',
  'Say whether a viewer would at once notice something wrong: another person\'s face, a body or hand that is broken, a thing that appears twice or vanishes, what was to happen not happening at all, the line missing or other words said. Taste, framing and small differences are not wrong. When you are not sure, it is fine.',
  `Reply with ONE JSON object and nothing else: {"ok":true${free ? ',"from":0' : ''}} or {"ok":false${free ? ',"from":0' : ''},"why":"…"} — "why" in a few plain ${language} words for the person, at most 30 letters.`,
].filter(Boolean).join('\n');

/** Shorts on the canvases. `on` is the canvas: its store, its steps, its line of work, and the AI. */
export function createCanvasShorts(on) {
  const flows = new Map(); // board id → { step, nodeId, controller, promise }
  const sleep = (ms, signal) => new Promise((resolve, reject) => { signal.throwIfAborted(); const stop = () => { clearTimeout(timer); reject(signal.reason); }, timer = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms); signal.addEventListener('abort', stop, { once: true }); });
  const mine = id => { const board = on.owned(id); if (!board.short) throw fail(409, 'This canvas has no short.', 'canvas_no_short'); return board; };
  const keep = (id, change) => on.update(id, next => { if (next.short) change(next.short, next); });
  /** One thing at a time for a canvas; what it is at is told with the canvas. */
  function begin(id, step, work) {
    if (flows.has(id)) throw fail(409, 'This short is already being worked on.', 'canvas_short_busy');
    const flow = { step, nodeId: '', controller: new AbortController() }; flows.set(id, flow);
    flow.promise = work(flow, flow.controller.signal).catch(async error => { if (!flow.controller.signal.aborted) await keep(id, short => { short.trouble = String(error?.message || error).slice(0, 400); }).catch(() => {}); })
      .finally(() => { flows.delete(id); });
    return flow;
  }
  /** Begins a video cut to a song on an empty canvas. */
  const beginSong = (id, body) => on.update(id, next => { next.short = { again: true, by: { provider: PROVIDERS.includes(body.provider) ? body.provider : PROVIDERS[0], ...(short(body.model, 100) ? { model: short(body.model, 100) } : {}), ...(short(body.reasoning, 40) ? { reasoning: short(body.reasoning, 40) } : {}) }, ...cleanPlan({ kind: 'mv', ratio: body.ratio }), asked: short(body.text, 4000), laid: false }; });
  /** The person's own changes to the plan. */
  async function set(id, body) {
    let board = on.owned(id);
    // (Whoever brings a plan of their own — an AI at the app's tools — begins a short with it, on an empty canvas.)
    if (!board.short && (plain(body.plan) || Array.isArray(body.stories))) { if (!board.direct || !board.nodes.every(card => card.characterId || card.assetId || card.fileId)) throw fail(409, 'A preset begins on an empty canvas. Make a new canvas for it.', 'canvas_preset_not_empty');
      await on.update(id, next => { next.short = { again: true, by: { provider: PROVIDERS.includes(body.provider) ? body.provider : PROVIDERS[0] }, ...cleanPlan({}), laid: false }; }); }
    board = mine(id); if (plain(body.plan) || Array.isArray(body.stories)) { if (board.short.laid) throw fail(409, 'The cards are laid out: change them there.', 'canvas_short_laid'); if (on.writing(id)) throw fail(409, 'The AI is writing the cuts. Wait for it, or stop it.', 'canvas_short_writing'); }
    if (Array.isArray(body.stories)) { const stories = cleanStories(body.stories); if (!stories.length) throw fail(400, 'Give one to three stories, each with a title, a story and its end.'); if (board.short.cuts.length) throw fail(409, 'This short has its cuts already. Go back to its stories first.', 'canvas_short_cut');
      await keep(id, now => { Object.assign(now, { stories }, typeof body.asked === 'string' ? { asked: short(body.asked, 4000) } : {}); }); }
    if (plain(body.plan) && isSong(board.short) && !board.short.span) throw fail(409, 'Choose the song first: its cuts lie on it.', 'canvas_song_first');
    await keep(id, (now, next) => { if (plain(body.plan)) { Object.assign(now, cleanPlan({ limit: now.limit, ratio: now.ratio, ...body.plan, ...(now.kind ? { kind: now.kind } : {}) }, next.nodes.map(card => card.id)));
      // (On a song the cuts lie without a gap, whatever was sent.)
      if (isSong(now)) { const how = { dance: now.materials.some(row => row.kind === 'dance') }, on = next.songs?.[now.song]; now.cuts = now.cuts.some(cut => cut.until) ? fitCuts(now.cuts, on, now.span, how) : settled(now.cuts, on, now.span, how); } } if (typeof body.again === 'boolean') now.again = body.again; });
  }
  /** Asks the AI that wrote what is there. */
  const asks = (id, { by }, body) => on.ask(id, { ...body, preset: isSong(on.owned(id).short) ? 'mv' : 'shorts', provider: by.provider, ...(by.model ? { model: by.model } : {}), ...(by.reasoning ? { reasoning: by.reasoning } : {}) });
  /** Which of the stories it is to tell: the AI cuts it up, unless it was cut up before. */
  async function pick(id, { story }) {
    const { short } = unlaid(id), one = short.stories?.[story]; if (!one || !choosingStory(short)) throw fail(409, 'There is no such story to choose.', 'canvas_short_no_choice');
    if (one.plan) return void await keep(id, now => { Object.assign(now, now.stories[story].plan, { chosen: story }); });
    await asks(id, short, { text: one.title, pick: story });
  }
  /** Three other stories for the same request. */
  async function others(id) { const { short } = unlaid(id); if (isSong(short) && !short.song) { await stop(id); return void await asks(id, short, { text: short.asked || 'Three other songs.', others: true }); } if (!choosingStory(short)) throw fail(409, 'There is no story to choose.', 'canvas_short_no_choice'); await asks(id, short, { text: short.asked || short.stories[0].story, others: true }); }
  /** Back to the stories; the cuts stay with theirs. */
  async function back(id) {
    const { short } = unlaid(id); if (isSong(short)) { if (!short.songs) throw fail(409, 'There are no songs to go back to.', 'canvas_short_no_choice'); await stop(id); return void await keep(id, now => { shelve(now); delete now.song; delete now.span; delete now.whole; }); } if (!short.stories?.[short.chosen] || !short.cuts.length) throw fail(409, 'There are no stories to go back to.', 'canvas_short_no_choice');
    await keep(id, now => { const { title, story, materials, cuts, chosen } = now; now.stories[chosen].plan = { title, story, materials, cuts }; Object.assign(now, { title: '', story: '', materials: [], cuts: [] }); delete now.chosen; });
  }
  // --- on a song: which one, and how much of it ---
  /** The cuts there are, kept with their song and its stretch, for when the person comes back to them. */
  function shelve(now) { if (now.cuts.length) now.plans = { ...now.plans, [now.whole ? 'whole' : 'part']: (({ title, story, materials, cuts, span }) => ({ title, story, materials, cuts, span, song: now.song }))(now) }; Object.assign(now, { title: '', story: '', materials: [], cuts: [] }); }
  /** The cards of the songs just written; they are made one after another, and the person may choose as soon as one is heard. */
  async function songsWritten(id) {
    const { short } = on.owned(id), fresh = short.songs.filter(row => !row.card); await stop(id);
    if (fresh.length) { const { refs } = await on.apply(id, { ops: songCards(fresh) });
      await on.update(id, next => { let at = 0; for (const row of next.short.songs) if (!row.card) row.card = refs['s' + at++]; next.short.songs.forEach((row, n) => { const card = next.nodes.find(one => one.id === row.card); if (card) Object.assign(card, { x: n * 480, y: -430, w: 420 }); }); next.layoutRevision += 1; }); }
    singAll(id);
  }
  function singAll(id) {
    begin(id, 'songs', async (flow, signal) => { for (const { card } of on.owned(id).short.songs) { if (chosenTake(on.owned(id), card)) continue; flow.nodeId = card; await once(id, card, 1, signal); } });
  }
  /** The song it is cut to: one of those written, or one the person brought. Its beat and its lines are timed, then its cuts are written. */
  async function song(id, body) {
    let board = on.owned(id); if (!body.nodeId && !board.short && short(body.text, 4000)) return void await on.ask(id, { provider: PROVIDERS.includes(body.provider) ? body.provider : PROVIDERS[0], text: body.text, preset: 'mv', options: { ratio: body.ratio } });
    const { nodeId } = body, card = board.nodes.find(row => row.id === nodeId); if (!card || kindOf(card) !== 'song' || !(chosenTake(board, nodeId) || card.fileId || card.assetId)) throw fail(409, 'This card has no song in it yet.', 'canvas_song_empty');
    if (!board.short) { if (!board.direct || !board.nodes.every(one => one.characterId || one.assetId || one.fileId)) throw fail(409, 'A preset begins on an empty canvas. Make a new canvas for it.', 'canvas_preset_not_empty'); await beginSong(id, body); }
    board = unlaid(id); if (!isSong(board.short)) throw fail(409, 'This canvas tells a story, not a song.', 'canvas_no_song'); await stop(id);
    await keep(id, now => { if (now.song) shelve(now); now.song = nodeId; now.whole = false; delete now.span; delete now.trouble; });
    begin(id, 'measure', async (flow, signal) => { flow.nodeId = nodeId; const found = await on.measure(id, nodeId, signal); signal.throwIfAborted(); if (!found) throw fail(422, 'This song could not be read.'); await stretchTo(id, false); });
  }
  /** How much of the song: about half a minute round its chorus, or all of it. Its cuts are written unless there are some. */
  async function stretchTo(id, whole) {
    const { short, songs, nodes } = on.owned(id), span = songSpan(songs[short.song], whole), key = whole ? 'whole' : 'part', kept = short.plans?.[key];
    await keep(id, now => { shelve(now); Object.assign(now, { span, whole }, kept?.song === now.song ? (({ title, story, materials, cuts, span }) => ({ title, story, materials, cuts, span }))(kept) : { title: nodes.find(card => card.id === now.song)?.title || '' }); });
    if (kept?.song !== short.song) await asks(id, on.owned(id).short, { text: short.asked || 'A music video for this song.' });
  }
  async function span(id, { whole }) { const { short } = unlaid(id); if (!short.span) throw fail(409, 'Choose the song first: its cuts lie on it.', 'canvas_song_first'); if (Boolean(whole) !== Boolean(short.whole)) await stretchTo(id, Boolean(whole)); }
  const unlaid = id => { const board = mine(id); if (board.short.laid) throw fail(409, 'The cards are laid out: change them there.', 'canvas_short_laid'); if (on.writing(id)) throw fail(409, 'The AI is writing the cuts. Wait for it, or stop it.', 'canvas_short_writing'); return board; };
  /** The plan as cards, at once in the person's own words; the AI then writes the direction on them. */
  async function lay(id, body) {
    const board = mine(id), plan = board.short; if (plan.laid) throw fail(409, 'The cards are laid out already.', 'canvas_short_laid'); if (on.writing(id)) throw fail(409, 'The AI is writing the cuts. Wait for it, or stop it.', 'canvas_short_writing'); if (!plan.cuts.length) throw fail(409, 'There are no cuts yet.', 'canvas_short_empty'); idle(id);
    const there = row => row.card && board.nodes.some(card => card.id === row.card), { ops, spots, ref } = isSong(plan) ? songOps(plan, { there, dances: await dancesOf(board) }) : storyOps(plan, there), used = usedMaterials(plan), { refs } = await on.apply(id, { ops });
    await on.update(id, next => {
      const now = next.short, own = Object.fromEntries([...used.map(row => [row.id, there(row) ? row.card : refs[ref(row)]]), ...plan.cuts.map(cut => [cut.id, refs['c_' + cut.id]])]);
      for (const [key, spot] of Object.entries(spots)) { const card = next.nodes.find(row => row.id === (own[key] || refs[key] || (key === 'song' ? now.song : ''))); if (card) Object.assign(card, spot); }
      // (Songs that were not chosen and never made leave nothing behind.)
      if (now.songs) next.nodes = next.nodes.filter(card => card.id === now.song || !now.songs.some(row => row.card === card.id) || next.takes?.[card.id]?.length);
      Object.assign(now, { laid: true, cards: own, choosing: [], notes: {}, written: Object.fromEntries(next.nodes.filter(card => Object.values(refs).includes(card.id) && card.settings?.prompt).map(card => [card.id, card.settings.prompt])) }, refs.film ? { film: refs.film } : {}); delete now.trouble; next.layoutRevision += 1;
    });
    const flow = begin(id, 'words', (_, signal) => direct(id, used.filter(row => !there(row)), signal));
    // (Asked for all at once, the making begins when the words are there.)
    if (body?.make === true) void flow.promise.then(() => flow.controller.signal.aborted || on.owned(id).short.trouble ? null : make(id)).catch(() => {});
  }
  /** The stretch of its dance each danced cut follows, as videos of the canvas. */
  async function dancesOf(board) {
    const { short } = board, made = {}; for (const row of short.materials.filter(one => one.kind === 'dance')) { const cuts = short.cuts.filter(cut => cut.sort === 'dance' && cut.uses.includes(row.id)); if (cuts.length) for (const [key, fileId] of Object.entries(await on.dance(board, row.card, cuts, board.songs?.[short.song]?.bpm))) made[key] = { fileId, title: row.name }; }
    return made;
  }
  /** The cards of a story and the wires between them. */
  function storyOps(plan, there) {
    const used = usedMaterials(plan), spots = shortSpots(plan), ref = row => there(row) ? row.card : 'm_' + row.id, of = uid => used.find(row => row.id === uid), first = {};
    const ops = used.filter(row => !there(row)).map(row => ({ op: 'add', ref: ref(row), title: row.name, ...(row.kind === 'person' ? { kind: 'person', values: { prompt: materialWords(row) } } : { kind: 'image', values: { prompt: materialWords(row), shape: MATERIAL_SHAPES[row.kind] } }) }));
    for (const [at, cut] of plan.cuts.entries()) {
      const people = cut.uses.filter(uid => of(uid).kind === 'person'), from = cut.uses.map(uid => ({ card: ref(of(uid)), as: of(uid).kind === 'person' ? 'person' : 'ref' }));
      // Whoever speaks again keeps the voice of the first cut they speak in; with two in the cut nobody can say whose it is.
      if (cut.line && cut.who && people.length === 1) { if (first[cut.who]) from.push({ card: first[cut.who], as: 'speech' }); else first[cut.who] = 'c_' + cut.id; }
      ops.push({ op: 'add', kind: 'video', ref: 'c_' + cut.id, title: cutTitle(cut, at), values: { prompt: cutWords(cut), seconds: Math.max(SHORTEST, cut.seconds), shape: '9:16' }, from, ...(cut.line ? {} : { own: ['No music.'] }), ...(!cut.line && people.length ? { tick: ['quiet'] } : {}) });
    }
    if (plan.cuts.length > 1) ops.push({ op: 'add', kind: 'join', ref: 'film', title: plan.title, from: plan.cuts.map(cut => ({ card: 'c_' + cut.id, as: 'clip' })) });
    return { ops, spots, ref };
  }
  async function direct(id, made, signal) {
    const { short, songs } = on.owned(id), answer = readJson(await on.consult(short.by, wordsPrompt({ short, made, lessons: on.lessons(), song: songs?.[short.song] }), [], signal)); signal.throwIfAborted();
    if (!answer) throw fail(502, 'The AI could not write the direction. The cards hold your own words.', 'canvas_short_words');
    const looks = Object.fromEntries(made.filter(row => isLooks(answer.materials?.[row.id])).map(row => [short.cards[row.id], answer.materials[row.id].map(short_)]));
    const written = [...made.map(row => [row, [answer.materials?.[row.id]].flat()[0]]), ...short.cuts.map(cut => [cut, answer.cuts?.[cut.id]])].filter(([, prompt]) => typeof prompt === 'string' && prompt.trim()).map(([row, prompt]) => [row, row.kind === 'clothes' ? clothesAlone(prompt) : prompt]);
    // (What the person changed on a card meanwhile stays theirs.)
    await on.update(id, next => { for (const [row, prompt] of written) { const card = next.nodes.find(one => one.id === short.cards[row.id]), before = row.what === undefined ? materialWords(row) : cutWords(row);
      if (card?.settings?.prompt !== before) continue; card.settings = { ...card.settings, prompt: heldLine(short_(prompt), row, short.materials.find(one => one.id === row.who)?.name) };
      // (While a card still holds just what was written from the plan, it can be shown in the person's own words.)
      next.short.written = { ...next.short.written, [card.id]: card.settings.prompt }; } next.short.looks = looks; next.layoutRevision += 1; });
  }
  const short_ = prompt => prompt.trim().slice(0, 4000);
  const idle = id => { if (flows.has(id)) throw fail(409, 'This short is already being worked on.', 'canvas_short_busy'); };

  /** Makes what is not made yet, one after another; ends where the person has to choose, and goes on once they have. */
  async function make(id) {
    const board = mine(id); if (!board.short.laid) throw fail(409, 'Lay the cards out first.', 'canvas_short_unlaid'); idle(id);
    if (!shortCards(board).cuts.length) throw fail(409, 'There are no cuts on the canvas.', 'canvas_short_empty');
    await keep(id, now => { delete now.trouble; now.going = true; });
    begin(id, 'make', (flow, signal) => goOn(id, flow, signal));
  }
  async function goOn(id, flow, signal) {
      try { for (;;) {
        signal.throwIfAborted(); const now = on.owned(id), next = nextOfShort(now); if (!next) break; if (next.wait) return; // (going on: the choice begins it again)
        // (A cut made anew by hand or by the AI since the film was joined is cut to its length and looked at like the first ones.)
        if (next.film) { const film = chosenTake(now, next.make); if (film) for (const card of shortCards(now).cuts) { const take = chosenTake(now, card.id); if (take?.at > film.at && !take.use) { flow.nodeId = card.id; await cutMade(id, card.id, flow, signal); } } }
        flow.nodeId = next.make; const card = await tries(id, next.make, next.count, signal);
        if (next.choose && kindOf(card) !== 'person') await keep(id, plan => { plan.choosing = [...new Set([...plan.choosing || [], next.make])]; });
        if (next.cut) await cutMade(id, next.make, flow, signal);
      } } catch (error) { await keep(id, now => { delete now.going; }); throw error; }
      await keep(id, now => { delete now.going; });
  }
  /** After a change said to a finished film: once the cuts it makes anew are there, the film is joined again with them. */
  function changed(id, ids) {
    const board = on.owned(id); if (!board.short?.laid || flows.has(id)) return; const { cuts, film } = shortCards(board), again = cuts.filter(card => ids.includes(card.id)); if (!again.length || !film || !chosenTake(board, film.id)) return;
    begin(id, 'make', async (flow, signal) => { for (const card of again) { flow.nodeId = card.id; while (on.making(id, card.id)) await sleep(on.pollMs, signal); if (on.owned(id).results?.[card.id]?.status === 'failed') return; } await goOn(id, flow, signal); });
  }
  /** A place as its three looks, each from its own words, which stand on the card while it is made; anything else, or words the person wrote over them, as often as asked. */
  async function tries(id, nodeId, count, signal) {
    const words = () => on.owned(id).nodes.find(row => row.id === nodeId)?.settings?.prompt, looks = on.owned(id).short.looks?.[nodeId]; if (!looks || words() !== looks[0]) return once(id, nodeId, count, signal);
    let card; for (const [at, look] of looks.entries()) { if (at && words() !== looks[at - 1]) break; if (at) await worded(id, nodeId, look); card = await once(id, nodeId, 1, signal); } return card;
  }
  const worded = (id, nodeId, prompt) => on.update(id, next => { const card = next.nodes.find(row => row.id === nodeId); if (!card || card.settings?.prompt === prompt) return; card.settings = { ...card.settings, prompt }; next.short.written = { ...next.short.written, [nodeId]: prompt }; next.layoutRevision += 1; });
  /** None of them: other faces from the same words, or three other looks of a place. */
  async function other(id, { nodeId }) {
    const { short } = mine(id), place = short.materials.find(row => row.kind === 'place' && short.cards?.[row.id] === nodeId); idle(id);
    if (!place) { if (!choicesOf(on.owned(id)).includes(nodeId)) throw fail(409, 'There is nothing to choose on this card.', 'canvas_short_no_choice'); await on.run(id, { nodeId, count: 4 }); return; }
    const seen = (on.owned(id).takes?.[nodeId] || []).map(take => take.settings?.prompt).filter(Boolean).slice(-6), asks = now => { now.choosing = [...new Set([...now.choosing || [], nodeId])]; };
    await keep(id, now => { now.choosing = (now.choosing || []).filter(key => key !== nodeId); delete now.trouble; });
    const flow = begin(id, 'looks', async (flow, signal) => { try {
      const answer = readJson(await on.consult(short.by, otherLooksPrompt({ short, place, seen }), [], signal)); signal.throwIfAborted(); if (!isLooks(answer?.looks)) throw fail(502, 'The AI could not write other looks of this place.', 'canvas_short_words');
      const looks = answer.looks.map(short_); await keep(id, now => { now.looks = { ...now.looks, [nodeId]: looks }; }); await worded(id, nodeId, looks[0]); flow.step = 'make'; await tries(id, nodeId, 3, signal);
    } finally { await keep(id, asks); } }); flow.nodeId = nodeId;
  }
  /** Makes a card and waits for it. */
  async function once(id, nodeId, count, signal) {
    const had = (on.owned(id).takes?.[nodeId] || []).length; if (!on.making(id, nodeId)) await on.run(id, { nodeId, ...(count > 1 ? { count } : {}) });
    while (on.making(id, nodeId)) await sleep(on.pollMs, signal);
    const now = on.owned(id), card = now.nodes.find(row => row.id === nodeId); if (!card) throw fail(409, 'A card of the short was taken away while it was being made.');
    if ((now.takes?.[nodeId] || []).length > had) return card;
    // (Stopped by hand on its card: the short stops with it, without a word.)
    const { status, error } = now.results?.[nodeId] || {}; if (status !== 'failed') { flows.get(id)?.controller.abort(); signal.throwIfAborted(); }
    throw fail(409, `${card.title ? `"${card.title}": ` : ''}${error || 'It could not be made.'}`);
  }
  /** A cut just made: cut to its length, looked at once, and made once more when something is wrong with it. */
  async function cutMade(id, nodeId, flow, signal) {
    let off = await looked(id, nodeId, signal); if (!off) return;
    await keep(id, now => { now.notes = { ...now.notes, [nodeId]: { why: off } }; }); flow.step = 'again';
    try { await once(id, nodeId, 1, signal); off = await looked(id, nodeId, signal); } finally { flow.step = 'make'; }
    await keep(id, (now, next) => { now.notes = { ...now.notes }; if (off) now.notes[nodeId] = { why: off, takeId: next.shown?.[nodeId] }; else delete now.notes[nodeId]; });
  }
  /** Cuts a new take to the seconds of its cut, round its line; then, if asked to, says what is wrong with it ('' for nothing). */
  async function looked(id, nodeId, signal) {
    const board = on.owned(id), card = board.nodes.find(row => row.id === nodeId), take = chosenTake(board, nodeId), plan = board.short, cut = plan.cuts.find(row => plan.cards[row.id] === nodeId); if (!cut || take?.kind !== 'video') return '';
    const names = cut.uses.map(uid => plan.materials.find(row => row.id === uid)?.name).filter(Boolean), sung = isSong(plan), lines = sung ? [] : spoken(card.settings?.prompt || '', names).lines.map(row => row.line), long = take.seconds || (take.frames || 0) / (take.fps || FPS);
    // (On a song every cut is as long as its stretch to the frame, and what is sung or danced begins where its video does.)
    const exact = sung && take.frames > cutFrames(cut) ? cutFrames(cut) : 0, fps = take.fps || FPS, seconds = exact ? exact / FPS : cut.seconds;
    const [heard, times] = await Promise.all([plan.again && !sung ? on.hear(board, nodeId, lines, signal) : null, lines.length ? on.lineTimes(board, nodeId, lines, signal) : []]); signal.throwIfAborted();
    const use = exact ? [0, seconds] : sung ? null : stretch(cut.seconds, long, (times || []).filter(Boolean)), keepUse = part => on.choose(board, { nodeId, takeId: take.id, use: part.map(value => Math.round(value * (take.fps || FPS))) });
    // (Without a line it is looked at whole, and used where the thing happens; else, and when nobody looks, from its start.)
    const free = plan.again && use && !lines.length && !['sing', 'dance'].includes(cut.sort) && long > seconds + .2 ? { long, seconds: Math.round(seconds * 10) / 10 } : null; if (use && !free) await keepUse(use);
    if (!plan.again) return '';
    const person = cut.uses.map(uid => plan.materials.find(row => row.id === uid)).find(row => row?.kind === 'person'), [strip, face] = await Promise.all([on.strip(on.owned(id), nodeId), person ? on.picture(board, plan.cards[person.id]) : null]); if (!strip) { if (free) await keepUse(use); return ''; }
    // (An AI that cannot be asked just now does not hold the film up.)
    const answer = await on.consult(plan.by, lookPrompt({ what: cut.what, line: lines.join(' '), heard, face: Boolean(face), free, sung: cut.sort === 'sing', language: /[가-힣]/.test(cut.what + plan.title) ? 'Korean' : 'English' }), [strip, face].filter(Boolean), signal).then(readJson, () => null); signal.throwIfAborted();
    if (free) { const from = Math.max(0, Math.min(long - seconds, Number(answer?.from) || 0)), first = Math.round(from * fps) / fps; await keepUse([first, first + seconds]); }
    return answer?.ok === false ? short(answer.why, 80) || ' ' : '';
  }
  async function stop(id) { const flow = flows.get(id); if (!flow) return; const { nodeId } = flow; flow.controller.abort(); if (nodeId && on.making(id, nodeId)) await on.stop(id, { nodeId }); await flow.promise; }
  /** The person's choice of a face or a place; the last one asked for sets the making going again. */
  async function choose(id, body) { const board = mine(id); if (!(board.takes?.[body.nodeId] || []).some(take => take.id === body.takeId)) throw fail(404, 'This take was not found.'); await on.choose(board, { nodeId: body.nodeId, takeId: body.takeId }); await chosen(id, body.nodeId); }
  /** Told of every choice made on the canvas, also on the opened card. */
  async function chosen(id, nodeId) {
    const board = on.owned(id); if (!board.short?.laid) return;
    // (The words of the look that was chosen stand on its card, unless the person wrote their own.)
    const words = chosenTake(board, nodeId)?.settings?.prompt, held = board.nodes.find(row => row.id === nodeId)?.settings?.prompt; if (words && words !== held && [words, held].every(one => board.short.looks?.[nodeId]?.includes(one))) await worded(id, nodeId, words);
    if (board.short.choosing?.includes(nodeId)) await keep(id, now => { now.choosing = now.choosing.filter(key => key !== nodeId); });
    const now = on.owned(id), next = nextOfShort(now); if (now.short.going && !flows.has(id) && !next?.wait) await make(id);
  }
  /** Goes on with the songs that are not made yet. */
  async function sing(id) { const { short } = unlaid(id); if (!isSong(short) || short.song || !short.songs) throw fail(409, 'There are no songs to make here.', 'canvas_no_song'); idle(id); await keep(id, now => { delete now.trouble; }); singAll(id); }
  const ACTS = { set, pick, others, back, song, sing, span, lay, make, stop, choose, other };
  return {
    act: async (id, body) => { const act = plain(body) && Object.hasOwn(ACTS, body.do || '') && ACTS[body.do]; if (!act) throw fail(400, `Say what to do: ${Object.keys(ACTS).join(', ')}.`); await act(id, body); },
    chosen, changed, stop, songsWritten,
    /** What it is at now, for the canvas's state. */
    state: id => { const flow = flows.get(id); return flow ? { step: flow.step, nodeId: flow.nodeId } : null; },
    /** The short in words, for whoever works on the canvas without seeing it. */
    outline: board => board.short && { ...(isSong(board.short) ? songOutline(board) : {}), ...(({ title, story, limit, laid, again, materials, cuts, trouble, stories }) => ({ ...(stories && !cuts.length ? { stories: stories.map(({ title, story, end }) => ({ title, story, end })) } : {}), title, story, limit, seconds: planSeconds(board.short), laid, again, ...(trouble ? { trouble } : {}), ...(laid ? {} : { materials, cuts }) }))(board.short), ...(board.short.laid ? { ...shortProgress(board), choose: nextOfShort(board)?.wait || [], at: flows.get(board.id)?.step || '' } : {}) },
    busy: () => flows.size > 0, count: () => flows.size,
    close() { for (const flow of flows.values()) flow.controller.abort(); return Promise.allSettled([...flows.values()].map(flow => flow.promise)); },
  };
}
/** What a video cut to a song has besides its plan. */
const songOutline = ({ short: { ratio, songs, song, span, whole, cuts }, songs: known }) => ({ kind: 'mv', ratio, ...(song ? { song, whole: Boolean(whole), ...(span ? { span, lines: (known?.[song]?.lines || []).filter(line => line.to > span.from && line.from < span.to).map(({ from, to, text }) => ({ from, to, text })), ends: timed(cuts, span).map(row => Math.round(row.to * 100) / 100) } : {}) } : { songs: (songs || []).map(({ title, about, card }) => ({ title, about, card })) }) });
/** The stretch of a made video that is as long as its cut and holds its lines; null when all of it is used. */
export function stretch(seconds, long, times = []) {
  if (!(long > seconds + .2)) return null; if (!times.length) return [0, seconds];
  const from = Math.max(0, Math.min(...times.map(row => row[0])) - .4), to = Math.min(long, Math.max(...times.map(row => row[1])) + .5);
  if (to <= seconds) return [0, seconds]; const start = Math.min(from, Math.max(0, long - seconds)); return [Math.round(start * 100) / 100, Math.round(Math.max(to, Math.min(long, start + seconds)) * 100) / 100];
}
