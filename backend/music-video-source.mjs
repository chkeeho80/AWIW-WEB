const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clone = value => structuredClone(value);
const identity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const boundedText = (value, maximum, label, fallback = '') => {
  if (value === undefined) return fallback;
  if (typeof value !== 'string' || value.length > maximum || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(value)) throw fail(409, `The recorded ${label} is invalid or too large for this music video. Its original asset was preserved.`);
  return value;
};

function validateAsset(detail, assetId) {
  if (!object(detail) || detail.id !== assetId) throw fail(404, 'Choose an existing registered music recording.');
  if (detail.mediaType !== 'audio') throw fail(400, 'Choose a registered audio recording for the music video soundtrack.');
  if (detail.availability !== 'available') throw fail(409, 'The selected music recording is unavailable. Verify its asset folder before making a music video.');
}

function recordedSettings(detail) {
  // Explicit generation provenance wins as a whole. Never combine a later
  // music draft, asset annotations or cached settings from another recording.
  const generation = object(detail.musicGeneration) ? detail.musicGeneration : null;
  if (object(generation?.settings)) return { generation, settings: clone(generation.settings) };
  const embedded = detail.metadata?.music?.settings;
  if (object(embedded)) {
    if (detail.stale === true) throw fail(409, 'The recording metadata changed. Refresh this music asset before using its recorded lyrics and style.');
    return { generation: null, settings: clone(embedded) };
  }
  return { generation: null, settings: null };
}

export function createMusicVideoSource({ gallery, probeAudio, getEnvironmentId } = {}) {
  if (typeof gallery?.detail !== 'function' || typeof probeAudio !== 'function' || typeof getEnvironmentId !== 'function') throw new TypeError('Music video sources require registered Gallery audio and the existing audio probe.');

  return async function inspectMusicAsset(assetId) {
    if (!identity(assetId)) throw fail(400, 'Choose a registered music asset identity.');
    const detail = await gallery.detail(assetId); validateAsset(detail, assetId);
    const { generation, settings } = recordedSettings(detail);
    // Capture provenance before the probe yields. Current composer edits have
    // no role in this read-only snapshot of an already generated recording.
    const captured = {
      name: boundedText(detail.name ?? detail.file, 512, 'music name', 'Music recording'),
      lyrics: boundedText(settings?.lyrics, 64000, 'lyrics'),
      style: boundedText(settings?.style, 4000, 'musical style'),
      ...(settings ? { settings } : {}),
    };
    for (const key of ['environmentId', 'promptId']) {
      if (generation?.[key] !== undefined) {
        if (!identity(generation[key])) throw fail(409, 'The recorded music generation identity is invalid. Its original asset was preserved.');
        captured[key] = generation[key];
      }
    }
    const environmentId = await getEnvironmentId();
    if (!identity(environmentId)) throw fail(409, 'Choose a valid video execution environment before reading the music recording.');
    // Registered audio is global to the app. The environment scopes the media
    // access route, not ownership of the music file or its generation recipe.
    const info = await probeAudio(environmentId, { source: { kind: 'asset', assetId } });
    if (!object(info) || !Number.isFinite(info.duration) || info.duration <= 0 || info.duration > 3600
      || typeof info.revision !== 'string' || !/^[a-f0-9]{64}$/i.test(info.revision)
      || typeof info.url !== 'string' || info.url.length > 4096) throw fail(409, 'The original music recording could not be verified as readable audio up to one hour long.');
    let url;
    try { url = new URL(info.url, 'http://awiw.local'); } catch { throw fail(409, 'The verified music preview is unavailable.'); }
    const expectedPath = `/api/comfy/environments/${encodeURIComponent(environmentId)}/video/project-audio-sources/asset/${encodeURIComponent(assetId)}/file`;
    if (!info.url.startsWith('/') || info.url.startsWith('//') || url.origin !== 'http://awiw.local' || url.pathname !== expectedPath || url.searchParams.get('revision') !== info.revision || url.hash) throw fail(409, 'The verified music preview does not match the original recording.');
    if (info.mimeType !== undefined && (typeof info.mimeType !== 'string' || !info.mimeType.startsWith('audio/'))) throw fail(409, 'The selected recording did not decode as an audio source.');
    return { assetId, ...captured, duration: info.duration, revision: info.revision, url: info.url };
  };
}
