import fs from 'node:fs/promises';
import sharp from 'sharp';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { characterIsDeleted, characterIsPurged, characterVersionView, characterVersionNeedsRepresentative, CHARACTER_PRIMARY_REFERENCE_ROLES } from '../src/character-studio-state.js';

const ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const BACK = new Set(['back', 'fullbodyBack', 'bodyBack', 'swimBack', 'shirtlessBack']);
const PROFILE = new Set(['profileLeft', 'profileRight']);
const MAX_CANDIDATES = 16;
const MAX_IMAGE_BYTES = 32 * 1024 * 1024;
const MAX_BATCH_BYTES = 256 * 1024 * 1024;
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const digest = value => createHash('sha256').update(value).digest('hex');
const view = role => BACK.has(role) ? 'back' : PROFILE.has(role) ? 'profile' : 'frontal';
const plain = value => value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function input(value, keys) {
  if (!plain(value) || Reflect.ownKeys(value).some(key => !keys.includes(key))) throw fail(400, 'Use only the Character face comparison fields.');
  return value;
}
function characterInput(value) {
  input(value, ['characterId']);
  if (typeof value.characterId !== 'string' || !ID.test(value.characterId)) throw fail(400, 'Choose a saved Character to compare.');
  return value.characterId;
}
const workerStatus = status => ({ ready:'ready', 'face-not-detected':'no-face', 'multiple-faces':'multiple-faces', 'source-unavailable':'missing', 'invalid-image':'invalid-image', 'invalid-face':'invalid-face' })[status] || 'error';
const anchorStatus = status => status === 'no-face' ? 'anchor-no-face' : status === 'multiple-faces' ? 'anchor-multiple-faces' : status === 'missing' ? 'anchor-missing' : status === 'ready' ? null : 'anchor-error';
const finiteScore = value => typeof value === 'number' && Number.isFinite(value) && value >= -1.00001 && value <= 1.00001 ? Math.max(-1, Math.min(1, value)) : null;

/** Local review aid only. No Character save/approval or original-media writes. */
export function createCharacterFaceSimilarityService({ dataDir, characterStudio, gallery, runtime, think = null, now = () => Date.now(), validationTtlMs = 5000, cacheLimit = 1000, snapshotLimit = 20 } = {}) {
  if (!dataDir || typeof characterStudio?.get !== 'function' || typeof gallery?.readImageForEdit !== 'function'
    || typeof runtime?.status !== 'function' || typeof runtime?.compare !== 'function' || typeof runtime?.prepare !== 'function') throw new TypeError('Use the shared Character, Gallery and face runtime owners.');
  const temporaryRoot = path.resolve(dataDir, 'character-face-comparison');
  const comparisons = new Map(), anchorResults = new Map(), snapshots = new Map(), validations = new Map(), tasks = new Map();
  let closed = false, tail = Promise.resolve(), preparing = null, closing = null;
  function open() { if (closed) throw fail(503, 'Character face comparison is closing.'); }
  function remember(map, key, value, limit = cacheLimit) { map.delete(key); map.set(key, value); while (map.size > limit) map.delete(map.keys().next().value); return value; }
  async function runtimeStatus() {
    const value = await runtime.status();
    return Object.fromEntries(['state', 'ready', 'phase', 'error', 'canPrepare', 'reason', 'modelVersion'].filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
  }
  const pairKey = (model, anchorHash, imageHash) => JSON.stringify([model, anchorHash, imageHash]);
  const anchorKey = (model, hash) => JSON.stringify([model, hash]);
  async function metadata(characterId) {
    open(); const saved = await characterStudio.get(), all = saved.state?.items || [];
    const original = all.find(item => item.id === characterId);
    if (!original || characterIsDeleted(original) || characterIsPurged(original)) throw fail(404, 'Choose an active saved Character.');
    const character = characterVersionView(original, all);
    const canonicalId = typeof character.canonicalId === 'string' && ID.test(character.canonicalId) ? character.canonicalId : '';
    const candidates = [...new Map((character.candidates || []).filter(item => ID.test(item.assetId || '') && item.assetId !== canonicalId).map(item => [item.assetId, item])).values()];
    const rows = CHARACTER_PRIMARY_REFERENCE_ROLES.map(role => ({ role, assetId: ID.test(character.references?.[role]?.assetId || '') ? character.references[role].assetId : '', view:view(role) }));
    rows.push(...candidates.slice(-MAX_CANDIDATES).map(item => ({ role:'candidate', assetId:item.assetId, view:'frontal' })));
    const needsRepresentative = !canonicalId || characterVersionNeedsRepresentative(original, all);
    const key = digest(JSON.stringify([characterId, canonicalId, needsRepresentative, rows.map(row => [row.role, row.assetId])]));
    return { characterId, canonicalId, revision:saved.revision, rows, key, needsRepresentative, candidateTotal:candidates.length, candidateTruncated:Math.max(0, candidates.length - MAX_CANDIDATES) };
  }
  // Byte hashes, never filenames or mtime alone, identify one comparison. GETs
  // reuse a short-lived validated projection and do no image I/O during work.
  async function capture(meta, { buffers = false } = {}) {
    const entries = new Map(), ids = [...new Set([meta.canonicalId, ...meta.rows.filter(row => row.view !== 'back').map(row => row.assetId)].filter(Boolean))];
    let bytes = 0;
    if (!meta.needsRepresentative) for (const assetId of ids) {
      open();
      try {
        const image = await gallery.readImageForEdit(assetId, { original:true });
        if (!Buffer.isBuffer(image?.buffer)) throw Error('Invalid Gallery image receipt');
        const length = image.buffer.length;
        if (!length || length > MAX_IMAGE_BYTES || bytes + length > MAX_BATCH_BYTES) { entries.set(assetId, { status:'too-large' }); continue; }
        bytes += length;
        entries.set(assetId, { status:'ready', hash:digest(image.buffer), ...(buffers ? { buffer:image.buffer } : {}) });
      } catch (error) {
        entries.set(assetId, { status:error?.statusCode === 413 ? 'too-large' : 'missing' });
      }
    }
    return { ...meta, entries, checkedAt:new Date(now()).toISOString(), validatedAt:now() };
  }
  function saveSnapshot(snapshot) {
    const entries = new Map([...snapshot.entries].map(([id, row]) => [id, { status:row.status, ...(row.hash ? { hash:row.hash } : {}) }]));
    remember(snapshots, snapshot.characterId, { ...snapshot, entries }, snapshotLimit);
  }
  async function snapshot(meta, force = false) {
    const old = snapshots.get(meta.characterId);
    if (!force && old?.key === meta.key && (tasks.has(meta.characterId) || now() - old.validatedAt < validationTtlMs)) return { ...old, revision:meta.revision };
    if (!force && validations.has(meta.key)) return validations.get(meta.key);
    const pending = capture(meta).then(value => { saveSnapshot(value); return value; }).finally(() => validations.delete(meta.key));
    validations.set(meta.key, pending); return pending;
  }
  function project(snapshot, state) {
    const model = state.modelVersion || 'unavailable';
    const source = snapshot.entries.get(snapshot.canonicalId);
    const anchor = source?.hash ? anchorResults.get(anchorKey(model, source.hash)) : null;
    const items = snapshot.rows.map(row => {
      let result = { ...row, status:'pending', score:null, warnings:row.view === 'profile' ? ['profile-angle'] : [] };
      if (!row.assetId) result.status = 'empty';
      else if (row.view === 'back') result.status = 'back-view';
      else if (snapshot.needsRepresentative) result.status = 'needs-representative';
      else if (!state.ready || snapshot.notValidated) result.status = 'pending';
      else if (source?.status !== 'ready') result.status = source?.status === 'too-large' ? 'anchor-too-large' : 'anchor-missing';
      else if (snapshot.entries.get(row.assetId)?.status !== 'ready') result.status = snapshot.entries.get(row.assetId)?.status || 'pending';
      else {
        const cached = comparisons.get(pairKey(model, source.hash, snapshot.entries.get(row.assetId).hash));
        if (cached) result = { ...result, ...cached, warnings:[...new Set([...result.warnings, ...(cached.warnings || [])])] };
        else if (anchor && anchorStatus(anchor.status)) result.status = anchorStatus(anchor.status);
      }
      if (anchor) result.anchorFaceCount = anchor.faceCount;
      return result;
    });
    const completed = items.filter(row => row.assetId && row.view !== 'back').every(row => row.status !== 'pending');
    return { characterId:snapshot.characterId, canonicalId:snapshot.canonicalId, revision:snapshot.revision,
      status:tasks.has(snapshot.characterId) ? 'running' : completed ? 'complete' : 'idle', runtime:state, items,
      candidateTotal:snapshot.candidateTotal, candidateTruncated:snapshot.candidateTruncated, checkedAt:snapshot.checkedAt,
      modelVersion:model, reviewOnly:true };
  }
  async function read(value) {
    const meta = await metadata(characterInput(value)), state = await runtimeStatus();
    // Setup/status polling must remain metadata-only before models are ready.
    // A just-started job without a prior snapshot is also never read twice.
    if (!state.ready || tasks.has(meta.characterId) && snapshots.get(meta.characterId)?.key !== meta.key) {
      return project({ ...meta, entries:new Map(), notValidated:true, checkedAt:null }, state);
    }
    return project(await snapshot(meta), state);
  }
  async function prepare(value = {}) {
    open(); input(value, []);
    if (!preparing) { preparing = Promise.resolve().then(() => runtime.prepare()); preparing.finally(() => { preparing = null; }).catch(() => {}); }
    await preparing; return { runtime:await runtimeStatus() };
  }
  async function temporaryDirectory() {
    await fs.mkdir(temporaryRoot, { recursive:true });
    const info = await fs.lstat(temporaryRoot);
    if (!info.isDirectory() || info.isSymbolicLink() || path.resolve(await fs.realpath(temporaryRoot)) !== temporaryRoot) throw fail(503, 'The face comparison cache folder needs attention.');
    return fs.mkdtemp(path.join(temporaryRoot, 'job-'));
  }
  async function discard(directory) {
    if (!directory || path.dirname(path.resolve(directory)) !== temporaryRoot || !/^job-[A-Za-z0-9]+$/.test(path.basename(directory))) return;
    const info = await fs.lstat(directory).catch(() => null);
    if (info?.isDirectory() && !info.isSymbolicLink() && path.resolve(await fs.realpath(directory)) === directory) await fs.rm(directory, { recursive:true, force:true });
  }
  async function execute(characterId) {
    open(); const meta = await metadata(characterId), state = await runtimeStatus();
    if (!state.ready) throw fail(409, 'Prepare the local face comparison models first.');
    const current = await capture(meta, { buffers:true }); saveSnapshot(current);
    if (current.needsRepresentative || current.entries.get(current.canonicalId)?.status !== 'ready') return project(current, state);
    const model = state.modelVersion || 'unavailable', source = current.entries.get(current.canonicalId);
    const targets = [...new Set(current.rows.filter(row => row.assetId && row.view !== 'back').map(row => row.assetId))]
      .filter(id => current.entries.get(id)?.status === 'ready' && !comparisons.has(pairKey(model, source.hash, current.entries.get(id).hash)));
    if (targets.length) {
      let directory;
      try {
        directory = await temporaryDirectory();
        const anchorPath = path.join(directory, 'anchor.image'); await fs.writeFile(anchorPath, source.buffer, { flag:'wx', mode:0o600 });
        const images = [];
        for (const [index, id] of targets.entries()) { const filename = path.join(directory, `target-${index}.image`); await fs.writeFile(filename, current.entries.get(id).buffer, { flag:'wx', mode:0o600 }); images.push({ id, path:filename }); }
        const result = await runtime.compare({ anchorPath, images });
        const actualModel = result.modelVersion || model;
        if (actualModel !== model) throw fail(409, 'Face comparison models changed. Compare again.');
        const anchorResult = { status:workerStatus(result.anchor?.status), faceCount:Number.isSafeInteger(result.anchor?.faceCount) ? result.anchor.faceCount : 0 };
        remember(anchorResults, anchorKey(model, source.hash), anchorResult);
        const returned = new Map((result.items || []).filter(row => row && targets.includes(row.id)).map(row => [row.id, row]));
        for (const id of targets) {
          const row = returned.get(id), ownStatus = workerStatus(row?.status);
          let status = anchorStatus(anchorResult.status) || ownStatus;
          const score = status === 'ready' ? finiteScore(row?.cosine) : null;
          if (status === 'ready' && score === null) status = 'error';
          remember(comparisons, pairKey(model, source.hash, current.entries.get(id).hash), { status, score,
            faceCount:Number.isSafeInteger(row?.faceCount) ? row.faceCount : 0,
            warnings:Array.isArray(row?.warnings) ? row.warnings.filter(warning => ['small-face'].includes(warning)) : [], checkedAt:new Date(now()).toISOString() });
        }
      } finally { await discard(directory); }
    }
    // If another tab replaces a representative, reference or original bytes
    // during inference, only a freshly validated current projection is returned.
    return project(await snapshot(await metadata(characterId), true), await runtimeStatus());
  }
  function analyze(value) {
    const characterId = characterInput(value); open();
    if (tasks.has(characterId)) return tasks.get(characterId).promise;
    if (tasks.size >= 4) throw fail(429, 'Wait for the current Character face comparisons.');
    const task = { id:randomUUID(), status:tasks.size ? 'queued' : 'running' };
    const pending = tail.then(async () => { task.status = 'running'; return execute(characterId); });
    task.promise = pending.then(result => ({ ...result,
      status:result.items.filter(row => row.assetId && row.view !== 'back').every(row => row.status !== 'pending') ? 'complete' : 'idle',
    })).finally(() => tasks.delete(characterId));
    tail = task.promise.catch(() => {}); tasks.set(characterId, task); return task.promise;
  }
  // Any saved pictures held against the Character's representative face — a new reference view before it is approved, or a
  // picture made with the Character elsewhere — so the most alike can be kept. Nothing about the Character is changed.
  // Pictures that are not saved in the library yet (a Director canvas card, say), given as bytes, held against the
  // Character's representative face the same way. Nothing is stored; at most eight at a time.
  // An anchor picture may be given instead of the representative face: a turned face is held against the same person
  // turned the same way (their angle set), not against their front face.
  async function scoreImages({ characterId: raw, images, anchor: anchorBytes = null } = {}) {
    const characterId = characterInput({ characterId: raw }), rows = (Array.isArray(images) ? images : []).filter(row => row && typeof row.id === 'string' && Buffer.isBuffer(row.buffer) && row.buffer.length && row.buffer.length <= MAX_IMAGE_BYTES).slice(0, 8);
    if (!rows.length) throw fail(400, 'Give up to eight pictures to compare.'); open();
    const meta = await metadata(characterId), state = await runtimeStatus(); if (meta.needsRepresentative || !meta.canonicalId) throw fail(409, 'Choose this Character\'s representative face first.');
    if (!state.ready) throw fail(503, 'Face comparison is not ready. Prepare it in the Character menu first.');
    let directory;
    try { directory = await temporaryDirectory(); const anchorPath = path.join(directory, 'anchor.image'), anchor = Buffer.isBuffer(anchorBytes) && anchorBytes.length && anchorBytes.length <= MAX_IMAGE_BYTES ? { buffer: anchorBytes } : await gallery.readImageForEdit(meta.canonicalId, { original:true });
      if (!Buffer.isBuffer(anchor?.buffer) || !anchor.buffer.length) throw fail(409, 'A picture could not be read.'); await fs.writeFile(anchorPath, anchor.buffer, { flag:'wx', mode:0o600 });
      const list = []; for (const [index, row] of rows.entries()) { const filename = path.join(directory, `target-${index}.image`); await fs.writeFile(filename, row.buffer, { flag:'wx', mode:0o600 }); list.push({ id: row.id, path: filename }); }
      const result = await runtime.compare({ anchorPath, images: list }), anchorState = workerStatus(result.anchor?.status), found = new Map((result.items || []).map(row => [row.id, row]));
      return { characterId, items: rows.map(({ id }) => { const row = found.get(id), status = anchorStatus(anchorState) || workerStatus(row?.status), cosine = status === 'ready' ? finiteScore(row?.cosine) : null;
        return { id, status: status === 'ready' && cosine === null ? 'error' : status, score: cosine, faceCount: Number.isSafeInteger(row?.faceCount) ? row.faceCount : 0, ...(Number.isFinite(row?.turn) ? { turn: row.turn } : {}), ...(Number.isFinite(row?.eyes) ? { eyes: row.eyes } : {}), ...(Array.isArray(row?.faces) ? { faces: row.faces.filter(face => Array.isArray(face) && face.length === 14 && face.every(Number.isFinite)).slice(0, 8) } : {}), ...(Array.isArray(row?.size) ? { size: row.size } : {}) }; }) }; }
    finally { await discard(directory); }
  }
  async function score(value) {
    input(value, ['characterId', 'assetIds']); const characterId = characterInput({ characterId: value.characterId }), ids = [...new Set(Array.isArray(value.assetIds) ? value.assetIds : [])].filter(id => typeof id === 'string' && ID.test(id)).slice(0, 8);
    if (!ids.length) throw fail(400, 'Choose up to eight saved pictures to compare.'); open();
    const meta = await metadata(characterId), state = await runtimeStatus(); if (meta.needsRepresentative || !meta.canonicalId) throw fail(409, 'Choose this Character\'s representative face first.');
    if (!state.ready) throw fail(503, 'Face comparison is not ready. Prepare it in the Character menu first.');
    const model = state.modelVersion || 'unavailable', read = async id => { const image = await gallery.readImageForEdit(id, { original:true }); if (!Buffer.isBuffer(image?.buffer) || !image.buffer.length || image.buffer.length > MAX_IMAGE_BYTES) throw fail(409, 'A picture could not be read.'); return image.buffer; };
    let directory;
    try { directory = await temporaryDirectory(); const anchorPath = path.join(directory, 'anchor.image'); await fs.writeFile(anchorPath, await read(meta.canonicalId), { flag:'wx', mode:0o600 });
      const images = []; for (const [index, id] of ids.entries()) { const filename = path.join(directory, `target-${index}.image`); await fs.writeFile(filename, await read(id), { flag:'wx', mode:0o600 }); images.push({ id, path:filename }); }
      const result = await runtime.compare({ anchorPath, images }), anchor = workerStatus(result.anchor?.status), rows = new Map((result.items || []).map(row => [row.id, row]));
      return { characterId, canonicalId:meta.canonicalId, modelVersion:result.modelVersion || model, items: ids.map(id => { const row = rows.get(id), status = anchorStatus(anchor) || workerStatus(row?.status), cosine = status === 'ready' ? finiteScore(row?.cosine) : null;
        return { assetId:id, status:status === 'ready' && cosine === null ? 'error' : status, score:cosine, faceCount:Number.isSafeInteger(row?.faceCount) ? row.faceCount : 0 }; }) }; }
    finally { await discard(directory); }
  }
  // How alike two views' body outlines are (on the plain reference background): the width of the shoulders, and of the body at the
  // bottom of the frame, each against the width of the head. A back view is held against the front view it was turned from.
  async function outline(buffer) {
    const { default: sharp } = await import('sharp'), W = 256, H = 384, { data } = await sharp(buffer).removeAlpha().resize(W, H, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true });
    const at = (x, y) => (y * W + x) * 3, corner = []; for (let y = 0; y < 12; y++) for (const x of [...Array(12).keys(), ...Array.from({ length: 12 }, (_, i) => W - 1 - i)]) corner.push([data[at(x, y)], data[at(x, y) + 1], data[at(x, y) + 2]]);
    const bg = [0, 1, 2].map(c => corner.map(p => p[c]).sort((a, b) => a - b)[corner.length >> 1]), inside = (x, y) => Math.abs(data[at(x, y)] - bg[0]) + Math.abs(data[at(x, y) + 1] - bg[1]) + Math.abs(data[at(x, y) + 2] - bg[2]) > 60;
    const widths = Array.from({ length: H }, (_, y) => { let first = -1, last = -1; for (let x = 0; x < W; x++) if (inside(x, y)) { if (first < 0) first = x; last = x; } return last - first >= 4 ? last - first : 0; });
    const top = widths.findIndex(w => w > 4); if (top < 0) return null;
    let neck = top + 20; for (let y = top + 20; y < Math.min(H, top + 130); y++) if (widths[y] < widths[neck]) neck = y;
    const head = Math.max(...widths.slice(top, neck)), shoulder = Math.max(...widths.slice(neck, Math.min(H, neck + 80))), bottom = widths.slice(H - 30, H - 5).sort((a, b) => a - b)[12] || 0;
    return head > 0 ? { shoulderHead: shoulder / head, bottomHead: bottom / head, edge: shoulder >= W - 4 } : null;
  }
  async function bodyCompare(value) {
    input(value, ['baseAssetId', 'assetIds']); if (typeof value.baseAssetId !== 'string' || !ID.test(value.baseAssetId)) throw fail(400, 'Choose the view to compare with.');
    const ids = [...new Set(Array.isArray(value.assetIds) ? value.assetIds : [])].filter(id => typeof id === 'string' && ID.test(id)).slice(0, 8); if (!ids.length) throw fail(400, 'Choose up to eight saved pictures to compare.'); open();
    const read = async id => { const image = await gallery.readImageForEdit(id, { original:true }); if (!Buffer.isBuffer(image?.buffer)) throw fail(409, 'A picture could not be read.'); return image.buffer; };
    const base = await outline(await read(value.baseAssetId));
    const items = []; for (const id of ids) { const row = await outline(await read(id)).catch(() => null);
      if (!base || !row) { items.push({ assetId:id, status:'no-outline', difference:null }); continue; }
      // (Only the shoulders: what reaches the bottom of the frame differs with how the arms hang and where the frame cuts them.)
      const difference = Math.abs(row.shoulderHead - base.shoulderHead) / base.shoulderHead;
      items.push({ assetId:id, status:'ready', difference:Math.round(difference * 1000) / 1000, shoulderHead:Math.round(row.shoulderHead * 100) / 100, ...(row.edge || base.edge ? { warning:'touches-edge' } : {}) }); }
    return { baseAssetId:value.baseAssetId, base: base ? { shoulderHead:Math.round(base.shoulderHead * 100) / 100 } : null, items };
  }
  // A back view has no face to compare, so a person looks — here the signed-in AI (Claude or Codex), as a person would: the
  // view it was turned from beside the tries, "is this that same person, seen from straight behind?". Measured outlines could
  // not tell the tries a person picked from the ones they passed over (they all overlapped the front by 82–87 %). A try where
  // a face can be found is not a back view at all and is set aside before the AI is asked.
  const BACK_ROLES = { back: 'upper-body (head to waist)', fullbodyBack: 'full-body (head to feet)' };
  async function backJudge(value) {
    input(value, ['characterId', 'role', 'baseAssetId', 'assetIds', 'provider']);
    const characterId = characterInput({ characterId: value.characterId }), role = value.role;
    if (!BACK_ROLES[role]) throw fail(400, 'Choose a back view to judge.');
    if (typeof value.baseAssetId !== 'string' || !ID.test(value.baseAssetId)) throw fail(400, 'Choose the view the back view was turned from.');
    const ids = [...new Set(Array.isArray(value.assetIds) ? value.assetIds : [])].filter(id => typeof id === 'string' && ID.test(id)).slice(0, 4);
    if (!ids.length) throw fail(400, 'Choose up to four tries to judge.'); open();
    if (typeof think !== 'function') throw fail(503, 'No AI is available to look at back views. Sign in to Claude or Codex in Synavique.');
    let faces = new Map(); try { faces = new Map(((await score({ characterId, assetIds: ids }))?.items || []).map(row => [row.assetId, row.faceCount || 0])); } catch { /* face check unavailable: the AI still looks */ }
    const turned = ids.filter(id => !(faces.get(id) > 0)), items = ids.filter(id => faces.get(id) > 0).map(id => ({ assetId: id, score: 0, ok: false, note: 'A face is visible: this is not a view from behind.' }));
    if (!turned.length) return { role, best: null, ok: false, items };
    // The AI only has to look: send each picture as a JPEG at most 1536 px on its long side. Larger reference views
    // (2048×3072 PNG, 6–7 MB) are over the AI runner's 4 MB per-picture limit and were refused before any AI saw them.
    const read = async id => { const image = await gallery.readImageForEdit(id, { original:true }); if (!Buffer.isBuffer(image?.buffer) || !image.buffer.length || image.buffer.length > MAX_IMAGE_BYTES) throw fail(409, 'A picture could not be read.');
      let bytes; try { bytes = await sharp(image.buffer, { limitInputPixels: 64_000_000 }).rotate().resize({ width: 1536, height: 1536, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#808080' }).jpeg({ quality: 90 }).toBuffer(); }
      catch { throw fail(409, 'A picture could not be read.'); }
      return { bytes, mime: 'image/jpeg' }; };
    const pictures = [await read(value.baseAssetId), ...await Promise.all(turned.map(read))];
    const attachments = pictures.map((item, index) => ({ id: 'picture-' + (index + 1), kind: 'image', mime: item.mime, name: `image-${index + 1}.${item.mime === 'image/png' ? 'png' : 'jpg'}`, size: item.bytes.length, bytes: item.bytes, sha256: createHash('sha256').update(item.bytes).digest('hex') }));
    const prompt = [`You check reference pictures of one character for an app. Image 1 is the ${role === 'back' ? 'upper-body front view' : 'full-body front view'} of the character.`,
      `Images 2 to ${pictures.length} are tries at the same character's ${BACK_ROLES[role]} BACK view: the same person turned around, straight from behind, in the same framing, scale and swimwear.`,
      'For each try, judge it the way a person picking references would — "this feels like the very same person from behind": hair (colour, length, shape, how it sits at the nape), build and musculature (shoulder width, back, arms, waist, legs), skin tone, proportions and height in the frame, the same swimwear; and that it really is from straight behind (no face, no turned head or body), with nothing cut off that the front view shows. Small changes of light are fine.',
      'Give each try a score from 0 to 10 (10: unmistakably the same person from behind; 7: good enough to use; below 7: something a person would notice) and one short note in English of what differs (or "matches").',
      'Answer with JSON only, no other text: {"items":[{"image":2,"score":8,"note":"…"}, …]}'].join('\n');
    // Without a chosen AI: Claude first, and Codex when Claude's CLI login has run out (it signs itself out after a while).
    const order = value.provider ? [value.provider] : ['claude', 'codex'], loginGone = err => ['AUTH_REQUIRED', 'API_AUTH_DISABLED'].includes(err?.code);
    let text, lastError;
    for (const provider of order) {
      try { text = await think({ prompt, attachments, provider }); lastError = null; break; }
      catch (err) { lastError = err; if (!loginGone(err)) break; }
    }
    if (lastError) throw loginGone(lastError) ? fail(503, 'No signed-in AI could look at the back views. Sign in to Claude or Codex in Synavique (Claude signs itself out after a while).')
      : lastError.statusCode ? lastError : fail(502, 'The AI could not look at the back views: ' + String(lastError.message || 'unknown error').slice(0, 200));
    const json = (() => { const match = String(text || '').match(/\{[\s\S]*\}/); try { return JSON.parse(match ? match[0] : ''); } catch { return null; } })();
    if (!Array.isArray(json?.items)) throw fail(502, 'The AI did not answer with a judgement. Try again.');
    for (const [index, id] of turned.entries()) { const row = json.items.find(item => Number(item?.image) === index + 2), points = Number(row?.score);
      items.push({ assetId: id, score: Number.isFinite(points) ? Math.max(0, Math.min(10, points)) : null, ok: Number.isFinite(points) && points >= 7, note: String(row?.note || '').slice(0, 300) }); }
    const ranked = items.filter(row => Number.isFinite(row.score)).sort((one, two) => two.score - one.score), best = ranked[0] || null;
    return { role, best: best?.assetId || null, ok: Boolean(best?.ok), items: ids.map(id => items.find(row => row.assetId === id)) };
  }
  async function activityJobs() {
    const jobs = [...tasks.values()].map(task => ({ id:'character-face-'+task.id, action:'character-face-comparison', status:task.status,
      titleEn:'Character face comparison', titleKo:'캐릭터 얼굴 비교' }));
    const state = await runtimeStatus();
    if (preparing || state.state === 'preparing') jobs.push({ id:'character-face-prepare', action:'character-face-prepare', status:'running', titleEn:'Preparing face comparison', titleKo:'얼굴 비교 준비' });
    return jobs;
  }
  return { read, analyze, prepare, score, scoreImages, body: bodyCompare, backJudge, activityJobs, async activeCount() { return (await activityJobs()).length; }, async busy() { return (await activityJobs()).length > 0; },
    async handle({ method, path:route, query = {}, body = {} } = {}) {
      if (!/^\/api\/character-studio\/face-similarity(?:\/(?:analyze|prepare|score|score-images|body|back-judge))?$/.test(route || '')) return null;
      if (route.endsWith('/back-judge')) { if (method !== 'POST') throw fail(405, 'Use POST to judge back views.'); return { data:await backJudge(body) }; }
      if (route.endsWith('/body')) { if (method !== 'POST') throw fail(405, 'Use POST to compare body outlines.'); return { data:await bodyCompare(body) }; }
      // Pictures not saved in the gallery (an engine trial, say), sent as data URLs: the same measure the canvas uses.
      if (route.endsWith('/score-images')) { if (method !== 'POST') throw fail(405, 'Use POST to score pictures against a Character face.');
        const images = (Array.isArray(body?.images) ? body.images : []).slice(0, 8).map(row => { const match = /^data:image\/(?:png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(row?.dataUrl || '')); return match && typeof row.id === 'string' ? { id: row.id.slice(0, 80), buffer: Buffer.from(match[1], 'base64') } : null; }).filter(Boolean);
        return { data:await scoreImages({ characterId: body?.characterId, images }) }; }
      if (route.endsWith('/score')) { if (method !== 'POST') throw fail(405, 'Use POST to score pictures against a Character face.'); return { data:await score(body) }; }
      if (route.endsWith('/prepare')) { if (method !== 'POST') throw fail(405, 'Use POST to prepare face comparison.'); input(query instanceof URLSearchParams ? Object.fromEntries(query) : query, []); return { data:await prepare(body) }; }
      if (route.endsWith('/analyze')) { if (method !== 'POST') throw fail(405, 'Use POST to compare Character faces.'); input(query instanceof URLSearchParams ? Object.fromEntries(query) : query, []); return { data:await analyze(body) }; }
      if (method !== 'GET') throw fail(405, 'Use GET to read Character face comparisons.');
      if (query instanceof URLSearchParams && [...query].length !== 1) throw fail(400, 'Choose one saved Character.');
      return { data:await read(query instanceof URLSearchParams ? Object.fromEntries(query) : query) };
    },
    close() {
      if (closing) return closing;
      closed = true;
      // Stop an active CPU child before draining its request. Waiting for the
      // request first would hold app shutdown until the worker timeout.
      closing = Promise.allSettled([Promise.resolve().then(() => runtime.close?.()), tail, preparing, ...validations.values()])
        .then(() => { comparisons.clear(); anchorResults.clear(); snapshots.clear(); });
      return closing;
    },
  };
}
