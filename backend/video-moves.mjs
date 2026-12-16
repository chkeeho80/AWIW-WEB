// Create › Video: one written line becomes three timed movements.
// The AI answers two small questions (what is in the picture, how the action splits); the structure, the times,
// the checks and the sentence sent to the video model are kept here in code.
import { referenceFor } from './reminique-assist.mjs';
const PREFIX = '/api/video/moves';
const PAID_NAMES = { claude: 'Claude', codex: 'Codex', grok: 'Grok', gemini: 'Gemini' };
const fail = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const text = (value, max) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const pairSchema = { type: 'object', additionalProperties: false, required: ['en', 'ko'], properties: { en: { type: 'string' }, ko: { type: 'string' } } };
const hasSchema = { type: 'object', additionalProperties: false, required: ['has', 'place', 'first'], properties: {
  has: { type: 'array', minItems: 1, maxItems: 8, items: pairSchema }, place: pairSchema, first: pairSchema } };
const moveSchema = { type: 'object', additionalProperties: false, required: ['en', 'ko', 'things'], properties: {
  en: { type: 'string' }, ko: { type: 'string' }, things: { type: 'array', maxItems: 4, items: { type: 'string' } } } };
const movesSchema = { type: 'object', additionalProperties: false, required: ['moves', 'after', 'sounds'], properties: {
  moves: { type: 'array', minItems: 3, maxItems: 3, items: moveSchema }, after: pairSchema, sounds: { type: 'array', minItems: 1, maxItems: 2, items: pairSchema } } };
const lineEndSchema = { type: 'object', additionalProperties: false, required: ['en', 'things', 'afterEn', 'afterKo'], properties: { en: { type: 'string' }, things: { type: 'array', maxItems: 4, items: { type: 'string' } }, afterEn: { type: 'string' }, afterKo: { type: 'string' } } };
const lineSchema = { type: 'object', additionalProperties: false, required: ['en', 'things'], properties: { en: { type: 'string' }, things: { type: 'array', maxItems: 4, items: { type: 'string' } } } };

export const VIDEO_MOVE_CAMERAS = Object.freeze({
  fixed: { en: 'The camera never moves.', ko: '움직이지 않는다' },
  closer: { en: 'The camera slowly moves closer to the person.', ko: '천천히 다가간다' },
  follow: { en: 'The camera slowly turns to follow where the person looks.', ko: '시선을 따라 천천히 돈다' },
  around: { en: 'The camera slowly moves sideways around the person.', ko: '옆으로 천천히 돌아 나간다' },
});

const HAS_SYSTEM = `You list what a camera can see, for a short video that starts from this scene. Return JSON only:
{"has":[{"en":string,"ko":string}],"place":{"en":string,"ko":string},"first":{"en":string,"ko":string}}
"has": the people, the clothes they wear, the objects and the furniture that the text names, one per item, 2 to 8 items, the most important first. Short noun phrases. Not looks or body features (no "handsome", no "muscular arms"), not light, not camera words. Only what the text names. Never add anything.
"place": one sentence that says where it is, what time of day and what light, exactly as the text says. Keep words like night, rain, morning.
"first": one sentence with the still pose at the very start: where the person is, what the hands hold, where the eyes look. Only from the text.
"en" is plain English. "ko" is the same in short natural Korean as a Korean person would say it, Hangul only, no Chinese characters. ("a light sofa" is a pale-coloured sofa: "밝은 색 소파". "a side table" is "협탁". "a mug" is "머그잔".)

Example.
Text: A photograph of a tall woman in a red coat standing at a bus stop on a rainy evening, holding a black umbrella in her left hand and looking down the wet road, a metal bench behind her, neon signs glowing, shallow depth of field.
{"has":[{"en":"a woman","ko":"여자"},{"en":"a red coat","ko":"빨간 코트"},{"en":"a black umbrella","ko":"검은 우산"},{"en":"a bus stop","ko":"버스 정류장"},{"en":"a metal bench","ko":"철제 벤치"},{"en":"a wet road","ko":"젖은 도로"}],"place":{"en":"A bus stop on a rainy evening, lit by glowing neon signs.","ko":"비 오는 저녁의 버스 정류장, 네온 간판 불빛."},"first":{"en":"She stands at the bus stop holding the black umbrella in her left hand, looking down the wet road.","ko":"버스 정류장에 서서 왼손에 검은 우산을 들고 젖은 도로 쪽을 보고 있다."}}`;
const MOVES_SYSTEM = `A person wrote one line in Korean about a short video. Split it for the camera. Return JSON only:
{"moves":[{"en":string,"ko":string,"things":[string]}],"after":{"en":string,"ko":string},"sounds":[{"en":string,"ko":string}]}

You are given "Scene has" (everything that exists in the scene) and "First" (the still pose before anything happens).
"moves": what the line says happens, split into 3 movements in the order a body really does them (a cup is raised before it is drunk from; a head turns after the hands are done). Every verb of the line must appear. Every movement uses a different verb than the one before. Never write the same movement twice, never write "continues", "keeps", "still", "again".
"things": every object, piece of furniture or place this movement touches or names, copied from "Scene has". Body parts are not things.
Use ONLY what "Scene has" lists. Never add a new object, never move the person to another place. If the line needs something that is not in the scene, leave that part out.
"after": the still pose when it is done. It shows the result, so it differs from "First".
"sounds": one or two quiet sounds these movements make in this place. No speech, no music.
"en" is plain English, one short sentence, only what a camera can see. "ko" is the same in short natural Korean, Hangul only, no Chinese characters.

Example.
Scene has: a man; a dark jacket; a wooden chair
First: He stands beside the chair wearing the dark jacket, one hand on its lapel.
Line: 남자가 재킷을 벗어 의자에 건다
{"moves":[{"en":"He pulls the jacket off his left shoulder.","ko":"재킷을 왼쪽 어깨에서 벗겨 낸다.","things":["a dark jacket"]},{"en":"He slides both arms out of the sleeves.","ko":"두 팔을 소매에서 뺀다.","things":["a dark jacket"]},{"en":"He hangs the jacket over the back of the chair.","ko":"재킷을 의자 등받이에 건다.","things":["a dark jacket","a wooden chair"]}],"after":{"en":"He stands in his shirt with one hand resting on the jacket on the chair.","ko":"셔츠 차림으로 서서 의자에 걸린 재킷에 한 손을 얹고 있다."},"sounds":[{"en":"fabric rustling","ko":"옷감 스치는 소리"}]}`;
const LINE_SYSTEM = `Translate one Korean sentence about a movement in a video into one short plain English sentence that says only what a camera can see. Return JSON only: {"en":string,"things":[string]}. "things": every object, piece of furniture or place the sentence names (body parts are not things).`;

const STOP = new Set(['the', 'his', 'her', 'their', 'and', 'with', 'into', 'from', 'him', 'she', 'that', 'this', 'its', 'for', 'one', 'two', 'both']);
const BODY = new Set(['hand', 'hands', 'head', 'eye', 'eyes', 'arm', 'arms', 'lip', 'lips', 'mouth', 'shoulder', 'shoulders', 'face', 'finger', 'fingers', 'knee', 'knees', 'leg', 'legs', 'body', 'gaze', 'chest', 'back', 'foot', 'feet', 'hair', 'neck', 'chin', 'elbow', 'forearm', 'palm', 'wrist', 'waist', 'hip', 'hips', 'brow', 'forehead', 'lap', 'torso', 'thumb']);
const stem = word => word.replace(/(ies)$/, 'y').replace(/(es|s)$/, '');
const words = value => new Set(String(value).toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter(word => word.length > 2 && !STOP.has(word)).map(stem));
const alike = (a, b) => { const x = words(a), y = words(b); let same = 0; for (const word of x) if (y.has(word)) same++; return same / Math.max(1, Math.min(x.size, y.size)); };
const LINE_END_SYSTEM = `Translate one Korean sentence about a movement in a video into one short plain English sentence that says only what a camera can see. The sentence replaces one of three movements done in order. Return JSON only: {"en":string,"things":[string],"afterEn":string,"afterKo":string}. "things": every object, piece of furniture or place the sentence names (body parts are not things). "afterEn": one plain English sentence for the last instant, once all three movements are done: where the person is, the pose, and where each thing that was held or moved now is. It must agree with the movements and must not repeat the first instant. "afterKo": the same sentence in natural Korean, Hangul only.`;
const hangul = value => /[가-힣]/.test(value) && !/[一-鿿぀-ヿA-Za-z]/.test(value);
const bodyOnly = value => { const all = [...words(value)]; return all.length > 0 && all.every(word => BODY.has(word) || ['left', 'right', 'upper', 'lower'].includes(word)); };
// A thing counts as present when it shares its main word with an item of the scene.
export function unknownThings(things, has) {
  const known = has.map(item => words(item.en)), extra = [];
  for (const raw of things || []) {
    const thing = text(raw, 80); if (!thing || bodyOnly(thing)) continue;
    const own = [...words(thing)].filter(word => !BODY.has(word)); if (!own.length) continue;
    if (!known.some(set => own.some(word => set.has(word))) && !extra.includes(thing)) extra.push(thing);
  }
  return extra;
}
export function videoMoveTimes(seconds) {
  const total = Math.max(2, Math.floor(Number(seconds || 5) * 2) / 2), half = value => Math.max(0.5, Math.round(value * 2) / 2);
  const a = half(total * 0.3), b = Math.max(a + 0.5, half(total * 0.7));
  return [[0, a], [a, b], [b, total]];
}
const sentence = value => { const clean = text(value, 400).replace(/[.。]+$/, ''); return clean ? clean + '.' : ''; };
const lower = value => value ? value.charAt(0).toLowerCase() + value.slice(1) : '';
// The sentence the video model receives. Built here so the times and the order never depend on the AI.
export function composeVideoMovesPrompt(plan) {
  const camera = VIDEO_MOVE_CAMERAS[plan.camera] || VIDEO_MOVE_CAMERAS.fixed, times = videoMoveTimes(plan.seconds);
  const sounds = (plan.sounds || []).map(item => text(item.en, 120).replace(/[.]+$/, '')).filter(Boolean);
  return [camera.en, sentence(plan.scene), `In the first instant ${lower(sentence(plan.first?.en))}`,
    ...(plan.moves || []).slice(0, 3).map((move, index) => `${times[index][0]}-${times[index][1]} s: ${lower(sentence(move.en))}`),
    `In the last instant ${lower(sentence(plan.after?.en))}`, 'The person never looks into the lens.', 'Nobody speaks in this video.',
    `Sound: ${[...sounds, 'no background music'].join(', ')}.`].filter(Boolean).join(' ').slice(0, 4000);
}
function checkMoves(out, first, has) {
  const faults = [];
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) if (alike(out.moves[i].en, out.moves[j].en) >= 0.7) faults.push(`movements ${i + 1} and ${j + 1} say the same thing`);
  if (alike(first, out.after.en) >= 0.85) faults.push('"after" is the same as "First"');
  if (out.moves.some(move => /\b(continues?|keeps?|still|again)\b/i.test(move.en))) faults.push('a movement only continues');
  if ([...out.moves, out.after, ...out.sounds].some(row => !hangul(row.ko))) faults.push('a "ko" text is not clean Hangul');
  if ([...out.moves, out.after, ...out.sounds].some(row => /[가-힣]/.test(row.en) || !text(row.en, 400))) faults.push('an "en" text is empty or has Korean in it');
  const extra = [...new Set(out.moves.flatMap(move => unknownThings(move.things, has)))];
  if (extra.length) faults.push(`not in the scene: ${extra.join(', ')}`);
  return faults;
}
const cleanPair = (value, max = 300) => ({ en: text(value?.en, max), ko: text(value?.ko, max) });
function readHas(value) {
  if (!Array.isArray(value)) return null;
  const list = value.map(item => cleanPair(item, 80)).filter(item => item.en).slice(0, 12);
  return list.length ? list : null;
}

export function createVideoMovesService({ runtime, askBrain = null, chooseBrain = null } = {}) {
  let busy = false;
  async function brainFor(want) {
    const chosen = chooseBrain ? await chooseBrain() : { kind: 'none' };
    const paid = chosen.kind === 'paid' && askBrain, modelId = chosen.kind === 'local' ? chosen.modelId : chosen.local?.ready ? chosen.local.modelId : null;
    // A signed-in paid AI writes by default; the person may name another signed-in one, or this PC's AI.
    const provider = paid ? (chosen.connected.includes(want) ? want : chosen.provider) : '';
    if (want === 'local' && modelId) return { kind: 'local', modelId, name: 'local' };
    if (paid) return { kind: 'paid', provider, name: PAID_NAMES[provider] || provider };
    if (modelId) return { kind: 'local', modelId, name: 'local' };
    throw fail(409, 'No AI is ready to write. Prepare the AI on this PC in Settings, or connect a paid AI.', 'no-ai');
  }
  async function ask(brain, { system, prompt, schema, maxTokens, grounded = false, signal }) {
    if (brain.kind === 'paid') return (await askBrain({ system, prompt, schema, maxTokens, signal, provider: brain.provider })).data;
    return runtime.generate({ modelId: brain.modelId, schema, maxTokens, signal, unloadAfter: true, ...(grounded ? { samplingProfile: 'grounded' } : {}),
      messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] });
  }
  async function status() {
    const chosen = chooseBrain ? await chooseBrain() : { kind: 'none' };
    const connected = chosen.kind === 'paid' ? chosen.connected : [];
    return { paid: connected.map((id, index) => ({ id, name: PAID_NAMES[id] || id, recommended: index === 0 })), local: { ready: chosen.kind === 'local' || chosen.local?.ready === true }, busy,
      cameras: Object.entries(VIDEO_MOVE_CAMERAS).map(([id, value]) => ({ id, ko: value.ko, en: value.en })) };
  }
  // picture: the words that describe the chosen picture. given: what the person chose for a video without a picture.
  async function plan(body = {}, signal) {
    if (!plain(body)) throw fail(400, 'Provide the line to split.');
    const line = text(body.line, 600), picture = text(body.picture, 4000), given = text(body.given, 1200), way = body.way === 'text' ? 'text' : 'picture';
    const seconds = Number(body.seconds) > 0 ? Math.min(20, Number(body.seconds)) : 5, camera = VIDEO_MOVE_CAMERAS[body.camera] ? body.camera : 'fixed';
    if (!line) throw fail(400, 'Write one line about what happens.', 'no-line');
    let has = readHas(body.has), first = plain(body.first) ? cleanPair(body.first) : null, place = plain(body.place) ? cleanPair(body.place) : null;
    if ((!has || !first?.en) && !(way === 'picture' ? picture : given + line)) throw fail(400, 'Say what is in the picture first.', 'no-scene');
    if (busy) throw fail(409, 'Another line is being split. Wait for it to finish.', 'video-moves-busy');
    busy = true;
    try {
      const brain = await brainFor(text(body.brain, 20));
      if (!has || !first?.en) {
        const source = way === 'picture' ? `Text that describes the picture:\n${picture}` : `Chosen for the scene: ${given || '(nothing)'}\nThe line about what happens (use it only for who is there and what they hold): ${line}`;
        const read = await ask(brain, { system: HAS_SYSTEM, prompt: source, schema: structuredClone(hasSchema), maxTokens: 900, grounded: true, signal });
        has = readHas(read?.has); first = cleanPair(read?.first); place = cleanPair(read?.place);
        for (const item of [...(has || []), first, place]) if (item.ko && !hangul(item.ko)) item.ko = '';
        if (!has || !first.en) throw fail(502, 'The AI could not list what is in the scene. Try again.', 'invalid-ai-output');
      }
      const scene = way === 'text' ? text(place?.en, 400) : '';
      const base = `Scene has: ${has.map(item => item.en).join('; ')}\nFirst: ${first.en}\nLine: ${line}`;
      let out = null, faults = ['none tried'], tries = 0, previous = '';
      while (tries < 3 && faults.length) {
        tries++;
        const system=way==='text' && !previous?await referenceFor(MOVES_SYSTEM,{task:'video',text:line+' '+given},signal):MOVES_SYSTEM;
        out = await ask(brain, { system, prompt: base + (previous ? `\n\nYour last answer was rejected: ${previous}. Write it again without that fault.` : ''), schema: structuredClone(movesSchema), maxTokens: 1100, signal });
        if (!plain(out) || !Array.isArray(out.moves) || out.moves.length !== 3 || !plain(out.after) || !Array.isArray(out.sounds)) { faults = ['not the asked shape']; previous = faults[0]; continue; }
        faults = checkMoves(out, first.en, has); previous = faults.join('; ');
      }
      if (!out || faults.includes('not the asked shape')) throw fail(502, 'The AI could not split the line. Try again.', 'invalid-ai-output');
      const moves = out.moves.map(move => ({ ...cleanPair(move), extra: unknownThings(move.things, has) }));
      const result = { way, line, seconds, camera, has, place: place?.en ? place : null, first, scene, moves, after: cleanPair(out.after), sounds: out.sounds.map(item => cleanPair(item, 120)).filter(item => item.en),
        times: videoMoveTimes(seconds), tries, faults, brain: { kind: brain.kind, name: brain.name, ...(brain.provider ? { provider: brain.provider } : {}) } };
      return { ...result, prompt: composeVideoMovesPrompt(result) };
    } finally { busy = false; }
  }
  // One edited Korean movement → its English, checked against the scene.
  async function line(body = {}, signal) {
    const ko = text(body?.ko, 300), has = readHas(body?.has) || [];
    if (!ko) throw fail(400, 'Write the movement.', 'no-line');
    if (busy) throw fail(409, 'Another line is being split. Wait for it to finish.', 'video-moves-busy');
    busy = true;
    try {
      const brain = await brainFor(text(body.brain, 20));
      // With the other moves at hand the last instant is rewritten too, so an edited move cannot leave an end pose that contradicts it.
      const around = Array.isArray(body.moves) && body.moves.length === 3 && Number.isInteger(body.index) && body.index >= 0 && body.index < 3 ? body.moves.map(move => text(move?.en, 300)) : null, first = text(body.first?.en, 300);
      const context = around ? `${first ? `First instant: ${first}\n` : ''}${around.map((move, at) => `Movement ${at + 1}: ${at === body.index ? '(the sentence below)' : move}`).join('\n')}\n` : '';
      const out = await ask(brain, { system: around ? LINE_END_SYSTEM : LINE_SYSTEM, prompt: (has.length ? `The scene has: ${has.map(item => item.en).join('; ')}\n` : '') + context + `Sentence: ${ko}`, schema: structuredClone(around ? lineEndSchema : lineSchema), maxTokens: around ? 500 : 300, grounded: true, signal });
      const en = text(out?.en, 300); if (!en || /[가-힣]/.test(en)) throw fail(502, 'The AI could not read that line. Try again.', 'invalid-ai-output');
      const afterEn = around ? text(out?.afterEn, 300) : '', afterKo = around ? text(out?.afterKo, 300) : '';
      return { en, ko, extra: has.length ? unknownThings(out.things, has) : [], ...(afterEn && !/[가-힣]/.test(afterEn) && hangul(afterKo) ? { after: { en: afterEn, ko: afterKo } } : {}) };
    } finally { busy = false; }
  }
  function compose(body = {}) {
    if (!plain(body) || !Array.isArray(body.moves) || body.moves.length !== 3 || !plain(body.first) || !plain(body.after)) throw fail(400, 'Provide the first pose, three movements and the last pose.');
    const value = { camera: VIDEO_MOVE_CAMERAS[body.camera] ? body.camera : 'fixed', seconds: Number(body.seconds) > 0 ? Math.min(20, Number(body.seconds)) : 5, scene: text(body.scene, 400),
      first: cleanPair(body.first), moves: body.moves.map(move => cleanPair(move)), after: cleanPair(body.after), sounds: (Array.isArray(body.sounds) ? body.sounds : []).slice(0, 3).map(item => cleanPair(item, 120)) };
    if (!value.first.en || value.moves.some(move => !move.en) || !value.after.en) throw fail(400, 'Every line needs its English text.');
    return { prompt: composeVideoMovesPrompt(value), times: videoMoveTimes(value.seconds) };
  }
  async function handle({ method, path, body = {}, signal }) {
    if (path !== PREFIX && !path.startsWith(PREFIX + '/')) return null;
    if (path === PREFIX + '/status' && method === 'GET') return { data: await status() };
    if (path === PREFIX && method === 'POST') return { data: await plan(body, signal) };
    if (path === PREFIX + '/line' && method === 'POST') return { data: await line(body, signal) };
    if (path === PREFIX + '/compose' && method === 'POST') return { data: compose(body) };
    throw fail(405, 'This video moves action does not support that method.');
  }
  return { status, plan, line, compose, handle };
}
