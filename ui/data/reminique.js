import { invalidateSuggestions } from '../../shared/image-pair.js';
import { appRequest } from '../../shared/app-request.js';

// Private answers must always reflect the current exclusions and work revision.
// Embedded editors can supply their own transport without changing the protocol.
const root = '/api/reminique/';
const read = (url, signal, fetcher) => appRequest(url, { signal, fetcher, cache: 'no-store' });
const send = (url, body, signal, fetcher) => appRequest(url, { body, signal, fetcher, cache: 'no-store' });
const post = name => (body, signal, fetcher) => send(root + name, body, signal, fetcher);
const setting = (name, body, signal) => body == null ? read(root + name, signal)
  : appRequest(root + name, { method: 'PUT', body, signal, cache: 'no-store' }).then(data=>{
      if(name!=='sharing')invalidateSuggestions();
      return data;
    });
const experience = root + 'model-experience';

const picturePath = id => '/api/gallery/images/' + encodeURIComponent(id);
export const thumbnail = id => picturePath(id) + '/thumbnail';
export const mediaFile = id => picturePath(id) + '/file';

/** Whether it may remember, dream and speak up by itself. */
const continuity = post('continuity');

export const memoryData = {
  async continuity(body, signal) {
    const data = await continuity(body, signal);
    if (body.action !== 'read') invalidateSuggestions();
    return data;
  },
  quietTime: post('quiet-time'),
  space: signal => read(root + 'space', signal),
  flashback: signal => read(root + 'flashback', signal),
  brief: signal => read(root + 'brief?' + new URLSearchParams({timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone}), signal),
  brain: (force, signal) => read('/api/ai/brain' + (force ? '?refresh=1' : ''), signal),
  history: (params, body, signal) => setting('history?' + params, body, signal),
  assets(id, params, body, signal) {
    const path = 'assets' + (id ? '/' + encodeURIComponent(id) : '');
    return setting(params ? path + '?' + params : path, body, signal);
  },
  forgetReason: (body, signal) => setting('reasons', body, signal),
  reference: (body, signal) => setting('reference', body, signal),
  sharing: (body, signal) => setting('sharing', body, signal),
  patterns(zone, signal, body, section) {
    return setting(section || 'patterns?' + new URLSearchParams({timeZone:zone}), body, signal);
  },
  model(body, {signal, fetcher, request} = {}) {
    return request ? request(experience, body) : send(experience, body, signal, fetcher);
  },
  assetKnowledge: post('asset-knowledge'),
  adoption: post('picture-adoption'),
  draft: post('picture-draft'),
  knowledge: post('picture-knowledge'),
  visual: post('picture-visual'),
  combinations: post('picture-combinations'),
  evaluation: post('picture-evaluation'),
  intentPairs: post('intent-pairs'),
  promptPairs: post('prompt-pairs'),
  earlierWorks: post('earlier-works'),
  ask: post('ask'),
  speak: post('speak'),
  pictures: (type, query, offset) => read('/api/gallery/images?' + new URLSearchParams({
    mediaType:type, q:query, limit:'18', offset:String(offset), sort:'recent',
  })),
  waveform: (id, signal, fetcher) => read(picturePath(id) + '/waveform?bins=192', signal, fetcher),
  firstPicture: (action, body, signal, fetcher) => send('/api/first-picture/' + action, body, signal, fetcher),
  translate: (environmentId, prompt, signal) => send('/api/comfy/environments/' + encodeURIComponent(environmentId) + '/image/edit/prompt-assist/prepare', {
    mode:'auto', engine:'native-inpaint', generationMode:'guided', operation:'modify', replacementPrompt:prompt, scenePrompt:'',
  }, signal),
};
