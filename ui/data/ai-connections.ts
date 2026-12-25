// The AI connections: the OpenAI tunnel with the setups for apps on this PC (/api/ai-connections), and the web
// connection for Claude, Grok and Gemini (/api/ai-connections/remote).
// One live value each, read by the settings list and by whichever AI page is open (before 2026-12-19 the old globe, the OpenAI page
// and a hidden web page each polled on their own: 28 reads of each address in 80 s). The list alone reads every 15 s;
// an AI page that shows a connection in full takes `watchClosely` and the read comes faster while something moves.
import { appRequest } from '../../shared/app-request.js';
import { closeWatchers, createLive, readFrom, unread, type Reading } from './live.ts';
import type { AiConnections, Expiry, RemoteConnection } from './settings-types.ts';

/** OpenAI requests give up after 30 s (the old page did the same) so a hung tunnel client never holds a button. */
const OPENAI_TIMEOUT = 30000;
const LIST = 15000, CLOSE = 2500, DISCOVERY = 5000;

const openaiClose = closeWatchers();
const openaiMoving = (data: AiConnections | null) => Boolean(data && (['starting', 'running', 'stopping'].includes(data.openai.runtime.state)
  || (data.openai.runtime.pid ?? 0) > 0 || data.openai.client.installing));

export const aiConnections = createLive<Reading<AiConnections>>({
  initial: unread(),
  read: readFrom('/api/ai-connections', OPENAI_TIMEOUT),
  delay: ({ data }) => openaiClose.close() && openaiMoving(data) ? CLOSE : LIST,
  pauseWhenHidden: true,
});
/** An OpenAI or app-on-this-PC page is open: read every 2.5 s while the tunnel or the client installation moves. */
export const watchOpenAiClosely = () => openaiClose.take(aiConnections);

const remoteClose = closeWatchers();
const discovering = (data: RemoteConnection | null) => Boolean(data?.runtime.state === 'ready'
  && Object.values(data.serviceEvidence ?? {}).some(service => service && !service.discovery.confirmed));

export const remoteConnection = createLive<Reading<RemoteConnection>>({
  initial: unread(),
  read: readFrom('/api/ai-connections/remote'),
  delay: ({ data }) => !remoteClose.close() ? LIST : data?.runtime.state === 'ready' && discovering(data) ? DISCOVERY : data?.runtime.state === 'ready' ? LIST : CLOSE,
  pauseWhenHidden: true,
});
/** A web connection page is open: every 2.5 s while it starts or stops, 5 s while a service's discovery is unconfirmed. */
export const watchRemoteClosely = () => remoteClose.take(remoteConnection);

/* ---------- OpenAI tunnel ---------- */

// Every OpenAI action answers with the whole snapshot; it is stored at once so the list and the page move together.
async function openai(path: string, body: object = {}) {
  const data: AiConnections = await appRequest(`/api/ai-connections/openai/${path}`, { body, signal: AbortSignal.timeout(OPENAI_TIMEOUT) });
  aiConnections.set({ data, error: null });
  return data;
}
type OpenAiConfig = { tunnelId: string; apiKey?: string; rememberKey?: boolean; keyExpiry?: Expiry };
export const saveOpenAiConfig = (config: OpenAiConfig) => openai('config', config);
export const saveOpenAiExpiry = (keyExpiry: Expiry, keyRevision: string | undefined) => openai('credential/expiry', { keyExpiry, keyRevision });
export const saveOpenAiKeyStorage = (rememberKey: boolean) => openai('credential/storage', { rememberKey });
export const saveOpenAiStartup = (autoStart: boolean) => openai('startup', { autoStart });
/** The tool permissions; an older server only knows the picture-making switch. */
export const saveOpenAiPermissions = (permission: { capabilities: string[] } | { allowImageGeneration: boolean }) =>
  openai('capabilities' in permission ? 'tool-permissions' : 'image-permission', permission);
export const removeOpenAiKey = () => openai('credential/remove');
/** Install the client, start, stop, check. A start or stop whose reply is lost is not sent again: the screen reads the state. */
export const openAiAction = (action: 'install' | 'start' | 'stop' | 'check') => openai(action);
export const rereadAiConnections = () => aiConnections.nudge();

/* ---------- the web connection (Claude, Grok, Gemini) ---------- */

async function remote(path: string, body: object = {}) {
  const data: RemoteConnection = await appRequest(`/api/ai-connections/remote/${path}`, { body });
  remoteConnection.set({ data, error: null });
  return data;
}
type RemoteConfig = Pick<RemoteConnection['configuration'], 'provider' | 'rememberApproval' | 'autoStart' | 'allowImageGeneration' | 'toolCapabilities'>;
export const configureRemote = (config: RemoteConfig) => remote('configure', config);
export const startRemote = (allowPublicAccess: boolean) => remote('start', { allowPublicAccess });
export const remoteAction = (action: 'stop' | 'install' | 'oauth/forget') => remote(action);
export const answerOAuth = (id: string, approve: boolean) => remote(approve ? 'oauth/approve' : 'oauth/deny', { id });
// (/remote/credential/copy is not used: the server always refuses it, "connection keys are not copied". The two
// addresses the page copies are publicUrl and imageUrl of the snapshot.)
export const rereadRemoteConnection = () => remoteConnection.nudge();
