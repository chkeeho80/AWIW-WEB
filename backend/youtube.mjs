import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { join } from 'node:path';
import { canonicalPublishAt, scheduleErrors, requireFuturePublication, uploadMetadata } from './youtube-scheduling.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { createYouTubeCredentials } from './youtube-credentials.mjs';
import { createYouTubeChannelManagement } from './youtube-channel-management.mjs';
import { getMcpOperationReview, isMcpOperationExecution } from './mcp-operations.mjs';
import { getYouTubeUploadCardApproval } from './youtube-upload-card.mjs';
import { getYouTubeActionCardApproval } from './youtube-action-card.mjs';
import { createYouTubeVideoProcessing } from './youtube-video-processing.mjs';
import { isPlainObject as plain } from './plain-values.mjs';

export const YOUTUBE_CALLBACK_PATH = '/api/auth/google/callback';
export const YOUTUBE_REDIRECT_URI = 'http://127.0.0.1:4173' + YOUTUBE_CALLBACK_PATH;
export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
export const YOUTUBE_ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/yt-analytics.readonly';
export const YOUTUBE_UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
export const YOUTUBE_MANAGE_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl';
const SCOPES = [YOUTUBE_SCOPE,YOUTUBE_ANALYTICS_SCOPE,YOUTUBE_UPLOAD_SCOPE,YOUTUBE_MANAGE_SCOPE];
const FEATURES = {analytics:YOUTUBE_ANALYTICS_SCOPE,upload:YOUTUBE_UPLOAD_SCOPE,manage:YOUTUBE_MANAGE_SCOPE};
const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';
const REVOKE = 'https://oauth2.googleapis.com/revoke';
const PREFIX = '/api/youtube';
const COOKIE = 'awiw_google_oauth';
const digest = value => createHash('sha256').update(value).digest('hex');
const validOpaque = value => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const secretText = (value, maximum = 16000) => typeof value === 'string' && value.length > 0 && value.length <= maximum && !/[\s\x00-\x1f\x7f]/.test(value);
const equal = (left, right) => typeof left === 'string' && typeof right === 'string' && left.length === right.length && timingSafeEqual(Buffer.from(left), Buffer.from(right));
const errorDefinitions = {
  ...scheduleErrors,
  youtube_invalid_request:[400,'Use supported YouTube connection fields.'],
  youtube_not_configured:[409,'Register a Google web application client before connecting YouTube.'],
  youtube_environment_invalid:[409,'Set both Google client environment variables correctly, or remove both and import a web client JSON.'],
  youtube_environment_managed:[409,'The Google client is configured by environment variables. Remove those variables before importing or removing a client.'],
  youtube_invalid_client:[400,'Choose a valid Google OAuth web application JSON with the exact AWIW redirect URI.'],
  youtube_auth_required:[401,'Connect the YouTube account again to authorize this feature.'],
  youtube_invalid_state:[400,'This Google connection request is invalid, expired or belongs to another browser. Start Connect again.'],
  youtube_authorization_denied:[400,'Google account authorization was not granted.'],
  youtube_scope_mismatch:[403,'Google did not grant the requested YouTube feature permissions. Connect again.'],
  youtube_token_exchange_failed:[502,'Google authorization could not be completed. Start Connect again.'],
  youtube_network:[502,'Google could not be reached. Check the connection and try the read again.'],
  youtube_quota_exceeded:[429,'The YouTube API quota or request limit was reached. Try again later.'],
  youtube_api_disabled:[403,'Enable YouTube Data API v3 for this Google client project.'],
  youtube_permission_denied:[403,'The connected Google account cannot read this YouTube data. Reconnect with YouTube read-only permission.'],
  youtube_channel_not_owned:[404,'Choose one of the connected account’s YouTube channels.'],
  youtube_api_error:[502,'The YouTube API could not complete this read.'],
  youtube_storage_unavailable:[503,'The YouTube credentials could not be protected or read for this Windows user.'],
  youtube_secure_storage_unsupported:[409,'Saving a Google client JSON currently requires Windows current-user protection. Environment credentials may be used for this session.'],
  youtube_canonical_origin_required:[409,'Open http://127.0.0.1:4173/#settings/youtube before connecting Google.'],
  youtube_connection_busy:[409,'Wait for the current YouTube connection change to finish.'],
  youtube_canceled:[499,'The YouTube operation was canceled.'],
  youtube_closed:[503,'The YouTube connection service is closing.'],
  youtube_method_not_allowed:[405,'Use the supported method for this YouTube endpoint.'],
  youtube_scope_required:[403,'Reconnect YouTube with the optional permission needed for this feature.'],
  youtube_approval_required:[403,'Approve this exact YouTube change in the local AWIW confirmation dialog.'],
  youtube_review_stale:[409,'The reviewed YouTube target or local video changed. Prepare a new review.'],
  youtube_asset_changed:[409,'The registered local video changed. Select and review it again.'],
  youtube_asset_invalid:[400,'Choose an available registered AWIW video asset.'],
  youtube_job_busy:[409,'Finish the active YouTube change before changing the account connection.'],
  youtube_operation_conflict:[409,'This operation ID belongs to a different YouTube change. Read its original job.'],
  youtube_upload_uncertain:[502,'The upload outcome is uncertain. Inspect this same job; do not create another upload.'],
  youtube_upload_expired:[410,'The upload did not finish and YouTube no longer keeps it. Upload the video again if you still want it there.'],
  youtube_mutation_uncertain:[502,'The YouTube change outcome is uncertain. Inspect its original job before taking another action.'],
  youtube_channel_selection_required:[409,'Reconnect Google to one selected YouTube channel before creating channel content.'],
  youtube_not_found:[404,'The requested YouTube item or local job was not found.'],
  youtube_analytics_unsupported:[400,'This Analytics report is not supported for the selected channel or time range.'],
  youtube_job_capacity:[409,'The retained YouTube operation journal reached its 10000-operation or 32 MiB limit. Preserve it before archiving; old operation IDs must not be reused.'],
  youtube_comments_disabled:[409,'Comments are disabled or unavailable for this YouTube video.'],
};
const fail = code => { const definition = errorDefinitions[code] || errorDefinitions.youtube_api_error; return Object.assign(new Error(definition[1]), { statusCode: definition[0], code:errorDefinitions[code] ? code : 'youtube_api_error' }); };
const safeError = error => fail(errorDefinitions[error?.code] ? error.code : 'youtube_api_error');
function fields(value, allowed) {
  if (!plain(value) || Object.keys(value).some(key => !allowed.includes(key))) throw fail('youtube_invalid_request');
  return value;
}
function client(value) {
  if (!plain(value) || !secretText(value.clientId, 512) || !/^[A-Za-z0-9._-]+\.apps\.googleusercontent\.com$/.test(value.clientId)
    || !secretText(value.clientSecret, 1024)) throw fail('youtube_invalid_client');
  return {clientId:value.clientId,clientSecret:value.clientSecret};
}
function importClient(value) {
  if (typeof value !== 'string' || Buffer.byteLength(value) > 32768) throw fail('youtube_invalid_client');
  let parsed; try { parsed = JSON.parse(value); } catch { throw fail('youtube_invalid_client'); }
  if (!plain(parsed) || Object.keys(parsed).length !== 1 || !plain(parsed.web) || !Array.isArray(parsed.web.redirect_uris)
    || parsed.web.redirect_uris.length > 64 || !parsed.web.redirect_uris.includes(YOUTUBE_REDIRECT_URI)
    || parsed.web.auth_uri !== undefined && ![AUTH,'https://accounts.google.com/o/oauth2/auth'].includes(parsed.web.auth_uri)
    || parsed.web.token_uri !== undefined && parsed.web.token_uri !== TOKEN) throw fail('youtube_invalid_client');
  return client({clientId:parsed.web.client_id,clientSecret:parsed.web.client_secret});
}
function queryValues(query, allowed) {
  const entries = query instanceof URLSearchParams ? [...query.entries()] : Object.entries(query || {});
  if (entries.some(([key,value]) => !allowed.includes(key) || typeof value !== 'string') || new Set(entries.map(([key]) => key)).size !== entries.length) throw fail('youtube_invalid_request');
  return Object.fromEntries(entries);
}
function scope(value, fallback = YOUTUBE_SCOPE) {
  const selected = value === undefined ? fallback : value;
  if (typeof selected !== 'string') throw fail('youtube_scope_mismatch');
  const granted = new Set(selected.trim().split(/\s+/));
  if ([...granted].some(item=>!SCOPES.includes(item)) || !granted.has(YOUTUBE_SCOPE) && !granted.has(YOUTUBE_MANAGE_SCOPE)) throw fail('youtube_scope_mismatch');
  return SCOPES.filter(item=>granted.has(item)).join(' ');
}
function featureScopes(features) {
  if (!Array.isArray(features) || features.length > 3 || new Set(features).size !== features.length || features.some(value=>!Object.hasOwn(FEATURES,value))) throw fail('youtube_invalid_request');
  return scope([YOUTUBE_SCOPE,...features.filter(value=>value!=='upload'||!features.includes('manage')).map(value=>FEATURES[value])].join(' '));
}
function capabilities(granted) {
  const values = new Set((granted || '').split(' ')), manage = values.has(YOUTUBE_MANAGE_SCOPE);
  return {read:values.has(YOUTUBE_SCOPE)||manage,analytics:values.has(YOUTUBE_ANALYTICS_SCOPE),upload:values.has(YOUTUBE_UPLOAD_SCOPE)||manage,manage};
}
const clean = (value, maximum) => typeof value === 'string' ? value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g,'').slice(0,maximum) : '';
const iso = value => { const parsed = Date.parse(value); return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null; };
const countValue = value => typeof value === 'string' && /^\d{1,25}$/.test(value) ? value : typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
function imageUrl(value) { try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && (url.hostname.endsWith('.ytimg.com') || url.hostname === 'ytimg.com' || url.hostname.endsWith('.googleusercontent.com')) ? url.href : null; } catch { return null; } }
function thumbnail(value) { const images = value?.thumbnails || {}; return imageUrl(images.medium?.url || images.default?.url || images.high?.url); }
function channelSummary(value) {
  if (!validId(value?.id)) throw fail('youtube_api_error');
  const snippet = value.snippet || {}, statistics = value.statistics || {};
  return {id:value.id,title:clean(snippet.title,200),description:clean(snippet.description,1000),customUrl:clean(snippet.customUrl,200),thumbnailUrl:thumbnail(snippet),publishedAt:iso(snippet.publishedAt),
    uploadsPlaylistId:validId(value.contentDetails?.relatedPlaylists?.uploads) ? value.contentDetails.relatedPlaylists.uploads : null,
    statistics:{viewCount:countValue(statistics.viewCount),subscriberCount:countValue(statistics.subscriberCount),hiddenSubscriberCount:statistics.hiddenSubscriberCount === true,videoCount:countValue(statistics.videoCount)}};
}
function uploadSummary(value) {
  const videoId = value?.contentDetails?.videoId || value?.snippet?.resourceId?.videoId;
  if (!validId(value?.id) || !validId(videoId)) throw fail('youtube_api_error');
  const snippet = value.snippet || {};
  return {id:value.id,videoId,title:clean(snippet.title,200),description:clean(snippet.description,1000),publishedAt:iso(snippet.publishedAt),videoPublishedAt:iso(value.contentDetails?.videoPublishedAt),
    thumbnailUrl:thumbnail(snippet),privacyStatus:['public','private','unlisted'].includes(value.status?.privacyStatus) ? value.status.privacyStatus : null,url:'https://www.youtube.com/watch?v='+encodeURIComponent(videoId)};
}
// What YouTube says of a listed video beyond its name: how it was seen, how long and what shape it is, and when it opens.
function videoFacts(video) {
  const {statistics = {},status = {},contentDetails = {},snippet = {},player = {}} = video || {}, side = value => Number(value) > 0 ? Number(value) : null;
  const length = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(contentDetails.duration || '');
  return {viewCount:countValue(statistics.viewCount),likeCount:countValue(statistics.likeCount),publishAt:status.privacyStatus === 'private' ? canonicalPublishAt(status.publishAt) : null,
    duration:length ? length.slice(1).reduce((sum,part,index)=>sum+Number(part || 0)*[86400,3600,60,1][index],0) : null,categoryId:/^\d{1,3}$/.test(snippet.categoryId) ? snippet.categoryId : null,
    width:side(player.embedWidth),height:side(player.embedHeight)};
}
function nextToken(value) { if (value === undefined) return undefined; if (!secretText(value,2048)) throw fail('youtube_api_error'); return value; }
function readCookies(value) {
  const matches = String(value || '').split(';').map(part => part.trim()).filter(part => part.startsWith(COOKIE+'='));
  return matches.length === 1 ? matches[0].slice(COOKIE.length+1) : '';
}
const cookie = (value, seconds) => `${COOKIE}=${value}; Path=${YOUTUBE_CALLBACK_PATH}; Max-Age=${seconds}; HttpOnly; SameSite=Lax`;
const noStore = {'Cache-Control':'no-store','Pragma':'no-cache','Referrer-Policy':'no-referrer'};

export async function createYouTubeService({ dataDir, env = process.env, fetchImpl = fetch, now = Date.now,
  platform = process.platform, protect, unprotect, oauthTtlMs = 600000, requestTimeoutMs = 15000, resolveVideoAsset, onHistorySetAside } = {}) {
  if (!dataDir || typeof fetchImpl !== 'function' || typeof now !== 'function' || !Number.isFinite(oauthTtlMs) || oauthTtlMs < 1000 || oauthTtlMs > 600000
    || !Number.isFinite(requestTimeoutMs) || requestTimeoutMs < 1 || requestTimeoutMs > 60000) throw new TypeError('Use supported YouTube service options.');
  const storage = await createYouTubeCredentials({directory:join(dataDir,'youtube'),platform,...(protect?{protect}:{}),...(unprotect?{unprotect}:{})});
  const requests = new Set(), pendingStates = new Map(), authorizationContexts = new WeakMap(), mutationPermits = new WeakMap();
  let management,videoProcessing;
  let imported = null, tokens = null, epoch = 0, refresh = null, lastError = null, closed = false, controlBusy = false, admissions = 0, tail = Promise.resolve();
  const assertOpen = () => { if (closed) throw fail('youtube_closed'); };
  const assertEpoch = expected => { assertOpen(); if (expected !== epoch) throw fail('youtube_canceled'); };
  const commit = operation => { const task = tail.then(operation); tail = task.catch(() => {}); return task; };
  const environmentClient = () => {
    const clientId = env.AWIW_GOOGLE_CLIENT_ID, clientSecret = env.AWIW_GOOGLE_CLIENT_SECRET;
    if (clientId === undefined && clientSecret === undefined) return null;
    try { if (!clientId || !clientSecret) throw fail('youtube_environment_invalid'); return client({clientId,clientSecret}); } catch { throw fail('youtube_environment_invalid'); }
  };
  const activeClient = () => { assertOpen(); const configured = environmentClient() || imported; if (!configured) throw fail('youtube_not_configured'); return configured; };
  const clientIdentity = configured => digest(configured.clientId+'\0'+configured.clientSecret);
  try { const saved = await storage.read('client'); if (saved) imported = client(saved); }
  catch { lastError = 'youtube_storage_unavailable'; }
  try {
    const saved = await storage.read('tokens'), configured = environmentClient() || imported;
    if (saved && configured && plain(saved) && saved.version === 1 && saved.clientIdentity === clientIdentity(configured) && secretText(saved.accessToken)
      && (saved.refreshToken === null || secretText(saved.refreshToken)) && Number.isFinite(saved.expiresAt) && (!saved.refreshExpiresAt || Number.isFinite(saved.refreshExpiresAt))) {
      scope(saved.scope); tokens = {...saved,connectionId:typeof saved.connectionId==='string'&&/^(?:[A-Za-z0-9_-]{43}|[a-f0-9]{64})$/.test(saved.connectionId)?saved.connectionId:digest(saved.clientIdentity+'\0'+(saved.refreshToken||saved.accessToken))};
    }
  } catch { lastError = 'youtube_storage_unavailable'; }
  function status() {
    let configured = null, environment = env.AWIW_GOOGLE_CLIENT_ID !== undefined || env.AWIW_GOOGLE_CLIENT_SECRET !== undefined, errorCode = lastError;
    try { const value = environmentClient(); environment = Boolean(value); configured = value || imported; } catch (error) { errorCode = error.code; }
    const matches = configured && tokens?.clientIdentity === clientIdentity(configured), usable = matches && (tokens.expiresAt > now() || tokens.refreshToken && (!tokens.refreshExpiresAt || tokens.refreshExpiresAt > now()));
    const granted = usable ? scope(tokens.scope) : '', available = capabilities(granted);
    return {configured:Boolean(configured),connected:Boolean(usable),busy:controlBusy||admissions>0,credentialSource:environment?'environment':imported?'secure-store':'none',storage:platform==='win32'&&(configured || tokens)?'windows-dpapi':tokens?'session':'none',scope:tokens?.scope || YOUTUBE_SCOPE,grantedScopes:granted?granted.split(' '):[],capabilities:available,redirectUri:YOUTUBE_REDIRECT_URI,
      expiresAt:matches?new Date(tokens.expiresAt).toISOString():null,refreshAvailable:Boolean(matches&&tokens.refreshToken),reauthorizationRequired:Boolean(configured && (tokens && !usable || ['youtube_auth_required','youtube_scope_mismatch'].includes(lastError))),...(errorCode?{errorCode}:{})};
  }
  async function remote(url, options = {}, signal, maximum = 1048576, timeoutMs = requestTimeoutMs, redirect = 'error') {
    assertOpen(); if (signal?.aborted) throw fail('youtube_canceled');
    const controller = new AbortController(), abort = () => controller.abort(); requests.add(controller);
    signal?.addEventListener('abort',abort,{once:true}); const timer = setTimeout(abort,timeoutMs); timer.unref?.();
    try {
      const response = await fetchImpl(url,{...options,...(options.body && typeof options.body.getReader==='function'?{duplex:'half'}:{}),redirect,signal:controller.signal,headers:{Accept:'application/json',...options.headers}});
      let bytes = 0, body = '';
      if (response.body?.getReader) {
        const reader = response.body.getReader(), chunks = [];
        try { for (;;) { const next = await reader.read(); if (next.done) break; bytes += next.value.byteLength; if (bytes > maximum) { await reader.cancel(); throw fail('youtube_api_error'); } chunks.push(Buffer.from(next.value)); } body = Buffer.concat(chunks).toString('utf8'); }
        finally { reader.releaseLock(); }
      } else { body = await response.text(); if (Buffer.byteLength(body) > maximum) throw fail('youtube_api_error'); }
      let data = {}; if (body) { try { data = JSON.parse(body); } catch { if (response.ok) throw fail('youtube_api_error'); } }
      return {ok:response.ok,status:response.status,data,headers:response.headers};
    } catch (error) { if (errorDefinitions[error?.code]) throw safeError(error); throw fail(signal?.aborted || closed ? 'youtube_canceled' : 'youtube_network'); }
    finally { clearTimeout(timer); signal?.removeEventListener('abort',abort); requests.delete(controller); }
  }
  async function persistTokens(next, expected, replaceConnection = false) {
    await commit(async () => { assertEpoch(expected); if (platform === 'win32') await storage.write('tokens',next); assertEpoch(expected); tokens = next; lastError = null;
      if (replaceConnection) { epoch++; pendingStates.clear(); }
    });
  }
  async function invalidateTokens(expected) {
    await commit(async () => { assertEpoch(expected); tokens = null; lastError = 'youtube_auth_required';
      try { await storage.remove('tokens'); } catch { await storage.write('tokens',{version:1,disconnected:true}); }
    });
  }
  function tokenRecord(data, configured, previous = null, requestedScope = previous?.scope || YOUTUBE_SCOPE) {
    if (!plain(data) || !secretText(data.access_token) || typeof data.token_type !== 'string' || data.token_type.toLowerCase() !== 'bearer'
      || !Number.isFinite(data.expires_in) || data.expires_in < 1 || data.expires_in > 604800
      || data.refresh_token !== undefined && !secretText(data.refresh_token)
      || data.refresh_token_expires_in !== undefined && (!Number.isFinite(data.refresh_token_expires_in) || data.refresh_token_expires_in <= 0 || data.refresh_token_expires_in > 315576000)) throw fail('youtube_token_exchange_failed');
    const granted = scope(data.scope,requestedScope), expected = scope(requestedScope);
    if (granted !== expected) throw fail('youtube_scope_mismatch');
    return {version:1,clientIdentity:clientIdentity(configured),connectionId:previous?.connectionId||randomBytes(32).toString('base64url'),accessToken:data.access_token,refreshToken:data.refresh_token || previous?.refreshToken || null,
      scope:granted,expiresAt:now()+data.expires_in*1000,
      refreshExpiresAt:data.refresh_token_expires_in?now()+data.refresh_token_expires_in*1000:previous?.refreshExpiresAt || null};
  }
  async function accessToken(expected, signal, force = false) {
    assertEpoch(expected); const configured = activeClient(), current = tokens;
    if (!current || current.clientIdentity !== clientIdentity(configured)) throw fail('youtube_auth_required');
    if (!force && current.expiresAt > now()+30000) return current.accessToken;
    if (!current.refreshToken || current.refreshExpiresAt && current.refreshExpiresAt <= now()) throw fail('youtube_auth_required');
    if (!refresh || refresh.epoch !== expected) {
      const flight = {epoch:expected,promise:null}; refresh = flight;
      flight.promise = (async () => {
        const reply = await remote(TOKEN,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'refresh_token',refresh_token:current.refreshToken,client_id:configured.clientId,client_secret:configured.clientSecret})},undefined,65536);
        assertEpoch(expected);
        if (!reply.ok) {
          if (reply.data?.error === 'invalid_grant') {
            await invalidateTokens(expected);
            throw fail('youtube_auth_required');
          }
          throw fail('youtube_token_exchange_failed');
        }
        const next = tokenRecord(reply.data,configured,current); await persistTokens(next,expected); return next.accessToken;
      })().finally(() => { if (refresh === flight) refresh = null; });
    }
    const result = await refresh.promise; if (signal?.aborted) throw fail('youtube_canceled'); assertEpoch(expected); return result;
  }
  function apiError(reply) {
    const reasons = (Array.isArray(reply.data?.error?.errors)?reply.data.error.errors:[]).map(row=>row.reason);
    if (reply.status === 429 || reasons.some(reason=>['quotaExceeded','dailyLimitExceeded','rateLimitExceeded','userRateLimitExceeded'].includes(reason))) return fail('youtube_quota_exceeded');
    if (reasons.includes('invalidPublishAt')) return fail('youtube_schedule_rejected');
    if (reasons.includes('commentsDisabled')) return fail('youtube_comments_disabled');
    if (reasons.some(reason=>['videoNotFound','playlistNotFound','commentNotFound','playlistItemNotFound'].includes(reason))) return fail('youtube_not_found');
    if (reasons.some(reason=>['accessNotConfigured','serviceDisabled'].includes(reason))) return fail('youtube_api_disabled');
    if (reply.status === 401) return fail('youtube_auth_required');
    if (reply.status === 403) return fail('youtube_permission_denied');
    if (reply.status === 400) return fail('youtube_invalid_request');
    if (reply.status === 404) return fail('youtube_not_found');
    if (reply.status === 412) return fail('youtube_review_stale');
    return fail('youtube_api_error');
  }
  function captureAuthorization() {
    assertOpen(); const configured = activeClient();
    if (!tokens || tokens.clientIdentity !== clientIdentity(configured)) throw fail('youtube_auth_required');
    const context = Object.freeze({}); authorizationContexts.set(context,epoch); return context;
  }
  function assertAuthorization(context) {
    const expected = authorizationContexts.get(context); if (expected === undefined) throw fail('youtube_canceled'); assertEpoch(expected); return expected;
  }
  function authorizationBinding(context) {
    assertAuthorization(context); if (!tokens) throw fail('youtube_auth_required');
    return digest(tokens.clientIdentity+'\0'+tokens.connectionId);
  }
  const mutationTargets = {upload:['upload:POST:/videos','upload-session:PUT'],video_update:['data:PUT:/videos'],playlist_create:['data:POST:/playlists'],playlist_add:['data:POST:/playlistItems'],playlist_remove:['data:DELETE:/playlistItems'],comment_reply:['data:POST:/comments']};
  function admitMutation(operationExecution,action,authorizationContext) {
    const localApproval=isMcpOperationExecution(operationExecution)&&operationExecution.confirmationSource==='local';
    const cardApproval=getYouTubeUploadCardApproval(operationExecution);
    const actionCardApproval=getYouTubeActionCardApproval(operationExecution);
    if ((!localApproval&&(!cardApproval||action!=='upload'||cardApproval.input.privacyStatus!=='private')&&(!actionCardApproval||actionCardApproval.action!==action))||!Object.hasOwn(mutationTargets,action)) throw fail('youtube_approval_required');
    if (controlBusy) throw fail('youtube_connection_busy');
    if(cardApproval&&cardApproval.review.accountBinding!==authorizationBinding(authorizationContext))throw fail('youtube_review_stale');
    if(actionCardApproval&&actionCardApproval.review.accountBinding!==authorizationBinding(authorizationContext))throw fail('youtube_review_stale');
    const approvedInput = cardApproval?.input || actionCardApproval?.input || getMcpOperationReview(operationExecution)?.input;
    const expected = assertAuthorization(authorizationContext), permit = Object.freeze({});
    // Reserve account identity before the journal's asynchronous durable write.
    // A callback cannot replace this grant until an active job owns the gate.
    admissions++; mutationPermits.set(permit,{expected,action,publishAt:approvedInput?.publishAt,operationId:operationExecution.operationId,admitting:true,...(cardApproval?{privateUploadInput:cardApproval.input}:{}),...(actionCardApproval?{actionCardApproval}:{})}); return permit;
  }
  function releaseMutationAdmission(permit) {const record=mutationPermits.get(permit);if(record?.admitting){record.admitting=false;admissions--;}}
  function requireScopes(required = [YOUTUBE_SCOPE]) {
    if (!Array.isArray(required) || required.some(value=>!SCOPES.includes(value))) throw fail('youtube_invalid_request');
    const granted = new Set((tokens?.scope || '').split(' '));
    if (required.some(value=>!granted.has(value) && !([YOUTUBE_SCOPE,YOUTUBE_UPLOAD_SCOPE].includes(value)&&granted.has(YOUTUBE_MANAGE_SCOPE)))) throw fail('youtube_scope_required');
  }
  function uploadSession(value) {
    let url; try { url = new URL(value); } catch { throw fail('youtube_invalid_request'); }
    if (url.protocol !== 'https:' || url.hostname !== 'www.googleapis.com' || url.port || url.username || url.password || url.hash
      || !/^\/(?:resumable\/)?upload\/youtube\/v3\/videos$/.test(url.pathname) || !url.searchParams.get('upload_id')) throw fail('youtube_invalid_request');
    return url.href;
  }
  async function authenticatedRequest({resource='data',path,query={},method='GET',body,headers={},requiredScopes=[YOUTUBE_SCOPE],signal,authorizationContext,permit,statusProbe=false,rawResponse=false} = {}) {
    const expected = authorizationContext ? assertAuthorization(authorizationContext) : epoch;
    assertEpoch(expected); if(!tokens)throw fail('youtube_auth_required'); requireScopes(requiredScopes);
    const read = method === 'GET', permission = permit && mutationPermits.get(permit);
    const dataPaths = ['/channels','/playlistItems','/playlists','/videos','/commentThreads','/comments'];
    if (!plain(query) || Object.values(query).some(value=>typeof value!=='string') || !plain(headers) || Object.keys(headers).some(key=>!['If-Match','Content-Type','Content-Length','Content-Range','X-Upload-Content-Type','X-Upload-Content-Length'].includes(key))) throw fail('youtube_invalid_request');
    let url;
    if (resource === 'data' && dataPaths.includes(path)) url = new URL('https://www.googleapis.com/youtube/v3'+path);
    else if (resource === 'analytics' && path === '/reports' && read) url = new URL('https://youtubeanalytics.googleapis.com/v2/reports');
    else if (resource === 'upload' && path === '/videos' && method === 'POST') url = new URL('https://www.googleapis.com/upload/youtube/v3/videos');
    else if (resource === 'upload-session' && method === 'PUT') url = new URL(uploadSession(path));
    else throw fail('youtube_invalid_request');
    if (!read) {
      if (statusProbe) {
        if (resource !== 'upload-session' || body !== '' || !/^bytes \*\/[1-9]\d*$/.test(headers['Content-Range'] || '') || headers['Content-Length'] !== '0') throw fail('youtube_invalid_request');
      } else if (!permission || permission.expected !== expected || !mutationTargets[permission.action].includes(resource+':'+method+(resource==='upload-session'?'':':'+path))) throw fail('youtube_approval_required');
      if(permission?.privateUploadInput&&resource==='upload'){
        const input=permission.privateUploadInput;
        const approvedBody=uploadMetadata(input);
        if(JSON.stringify(body)!==JSON.stringify(approvedBody))throw fail('youtube_approval_required');
      }
      if(permission?.actionCardApproval&&resource!=='upload-session'){
        const {action,input,review}=permission.actionCardApproval;let approvedBody;
        if(action==='upload')approvedBody=uploadMetadata(input);
        else if(action==='video_update')approvedBody=review.target.after;
        else if(action==='playlist_create')approvedBody={snippet:{title:input.title,description:input.description},status:{privacyStatus:input.privacyStatus}};
        else if(action==='playlist_add')approvedBody={snippet:{playlistId:input.playlistId,resourceId:{kind:'youtube#video',videoId:input.videoId}}};
        else if(action==='comment_reply')approvedBody={snippet:{parentId:input.parentId,textOriginal:input.text}};
        if(JSON.stringify(body)!==JSON.stringify(approvedBody)||action==='playlist_remove'&&query.id!==input.playlistItemId
          ||action==='video_update'&&headers['If-Match']!==review.target.etag||action==='playlist_remove'&&headers['If-Match']!==review.target.item.etag)throw fail('youtube_approval_required');
      }
    }
    if (resource!=='upload-session')url.search = new URLSearchParams(query).toString();
    let bearer = await accessToken(expected,signal), reply, authRetried=false, retries=0;
    for (;;) {
      // Google resumable uploads use 308 Resume Incomplete, which may carry a
      // Location header. Return it to the upload owner; never follow it with
      // bearer credentials or treat it as a generic redirect failure.
      const scheduled = !read && !statusProbe && (resource === 'upload-session' ? permission?.publishAt : body?.status?.publishAt);
      let sendTimeout = resource==='upload-session'&&!statusProbe ? 120000 : requestTimeoutMs;
      if (scheduled) {
        // Token refresh and large transfers can outlive a previously valid review.
        // Recheck at dispatch and bound this network attempt by the time remaining.
        const at = now();
        requireFuturePublication(scheduled, at + 1000, fail);
        sendTimeout = Math.min(sendTimeout, Date.parse(scheduled) - at - 1000);
      }
      reply = await remote(url.href,{method,headers:{...headers,Authorization:'Bearer '+bearer},...(body!==undefined?{body:plain(body)||Array.isArray(body)?JSON.stringify(body):body}:{})},signal,resource==='analytics'?2*1048576:1048576,sendTimeout,resource==='upload-session'?'manual':'error'); assertEpoch(expected);
      if (read && reply.status===401 && !authRetried) {
        authRetried=true; try { bearer=await accessToken(expected,signal,tokens?.accessToken===bearer); } catch(error){if(error.code==='youtube_auth_required')await invalidateTokens(expected);throw error;} continue;
      }
      const hardQuota=(reply.data?.error?.errors||[]).some?.(row=>['quotaExceeded','dailyLimitExceeded'].includes(row.reason));
      const retryHeader=reply.headers?.get?.('retry-after'),retryAfter=retryHeader?(/^\d+$/.test(retryHeader)?Number(retryHeader)*1000:Date.parse(retryHeader)-now()):0;
      if (read && !hardQuota && !(retryAfter>2000) && (reply.status===429 || reply.status>=500&&reply.status<=599) && retries<2) {
        retries++; await delay(Math.max(100,retryAfter||150*retries),undefined,{signal}); assertEpoch(expected); continue;
      }
      break;
    }
    if (read && reply.status===401) {await invalidateTokens(expected);throw fail('youtube_auth_required');}
    if (rawResponse) return {status:reply.status,data:reply.data,headers:{location:reply.headers?.get?.('location')||null,range:reply.headers?.get?.('range')||null}};
    if (!reply.ok) throw resource==='analytics'&&reply.status===400?fail('youtube_analytics_unsupported'):apiError(reply);
    if (method==='DELETE'&&reply.status===204)return {};
    if (!plain(reply.data)) throw fail('youtube_api_error'); return reply.data;
  }
  async function api(path, parameters, expected, signal) {
    assertEpoch(expected); const authorizationContext=captureAuthorization();
    const data=await authenticatedRequest({path:'/'+path,query:parameters,signal,authorizationContext});
    if (!Array.isArray(data.items)||data.items.length>50)throw fail('youtube_api_error');return data;
  }
  async function getOwnedChannels({signal,authorizationContext=captureAuthorization()}={}) {
    const data=await authenticatedRequest({path:'/channels',query:{part:'snippet,contentDetails,statistics',mine:'true',maxResults:'50'},signal,authorizationContext});
    if (!Array.isArray(data.items)||data.items.length>50)throw fail('youtube_api_error');return {items:data.items.map(channelSummary)};
  }
  async function getOwnedVideo(videoId,{signal,authorizationContext=captureAuthorization()}={}) {
    if (!validId(videoId))throw fail('youtube_invalid_request');
    const owned=await getOwnedChannels({signal,authorizationContext});
    const data=await authenticatedRequest({path:'/videos',query:{part:'snippet,status,statistics,contentDetails',id:videoId},signal,authorizationContext});
    const video=data.items?.find(row=>row.id===videoId);if(!video||!owned.items.some(row=>row.id===video.snippet?.channelId))throw fail('youtube_channel_not_owned');
    const publishAt = canonicalPublishAt(video.status?.publishAt);
    const schedule = publishAt && video.status?.privacyStatus === 'private' ? {state:'scheduled',publishAt,publishAtKst:new Date(Date.parse(publishAt)+9*3600000).toISOString().replace('Z','+09:00')}
      : {state:!video.status?.privacyStatus || video.status.publishAt ? 'unknown' : 'none'};
    return {id:video.id,schedule,etag:clean(video.etag,512),snippet:structuredClone(video.snippet||{}),status:structuredClone(video.status||{}),statistics:structuredClone(video.statistics||{}),contentDetails:structuredClone(video.contentDetails||{}),url:'https://www.youtube.com/watch?v='+encodeURIComponent(video.id)};
  }
  const getOwnedVideoProcessing=(videoId,options)=>videoProcessing.get(videoId,options);
  function pagination(query, owned = false) {
    const values = queryValues(query,owned?['maxResults','pageToken','channelId']:['maxResults','pageToken']);
    if (values.maxResults !== undefined && !/^(?:[1-9]|[1-4][0-9]|50)$/.test(values.maxResults) || values.pageToken !== undefined && !secretText(values.pageToken,2048)
      || values.channelId !== undefined && !validId(values.channelId)) throw fail('youtube_invalid_request');
    return {...values,maxResults:values.maxResults || '12'};
  }
  async function channels(query, signal) {
    const values = pagination(query), expected = epoch;
    const data = await api('channels',{part:'snippet,contentDetails,statistics',mine:'true',...values},expected,signal);
    return {items:data.items.map(channelSummary),...(data.nextPageToken?{nextPageToken:nextToken(data.nextPageToken)}:{})};
  }
  async function uploads(query, signal) {
    const values = pagination(query,true), expected = epoch;
    const owned = await api('channels',{part:'snippet,contentDetails,statistics',mine:'true',maxResults:'50'},expected,signal);
    const selected = values.channelId ? owned.items.find(row=>row.id===values.channelId) : owned.items[0];
    if (!selected || !validId(selected.id) || !validId(selected.contentDetails?.relatedPlaylists?.uploads)) throw fail('youtube_channel_not_owned');
    const data = await api('playlistItems',{part:'snippet,contentDetails,status',playlistId:selected.contentDetails.relatedPlaylists.uploads,maxResults:values.maxResults,...(values.pageToken?{pageToken:values.pageToken}:{})},expected,signal);
    const items = data.items.map(uploadSummary), seen = items.length ? (await api('videos',{part:'snippet,status,statistics,contentDetails,player',id:items.map(item=>item.videoId).join(','),maxHeight:'1000'},expected,signal)).items : [];
    const sources = management.assetsOfVideos(selected.id);
    return {channelId:selected.id,items:items.map(item=>({...item,...videoFacts(seen.find(video=>video?.id===item.videoId)),assetId:sources.get(item.videoId)??null})),...(data.nextPageToken?{nextPageToken:nextToken(data.nextPageToken)}:{}),pageInfo:{totalResults:Number.isSafeInteger(data.pageInfo?.totalResults)?data.pageInfo.totalResults:null,resultsPerPage:data.items.length}};
  }
  // The still YouTube shows for a video, at its largest: a tall film has one of its own shape. Public addresses, read without the account.
  async function picture(videoId, query, signal) {
    const {tall} = queryValues(query,['tall']); if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) throw fail('youtube_invalid_request');
    for (const name of [...(tall === '1' ? ['oar2'] : []),'maxresdefault','hqdefault']) {
      let response; try { response = await fetchImpl(`https://i.ytimg.com/vi/${videoId}/${name}.jpg`,{redirect:'error',signal:AbortSignal.any([AbortSignal.timeout(requestTimeoutMs),...(signal?[signal]:[])])}); } catch { throw fail('youtube_network'); }
      if (!response.ok || Number(response.headers.get('content-length')) > 8388608) { await response.body?.cancel(); continue; }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length <= 8388608 && buffer[0] === 0xff && buffer[1] === 0xd8) return {buffer,mime:'image/jpeg',headers:{'Cache-Control':'private, max-age=86400'}};
    }
    throw fail('youtube_not_found');
  }
  async function begin(requestHeaders,body) {
    if (controlBusy) throw fail('youtube_connection_busy');
    if (admissions || management?.activeJobs().length) throw fail('youtube_job_busy');
    fields(body,['features']);
    if (requestHeaders.host !== undefined && requestHeaders.host !== '127.0.0.1:4173') throw fail('youtube_canonical_origin_required');
    const configured = activeClient(), expected = epoch;
    for (const [key,value] of pendingStates) if (value.expiresAt <= now()) pendingStates.delete(key);
    if (pendingStates.size >= 16) throw fail('youtube_invalid_request');
    const state = randomBytes(32).toString('base64url'), browser = randomBytes(32).toString('base64url'), verifier = randomBytes(64).toString('base64url');
    const existing=capabilities(tokens?.scope),requestedScope=featureScopes(body.features===undefined?Object.keys(FEATURES).filter(key=>existing[key]):body.features);
    pendingStates.set(digest(state),{browserHash:digest(browser),verifier,configured,epoch:expected,expiresAt:now()+oauthTtlMs,requestedScope});
    const url = new URL(AUTH); url.search = new URLSearchParams({client_id:configured.clientId,redirect_uri:YOUTUBE_REDIRECT_URI,response_type:'code',scope:requestedScope,access_type:'offline',prompt:'consent',include_granted_scopes:'false',state,code_challenge:createHash('sha256').update(verifier).digest('base64url'),code_challenge_method:'S256'}).toString();
    return {data:{...status(),authorizationUrl:url.href},headers:{...noStore,'Set-Cookie':cookie(browser,Math.floor(oauthTtlMs/1000))}};
  }
  async function callback(query, requestHeaders, signal) {
    if (requestHeaders.host !== undefined && requestHeaders.host !== '127.0.0.1:4173') throw fail('youtube_invalid_state');
    let values; try { values = queryValues(query,['code','state','error','error_description','error_uri','scope','authuser','prompt','iss']); } catch { throw fail('youtube_invalid_state'); }
    if (!validOpaque(values.state)) throw fail('youtube_invalid_state');
    const stateHash = digest(values.state), pending = pendingStates.get(stateHash), browser = readCookies(requestHeaders.cookie);
    if (!pending || pending.expiresAt <= now() || pending.epoch !== epoch || !validOpaque(browser) || !equal(pending.browserHash,digest(browser))) throw fail('youtube_invalid_state');
    pendingStates.delete(stateHash);
    let outcome = 'connected', connectionReserved = false;
    try {
      if (controlBusy) throw fail('youtube_connection_busy');
      if (admissions || management?.activeJobs().length) throw fail('youtube_job_busy');
      // Hold this exclusion through both the exchange and DPAPI commit awaits.
      // Admission also checks it, so neither lifecycle can slip into the other.
      controlBusy = true; connectionReserved = true;
      if (values.iss !== undefined && !['https://accounts.google.com','accounts.google.com'].includes(values.iss)) throw fail('youtube_invalid_state');
      if (values.error !== undefined) throw fail('youtube_authorization_denied');
      if (!secretText(values.code,8192)) throw fail('youtube_invalid_state');
      const reply = await remote(TOKEN,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code:values.code,redirect_uri:YOUTUBE_REDIRECT_URI,client_id:pending.configured.clientId,client_secret:pending.configured.clientSecret,code_verifier:pending.verifier})},signal,65536);
      assertEpoch(pending.epoch);
      if (!reply.ok) throw fail(reply.data?.error === 'invalid_grant' ? 'youtube_auth_required' : 'youtube_token_exchange_failed');
      const next = tokenRecord(reply.data,pending.configured,null,pending.requestedScope); await persistTokens(next,pending.epoch,true);
    } catch (error) { const failure = safeError(error); if (pending.epoch === epoch) lastError = failure.code; outcome = failure.code; }
    finally { if (connectionReserved) controlBusy = false; }
    return {status:303,data:'',headers:{...noStore,'Set-Cookie':cookie('',0),Location:'/#settings/youtube?youtube='+encodeURIComponent(outcome)}};
  }
  async function disconnect() {
    if (controlBusy) throw fail('youtube_connection_busy');
    if (admissions || management?.activeJobs().length) throw fail('youtube_job_busy');
    controlBusy = true;
    try {
    const previous = tokens; epoch++; tokens = null; pendingStates.clear(); lastError = null;
    for (const controller of requests) controller.abort();
    // Publish local removal before yielding to remote revocation. Shutdown
    // drains this queued write, so a slow/offline Google server cannot leave a
    // usable grant on disk for the next application launch.
    await commit(async () => {
      try { await storage.remove('tokens'); } catch { await storage.write('tokens',{version:1,disconnected:true}); }
    });
    let revoked = !previous, revocationErrorCode;
    if (previous) {
      try { const reply = await remote(REVOKE,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({token:previous.refreshToken || previous.accessToken})},undefined,65536); revoked = reply.ok || reply.status === 400 && reply.data?.error === 'invalid_token'; if (!revoked) revocationErrorCode = 'youtube_api_error'; }
      catch (error) { revocationErrorCode = safeError(error).code; }
    }
    return {...status(),busy:false,revoked,...(revocationErrorCode?{revocationErrorCode}:{})};
    } finally { controlBusy = false; }
  }
  async function handle({method,path,body = {},query = new URLSearchParams(),signal,requestHeaders = {},operationExecution}) {
    if (path !== YOUTUBE_CALLBACK_PATH && path !== PREFIX && !path.startsWith(PREFIX+'/')) return null;
    try {
      assertOpen(); if (signal?.aborted) throw fail('youtube_canceled');
      if (path === YOUTUBE_CALLBACK_PATH) { if (method !== 'GET') throw fail('youtube_method_not_allowed'); return await callback(query,requestHeaders,signal); }
      if (method === 'GET' || method === 'HEAD') {
        if (path === PREFIX+'/status') { queryValues(query,[]); return {data:status(),headers:noStore}; }
        if (path === PREFIX+'/channels') return {data:await channels(query,signal),headers:noStore};
        if (path === PREFIX+'/uploads') return {data:await uploads(query,signal),headers:noStore};
        const still=/^\/api\/youtube\/videos\/([^/]+)\/picture$/.exec(path); if (still) return await picture(still[1],query,signal);
        const result=await management.handle({method,path,query,body,signal});if(result)return {...result,headers:noStore};
        throw fail('youtube_invalid_request');
      }
      if (method !== 'POST') throw fail('youtube_method_not_allowed'); queryValues(query,[]);
      if (path === PREFIX+'/client/import') {
        if (controlBusy) throw fail('youtube_connection_busy');
        if (admissions || management?.activeJobs().length) throw fail('youtube_job_busy');
        fields(body,['clientJson']); if (env.AWIW_GOOGLE_CLIENT_ID !== undefined || env.AWIW_GOOGLE_CLIENT_SECRET !== undefined) throw fail('youtube_environment_managed');
        const configured = importClient(body.clientJson); if (platform !== 'win32') throw fail('youtube_secure_storage_unsupported');
        controlBusy = true;
        try {
          epoch++; pendingStates.clear(); tokens = null; for (const controller of requests) controller.abort();
          await commit(async () => { await storage.write('client',configured); imported = configured; await storage.remove('tokens'); lastError = null; });
        } finally { controlBusy = false; }
        return {data:status(),headers:noStore};
      }
      if (path === PREFIX+'/connect') return await begin(requestHeaders,body);
      if(path===PREFIX+'/mutations/review'){fields(body,['action','input']);return {data:await management.prepareMutation(body.action,body.input,{signal}),headers:noStore};}
      if(path===PREFIX+'/mutations/execute'){fields(body,['action','input']);return {status:202,data:await management.executeMutation(body.action,body.input,{operationExecution,signal}),headers:noStore};}
      fields(body,[]);
      if (path === PREFIX+'/disconnect') return {data:await disconnect(),headers:noStore};
      throw fail('youtube_invalid_request');
    } catch (error) { throw safeError(error); }
  }
  const facade={authenticatedRequest,getOwnedChannels,getOwnedVideo,getOwnedVideoProcessing,captureAuthorization,assertAuthorization,authorizationBinding,requireScopes,admitMutation,releaseMutationAdmission,error:fail,responseError:apiError,
    scopes:{read:YOUTUBE_SCOPE,analytics:YOUTUBE_ANALYTICS_SCOPE,upload:YOUTUBE_UPLOAD_SCOPE,manage:YOUTUBE_MANAGE_SCOPE},safeError};
  videoProcessing=createYouTubeVideoProcessing({youtube:facade,now});
  management=await createYouTubeChannelManagement({youtube:facade,dataDir,resolveVideoAsset,now,platform,protect,unprotect,onHistorySetAside});
  return {handle,status,...facade,prepareMutation:management.prepareMutation,executeMutation:management.executeMutation,readUploadCardJob:management.readUploadCardJob,readActionCardJob:management.readActionCardJob,activeJobs:management.activeJobs,
    async close() { if (closed) return; closed = true; epoch++; pendingStates.clear(); tokens = null; imported = null; for (const controller of requests) controller.abort(); await videoProcessing.close(); await management.close(); await tail; await storage.close(); }};
}
