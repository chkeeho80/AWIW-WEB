// Which of the settings screen's 16 addresses is open: #settings/<leaf>?open=&show=&youtube=. No document here.
// Anything unknown falls back to a known place (2026-12-19 decision 6: an unknown leaf opens the whole globe).

/** The 15 items round the globe; the item id is also the "moon" shown when its page is open. */
export const ITEM_IDS = ['home', 'screen', 'storage', 'updates', 'openai', 'remote', 'grok', 'gemini-web', 'json', 'toml', 'gemini', 'generic',
  'civitai', 'youtube', 'downloads'] as const;
export type ItemId = typeof ITEM_IDS[number];
/** Which page element draws an open item: the web services share one, the four apps on this PC share one. */
export type PageKind = 'home' | 'screen' | 'storage' | 'updates' | 'openai' | 'remote' | 'local-app' | 'civitai' | 'youtube' | 'downloads';
export type Place = { mode: 'globe'; open: null } | { mode: 'page'; open: ItemId; page: PageKind; youtubeResult: string };

const OWN_ITEMS = ['home', 'screen', 'storage'] as const;
const REMOTE_ITEMS = ['remote', 'grok', 'gemini-web'] as const;
const LOCAL_APP_ITEMS = ['json', 'toml', 'gemini', 'generic'] as const;
const AI_ITEMS: readonly string[] = ['openai', ...REMOTE_ITEMS, ...LOCAL_APP_ITEMS];
const LEAF_ITEMS: Record<string, ItemId> = { updates: 'updates', civitai: 'civitai', youtube: 'youtube', downloads: 'downloads' };

function pageOf(open: ItemId): PageKind {
  if ((REMOTE_ITEMS as readonly string[]).includes(open)) return 'remote';
  if ((LOCAL_APP_ITEMS as readonly string[]).includes(open)) return 'local-app';
  return open as PageKind;
}
const page = (open: ItemId, youtubeResult = ''): Place => ({ mode: 'page', open, page: pageOf(open), youtubeResult });

/**
 * general: the globe, or ?open=home|screen|storage (another ?open= opens This AWIW, as before);
 * ai-connections: ?show=<one of the 8 AIs>, nothing or another value opens ChatGPT · Codex;
 * updates, civitai, youtube (?youtube=<result code from Google>), downloads: their page; any other leaf: the globe.
 */
export function placeOf(leaf: string, params: URLSearchParams): Place {
  if (leaf === 'general') {
    const open = params.get('open');
    if (open === null || open === '') return { mode: 'globe', open: null };
    return page((OWN_ITEMS as readonly string[]).includes(open) ? open as ItemId : 'home');
  }
  if (leaf === 'ai-connections') {
    const show = params.get('show') ?? '';
    return page(AI_ITEMS.includes(show) ? show as ItemId : 'openai');
  }
  if (LEAF_ITEMS[leaf]) return page(LEAF_ITEMS[leaf], leaf === 'youtube' ? params.get('youtube') ?? '' : '');
  return { mode: 'globe', open: null };
}

/** Two places are the same picture: moving between them changes nothing (the old keyOf). */
export const samePlace = (a: Place, b: Place) => a.mode === b.mode && a.open === b.open && (a.mode === 'globe' || b.mode === 'globe' || a.youtubeResult === b.youtubeResult);

/** The address of an item, for its name on the globe. */
export function hrefOf(id: ItemId) {
  if ((OWN_ITEMS as readonly string[]).includes(id)) return `#settings/general?open=${id}`;
  if (AI_ITEMS.includes(id)) return `#settings/ai-connections?show=${id}`;
  return `#settings/${id}`;
}
