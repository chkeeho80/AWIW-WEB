import { types } from 'node:util';
import { ZodError } from 'zod/v4';
import { youtubeMcpPublicError } from './youtube-public-errors.mjs';

const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(value);
const own = (value, key) => {
  if (!value || typeof value !== 'object' || types.isProxy(value)) return undefined;
  const field = Object.getOwnPropertyDescriptor(value, key);
  return field && Object.hasOwn(field, 'value') ? field.value : undefined;
};
const fields = new Set(['requestId', 'cardId', 'assetId', 'channelId', 'title', 'description', 'tags', 'madeForKids', 'syntheticMedia', 'publishAt', 'action', 'input', 'videoId', 'privacyStatus', 'playlistId', 'playlistItemId', 'parentId', 'text']);

// Error-only metadata; neither a user decision nor permission to retry a write.
export function youtubeCardToolError(value, { kind, operation, stage, input } = {}) {
  const privateCard = kind === 'private', prefix = privateCard ? 'youtube_upload_card' : 'youtube_action_card';
  const path = '/api/youtube/' + (privateCard ? 'private-upload-card' : 'action-card') + '/' + operation;
  const originalStatus = own(value, 'statusCode'), status = Number.isInteger(originalStatus) && originalStatus >= 400 && originalStatus <= 599 ? originalStatus : undefined;
  const projected = stage === 'request' ? youtubeMcpPublicError(own(value, 'youtube'), { path, status }) : undefined;
  const invalid = stage === 'input-validation' && !types.isProxy(value) && value instanceof ZodError;
  const code = invalid ? prefix + '_invalid_request' : projected?.code || (privateCard ? 'youtube_private_upload_card_unavailable' : 'youtube_action_card_unavailable');
  const message = invalid ? 'Check the declared fields for this YouTube card. No card request was sent by this invalid call.' : projected?.message || (stage === 'response-validation'
    ? 'The YouTube card response could not be verified. Its original preparation or decision may already be recorded.'
    : 'The YouTube card request did not return a verifiable result. Check the same request or card before taking another action.');
  const error = { code, message, operation, stage, ...(invalid ? { status: 400 } : status ? { status } : {}) };
  for (const key of ['requestId', 'cardId']) { const id = own(input, key); if (uuid(id)) error[key] = id; }
  if (invalid) error.invalidFields = [...new Set(value.issues.flatMap(issue => issue.path.filter(part => typeof part === 'string' && fields.has(part))))].slice(0, 12);
  error.recovery = operation === 'prepare'
    ? 'Keep the original requestId and identical arguments. Correct the reported cause before preparing again. A requestId is not a cardId: use get only with an actual cardId returned by prepare. Preparation never approves or uploads; do not create a new request to bypass an uncertain result.'
    : 'Read the same actual cardId and jobId before any further action. Never repeat approval or create a new upload after an unconfirmed decision.';
  return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error }) }], structuredContent: { error } };
}
