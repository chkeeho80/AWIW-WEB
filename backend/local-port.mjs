// A port Windows gives may be one fetch never calls ("bad port"): where its range begins at 1024, about one in 700.
const REFUSED = new Set([1719, 1720, 1723, 2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080]);
export const callable = port => !REFUSED.has(port);

/** Opens the server on this PC only, on a free port that can be called, and gives the port. */
export async function listenLocal(server) {
  for (;;) {
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); }); });
    const { port } = server.address();
    if (callable(port)) return port;
    await new Promise(resolve => server.close(resolve));
  }
}
