import { randomInt } from 'node:crypto';

// Windows can configure its ephemeral range to include WHATWG forbidden ports.
// Choose a fetch-safe port explicitly; retry collisions and Windows port reservations.
// Platform and fetch-safe range overrides are internal fixture seams, not app configuration.
export async function listenForFetch(server, { platform = process.platform, portRange = [49152, 65535] } = {}) {
  for (let attempt = 0; attempt < 32; attempt++) {
    try {
      await new Promise((resolve, reject) => {
        const cleanup = () => { server.off('error', onError); server.off('listening', onListening); };
        const onError = error => { cleanup(); reject(error); };
        const onListening = () => { cleanup(); resolve(); };
        server.once('error', onError); server.once('listening', onListening);
        try { server.listen(randomInt(...portRange), '127.0.0.1'); } catch (error) { onError(error); }
      });
      return;
    } catch (error) {
      const retryable = error.code === 'EADDRINUSE' || (platform === 'win32' && error.code === 'EACCES');
      if (!retryable || attempt === 31) throw error;
    }
  }
}
