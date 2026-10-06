// Socket lifetime and handler lifetime differ: disconnecting a client does not
// finish a file commit. Drain both before disposing the services' databases.
const RequestAbortController = AbortController;
export function createHttpLifecycle(server, { graceMs = 2_000, diagnosticMs = 10_000,
  onDiagnostic = details => console.warn('AWIW HTTP shutdown:', JSON.stringify(details)) } = {}) {
  if (!Number.isFinite(graceMs) || graceMs < 0 || !Number.isFinite(diagnosticMs) || diagnosticMs <= 0) {
    throw new TypeError('HTTP shutdown intervals must be finite and non-negative.');
  }
  const requests = new Set(), sockets = new Set(), waiters = new Set();
  let closing = false, serverClosed = Promise.resolve(), forceTimer, draining;
  const notify = () => { for (const resolve of waiters) resolve(); waiters.clear(); };
  const changed = () => new Promise(resolve => waiters.add(resolve));
  const snapshot = () => [...requests].map(record => ({ method: record.method, path: record.path,
    elapsedMs: Math.max(0, Date.now() - record.startedAt), handlerPending: !record.handlerDone,
    responsePending: !record.responseDone }));
  function report() {
    // Exclude query, body, headers and credentials from shutdown diagnostics.
    try { onDiagnostic({ activeRequests: snapshot(), connections: sockets.size }); } catch { /* Reporting cannot block cleanup. */ }
  }
  server.on('connection', socket => {
    sockets.add(socket);
    socket.once('close', () => { sockets.delete(socket); notify(); });
  });

  function track(request, response, handler) {
    const controller = new RequestAbortController();
    const record = { controller, method: request.method, path: String(request.url || '/').split('?')[0]
      .replace(/[\x00-\x1f\x7f]/g, '').slice(0, 256), startedAt: Date.now(), handlerDone: false, responseDone: false };
    requests.add(record);
    const release = () => {
      if (record.handlerDone && record.responseDone) requests.delete(record);
      notify();
    };
    const aborted = () => controller.abort();
    const finished = () => { record.responseDone = true; release(); };
    const disconnected = () => {
      if (!response.writableFinished) aborted();
      finished();
    };
    request.once('aborted', aborted);
    response.once('finish', finished);
    response.once('close', disconnected);
    // Publish the record before entering the async handler, including all of
    // its finalizers. Never race this promise against a socket timeout.
    record.promise = Promise.resolve().then(() => handler(controller.signal)).catch(error => {
      if (!response.destroyed) response.destroy(error);
    }).finally(() => {
      record.handlerDone = true;
      request.removeListener('aborted', aborted);
      release();
    });
    if (request.aborted || response.destroyed) disconnected();
    return record.promise;
  }

  function disconnect() {
    if (requests.size || sockets.size) report();
    for (const { controller } of requests) controller.abort();
    // This also covers incomplete uploads/headers and clients that stop reading
    // a video stream. Keep tracking handler finalizers after destroying sockets.
    for (const socket of sockets) socket.destroy();
  }
  function stop() {
    if (closing) return;
    closing = true;
    if (server.listening) {
      serverClosed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
      serverClosed.catch(() => {});
    }
    server.closeIdleConnections();
    forceTimer = setTimeout(disconnect, graceMs);
  }
  function drain() {
    if (draining) return draining;
    stop();
    draining = (async () => {
      const diagnosticTimer = setInterval(report, diagnosticMs);
      try {
        while (requests.size) await changed();
        await serverClosed;
      } finally {
        clearTimeout(forceTimer);
        clearInterval(diagnosticTimer);
      }
    })();
    return draining;
  }
  return { track, stop, drain, snapshot };
}
