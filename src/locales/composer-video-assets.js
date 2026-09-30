import { registerMessages } from '../i18n.js';
registerMessages('videoAssets', {
  en: {
    title: 'Add videos from assets', help: 'Add existing videos to your project’s clip bin, then arrange them on the timeline. Originals stay in their registered folders.',
    done: 'Done', search: 'Search videos', loading: 'Loading videos…', empty: 'No videos found. Register a folder containing videos in Assets → Videos.', noMatches: 'No videos match this search.', loadFailed: 'Videos could not be loaded. Try again.',
    unavailable: 'Original file is unavailable', add: 'Add to clips', adding: 'Checking video…', added: 'Added', addedNotice: 'Added {name} to clips.', previous: 'Previous', next: 'Next', range: '{first}–{last} of {total}',
  },
  ko: {
    title: '자산에서 영상 추가', help: '비디오 자산을 프로젝트 클립 목록에 추가한 뒤 타임라인에 배치하세요. 원본은 등록된 폴더에 그대로 유지돼요.',
    done: '완료', search: '영상 검색', loading: '영상 불러오는 중…', empty: '영상이 없어요. 자산 → 비디오에서 영상이 있는 폴더를 등록하세요.', noMatches: '검색에 맞는 영상이 없어요.', loadFailed: '영상을 불러오지 못했어요. 다시 시도하세요.',
    unavailable: '원본 파일을 사용할 수 없어요', add: '클립에 추가', adding: '영상 확인 중…', added: '추가됨', addedNotice: '{name}을 클립 목록에 추가했어요.', previous: '이전', next: '다음', range: '{first}–{last} / {total}',
  },
});
