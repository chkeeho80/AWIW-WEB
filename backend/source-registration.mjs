// Registration is a short operation; scanning continues in each library's
// existing background queue. A failed folder must not undo successful entries.
export async function registerSourceBatch(paths, { register, scan }) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 100 ||
      paths.some(value => typeof value !== 'string' || !value.trim() || value.length > 32768 || value.includes('\0'))) {
    throw Object.assign(new Error('Choose between 1 and 100 folders with valid full paths.'), { statusCode: 400 });
  }
  const items = [];
  for (const path of paths) {
    let source;
    try {
      source = await register(path);
    } catch (error) {
      items.push({ path, status: 'error', error: error.message || 'The folder could not be registered.' });
      continue;
    }
    try {
      const updated = await scan(source.id);
      items.push({ path, status: 'registered', source: updated || source, scanStarted: true });
    } catch (error) {
      // The source already exists. Keep it visible for a scan retry, without
      // misleading the client into attempting to register it a second time.
      items.push({ path, status: 'registered', source, scanStarted: false, error: error.message || 'The scan could not be started.' });
    }
  }
  const registered = items.filter(item => item.status === 'registered').length;
  return { items, registered, failed: items.length - registered };
}
