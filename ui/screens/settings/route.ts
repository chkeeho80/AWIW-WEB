// Which of the settings screen's addresses is open: #settings/<leaf>?open=&show=&youtube=. No document here.
// Anything unknown falls back to a known place (2026-12-19 decision 6: an unknown leaf opens the whole list).

/** The items that open a page (language, size and motion change on their own line and have none). */
export type ItemId = 'home' | 'storage' | 'updates' | 'openai' | 'remote' | 'grok' | 'gemini-web' | 'json' | 'toml' | 'gemini' | 'generic'
  | 'civitai' | 'youtube' | 'downloads' | 'reminique';
/** Which page element draws an open item: the web services share one, the four apps on this PC share one. */
export type PageKind = 'home' | 'storage' | 'updates' | 'openai' | 'remote' | 'local-app' | 'civitai' | 'youtube' | 'downloads' | 'reminique';
export type Place = { mode: 'list'; open: null } | { mode: 'page'; open: ItemId; page: PageKind; youtubeResult: string };

const OWN_ITEMS = ['home', 'storage', 'reminique'] as const;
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
 * general: the list, or ?open=home|storage|reminique (?open=screen is the list too: its choices stand there; another ?open= opens This AWIW);
 * ai-connections: ?show=<one of the 8 AIs>, nothing or another value opens ChatGPT · Codex;
 * updates, civitai, youtube (?youtube=<result code from Google>), downloads: their page; any other leaf: the list.
 */
export function placeOf(leaf: string, params: URLSearchParams): Place {
  if (leaf === 'general') {
    const open = params.get('open');
    if (open === null || open === '' || open === 'screen') return { mode: 'list', open: null };
    return page((OWN_ITEMS as readonly string[]).includes(open) ? open as ItemId : 'home');
  }
  if (leaf === 'ai-connections') {
    const show = params.get('show') ?? '';
    return page(AI_ITEMS.includes(show) ? show as ItemId : 'openai');
  }
  if (LEAF_ITEMS[leaf]) return page(LEAF_ITEMS[leaf], leaf === 'youtube' ? params.get('youtube') ?? '' : '');
  return { mode: 'list', open: null };
}

/** Two places are the same picture: moving between them changes nothing. */
export const samePlace = (a: Place, b: Place) => a.mode === b.mode && a.open === b.open && (a.mode === 'list' || b.mode === 'list' || a.youtubeResult === b.youtubeResult);

/** The address of an item, for its name in the list. */
export function hrefOf(id: ItemId) {
  if ((OWN_ITEMS as readonly string[]).includes(id)) return `#settings/general?open=${id}`;
  if (AI_ITEMS.includes(id)) return `#settings/ai-connections?show=${id}`;
  return `#settings/${id}`;
}
