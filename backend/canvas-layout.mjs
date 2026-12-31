// What a canvas may hold: its cards, wires and groups as they are sent, cleaned; and what a card holds.
import { fail } from './app-error.mjs';
import { chosenTake, cleanDirectNode, cleanDirectWire } from './canvas-direct.mjs';
import { isObject as plain } from './plain-values.mjs';
import { wireRole } from '../shared/canvas-direct.js';
import { songAs } from '../shared/canvas-direct-sound.js';

export const ID = /^[A-Za-z0-9_-]{1,128}$/;
const KINDS = new Set(['text', 'image', 'video', 'audio', 'character']);
// boards / files: a person's own canvases and what they made on them are never refused for being many — the numbers only
// keep one canvas file from growing without end (a canvas file of 20000 file rows is still a few MB).
// text: a long script or cut list fits on a text card (200000 characters ≈ a hundred pages); prompt: far past what an
// engine reads. A card over either is refused with its name (cardText), never cut short without a word.
export const LIMITS = { boards: 100000, nodes: 2000, wires: 6000, groups: 400, text: 200000, prompt: 8000, name: 160, uploadBytes: 96 * 1024 * 1024, files: 20000 };
const WIDTHS = { text: 300, audio: 300, character: 240 };
const mediaKind = mime => mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'image';

export const words = (value, max) => typeof value === 'string' ? value.slice(0, max) : '';
// A card's own writing (text, prompt, lyrics) as the person or the AI wrote it: too long is refused, not cut short.
const cardText = (row, key, max) => { const value = typeof row[key] === 'string' ? row[key] : '';
  if (value.length > max) throw fail(413, `The card "${String(row.title || row.kind || '').slice(0, 80)}" holds ${value.length} characters in its ${key}; a card holds at most ${max}. Split it over more cards.`, 'canvas_card_too_long');
  return value; };
const within = (value, min, max, fallback) => Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

export function cleanCanvasLayout(body, files = {}) {
  const nodes = [], seen = new Set();
  for (const row of Array.isArray(body?.nodes) ? body.nodes.slice(0, LIMITS.nodes) : []) {
    if (!plain(row) || !ID.test(row.id || '') || seen.has(row.id) || !KINDS.has(row.kind)) continue; seen.add(row.id);
    const node = { id: row.id, kind: row.kind, title: words(row.title, 120), x: Math.round(within(row.x, -1e6, 1e6, 0)), y: Math.round(within(row.y, -1e6, 1e6, 0)), w: Math.round(within(row.w, 180, 1600, WIDTHS[row.kind] || 360)) };
    if (Array.isArray(row.size) && row.size.length === 2 && row.size.every(part => Number.isInteger(part) && part > 0 && part < 20000)) node.size = [row.size[0], row.size[1]];
    // (Where a step put it: a card that stands elsewhere was moved by hand.)
    if (Array.isArray(row.placed) && row.placed.length === 2 && row.placed.every(Number.isInteger)) node.placed = [row.placed[0], row.placed[1]];
    if (row.kind === 'text') node.text = cardText(row, 'text', LIMITS.text);
    else if (row.kind === 'character') { const about = words(row.about, 2000).trim(); if (about) node.about = about;
      node.pictures = (Array.isArray(row.pictures) ? row.pictures : []).filter(item => plain(item) && ID.test(item.assetId || '')).slice(0, 16).map(item => ({ assetId: item.assetId, view: words(item.view, 40) }));
      if (ID.test(row.characterId || '')) node.characterId = row.characterId; else if (node.pictures.length) continue; }
    // A card may hold a file put on the canvas, or something from the library.
    else { if (ID.test(row.fileId || '') && files[row.fileId]) node.fileId = row.fileId; else if (ID.test(row.assetId || '')) node.assetId = row.assetId;
      if (row.kind === 'audio') { node.mode = ['music', 'sound'].includes(row.mode) ? row.mode : 'voice';
        // A song card may also hold its voice alone (the vocal track separated from the band).
        if (node.mode === 'music' && ID.test(row.vocalsFileId || '') && String(files[row.vocalsFileId]?.mime || '').startsWith('audio/')) { node.vocalsFileId = row.vocalsFileId; if (typeof row.vocalsFor === 'string') node.vocalsFor = row.vocalsFor.slice(0, 200); } }
      else { if (row.kind === 'video' && row.mode === 'join') node.mode = 'join';
        // (What a viewer must see in it, as it was written on a canvas of before 2026-12-27.)
        const intent = words(row.intent, 400).trim(); if (intent) node.intent = intent; } }
    nodes.push(cleanDirectNode(row, node));
  }
  const wires = [], pairs = new Set(), card = id => nodes.find(node => node.id === id);
  for (const row of Array.isArray(body?.wires) ? body.wires.slice(0, LIMITS.wires) : []) {
    if (!plain(row) || !ID.test(row.id || '') || !card(row.from) || !card(row.to) || row.from === row.to || pairs.has(row.from + '>' + row.to)) continue;
    const role = wireRole(row, card(row.from), card(row.to), wires); if (!role) continue;
    pairs.add(row.from + '>' + row.to); wires.push({ id: row.id, from: row.from, to: row.to, role, ...cleanDirectWire(row) });
  }
  const groups = [];
  for (const row of Array.isArray(body?.groups) ? body.groups.slice(0, LIMITS.groups) : []) {
    if (!plain(row) || !ID.test(row.id || '') || !Array.isArray(row.nodeIds)) continue;
    const nodeIds = [...new Set(row.nodeIds.filter(id => seen.has(id)))]; if (nodeIds.length) groups.push({ id: row.id, name: words(row.name, 120), nodeIds, ...(row.folded === true ? { folded: true } : {}) });
  }
  return { nodes, wires, groups };
}

// A line of a song put where it is sung. Returns what is wrong with the request, or null when the line was placed.
export function canvasPlaceLine(song, index, from, to) { const line = Number.isInteger(index) ? song?.lines?.[index] : null; if (!line) return 'that line of the song was not found.';
  const before = song.lines[index - 1], after = song.lines[index + 1];
  if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to > song.seconds + .01 || to - from < .15 || before && from < before.from + .05 || after && to > after.to - .05) return 'a line stays inside the song, begins after the line before it begins and ends before the line after it ends.';
  line.from = Math.round(from * 100) / 100; line.to = Math.round(Math.min(song.seconds, to) * 100) / 100; delete line.about; line.byHand = true;
  if (before && before.to > line.from) before.to = line.from; if (after && after.from < line.to) after.from = line.to;
  song.timing = song.lines.some(row => row.about) || song.untimed?.length ? 'partly measured' : 'measured'; return null; }

// What is known of the song a card holds now, its lines as they are written on the card. null: not measured yet, or not with these words.
export function songOn(board, card) {
  const song = board.songs?.[card.id]; if (!song || song.key !== canvasMedia(board, card)?.key) return null;
  return card.fileId || card.assetId ? songAs(song, card.settings?.lyrics) : song;
}

// What a card holds: what it made, a file put on the canvas, or something from the library.
export function canvasMedia(board, row) {
  const now = board.results?.[row.id], take = now?.status !== 'done' ? chosenTake(board, row.id) : null, result = take ? { ...take, status: 'done' } : now;
  if (result?.status === 'done') return result.fileId ? { kind: result.kind, fileId: result.fileId, key: result.fileId } : { kind: result.kind, promptId: result.promptId, index: result.index, key: `${result.promptId}:${result.index}` };
  const file = row.fileId && board.files?.[row.fileId]; if (file) return { kind: mediaKind(file.mime), fileId: row.fileId, key: row.fileId, ...(file.size ? { size: file.size } : {}) };
  return row.assetId && row.kind !== 'character' && row.kind !== 'text' ? { kind: row.kind, assetId: row.assetId, key: row.assetId, ...(row.size ? { size: row.size } : {}) } : null;
}
