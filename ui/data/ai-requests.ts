// What AI apps connected to AWIW ask to do and may not do without the person's yes (backend/mcp-operations.mjs): one
// value read every 4 seconds while the window can be seen.
import { appRequest } from '../../shared/app-request.js';
import { koEn } from '../../shared/i18n.js';
import { toolNamesKo } from '../../shared/ai-tool-names.js';
import { createLive, readFrom, unread, type Reading } from './live.ts';

export type AiRequest = {
  id: string; title: string; connectionLabel: string; toolName: string; expiresAt: string; digest: string;
  arguments: unknown;
  /** What AWIW itself found the request to be about. */
  review?: unknown;
};
/** What it wants to do, in the language of the screen. */
export const requestName = (item: AiRequest) => koEn(toolNamesKo[item.toolName] ?? item.title, item.title);
/** Who asks: an AI that gave no name is only "External AI". */
export const requestFrom = (item: AiRequest) => item.connectionLabel === 'External AI' ? koEn('외부 AI', 'External AI') : item.connectionLabel;
type AiRequests = { items: AiRequest[]; storage?: { mutationsAllowed?: boolean } };

export const aiRequests = createLive<Reading<AiRequests>>({
  initial: unread(), delay: () => 4000, pauseWhenHidden: true,
  async read(current, signal) {
    const next = await readFrom<AiRequests>('/api/mcp/operations?status=pending')(current, signal);
    return next.data ? { ...next, data: { ...next.data, items: next.data.items.filter(item => !own.has(item.id)) } } : next;
  },
});
/** What the person asks for in this window has its own review there: it is no request of an AI. */
const own = new Set<string>();
export const askedHere = (operationId: string) => { own.add(operationId); };

/** The records of what ran cannot be read or kept: nothing may be allowed until they are recovered. */
export const recordsBroken = () => aiRequests.get().data?.storage?.mutationsAllowed === false;

/** Sets the damaged records aside (nothing is deleted) and starts new ones. */
export async function startRecordsAgain() {
  await appRequest('/api/mcp/operations/start-again', { body: {} });
  await aiRequests.fresh();
}

/** Answers exactly the request that was on show (its digest). */
export async function answerAi({ id, digest }: AiRequest, answer: 'approve' | 'deny') {
  await appRequest(`/api/mcp/operations/${encodeURIComponent(id)}/${answer}`, { body: { digest } });
  await aiRequests.fresh();
}
