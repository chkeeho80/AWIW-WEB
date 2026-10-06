import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createAwiwHttpClient } from './awiw-http-client.mjs';
import { createAwiwMcpServer } from './server.mjs';
import { MCP_HELP, parseMcpArgs } from './cli.mjs';
import { splitMcpOptions } from './scopes.mjs';

try {
  const options = parseMcpArgs(process.argv.slice(2));
  if (options.help) process.stderr.write(MCP_HELP);
  else {
    const { scopes, connection } = splitMcpOptions(options);
    const http = createAwiwHttpClient({ ...connection, maxResponseBytes: 4_000_000 });
    // No application bootstrap/import here: the web server owns stores and
    // Comfy processes. Protocol probes can safely start a sibling MCP process.
    const transport = new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 4_000_000 });
    const handle = serveStdio(() => createAwiwMcpServer({ http, ...scopes }), {
      transport, legacy: 'serve', onerror: () => process.stderr.write('AWIW MCP transport error.\n'),
    });
    let closing;
    const close = () => closing ??= Promise.allSettled([http.close(), handle.close()]).then(() => undefined);
    process.stdin.once('end', close);
    process.stdin.once('error', close);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
      void close().then(() => { process.exitCode = 0; });
    });
  }
} catch {
  process.stderr.write('Cannot start AWIW MCP. Use --help and a valid HTTP loopback URL.\n');
  process.exitCode = 1;
}
