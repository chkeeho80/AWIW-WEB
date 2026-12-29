import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const PAGE = 50, FEATURED_PAGES = 2, COLLECTION_PAGES = 4, AT_ONCE = 4, FRESH_MS = 6 * 60 * 60 * 1000;
// Only pictures anyone may see: their words are handed to an AI that turns the rest away.
const RATINGS = new Set(['PG', 'PG13']);

/** What a remix needs of a Curate picture; null when it cannot be a material. */
export function materialOf(item) {
  const prompt = typeof item?.prompt === 'string' ? item.prompt.trim() : '', rating = item?.contentRating;
  if (!item?.id || !item.previewUrl || !(item.width > 0 && item.height > 0) || prompt.length < 200) return null;
  if (!rating?.known || rating.blocked || !RATINGS.has(rating.level)) return null;
  return { id: item.id, previewUrl: item.previewUrl, width: item.width, height: item.height, prompt: prompt.slice(0, 900) };
}

/** The pictures a remix is made from: Civitai's featured ones and the person's registered collections, kept on this PC and
 *  read again when they are older than six hours. */
export function createRemixMaterials({ operations, file = null, now = Date.now }) {
  let kept = { at: 0, places: '', items: [] }, reading = null, soFar = [];
  /** Those who wait for a few pictures while a round is read. */
  const waiters = new Set();
  if (file) try { const saved = JSON.parse(readFileSync(file, 'utf8')); if (Array.isArray(saved?.items)) kept = saved; } catch { /* Nothing was kept yet. */ }
  const keep = () => {
    if (!file) return;
    try { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file + '.tmp', JSON.stringify(kept)); renameSync(file + '.tmp', file); } catch { /* It is read again next time. */ }
  };

  async function readAll(collections, places) {
    const found = new Map(); let refused = null;
    const read = async (query, pages) => {
      let cursor = null;
      for (let page = 0; page < pages && refused?.statusCode !== 429; page++) {
        const result = await query({ limit: PAGE, ...(cursor ? { cursor } : { refresh: true }) });
        for (const item of result.items || []) { const material = materialOf(item); if (material) found.set(material.id, material); }
        soFar = [...found.values()];
        for (const waiter of waiters) if (soFar.length >= waiter.least) { waiters.delete(waiter); waiter.resolve(soFar); }
        if (!(cursor = result.nextCursor)) return;
      }
    };
    const waiting = [[operations.queryFeatured, FEATURED_PAGES], ...collections.map(({ id }) => [input => operations.queryCollection({ ...input, collectionId: id }), COLLECTION_PAGES])];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      for (let next; (next = waiting.shift());) try { await read(...next); } catch (error) { refused = error; }
    }));
    if (!found.size) { if (refused) throw refused; return []; }
    // A round that was refused half-way adds to what was kept instead of taking its place.
    if (refused && kept.places === places) for (const item of kept.items) if (!found.has(item.id)) found.set(item.id, item);
    kept = { at: refused ? 0 : now(), places, items: [...found.values()] };
    keep();
    return kept.items;
  }

  /** The pictures to draw from: at once when they are kept, else as soon as there are this many. */
  async function read(least) {
    const collections = (await operations.listCollections()).items || [];
    const places = collections.map(item => item.id).sort((a, b) => a - b).join(), have = kept.places === places && kept.items.length >= least;
    if (have && now() - kept.at < FRESH_MS) return kept.items;
    reading ??= readAll(collections, places).finally(() => { reading = null; soFar = []; waiters.clear(); });
    if (have) { reading.catch(() => {}); return kept.items; }
    if (soFar.length >= least) return soFar;
    return Promise.race([new Promise(resolve => waiters.add({ least, resolve })), reading]);
  }
  return { read };
}
