// What the YouTube page shows: the connection, what AWIW may do, why something failed, and My channel's tabs.
// No document, clock or server here.
import type { Reading } from '../../../data/live.ts';
import type { YoutubeFeature, YoutubeStatus } from '../../../data/settings-types.ts';
import type { Phrase } from '../../../text/phrase.ts';

const say = (key: string, values?: Phrase['values']): Phrase => values ? { key, values } : { key };
/** The one address Google sends the person back to (the registered redirect URI); connecting starts only there. */
const APP_ORIGIN = 'http://127.0.0.1:4173';
export const FEATURES: YoutubeFeature[] = ['analytics', 'upload', 'manage'];

// The server's error codes (and the ?youtube= result from Google) → one sentence each. Codes that mean the same share it.
const ERRORS: Record<string, string> = {
  youtube_not_configured: 'notConfigured', youtube_auth_required: 'authRequired', youtube_reauthorization_required: 'reauthorization',
  youtube_access_denied: 'accessDenied', youtube_authorization_denied: 'accessDenied', youtube_quota_exceeded: 'quota',
  youtube_api_disabled: 'apiDisabled', youtube_insufficient_scope: 'scope', youtube_scope_mismatch: 'scope', youtube_no_channel: 'noChannel',
  youtube_network_error: 'network', youtube_network: 'network', youtube_invalid_client: 'invalidClient', youtube_storage_unavailable: 'storage',
  youtube_invalid_state: 'invalidState', youtube_environment_invalid: 'environmentInvalid', youtube_environment_managed: 'environmentManaged',
  youtube_secure_storage_unsupported: 'secureStorage', youtube_connection_busy: 'busy', youtube_canonical_origin_required: 'origin',
  youtube_permission_denied: 'permissionDenied', youtube_token_exchange_failed: 'tokenExchange', youtube_read_timeout: 'timeout',
};
/** An unknown code gets the general sentence ("could not be completed — retry or connect again"). */
export const youtubeError = (code: string | null | undefined) => say(`error-${ERRORS[code ?? ''] ?? 'unknown'}`);
/** The ?youtube= value Google's return carries: 'connected' is no error. */
const resultError = (result: string) => result && result !== 'connected' ? youtubeError(result) : null;

type YoutubeInput = { reading: Reading<YoutubeStatus>; origin: string; requested: readonly YoutubeFeature[]; busy: string; result: string; writeBusy: boolean };
export function youtubeView({ reading, origin, requested, busy, result, writeBusy }: YoutubeInput) {
  const status = reading.data, loaded = Boolean(status), ready = status?.configured === true, connected = status?.connected === true;
  const canonical = origin === APP_ORIGIN, granted = (feature: YoutubeFeature) => Boolean(status?.capabilities?.[feature]);
  const locked = Boolean(busy) || status?.busy === true;
  const grantedNames = FEATURES.filter(granted);
  return {
    sentence: !loaded ? say(reading.error ? 'youtubeUnread' : 'youtubeReading') : connected ? say('youtubeConnected', { features: grantedNames.join(',') })
      : status!.reauthorizationRequired ? say('youtubeCutOff') : ready ? say('youtubeNotConnected') : say('youtubeNeedsClient'),
    tone: connected ? 'ok' : status?.reauthorizationRequired ? 'bad' : 'off',
    error: resultError(result),
    client: { ready, source: status?.credentialSource === 'environment' ? 'environment' : status?.credentialSource === 'secure-store' ? 'secure-store' : 'none',
      storage: status?.storage === 'windows-dpapi' ? 'windows' : 'session', importDisabled: locked || writeBusy || !loaded || status?.credentialSource === 'environment' },
    /** Reading is always included; a granted permission is locked on; a newly lit one is asked for on the next connect. */
    features: FEATURES.map(id => ({ id, on: granted(id) || requested.includes(id), locked: granted(id) })),
    askFor: FEATURES.filter(id => granted(id) || requested.includes(id)),
    connect: { label: connected ? 'connectAgain' : 'connect', primary: !connected, disabled: locked || writeBusy || !ready || !canonical, otherAddress: !canonical ? `${APP_ORIGIN}/#settings/youtube` : null },
    disconnect: connected ? { disabled: locked || writeBusy } : null,
    channelOpen: connected,
  };
}

/* ---------- My channel ---------- */

export type ChannelTab = 'overview' | 'analytics' | 'videos' | 'playlists' | 'comments';
type TabPage = { loaded: boolean; busy: boolean; error: string | null; items: readonly unknown[]; next: string; previous: readonly string[] };
type Operation = { receipt: { status: string } | null; job: { status: string } | null } | null;
const FINISHED = ['complete', 'completed', 'succeeded', 'denied', 'expired'];

/** Each tab: reading, empty, failed or a page of items with the way to the next and back; the write waiting for approval. */
export function channelView({ tab, pages, operation, can }: { tab: ChannelTab; pages: Partial<Record<ChannelTab, TabPage>>; operation: Operation; can: Partial<Record<YoutubeFeature, boolean>> }) {
  const page = pages[tab];
  const state = !page || (!page.loaded && page.busy) ? 'reading' : page.error ? 'failed' : page.items.length ? 'items' : page.loaded ? 'empty' : 'unread';
  const status = operation?.job?.status ?? operation?.receipt?.status ?? '';
  return {
    tabs: (['overview', 'analytics', 'videos', 'playlists', 'comments'] as ChannelTab[]).map(id => ({ id, current: id === tab,
      disabled: id === 'analytics' && !can.analytics })),
    state, error: page?.error ?? null,
    paging: page ? { next: Boolean(page.next) && !page.busy, previous: page.previous.length > 0 && !page.busy } : { next: false, previous: false },
    writes: { upload: Boolean(can.upload), manage: Boolean(can.manage) },
    operation: operation?.receipt ? { status, waiting: status === 'pending' || status === 'requested', clearable: FINISHED.includes(status) } : null,
  };
}

/* ---------- the address Google is opened at ---------- */

const REDIRECT_URI = `${APP_ORIGIN}/api/auth/google/callback`;
const GOOGLE_SCOPES = new Set(['https://www.googleapis.com/auth/youtube.readonly', 'https://www.googleapis.com/auth/yt-analytics.readonly',
  'https://www.googleapis.com/auth/youtube.upload', 'https://www.googleapis.com/auth/youtube.force-ssl']);
/** The server's authorization address, only if it is Google's own consent page for this app's callback and asks
 * for reading plus nothing but YouTube scopes (the old page checked the same before leaving); otherwise null. */
export function googleAddress(value: string) {
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  const query = url.searchParams, scopes = (query.get('scope') ?? '').split(/\s+/).filter(Boolean);
  const ok = url.origin === 'https://accounts.google.com' && url.pathname === '/o/oauth2/v2/auth' && !url.username && !url.password && !url.hash
    && query.getAll('redirect_uri').length === 1 && query.getAll('scope').length === 1 && query.get('redirect_uri') === REDIRECT_URI
    && scopes.includes('https://www.googleapis.com/auth/youtube.readonly') && scopes.every(scope => GOOGLE_SCOPES.has(scope)) && query.get('response_type') === 'code';
  return ok ? url.href : null;
}
export const CALLBACK = REDIRECT_URI;

/* ---------- My channel's tools ---------- */

// A tool's failure → the words' key. Reads and writes share the codes that say what to do; any other failed read says
// "read again", any other failed write says "check this request before another" (nothing is repeated by itself).
const TOOL_ERRORS = new Set(['youtube_schedule_invalid', 'youtube_schedule_expired', 'youtube_schedule_ineligible', 'youtube_schedule_separate',
  'youtube_schedule_missing', 'youtube_schedule_rejected', 'youtube_auth_required', 'youtube_scope_mismatch', 'youtube_scope_required',
  'youtube_permission_denied', 'youtube_quota_exceeded', 'youtube_upload_expired', 'youtube_comments_disabled', 'youtube_analytics_unsupported',
  'youtube_analytics_disabled', 'youtube_api_disabled', 'youtube_connection_busy', 'youtube_job_capacity']);
const READ_ERRORS = new Set(['youtube_network', 'youtube_api_error', 'youtube_read_timeout', 'youtube_channel_not_owned']);
export function toolError(code: string | null | undefined, read: boolean) {
  if (code && TOOL_ERRORS.has(code)) return `tool-${code}`;
  if (read) return code && READ_ERRORS.has(code) ? `tool-${code}` : 'tool-read';
  return 'tool-write';
}

/** A time as the value of a Korea-time date-and-time field (YouTube's scheduled release is shown and chosen in KST). */
export function kstInput(value: string) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms + 9 * 3600000).toISOString().slice(0, -1).replace(/\.000$/, '') : '';
}
