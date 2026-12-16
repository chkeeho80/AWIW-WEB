export const AUDIO_FORMATS = ['flac', 'mp3', 'wav', 'ogg', 'oga', 'opus', 'm4a', 'aac'];
export const VIDEO_FORMATS = ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'];
export const isAudio = format => AUDIO_FORMATS.includes(String(format).toLowerCase());
export const isVideo = format => VIDEO_FORMATS.includes(String(format).toLowerCase());
/** 'audio', 'video' or 'image': what a library file is, from its format. */
export const mediaTypeOf = format => isAudio(format) ? 'audio' : isVideo(format) ? 'video' : 'image';
export const galleryMediaTypeSql = (prefix = '') => `CASE WHEN lower(${prefix}format) IN (${AUDIO_FORMATS.map(format => `'${format}'`).join(',')}) THEN 'audio' WHEN lower(${prefix}format) IN (${VIDEO_FORMATS.map(format => `'${format}'`).join(',')}) THEN 'video' ELSE 'image' END`;
