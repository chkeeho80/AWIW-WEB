export const CHARACTER_AGE_MIN = 18, CHARACTER_AGE_MAX = 80, CHARACTER_HEIGHT_MIN = 140, CHARACTER_HEIGHT_MAX = 210;
const option = (field, value, prompt) => ({ value, labelKey: `characterStudio.option.${field}.${value}`, prompt });
const field = (key, entries) => ({ key, labelKey: `characterStudio.appearance.${key}`, options: entries.map(([value, prompt]) => option(key, value, prompt)) });

export const APPEARANCE_GROUPS = [
  { key: 'identity', labelKey: 'characterStudio.group.identity', fields: [
    field('gender', [['male', 'man'], ['female', 'woman'], ['nonbinary', 'androgynous person']]),
    // Every age from 18 to 80, chosen from the list or typed: a character is always an adult.
    field('age', Array.from({ length: CHARACTER_AGE_MAX - CHARACTER_AGE_MIN + 1 }, (_, index) => { const age = CHARACTER_AGE_MIN + index; return [String(age), `${age} years old`]; })),
    field('heritage', [['korean', 'Korean'], ['eastAsian', 'East Asian'], ['southAsian', 'South Asian'], ['black', 'Black'], ['white', 'White'], ['latino', 'Latino'], ['middleEastern', 'Middle Eastern'], ['mixed', 'mixed heritage']]),
  ] },
  { key: 'body', labelKey: 'characterStudio.group.body', fields: [
    // Every height from 140 to 210 cm, chosen from the list or typed.
    field('height', Array.from({ length: CHARACTER_HEIGHT_MAX - CHARACTER_HEIGHT_MIN + 1 }, (_, index) => { const height = CHARACTER_HEIGHT_MIN + index; return [String(height), `${height} cm tall`]; })),
    field('bodyType', [['slim', 'slim build'], ['average', 'average build'], ['athletic', 'athletic muscular build with broad shoulders and natural body proportions'], ['muscular', 'heavily muscular build: big, clearly defined chest, broad shoulders and wide back, thick muscular arms, deep defined six-pack abs, low body fat, natural proportions'], ['curvy', 'curvy build'], ['stocky', 'stocky build']]),
    field('skinTone', [['fair', 'fair skin'], ['light', 'light skin'], ['medium', 'medium skin'], ['tan', 'tan skin'], ['brown', 'brown skin'], ['deep', 'deep dark skin']]),
    field('skinDetails', [['natural', 'clean, clear, smooth skin with subtle natural detail'], ['freckles', 'light freckles across the nose and cheeks'], ['beautyMark', 'a small beauty mark on the left cheek'], ['lightScars', 'a few subtle healed facial scars']]),
  ] },
  { key: 'face', labelKey: 'characterStudio.group.face', fields: [
    field('faceShape', [['oval', 'oval face'], ['round', 'round face'], ['angular', 'angular face with a defined jaw'], ['heart', 'heart-shaped face'], ['long', 'long face']]),
    field('eyes', [['almond', 'almond-shaped eyes'], ['round', 'round eyes'], ['monolid', 'monolid eyes'], ['hooded', 'hooded eyes']]),
    field('eyeColor', [['brown', 'brown eyes'], ['darkBrown', 'dark brown eyes'], ['black', 'near-black eyes'], ['blue', 'blue eyes'], ['green', 'green eyes'], ['hazel', 'hazel eyes']]),
    field('brows', [['straight', 'straight eyebrows'], ['soft', 'soft natural eyebrows'], ['arched', 'arched eyebrows'], ['thick', 'thick eyebrows']]),
    field('nose', [['balanced', 'a balanced natural nose'], ['straight', 'a straight nose'], ['rounded', 'a softly rounded nose'], ['defined', 'a defined nose bridge']]),
    field('lips', [['natural', 'natural lips'], ['thin', 'thin lips'], ['full', 'full lips']]),
  ] },
  { key: 'hair', labelKey: 'characterStudio.group.hair', fields: [
    field('hairStyle', [['shortTextured', 'short textured hair with a natural fringe'], ['shortNeat', 'neat short hair'], ['buzz', 'buzz cut'], ['medium', 'medium-length hair'], ['bob', 'bob haircut'], ['longStraight', 'long straight hair'], ['longWavy', 'long wavy hair'], ['curly', 'curly hair'], ['bald', 'bald head']]),
    field('hairColor', [['black', 'black'], ['darkBrown', 'dark brown'], ['brown', 'brown'], ['blonde', 'blonde'], ['red', 'red'], ['gray', 'gray'], ['silver', 'silver']]),
    field('facialHair', [['cleanShaven', 'a clean-shaven face'], ['stubble', 'light facial stubble'], ['shortBeard', 'a neat short beard']]),
  ] },
  { key: 'presentation', labelKey: 'characterStudio.group.presentation', fields: [
    field('outfit', [['swimwear', 'only plain black speedo swim briefs, bare chest'], ['tankShorts', 'a plain charcoal sleeveless athletic tank top and plain black mid-thigh athletic shorts, with shoulders and arms unobstructed and no outerwear or extra layers'], ['charcoalSports', 'plain charcoal athletic T-shirt and black athletic shorts'], ['whiteCasual', 'plain white casual shirt and black trousers'], ['blackCasual', 'plain black T-shirt and blue jeans'], ['smartCasual', 'simple smart casual clothing'], ['streetwear', 'plain relaxed streetwear']]),
    field('style', [['photoreal', 'photorealistic editorial photograph, clean and clear natural skin'], ['cinematic', 'cinematic realistic photograph with soft film lighting'], ['illustration', 'polished digital character illustration'], ['anime', 'clean detailed anime character art'], ['threeD', 'stylized 3D character render']]),
  ] },
];

// The moods a character's display picture can be made in (see the canvas cover maker), and how many made ones are kept.
export const CHARACTER_COVER_THEMES = ['normal', 'fun', 'sensual'];
export const CHARACTER_COVER_LIMIT = 30;
// The models a new face can be made with. Krea2 is no longer offered: it would not keep to the reference framing (the face
// alone, no body); characters that were set to it still load.
export const CHARACTER_RECIPE_IDS = ['z-image-turbo', 'moss-image-sft', 'flux3-image-klein'];
const CHARACTER_STORED_RECIPE_IDS = [...CHARACTER_RECIPE_IDS, 'krea2-turbo'];
// The views every character has. (The two side profiles of an earlier version are no longer made: a turned face comes from the
// angle set, which shows every turn; old profiles stay readable as history.)
export const CHARACTER_BASE_REFERENCE_ROLES = Object.freeze(['portrait', 'front', 'back', 'fullbody', 'fullbodyBack']);
// Further references a scene can take after: a smile, a face caught mid-word, the person seated, the hands. Optional, made from
// the views above and used where a shot asks for them (a smiling cut, a talking close-up, a seat, hands in frame).
export const CHARACTER_EXPRESSION_REFERENCE_ROLES = Object.freeze(['smile', 'talking', 'seated', 'hands']);
// The seven views show the person in swimwear only, so that the body is one body in every view (it is set once, in the upper-body
// front view, and every other view is turned or widened from it) and no clothes of the reference follow the person into a scene;
// what they wear belongs to the scene. The two optional views are the full nude body, which the person makes from the full-body ones.
// (The shirtless and swimwear views of an earlier version are kept readable as old receipts.)
export const CHARACTER_FIGURE_REFERENCE_ROLES = Object.freeze(['shirtlessFront', 'shirtlessBack', 'swimFront', 'swimBack']);
export const CHARACTER_BODY_REFERENCE_ROLES = Object.freeze(['bodyFront', 'bodyBack']);
export const CHARACTER_PRIMARY_REFERENCE_ROLES = Object.freeze([...CHARACTER_BASE_REFERENCE_ROLES, ...CHARACTER_EXPRESSION_REFERENCE_ROLES, ...CHARACTER_BODY_REFERENCE_ROLES]);
export const CHARACTER_LEGACY_REFERENCE_ROLES = Object.freeze(['profileLeft', 'profileRight', 'left', 'right', ...CHARACTER_FIGURE_REFERENCE_ROLES]);
// Active authoring is seven identity views plus two optional body views. Old
// three-quarter receipts remain parseable for history and file ownership only.
export const CHARACTER_REFERENCE_ROLES = CHARACTER_PRIMARY_REFERENCE_ROLES;
export const CHARACTER_STORED_REFERENCE_ROLES = Object.freeze([...CHARACTER_PRIMARY_REFERENCE_ROLES, ...CHARACTER_LEGACY_REFERENCE_ROLES]);
export const CHARACTER_REFERENCE_HISTORY_LIMIT = 12;
export const CHARACTER_REFERENCE_PROMPT_HISTORY_LIMIT = 12;
export const CHARACTER_GENERATION_DIMENSIONS = Object.freeze({ min: 512, max: 2048, step: 64 });
export const CHARACTER_GENERATION_DEFAULTS = Object.freeze({ width: 1024, height: 1536 });
const defaults = { gender: 'male', age: '22', heritage: 'korean', height: '180', bodyType: 'athletic', skinTone: 'light', skinDetails: 'natural', faceShape: 'oval', eyes: 'almond', eyeColor: 'darkBrown', brows: 'straight', nose: 'balanced', lips: 'natural', hairStyle: 'shortTextured', hairColor: 'black', facialHair: 'cleanShaven', outfit: 'charcoalSports', style: 'photoreal' };
const fields = APPEARANCE_GROUPS.flatMap(group => group.fields);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
export const CHARACTER_PLACE_LIMIT = 12, CHARACTER_PLACE_PICTURES = 4;
const placeText = (value, limit) => typeof value === 'string' ? value.replace(/[\0]+/g, '').replace(/[\r\n]+/g, ' ').trim().slice(0, limit) : '';
export function characterPlaces(value) {
  const seen = new Set();
  return (Array.isArray(value) ? value : []).filter(row => row && typeof row === 'object' && identifier(row.id) && placeText(row.name, 80) && !seen.has(row.id) && seen.add(row.id)).slice(0, CHARACTER_PLACE_LIMIT)
    .map(row => ({ id: row.id, name: placeText(row.name, 80), note: placeText(row.note, 600),
      pictures: placePictures(row.pictures),
      // Earlier versions of the place (what it held before it was replaced or refined), newest first, to go back to.
      ...(Array.isArray(row.history) && row.history.length ? { history: row.history.filter(item => item && typeof item === 'object').slice(0, CHARACTER_PLACE_HISTORY).map(item => ({ at: placeText(item.at, 40), pictures: placePictures(item.pictures) })).filter(item => item.pictures.length) } : {}),
      ...(row.archived === true ? { archived: true } : {}) }))
    .filter(row => row.pictures.length); }
// A place picture is kept wide (16:9, large): the picture of the place. Its upright parts ("tall", 9:16) are cut from it — a short
// takes those — each with where in it it lies (box: x, y, w, h as parts of the wide one) and what it shows. "source" is the
// picture it was made from when that was not wide (an upright photo widened by drawing on to its sides).
export const CHARACTER_PLACE_TALL = 6, CHARACTER_PLACE_HISTORY = 6;
// Scene outfits: what this person wears in a given scene ("a white towel around the waist, wet hair, barefoot"), each with a
// full-body picture of them in it made from their approved full-body view. The base views stay in swimwear; a shoot or a
// realization picks an outfit so the video model dresses them from that picture. "tries" keeps the earlier takes to go back to;
// "pending" is the generation being made (its request, to read back).
export const CHARACTER_OUTFIT_LIMIT = 12, CHARACTER_OUTFIT_TRIES = 6;
const outfitPicture = item => item && typeof item === 'object' && identifier(item.assetId) ? { assetId: item.assetId, ...(Number.isInteger(item.width) && item.width > 0 ? { width: item.width } : {}), ...(Number.isInteger(item.height) && item.height > 0 ? { height: item.height } : {}), ...(Number.isFinite(item.score) ? { score: Math.round(item.score * 1000) / 1000 } : {}) } : null;
export function characterOutfits(value) {
  const seen = new Set();
  return (Array.isArray(value) ? value : []).filter(row => row && typeof row === 'object' && identifier(row.id) && placeText(row.name, 60) && !seen.has(row.id) && seen.add(row.id)).slice(0, CHARACTER_OUTFIT_LIMIT)
    .map(row => { const picture = outfitPicture(row), pending = row.pending && typeof row.pending === 'object' && /^[0-9a-f-]{36}$/.test(row.pending.requestId || '') && identifier(row.pending.environmentId) ? row.pending : null;
      return { id: row.id, name: placeText(row.name, 60), wear: placeText(row.wear, 300), ...(picture || {}), ...(picture && row.approved === true ? { approved: true } : {}),
        tries: (Array.isArray(row.tries) ? row.tries : []).map(outfitPicture).filter(Boolean).slice(-CHARACTER_OUTFIT_TRIES),
        ...(pending ? { pending: { requestId: pending.requestId, environmentId: pending.environmentId, status: placeText(pending.status, 20) || 'running', ...(identifier(pending.nativeId) ? { nativeId: pending.nativeId } : {}), ...(identifier(pending.promptId) ? { promptId: pending.promptId } : {}), ...(placeText(pending.error, 300) ? { error: placeText(pending.error, 300) } : {}), ...(Number.isInteger(pending.attempt) && pending.attempt > 0 ? { attempt: Math.min(pending.attempt, 9) } : {}), ...(Number.isInteger(pending.since) && pending.since >= 0 ? { since: pending.since } : {}), ...(pending.auto === false ? { auto: false } : {}), createdAt: placeText(pending.createdAt, 40) } } : {}),
        createdAt: placeText(row.createdAt, 40) }; }); }
function placePictures(value) {
  const box = item => Array.isArray(item) && item.length === 4 && item.every(number => Number.isFinite(number) && number >= 0 && number <= 1) ? item.map(number => Math.round(number * 10000) / 10000) : null;
  return (Array.isArray(value) ? value : []).filter(item => item && typeof item === 'object' && identifier(item.assetId)).slice(0, CHARACTER_PLACE_PICTURES).map(item => ({ assetId: item.assetId,
    ...(placeText(item.view, 60) ? { view: placeText(item.view, 60) } : {}), ...(identifier(item.source) ? { source: item.source } : {}),
    ...(Array.isArray(item.tall) && item.tall.length ? { tall: item.tall.filter(row => row && typeof row === 'object' && identifier(row.assetId)).slice(0, CHARACTER_PLACE_TALL).map(row => ({ assetId: row.assetId, ...(placeText(row.label, 60) ? { label: placeText(row.label, 60) } : {}), ...(box(row.box) ? { box: box(row.box) } : {}) })) } : {}) })); }
const clone = value => JSON.parse(JSON.stringify(value));
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_ITEMS = 64;
const MAX_STORED_ITEMS = 1024;
const MAX_RECORDS = 128;
const fail = message => new Error(`Character Studio: ${message}`);
const now = () => new Date().toISOString();
const id = () => globalThis.crypto.randomUUID();
export const characterIsDeleted = value => typeof value?.deletedAt === 'string' && Number.isFinite(Date.parse(value.deletedAt));
export const characterIsPurged = value => typeof value?.purgedAt === 'string' && Number.isFinite(Date.parse(value.purgedAt));

export function normalizeCharacterLoras(rows = []) {
  if (!Array.isArray(rows) || rows.length > 64) throw fail('Choose at most 64 LoRAs.');
  return rows.map(row => {
    if (!plain(row) || Object.keys(row).some(key => !['name', 'strengthModel', 'strengthClip'].includes(key))
      || typeof row.name !== 'string' || !row.name || row.name.length > 1024 || /[:\x00-\x1f\x7f]|^[\\/]/.test(row.name)
      || row.name.split(/[\\/]/).some(part => ['', '.', '..'].includes(part))) throw fail('Choose LoRA filenames from the installed catalog.');
    const strengthModel = row.strengthModel === undefined ? 1 : row.strengthModel, strengthClip = row.strengthClip === undefined ? 1 : row.strengthClip;
    if ([strengthModel, strengthClip].some(value => typeof value !== 'number' || !Number.isFinite(value) || value < -20 || value > 20)) throw fail('LoRA strengths must be between -20 and 20.');
    return { name: row.name, strengthModel, strengthClip };
  });
}

export function normalizeCharacterGeneration(value = {}, { dimensions = CHARACTER_GENERATION_DIMENSIONS } = {}) {
  if (!plain(value) || Object.keys(value).some(key => !['width', 'height', 'loras'].includes(key))) throw fail('Invalid character generation settings.');
  const result = { width: value.width ?? CHARACTER_GENERATION_DEFAULTS.width, height: value.height ?? CHARACTER_GENERATION_DEFAULTS.height, loras: normalizeCharacterLoras(value.loras) };
  if (!dimensions || ![dimensions.min, dimensions.max, dimensions.step].every(Number.isSafeInteger) || dimensions.step < 1
    || ['width', 'height'].some(key => !Number.isSafeInteger(result[key]) || result[key] < dimensions.min || result[key] > dimensions.max || result[key] % dimensions.step !== 0)) throw fail('Choose image dimensions supported by the current catalog.');
  return result;
}

function appearance(value = {}, strict = false) {
  if (!plain(value)) { if (strict) throw fail('Invalid appearance.'); value = {}; }
  if (strict && Object.keys(value).some(key => !fields.some(item => item.key === key))) throw fail('Unknown appearance field.');
  return Object.fromEntries(fields.map(item => {
    const selected = value[item.key];
    if (strict && selected !== undefined && !item.options.some(row => row.value === selected)) throw fail(`Invalid ${item.key} option.`);
    return [item.key, item.options.some(row => row.value === selected) ? selected : defaults[item.key]];
  }));
}

function boundedJson(value, depth = 0) {
  if (depth > 16) throw fail('The saved data is too deeply nested.');
  if (value === null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.length <= 32000) return value;
  if (Array.isArray(value) && value.length <= 256) return value.map(item => boundedJson(item, depth + 1));
  if (plain(value) && Object.keys(value).length <= 128) return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined).map(([key, item]) => {
    if (['__proto__', 'prototype', 'constructor'].includes(key) || key.length > 100) throw fail('Invalid saved data key.');
    return [key, boundedJson(item, depth + 1)];
  }));
  throw fail('Invalid or oversized saved data.');
}

function record(value) {
  if (!plain(value)) throw fail('Invalid image or job receipt.');
  const result = boundedJson(value);
  for (const key of ['id', 'assetId', 'sourceId', 'environmentId', 'requestId', 'promptId', 'nativeId', 'previousCanonicalId', 'sourceCharacterId']) {
    if (result[key] !== undefined && result[key] !== '' && !identifier(result[key])) throw fail(`Invalid receipt ${key}.`);
  }
  if (result.url !== undefined && (typeof result.url !== 'string' || !/^\/api\/[A-Za-z0-9_/?=&%.,+~!-]+$/.test(result.url))) throw fail('Use an existing local image URL.');
  if (result.fileIndex !== undefined && (!Number.isSafeInteger(result.fileIndex) || result.fileIndex < 0 || result.fileIndex > 99)) throw fail('Invalid image output index.');
  for (const key of ['width', 'height']) if (result[key] !== undefined && result[key] !== null && (!Number.isSafeInteger(result[key]) || result[key] < 0 || result[key] > 65536)) throw fail('Invalid image dimensions.');
  if (result.approved !== undefined && typeof result.approved !== 'boolean') throw fail('Invalid reference review state.');
  return result;
}

/** A local character draft keeps asset IDs and exact request receipts, never image bytes. */
export function createCharacterDraft(overrides = {}) {
  return normalizeCharacterDraft({ version: 1, id: id(), name: '', environmentId: '', candidateRecipeId: 'z-image-turbo', candidatePrompt: '', candidates: [], canonicalId: '', references: {}, referenceHistory: {}, generation: {}, referenceGeneration: {}, referencePrompts: {}, jobs: [], updatedAt: now(), ...overrides, appearance: { ...defaults, outfit: 'swimwear', ...overrides.appearance } });
}

/** A version starts from one representative source, never the source's outputs. */
export function createCharacterVariant(source, overrides = {}) {
  const original = normalizeCharacterDraft(source);
  if (characterIsDeleted(original)) throw fail('Restore this character before creating a variation.');
  const representative = original.candidates.find(row => row.assetId === original.canonicalId);
  if (!representative) throw fail('Choose a representative before creating a new version.');
  const sourceImage = { assetId: representative.assetId, origin: 'assets', versionSource: true, sourceCharacterId: original.id,
    sourceAssetId: representative.assetId, ...Object.fromEntries(['sourceId', 'name', 'width', 'height'].filter(key => representative[key] !== undefined).map(key => [key, representative[key]])) };
  const result = { name: original.name, appearance: clone(original.appearance), environmentId: original.environmentId,
    candidateRecipeId: original.candidateRecipeId, generation: clone(original.generation), referenceGeneration: clone(original.referenceGeneration),
    ...overrides, version: 1, id: overrides.id || id(), parentId: original.id, lifecycleVersion: 0, candidatePrompt: '',
    candidates: [sourceImage], canonicalId: representative.assetId, references: {}, referenceHistory: {}, referencePrompts: {}, jobs: [], updatedAt: now(), saveKind: 'auto' };
  if (result.id === original.id) throw fail('A variation needs a new character identity.');
  return normalizeCharacterDraft(result);
}

const characterAssetIds = character => new Set([character?.canonicalId, ...(character?.sourceAssetIds || []), ...(character?.candidates || []).map(row => row.assetId),
  ...Object.values(character?.references || {}).filter(Boolean).map(row => row.assetId),
  ...Object.values(character?.referenceHistory || {}).flat().map(row => row.assetId), ...(character?.jobs || []).map(row => row.assetId)].filter(identifier));

/** Display/execution projection only: old copied rows remain in the saved owner. */
export function characterInheritedAssetIds(character, characters = []) {
  const inherited = new Set(), own = new Set((character?.jobs || []).filter(row => row.status === 'complete').map(row => row.assetId).filter(identifier));
  const rows = new Map(characters.map(row => [row.id, row])), visited = new Set([character?.id]);
  let parentId = character?.parentId;
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId); const parent = rows.get(parentId); if (!parent) break;
    for (const assetId of characterAssetIds(parent)) if (!own.has(assetId)) inherited.add(assetId);
    parentId = parent.parentId;
  }
  for (const row of character?.candidates || []) if (row.versionSource === true) inherited.add(row.assetId);
  return inherited;
}

export function characterVersionView(character, characters = []) {
  if (!character) return character;
  const inherited = characterInheritedAssetIds(character, characters), keep = row => row && !inherited.has(row.assetId);
  return { ...character,
    candidates: (character.candidates || []).filter(row => row.assetId === character.canonicalId || keep(row)).map(row => inherited.has(row.assetId) ? {
      assetId: row.assetId, origin: 'assets', versionSource: true, sourceCharacterId: character.parentId,
      ...Object.fromEntries(['sourceId', 'name', 'width', 'height'].filter(key => row[key] !== undefined).map(key => [key, row[key]])),
    } : row),
    references: Object.fromEntries(CHARACTER_REFERENCE_ROLES.map(role => [role, keep(character.references?.[role]) ? character.references[role] : null])),
    referenceHistory: Object.fromEntries(CHARACTER_REFERENCE_ROLES.map(role => [role, (character.referenceHistory?.[role] || []).filter(keep)])),
    referencePrompts: Object.fromEntries(CHARACTER_REFERENCE_ROLES.map(role => [role, character.referencePrompts?.[role] || ''])),
    referenceGeneration: Object.fromEntries(CHARACTER_REFERENCE_ROLES.map(role => [role, character.referenceGeneration?.[role]])),
    jobs: (character.jobs || []).filter(row => !inherited.has(row.assetId) && (row.kind !== 'reference' || CHARACTER_REFERENCE_ROLES.includes(row.role))),
  };
}

export function characterVersionNeedsRepresentative(character, characters = []) {
  return Boolean(character?.parentId && characterVersionView(character, characters)?.candidates.find(row => row.assetId === character.canonicalId)?.versionSource);
}

/** Keep only the identity fence needed to reject an old browser/import resurrecting a purged record. */
export function createPurgedCharacter(source, purgedAt = now(), lifecycleVersion = (source?.lifecycleVersion || 0) + 1) {
  return normalizeCharacterDraft({ version: 1, id: source?.id, ...(source?.parentId ? { parentId: source.parentId } : {}), sourceAssetIds: [...characterAssetIds(source)], lifecycleVersion, updatedAt: purgedAt, deletedAt: purgedAt, purgedAt });
}

export function normalizeCharacterReferenceBatch(value, { characterId, canonicalId } = {}) {
  if (!plain(value) || Object.keys(value).some(key => !['version', 'characterId', 'canonicalId', 'phase', 'roles', 'createdAt', 'updatedAt', 'reason'].includes(key))
    || value.version !== 1 || !identifier(value.characterId) || !identifier(value.canonicalId)
    || characterId && value.characterId !== characterId || canonicalId && value.canonicalId !== canonicalId
    || !['running', 'paused', 'complete', 'failed'].includes(value.phase)
    || !Array.isArray(value.roles) || value.roles.length < 1 || value.roles.length > CHARACTER_STORED_REFERENCE_ROLES.length
    || new Set(value.roles.map(row => row?.role)).size !== value.roles.length
    || ['createdAt', 'updatedAt'].some(key => typeof value[key] !== 'string' || !Number.isFinite(Date.parse(value[key])))
    || value.reason !== undefined && !['stopped', 'unavailable'].includes(value.reason)) throw fail('Invalid reference batch plan.');
  const roles = value.roles.map(row => {
    if (!plain(row) || Object.keys(row).some(key => !['role', 'requestId', 'phase', 'error'].includes(key))
      || !CHARACTER_STORED_REFERENCE_ROLES.includes(row.role) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(row.requestId || '')
      || !['queued', 'running', 'paused', 'complete', 'failed'].includes(row.phase)
      || row.error !== undefined && (typeof row.error !== 'string' || row.error.length > 1000 || row.error.includes('\0'))) throw fail('Invalid reference batch item.');
    return { ...row };
  });
  if (new Set(roles.map(row => row.requestId)).size !== roles.length) throw fail('Use a distinct retained request for each reference view.');
  return { ...value, roles };
}

export function normalizeCharacterDraft(value = {}) {
  if (!plain(value)) throw fail('Invalid character draft.');
  if (value.version !== undefined && value.version !== 1) throw fail('Unsupported character draft version.');
  if (value.lifecycleVersion !== undefined && (!Number.isSafeInteger(value.lifecycleVersion) || value.lifecycleVersion < 0)) throw fail('Invalid character lifecycle version.');
  if (value.parentId !== undefined && (!identifier(value.parentId) || value.parentId === value.id)) throw fail('Invalid source character identity.');
  if (value.purgedAt !== undefined) {
    if (!identifier(value.id) || !characterIsPurged(value) || !characterIsDeleted(value)) throw fail('Invalid purged character record.');
    const sourceAssetIds = value.sourceAssetIds || [];
    if (!Array.isArray(sourceAssetIds) || sourceAssetIds.length > 2048 || sourceAssetIds.some(assetId => !identifier(assetId)) || new Set(sourceAssetIds).size !== sourceAssetIds.length) throw fail('Invalid retained source identity ledger.');
    return { version: 1, id: value.id, ...(value.parentId ? { parentId: value.parentId } : {}), ...(sourceAssetIds.length ? { sourceAssetIds: [...sourceAssetIds] } : {}), lifecycleVersion: value.lifecycleVersion || 0, updatedAt: value.purgedAt, deletedAt: value.deletedAt, purgedAt: value.purgedAt,
      candidates: [], canonicalId: '', references: {}, referenceHistory: {}, jobs: [] };
  }
  if (value.sourceAssetIds !== undefined) throw fail('Retained source identities belong only to a purged character fence.');
  const list = key => {
    const rows = value[key] ?? [];
    if (!Array.isArray(rows) || rows.length > MAX_RECORDS) throw fail(`Too many ${key}.`);
    return rows.map(row => {
      const result = record(row);
      if (key === 'candidates' && !identifier(result.assetId)) throw fail('A candidate needs its saved asset ID.');
      if (key === 'jobs' && (!['candidate', 'reference'].includes(result.kind) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(result.requestId || '')
        || !identifier(result.environmentId) || !['pending', 'submitting', 'queued', 'running', 'saving', 'uncertain', 'unknown', 'complete', 'failed', 'canceled'].includes(result.status)
        || result.kind === 'reference' && (!CHARACTER_STORED_REFERENCE_ROLES.includes(result.role) || !identifier(result.canonicalId)))) throw fail('Invalid retained generation request.');
      return result;
    });
  };
  if (value.id !== undefined && !identifier(value.id)) throw fail('Invalid character ID.');
  if (value.name !== undefined && (typeof value.name !== 'string' || value.name.length > 160 || /[\0\r\n]/.test(value.name))) throw fail('Invalid character name.');
  if (value.environmentId && !identifier(value.environmentId)) throw fail('Invalid environment ID.');
  if (value.canonicalId && !identifier(value.canonicalId)) throw fail('Invalid canonical asset ID.');
  if (value.candidateRecipeId !== undefined && !CHARACTER_STORED_RECIPE_IDS.includes(value.candidateRecipeId)) throw fail('Unsupported candidate recipe.');
  const candidatePrompt = value.candidatePrompt === undefined ? '' : value.candidatePrompt;
  if (typeof candidatePrompt !== 'string' || candidatePrompt.length > 8000 || candidatePrompt.includes('\0')) throw fail('Keep the candidate prompt within 8000 characters.');
  if (value.references !== undefined && !plain(value.references)) throw fail('Invalid reference set.');
  if (Object.keys(value.references || {}).some(role => !CHARACTER_STORED_REFERENCE_ROLES.includes(role))) throw fail('Unknown reference role.');
  if (value.referenceHistory !== undefined && !plain(value.referenceHistory)) throw fail('Invalid reference history.');
  if (Object.keys(value.referenceHistory || {}).some(role => !CHARACTER_STORED_REFERENCE_ROLES.includes(role))) throw fail('Unknown reference history role.');
  for (const key of ['referenceGeneration', 'referencePrompts']) {
    if (value[key] !== undefined && !plain(value[key])) throw fail('Invalid per-view settings.');
    if (Object.keys(value[key] || {}).some(role => !CHARACTER_STORED_REFERENCE_ROLES.includes(role))) throw fail('Unknown per-view settings role.');
  }
  const referenceGeneration = Object.fromEntries(CHARACTER_STORED_REFERENCE_ROLES.map(role => [role, normalizeCharacterGeneration(value.referenceGeneration?.[role])]));
  const referencePrompts = Object.fromEntries(CHARACTER_STORED_REFERENCE_ROLES.map(role => {
    const prompt = Object.hasOwn(value.referencePrompts || {}, role) ? value.referencePrompts[role] : '';
    if (typeof prompt !== 'string' || prompt.length > 8000 || prompt.includes('\0')) throw fail('Keep each reference prompt within 8000 characters.');
    return [role, prompt];
  }));
  const referencePromptHistory = value.referencePromptHistory === undefined ? undefined : Object.fromEntries(CHARACTER_STORED_REFERENCE_ROLES.map(role => {
    if (!plain(value.referencePromptHistory) || Object.keys(value.referencePromptHistory).some(key => !CHARACTER_STORED_REFERENCE_ROLES.includes(key))) throw fail('Invalid reference prompt history.');
    const rows = value.referencePromptHistory[role] || [];
    if (!Array.isArray(rows) || rows.length > CHARACTER_REFERENCE_PROMPT_HISTORY_LIMIT) throw fail('Preserve or resolve older reference prompts before changing the representative again.');
    return [role, rows.map(row => {
      if (!plain(row) || Object.keys(row).some(key => !['canonicalId','prompt','archivedAt'].includes(key)) || !identifier(row.canonicalId)
        || typeof row.prompt !== 'string' || !row.prompt.trim() || row.prompt.length > 8000 || row.prompt.includes('\0')
        || typeof row.archivedAt !== 'string' || !Number.isFinite(Date.parse(row.archivedAt))) throw fail('Invalid archived reference prompt.');
      return {canonicalId:row.canonicalId,prompt:row.prompt,archivedAt:row.archivedAt};
    })];
  }));
  if (value.updatedAt !== undefined && (typeof value.updatedAt !== 'string' || !Number.isFinite(Date.parse(value.updatedAt)))) throw fail('Invalid update date.');
  if (value.saveKind !== undefined && !['auto', 'manual'].includes(value.saveKind)) throw fail('Invalid character save kind.');
  for (const key of ['savedAt', 'deletedAt']) if (value[key] !== undefined && (typeof value[key] !== 'string' || !Number.isFinite(Date.parse(value[key])))) throw fail('Invalid character saved date.');
  if (value.saveKind === 'manual' && value.savedAt === undefined) throw fail('A manually saved character needs its saved date.');
  const referenceBatch = value.referenceBatch == null ? undefined : normalizeCharacterReferenceBatch(value.referenceBatch, { characterId: value.id, canonicalId: value.canonicalId });
  if (referenceBatch && !value.canonicalId) throw fail('A reference batch needs its selected face.');
  const versionEdit = value.versionEdit;
  if (versionEdit !== undefined && (!plain(versionEdit) || Object.keys(versionEdit).some(key => !['role', 'prompt'].includes(key))
    || !['canonical', ...CHARACTER_STORED_REFERENCE_ROLES].includes(versionEdit.role) || typeof versionEdit.prompt !== 'string'
    || versionEdit.prompt.length > 4000 || versionEdit.prompt.includes('\0'))) throw fail('Use a character view and an edit request within 4000 characters.');
  const candidates = list('candidates'), references = Object.fromEntries(CHARACTER_STORED_REFERENCE_ROLES.map(role => [role, value.references?.[role] ? record(value.references[role]) : null]));
  if (new Set(candidates.map(row => row.assetId)).size !== candidates.length) throw fail('Duplicate candidate assets.');
  if (value.canonicalId && !candidates.some(row => row.assetId === value.canonicalId)) throw fail('The selected face must belong to the saved candidates.');
  function validateReference(role, row) {
    if (!identifier(row.assetId) || !value.canonicalId || row.canonicalId && row.canonicalId !== value.canonicalId
      || role === 'front' && row.assetId !== value.canonicalId && row.canonicalId !== value.canonicalId) throw fail('A reference does not belong to the selected face.');
    return row;
  }
  for (const [role, row] of Object.entries(references)) if (row) validateReference(role, row);
  const referenceHistory = Object.fromEntries(CHARACTER_STORED_REFERENCE_ROLES.map(role => {
    const rows = Object.hasOwn(value.referenceHistory || {}, role) ? value.referenceHistory[role] : [];
    if (!Array.isArray(rows) || rows.length > CHARACTER_REFERENCE_HISTORY_LIMIT) throw fail('Keep at most 12 saved references per role in history.');
    return [role, rows.map(row => validateReference(role, record(row)))];
  }));
  const covers = (Array.isArray(value.covers) ? value.covers : []).filter(row => plain(row) && identifier(row.assetId)).slice(-CHARACTER_COVER_LIMIT)
    .map(row => ({ assetId: row.assetId, ...(CHARACTER_COVER_THEMES.includes(row.theme) ? { theme: row.theme } : {}), ...(Number.isInteger(row.width) && row.width > 0 ? { width: row.width } : {}), ...(Number.isInteger(row.height) && row.height > 0 ? { height: row.height } : {}), ...(typeof row.createdAt === 'string' && Number.isFinite(Date.parse(row.createdAt)) ? { createdAt: row.createdAt } : {}) }));
  return { version: 1, id: value.id || id(), name: value.name || '', appearance: appearance(value.appearance), environmentId: value.environmentId || '', candidateRecipeId: value.candidateRecipeId || 'z-image-turbo', candidatePrompt,
    candidates, canonicalId: value.canonicalId || '', references, referenceHistory, generation: normalizeCharacterGeneration(value.generation), referenceGeneration, referencePrompts, jobs: list('jobs'), updatedAt: value.updatedAt || now(), saveKind: value.saveKind || 'auto',
    lifecycleVersion: value.lifecycleVersion || 0, ...(value.parentId !== undefined ? { parentId: value.parentId } : {}),
    ...(referenceBatch ? { referenceBatch } : {}),
    // Pictures made only to show who this character is (the Character list and header): never a source or a reference for anything.
    // What this person usually wears in a scene that does not say otherwise (their reference pictures show them in swimwear).
    ...(typeof value.wear === 'string' && value.wear.trim() ? { wear: value.wear.replace(/[\r\n\0]+/g, ' ').trim().slice(0, 300) } : {}),
    ...(covers.length ? { covers } : {}), ...(covers.some(row => row.assetId === value.coverId) ? { coverId: value.coverId } : {}),
    // The character's own voice: the recorded voice every video of theirs speaks with.
    ...(typeof value.voiceId === 'string' && /^[a-z0-9][a-z0-9-]{0,79}$/.test(value.voiceId) ? { voiceId: value.voiceId } : {}),
    // Their own recorded voice sample, kept by the canvas (a few seconds of them speaking): what it says, and since when.
    ...(value.voice && typeof value.voice === 'object' && !Array.isArray(value.voice) && typeof value.voice.savedAt === 'string' && Number.isFinite(Date.parse(value.voice.savedAt)) ? { voice: { text: placeText(value.voice.text, 300), savedAt: value.voice.savedAt } } : {}),
    // The character's own places (their home, their kitchen …): kept once chosen, so every video of theirs happens in the
    // same rooms. Each has a name, a few pictures and a fixed description of what is true there ("a two-burner induction hob,
    // no gas; a black frying pan; a wooden board") — what a picture alone does not hold.
    ...(characterPlaces(value.places).length ? { places: characterPlaces(value.places) } : {}),
    ...(characterOutfits(value.outfits).length ? { outfits: characterOutfits(value.outfits) } : {}),
    ...(referencePromptHistory ? { referencePromptHistory } : {}),
    ...(versionEdit !== undefined ? { versionEdit: { role: versionEdit.role, prompt: versionEdit.prompt } } : {}),
    ...(value.savedAt !== undefined ? { savedAt: value.savedAt } : {}), ...(value.deletedAt !== undefined ? { deletedAt: value.deletedAt } : {}) };
}

function selectedPrompts(value) {
  const normalized = appearance(value);
  return Object.fromEntries(fields.map(item => [item.key, item.options.find(row => row.value === normalized[item.key]).prompt]));
}

export function buildCandidatePrompt(value) {
  const a = appearance(value), p = selectedPrompts(a);
  const age = Number(a.age) < 30 ? 'young ' : '';
  const hair = a.hairStyle === 'bald' ? p.hairStyle : `${p.hairColor} ${p.hairStyle}`;
  // In swimwear (the default) a candidate already shows the body the reference views keep, framed like the upper-body front view.
  if (a.outfit === 'swimwear') { const woman = a.gender === 'female';
    return `${p.style}. The subject is an adult. One ${age}${p.heritage} ${p.gender}, ${p.age}, ${p.height}, ${p.bodyType}, ${p.skinTone}, ${p.skinDetails}, ${p.faceShape}, ${p.eyes}, ${p.eyeColor}, ${p.brows}, ${p.nose}, ${p.lips}, ${hair}, ${p.facialHair}. Wearing ${woman ? 'only a plain black sports bra and plain black swim briefs' : 'only plain black speedo swim briefs, bare chest'}, nothing else: no shirt, other clothing or accessories. Single upper-body character portrait framed from the top of the head down to the waistband of the swimwear at the bottom edge of the frame, the face large and sharp, the chest, shoulders, arms and stomach fully visible, shoulders square to the camera, facing the camera, relaxed neutral expression, closed mouth, face fully visible, natural posture, soft even studio lighting, plain light gray background. Natural anatomy and proportions, detailed face, consistent natural appearance. One person only, no text, logo, collage or character sheet.`; }
  return `${p.style}. One ${age}${p.heritage} ${p.gender}, ${p.age}, ${p.height}, ${p.bodyType}, ${p.skinTone}, ${p.skinDetails}, ${p.faceShape}, ${p.eyes}, ${p.eyeColor}, ${p.brows}, ${p.nose}, ${p.lips}, ${hair}, ${p.facialHair}. Wearing ${p.outfit}. Single waist-up character portrait, facing the camera, relaxed neutral expression, closed mouth, face fully visible, natural posture, soft even studio lighting, plain light gray background. Natural anatomy and proportions, detailed face, consistent natural appearance. One person only, no text, logo, collage or character sheet.`;
}

export function characterCandidatePrompt(draft) {
  const override = draft?.candidatePrompt;
  if (override !== undefined && (typeof override !== 'string' || override.length > 8000 || override.includes('\0'))) throw fail('Keep the candidate prompt within 8000 characters.');
  return override?.trim() || buildCandidatePrompt(draft?.appearance);
}

export function buildReferencePrompt(role, value, { sourceOnly = false, withReference = false } = {}) {
  if (!CHARACTER_STORED_REFERENCE_ROLES.includes(role)) throw fail('Unknown reference role.');
  const p = selectedPrompts(value);
  const fullLength = 'the complete head and both bare feet visible with space around them, standing upright in a neutral pose with arms held slightly away from the torso';
  const views = {
    portrait: 'front-facing close-up portrait framed from the top of the head to the upper shoulders, face centered and looking straight at the camera',
    front: 'front-facing upper-body view framed from the top of the head down to the waistband of the swimwear at the bottom edge of the frame, the face large and sharp, the chest, shoulders, arms and stomach fully visible with the lower abdomen and the V-lines above the hips showing just above the waistband, shoulders and torso square to the camera, looking straight at the camera',
    back: 'upper-body rear view of the same person turned 180 degrees, in exactly the same framing, camera distance and scale as the source image: the head at the same height and size in the frame, the shoulders exactly as wide, the waistband of the swimwear at the bottom edge of the frame; back of the head and torso facing the camera, the back, shoulder blades, shoulders and arms fully visible with the same arm thickness and the same muscle definition as the front, head facing directly away, no over-the-shoulder turn and no visible face',
    fullbody: `full-body front view, shoulders and torso square to the camera, ${fullLength}`,
    fullbodyBack: `full-body rear view of the same person turned 180 degrees, in exactly the same framing, camera distance and scale as the source image: the head at the same height and size, the shoulders, hips and legs exactly as wide and as long, the same arm and leg thickness and the same muscle definition as the front; back of the head and body facing the camera, head facing directly away with no visible face, ${fullLength}`,
    smile: 'front-facing close-up portrait framed from the top of the head to the upper shoulders, face centered and looking at the camera with a warm, natural smile, the lips gently parted and a little of the upper teeth showing, the eyes softly creased',
    talking: 'front-facing close-up portrait framed from the top of the head to the upper shoulders, face centered, caught mid-sentence while speaking to the camera, the mouth naturally open on a vowel, the eyebrows relaxed and the eyes on the camera',
    seated: 'full-body view of the person seated on a plain light gray stool, the body turned about 20 degrees toward the camera, feet flat on the floor, forearms resting loosely on the thighs, the whole figure from the top of the head to the bare feet with space around it',
    hands: 'close view of both hands held loosely in front of the chest at a natural relaxed angle, palms half toward the camera, all ten fingers complete, clearly separated and naturally shaped, the face visible above them, framed from the top of the head to just below the hands',
    profileLeft: 'upper-body exact 90-degree left profile view framed from the top of the head down to the waistband of the swimwear, nose pointing toward the left edge of the image, only the near eye visible, head and torso turned fully sideways, not a front or three-quarter view',
    profileRight: 'upper-body exact 90-degree right profile view framed from the top of the head down to the waistband of the swimwear, nose pointing toward the right edge of the image, only the near eye visible, head and torso turned fully sideways, not a front or three-quarter view',
    shirtlessFront: 'shirtless front-facing upper-body close view framed from the top of the head to just below the navel, the face large, sharp and clear in the upper part of the frame, bare chest, shoulders, arms and abs visible, shoulders and torso square to the camera, looking straight at the camera with a relaxed neutral expression',
    shirtlessBack: 'shirtless upper-body rear close view framed from the top of the head to just below the waist, bare back, shoulders and arms fully visible, back of the head facing the camera, head facing directly away, no visible face',
    swimFront: `full-body front reference of an adult wearing only swimwear, shoulders and torso square to the camera, ${fullLength}`,
    swimBack: `full-body rear reference of an adult wearing only swimwear, back of the head and body facing the camera, head facing directly away with no visible face, ${fullLength}`,
    bodyFront: `neutral unclothed full-body front reference of an adult, shoulders and torso square to the camera, ${fullLength}`,
    bodyBack: `neutral unclothed full-body rear reference of an adult, back of the head and body facing the camera, head facing directly away with no visible face, ${fullLength}`,
    left: 'upper-body three-quarter view at approximately 45 degrees toward the left edge of the image, both eyes visible',
    right: 'upper-body three-quarter view at approximately 45 degrees toward the right edge of the image, both eyes visible',
  };
  const bodyReference = ['bodyFront', 'bodyBack'].includes(role), woman = value?.gender === 'female';
  const swim = ['swimFront', 'swimBack'].includes(role), shirtless = ['shirtlessFront', 'shirtlessBack'].includes(role);
  const proportions = sourceOnly ? 'Preserve the apparent stature, body proportions and build shown in the source image.' : `Preserve the same body proportions and build; ${p.height}, ${p.bodyType}.`;
  const base = CHARACTER_BASE_REFERENCE_ROLES.includes(role) || CHARACTER_EXPRESSION_REFERENCE_ROLES.includes(role) || ['profileLeft', 'profileRight'].includes(role);
  const clothing = base ? `The subject is an adult. ${woman ? 'Only a plain black sports bra and plain black swim briefs' : 'Only plain black speedo swim briefs'}, nothing else: no shirt, top, other clothing, footwear or accessories${['portrait', 'smile', 'talking'].includes(role) ? ' (bare shoulders)' : ''}. The body — shoulders, chest, arms, stomach, back and legs — is exactly that of the source image wherever the source shows it. A neutral reference for the face, the build and the skin, in a relaxed natural pose.`
    : swim ? `The subject is an adult. ${woman ? 'Only a plain black one-piece swimsuit' : 'Only plain black speedo swim briefs'}, nothing else: no other clothing, footwear or accessories. A neutral whole-body reference for proportions, muscle shape and skin, in a relaxed natural standing pose.`
    : shirtless ? `The subject is an adult. ${woman ? 'Only a plain black sports bra above the waist' : 'No shirt or top: the upper body is bare'}; the chest, abs, shoulders, arms and collarbones are exactly those of the source image. Keep what is worn below the waist as in the source.`
    : bodyReference
    ? 'The subject is an adult. No clothing, underwear, swimsuit, footwear or accessories. A whole-body reference for anatomical proportions, muscle distribution and natural skin details, in a relaxed natural standing pose with even whole-body framing.'
    : sourceOnly ? 'Preserve the source clothing, accessories, colors and materials.' : `Keep the same clothing as the source: ${p.outfit}.`;
  const bareFeet = ['fullbody', 'fullbodyBack', 'seated', 'swimFront', 'swimBack', 'bodyFront', 'bodyBack'].includes(role)
    ? 'For this full-body view, show both natural feet entirely bare: no socks, stockings, shoes or other footwear, even if present in the source image.'
    : '';
  const style = sourceOnly ? 'Preserve the visual medium and rendering style of the source image.' : `${p.style}.`;
  const expression = ['back', 'fullbodyBack', 'bodyBack'].includes(role) ? 'Keep the head facing directly away from the camera.' : role === 'smile' ? 'A warm, natural, unforced smile.' : role === 'talking' ? 'Speaking: the mouth open mid-word, the face relaxed and natural.' : 'Relaxed neutral expression and closed mouth.';
  if (role === 'fullbodyBack' && withReference) views.fullbodyBack = `full-body rear view widened from the source image: the back of the head, the back, shoulder blades, spine and the muscles along it, the shoulders and the arms exactly as in the source image, now seen whole from the top of the head to the bare feet; the hips, legs, calves and feet are those of the person in the reference image, seen from behind, with the same leg length, thickness and muscle, ${fullLength}`;
  return `Create one ${views[role]} of the exact same person in the source image. Preserve the source person's facial identity, apparent age, face shape, eye shape and color, eyebrows, nose, lips, jaw, skin tone and distinctive skin details, hairline, hairstyle, hair color and facial hair. ${proportions} ${clothing}${bareFeet?' '+bareFeet:''} ${style} ${expression} Soft even studio lighting, plain light gray background. One person in one image. Keep the identity from the source image rather than inventing another person. No text, logo, collage or character sheet.`;
}

export function characterReferencePrompt(draft, role, options = {}) {
  if (!CHARACTER_REFERENCE_ROLES.includes(role)) throw fail('Unknown reference role.');
  const override = draft?.referencePrompts?.[role];
  if (override !== undefined && (typeof override !== 'string' || override.length > 8000 || override.includes('\0'))) throw fail('Keep each reference prompt within 8000 characters.');
  if (override?.trim()) return override;
  // Words the person keeps for this view for every character (Character reference defaults) are added to the built prompt.
  const added = normalizeCharacterReferenceDefaults(options.added)[role] || '', { added: _ignored, ...rest } = options;
  const built = buildReferencePrompt(role, draft?.appearance, {sourceOnly:characterReferenceUsesSourceAppearance(draft),...rest});
  return added ? `${built} ${added}` : built;
}
/** Words added to one reference view's prompt for every character: { role: text }, each at most 2000 characters. */
export function normalizeCharacterReferenceDefaults(value) {
  if (!plain(value)) return {};
  return Object.fromEntries(CHARACTER_REFERENCE_ROLES.filter(role => typeof value[role] === 'string' && value[role].trim() && !value[role].includes('\0')).map(role => [role, value[role].replace(/\s+/g, ' ').trim().slice(0, 2000)]));
}

/** An edited/imported representative supplies current appearance; authoring fields describe its original design. */
export function characterReferenceUsesSourceAppearance(draft) {
  return ['assets','character-edit'].includes(draft?.candidates?.find(row=>row.assetId===draft.canonicalId)?.origin);
}

function collection(value, strict = false) {
  if (!plain(value) || !Array.isArray(value.items) || value.items.length > MAX_STORED_ITEMS || typeof value.activeId !== 'string') throw fail('Invalid character collection.');
  if (strict && Object.keys(value).some(key => !['items', 'activeId', 'openIds'].includes(key))) throw fail('Unknown collection field.');
  const items = value.items.map(item => {
    if (strict) {
      if (!plain(item) || Object.keys(item).some(key => !['version', 'id', 'name', 'appearance', 'environmentId', 'candidateRecipeId', 'candidatePrompt', 'candidates', 'canonicalId', 'references', 'referenceHistory', 'generation', 'referenceGeneration', 'referencePrompts', 'referencePromptHistory', 'jobs', 'updatedAt', 'saveKind', 'savedAt', 'deletedAt', 'purgedAt', 'lifecycleVersion', 'parentId', 'sourceAssetIds', 'referenceBatch', 'versionEdit', 'covers', 'coverId', 'wear', 'voiceId', 'voice', 'places', 'outfits'].includes(key))) throw fail('Unknown character field.');
      if (item.version !== 1 || !identifier(item.id)) throw fail('Invalid saved character identity.');
      if (!characterIsPurged(item)) appearance(item.appearance, true);
    }
    return normalizeCharacterDraft(item);
  });
  const live = items.filter(item => !characterIsDeleted(item));
  if (live.length > MAX_ITEMS) throw fail('Keep at most 64 active characters.');
  const openIds = value.openIds === undefined ? live.map(item => item.id) : value.openIds;
  if (!Array.isArray(openIds) || openIds.length > MAX_ITEMS || new Set(openIds).size !== openIds.length || openIds.some(key => !identifier(key) || !live.some(item => item.id === key))) throw fail('Invalid open character tabs.');
  const activeId = value.openIds === undefined && (!value.activeId || characterIsDeleted(items.find(item => item.id === value.activeId))) ? openIds[0] || '' : value.activeId;
  if (new Set(items.map(item => item.id)).size !== items.length || activeId !== '' && !openIds.includes(activeId) || openIds.length && activeId === '') throw fail('Invalid active character or duplicate character IDs.');
  return { items, openIds: [...openIds], activeId };
}

export function normalizeCharacterCollection(value, { strict = false } = {}) {
  const state = collection(value, strict);
  if (new TextEncoder().encode(JSON.stringify(state)).length > MAX_BYTES) throw fail('The character collection exceeds 4 MiB.');
  return state;
}

/** Browser-local persistence; this is independent of the server Composer work store. */
export function createCharacterStudioStore({ storage, key = 'awiw.character-studio.v1' } = {}) {
  if (storage === undefined) { try { storage = globalThis.localStorage; } catch { storage = null; } }
  let expectedRaw, loaded = false;
  const requireStorage = () => { if (!storage?.getItem || !storage?.setItem) throw fail('Local storage is unavailable. Export the draft to keep a copy.'); };
  function parse(text) {
    if (typeof text !== 'string' || new TextEncoder().encode(text).length > MAX_BYTES) throw fail('The import exceeds 4 MiB.');
    let value; try { value = JSON.parse(text); } catch { throw fail('Invalid JSON file.'); }
    if (!plain(value) || value.format !== 'awiw-character-studio' || value.version !== 1 || Object.keys(value).some(name => !['format', 'version', 'state'].includes(name))) throw fail('Unsupported character export.');
    return collection(value.state, true);
  }
  function exportJSON(state) {
    const text = JSON.stringify({ format: 'awiw-character-studio', version: 1, state: collection(state) }, null, 2);
    if (new TextEncoder().encode(text).length > MAX_BYTES) throw fail('The character collection exceeds 4 MiB.');
    return text;
  }
  return { load() { requireStorage(); const text = storage.getItem(key); expectedRaw = text; loaded = true; return text === null ? { items: [], openIds: [], activeId: '' } : parse(text); },
    save(state) {
      requireStorage();
      if (!loaded) { expectedRaw = storage.getItem(key); loaded = true; }
      const text = exportJSON(state);
      if (storage.getItem(key) !== expectedRaw) throw Object.assign(fail('This character collection changed in another tab. Export your current draft, then reload before saving.'), { code: 'CHARACTER_CONFLICT' });
      storage.setItem(key, text); expectedRaw = text;
      return clone(collection(state));
    },
    exportJSON, importJSON: parse, export: exportJSON, import: parse };
}
