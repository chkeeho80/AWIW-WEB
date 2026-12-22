import {reportEngine, engineStateOfRow} from '../shared/comfy-engine.js';
export * from '../shared/comfy-engine.js';

// The environment list, read once by the shell's status watch and handed to every screen.
// Screens never poll the list themselves: they watch it and act when it changes.
const listWatchers = new Set();
let latest = null;
export function publishEnvironments(data) {
  if (!Array.isArray(data?.items)) return;
  latest = data;
  for (const row of data.items) if (row?.id && row.runtimeState) reportEngine(row.id, engineStateOfRow(row));
  for (const watch of [...listWatchers]) { try { watch(data); } catch { /* One screen cannot stop the others hearing. */ } }
}
export function watchEnvironments(watch) { listWatchers.add(watch); return () => listWatchers.delete(watch); }
