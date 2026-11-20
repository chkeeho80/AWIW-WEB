import { scheduleErrors } from './youtube-scheduling.mjs';
import { types } from 'node:util';

// Only local domain codes cross a card review boundary. Never preserve an
// arbitrary error message, provider payload, file path or credential.
const failures = new Map([
  ...Object.entries(scheduleErrors).map(([code,[status,message]]) => [code,status,message]),
  ['youtube_invalid_request', 400, 'Check the metadata for this YouTube review.'],
  ['youtube_not_configured', 409, 'Configure the YouTube connection in AWIW Settings.'],
  ['youtube_auth_required', 401, 'Reconnect YouTube in AWIW Settings.'],
  ['youtube_scope_required', 403, 'Reconnect YouTube with the permission required for this review.'],
  ['youtube_scope_mismatch', 403, 'The required YouTube permission was not granted.'],
  ['youtube_token_exchange_failed', 502, 'The YouTube access token could not be renewed.'],
  ['youtube_connection_busy', 409, 'Wait for the YouTube connection change to finish.'],
  ['youtube_network', 502, 'YouTube could not be reached for this review.'],
  ['youtube_quota_exceeded', 429, 'The YouTube request limit was reached.'],
  ['youtube_api_disabled', 403, 'Enable the YouTube API for this connection.'],
  ['youtube_permission_denied', 403, 'The account lacks permission for this YouTube review.'],
  ['youtube_channel_not_owned', 404, 'Choose a channel owned by the connected account.'],
  ['youtube_channel_selection_required', 409, 'Choose the connected upload channel explicitly.'],
  ['youtube_video_not_owned', 404, 'Choose a video owned by the connected account.'],
  ['youtube_asset_invalid', 400, 'Choose an available registered AWIW video asset.'],
  ['youtube_asset_changed', 409, 'The registered video changed; review its current version.'],
  ['youtube_api_error', 502, 'YouTube could not complete this review.'],
].map(([code, statusCode, message]) => [code, { statusCode, message }]));

export function youtubeCardReviewError(value) {
  try {
    if (!value || typeof value !== 'object' || types.isProxy(value)) return undefined;
    const code = Object.getOwnPropertyDescriptor(value, 'code'), status = Object.getOwnPropertyDescriptor(value, 'statusCode');
    if (!code || !Object.hasOwn(code, 'value') || !status || !Object.hasOwn(status, 'value')) return undefined;
    const entry = failures.get(code.value);
    if (!entry || status.value !== entry.statusCode) return undefined;
    return Object.assign(new Error(entry.message), { code: code.value, statusCode: entry.statusCode });
  } catch { return undefined; }
}
