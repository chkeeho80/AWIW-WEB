import { generateKeyPair, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import { Provider, errors } from 'oidc-provider';
import { makeOAuthRoom, createDurableRemoteOAuthStore } from './remote-mcp-oauth-storage.mjs';
import { IMAGE_CREATE_PROFILE, PLANNING_READONLY_PROFILE } from '../mcp/profiles.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';

import { MCP_CAPABILITIES, normalizeMcpCapabilities, scopesForCapabilities, capabilitiesFromScopes, expandMcpCapabilities, CREATIVE_CAPABILITY, CREATIVE_SCOPE, APP_CAPABILITY, APP_SCOPE, PARTNER_PROFILE } from '../mcp/capabilities.mjs';

export { forgetRemoteMcpOAuthPersistence, remoteMcpOAuthPersistenceStatus } from './remote-mcp-oauth-storage.mjs';

export const REMOTE_MCP_SCOPE = 'awiw:planning:read';
export const REMOTE_MCP_IMAGE_SCOPE = 'awiw:image:create';
const MAX_PENDING = 24;
const INTERACTION_SECONDS = 600;
const CALLBACKS = new Set([
  'https://claude.ai/api/mcp/auth_callback',
  'https://claude.com/api/mcp/auth_callback',
]);
const GROK_CALLBACKS = new Set([
  'https://grok.com/connectors-oauth-exchange-code/',
  'https://console.x.ai/connectors-oauth-exchange-code/',
]);
const GOOGLE_CALLBACK_HOSTS = new Set([
  'oauth-redirect.googleusercontent.com',
  'oauth-redirect-sandbox.googleusercontent.com',
  'oauth-redirect-test.googleusercontent.com',
]);
const MAX_CALLBACKS = 8;
const SCOPES = new Set([REMOTE_MCP_SCOPE, REMOTE_MCP_IMAGE_SCOPE, ...MCP_CAPABILITIES.map(item=>item.scope), 'offline_access']);
const DIAGNOSTIC_ERRORS = new Set(['invalid_request', 'invalid_scope', 'invalid_client_metadata', 'invalid_client',
  'invalid_target', 'invalid_grant', 'invalid_redirect_uri', 'access_denied', 'unauthorized_client',
  'unsupported_response_type', 'unsupported_grant_type', 'server_error', 'temporarily_unavailable']);
const PUBLIC_PATHS = new Set([
  '/.well-known/openid-configuration', '/.well-known/oauth-authorization-server',
  '/oauth/authorize', '/oauth/token', '/oauth/register', '/oauth/revoke', '/oauth/jwks',
]);
const html = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));

// Google uses several relay callbacks per client. Accept only the observed
// Google-controlled HTTPS endpoints, leaving client-specific path matching to
// the provider's exact registered-redirect and PKCE checks.
function googleCallback(value) {
  try {
    if (typeof value !== 'string' || value.length > 512 || value.includes('?') || value.includes('#')) return undefined;
    const callback = new URL(value);
    if (callback.protocol !== 'https:' || callback.username || callback.password || callback.port
      || callback.search || callback.hash || callback.href !== value
      || !GOOGLE_CALLBACK_HOSTS.has(callback.hostname)
      || !/^\/[A-Za-z0-9_./-]{1,360}$/.test(callback.pathname)) return undefined;
    return callback;
  } catch { return undefined; }
}

function callbackFamily(value) {
  return CALLBACKS.has(value) ? 'claude' : GROK_CALLBACKS.has(value) ? 'grok' : googleCallback(value) ? 'google' : undefined;
}

// Rejected values never become accepted through diagnostics. Only exact known
// Google hosts may expose a bounded relay path; query and fragment values are
// discarded. Other locations retain structural enums, never arbitrary URLs.
function rejectedCallbackDiagnostic(value) {
  let callback;
  try {
    if (typeof value !== 'string' || value.length > 1024) throw new Error();
    callback = new URL(value);
  } catch { return { structure: { protocol: 'invalid', domainFamily: 'other' } }; }
  const protocol = ['https:', 'http:'].includes(callback.protocol) ? callback.protocol.slice(0, -1) : 'other';
  const hostname = callback.hostname;
  const domainFamily = hostname === 'googleusercontent.com' || hostname.endsWith('.googleusercontent.com') ? 'googleusercontent'
    : hostname === 'google.com' || hostname.endsWith('.google.com') ? 'google' : 'other';
  const trustedHostname = /^oauth-redirect(?:-[a-z0-9]+){0,4}\.googleusercontent\.com$/.test(hostname);
  const safePath = /^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]{1,360}$/.test(callback.pathname);
  const canonical = callback.href === value;
  const structure = { protocol, domainFamily, ...(trustedHostname ? { hostname } : {}),
    hasQuery: value.includes('?'), hasHash: value.includes('#'),
    hasCredentials: Boolean(callback.username || callback.password), hasPort: Boolean(callback.port), canonical,
    pathKind: safePath ? 'safe-relay' : callback.pathname.startsWith('/r/') ? 'other-relay' : 'outside-relay' };
  const location = protocol === 'https' && GOOGLE_CALLBACK_HOSTS.has(hostname) && canonical
    && !callback.username && !callback.password && !callback.port && safePath
    ? { origin: callback.origin, pathname: callback.pathname, hasQuery: structure.hasQuery, hasHash: structure.hasHash } : undefined;
  return { structure, location };
}

// Observation never changes registration policy. Retain a small local-owner
// summary of rejected DCR requests, not bodies or arbitrary URLs.
function registrationDiagnostic(body) {
  if (!Array.isArray(body?.redirect_uris)) return undefined;
  const redirects = body.redirect_uris, inspected = redirects.slice(0, MAX_CALLBACKS);
  const callbackKinds = { claude: 0, grok: 0, googleRelay: 0, other: 0 }, googleCallbacks = [];
  const rejectedGoogleCallbacks = [], rejectedCallbacks = [];
  for (const value of inspected) {
    if (CALLBACKS.has(value)) { callbackKinds.claude++; continue; }
    if (GROK_CALLBACKS.has(value)) { callbackKinds.grok++; continue; }
    const callback = googleCallback(value);
    if (!callback) {
      callbackKinds.other++;
      const rejected = rejectedCallbackDiagnostic(value);
      rejectedCallbacks.push(rejected.structure);
      if (rejected.location) rejectedGoogleCallbacks.push(rejected.location);
      continue;
    }
    callbackKinds.googleRelay++;
    googleCallbacks.push({ origin: callback.origin, pathname: callback.pathname });
  }
  return { redirectCount: Math.min(redirects.length, 16), inspectedCount: inspected.length,
    truncated: redirects.length > inspected.length, callbackKinds, googleCallbacks,
    ...(rejectedGoogleCallbacks.length ? { rejectedGoogleCallbacks } : {}),
    ...(rejectedCallbacks.length ? { rejectedCallbacks } : {}) };
}

function origin(value, loopback = false) {
  const parsed = new URL(value);
  if (parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== '/') throw new Error('An origin URL is required');
  if (loopback ? parsed.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname) : parsed.protocol !== 'https:') throw new Error('Invalid OAuth origin');
  return parsed;
}

function reply(res, status, value, contentType = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': contentType, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
  res.end(contentType.startsWith('application/json') ? JSON.stringify(value) : value);
}

// OAuth artifacts remain per connection. A bounded adapter avoids the library's
// process-global development store and makes Stop invalidate all issued grants.
function ephemeralAdapter() {
  const records = new Map();
  let closed = false;
  const prune = () => { for (const [key, item] of records) if (item.expiresAt <= Date.now()) records.delete(key); };
  const get = key => { const item = records.get(key); if (!item || item.expiresAt <= Date.now()) { records.delete(key); return undefined; } return item; };
  class Adapter {
    constructor(model) { this.model = model; }
    async upsert(id, payload, expiresIn) {
      if (closed) throw new errors.TemporarilyUnavailable('Connection stopped');
      prune();
      const key = `${this.model}:${id}`;
      if (!records.has(key) && !makeOAuthRoom(records, this.model)) throw new errors.TemporarilyUnavailable('Connection capacity reached');
      const lifetime = Number.isFinite(expiresIn) ? expiresIn : 8 * 60 * 60;
      records.set(key, { model: this.model, id, payload: structuredClone(payload), expiresAt: Date.now() + lifetime * 1000 });
    }
    async find(id) { return structuredClone(get(`${this.model}:${id}`)?.payload); }
    async findByUid(uid) { prune(); return structuredClone([...records.values()].find(item => item.model === this.model && item.payload.uid === uid)?.payload); }
    async findByUserCode(userCode) { prune(); return structuredClone([...records.values()].find(item => item.model === this.model && item.payload.userCode === userCode)?.payload); }
    async consume(id) { const item = get(`${this.model}:${id}`); if (item) item.payload.consumed = Math.floor(Date.now() / 1000); }
    async destroy(id) { records.delete(`${this.model}:${id}`); }
    async revokeByGrantId(grantId) { for (const [key, item] of records) if (item.payload.grantId === grantId) records.delete(key); }
  }
  return {
    Adapter,
    approvedCount({ resource, scope, scopes: requiredScopes, clientFilter } = {}) {
      if (closed) return 0;
      prune();
      return new Set([...records.values()].filter(item => {
        if (item.model !== 'Grant' || item.payload.accountId !== 'local-owner') return false;
        if (clientFilter) {
          const client = get(`Client:${item.payload.clientId}`);
          if (!client || !clientFilter(client.payload)) return false;
        }
        if (!resource) return true;
        const granted = new Set(item.payload.resources?.[resource]?.split(' '));
        const rejected = new Set(item.payload.rejected?.resources?.[resource]?.split(' '));
        if (requiredScopes) return requiredScopes.every(value=>granted.has(value)&&!rejected.has(value));
        return scope ? granted.has(scope) && !rejected.has(scope) : [...granted].some(value => !rejected.has(value));
      }).map(item => item.payload.clientId)).size;
    },
    revokeAll() { records.clear(); }, close() { closed = true; records.clear(); },
  };
}

function scopeList(value, required = false, allowImage = false, capabilityScopes = []) {
  if (typeof value !== 'string' || value.length > 1024) throw new errors.InvalidScope('Unsupported MCP access scope');
  const scopes = value.split(' ');
  if (scopes.some(scope => !SCOPES.has(scope) || scope === REMOTE_MCP_IMAGE_SCOPE && !allowImage || scope !== REMOTE_MCP_SCOPE && scope !== REMOTE_MCP_IMAGE_SCOPE && scope !== 'offline_access' && !capabilityScopes.includes(scope)) || (required && !scopes.includes(REMOTE_MCP_SCOPE))) throw new errors.InvalidScope('Unsupported MCP access scope');
  return [...new Set(scopes)];
}

export async function createRemoteMcpOAuth({ issuer, resource, ownerBaseUrl, persistence, allowImageGeneration = false, toolCapabilities }) {
  const issuerUrl = origin(issuer);
  const ownerUrl = origin(ownerBaseUrl, true);
  const expectedResource = `${issuerUrl.origin}/mcp`;
  const imageResource = `${issuerUrl.origin}/mcp-image`;
  if (resource !== expectedResource) throw new Error('OAuth resource must be the public MCP URL');
  const partnerConfigured = toolCapabilities !== undefined;
  const selectedCapabilities = partnerConfigured ? normalizeMcpCapabilities(toolCapabilities) : (allowImageGeneration ? ['image-create'] : []);
  const selectedScopes = scopesForCapabilities(selectedCapabilities);
  const creativeEnabled = selectedCapabilities.includes(CREATIVE_CAPABILITY);
  const appEnabled = selectedCapabilities.includes(APP_CAPABILITY);
  const broadEnabled = creativeEnabled || appEnabled;
  const acceptedCapabilities = expandMcpCapabilities(selectedCapabilities);
  // Discovery is the stable new consent contract. Old token scopes remain
  // internally recognized so a refresh cannot silently lose or gain access.
  const acceptedResourceScopes = [...new Set([...selectedScopes, ...acceptedCapabilities.flatMap(id => scopesForCapabilities([id]))])];
  const imageEnabled = allowImageGeneration === true;
  const creationEndpointEnabled = partnerConfigured || imageEnabled;
  const supportedScopes = [REMOTE_MCP_SCOPE, ...selectedScopes, 'offline_access'];
  const resourcePolicy = target => {
    if (target === expectedResource) return { profile: PLANNING_READONLY_PROFILE, resource: expectedResource, scope: REMOTE_MCP_SCOPE };
    if (partnerConfigured && target === imageResource) return {profile:PARTNER_PROFILE,resource:imageResource,scope:[REMOTE_MCP_SCOPE,...selectedScopes].join(' '),capabilities:selectedCapabilities};
    if (imageEnabled && target === imageResource) return { profile: IMAGE_CREATE_PROFILE, resource: imageResource, scope: `${REMOTE_MCP_SCOPE} ${REMOTE_MCP_IMAGE_SCOPE}` };
    throw new errors.InvalidTarget('Unsupported MCP resource');
  };
  const requestPolicy = (scope, target = expectedResource, { existingToken = false } = {}) => {
    const policy = resourcePolicy(target);
    const allowedCapabilities = existingToken ? acceptedCapabilities : selectedCapabilities;
    const allowedScopes = existingToken ? acceptedResourceScopes : selectedScopes;
    const scopes = scopeList(scope, true, policy.profile === IMAGE_CREATE_PROFILE || policy.profile === PARTNER_PROFILE && allowedCapabilities.includes('image-create'), policy.profile === PARTNER_PROFILE ? allowedScopes : []);
    if (policy.profile === IMAGE_CREATE_PROFILE && !scopes.includes(REMOTE_MCP_IMAGE_SCOPE)) throw new errors.InvalidScope('Image creation requires a separate approval');
    if (!existingToken && creativeEnabled && policy.profile === PARTNER_PROFILE && !scopes.includes(CREATIVE_SCOPE)) throw new errors.InvalidScope('Creative access requires its separate approval');
    if (!existingToken && appEnabled && policy.profile === PARTNER_PROFILE && !scopes.includes(APP_SCOPE)) throw new errors.InvalidScope('Full app access requires its separate approval');
    const capabilities = capabilitiesFromScopes(scopes);
    return { ...policy, ...(policy.profile===PARTNER_PROFILE?{scope:scopes.filter(value=>value!=='offline_access').join(' '),capabilities}:{}), scopes };
  };
  const durable = Boolean(persistence && persistence.enabled !== false);
  const approvalSeconds = (durable ? 30 * 24 : 8) * 60 * 60;
  const createIdentity = async () => {
    const { privateKey } = await promisify(generateKeyPair)('rsa', { modulusLength: 2048 });
    const jwk = privateKey.export({ format: 'jwk' });
    Object.assign(jwk, { kid: randomBytes(16).toString('base64url'), alg: 'RS256', use: 'sig' });
    return { jwk, cookieKeys: [randomBytes(32).toString('base64url')] };
  };
  const store = durable ? await createDurableRemoteOAuthStore({ issuer: issuerUrl.origin, persistence, createIdentity }) : ephemeralAdapter();
  const identity = durable ? store.identity : await createIdentity();
  const waiting = new Map();
  let closed = false, lastDiagnostic = null, lastRegistration = null;
  const policyFailures = new WeakSet();
  const captureFailure = (stage, ctx, error) => {
    if (closed || stage !== 'authorization-policy' && policyFailures.has(ctx)) return;
    const params = stage === 'authorization-policy' ? ctx.query : ctx.oidc?.params ?? ctx.oidc?.body ?? ctx.query;
    const requestedScopes = typeof params?.scope === 'string' ? params.scope.split(/\s+/) : [];
    const resourcePath = params?.resource === expectedResource ? '/mcp' : params?.resource === imageResource ? '/mcp-image' : null;
    // One owner-only, in-memory fact. No request bodies, client IDs, codes,
    // tokens or messages. Only strictly recognized Google callback locations
    // may appear in the optional rejected-registration summary.
    const registration = stage === 'registration_create.error' ? registrationDiagnostic(ctx.oidc?.body) : undefined;
    lastDiagnostic = { stage, errorCode: DIAGNOSTIC_ERRORS.has(error?.error) ? error.error : 'unclassified',
      scopes: [...SCOPES].filter(scope => requestedScopes.includes(scope)), resourcePath,
      ...(registration ? { registration } : {}), at: new Date().toISOString() };
  };

  // Enabling a capability lets a known MCP client REQUEST it again. It
  // never changes that client's stored grant or any issued token. The new
  // request still reaches the local, exact-scope consent screen before issue.
  class CapabilityAdapter extends store.Adapter {
    constructor(model) { super(model); this.modelName=model; }
    async upsert(id, payload, expiresIn) {
      // oidc-provider owns Grant serialization and discards unknown model
      // fields. Keep our bounded approval provenance in the existing encrypted
      // adapter record across later provider writes without changing its TTL.
      const previous = this.modelName === 'Grant' ? await super.find(id) : undefined;
      return super.upsert(id, this.modelName === 'Grant' && previous?.awiwApproval
        ? { ...payload, awiwApproval: previous.awiwApproval } : payload, expiresIn);
    }
    async find(id) { const value=await super.find(id); return value && this.modelName==='Client' && partnerConfigured
      ? {...value,scope:[...new Set([...(value.scope||'').split(' ').filter(Boolean),...supportedScopes])].join(' ')} : value; }
  }
  const provider = new Provider(issuerUrl.origin, {
    adapter: CapabilityAdapter,
    clients: [],
    jwks: { keys: [identity.jwk] },
    cookies: { keys: identity.cookieKeys, long: { secure: true, httpOnly: true, sameSite: 'lax' }, short: { secure: true, httpOnly: true, sameSite: 'lax' } },
    // A DCR client that omits scope receives the current requestable catalog,
    // not an issued grant. Explicit narrower registration scopes are preserved;
    // resource matching and separate owner consent still govern every token.
    clientDefaults: { grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], token_endpoint_auth_method: 'none', scope: supportedScopes.join(' ') },
    scopes: [REMOTE_MCP_SCOPE, ...acceptedResourceScopes, 'offline_access'],
    responseTypes: ['code'],
    clientAuthMethods: ['none', 'client_secret_basic', 'client_secret_post'],
    pkce: { required: () => true },
    clockTolerance: 0,
    ttl: {
      AccessToken: 600, AuthorizationCode: 60, Interaction: INTERACTION_SECONDS,
      Session: 8 * 60 * 60, Grant: approvalSeconds,
      RefreshToken: ctx => {
        const prior = ctx?.oidc?.entities.RotatedRefreshToken;
        // A saved approval lasts while it is used and ends after 30 days without
        // use (the grant is extended below). One that is not saved on this PC
        // still ends 8 hours after it was given (iiat: the first issue time).
        if (durable || !prior) return approvalSeconds;
        const absolute = prior.iiat ? prior.iiat + approvalSeconds - Math.floor(Date.now() / 1000) : approvalSeconds;
        return Math.max(1, Math.min(approvalSeconds, absolute, prior.remainingTTL));
      },
    },
    issueRefreshToken: (_ctx, client) => client.grantTypeAllowed('refresh_token'),
    rotateRefreshToken: () => true,
    expiresWithSession: () => false,
    features: {
      devInteractions: { enabled: false },
      registration: { enabled: true, issueRegistrationAccessToken: false },
      registrationManagement: { enabled: false },
      revocation: { enabled: true, allowedPolicy: (_ctx, client, token) => token.clientId === client.clientId },
      introspection: { enabled: false },
      userinfo: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => expectedResource,
        useGrantedResource: () => true,
        getResourceServerInfo: (_ctx, target) => {
          const policy = resourcePolicy(target);
          return { scope: policy.profile === PARTNER_PROFILE ? [REMOTE_MCP_SCOPE, ...acceptedResourceScopes].join(' ') : policy.scope,
            audience: policy.resource, accessTokenFormat: 'opaque', accessTokenTTL: 600 };
        },
      },
    },
    routes: { authorization: '/oauth/authorize', token: '/oauth/token', registration: '/oauth/register', revocation: '/oauth/revoke', jwks: '/oauth/jwks' },
    findAccount: (_ctx, id) => id === 'local-owner' ? { accountId: id, claims: () => ({ sub: id }) } : undefined,
    interactions: { url: (_ctx, interaction) => `/interaction/${interaction.uid}` },
    extraClientMetadata: {
      properties: ['awiw_readonly_policy', 'request_uris'],
      validator(_ctx, _key, _value, metadata) {
        for (const property of ['request_uris', 'jwks_uri', 'sector_identifier_uri', 'jwks', 'initiate_login_uri']) {
          if (metadata[property] !== undefined) throw new errors.InvalidClientMetadata('Remote metadata retrieval is not supported');
        }
        const callbacks = metadata.redirect_uris;
        const families = Array.isArray(callbacks) && callbacks.length <= MAX_CALLBACKS ? callbacks.map(callbackFamily) : [];
        if (!families.length || families.some(family => !family) || new Set(families).size !== 1) throw new errors.InvalidClientMetadata('Use supported callbacks from one MCP client provider');
        if (metadata.response_types?.some(type => type !== 'code') || metadata.grant_types?.some(type => !['authorization_code', 'refresh_token'].includes(type))) throw new errors.InvalidClientMetadata('Only authorization code and refresh grants are supported');
        // oidc-provider calls this without a request context while restoring a
        // registered Client. Keep its historic requestable scopes for refresh
        // compatibility; DCR requests still accept only the advertised policy.
        const restoredClient = !_ctx && partnerConfigured;
        if (metadata.scope !== undefined) scopeList(metadata.scope, true,
          restoredClient ? acceptedCapabilities.includes('image-create') : !broadEnabled && (imageEnabled || partnerConfigured && selectedCapabilities.includes('image-create')),
          partnerConfigured ? restoredClient ? acceptedResourceScopes : selectedScopes : []);
        if (metadata.client_name !== undefined && (typeof metadata.client_name !== 'string' || metadata.client_name.length > 120)) throw new errors.InvalidClientMetadata('Client name is too long');
        if (!['none', 'client_secret_basic', 'client_secret_post'].includes(metadata.token_endpoint_auth_method)) throw new errors.InvalidClientMetadata('Unsupported client authentication');
        metadata.application_type = 'web';
        metadata.subject_type = 'public';
        metadata.awiw_readonly_policy = !metadata.scope?.split(' ').some(scope => [REMOTE_MCP_IMAGE_SCOPE, CREATIVE_SCOPE, APP_SCOPE].includes(scope));
      },
    },
    renderError(ctx, out) { ctx.status = ctx.status >= 400 ? ctx.status : 400; ctx.type = 'application/json'; ctx.body = { error: out.error || 'invalid_request', error_description: 'The connection request could not be completed.' }; },
  });
  provider.proxy = true;
  provider.on('server_error', () => {});
  provider.on('error', () => {});
  for (const stage of ['registration_create.error', 'authorization.error', 'grant.error']) {
    provider.on(stage, (ctx, error) => captureFailure(stage, ctx, error));
  }
  provider.on('registration_create.success', (ctx, client) => {
    // Successful DCR scope provenance, local owner only. The original body and
    // returned registration can contain credentials, so retain known enums only.
    const body = ctx.oidc?.body, callbacks = client?.redirectUris;
    const family = Array.isArray(callbacks) && callbacks.length ? callbackFamily(callbacks[0]) : undefined;
    const knownScopes = value => typeof value === 'string' ? [...SCOPES].filter(scope => value.split(/\s+/).includes(scope)) : [];
    lastRegistration = { provider: family === 'google' ? 'gemini' : ['grok', 'claude'].includes(family) ? family : 'other',
      scopeProvided: Boolean(body && Object.hasOwn(body, 'scope')), requestedScopes: knownScopes(body?.scope),
      registeredScopes: knownScopes(client?.scope), returnedScopes: knownScopes(ctx.body?.scope), at: new Date().toISOString() };
  });
  // Validate the supported authorization policy before the provider performs the
  // standards-owned parameter/redirect/PKCE checks. Unknown scopes are not ignored.
  provider.use(async (ctx, next) => {
    if (ctx.path === '/oauth/authorize' && ctx.method === 'GET') {
      try { requestPolicy(ctx.query.scope, ctx.query.resource); }
      catch (error) { policyFailures.add(ctx); captureFailure('authorization-policy', ctx, error); throw error; }
    }
    await next();
    const used = durable && ctx.path === '/oauth/token' && ctx.status === 200 && ctx.oidc?.entities.RotatedRefreshToken && ctx.oidc.entities.Grant;
    if (used) { used.exp = Math.floor(Date.now() / 1000) + approvalSeconds; await used.save(approvalSeconds); }
    // oidc-provider must retain the legacy scopes for old refresh grants, but
    // they are not advertised as additional choices for new connections.
    if (broadEnabled && ['/.well-known/openid-configuration', '/.well-known/oauth-authorization-server'].includes(ctx.path)
      && ctx.body && ctx.status === 200) ctx.body.scopes_supported = [...supportedScopes];
  });
  const callback = provider.callback();
  const pruneWaiting = () => { for (const [id, item] of waiting) if (item.expiresAt <= Date.now()) waiting.delete(id); };
  function approvalCounts(options) {
    const byProvider = { claude: 0, grok: 0, gemini: 0, other: 0 };
    if (!closed) for (const name of Object.keys(byProvider)) byProvider[name] = store.approvedCount({ ...options, clientFilter: client => {
      const callbacks = Array.isArray(client.redirect_uris) ? client.redirect_uris : [];
      const family = callbacks.length && callbacks.every(uri => callbackFamily(uri) === callbackFamily(callbacks[0]))
        ? callbackFamily(callbacks[0]) : undefined;
      const providerName = family === 'google' ? 'gemini' : ['claude', 'grok'].includes(family) ? family : 'other';
      return providerName === name;
    } });
    const pendingByProvider = { claude: 0, grok: 0, gemini: 0, other: 0 };
    pruneWaiting();
    if (!closed) for (const item of waiting.values()) {
      const scopes = new Set(item.scope.split(' '));
      if (item.decision || item.resource !== options.resource || !options.scopes.every(scope => scopes.has(scope))) continue;
      const family = callbackFamily(item.redirectUri);
      const name = family === 'google' ? 'gemini' : ['claude', 'grok'].includes(family) ? family : 'other';
      pendingByProvider[name]++;
    }
    return { total: Object.values(byProvider).reduce((sum, count) => sum + count, 0), byProvider, pendingByProvider };
  }
  async function authorizeBearer(token, target = expectedResource) {
    if (closed || typeof token !== 'string' || token.length < 24 || token.length > 4096) return null;
    try {
      let policy = resourcePolicy(target);
      const access = await provider.AccessToken.find(token);
      if (policy.profile === PARTNER_PROFILE && access) policy = requestPolicy([...access.scopes].join(' '), target, { existingToken: true });
      const required = policy.scope.split(' ');
      if (!access || access.accountId !== 'local-owner' || access.aud !== policy.resource
        || required.some(scope => !access.scopes.has(scope)) || [...access.scopes].some(scope => !required.includes(scope))) return null;
      const grant = access.grantId && await provider.Grant.find(access.grantId);
      const granted = new Set(grant?.getResourceScope(policy.resource).split(' '));
      if (closed || !grant || grant.accountId !== 'local-owner' || grant.clientId !== access.clientId || required.some(scope => !granted.has(scope))) return null;
      // Tool presentation is selected from this authenticated client's stored
      // callbacks, never a caller-supplied name, header or scope. Reuse the
      // existing full-App gateway for Claude, Gemini and Grok while keeping other
      // clients and all existing grants unchanged.
      const client = await provider.Client.find(access.clientId);
      const callbacks = Array.isArray(client?.redirectUris) ? client.redirectUris : [];
      const family = callbacks.length && callbacks.every(uri => callbackFamily(uri) === callbackFamily(callbacks[0]))
        ? callbackFamily(callbacks[0]) : undefined;
      const clientProvider = family === 'google' ? 'gemini' : ['claude', 'grok'].includes(family) ? family : 'other';
      const storedGrant = await new store.Adapter('Grant').find(access.grantId);
      const approval = storedGrant?.awiwApproval;
      const registeredRedirectOrigins = [...new Set(callbacks.map(uri => new URL(uri).origin))];
      const exactApproval = approval && Number.isFinite(Date.parse(approval.approvedAt))
        && registeredRedirectOrigins.includes(approval.redirectOrigin);
      const actor = sanitizeMcpActor({ version: 1, kind: 'oauth', provider: clientProvider,
        clientId: access.clientId, grantId: access.grantId, grantIssuedAt: new Date(grant.iat * 1000).toISOString(),
        approvalMetadata: exactApproval ? 'recorded' : 'legacy',
        ...(exactApproval ? { approvedAt: approval.approvedAt, redirectOrigin: approval.redirectOrigin } : {}),
        registeredRedirectOrigins, clientNameSelfReported: client?.clientName });
      return { ...policy, clientProvider, ...(actor ? { actor } : {}) };
    } catch { return null; }
  }

  async function interaction(req, res, id) {
    if (req.method !== 'GET') { reply(res, 405, { error: 'method_not_allowed' }); return; }
    let details;
    try { details = await provider.interactionDetails(req, res); } catch { reply(res, 400, { error: 'invalid_request', error_description: 'This approval request expired or belongs to another browser.' }); return; }
    if (details.uid !== id) { reply(res, 400, { error: 'invalid_request' }); return; }
    pruneWaiting();
    let item = waiting.get(id);
    const client = await provider.Client.find(details.params.client_id);
    const policy = requestPolicy(details.params.scope, details.params.resource);
    const { scopes } = policy;
    if (!item) {
      if (waiting.size >= MAX_PENDING) { reply(res, 429, { error: 'temporarily_unavailable' }); return; }
      item = { id, clientId: details.params.client_id, clientName: client?.clientName || 'MCP client', redirectUri: details.params.redirect_uri, resource: policy.resource, scope: scopes.join(' '), expiresAt: Math.min(Date.now() + INTERACTION_SECONDS * 1000, (details.exp || Infinity) * 1000), decision: null };
      waiting.set(id, item);
    }
    if (item.decision === 'deny') {
      waiting.delete(id);
      await provider.interactionFinished(req, res, { error: 'access_denied', error_description: 'The local owner denied this connection.' }, { mergeWithLastSubmission: false });
      return;
    }
    if (item.decision === 'approve') {
      const grant = new provider.Grant({ accountId: 'local-owner', clientId: item.clientId });
      grant.addResourceScope(policy.resource, policy.scope);
      grant.addOIDCScope(scopes.join(' '));
      const grantId = await grant.save();
      // The selected redirect was already validated by oidc-provider. Persist
      // only its origin and the owner's actual decision time, never code/token.
      const grantAdapter = new store.Adapter('Grant');
      const savedGrant = await grantAdapter.find(grantId);
      await grantAdapter.upsert(grantId, { ...savedGrant, awiwApproval: {
        approvedAt: item.approvedAt, redirectOrigin: new URL(item.redirectUri).origin,
      } }, grant.remainingTTL);
      await provider.interactionFinished(req, res, { login: { accountId: 'local-owner', remember: false }, consent: { grantId } }, { mergeWithLastSubmission: false });
      waiting.delete(id);
      return;
    }
    const ownerSettings = `${ownerUrl.origin}/#settings/ai-connections`;
    const imageRequest = policy.profile === IMAGE_CREATE_PROFILE;
    const partnerRequest = policy.profile === PARTNER_PROFILE;
    const appRequest = partnerRequest && policy.capabilities.includes(APP_CAPABILITY);
    const permission = partnerRequest ? 'requests these selected AWIW capabilities: ' + policy.capabilities.map(id=>MCP_CAPABILITIES.find(item=>item.id===id).label).join(', ') + '. New permissions require this separate approval; existing tokens stay limited to their previous scopes.' : imageRequest ? 'requests the seven planning tools plus image recipe lookup, one-image generation, its job status, and saving that result to Assets.' : "requests read-only access to AWIW's seven planning tools.";
    const limits = appRequest ? 'All implemented AWIW features and future application tools are included. Deletion, installation, downloads and external uploads require a separate approval for the exact operation in your chat service under its Ask/Always allow policy; no second local AWIW click is needed. Existing narrower approvals are preserved; experimental Director work remains on hold.'
      : partnerRequest ? 'Only the displayed capabilities are included. Director, deletion, installation and external publishing are not provided.' : imageRequest ? 'Only image generation and saving its result are allowed. Downloads, deletion, settings changes, and Director are not provided.' : 'Generation, downloads, asset changes, and settings changes are not provided.';
    const page = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="3"><title>Approve AWIW connection</title><style>body{font:16px/1.6 system-ui;background:#17191d;color:#eee;margin:0;display:grid;min-height:100vh;place-items:center}main{width:min(520px,calc(100% - 48px));padding:28px;border:1px solid #414650;border-radius:12px}h1{font-size:24px}a{color:#9ac9ff}code{overflow-wrap:anywhere}small{color:#aab3bf}</style><main><h1>Approve this connection in AWIW</h1><p><strong>${html(item.clientName)}</strong> ${permission}</p><p>Resource: <code>${html(item.resource)}</code></p><p>Return address: <code>${html(item.redirectUri)}</code></p><p>Open <a href="${html(ownerSettings)}" target="_blank" rel="noopener noreferrer">AWIW on this PC</a> and approve the matching ${html(item.clientName)} request under External AI connections. This page will continue automatically.</p><small>${limits} If you did not start this connection, deny it in AWIW.</small></main></html>`;
    res.setHeader('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    reply(res, 200, page, 'text/html; charset=utf-8');
  }

  return {
    async handle(req, res) {
      const path = new URL(req.url, issuerUrl).pathname;
      const match = /^\/interaction\/([A-Za-z0-9_-]{8,200})$/.exec(path);
      const imageMetadata = path === '/.well-known/oauth-protected-resource/mcp-image';
      const protectedMetadata = path === '/.well-known/oauth-protected-resource/mcp' || path === '/.well-known/oauth-protected-resource' || imageMetadata && creationEndpointEnabled;
      const providerPath = PUBLIC_PATHS.has(path) || /^\/oauth\/authorize\/[A-Za-z0-9_-]{8,200}$/.test(path);
      if (!match && !protectedMetadata && !providerPath) return false;
      if (closed) { reply(res, 503, { error: 'temporarily_unavailable' }); return true; }
      if (path === '/oauth/authorize' && req.method !== 'GET') { reply(res, 405, { error: 'method_not_allowed' }); return true; }
      req.headers['x-forwarded-proto'] = 'https';
      req.headers['x-forwarded-host'] = issuerUrl.host;
      req.headers['x-forwarded-port'] = '443';
      if (protectedMetadata) {
        if (req.method !== 'GET' && req.method !== 'OPTIONS') { reply(res, 405, { error: 'method_not_allowed' }); return true; }
        res.setHeader('access-control-allow-origin', '*');
        res.setHeader('access-control-allow-methods', 'GET, OPTIONS');
        const policy = resourcePolicy(imageMetadata ? imageResource : expectedResource);
        reply(res, req.method === 'OPTIONS' ? 204 : 200, req.method === 'OPTIONS' ? undefined : { resource: policy.resource, authorization_servers: [issuerUrl.origin], scopes_supported: [...policy.scope.split(' '), 'offline_access'], bearer_methods_supported: ['header'], resource_name: imageMetadata && partnerConfigured ? 'AWIW selected Partner tools' : imageMetadata ? 'AWIW image generation and saving' : 'AWIW read-only planning tools' });
        return true;
      }
      try {
        if (match) await interaction(req, res, match[1]);
        else await callback(req, res);
      } catch { if (!res.headersSent) reply(res, 400, { error: 'invalid_request', error_description: 'The connection request could not be completed.' }); else if (!res.writableEnded) res.end(); }
      return true;
    },
    authorizeBearer,
    diagnostic() { return closed || !lastDiagnostic ? null : structuredClone(lastDiagnostic); },
    registrationDiagnostic() { return closed || !lastRegistration ? null : structuredClone(lastRegistration); },
    async validateBearer(token) { return Boolean(await authorizeBearer(token, expectedResource)); },
    pending() { pruneWaiting(); return [...waiting.values()].filter(item => !item.decision).map(({ clientId, decision, ...item }) => ({ ...item, redirectOrigin: new URL(item.redirectUri).origin })); },
    approve(id) { pruneWaiting(); const item = waiting.get(id); if (closed || !item || item.decision) return false; item.decision = 'approve'; item.approvedAt = new Date().toISOString(); return true; },
    deny(id) { pruneWaiting(); const item = waiting.get(id); if (closed || !item || item.decision) return false; item.decision = 'deny'; return true; },
    approvedCount() { return closed ? 0 : store.approvedCount(); },
    imageApprovedCount() { return closed || !imageEnabled ? 0 : store.approvedCount({ resource: imageResource, scope: REMOTE_MCP_IMAGE_SCOPE }); },
    partnerApprovedCount() { return closed || !partnerConfigured ? 0 : store.approvedCount({resource:imageResource,scopes:[REMOTE_MCP_SCOPE,...selectedScopes]}); },
    approvalStatus() {
      // Counts describe existing current-resource grants, not successful calls
      // or a client's self-reported name. No client IDs or tokens leave here.
      const enabled = creationEndpointEnabled;
      return {
        planning: approvalCounts({ resource: expectedResource, scopes: [REMOTE_MCP_SCOPE] }),
        app: { enabled, profile: partnerConfigured ? PARTNER_PROFILE : imageEnabled ? IMAGE_CREATE_PROFILE : null,
          ...(enabled ? approvalCounts({ resource: imageResource, scopes: partnerConfigured
            ? [REMOTE_MCP_SCOPE, ...selectedScopes] : [REMOTE_MCP_SCOPE, REMOTE_MCP_IMAGE_SCOPE] })
            : { total: 0, byProvider: { claude: 0, grok: 0, gemini: 0, other: 0 }, pendingByProvider: { claude: 0, grok: 0, gemini: 0, other: 0 } }) },
      };
    },
    async revokeAll() { waiting.clear(); await store.revokeAll(); },
    close() { closed = true; lastDiagnostic = null; lastRegistration = null; waiting.clear(); return store.close(); },
  };
}
