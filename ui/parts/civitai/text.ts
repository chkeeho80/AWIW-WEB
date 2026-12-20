// The words of the Civitai windows (content ratings, add a creator to a feed) in English and Korean, under "civitaiWindows."
// in the app's one dictionary. Moved from the inline pairs of src/civitai-content-ratings.js and src/civitai-creator-actions.js
// (2026-12-20); the wording is theirs.
import { registerMessages, t } from '../../../shared/i18n.js';

registerMessages('civitaiWindows', {
  en: {
    close: 'Close', retry: 'Retry', saving: 'Saving…', chooseRatings: 'Choose ratings',
    ratingsTitle: 'Choose what you see',
    ratingsIntro: 'One preference for Civitai Search, Curate, collections and remote previews. Your local Assets and Studio drafts are unchanged.',
    ratingsLegend: 'Show these ratings', ratingsAll: 'All ratings', ratingsLoadFailed: 'Could not load content ratings.',
    ratingsNote: 'Ratings come from Civitai. Previews without a clear rating appear only when all ratings are selected. Civitai account or regional restrictions may still apply.',
    ratingsLoading: 'Loading your preference…', ratingsPickOne: 'Select at least one rating', cancel: 'Cancel', later: 'Later', ratingsSave: 'Save preference',
    'rating-PG': 'General audience', 'rating-PG13': 'Mildly suggestive content', 'rating-R': 'Mature content', 'rating-X': 'Explicit content', 'rating-XXX': 'Highly explicit content',
    feedTitle: 'Add creator to feed', feedIntro: 'Choose a saved feed. Its other filters stay in effect. This is saved locally in AWIW.',
    feedLoading: 'Loading saved feeds…', feedNone: 'No saved feeds yet. Create one for this creator below.', favorite: 'Favorite',
    feedAlready: 'Already added', feedCreators: '{count} creators', feedNewName: 'New feed name', feedCreate: 'Create & add',
    feedNewNote: 'Only this creator · newest first · all time. You can adjust filters in Curate.', feedNew: '+ New feed for this creator',
    feedSaved: 'Creator saved to “{name}”.', feedAlreadyIn: 'This creator is already in that feed.', feedSaveFailed: 'Could not save the creator.',
  },
  ko: {
    close: '닫기', retry: '다시 시도', saving: '저장 중…', chooseRatings: '등급 선택',
    ratingsTitle: '표시할 콘텐츠 등급 선택',
    ratingsIntro: '검색, 큐레이트, 컬렉션과 Civitai 미리보기에 함께 적용됩니다. 로컬 자산과 스튜디오 초안에는 적용되지 않습니다.',
    ratingsLegend: '표시할 등급', ratingsAll: '모든 등급', ratingsLoadFailed: '콘텐츠 등급을 불러오지 못했습니다.',
    ratingsNote: 'Civitai에서 제공한 등급을 사용합니다. 등급이 불명확한 미리보기는 모든 등급을 선택했을 때만 표시됩니다. Civitai 계정이나 지역 제한은 별도로 적용될 수 있습니다.',
    ratingsLoading: '설정을 불러오는 중…', ratingsPickOne: '등급을 하나 이상 선택하세요', cancel: '취소', later: '나중에', ratingsSave: '설정 저장',
    'rating-PG': '전체 이용가', 'rating-PG13': '약한 수위의 표현', 'rating-R': '성인 대상 표현', 'rating-X': '노골적인 성인 표현', 'rating-XXX': '높은 수위의 성인 표현',
    feedTitle: '제작자를 피드에 추가', feedIntro: '저장된 피드를 선택하세요. 기존의 다른 필터는 그대로 적용되며, AWIW에 로컬로 저장됩니다.',
    feedLoading: '저장된 피드를 불러오는 중…', feedNone: '저장된 피드가 없습니다. 아래에서 이 제작자의 피드를 만드세요.', favorite: '즐겨찾기',
    feedAlready: '이미 추가됨', feedCreators: '제작자 {count}명', feedNewName: '새 피드 이름', feedCreate: '만들고 추가',
    feedNewNote: '이 제작자만 · 최신순 · 전체 기간. 필터는 큐레이트에서 변경할 수 있습니다.', feedNew: '+ 이 제작자의 새 피드',
    feedSaved: '“{name}” 피드에 제작자를 저장했습니다.', feedAlreadyIn: '이미 이 피드에 등록된 제작자입니다.', feedSaveFailed: '제작자를 저장하지 못했습니다.',
  },
});

export const tr = (key: string, values?: Record<string, string | number>) => t('civitaiWindows.' + key, values);
