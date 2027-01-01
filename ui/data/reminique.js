import { invalidateSuggestions } from '../../shared/image-pair.js';
import { appRequest } from '../../shared/app-request.js';

// Private answers must always reflect the current exclusions and work revision.
// Embedded editors can supply their own transport without changing the protocol.
const root = '/api/reminique/';
const read = (url, signal, fetcher) => appRequest(url, { signal, fetcher, cache: 'no-store' });
const send = (url, body, signal, fetcher) => appRequest(url, { body, signal, fetcher, cache: 'no-store' });
const post = name => (body, signal, fetcher) => send(root + name, body, signal, fetcher);
const setting = (name, body, signal) => body == null ? read(root + name, signal)
  : appRequest(root + name, { method: 'PUT', body, signal, cache: 'no-store' });

const picturePath = id => '/api/gallery/images/' + encodeURIComponent(id);
export const thumbnail = id => picturePath(id) + '/thumbnail';
export const mediaFile = id => picturePath(id) + '/file';

export const memoryData = {
  /** Whether it may remember, dream and speak up by itself. Screens that offer earlier works hear of a change. */
  async continuity(body, signal) {
    const data = await send(root + 'continuity', body, signal);
    if (body.action !== 'read') invalidateSuggestions();
    return data;
  },
  quietTime: post('quiet-time'),
  brain: (force, signal) => read('/api/ai/brain' + (force ? '?refresh=1' : ''), signal),
  /** Whether works are written down, and what of it could not be brought back after a fault. */
  recording: (body, signal) => setting('history', body, signal),
  sharing: (body, signal) => setting('sharing', body, signal),
  earlierWorks: post('earlier-works'),
  ask: post('ask'),
  speak: post('speak'),
  /** Pictures whose meaning is near the words. */
  find: post('find'),
  /** What a picture was made from, and the works it was used in. */
  path: (asset, signal) => send(root + 'path', { asset }, signal),
  /** Whether Remi does not know this one; `value` says so. */
  hidden: (id, value, signal) => setting('images/' + encodeURIComponent(id), value === undefined ? null : { excluded: value }, signal),
};
