// One native reference contract is shared by catalog, saved settings and execution.
export const H3_REFERENCE_LIMITS = Object.freeze({ images: 9, videos: 3, audios: 3, total: 12, minSeconds: 2, maxSeconds: 15, videoSeconds: 15, audioSeconds: 15 });
const fail = message => Object.assign(new Error(message), { code: 'invalid_video_references', statusCode: 400 });
export function normalizeVideoReferenceIds(settings, referenceMode) {
  if (!['fasth3-omni', 'minimax-h3-ref2va'].includes(settings.recipeId) && (settings.referenceVideoSourceIds?.length || settings.referenceAudioSourceIds?.length)) throw Object.assign(fail('Video and audio references are supported only by FastH3 Omni. Existing H3 Ref2VA remains image-only.'), { code: 'video_reference_media_unsupported' });
  const fields = ['referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds'];
  const limits = [9, 3, 3], values = fields.map((key, index) => {
    const ids = settings[key] ?? [];
    if (!Array.isArray(ids) || ids.length > limits[index] || ids.some(id => typeof id !== 'string' || !id.trim() || id.length > 200)
      || new Set(ids).size !== ids.length) throw fail(`Choose up to ${limits[index]} different saved ${['image', 'video', 'audio'][index]} references.`);
    return [...ids];
  });
  const all = values.flat();
  if (all.length > 12 || new Set(all).size !== all.length) throw fail('Choose at most 12 different reference files across images, videos and standalone audio.');
  if (referenceMode && !values[0].length && !values[1].length) throw Object.assign(fail('Choose at least one image or video reference. Audio cannot be the only reference.'), { code: 'video_references_required' });
  if (!referenceMode && all.length) throw fail('Multimodal references require a reference-to-video recipe.');
  return Object.fromEntries(fields.map((field, index) => [field, values[index]]));
}
export function validateVideoReferenceMedia(videos = [], audios = []) {
  for (const [kind, items] of [['video', videos], ['audio', audios]]) {
    if (!Array.isArray(items) || items.length > 3) throw fail(`Choose up to three ${kind} references.`);
    let total = 0;
    for (const item of items) {
      if (!item || !Number.isFinite(item.duration) || item.duration < 2 || item.duration > 15 + 1e-6) throw fail(`Each ${kind} reference must be 2–15 seconds long.`);
      total += item.duration;
    }
    if (total > 15 + 1e-6) throw fail(`The combined ${kind} reference duration must not exceed 15 seconds.`);
  }
}
