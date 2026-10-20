import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createTunnelAuthChecker } from '../backend/mcp-tunnel-auth.mjs';

const now = Date.parse('2026-10-20T12:30:00.000Z'), checkedAt = new Date(now).toISOString();
const input = () => ({ healthUrl: 'http://127.0.0.1:47531' });
const unavailable = { ok: false, code: 'mcp_control_plane_unavailable', checkedAt };
const snapshot = () => ({ schema_version: 1, live: true, ready: true, snapshot_at: checkedAt,
  components: { 'control-plane': { status: 'ok', state: 'polling', observed_at: checkedAt, limited: false,
    details: { last_attempt: checkedAt, last_success: new Date(now - 30_000).toISOString(), consecutive_failures: 0,
      current_poll_age_seconds: 23.95, configured_wait_seconds: 30, effective_wait_seconds: 30, deadline_seconds: 35 } } } });
function fixture(options = {}) {
  const calls = [];
  const requestImpl = (url, requestOptions, callback) => {
    const req = new EventEmitter(); req.destroys = 0; req.end = () => {}; req.destroy = () => { req.destroys++; };
    calls.push({ url, options: requestOptions, req, respond(status = 200, headers = {}) {
      const res = new PassThrough(); res.statusCode = status; res.headers = headers; callback(res); return res;
    } }); return req;
  };
  return { calls, check: createTunnelAuthChecker({ requestImpl, clock: () => now, ...options }) };
}
async function resultFor(value, { status = 200, headers = {} } = {}) {
  const f = fixture(), pending = f.check(input()), response = f.calls[0].respond(status, headers);
  if (!response.destroyed) response.end(typeof value === 'string' ? value : JSON.stringify(value));
  return pending;
}

test('requests only exact owned-loopback detailed health and returns sanitized fresh polling evidence', async () => {
  const f = fixture(), pending = f.check(input()), call = f.calls[0];
  assert.equal(call.url.href, 'http://127.0.0.1:47531/health?details=true');
  assert.deepEqual(call.options, { method: 'GET', agent: false, hostname: '127.0.0.1' });
  const body = snapshot(); body.private_key = 'synthetic-secret'; body.components['control-plane'].details.private_url = 'https://private.invalid/?key=synthetic-secret';
  call.respond().end(JSON.stringify(body));
  assert.deepEqual(await pending, { ok: true, lastSuccessAt: '2026-10-20T12:29:30.000Z', checkedAt });
});

test('rejects remote, DNS, credentials, alternate paths, ports and arbitrary fields before requesting', async () => {
  const f = fixture();
  for (const healthUrl of ['https://127.0.0.1:443', 'http://localhost:47531', 'http://127.0.0.2:47531', 'http://[::1]:47531',
    'http://127.0.0.1', 'http://127.0.0.1:0', 'http://127.0.0.1:65536', 'http://127.0.0.1:47531/health',
    'http://127.0.0.1:47531?details=true', 'http://127.0.0.1:47531/#private', 'http://key@127.0.0.1:47531', 'http://2130706433:47531']) {
    await assert.rejects(f.check({ healthUrl }), TypeError);
  }
  await assert.rejects(f.check({ ...input(), env: { CONTROL_PLANE_API_KEY: 'must-not-read' } }), TypeError);
  const accessor = {}; Object.defineProperty(accessor, 'healthUrl', { get() { throw new Error('Must not evaluate.'); } });
  await assert.rejects(f.check(accessor), TypeError); assert.equal(f.calls.length, 0);
  assert.throws(() => createTunnelAuthChecker({ timeoutMs: 0 }), TypeError);
  assert.throws(() => createTunnelAuthChecker({ maxOutputBytes: 300_000 }), TypeError);
});

test('local ready/startup success is insufficient without supported actual control-plane polling', async () => {
  for (const change of [body => { body.schema_version = 2; }, body => { body.live = false; }, body => { body.ready = false; },
    body => { delete body.components; }, body => { body.components['control-plane'].state = 'starting'; },
    body => { body.components['control-plane'].status = 'error'; }, body => { body.components['control-plane'].limited = true; },
    body => { body.components['control-plane'].details.consecutive_failures = 1; },
    body => { delete body.components['control-plane'].details.last_success; }]) {
    const body = snapshot(); change(body); assert.deepEqual(await resultFor(body), unavailable);
  }
  for (const raw of ['ok', '{malformed', 'null', '[]', '{"ready":true}']) assert.deepEqual(await resultFor(raw), unavailable);
});

test('requires fresh snapshot and successful poll, bounded deadline and no far-future timestamps', async () => {
  for (const change of [body => { body.snapshot_at = new Date(now - 71_000).toISOString(); },
    body => { body.components['control-plane'].details.last_success = new Date(now - 71_000).toISOString(); },
    body => { body.snapshot_at = new Date(now + 6000).toISOString(); },
    body => { body.components['control-plane'].details.last_success = new Date(now + 6000).toISOString(); },
    body => { body.components['control-plane'].details.last_success = 'not-a-date'; },
    body => { body.components['control-plane'].details.deadline_seconds = 0; },
    body => { body.components['control-plane'].details.deadline_seconds = 301; },
    body => { body.components['control-plane'].details.deadline_seconds = '35'; }]) {
    const body = snapshot(); change(body); assert.deepEqual(await resultFor(body), unavailable);
  }
  const bounded = snapshot(); bounded.components['control-plane'].details.deadline_seconds = 300;
  bounded.components['control-plane'].details.last_success = new Date(now - 301_000).toISOString();
  assert.deepEqual(await resultFor(bounded), unavailable);
  const minimum = snapshot(); minimum.components['control-plane'].details.deadline_seconds = 1;
  minimum.components['control-plane'].details.last_success = new Date(now - 59_000).toISOString();
  assert.equal((await resultFor(minimum)).ok, true);
});

test('classifies only explicit upstream status or known codes, with no raw errors or expiry claim', async () => {
  for (const [value, expected] of [[{ http_status: 401 }, { code: 'mcp_key_rejected', httpStatus: 401 }],
    [{ error: { code: 'invalid_api_key' } }, { code: 'mcp_key_rejected', httpStatus: 401 }],
    [{ error: { status_code: 403 } }, { code: 'mcp_access_denied', httpStatus: 403 }],
    [{ error: { error_code: 'permission_denied' } }, { code: 'mcp_access_denied', httpStatus: 403 }],
    [{ error: { status: 503 } }, { code: 'mcp_control_plane_unavailable', httpStatus: 503 }]]) {
    const body = snapshot(); Object.assign(body.components['control-plane'], value);
    body.components['control-plane'].details.private_key = 'synthetic-secret';
    assert.deepEqual(await resultFor(body), { ok: false, ...expected, checkedAt });
  }
  const injected = snapshot(); injected.components['control-plane'].details.message = 'HTTP 401 expired key synthetic-secret';
  assert.equal((await resultFor(injected)).ok, true, 'Unstructured text does not override actual polling evidence.');
  injected.components['control-plane'].status = 'error';
  assert.deepEqual(await resultFor(injected), unavailable);
});

test('does not follow redirects or confuse local endpoint failures with runtime-key rejection', async () => {
  for (const status of [302, 401, 403, 503]) {
    const f = fixture(), pending = f.check(input()); f.calls[0].respond(status, { location: 'https://private.invalid/?key=secret' });
    assert.deepEqual(await pending, { ...unavailable, httpStatus: status }); assert.equal(f.calls.length, 1);
    assert.ok(f.calls[0].req.destroys > 0);
  }
});

test('bounds declared and streaming bodies and sanitizes request/response errors', async () => {
  for (const headers of [{ 'content-length': '65537' }, { 'content-length': 'invalid' }]) {
    assert.deepEqual(await resultFor(snapshot(), { headers }), unavailable);
  }
  const f = fixture({ maxOutputBytes: 32 }), pending = f.check(input()), response = f.calls[0].respond();
  response.write('a'.repeat(20)); response.write('b'.repeat(13)); assert.deepEqual(await pending, unavailable); assert.equal(response.destroyed, true);
  const broken = fixture(), failure = broken.check(input()); broken.calls[0].req.emit('error', new Error('synthetic-secret'));
  assert.deepEqual(await failure, unavailable);
  const aborted = fixture(), abortedResult = aborted.check(input()), res = aborted.calls[0].respond(); res.emit('aborted');
  assert.deepEqual(await abortedResult, unavailable);
});

test('overall timeout and cancellation destroy only the owned request and ignore late data', async () => {
  const f = fixture({ timeoutMs: 10 }), pending = f.check(input()), response = f.calls[0].respond(); response.write('{');
  assert.deepEqual(await pending, { ok: false, code: 'mcp_control_plane_timeout', checkedAt }); assert.equal(response.destroyed, true);
  const controlled = fixture(), controller = new AbortController(), result = controlled.check({ ...input(), signal: controller.signal });
  controller.abort(new Error('synthetic-secret')); assert.deepEqual(await result, unavailable); assert.equal(controlled.calls[0].req.destroys, 1);
  const count = controlled.calls.length;
  assert.deepEqual(await controlled.check({ ...input(), signal: controller.signal }), unavailable); assert.equal(controlled.calls.length, count);
});
