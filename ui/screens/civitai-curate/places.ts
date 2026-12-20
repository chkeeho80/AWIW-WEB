// The places to look around (the street): featured pictures, an unsaved feed, my feeds (favourites first), then the
// registered collections in their order (old K:151-163). Each shows up to 9 thumbnails: the pictures on hand for the
// place you are in, else the page kept from last time (read one place after another, old K:164-177), else the
// collection's own cover. The first thumbnail lights the room in front of the place.
import { cachedPage } from '../../data/civitai-curate.ts';
import type { CurateCollection, CurateFeed, CurateImage } from '../../data/civitai-types.ts';
import { isAbort } from '../../data/live.ts';
import type { Place } from './gallery.ts';
import { tr } from './text.ts';
import { thumbnailUrl } from './view.ts';

type Thumb = { id: number | string; previewUrl?: string | null; url: string };
const thumbsOf = (images: CurateImage[]): Thumb[] => images.slice(0, 9).map(image => ({ id: image.id, previewUrl: image.previewUrl, url: thumbnailUrl(image.previewUrl) || '' })).filter(item => item.url);

type PlaceSource = { feeds: CurateFeed[]; collections: CurateCollection[]; unsavedFeed: boolean; here: string; images: CurateImage[] };

export class Places {
  private kept = new Map<string, Thumb[]>();
  private epoch = 0;

  list({ feeds, collections, unsavedFeed, here, images }: PlaceSource): Place[] {
    const list: { key: string; name: string; sub: string; mine?: boolean; fallback?: Thumb | null }[] = [{ key: 'featured', name: tr('featured'), sub: tr('frontPage') }];
    if (unsavedFeed) list.push({ key: 'feed:', name: tr('unsaved'), sub: tr('myFeed'), mine: true });
    for (const feed of [...feeds.filter(item => item.favorite), ...feeds.filter(item => !item.favorite)]) list.push({ key: 'feed:' + feed.id, name: feed.name, sub: (feed.favorite ? '★ ' : '') + tr('myFeed'), mine: true });
    for (const item of collections) {
      const cover = thumbnailUrl(item.previewUrl);
      list.push({ key: 'collection:' + item.id, name: item.name, sub: tr('collectedBy', { creator: item.creator || 'Civitai' }) + (item.itemCount != null ? ' · ' + item.itemCount : ''),
        fallback: item.previewUrl && cover ? { id: 'collection-' + item.id, previewUrl: item.previewUrl, url: cover } : null });
    }
    return list.map(place => {
      const own = place.key === here ? thumbsOf(images) : [], kept = own.length ? own : this.kept.get(place.key);
      const shown = kept?.length ? kept : place.fallback ? [place.fallback] : [];
      return { key: place.key, name: place.name, sub: place.sub, mine: place.mine, thumbs: shown.map(item => item.url), light: shown[0] || null };
    });
  }

  /** Reads the kept page of each place still without thumbnails, one after another; `changed` after each. */
  async load(places: Place[], here: string, haveImages: boolean, changed: () => void, signal: AbortSignal) {
    const token = ++this.epoch;
    for (const place of places) {
      if (token !== this.epoch || signal.aborted) return;
      if (this.kept.has(place.key) || place.key === here && haveImages) continue;
      const which = place.key === 'featured' ? { featured: true as const } : place.key.startsWith('collection:') ? { collection: Number(place.key.slice(11)) } : place.key.length > 5 ? { feed: place.key.slice(5) } : null;
      if (!which) continue;
      try { this.kept.set(place.key, thumbsOf((await cachedPage(which, signal))?.items || [])); }
      catch (error) { if (isAbort(error)) return; this.kept.set(place.key, []); }
      if (token === this.epoch) changed();
    }
  }
  stop() { this.epoch++; }
  /** Content ratings changed: the kept thumbnails belong to the old ratings. */
  clear() { this.kept.clear(); this.epoch++; }
}
