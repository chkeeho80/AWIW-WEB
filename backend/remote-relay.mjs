import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { createServer, connect } from 'node:net';
import { tailscaleHostname, tailscaleLaunchCommand } from './tailscale-funnel.mjs';

// The Tailscale Funnel process and a fixed loopback forwarder live in the
// launcher (supervisor), not in the app worker. An app restart then no longer
// tears the public address down: connections that arrive while the worker is
// away are held (unread) and forwarded once the new worker's MCP listener is
// known. Nothing is sent upstream before a connection to the listener exists,
// so a held request runs exactly once. Authentication and Host checks stay in
// the worker; this forwarder only moves bytes between two loopback sockets.

const OUTPUT_LIMIT = 8192;
const RELAY = 'awiw:relay', REPLY = 'awiw:relay-reply', EVENT = 'awiw:relay-event';
const validPort = port => Number.isSafeInteger(port) && port >= 1024 && port <= 65535;
const timeoutBody = JSON.stringify({ error: { code: 'app_restart_timeout', message: 'AWIW did not come back in time after a restart. Retry shortly.' } });

export function createRemoteRelayHost({ spawnImpl = spawn, programFiles, holdMs = 25000, retryMs = 250,
  releaseGraceMs = 60000, maxHeld = 64, killTimeoutMs = 5000 } = {}) {
  let server = null, listening = null, proxyPort = null, target = null, relay = null, sequence = 0, closed = false;
  const held = new Set(), sockets = new Set();

  function refuse(socket) {
    held.delete(socket);
    if (socket.destroyed) return;
    // Drain the unread request so the peer's close is seen and the socket ends.
    socket.on('data', () => {}); socket.resume();
    socket.end('HTTP/1.1 503 Service Unavailable\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: '
      + Buffer.byteLength(timeoutBody) + '\r\n\r\n' + timeoutBody);
  }
  function forward(socket, deadline) {
    if (socket.destroyed || closed) { held.delete(socket); return; }
    const port = target?.port;
    if (!port) { if (Date.now() >= deadline) refuse(socket); else setTimeout(forward, retryMs, socket, deadline); return; }
    const upstream = connect(port, '127.0.0.1');
    let joined = false;
    upstream.once('connect', () => {
      joined = true; held.delete(socket);
      if (socket.destroyed) { upstream.destroy(); return; }
      socket.pipe(upstream); upstream.pipe(socket);
      socket.once('close', () => upstream.destroy()); upstream.once('close', () => socket.destroy());
      socket.resume();
    });
    upstream.on('error', () => {
      if (joined) { socket.destroy(); return; }
      upstream.destroy();
      // The listener is gone (old worker closing) or not yet known: no byte
      // has been forwarded, so waiting for the next listener is safe.
      if (Date.now() >= deadline) refuse(socket); else setTimeout(forward, retryMs, socket, deadline);
    });
  }
  async function ensureProxy() {
    if (listening) return listening;
    server = createServer({ pauseOnConnect: true }, socket => {
      socket.on('error', () => {});
      sockets.add(socket); socket.once('close', () => sockets.delete(socket));
      if (closed || held.size >= maxHeld) { socket.destroy(); return; }
      held.add(socket);
      forward(socket, Date.now() + holdMs);
    });
    server.maxConnections = 256;
    listening = new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', () => { proxyPort = server.address().port; resolve(proxyPort); });
    }).catch(error => { listening = null; server = null; throw error; });
    return listening;
  }
  function deliver(current, message) {
    const worker = current.owner;
    if (!worker?.connected) return;
    try { worker.send({ type: EVENT, relayId: current.id, ...message }); } catch {}
  }
  function release(current) {
    if (relay !== current) return;
    current.owner = null; target = null;
    clearTimeout(current.grace);
    // A worker that does not claim the connection again (automatic start off,
    // or a failed start) must not leave a public address behind.
    current.grace = setTimeout(() => { void stopRelay(current); }, releaseGraceMs);
    current.grace.unref?.();
  }
  function stopRelay(current) {
    if (!current || current.closed) return Promise.resolve();
    clearTimeout(current.grace);
    if (relay === current) target = null;
    return new Promise(resolve => {
      const timer = setTimeout(resolve, killTimeoutMs);
      current.process.once('close', () => { clearTimeout(timer); resolve(); });
      try { current.process.kill(); } catch { clearTimeout(timer); resolve(); }
    });
  }
  async function launch(worker, { hostname, targetPort }) {
    if (relay && !relay.closed) await stopRelay(relay);
    const port = await ensureProxy();
    const command = tailscaleLaunchCommand(port, { programFiles });
    const child = spawnImpl(command.executable, command.args, command.options);
    const current = { id: ++sequence, process: child, hostname, owner: worker, output: '', closed: false, grace: null };
    relay = current; target = { port: targetPort };
    const observe = stream => chunk => {
      const text = chunk.toString('utf8');
      current.output = (current.output + text).slice(-OUTPUT_LIMIT);
      deliver(current, { event: 'data', stream, text });
    };
    child.stdout?.on('data', observe('stdout')); child.stderr?.on('data', observe('stderr'));
    child.once('error', error => deliver(current, { event: 'error', message: String(error?.message || 'spawn failed') }));
    child.once('close', (exitCode, signal) => {
      current.closed = true; clearTimeout(current.grace);
      if (relay === current) { relay = null; target = null; }
      deliver(current, { event: 'close', exitCode: exitCode ?? null, signal: signal ?? null });
    });
    await new Promise(resolve => { if (child.pid) resolve(); else { child.once('spawn', resolve); child.once('error', resolve); } });
    if (!child.pid) throw new Error('spawn failed');
    return { relayId: current.id, pid: child.pid || null };
  }
  async function handle(worker, message) {
    if (message?.type !== RELAY || closed) return;
    const reply = data => { try { if (worker.connected) worker.send({ type: REPLY, id: message.id, ...data }); } catch {} };
    try {
      const hostname = tailscaleHostname(message.hostname);
      if (message.op === 'adopt') {
        if (!hostname || !validPort(message.targetPort)) throw new Error('invalid');
        if (relay && !relay.closed && relay.hostname !== hostname) await stopRelay(relay);
        if (!relay || relay.closed) { reply({ ok: true, adopted: false }); return; }
        clearTimeout(relay.grace); relay.owner = worker; target = { port: message.targetPort };
        reply({ ok: true, adopted: true, relayId: relay.id, pid: relay.process.pid || null, replay: relay.output });
      } else if (message.op === 'spawn') {
        if (!hostname || !validPort(message.targetPort)) throw new Error('invalid');
        reply({ ok: true, ...await launch(worker, { hostname, targetPort: message.targetPort }) });
      } else if (message.op === 'kill') {
        if (relay?.id === message.relayId) await stopRelay(relay);
        reply({ ok: true });
      } else if (message.op === 'detach') {
        if (relay?.id === message.relayId && relay.owner === worker) release(relay);
        reply({ ok: true });
      } else throw new Error('invalid');
    } catch { reply({ ok: false }); }
  }
  // A worker that exits without detaching (crash) keeps the address for the
  // replacement worker within the same grace period.
  function workerGone(worker) { if (relay && relay.owner === worker) release(relay); }
  async function close() {
    if (closed) return;
    closed = true;
    await stopRelay(relay);
    for (const socket of sockets) socket.destroy();
    held.clear();
    if (server) await new Promise(resolve => server.close(() => resolve()));
  }
  const snapshot = () => ({ proxyPort, targetPort: target?.port || null, relayId: relay && !relay.closed ? relay.id : null, held: held.size });
  return { handle, workerGone, close, snapshot };
}

// Worker side: a child-process look-alike backed by the launcher's relay, so
// the remote connection code keeps one code path for its Tailscale process.
export function createRemoteRelayClient({ processImpl = process, replyTimeoutMs = 20000 } = {}) {
  if (typeof processImpl.send !== 'function') return null;
  let sequence = 0, retain = false;
  const pending = new Map(), children = new Map();
  processImpl.on('message', message => {
    if (message?.type === REPLY && pending.has(message.id)) {
      const { resolve, timer } = pending.get(message.id); pending.delete(message.id); clearTimeout(timer); resolve(message);
    } else if (message?.type === EVENT && children.has(message.relayId)) {
      const child = children.get(message.relayId);
      if (message.event === 'data' && typeof message.text === 'string') child[message.stream === 'stderr' ? 'stderr' : 'stdout'].emit('data', Buffer.from(message.text));
      else if (message.event === 'error') child.emit('error', new Error(String(message.message || 'relay error')));
      else if (message.event === 'close') finish(child, message.exitCode ?? null, message.signal ?? null);
    }
  });
  function request(data) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { pending.delete(id); reject(new Error('The launcher did not answer the relay request.')); }, replyTimeoutMs);
      pending.set(id, { resolve, timer });
      try { processImpl.send({ type: RELAY, id, ...data }); } catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
    });
  }
  function finish(child, exitCode, signal) {
    if (child.closedByRelay) return;
    child.closedByRelay = true; children.delete(child.relayId);
    child.exitCode = exitCode; child.signalCode = signal;
    child.emit('exit', exitCode, signal); child.emit('close', exitCode, signal);
  }
  function makeChild(relayId, pid, replay = '') {
    const child = new EventEmitter();
    Object.assign(child, { relayId, pid, exitCode: null, signalCode: null, closedByRelay: false, stdout: new EventEmitter(), stderr: new EventEmitter() });
    child.kill = () => {
      if (child.closedByRelay) return false;
      if (retain) {
        // Restarting: leave the address up for the next worker.
        void request({ op: 'detach', relayId }).catch(() => {});
        setImmediate(() => finish(child, null, 'SIGTERM'));
      } else void request({ op: 'kill', relayId }).catch(() => setImmediate(() => finish(child, null, 'SIGTERM')));
      return true;
    };
    children.set(relayId, child);
    // Replayed output is emitted after the caller attaches its listeners.
    if (replay) setTimeout(() => { if (!child.closedByRelay) child.stdout.emit('data', Buffer.from(replay)); }, 0);
    return child;
  }
  async function adopt({ hostname, targetPort }) {
    const reply = await request({ op: 'adopt', hostname, targetPort });
    if (!reply.ok) throw new Error('The launcher refused the remote relay.');
    return reply.adopted ? makeChild(reply.relayId, reply.pid, reply.replay) : null;
  }
  async function spawnRelay({ hostname, targetPort }) {
    const reply = await request({ op: 'spawn', hostname, targetPort });
    if (!reply.ok) throw new Error('The launcher could not start the remote relay.');
    return makeChild(reply.relayId, reply.pid);
  }
  return { adopt, spawn: spawnRelay, retainForRestart() { retain = true; } };
}
