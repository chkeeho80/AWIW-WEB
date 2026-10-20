const stages = [
  ['metadata', 'Metadata', '메타데이터'], ['thumbnails', 'Thumbnails', '썸네일'],
  ['search', 'Search index', '검색 색인'], ['relations', 'Related assets', '관련 자산'],
];

// Old Activity rows already retain these stage facts. Project a useful card
// summary without rewriting their recorded outcome or loading full error logs.
export function scanStatusSummary({ progress, facts = [] } = {}) {
  const recordedFacts=Array.isArray(facts)?facts:[];
  const failed = stages.flatMap(([key, en, ko]) => {
    const value = recordedFacts.find(fact => fact?.labelEn === key || fact?.labelEn === en)?.value;
    const count = Number(/\((\d+) failed\)/.exec(String(value || ''))?.[1] || 0);
    return count ? [{ key, en, ko, count }] : [];
  });
  if (!failed.length) return {};
  const indexed = progress?.unit === 'files' && Number(progress.total) > 0 && Number(progress.completed) >= Number(progress.total);
  const prefixEn = indexed ? 'File indexing complete' : 'File preparation needs attention';
  const prefixKo = indexed ? '파일 색인 완료' : '파일 준비 확인 필요';
  return {
    messageEn: `${prefixEn} · ${failed.map(stage => `${stage.en.toLowerCase()}: ${stage.count} failed`).join(' · ')}`,
    messageKo: `${prefixKo} · ${failed.map(stage => `${stage.ko} ${stage.count}개 실패`).join(' · ')}`,
  };
}
