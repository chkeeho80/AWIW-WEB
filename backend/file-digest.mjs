import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';

// Whole-file SHA-256 as lowercase hex, read as a stream so large downloads and models never sit in memory.
export async function hashFile(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
