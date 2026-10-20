// Deliberate, successful changes that do not have their own long-running job.
// Never persist request bodies: annotations, prompts and account keys are not logs.
export function describeActivityRequest(ctx = {}, result = {}) {
  const { method, path = '', body = {}, previous } = ctx;
  if (!['POST', 'PUT', 'DELETE'].includes(method) || Number(result.status) >= 400) return null;
  const data = result.data ?? result;
  const target = ctx.target || {};
  const name = target.name || target.file || target.path || data.name || data.file || '';
  const fact = (labelEn, labelKo, value) => ({ labelEn, labelKo, value: String(value ?? '') });
  const event = (action, titleEn, titleKo, route, facts = [], displayName = name) => ({ kind: 'change', data: { domain: 'assets', action, titleEn, titleKo, target: displayName, route, detail: { facts, errors: [] } } });
  const sourceFacts = () => target.path || data.path ? [fact('Folder', '폴더', target.path || data.path)] : [];
  const gallery = target.mediaType==='video'?'#assets/videos':target.mediaType==='audio'?'#assets/music':'#assets/images', models = '#assets/models';
  let match;

  if ((path === '/api/model-actions/watch' && method === 'PUT') || ((match = path.match(/^\/api\/gallery\/sources\/[^/]+\/watch$/)) && method === 'POST')) {
    if (typeof body.enabled !== 'boolean') return null;
    if (previous?.enabled === body.enabled && (body.debounceMs === undefined || previous.debounceMs === body.debounceMs)) return null;
    return event('folder-watch', body.enabled ? 'Folder watching enabled' : 'Folder watching disabled', body.enabled ? '폴더 변경 감지 켜기' : '폴더 변경 감지 끄기', match ? gallery : models, sourceFacts());
  }
  if (/^\/api\/civitai\/source-sync(?:\/[^/]+)?$/.test(path) && method === 'POST' && ['enable', 'disable'].includes(body.action)) {
    const enabled = body.action === 'enable';
    if (previous?.enabled === enabled) return null;
    const count = Array.isArray(body.sourceIds) ? new Set(body.sourceIds).size : 1;
    return event('folder-auto-sync', enabled ? 'Automatic model sync enabled' : 'Automatic model sync disabled', enabled ? '모델 자동 동기화 켜기' : '모델 자동 동기화 끄기', models, [...sourceFacts(), fact('Folders', '폴더 수', count)]);
  }
  if (/^\/api\/models\/[^/]+\/record$/.test(path) && method === 'DELETE' && data.removed === true) {
    return event('missing-record-removed', 'Missing model record removed', '누락된 모델 기록 삭제', models, target.path ? [fact('Recorded file', '기록된 파일', target.path)] : []);
  }
  if (/^\/api\/gallery\/images\/[^/]+\/record$/.test(path) && method === 'DELETE' && data.removed === true) {
    return event('missing-record-removed', 'Missing media record removed', '없는 파일의 자산 기록 삭제', gallery, target.path ? [fact('Recorded file', '기록된 파일', target.path)] : []);
  }
  if ((match = path.match(/^\/api\/gallery\/images\/([^/]+)\/(favorite|collections)$/)) && method === 'POST') {
    if (match[2] === 'favorite') {
      if (previous?.favorite === Boolean(data.favorite)) return null;
      return event('image-favorite', data.favorite ? 'Media added to favorites' : 'Media removed from favorites', data.favorite ? '미디어 즐겨찾기 추가' : '미디어 즐겨찾기 해제', gallery + '?asset=' + encodeURIComponent(match[1]));
    }
    return event('image-collections', 'Media collection membership changed', '미디어 컬렉션 변경', gallery + '?asset=' + encodeURIComponent(match[1]), [fact('Collections', '컬렉션 수', data.collections?.length || 0)]);
  }
  if (path === '/api/gallery/batch' && method === 'POST' && Number(data.updated) > 0) {
    const titles = body.action === 'favorite' ? body.favorite ? ['Media added to favorites', '미디어 즐겨찾기 추가'] : ['Media removed from favorites', '미디어 즐겨찾기 해제'] : body.action === 'collection' ? body.mode === 'add' ? ['Media added to collection', '컬렉션에 미디어 추가'] : ['Media removed from collection', '컬렉션에서 미디어 제거'] : null;
    if (!titles) return null;
    return event('media-batch-' + body.action, ...titles, gallery, [fact('Media items', '미디어 수', data.updated)]);
  }
  if (path === '/api/gallery/collections' && method === 'POST') return event('collection-created', 'Gallery collection created', '갤러리 컬렉션 생성', gallery, [], data.name || name);
  if (/^\/api\/gallery\/collections\/[^/]+$/.test(path) && method === 'DELETE' && data.removed === true) return event('collection-removed', 'Gallery collection removed', '갤러리 컬렉션 삭제', gallery);
  return null;
}
