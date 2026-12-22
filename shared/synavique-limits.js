export const messageLengthLimit = 24000;
const textExtensions = ['.txt', '.md', '.markdown', '.json', '.csv', '.tsv', '.log', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.py', '.css', '.html', '.htm', '.xml', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.sql', '.sh', '.ps1', '.bat', '.cmd', '.rs', '.go', '.java', '.c', '.h', '.cpp', '.hpp', '.svelte', '.vue', '.rb', '.php'];
export const SYNAVIQUE_ATTACHMENT_LIMITS = Object.freeze({
  maxCount: 6, maxTotalBytes: 256 * 1024 * 1024, imageBytes: 64 * 1024 * 1024, videoBytes: 256 * 1024 * 1024,
  textBytes: 1024 * 1024, chunkBytes: 64 * 1024, uploadChunkBytes: 1024 * 1024, imagePixels: 64 * 1024 * 1024,
  nativeImageBytes: 2 * 1024 * 1024,
  textExtensions: Object.freeze(textExtensions), imageExtensions: Object.freeze(['.png', '.jpg', '.jpeg', '.webp', '.avif']),
  videoExtensions: Object.freeze(['.mp4', '.webm', '.mov']),
});
