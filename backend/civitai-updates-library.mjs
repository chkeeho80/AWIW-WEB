import { updateBodySnapshot } from './civitai-updates-cached-body.mjs';
import { openAppDatabase, openHistory } from './app-database.mjs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fail } from './civitai-client.mjs';
import { decodeUpdateText, updateRichText, updateMedia } from './civitai-updates-text.mjs';
import { mediaAllowed, normalizeMediaRating } from './civitai-content-ratings.mjs';

export const UPDATES_ROOT = '/api/civitai/updates';
export const UPDATE_SOURCES = ['changelog', 'announcement', 'justmaier', 'civitaiofficial'];
export const UPDATE_ARTICLE_AUTHORS = ['JustMaier', 'CivitaiOfficial'];
export const UPDATE_ARTICLE_REVISION = UPDATE_ARTICLE_AUTHORS.join(',');
export const UPDATE_TTL = 300_000;
export const updateBucket = source => source === 'changelog' ? 'changelog' : 'articles';
export const updateTime = () => new Date().toISOString();
export const cleanUpdateText = (raw, limit = 512) => decodeUpdateText(typeof raw === 'string' ? raw : '').trim().slice(0, limit);
export const updateProviderError = message => fail(502, 'Civitai Updates: ' + message);
export const validUpdateId = id => Number.isInteger(id) && id > 0 && id <= 2147483647;
const parse = (raw, fallback = null) => { try { return JSON.parse(raw); } catch { return fallback; } };
const timestamp = raw => typeof raw === 'string' && Number.isFinite(Date.parse(raw)) ? new Date(raw).toISOString() : '';
const itemKey = (source, id) => updateBucket(source) + ':' + id;

// Parsing a provider response prepares media references without changing the
// database. Only a complete, validated feed/detail commits these references.
export function stageUpdateMedia() {
  const media = new Map();
  return { media, register(url) {
    const safe = updateMedia(url); if (!safe) return null;
    const id = createHash('sha256').update(safe).digest('hex');
    media.set(id, { id, url: safe }); return UPDATES_ROOT + '/media/' + id;
  } };
}
export function normalizeUpdate(raw, source, { body = false, mediaUrl, expectedAuthor } = {}) {
  if (!raw || typeof raw !== 'object' || !validUpdateId(raw.id) || !cleanUpdateText(raw.title)) throw updateProviderError('invalid item identity or title.');
  const articles = source !== 'changelog';
  if (!Array.isArray(raw.tags) || raw.tags.length > 100) throw updateProviderError('invalid tags.');
  if (raw.tags.some(tag => typeof (articles ? tag?.name : tag) !== 'string')) throw updateProviderError('invalid tag.');
  const tags = [...new Set(raw.tags.map(tag => cleanUpdateText(articles ? tag.name : tag, 128)).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const author = articles ? UPDATE_ARTICLE_AUTHORS.find(name => name.toLowerCase() === cleanUpdateText(raw.user?.username).toLowerCase()) : 'Civitai';
  if (articles && (!author || expectedAuthor && author !== expectedAuthor)) throw updateProviderError('article author did not match the requested official account.');
  if (!articles && (raw.disabled !== false || typeof raw.sticky !== 'boolean')) throw updateProviderError('invalid changelog visibility.');
  const publishedAt = timestamp(articles ? raw.publishedAt : raw.effectiveAt), updatedAt = timestamp(raw.updatedAt);
  if (!publishedAt || !updatedAt) throw updateProviderError('invalid publication date.');
  const hasBody = (!articles || body) && typeof raw.content === 'string';
  if (body && !hasBody) throw updateProviderError('article body is missing.');
  const rich = hasBody ? updateRichText(raw.content, { mediaUrl }) : { html: '', text: '', truncated: false };
  const cover = raw.coverImage || raw.cover;
  let previewUrl = null;
  if (articles && cover && typeof cover === 'object') {
    const direct = updateMedia(cover.url);
    if (direct) previewUrl = mediaUrl(direct);
    else if (typeof cover.url === 'string' && /^[a-z\d-]{20,80}$/i.test(cover.url) && typeof cover.name === 'string')
      previewUrl = mediaUrl('https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/' + encodeURIComponent(cover.url) + '/width=640/' + encodeURIComponent(cover.name));
  }
  return { id: raw.id, source: articles ? (author === 'CivitaiOfficial' ? 'civitaiofficial' : tags.some(tag => ['announcement', 'civitai'].includes(tag.toLowerCase())) ? 'announcement' : 'justmaier') : 'changelog',
    title: cleanUpdateText(raw.title), author, publishedAt, updatedAt,
    type: articles ? 'article' : cleanUpdateText(raw.type, 64), tags, sticky: !articles && raw.sticky,
    previewUrl, previewRating: normalizeMediaRating(cover), pagePath: articles ? '/articles/' + raw.id : '/changelog?id=' + raw.id,
    body: rich.text, bodyHtml: rich.html, bodyTruncated: rich.truncated, bodyCached: hasBody,
    bodyUpdatedAt: hasBody ? updatedAt : '', bodyFetchedAt: hasBody ? updateTime() : '' };
}

export async function createUpdatesLibrary({ dataDir, getContentRatings }) {
  await fs.mkdir(dataDir, { recursive: true });
  const mediaDir = path.join(dataDir, 'civitai-updates-media'); await fs.mkdir(mediaDir, { recursive: true });
  const filename = path.join(dataDir, 'civitai-updates.sqlite3');
  const db = await openHistory(filename, () => {
    const db = openAppDatabase(filename);
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS feeds(id TEXT PRIMARY KEY,data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS items(key TEXT PRIMARY KEY,bucket TEXT NOT NULL,data TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,url TEXT NOT NULL,mime TEXT);`);
      return db;
    } catch (error) { db.close(); throw error; }
  });
  const readFeed = id => parse(db.prepare('SELECT data FROM feeds WHERE id=?').get(id)?.data, { id, observedAt: '', attemptedAt: '', error: '', nextCursor: null });
  const saveFeed = feed => db.prepare('INSERT INTO feeds VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data').run(feed.id, JSON.stringify(feed));
  const readItem = (source, id) => parse(db.prepare('SELECT data FROM items WHERE key=?').get(itemKey(source, id))?.data);
  const saveItem = item => db.prepare('INSERT INTO items VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data').run(itemKey(item.source, item.id), updateBucket(item.source), JSON.stringify(item));
  const allItems = () => db.prepare('SELECT data FROM items').all().map(row => parse(row.data)).filter(Boolean).sort((a, b) => Number(b.sticky) - Number(a.sticky) || b.publishedAt.localeCompare(a.publishedAt) || b.id - a.id);
  function transaction(work) {
    db.exec('SAVEPOINT updates_commit');
    try { const result = work(); db.exec('RELEASE updates_commit'); return result; }
    catch (error) { db.exec('ROLLBACK TO updates_commit; RELEASE updates_commit'); throw error; }
  }
  function saveMedia(media) {
    for (const row of media) db.prepare('INSERT OR IGNORE INTO media(id,url) VALUES(?,?)').run(row.id, row.url);
  }
  function referencedMedia(items) {
    const ids = new Set();
    for (const item of items) for (const match of [item.previewUrl || '', item.bodyHtml || ''].join('\n').matchAll(/\/api\/civitai\/updates\/media\/([a-f\d]{64})/g)) ids.add(match[1]);
    return ids;
  }
  function commitFeed(feed, result) {
    transaction(() => {
      for (const item of result.items) {
        const old = readItem(item.source, item.id);
        saveItem(old?.bodyCached && !item.bodyCached ? { ...item, body: old.body, bodyHtml: old.bodyHtml,
          bodyTruncated: old.bodyTruncated, bodyCached: true, bodyUpdatedAt: old.bodyUpdatedAt, bodyFetchedAt: old.bodyFetchedAt } : item);
      }
      const retained = allItems().filter(item => updateBucket(item.source) === feed.id);
      for (const item of retained.slice(120)) db.prepare('DELETE FROM items WHERE key=?').run(itemKey(item.source, item.id));
      const referenced = referencedMedia(allItems());
      saveMedia(result.media.filter(row => referenced.has(row.id)));
      saveFeed({ ...feed, observedAt: updateTime(), attemptedAt: updateTime(), error: '', nextCursor: result.nextCursor, skipped: result.skipped,
        ...(feed.id === 'articles' ? { articleRevision: UPDATE_ARTICLE_REVISION } : {}) });
    });
  }
  function commitDetail(latest, result) {
    transaction(() => {
      const item = result.item;
      const saved = { ...latest, body: item.body, bodyHtml: item.bodyHtml, bodyTruncated: item.bodyTruncated,
        bodyCached: true, bodyUpdatedAt: item.updatedAt, bodyFetchedAt: item.bodyFetchedAt };
      saveItem(saved); const referenced = referencedMedia([saved]);
      saveMedia(result.media.filter(row => referenced.has(row.id)));
    });
  }
  function project(item) {
    if (!getContentRatings) return item;
    const prefs = getContentRatings(), mask = prefs?.configured ? prefs.mask : 0;
    const previewHidden = !!item.previewUrl && !mediaAllowed({ contentRating: item.previewRating }, mask);
    let hiddenInline = 0;
    const bodyHtml = item.bodyHtml?.replace(/<img\b[^>]*>/gi, tag => {
      const source = tag.match(/\bsrc="([^"]+)"/i)?.[1];
      const allowed = source && source === item.previewUrl ? mediaAllowed({ contentRating: item.previewRating }, mask) : mask === 31;
      if (allowed) return tag; hiddenInline++; return '';
    });
    return { ...item, previewUrl: previewHidden ? null : item.previewUrl, bodyHtml,
      mediaHidden: previewHidden || hiddenInline > 0, contentRatingsRevision: prefs?.revision || 0 };
  }
  function brief(item, summary = false) {
    const { body, bodyHtml, ...rest } = project(item);
    return { ...rest, bodyExcerpt: typeof body === 'string' ? body.replace(/\s+/g, ' ').trim().slice(0, 280) : '',
      bodyStale: item.bodyCached && item.bodyUpdatedAt !== item.updatedAt,
      ...(summary ? updateBodySnapshot(item) : {}) };
  }
  function snapshot(input = {}, { running, archivePending = 0, archiveErrors = 0 } = {}) {
    const source = input.source || 'all';
    if (!['all', ...UPDATE_SOURCES].includes(source)) throw fail(400, 'Invalid Updates source.');
    for (const key of ['q', 'type', 'tag']) if (input[key] !== undefined && typeof input[key] !== 'string') throw fail(400, 'Invalid Updates filter.');
    const terms = (input.q || '').slice(0, 512).toLowerCase().split(/\s+/).filter(Boolean), type = input.type || '', tag = input.tag || '';
    const all = allItems(), groups = { changelog: [], articles: [] }, counts = Object.fromEntries(UPDATE_SOURCES.map(id => [id, 0]));
    for (const item of all) { groups[updateBucket(item.source)].push(item); counts[item.source]++; }
    const sources = ['changelog', 'articles'].map(id => {
      const feed = readFeed(id), items = groups[id], count = items.length;
      return { ...feed, status: running?.has(id) ? 'refreshing' : feed.error ? count ? 'cached' : 'error' : feed.observedAt ? 'ready' : 'empty',
        stale: !feed.observedAt || id === 'articles' && feed.articleRevision !== UPDATE_ARTICLE_REVISION || Date.now() - Date.parse(feed.observedAt) > UPDATE_TTL, count,
        ...(id === 'articles' ? { archivePending, archiveErrors, archived: items.filter(item => item.bodyCached && item.bodyUpdatedAt === item.updatedAt).length } : {}) };
    });
    const subset = all.filter(item => source === 'all' || source === item.source);
    return { items: subset.filter(item => (!type || type === item.type) && (!tag || item.tags.includes(tag)) &&
      terms.every(term => [item.title, item.body, item.author, ...item.tags].join('\n').toLowerCase().includes(term)))
      .map(item => brief(item, input.view === 'summary')), counts, sources,
      facets: { types: [...new Set(subset.map(item => item.type))].sort(), tags: [...new Set(subset.flatMap(item => item.tags))].sort() },
      observedAt: sources.map(feed => feed.observedAt).sort().at(-1) || '' };
  }
  return { db, mediaDir, readFeed, saveFeed, readItem, allItems, commitFeed, commitDetail, project, snapshot, close: () => db.close() };
}
