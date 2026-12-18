// The one table of file extensions and the content type each is read, sent and checked as.
// Each feature still decides which formats it takes: it picks its own list from here.
export const IMAGE_MIME = Object.freeze({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif' });
export const VIDEO_MIME = Object.freeze({ '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo' });
export const AUDIO_MIME = Object.freeze({ '.flac': 'audio/flac', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.opus': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac' });
/** Every media file the library lists: its sounds, pictures and films. */
export const MEDIA_MIME = Object.freeze({ ...AUDIO_MIME, ...IMAGE_MIME, ...VIDEO_MIME });
// With the pictures the library does not list but the app still shows or serves.
const ALL_MIME = Object.freeze({ ...MEDIA_MIME, '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' });

/** The usual extension ('.jpg') for a content type: the first one written above for it. */
export function extensionForMime(type) {
  return Object.keys(ALL_MIME).find(extension => ALL_MIME[extension] === type);
}

/** The entries for the given extensions, keyed as written ('.mp4' or 'mp4'), in that order. */
export function mimeTypesFor(extensions) {
  return Object.freeze(Object.fromEntries(extensions.map(extension => {
    const type = ALL_MIME[extension.startsWith('.') ? extension : '.' + extension];
    if (!type) throw new Error(`No content type is known for ${extension}.`);
    return [extension, type];
  })));
}
