import * as z from 'zod/v4';
import { createHttpTool, readonlyHints } from './tool-support.mjs';

const pageToken = z.string().min(1).max(2048).regex(/^[^\s\x00-\x1f\x7f]+$/u).refine(value => value.isWellFormed()).optional();
const channelId = z.string().regex(/^UC[A-Za-z0-9_-]{22}$/).optional();
export function createAppYouTubeTools(http) {
  const tool = (name, title, description, shape, path, live = false) => createHttpTool(http, {
    name:'youtube_' + name, title, description, inputSchema:z.strictObject(shape),
    request:input => ({path, ...(Object.keys(input).length ? {query:input} : {})}),
    annotations:{...readonlyHints,openWorldHint:live},
    appEffect:{domain:'youtube',action:'read',confirmation:'none',summary:title},
  });
  return [
    tool('status','Read YouTube connection status','Read only whether Google client configuration and the local YouTube account connection are available, with safe storage/authorization status. Never returns client credentials or tokens. Connect, import and disconnect are local Settings actions and are not exposed through MCP.',{},'/api/youtube/status'),
    tool('channels_get','Read my YouTube channels','Read the authenticated user’s own YouTube channel information with the youtube.readonly grant. Makes a read-only Google API request; an expired access token may be refreshed locally. No public channel search, channel modification or authorization is performed. Connect the account first in Settings > YouTube.',{},'/api/youtube/channels',true),
    tool('uploads_list','List my YouTube uploads','Read one bounded page of uploads from an authenticated user-owned channel. The server derives the uploads playlist from the signed-in account and rejects foreign channel ids. Supply nextPageToken unchanged to continue. Listing uploads does not upload or edit any video. Private/unlisted data may appear when authorized; no tokens are returned.',{channelId,pageToken,maxResults:z.number().int().min(1).max(50).default(10)},'/api/youtube/uploads',true),
  ];
}
