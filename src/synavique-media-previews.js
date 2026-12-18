const identifier = /^[A-Za-z0-9_-]{1,200}$/;
const previewIdentifier = /^preview_[a-f0-9]{24}$/;
const mediaTypes = new Set(['image', 'video', 'audio']);

// Tool text, Markdown, remote URLs and local paths never become media sources.
// Every request goes back through the exact saved room/message binding.
export function synaviquePreviewItem(item, { roomId, messageId } = {}) {
  if (typeof roomId !== 'string' || typeof messageId !== 'string' || !identifier.test(roomId) || !identifier.test(messageId) || typeof item?.id !== 'string' || !previewIdentifier.test(item.id) || !mediaTypes.has(item.mediaType)) return null;
  const base = `/api/synavique/rooms/${roomId}/messages/${messageId}/media/${item.id}`;
  if (item.fileUrl != null && item.fileUrl !== `${base}/file` || item.previewUrl != null && item.previewUrl !== `${base}/preview`) return null;
  return { id: item.id, mediaType: item.mediaType, title: typeof item.title === 'string' ? item.title.slice(0, 240) : '',
    caption: typeof item.caption === 'string' ? item.caption.slice(0, 1600) : '', revision: typeof item.revision === 'string' ? item.revision.slice(0, 128) : '',
    unavailable: item.status === 'unavailable' || Boolean(item.error),
    fileUrl: `${base}/file`, previewUrl: `${base}/preview`,
    width: Number(item.width) || 0, height: Number(item.height) || 0 };
}
