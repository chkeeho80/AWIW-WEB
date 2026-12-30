// Free stock video sites, searched from the app so a person can find a dance to follow without leaving it.
// Each site keeps its own rules: results are cached for a day, nothing is fetched in bulk, and every imported video
// keeps where it came from, who made it and under what licence.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { fail } from './app-error.mjs';

const DAY = 24 * 3600 * 1000;
const AGENT = 'Mozilla/5.0 (AWIW motion reference search)';
const MAX_VIDEO_BYTES = 60 * 1024 * 1024;

// The sites. A site without a way to search from an app is shown with a link instead.
export const STOCK_SITES = [
  { id: 'pixabay', label: 'Pixabay', keyUrl: 'https://pixabay.com/api/docs/', license: 'Pixabay Content License', home: 'https://pixabay.com/videos/' },
  { id: 'coverr', label: 'Coverr', keyUrl: 'https://coverr.co/developers', license: 'Coverr License', home: 'https://coverr.co/' },
  { id: 'pexels', label: 'Pexels', keyUrl: 'https://www.pexels.com/api/', license: 'Pexels License', home: 'https://www.pexels.com/videos/' },
  { id: 'storyblocks', label: 'Storyblocks', keyUrl: 'https://www.storyblocks.com/resources/business-solutions/api', license: 'Storyblocks License', home: 'https://www.storyblocks.com/video', business: true },
  { id: 'mixkit', label: 'Mixkit', manual: true, license: 'Mixkit Free License', home: 'https://mixkit.co/free-stock-video/dance/' },
];
const site = id => { const row = STOCK_SITES.find(item => item.id === id); if (!row) throw fail(400, 'Choose a stock video site.'); return row; };

const korean = query => /[가-힣]/.test(query); // Asked in the site's own Korean, where it has one.
// Each site's answer, turned into the same shape. `files` is every size the site offers, smallest first.
const adapters = {
  pixabay: {
    async search(key, query, page, get) {
      const data = await get(`https://pixabay.com/api/videos/?${new URLSearchParams({ key, q: query.slice(0, 100), page: String(page), per_page: '50', safesearch: 'true', video_type: 'film', ...(korean(query) ? { lang: 'ko' } : {}) })}`);
      return { total: data.totalHits || 0, items: (data.hits || []).map(hit => {
        const files = ['tiny', 'small', 'medium', 'large'].map(size => hit.videos?.[size]).filter(row => row?.url && row.width).map(row => ({ url: row.url, width: row.width, height: row.height, size: row.size || 0 }));
        return { id: String(hit.id), title: String(hit.tags || '').split(',').slice(0, 4).join(', '), tags: String(hit.tags || '').split(',').map(tag => tag.trim()).filter(Boolean),
          page: hit.pageURL, author: hit.user || '', duration: hit.duration || 0, thumb: hit.videos?.tiny?.thumbnail || hit.videos?.small?.thumbnail || '', files };
      }) };
    },
  },
  coverr: {
    async search(key, query, page, get) {
      const data = await get(`https://api.coverr.co/videos?${new URLSearchParams({ query: query.slice(0, 100), page: String(page - 1), page_size: '40', urls: 'true' })}`, { 'x-api-key': key });
      return { total: data.total || 0, items: (data.hits || []).map(hit => ({ id: String(hit.id), title: hit.title || '', tags: Array.isArray(hit.tags) ? hit.tags.map(String) : [],
        page: `https://coverr.co/videos/${hit.slug || hit.id}`, author: '', duration: Number(hit.duration) || 0, thumb: hit.thumbnail || hit.poster || '',
        files: [hit.urls?.mp4_preview && { url: hit.urls.mp4_preview, width: 0, height: 0, preview: true }, hit.urls?.mp4_download && { url: hit.urls.mp4_download, width: hit.max_width || 0, height: hit.max_height || 0 }].filter(Boolean) })) };
    },
  },
  pexels: {
    async search(key, query, page, get) {
      const data = await get(`https://api.pexels.com/videos/search?${new URLSearchParams({ query: query.slice(0, 100), page: String(page), per_page: '40', ...(korean(query) ? { locale: 'ko-KR' } : {}) })}`, { Authorization: key });
      return { total: data.total_results || 0, items: (data.videos || []).map(hit => ({ id: String(hit.id), title: String(hit.url || '').split('/').filter(Boolean).pop()?.replace(/-\d+$/, '').replace(/-/g, ' ') || '', tags: [],
        page: hit.url, author: hit.user?.name || '', duration: hit.duration || 0, thumb: hit.image || '',
        files: (hit.video_files || []).filter(row => row.file_type === 'video/mp4' && row.link && row.width).sort((a, b) => a.width * a.height - b.width * b.height).map(row => ({ url: row.link, width: row.width, height: row.height })) })) };
    },
  },
};

// What can be told from the listing alone. Whether one person dances, and how much of them is seen, needs a look (scan).
export function listingBadges(item) {
  const badges = [], best = item.files.filter(file => !file.preview).at(-1);
  if (item.duration >= 4) badges.push('long'); else badges.push('short');
  if (best?.height > best?.width) badges.push('vertical');
  if (Math.min(best?.width || 0, best?.height || 0) >= 720) badges.push('hd');
  const words = item.tags.join(' ').toLowerCase() + ' ' + item.title.toLowerCase();
  if (/\b(dance|dancer|dancing|choreograph|hip.?hop|ballet|breakdanc|k-?pop)\w*/.test(words)) badges.push('dance');
  if (/\b(group|crowd|people|couple|friends|team|party)\b/.test(words)) badges.push('group');
  return badges;
}
// A size good enough to follow (about 720p), not the largest file.
export function followFile(item) {
  const files = item.files.filter(file => !file.preview);
  return files.find(file => Math.min(file.width, file.height) >= 700) || files.at(-1) || item.files.at(-1) || null;
}
export const previewFile = item => item.files.find(file => file.preview) || item.files[0] || null;

export async function createMotionStock({ directory, fetch: fetchImpl = globalThis.fetch, now = () => Date.now() }) {
  await fs.mkdir(directory, { recursive: true });
  const keyFile = path.join(directory, '.stock-key'), keysFile = path.join(directory, 'stock-keys.json'), importsFile = path.join(directory, 'stock-imports.json');
  let secret;
  try { secret = await fs.readFile(keyFile); } catch (error) { if (error.code !== 'ENOENT') throw error; secret = randomBytes(32); await fs.writeFile(keyFile, secret, { flag: 'wx', mode: 0o600 }); }
  if (secret.length !== 32) throw fail(500, 'The stock key store is damaged.');
  const seal = text => { const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', secret, iv); const data = Buffer.concat([cipher.update(text), cipher.final()]); return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64') }; };
  const open = value => { const decipher = createDecipheriv('aes-256-gcm', secret, Buffer.from(value.iv, 'base64')); decipher.setAuthTag(Buffer.from(value.tag, 'base64')); return Buffer.concat([decipher.update(Buffer.from(value.data, 'base64')), decipher.final()]).toString(); };
  const readJson = async (file, fallback) => { try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; } };
  const sealed = await readJson(keysFile, {}), keys = {};
  for (const [id, value] of Object.entries(sealed)) { try { keys[id] = open(value); } catch { /* A key that cannot be read is entered again. */ } }
  const imports = await readJson(importsFile, {});
  const envKey = id => process.env[`AWIW_${id.toUpperCase()}_KEY`] || '';
  const keyOf = id => envKey(id) || keys[id] || '';
  const cache = new Map(); // Search answers and found items, kept for a day as the sites ask.

  async function get(url, headers = {}) {
    const response = await fetchImpl(url, { headers: { 'User-Agent': AGENT, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20000) });
    if (response.status === 401 || response.status === 403) throw fail(409, 'The site did not accept the key. Check it in settings.', 'stock_key_rejected');
    if (response.status === 429) throw fail(429, 'The site asks to wait a little before searching again.', 'stock_rate_limited');
    if (!response.ok) throw fail(502, `The site answered ${response.status}.`);
    return response.json();
  }
  async function bytes(url, limit, kind) {
    const large = () => fail(413, kind === 'image' ? 'This picture is too large to bring in.' : 'This video is too large to bring in.');
    const response = await fetchImpl(url, { headers: { 'User-Agent': AGENT }, redirect: 'follow', signal: AbortSignal.timeout(120000) });
    if (!response.ok) throw fail(502, `The site answered ${response.status}.`);
    // A page of words (a notice, a sign-in) in place of the file is never kept as the file. A site may leave the type out, or say only "a file".
    const type = response.headers.get('content-type') || '';
    if (type && !type.startsWith(kind + '/') && !/^(?:application|binary)\/octet-stream/i.test(type)) throw fail(502, kind === 'image' ? 'The site sent something other than a picture.' : 'The site sent something other than a video.');
    const declared = Number(response.headers.get('content-length') || 0); if (declared > limit) throw large();
    const reader = response.body.getReader(), chunks = []; let total = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > limit) { reader.cancel().catch(() => {}); throw large(); } chunks.push(value); }
    return { buffer: Buffer.concat(chunks) };
  }
  const remember = (key, value) => { cache.set(key, { at: now(), value }); if (cache.size > 2000) cache.delete(cache.keys().next().value); return value; };
  const recall = key => { const row = cache.get(key); if (!row) return null; if (now() - row.at > DAY) { cache.delete(key); return null; } return row.value; };

  function sites() {
    return STOCK_SITES.map(row => ({ id: row.id, label: row.label, home: row.home, license: row.license, manual: Boolean(row.manual), business: Boolean(row.business),
      ...(row.manual ? {} : { configured: Boolean(keyOf(row.id)), keySource: envKey(row.id) ? 'environment' : keys[row.id] ? 'local' : 'none', keyUrl: row.keyUrl }) }));
  }
  async function setKey(id, value) {
    const row = site(id); if (row.manual) throw fail(400, 'This site has no key.');
    if (row.business) throw fail(409, `${row.label} gives keys only with a business plan; searching it from the app is not ready yet.`, 'stock_business');
    const key = typeof value === 'string' ? value.trim() : '';
    if (key && !/^[\w.-]{8,200}$/.test(key)) throw fail(400, 'That does not look like a key.');
    if (key) await adapters[id].search(key, 'dance', 1, get); // A key that the site refuses is not saved.
    if (key) keys[id] = key; else delete keys[id];
    const out = {}; for (const [name, text] of Object.entries(keys)) out[name] = seal(text);
    await fs.writeFile(keysFile, JSON.stringify(out), { mode: 0o600 });
    for (const cached of [...cache.keys()]) if (cached.startsWith(`${id}:`)) cache.delete(cached);
    return sites();
  }
  async function search(id, query, page = 1) {
    const row = site(id); if (row.business) throw fail(409, `${row.label} gives keys only with a business plan; searching it from the app is not ready yet.`, 'stock_business');
    if (row.manual) throw fail(400, `${row.label} cannot be searched from the app. Open the site, download a video, then choose it from your computer.`, 'stock_manual');
    const key = keyOf(id); if (!key) throw fail(409, `${row.label} needs a key. Add it in settings.`, 'stock_key_missing');
    const words = String(query || '').trim().replace(/\s+/g, ' '); if (!words) throw fail(400, 'Type what to search for.');
    const n = Math.max(1, Math.min(10, Math.floor(Number(page) || 1))), cacheKey = `${id}:search:${words.toLowerCase()}:${n}`;
    const answer = recall(cacheKey) || remember(cacheKey, await adapters[id].search(key, words, n, get));
    for (const item of answer.items) remember(`${id}:item:${item.id}`, item);
    return { site: id, query: words, page: n, total: answer.total, items: answer.items.map(item => ({ site: id, id: item.id, title: item.title, tags: item.tags, page: item.page, author: item.author, duration: item.duration,
      license: row.license, width: followFile(item)?.width || 0, height: followFile(item)?.height || 0, badges: listingBadges(item), hasPreview: Boolean(previewFile(item)) })) };
  }
  const item = (id, itemId) => { site(id); const found = recall(`${id}:item:${String(itemId)}`); if (!found) throw fail(410, 'Search again: this result is older than a day.'); return found; };
  // Pictures and previews are kept on disk for a day, so the screen can show them from the app itself.
  const cacheDir = path.join(directory, 'stock-cache');
  async function kept(name, make) {
    const file = path.join(cacheDir, name);
    try { const info = await fs.stat(file); if (now() - info.mtimeMs < DAY) return file; } catch { /* Not kept yet. */ }
    const value = await make(); await fs.mkdir(cacheDir, { recursive: true }); await fs.writeFile(file, value.buffer); return file;
  }
  const safe = value => String(value).replace(/[^\w-]/g, '').slice(0, 40);
  async function thumb(id, itemId) {
    return { path: await kept(`${safe(id)}-${safe(itemId)}.jpg`, async () => {
      const found = item(id, itemId); if (!found.thumb) throw fail(404, 'This result has no picture.');
      return bytes(found.thumb, 2 * 1024 * 1024, 'image');
    }), mime: 'image/jpeg' };
  }
  async function preview(id, itemId) {
    return { path: await kept(`${safe(id)}-${safe(itemId)}.mp4`, async () => {
      const file = previewFile(item(id, itemId)); if (!file) throw fail(404, 'This result has no preview.'); return bytes(file.url, 20 * 1024 * 1024, 'video');
    }), mime: 'video/mp4' };
  }
  // Old pictures and previews go when the app starts.
  (async () => { try { for (const name of await fs.readdir(cacheDir)) { const file = path.join(cacheDir, name); if (now() - (await fs.stat(file)).mtimeMs > DAY) await fs.rm(file, { force: true }); } } catch { /* Nothing kept yet. */ } })();
  // One video, on a person's choice: the size that is good to follow, with where it came from.
  async function download(id, itemId) {
    const row = site(id), found = item(id, itemId), file = followFile(found); if (!file) throw fail(404, 'This result has no video file.');
    const { buffer } = await bytes(file.url, MAX_VIDEO_BYTES, 'video');
    if (id === 'coverr' && keyOf(id)) get(`https://api.coverr.co/videos/${encodeURIComponent(found.id)}/stats/downloads`, { 'x-api-key': keyOf(id) }).catch(() => {});
    return { buffer, name: `${row.label} ${found.id}.mp4`,
      source: { site: id, id: found.id, author: found.author, page: found.page, license: row.license, title: found.title, importedAt: new Date(now()).toISOString() } };
  }
  async function noteImport(sourceId, source) { imports[sourceId] = source; await fs.writeFile(importsFile, JSON.stringify(imports, null, 1)); }
  const attribution = sourceId => imports[sourceId] ? structuredClone(imports[sourceId]) : null;
  return { sites, setKey, search, thumb, preview, download, noteImport, attribution };
}
