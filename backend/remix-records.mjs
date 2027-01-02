import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

// The remixes made so far. Each keeps a small copy of its materials: Featured changes and people take their pictures down,
// and what was made of them should still tell where it came from.
const LONGEST = 400, NAMED = /^[a-zA-Z0-9-]{1,80}$/;

/** `readPicture` gives the bytes of a Civitai preview; `isHere` tells whether the picture that was made is still an asset. */
export function createRemixRecords({ dir, readPicture, isHere = () => true }) {
  const placeOf = (id, ...file) => path.join(dir, id, ...file);
  let records = [];
  try {
    records = readdirSync(dir).filter(id => NAMED.test(id)).flatMap(id => { try { return [JSON.parse(readFileSync(placeOf(id, 'remix.json'), 'utf8'))]; } catch { return []; } })
      .filter(record => typeof record?.madeAt === 'string');
  } catch { /* Nothing was remixed yet. */ }
  const inOrder = () => records.sort((a, b) => b.madeAt.localeCompare(a.madeAt));
  inOrder();

  /** Keeps a remix whose picture is an asset. A material that cannot be copied is remembered by its words. */
  async function keep({ id, startedAt: madeAt, idea, shape, prompt, model, image: { width, height, assetId }, picks, hand, loras = [] }) {
    if (!NAMED.test(id) || records.some(record => record.id === id)) return;
    mkdirSync(placeOf(id), { recursive: true });
    const materials = await Promise.all(picks.map(async ({ n, id: source, kind, taken, why }, at) => {
      const { previewUrl, ...size } = hand[n - 1], words = { id: source, kind, taken, why, width: size.width, height: size.height };
      try {
        const copy = await sharp(await readPicture(previewUrl)).resize({ width: LONGEST, height: LONGEST, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
        writeFileSync(placeOf(id, `${at}.webp`), copy);
        return { ...words, kept: true };
      } catch { return { ...words, kept: false }; }
    }));
    const record = { id, madeAt, idea, shape, prompt, model, image: { width, height, assetId }, materials, loras };
    writeFileSync(placeOf(id, 'remix.json'), JSON.stringify(record));
    records.push(record); inOrder();
  }
  /** Newest first. One whose picture cannot be reached now is left out, not forgotten: its folder may be on a drive that is away. */
  const list = limit => records.filter(({ image }) => isHere(image.assetId)).slice(0, limit)
    .map(({ materials, ...record }) => ({ ...record, materials: materials.map(({ kept, ...material }, at) => ({ ...material, picture: kept ? `/api/remix/past/${record.id}/${at}` : null })) }));
  function material(id, at) {
    if (!records.find(record => record.id === id)?.materials[at]?.kept) return null;
    try { return readFileSync(placeOf(id, `${at}.webp`)); } catch { return null; }
  }
  /** The pictures were deleted, and what was kept of them goes too. */
  function forget(assetIds) {
    const gone = new Set(assetIds);
    records = records.filter(({ id, image }) => { if (!gone.has(image.assetId)) return true; rmSync(placeOf(id), { recursive: true, force: true }); return false; });
  }
  return { keep, list, material, forget };
}
