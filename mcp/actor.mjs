import { redactSensitiveText } from '../backend/sensitive-text.mjs';

const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9._~-]{1,512}$/.test(value);
const workIdentifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
export const NATIVE_CODEX_EVIDENCE_PROFILES = Object.freeze({
  image: 'native-codex-image-v1', ordered: 'native-codex-ordered-images-v1',
});
const timestamp = value => typeof value === 'string' && value.length <= 32 && Number.isFinite(Date.parse(value))
  ? new Date(value).toISOString() : undefined;
const httpsOrigin = value => {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value && !url.username && !url.password ? value : undefined;
  } catch { return undefined; }
};

// This metadata comes from the transport owner after authentication, never
// initialize.clientInfo, a tool argument, a header or a model's confirmation.
// Identifiers are provenance, not bearer credentials. Names remain explicitly
// self-reported and cannot select a provider, grant or execution permission.
export function sanitizeMcpActor(value) {
  if (!plain(value) || value.version !== 1) return undefined;
  if (value.kind === 'managed-tunnel' && value.provider === 'chatgpt') return {
    version: 1, kind: 'managed-tunnel', provider: 'chatgpt', approvalMetadata: 'managed-client',
    humanConfirmationVerified: false,
  };
  if (value.kind === 'native-subscription') {
    if (value.provider !== 'codex' || !workIdentifier(value.workId) || !workIdentifier(value.chatId)
      || !Object.values(NATIVE_CODEX_EVIDENCE_PROFILES).includes(value.evidenceProfile)) return undefined;
    return { version: 1, kind: 'native-subscription', provider: 'codex', workId: value.workId, chatId: value.chatId,
      evidenceProfile: value.evidenceProfile, humanConfirmationVerified: false };
  }
  if (value.kind !== 'oauth' || !['claude', 'grok', 'gemini', 'other'].includes(value.provider)
    || !identifier(value.clientId) || !identifier(value.grantId)
    || !['recorded', 'legacy'].includes(value.approvalMetadata)) return undefined;
  const grantIssuedAt = timestamp(value.grantIssuedAt);
  const origins = Array.isArray(value.registeredRedirectOrigins) && value.registeredRedirectOrigins.length <= 8
    ? [...new Set(value.registeredRedirectOrigins.map(httpsOrigin).filter(Boolean))] : [];
  if (!grantIssuedAt || !origins.length) return undefined;
  const approvedAt = timestamp(value.approvedAt), redirectOrigin = httpsOrigin(value.redirectOrigin);
  if (value.approvalMetadata === 'recorded' && (!approvedAt || !origins.includes(redirectOrigin))) return undefined;
  const clientNameSelfReported = typeof value.clientNameSelfReported === 'string'
    ? redactSensitiveText(value.clientNameSelfReported).replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, 120) : '';
  return { version: 1, kind: 'oauth', provider: value.provider, clientId: value.clientId, grantId: value.grantId,
    grantIssuedAt, approvalMetadata: value.approvalMetadata,
    ...(value.approvalMetadata === 'recorded' ? { approvedAt, redirectOrigin } : {}),
    registeredRedirectOrigins: origins, ...(clientNameSelfReported ? { clientNameSelfReported } : {}),
    humanConfirmationVerified: false };
}

export const managedChatGptActor = () => sanitizeMcpActor({ version: 1, kind: 'managed-tunnel', provider: 'chatgpt' });

// Only the native conversation owner calls this after subscription login and
// chooses the tested transport profile. A model argument or native client name
// never supplies this identity, capabilities, approval or credentials.
export function nativeDirectorActor({ provider = 'codex', workId, chatId, evidenceProfile = NATIVE_CODEX_EVIDENCE_PROFILES.image } = {}) {
  const actor = sanitizeMcpActor({ version: 1, kind: 'native-subscription', provider, workId, chatId, evidenceProfile });
  if (!actor) throw new TypeError('Use the exact native Codex work, conversation and tested evidence profile.');
  return actor;
}

export function mcpActorLabel(value, fallback = 'External AI') {
  const actor = sanitizeMcpActor(value);
  if (!actor) return typeof fallback === 'string' ? redactSensitiveText(fallback).slice(0, 80) : 'External AI';
  if (actor.kind === 'native-subscription') return 'Codex native';
  return ({ claude: 'Claude web', grok: 'Grok web', gemini: 'Gemini web', chatgpt: 'ChatGPT web' })[actor.provider] || 'OAuth MCP client';
}
