import {json, parsedTrpc} from './civitai-studio-validation.mjs';

// How the drafts sent to Civitai stand there now: published (or set to a day), rated, liked, or gone. Only read, never changed.
// The last answer is kept beside the drafts, so it moves no draft's revision or date.
const NEWEST = 30, AT_ONCE = 4, DRAFT_AGAIN = 5_000, SETTLED_AGAIN = 10 * 60_000;
const RATINGS = [[16, 'XXX'], [8, 'X'], [4, 'R'], [2, 'PG13'], [1, 'PG']];
const REACTIONS = ['likeCount', 'heartCount', 'laughCount', 'cryCount'];
const count = value => Number.isSafeInteger(value) && value > 0 ? value : 0;
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
const input = value => encodeURIComponent(JSON.stringify({json: value}));

export function createStudioPublished({db, client}) {
  const kept = () => json(db.prepare("SELECT value FROM settings WHERE key='published'").get()?.value, {});
  /** The last known standing of one draft; undefined when it was never asked, or was sent anew since. */
  const of = (draft, all = kept()) => draft.remote?.id && all[draft.id]?.remoteId === draft.remote.id ? all[draft.id] : undefined;
  async function read(draft, signal) {
    const id = draft.remote.id, now = {remoteId: id, publishedAt: null, gone: false, rating: null, reactions: 0, comments: 0, checkedAt: new Date().toISOString()};
    let raw;
    try { raw = parsedTrpc(await client.request(`/api/trpc/${draft.kind === 'article' ? 'article.getById' : 'post.getEdit'}?input=` + input({id}), {signal})); }
    catch (error) { if (error.statusCode === 404) return {...now, gone: true}; throw error; }
    now.publishedAt = date(raw?.publishedAt);
    if (!now.publishedAt || draft.kind === 'article') return now;
    const shown = (await client.request(`/api/v1/images?postId=${id}&nsfw=X&limit=100`, {signal}))?.items, items = Array.isArray(shown) ? shown : [];
    const level = Math.max(0, ...items.map(item => count(item?.browsingLevel)));
    now.rating = RATINGS.find(([from]) => level >= from && level < 32)?.[1] || null;
    for (const item of items) { now.comments += count(item?.stats?.commentCount); for (const key of REACTIONS) now.reactions += count(item?.stats?.[key]); }
    return now;
  }
  /** Asks Civitai about the newest sent drafts and answers with what is known of each. What could not be read keeps its last answer. */
  async function check(drafts, {signal} = {}) {
    const all = kept(), sent = drafts.filter(draft => draft.remote?.id).slice(0, NEWEST), next = {};
    const due = sent.filter(draft => { const last = of(draft, all); return !last || Date.now() - Date.parse(last.checkedAt) > (last.publishedAt || last.gone ? SETTLED_AGAIN : DRAFT_AGAIN); });
    let failed = null;
    await Promise.all(Array.from({length: AT_ONCE}, async () => {
      while (due.length && !failed) { const draft = due.shift(); try { next[draft.id] = await read(draft, signal); } catch (error) { failed = error; } }
    }));
    if (signal?.aborted) throw failed;
    const standing = {}; for (const draft of drafts) { const one = next[draft.id] || of(draft, all); if (one) standing[draft.id] = one; }
    db.prepare("INSERT OR REPLACE INTO settings VALUES('published',?)").run(JSON.stringify(standing));
    return {items: Object.entries(standing).map(([id, one]) => ({id, ...one})), complete: !failed};
  }
  return {kept, of, check};
}
