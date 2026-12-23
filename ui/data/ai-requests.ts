// What AI apps connected to AWIW ask to do and may not do without the person's yes (backend/mcp-operations.mjs): one
// value read every 4 seconds while the window can be seen.
import { appRequest } from '../../shared/app-request.js';
import { createLive, readFrom, unread, type Reading } from './live.ts';

export type AiRequest = {
  id: string; title: string; connectionLabel: string; toolName: string; expiresAt: string; digest: string;
  arguments: unknown;
  /** What AWIW itself found the request to be about. */
  review?: unknown;
};
type AiRequests = { items: AiRequest[]; storage?: { mutationsAllowed?: boolean } };

export const aiRequests = createLive<Reading<AiRequests>>({
  initial: unread(), read: readFrom('/api/mcp/operations?status=pending'), delay: () => 4000, pauseWhenHidden: true,
});

/** The records of what ran cannot be read or kept: nothing may be allowed until they are recovered. */
export const recordsBroken = () => aiRequests.get().data?.storage?.mutationsAllowed === false;

/** Answers exactly the request that was on show (its digest). */
export async function answerAi({ id, digest }: AiRequest, answer: 'approve' | 'deny') {
  await appRequest(`/api/mcp/operations/${encodeURIComponent(id)}/${answer}`, { body: { digest } });
  await aiRequests.fresh();
}
