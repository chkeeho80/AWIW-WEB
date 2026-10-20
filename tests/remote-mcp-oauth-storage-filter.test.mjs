import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp } from 'node:fs/promises';
import { join } from 'node:path';
import { createDurableRemoteOAuthStore, forgetRemoteMcpOAuthPersistence } from '../backend/remote-mcp-oauth-storage.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const ISSUER = 'https://storage-filter.example';
const READ_RESOURCE = `${ISSUER}/mcp`;
const IMAGE_RESOURCE = `${ISSUER}/mcp-image`;
const READ_SCOPE = 'awiw:planning:read';
const IMAGE_SCOPE = 'awiw:image:create';
const BOTH = `${READ_SCOPE} ${IMAGE_SCOPE}`;
const createIdentity = async () => ({ jwk: { kty: 'RSA', d: 'synthetic-test-only' }, cookieKeys: ['synthetic-cookie-key-longer-than-thirty-two-characters'] });

async function fixture(t) {
  const parent = await ensureDevelopmentDirectory(undefined, 'claude-mcp-image-2026-10-19', 'fixtures', 'storage-filter');
  const directory = await mkdtemp(join(parent, 'oauth-'));
  const persistence = {
    directory, platform: 'win32',
    protect: async value => Buffer.from(`test-only:${value}`).toString('base64'),
    unprotect: async value => {
      const decoded = Buffer.from(value, 'base64').toString();
      assert.ok(decoded.startsWith('test-only:'));
      return decoded.slice(10);
    },
  };
  const stores = [];
  const open = async () => {
    const store = await createDurableRemoteOAuthStore({ issuer: ISSUER, persistence, createIdentity });
    stores.push(store);
    return store;
  };
  t.after(async () => {
    for (const store of stores) await store.close();
    await forgetRemoteMcpOAuthPersistence({ directory, issuer: ISSUER });
  });
  return { open };
}

test('durable approval filter counts distinct local-owner grants for an exact resource and effective scope', async t => {
  const f = await fixture(t), store = await f.open();
  const grant = new store.Adapter('Grant');
  const put = (id, clientId, resources, extra = {}) => grant.upsert(id, { accountId: 'local-owner', clientId, resources, ...extra }, 600);
  await put('read', 'read-client', { [READ_RESOURCE]: READ_SCOPE });
  await put('image', 'image-client', { [IMAGE_RESOURCE]: BOTH });
  await put('same-client-second-grant', 'image-client', { [IMAGE_RESOURCE]: BOTH });
  await put('partial-rejection', 'partial-client', { [IMAGE_RESOURCE]: BOTH }, { rejected: { resources: { [IMAGE_RESOURCE]: IMAGE_SCOPE } } });
  await put('other-resource', 'other-resource-client', { [`${IMAGE_RESOURCE}/other`]: BOTH });
  await put('other-owner', 'other-owner-client', { [IMAGE_RESOURCE]: BOTH }, { accountId: 'another-owner' });
  await new store.Adapter('AccessToken').upsert('token-is-not-approval', { accountId: 'local-owner', clientId: 'token-only-client', resources: { [IMAGE_RESOURCE]: BOTH } }, 600);
  assert.equal(store.approvedCount(), 4, 'default count retains distinct valid local-owner grant clients');
  assert.equal(store.approvedCount({ resource: READ_RESOURCE, scope: READ_SCOPE }), 1);
  assert.equal(store.approvedCount({ resource: IMAGE_RESOURCE, scope: IMAGE_SCOPE }), 1, 'duplicate grants, rejected scope, foreign resource and token rows cannot add image approvals');
  assert.equal(store.approvedCount({ resource: IMAGE_RESOURCE, scope: READ_SCOPE }), 2, 'rejecting image creation does not reject retained planning access');
  assert.equal(store.approvedCount({ resource: `${IMAGE_RESOURCE}/unknown`, scope: IMAGE_SCOPE }), 0);
  assert.equal(store.approvedCount({ resource: IMAGE_RESOURCE, scope: 'awiw:image' }), 0, 'scope matching must be exact');
});

test('resource approval counts exclude fully rejected grants and retain the same effective scopes after restore', async t => {
  const f = await fixture(t), first = await f.open();
  const grant = new first.Adapter('Grant');
  await grant.upsert('all-rejected', { accountId: 'local-owner', clientId: 'all-rejected-client', resources: { [IMAGE_RESOURCE]: BOTH }, rejected: { resources: { [IMAGE_RESOURCE]: BOTH } } }, 600);
  await grant.upsert('image-rejected', { accountId: 'local-owner', clientId: 'read-only-after-rejection', resources: { [IMAGE_RESOURCE]: BOTH }, rejected: { resources: { [IMAGE_RESOURCE]: IMAGE_SCOPE } } }, 600);
  await grant.upsert('rejected-elsewhere', { accountId: 'local-owner', clientId: 'image-client', resources: { [IMAGE_RESOURCE]: BOTH }, rejected: { resources: { [READ_RESOURCE]: IMAGE_SCOPE } } }, 600);
  function check(store) {
    assert.equal(store.approvedCount({ resource: IMAGE_RESOURCE }), 2, 'a resource with no effective scopes must not count as usable approval');
    assert.equal(store.approvedCount({ resource: IMAGE_RESOURCE, scope: IMAGE_SCOPE }), 1);
    assert.equal(store.approvedCount({ resource: IMAGE_RESOURCE, scope: READ_SCOPE }), 2);
  }
  check(first);
  await first.close();
  assert.equal(first.approvedCount({ resource: IMAGE_RESOURCE }), 0);
  const second = await f.open();
  check(second);
});

test('expiry and grant revocation remove filtered counts without disturbing unrelated read approval', async t => {
  const f = await fixture(t), store = await f.open();
  const grant = new store.Adapter('Grant');
  await grant.upsert('image', { accountId: 'local-owner', clientId: 'image-client', resources: { [IMAGE_RESOURCE]: BOTH } }, 600);
  await grant.upsert('read', { accountId: 'local-owner', clientId: 'read-client', resources: { [READ_RESOURCE]: READ_SCOPE } }, 600);
  await grant.upsert('expired', { accountId: 'local-owner', clientId: 'expired-image-client', resources: { [IMAGE_RESOURCE]: BOTH } }, 0);
  assert.equal(store.approvedCount({ resource: IMAGE_RESOURCE, scope: IMAGE_SCOPE }), 1);
  await grant.destroy('image');
  assert.equal(store.approvedCount({ resource: IMAGE_RESOURCE, scope: IMAGE_SCOPE }), 0);
  assert.equal(store.approvedCount({ resource: READ_RESOURCE, scope: READ_SCOPE }), 1);
  await store.revokeAll();
  assert.equal(store.approvedCount(), 0);
});
