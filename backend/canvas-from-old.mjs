// Canvases made before a card held all of its own takes (0.2.0 and earlier) become canvases like any other, once, when the app
// starts. The canvas as it was is kept beside the others ("before-one-kind") and is never read again.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { inputKey, kindOf, startingCare, wireRole } from '../shared/canvas-direct.js';
import { faceAndBody } from '../shared/canvas-direct-person.js';
import { PICTURE_RECIPE } from '../shared/model-choice.js';

const RATIOS = { '16:9': [1344, 768], '9:16': [768, 1344], '1:1': [1024, 1024], '4:3': [1024, 768], '3:4': [768, 1024], '2:3': [768, 1152], '3:2': [1152, 768] };
const FPS = 24, KEPT = ['id', 'kind', 'mode', 'title', 'x', 'y', 'w', 'text', 'intent', 'size', 'fileId', 'assetId', 'characterId', 'pictures', 'about', 'vocalsFileId', 'vocalsFor'];
const some = row => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== undefined && value !== null && value !== ''));
const heldKey = result => result?.fileId || (result?.promptId ? `${result.promptId}:${result.index}` : '');

function settingsOf(card, words) {
  const kind = kindOf(card), prompt = [card.prompt, ...words].map(part => (part || '').trim()).filter(Boolean).join('\n\n'), [width, height] = RATIOS[card.ratio] || RATIOS['16:9'];
  const loras = card.loras?.map(row => ({ name: row.name, strengthModel: row.strength, strengthClip: row.strength }));
  if (kind === 'join') return some({ titled: card.titled || undefined, captions: card.subtitled ? card.captionAt || 'bottom' : undefined });
  if (kind === 'image') { const { sampler, scheduler, ...files } = card.picked || {}; return some({ prompt, recipeId: card.recipeId || PICTURE_RECIPE, modelName: card.modelName, width, height, editEngine: card.editEngine, loras, ...files, generation: some({ steps: card.steps, cfg: card.cfg, sampler, scheduler }) }); }
  if (kind === 'video') return some({ prompt, recipeId: card.recipeId, videoModel: card.videoModel, modelName: card.modelName, width, height, seconds: card.seconds, steps: card.steps, loras });
  if (kind === 'song') return some({ prompt, lyrics: card.lyrics, recipeId: card.recipeId, seconds: card.seconds, steps: card.steps });
  return some({ prompt, seconds: kind === 'sound' ? card.seconds : undefined, voiceId: card.voiceId });
}
/** Where an earlier take belongs: the card of its name (one put on hold says so before it), the nearest where there are several. */
function mainOf(take, cards) {
  const name = /^(.*?) · (?:이전|earlier) \d+$/.exec(take.title || '')?.[1]; if (name === undefined) return null;
  const far = card => Math.hypot(card.x - take.x, card.y - take.y);
  return cards.filter(card => card.kind === take.kind && (card.mode || '') === (take.mode || '') && String(card.title || '').replace(/^\(보류\) /, '') === name.replace(/^\(보류\) /, '')).sort((a, b) => far(a) - far(b))[0] || null;
}
/** The stretch of a video a film was joined of, in frames: said as frames left out at its start and seconds kept. */
function stretch(card, result) {
  if (!card.skip && !card.keep) return undefined; const from = card.skip || 0, all = result?.engine?.frames || Math.round((result?.seconds || card.seconds || 0) * FPS), to = card.keep ? from + Math.round(card.keep * FPS) : all;
  const end = all ? Math.min(to, all) : to; return end > from ? [from, end] : undefined;
}
/** @param {any} old @param {() => string} [newId] */
export function canvasFromOld(old, newId = randomUUID) {
  if (old.direct) return old;
  const { preset: _preset, stages: _stages, ...board } = structuredClone(old), results = board.results || {}, all = new Map(board.nodes.map(card => [card.id, card]));
  const early = board.nodes.filter(card => results[card.id]?.earlier === true), cards = board.nodes.filter(card => !early.includes(card)), into = new Map();
  for (const take of early) { const leads = board.wires.some(wire => wire.from === take.id && !early.includes(all.get(wire.to))), main = leads ? null : mainOf(take, cards); if (main) into.set(take.id, main.id); }
  // (One that belongs to no card, or that another card is made of, stays a card.)
  const nodes = board.nodes.filter(card => !into.has(card.id)), at = new Map(nodes.map(card => [card.id, card])), words = id => board.wires.filter(wire => wire.to === id && all.get(wire.from)?.kind === 'text').map(wire => all.get(wire.from).text);
  const wires = [];
  const timed = wire => { const card = at.get(wire.from); return Number.isFinite(card?.at) ? card.at : 0; };
  for (const wire of [...board.wires].sort((a, b) => a.to === b.to && at.get(a.to)?.mode === 'join' ? timed(a) - timed(b) : 0)) {
    const from = at.get(wire.from), to = at.get(wire.to); if (!from || !to) continue;
    const kind = kindOf(to), picture = kindOf(from) === 'image', beside = kind === 'video' && picture && (to.via === 'reference' || to.start === false || from.prop || from.worn), last = kind === 'video' && picture && to.ends && !beside;
    const asked = last && wires.some(row => row.to === to.id && row.role === 'start') ? 'end' : beside || kind === 'video' && picture && wires.some(row => row.to === to.id && row.role === 'start') ? 'ref' : kind === 'video' && picture ? 'start' : undefined;
    const row = { id: wire.id, from: from.id, to: to.id }, role = wireRole({ ...row, role: asked }, from, to, wires); if (!role) continue;
    const use = role === 'clip' ? stretch(from, results[from.id]) : undefined, seam = role === 'clip' ? to.sound?.seams?.[from.id] : undefined;
    wires.push(some({ ...row, role, use, seam, mute: role === 'clip' && from.mute || undefined })); }
  const takes = {}, shown = {}, kept = {};
  const keyNow = card => card.kind === 'character' ? (({ face, body }) => face ? face.assetId + (body ? '+' + body.assetId : '') : '')(faceAndBody(card.pictures)) : heldKey(results[card.id]) || card.fileId || card.assetId || '';
  const tight = id => wires.some(wire => wire.to === id && at.get(wire.from).tight), careOf = card => [...startingCare(kindOf(card)), ...(kindOf(card) === 'join' && tight(card.id) ? ['tight'] : [])];
  const takeOf = (card, result, main) => { const made = result.inputs, brought = main ? wires.filter(wire => wire.to === card.id) : [], later = wire => String(results[wire.from]?.at || '') > String(result.at || '');
    return some({ id: newId(), kind: result.kind, promptId: result.fileId ? undefined : result.promptId, index: result.fileId ? undefined : result.index, fileId: result.fileId, size: card.size, seconds: result.seconds, ...(result.kind === 'video' ? { fps: FPS, frames: result.engine?.frames || Math.round((result.seconds || 0) * FPS) || undefined, maker: result.engine?.model } : {}),
      settings: settingsOf(card, words(card.id)), care: kindOf(card) === 'join' ? careOf(card) : [], at: result.at, took: result.took,
      // (What it was made of is known of the take the card shows: something wired in or made since has no name here, and the card says so. The old canvas wrote down pictures and videos only, and nothing at all at first.)
      wires: main && kindOf(card) === 'join' && !brought.some(later) ? brought.map(({ id: _id, to: _to, ...wire }) => wire) : undefined,
      inputs: main && (made || !brought.length) ? brought.map(wire => { const from = at.get(wire.from); return { role: wire.role, from: from.id, key: !later(wire) && (['character', 'audio'].includes(from.kind) || made.includes(from.id)) ? inputKey(wire.role, keyNow(from)) : '' }; }) : undefined }); };
  for (const card of nodes) {
    const result = results[card.id], rows = early.filter(take => into.get(take.id) === card.id).map(take => [take, results[take.id]]).filter(([, row]) => row.status === 'done').sort((a, b) => String(a[1].at || '').localeCompare(String(b[1].at || ''))).map(([take, row]) => takeOf(take, row, false));
    const now = result?.status === 'done' ? takeOf(card, result, true) : rows.at(-1);
    if (now && now !== rows.at(-1)) rows.push(now);
    if (rows.length) { takes[card.id] = rows; shown[card.id] = now.id; }
    if (result?.status === 'failed') kept[card.id] = { status: 'failed', error: result.error, at: result.at };
    else if (now) kept[card.id] = some({ status: 'done', kind: now.kind, fileId: now.fileId, promptId: now.promptId, index: now.index, size: now.size, takeId: now.id, at: now.at });
  }
  const carded = nodes.map(card => { const row = some(Object.fromEntries(KEPT.map(key => [key, card[key]]))); row.title = card.title || '';
    if (card.kind === 'text') return { ...row, ...(card.mh ? { size: [card.w, card.mh] } : {}) }; if (card.kind === 'character' && card.pictures?.length) return row;
    if (card.kind === 'character') { row.casting = true; row.pictures = []; }
    row.settings = settingsOf(card, words(card.id)); row.care = careOf(card); return row; });
  const groups = (board.groups || []).map(({ approved: _approved, ...group }) => ({ ...group, nodeIds: group.nodeIds.filter(id => at.has(id)) })).filter(group => group.nodeIds.length);
  return { ...board, direct: true, revision: (board.revision || 1) + 1, layoutRevision: (board.layoutRevision || 1) + 1, nodes: carded, wires, groups, results: kept, takes, shown };
}
/** Every canvas of the older kind in these folders is written anew; the one it was goes to `keep` first. */
export async function convertOldCanvases(roots, keep) {
  let count = 0;
  for (const root of roots) { let names = []; try { names = await readdir(root); } catch { continue; }
    for (const name of names) { if (!name.endsWith('.json')) continue;
      try { const path = join(root, name), text = await readFile(path, 'utf8'), old = JSON.parse(text); if (!Array.isArray(old?.nodes) || !Array.isArray(old.wires) || old.direct) continue;
        await mkdir(keep, { recursive: true }); await writeFile(join(keep, name), text, { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error; });
        const next = canvasFromOld(old), temp = path + '.' + randomUUID() + '.tmp'; await writeFile(temp, JSON.stringify(next), { mode: 0o600 }); await replaceAtomicFile(temp, path); count += 1;
      } catch (error) { console.warn('An older canvas could not be brought over and was left as it is:', name, error?.message || error); } } }
  return count;
}
