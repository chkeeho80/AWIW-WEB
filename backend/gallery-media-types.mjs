import { AUDIO_MIME, VIDEO_MIME } from './media-types.mjs';

const formats = table => Object.keys(table).map(extension => extension.slice(1));
export const AUDIO_FORMATS = formats(AUDIO_MIME);
export const VIDEO_FORMATS = formats(VIDEO_MIME);
export const isAudio = format => AUDIO_FORMATS.includes(String(format).toLowerCase());
export const isVideo = format => VIDEO_FORMATS.includes(String(format).toLowerCase());
/** 'audio', 'video' or 'image': what a library file is, from its format. */
export const mediaTypeOf = format => isAudio(format) ? 'audio' : isVideo(format) ? 'video' : 'image';
export const galleryMediaTypeSql = (prefix = '') => `CASE WHEN lower(${prefix}format) IN (${AUDIO_FORMATS.map(format => `'${format}'`).join(',')}) THEN 'audio' WHEN lower(${prefix}format) IN (${VIDEO_FORMATS.map(format => `'${format}'`).join(',')}) THEN 'video' ELSE 'image' END`;
