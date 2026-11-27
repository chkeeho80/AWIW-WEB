// Transport byte limits only. Owner field validation and request admission stay
// with their existing services. Large media caps come from those owners.
export function requestJsonBodyLimit(pathname, { audioUploadJsonLimit, postprocessingJsonLimit } = {}) {
  if (pathname === '/api/blender-houses/performances') return 2 * 1024 * 1024;
  if (pathname === '/api/blender-houses/native') return 1024 * 1024;
  if (pathname === '/api/youtube/client/import') return 2 * 32 * 1024 + 1024;
  // Exact/specialized routes precede broader families. These were previously
  // selected separately at readJson(), overriding the general route policy.
  if (pathname === '/api/character-studio/pack/import') return 64 * 1024 * 1024 + 1024;
  if (pathname === '/api/character-studio/face-similarity/score-images') return 8 * 12 * 1024 * 1024;   // up to eight pictures as data URLs
  if (['/api/character-studio/collection', '/api/character-studio/collection/import'].includes(pathname)) return 4 * 1024 * 1024;
  if (pathname === '/api/mcp-composers/image-edit-native/generate') return 3 * 1024 * 1024;
  if (/^\/api\/edit-video\/uploads\/[A-Za-z0-9_-]+\/chunks$/.test(pathname)) return 2 * 1024 * 1024;
  if (pathname === '/api/edit-video/images') return 14 * 1024 * 1024;
  if (pathname.startsWith('/api/edit-video/')) return 1024 * 1024;
  if (/^\/api\/synavique\/rooms\/[a-zA-Z0-9-]+\/attachments\/[a-zA-Z0-9-]+\/chunks$/.test(pathname)) return 2 * 1024 * 1024;
  if (pathname.startsWith('/api/mcp/operations')) return 300 * 1024;
  // A film is saved whole: hundreds of shots with their written directions.
  if (pathname.startsWith('/api/film/')) return 4 * 1024 * 1024;
  // A Director canvas is saved whole (its cards with their words), and a file put on it arrives as a data URL
  // (the canvas owner accepts files up to 96 MB).
  if (/^\/api\/canvas\/boards\/[A-Za-z0-9_-]+\/files$/.test(pathname)) return Math.ceil(96 * 1024 * 1024 / 3) * 4 + 16384;
  // The canvas owner has its own limits (2000 cards, 20 000 characters a text) and says so; this transport limit sits
  // far above anything those allow in practice, so it is never the first thing a person runs into.
  if (pathname.startsWith('/api/canvas/')) return 64 * 1024 * 1024;
  if (pathname.startsWith('/api/director/') || pathname.startsWith('/api/music-video/')) return 1024 * 1024;
  if (['/api/video/ideas/runs', '/api/video/ideas/revisions', '/api/video/ideas/prompts'].includes(pathname)) return 128 * 1024;

  // Music writing includes Unicode lyrics/materials, while settings owners
  // bound characters independently of the UTF-8/escaped JSON byte envelope.
  if (pathname.startsWith('/api/synavique/')) return 128 * 1024;
  if (pathname.startsWith('/api/ai-influencer/')) return 128 * 1024;
  if (pathname === '/api/composer/works/music/mcp/work') return 256 * 1024;
  if (pathname === '/api/voice/sources') return audioUploadJsonLimit;
  if (pathname.startsWith('/api/voice/') || pathname.startsWith('/api/mcp-composers/') || pathname.startsWith('/api/mcp-characters/')) return 256 * 1024;
  if (pathname.startsWith('/api/image-postprocessing/')) return postprocessingJsonLimit;
  if (/^\/api\/composer\/works\/(image|music|radio|voice|ai-influencer)$/.test(pathname)) return 32 * 1024 * 1024 + 4096;
  if (pathname === '/api/settings/downloads') return 256 * 1024;
  if (pathname === '/api/settings/civitai') return 32 * 1024;
  if (['/api/music/ai/runs', '/api/radio/ai/runs'].includes(pathname)) return 256 * 1024;
  if (/^\/api\/comfy\/environments\/[^/]+\/video\/audio\/sources$/.test(pathname)) return audioUploadJsonLimit;
  if (/^\/api\/comfy\/environments\/[^/]+\/video\/sources$/.test(pathname)) return Math.ceil(64 * 1024 * 1024 / 3) * 4 + 16384;
  if (/^\/api\/asset-(?:moves|deletions)\//.test(pathname)) return 256 * 1024;
  if (pathname === '/api/directories/pick') return 64 * 1024;
  if (/^\/api\/(model-sources|gallery\/sources)\/batch$/.test(pathname)) return 4 * 1024 * 1024;
  if (/^\/api\/civitai\/studio\/drafts\/[^/]+\/attachments$/.test(pathname)) return 42 * 1024 * 1024;
  if (/^\/api\/(comfy|prompts|gallery|civitai)(\/|$)/.test(pathname)) return 16 * 1024 * 1024;
  return 8192;
}
