// The one sound file that is a character's own voice. A new one takes its place only when it is safely written and the
// character has taken its words; the voice it had goes to the Recycle Bin.
import { randomUUID } from 'node:crypto';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { clearAway } from './clear-away.mjs';
import { recycleFile } from './recycle-file.mjs';

const KINDS = ['wav', 'mp3', 'flac', 'ogg'];

export async function replaceCharacterVoice({ voiceRoot, characterId, bytes, ext, keepWords, recycle = recycleFile }) {
  await mkdir(voiceRoot, { recursive: true });
  const fresh = join(voiceRoot, `.${characterId}.${randomUUID()}.part`), before = [];
  try {
    await writeFile(fresh, bytes, { mode: 0o600 });
    const saved = await keepWords();
    for (const kind of KINDS) {
      const path = join(voiceRoot, `${characterId}.${kind}`), aside = join(voiceRoot, `${characterId}-before-${Date.now()}.${kind}`);
      if ((await stat(path).catch(() => null))?.isFile()) { await rename(path, aside); before.push(aside); }
    }
    await rename(fresh, join(voiceRoot, `${characterId}.${ext}`));
    // (One that cannot be thrown away now stays beside it: nothing reads it.)
    for (const path of before) await recycle(path).catch(() => {});
    return saved;
  } finally { await clearAway(fresh); }
}
