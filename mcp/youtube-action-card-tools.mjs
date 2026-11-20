import { youtubeCardToolError } from './youtube-card-errors.mjs';
import * as z from 'zod/v4';
import { uploadPublishAt, editPublishAt, reviewedPublishAt } from './youtube-scheduling.mjs';
import { identifier, readonlyHints } from './tool-support.mjs';
import { YOUTUBE_ACTION_CARD_HTML, YOUTUBE_ACTION_CARD_URI } from './youtube-action-card-ui.mjs';
import { publicYouTubeCardProcessing } from './youtube-processing-card.mjs';

export const YOUTUBE_ACTION_CARD_TOOL_NAMES = Object.freeze(['awiw_youtube_action_prepare', 'awiw_youtube_action_get', 'awiw_youtube_action_decide']);
const states = ['pending', 'denied', 'expired', 'stale', 'dispatching', 'queued', 'running', 'complete', 'failed', 'uncertain'];
const jobStates = ['queued', 'running', 'complete', 'failed', 'uncertain'];
const actions = ['upload', 'video_update', 'playlist_create', 'playlist_add', 'playlist_remove', 'comment_reply'];
const uuid = z.uuid(), digest = z.string().regex(/^[a-f0-9]{64}$/), capability = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const text = (max, min = 0) => z.string().min(min).max(max).refine(value => value.isWellFormed() && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value));
const remoteId = z.string().min(1).max(200).regex(/^[A-Za-z0-9_.:-]+$/), videoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/), channelId = z.string().regex(/^UC[A-Za-z0-9_-]{22}$/);
const privacy = z.enum(['private', 'unlisted', 'public']);
const title = text(100, 1).refine(value => Boolean(value.trim()) && !/[<>\x00-\x1f\x7f]/.test(value));
const description = text(5000).refine(value => Buffer.byteLength(value, 'utf8') <= 5000);
const tags = z.array(text(100, 1)).max(50).refine(value => value.join(',').length <= 500);
const inputs = {
  upload: z.strictObject({ assetId: identifier, channelId, title, description: description.optional(), tags: tags.optional(), categoryId: z.string().regex(/^\d{1,3}$/).optional(), privacyStatus: privacy, publishAt: uploadPublishAt, madeForKids: z.boolean().optional(), syntheticMedia: z.boolean().optional().describe('AI use (AI 사용 / altered or synthetic content). syntheticMedia true = Yes, false = No; omission sends no declaration for uploads and preserves the current value on edits. Maps to YouTube status.containsSyntheticMedia. Carry the person\'s choice without inventing or coercing a value.') }),
  video_update: z.strictObject({ videoId, title: title.optional(), description: description.optional(), tags: tags.optional(), privacyStatus: privacy.optional(), publishAt: editPublishAt, madeForKids: z.boolean().optional(), syntheticMedia: z.boolean().optional().describe('AI use (AI 사용 / altered or synthetic content). syntheticMedia true = Yes, false = No; omission sends no declaration for uploads and preserves the current value on edits. Maps to YouTube status.containsSyntheticMedia. Carry the person\'s choice without inventing or coercing a value.') }).refine(value => Object.keys(value).length > 1),
  playlist_create: z.strictObject({ channelId, title: text(150, 1).refine(value => Boolean(value.trim())), description: description.optional(), privacyStatus: privacy.default('private') }),
  playlist_add: z.strictObject({ playlistId: remoteId, videoId }),
  playlist_remove: z.strictObject({ playlistId: remoteId, playlistItemId: remoteId }),
  comment_reply: z.strictObject({ parentId: remoteId, text: text(10000, 1).refine(value => Boolean(value.trim())) }),
};
const prepareSchema = z.discriminatedUnion('action', actions.map(action => z.strictObject({ requestId: uuid, action: z.literal(action), input: inputs[action] })));
const getSchema = z.strictObject({ cardId: uuid }), decideSchema = z.strictObject({ cardId: uuid, capability, decision: z.enum(['approve', 'deny']), reviewedPublishAt });
const date = z.string().max(40).refine(value => Number.isFinite(Date.parse(value)));
const bytes = z.number().int().min(0).max(32 * 1024 * 1024 * 1024);
const publicOutput = z.object({ data: z.record(z.string(), z.unknown()) });
const pick = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
const signalOf = ctx => ctx?.mcpReq?.signal ?? ctx?.signal;
const channel = value => z.strictObject({ id: channelId, title: text(200).optional() }).parse(pick(value, ['id', 'title']));
function videoState(value) {
  const snippet = z.strictObject({ title: text(200).optional(), description: text(5000).optional(), tags: tags.optional() }).parse(pick(value?.snippet, ['title', 'description', 'tags']));
  const status = z.strictObject({ privacyStatus: privacy.optional(), selfDeclaredMadeForKids: z.boolean().optional(), publishAt: date.optional(), containsSyntheticMedia: z.boolean().optional() }).parse(pick(value?.status, ['privacyStatus', 'selfDeclaredMadeForKids', 'containsSyntheticMedia', 'publishAt']));
  return { snippet, status };
}
function publicTarget(action, target) {
  if (action === 'video_update') return { videoId: videoId.parse(target?.videoId), ...(target?.channelId !== undefined ? { channelId: channelId.parse(target.channelId) } : {}), before: videoState(target?.before), after: videoState(target?.after) };
  if (action === 'playlist_create' || action === 'upload') return { channel: channel(target?.channel) };
  if (action === 'comment_reply') return z.strictObject({ parentId: remoteId, videoId, text: text(1000).optional(), authorDisplayName: text(200).optional() }).parse(pick(target, ['parentId', 'videoId', 'text', 'authorDisplayName']));
  const base = z.strictObject({ playlistId: remoteId, channelId: channelId.optional(), title: text(200).optional() }).parse(pick(target, ['playlistId', 'channelId', 'title']));
  if (action === 'playlist_add') base.video = z.strictObject({ id: videoId, title: text(200).optional() }).parse(pick(target?.video, ['id', 'title']));
  else base.item = z.strictObject({ id: remoteId, videoId: videoId.optional(), title: text(200).optional() }).parse(pick(target?.item, ['id', 'videoId', 'title']));
  return base;
}
function publicCard(value) {
  if (!value || !uuid.safeParse(value.cardId).success || !uuid.safeParse(value.requestId).success || value.operationId !== value.cardId
    || !states.includes(value.status) || !actions.includes(value.action) || value.review?.action !== value.action
    || !digest.safeParse(value.reviewDigest).success || !date.safeParse(value.createdAt).success || !date.safeParse(value.expiresAt).success
    || typeof value.changeExecuted !== 'boolean' || value.changeExecuted !== (value.status === 'complete')) throw new Error('Invalid YouTube action card');
  const input = inputs[value.action].parse(value.review.input), target = publicTarget(value.action, value.review.target);
  const output = { ...pick(value, ['cardId', 'requestId', 'operationId', 'action', 'status', 'createdAt', 'expiresAt', 'reviewDigest', 'changeExecuted']), review: { action: value.action, input, target } };
  if (value.action === 'upload') output.review.asset = z.strictObject({ assetId: identifier, filename: text(240).optional(), bytes: z.number().int().min(0).max(32 * 1024 * 1024 * 1024), mimeType: text(100).optional(), fingerprint: digest }).parse(pick(value.review.asset, ['assetId', 'filename', 'bytes', 'mimeType', 'fingerprint']));
  if (value.decision !== undefined) output.decision = z.enum(['approve', 'deny']).parse(value.decision);
  if (value.decidedAt !== undefined) output.decidedAt = date.parse(value.decidedAt);
  if (value.jobId !== undefined) output.jobId = uuid.parse(value.jobId);
  if (value.changeStatus !== undefined) output.changeStatus = z.enum(jobStates).parse(value.changeStatus);
  if (value.reason !== undefined) output.reason = z.string().regex(/^[a-z][a-z0-9-]{0,79}$/).parse(value.reason);
  if (value.job !== undefined) {
    const job = z.strictObject({ jobId: uuid, status: z.enum(jobStates), phase: text(80).optional(), action: z.enum(actions).optional(), errorCode: z.string().regex(/^[a-z][a-z0-9_]{0,99}$/).optional(), bytesSent: bytes.optional(), totalBytes: bytes.optional() }).parse(pick(value.job, ['jobId', 'status', 'phase', 'action', 'errorCode', 'bytesSent', 'totalBytes']));
    if (output.jobId && output.jobId !== job.jobId || job.action && job.action !== value.action) throw new Error('Mismatched YouTube job');
    if (job.bytesSent !== undefined && job.totalBytes !== undefined && job.bytesSent > job.totalBytes) throw new Error('Invalid upload progress');
    if (value.job.result !== undefined) job.result = z.strictObject({ id: remoteId.optional(), videoId: videoId.optional(), playlistId: remoteId.optional(), assetId: identifier.optional(), channelId: channelId.optional(), privacyStatus: privacy.optional(), publishAt: date.nullable().optional() }).parse(pick(value.job.result, ['id', 'videoId', 'playlistId', 'assetId', 'channelId', 'privacyStatus', 'publishAt']));
    output.job = job;
  }
  if (value.status === 'complete' && (!output.jobId || output.job?.jobId !== output.jobId || output.job.status !== 'complete')) throw new Error('Unconfirmed YouTube change');
  if (value.status === 'complete') {
    const result = output.job.result;
    if (!result || result.publishAt !== input.publishAt || value.action === 'upload' && (!result.videoId || result.assetId !== input.assetId || result.channelId !== input.channelId || result.privacyStatus !== input.privacyStatus)
      || value.action === 'video_update' && result.videoId !== input.videoId
      || value.action === 'playlist_create' && (!result.playlistId || result.id !== result.playlistId)
      || value.action === 'playlist_add' && (result.playlistId !== input.playlistId || result.videoId !== input.videoId || !result.id)
      || value.action === 'playlist_remove' && result.playlistId !== input.playlistId
      || value.action === 'comment_reply' && !result.id) throw new Error('Mismatched YouTube result');
    if (value.action === 'upload') { const processing = publicYouTubeCardProcessing(value.processing, result.videoId); if (processing) output.processing = processing; }
  }
  return output;
}
const envelope = (data, hidden) => ({ content: [{ type: 'text', text: JSON.stringify({ data }) }], structuredContent: { data }, ...(hidden ? { _meta: { awiwYouTubeAction: hidden } } : {}) });

export const youtubeActionPrepareDefinition = {
  title: "Prepare a YouTube change or scheduled publishing approval card",
  description: "Prepare a human approval card for a registered upload, video edit, playlist change or comment reply. For scheduled publishing (유튜브 예약 공개, 예약공개 설정·변경·취소), input.publishAt sets YouTube status.publishAt on a private upload. On a never-published private video use video_update with only videoId and publishAt to set or change the time; null cancels and keeps it private. Times without offsets use KST. For upload and video_update, input.syntheticMedia is the AI use (AI 사용 / altered or synthetic content) boolean mapped to YouTube status.containsSyntheticMedia. True = Yes, false = No; omission sends no upload declaration or preserves the edit value. madeForKids is separate. Upload visibility is private, unlisted or public. Only the person approving the exact card can execute it. Reuse requestId after a lost reply; do not repeat an uncertain change. The private-upload shortcut is also available. No video deletion or model approval flag.",
  inputSchema: prepareSchema,
  outputSchema: publicOutput,
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
};

// Only the authenticated managed ChatGPT transport registers these tools.
// Approval is an app-only capability consumption, never a model approval flag.
export function registerYouTubeActionCardTools(server, bridge) {
  if (typeof bridge?.request !== 'function') throw new TypeError('Use the authenticated YouTube action-card bridge.');
  const registrations = [], register = (name, definition, callback) => { server.registerTool(name, definition, callback); registrations.push({ name, definition }); };
  server.registerResource('awiw-youtube-action', YOUTUBE_ACTION_CARD_URI, { mimeType: 'text/html;profile=mcp-app', description: 'Review and explicitly approve one exact YouTube channel change.' }, async () => ({ contents: [{ uri: YOUTUBE_ACTION_CARD_URI, mimeType: 'text/html;profile=mcp-app', text: YOUTUBE_ACTION_CARD_HTML, _meta: { ui: { prefersBorder: true, csp: { connectDomains: [], resourceDomains: [] } }, 'openai/ui': { availableDisplayModes: ['inline'] }, 'openai/widgetCSP': { connect_domains: [], resource_domains: [] }, 'openai/widgetPrefersBorder': true, 'openai/widgetDescription': 'YouTube 변경 승인 카드입니다. 정확한 대상과 변경 내용을 확인하고 사람이 승인해야 실행합니다.' } }] }));
  const ui = { ui: { resourceUri: YOUTUBE_ACTION_CARD_URI }, 'openai/outputTemplate': YOUTUBE_ACTION_CARD_URI };
  register(YOUTUBE_ACTION_CARD_TOOL_NAMES[0], { ...youtubeActionPrepareDefinition, _meta: ui }, async (input, ctx) => {
    let stage='input-validation',parsed; try { parsed=prepareSchema.parse(input);stage='request';const value = await bridge.request('prepare', parsed, { signal: signalOf(ctx) });stage='response-validation';const data = publicCard(value), hidden = data.status === 'pending' && capability.safeParse(value.capability).success ? { cardId: data.cardId, capability: value.capability } : undefined; return envelope(data, hidden); } catch(error) { return youtubeCardToolError(error,{kind:'action',operation:'prepare',stage,input:parsed??input}); }
  });
  register(YOUTUBE_ACTION_CARD_TOOL_NAMES[1], { title: 'Read the same YouTube approval card and job', description: 'Read the retained decision and exact durable job for one YouTube change. Use the actual cardId returned by prepare, never its requestId. Does not approve, dispatch or retry. Only complete with changeExecuted true confirms success; uncertain/failed states require checking the same job before another request.', inputSchema: getSchema, outputSchema: publicOutput, annotations: { ...readonlyHints, openWorldHint: true }, _meta: { ...ui, 'openai/widgetAccessible': true } }, async (input, ctx) => {
    let stage='input-validation',parsed;try{parsed=getSchema.parse(input);stage='request';const value=await bridge.request('status',parsed,{signal:signalOf(ctx)});stage='response-validation';return envelope(publicCard(value));}catch(error){return youtubeCardToolError(error,{kind:'action',operation:'status',stage,input:parsed??input});}
  });
  register(YOUTUBE_ACTION_CARD_TOOL_NAMES[2], { title: 'Approve or deny the reviewed YouTube channel change', description: 'App UI only. A trusted user click consumes one hidden, single-use approval capability for the displayed exact change, including public visibility or a public reply. No model-visible approval flag or generic gateway route may call this decision.', inputSchema: decideSchema, outputSchema: publicOutput, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true }, _meta: { ui: { visibility: ['app'] }, 'openai/widgetAccessible': true, 'openai/visibility': 'private' } }, async (input, ctx) => {
    let stage='input-validation',parsed;try{parsed=decideSchema.parse(input);stage='request';const value=await bridge.request('decide',parsed,{signal:signalOf(ctx)});stage='response-validation';return envelope(publicCard(value));}catch(error){return youtubeCardToolError(error,{kind:'action',operation:'decide',stage,input:parsed??input});}
  });
  return registrations;
}
