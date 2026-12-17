import {types} from 'node:util';

export const YOUTUBE_MCP_ERROR_MAX_BYTES = 8192;
// These are local application messages. Never copy Google/provider prose,
// response fields, credentials or upload-session capabilities into MCP errors.
const definitions = new Map([
  ['youtube_schedule_invalid',400,'Enter a valid KST date and time, or a timestamp with an explicit offset.'],
  ['youtube_schedule_expired',409,'Choose a later publication time and review the new schedule.'],
  ['youtube_schedule_ineligible',409,'Choose a private video that has never been public.'],
  ['youtube_schedule_separate',400,'Send only the video ID and publication time when editing a schedule.'],
  ['youtube_schedule_missing',409,'This video has no schedule to cancel.'],
  ['youtube_schedule_rejected',400,'YouTube rejected this publication schedule. Check the time and publication history.'],
  ['youtube_invalid_request',400,'Check the arguments for this YouTube feature.'],
  ['youtube_not_configured',409,'Register a Google web application client in AWIW Settings before connecting YouTube.'],
  ['youtube_environment_invalid',409,'Check both Google client environment variables or use the client registration in AWIW Settings.'],
  ['youtube_auth_required',401,'Reconnect the YouTube account in AWIW Settings before using this feature.'],
  ['youtube_scope_required',403,'Reconnect YouTube with the optional permission required for this feature.'],
  ['youtube_scope_mismatch',403,'Google did not grant the requested YouTube permissions. Reconnect through AWIW Settings.'],
  ['youtube_token_exchange_failed',502,'Google authorization could not be completed. Reconnect through AWIW Settings.'],
  ['youtube_network',502,'Google could not be reached. Check the connection before trying another read.'],
  ['youtube_quota_exceeded',429,'The YouTube API quota or request limit was reached. Wait before making further requests.'],
  ['youtube_api_disabled',403,'Enable the required YouTube API for this Google client project.'],
  ['youtube_permission_denied',403,'The connected Google account does not have permission for this YouTube feature.'],
  ['youtube_channel_not_owned',404,'Choose a YouTube channel owned by the connected account.'],
  ['youtube_video_not_owned',404,'Choose a video owned by the selected YouTube channel.'],
  ['youtube_api_error',502,'YouTube could not complete this request. No successful result has been established.'],
  ['youtube_storage_unavailable',503,'The protected local YouTube connection or operation records could not be read.'],
  ['youtube_secure_storage_unsupported',409,'This YouTube connection requires supported secure local credential storage.'],
  ['youtube_connection_busy',409,'Wait for the current YouTube connection change to finish.'],
  ['youtube_canceled',499,'The YouTube operation was canceled. Inspect its original job before repeating a change.'],
  ['youtube_closed',503,'The YouTube connection service is closing.'],
  ['youtube_method_not_allowed',405,'Use the supported method for this YouTube feature.'],
  ['youtube_approval_required',403,'Approve the exact YouTube change in the local AWIW confirmation dialog.'],
  ['youtube_review_stale',409,'The reviewed YouTube target or local video changed. Prepare a new review.'],
  ['youtube_asset_changed',409,'The registered local video changed. Select and review it again.'],
  ['youtube_asset_invalid',400,'Choose an available registered AWIW video asset.'],
  ['youtube_job_busy',409,'Finish the active YouTube change before changing the account connection.'],
  ['youtube_operation_conflict',409,'This operation ID belongs to a different YouTube change. Read its original job.'],
  ['youtube_upload_uncertain',502,'The upload outcome is uncertain. Inspect the same job without creating another upload.'],
  ['youtube_upload_expired',410,'The upload did not finish and YouTube no longer keeps it. Upload the video again only if the user still wants it.'],
  ['youtube_mutation_uncertain',502,'The YouTube change outcome is uncertain. Inspect its original job before taking another action.'],
  ['youtube_channel_selection_required',409,'Reconnect Google to one selected YouTube channel before creating channel content.'],
  ['youtube_not_found',404,'The requested YouTube item or local job was not found.'],
  ['youtube_job_capacity',409,'The retained YouTube operation journal is full. Preserve its records before archiving; do not reuse old operation IDs.'],
  ['youtube_comments_disabled',409,'Comments are disabled or unavailable for this YouTube video.'],
  ['youtube_analytics_invalid_request',400,'Choose a supported Analytics report, owned videos and a valid date range of at most 3660 days.'],
  ['youtube_analytics_unsupported',400,'This Analytics report is not supported for the selected channel or time range.'],
  ['youtube_analytics_invalid_response',502,'YouTube returned an incomplete or unsupported Analytics report format.'],
  ['youtube_analytics_failed',502,'The YouTube Analytics report could not be read.'],
  ['youtube_analytics_closed',503,'The YouTube Analytics service is closing.'],
  ...['upload', 'action'].flatMap(kind => [
    [`youtube_${kind}_card_invalid_request`,400,'Check the declared fields for this YouTube approval card.'],
    [`youtube_${kind}_card_forbidden`,403,'Reconnect the managed ChatGPT connection in AWIW. Its card authorization is not current.'],
    [`youtube_${kind}_card_not_found`,404,'This card is unavailable for the current connection and account. Use an actual cardId, not its requestId.'],
    [`youtube_${kind}_card_capability_invalid`,403,'This card decision is not authorized. Read the same card before another action.'],
    [`youtube_${kind}_card_conflict`,409,'The request conflicts with the original card. Keep its original ID and reviewed arguments.'],
    [`youtube_${kind}_card_review_unavailable`,503,'The exact card review could not be verified. No successful preparation has been established.'],
    [`youtube_${kind}_card_capacity`,409,'The card journal is full. Preserve its records before archiving.'],
    [`youtube_${kind}_card_storage`,503,'The protected card records could not be safely read or saved. Preserve the original request before recovery.'],
    [`youtube_${kind}_card_canceled`,499,'The card request was canceled. Read its original state before another action.'],
    [`youtube_${kind}_card_closed`,503,'The card service is closing. Wait for AWIW to be ready.'],
  ]),
].map(([code,status,message])=>[code,{status,message}]));

const tools = new Set(['status','channels_get','uploads_list','analytics_get','video_get','video_processing_get','playlists_list','playlist_items_list','comments_list','comment_replies_list','jobs_list','job_get','asset_links_list','video_upload','video_update','playlist_create','playlist_video_add','playlist_video_remove','comment_reply'].map(name=>'awiw_youtube_'+name));
export const isYouTubeMcpErrorPath = path => typeof path === 'string' && (
  /^\/api\/youtube\/(?:status|channels|uploads|analytics|playlists|playlist-items|comments|comment-replies|jobs|links|mutations\/(?:review|execute))$/.test(path)
  || /^\/api\/youtube\/videos\/[A-Za-z0-9_-]{11}$/.test(path)
  || /^\/api\/youtube\/videos\/[A-Za-z0-9_-]{11}\/processing$/.test(path)
  || /^\/api\/youtube\/jobs\/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(path)
  || /^\/api\/youtube\/(?:private-upload-card|action-card)\/(?:prepare|status|decide)$/.test(path)
);

function project(value,status) {
  try {
    if (!value || typeof value !== 'object' || Array.isArray(value) || types.isProxy(value)
      || ![Object.prototype,null].includes(Object.getPrototypeOf(value)) || !Number.isInteger(status)) return undefined;
    const descriptor = Object.getOwnPropertyDescriptor(value,'code');
    if (!descriptor || !Object.hasOwn(descriptor,'value') || typeof descriptor.value !== 'string') return undefined;
    const code=descriptor.value,definition=definitions.get(code);
    if (!definition || definition.status !== status) return undefined;
    return {code,message:definition.message};
  } catch { return undefined; }
}
export const youtubeMcpPublicError = (value,{path,status}={}) => isYouTubeMcpErrorPath(path) ? project(value,status) : undefined;
export const youtubeMcpToolError = (value,{toolName,status}={}) => tools.has(toolName) ? project(value,status) : undefined;
