// The Updates screen's words in English and Korean under "civitaiUpdates." in the app's one dictionary. Moved from the
// inline pairs of src/civitai-updates-view.js (2026-12-20); the wording is theirs.
import { getLocale, registerMessages, t } from '../../../shared/i18n.js';

registerMessages('civitaiUpdates', {
  en: {
    'source-all': 'All', 'source-changelog': 'Changelog', 'source-announcement': 'Announcements', 'source-justmaier': 'JustMaier',
    'source-civitaiofficial': 'CivitaiOfficial', 'source-articles': 'Official article',
    eyebrow: 'Civitai news', reading: 'Reading the news…', newCount: '{count} new', found: '{count} found', nothingNew: 'Nothing new',
    since: 'since you were last here before today, on {date}', lastWeek: 'in the last 7 days',
    showingOnly: 'Showing only', showEverything: 'Show everything',
    allHere: 'Everything posted {window} is on this one page.', noneHere: 'Nothing was posted {window}. What you have seen before is below.',
    new: 'New', pinned: 'Pinned', notSaved: 'Not saved yet', topic: 'Topic', topics: 'Topics',
    topicsCount: '{count} topics · pick one to see only its news', anyTopic: 'Any topic',
    readAgain: 'Read the saved list again', unreachable: 'New posts could not be fetched. The {count} saved posts can still be read.', skipped: '{count} posts were left out: Civitai sent them in a form the app does not know.', tryAgain: 'Try again',
    readingCivitai: 'Reading Civitai…', noMatch: 'No saved news matches this.', noneSaved: 'No news saved yet. Fetch it once.', fetchNews: 'Fetch the news',
    seenBefore: 'From here on, what you have seen before', lastChecked: 'Last checked {time}',
    archived: 'Article text saved on this PC {archived} / {count}', archiving: ' · saving {count} more', offline: 'Saved news can be read without the internet.',
    readingSaved: 'Reading saved news…', checking: 'Checking Civitai…', fetching: 'Fetching…', fetchNew: 'Fetch new posts',
    bringing: 'Bringing the text…', notSavedText: 'The text has not been saved yet. Use “Fetch this post again”.',
    changed: 'This post changed on Civitai. You are reading the text saved earlier.', readLatest: 'Read the latest text',
    edited: 'Edited {date}', showingSaved: 'Showing the saved text.', mediaHidden: 'Some pictures in this post are hidden by your content rating choice.',
    noText: 'This post has no text.', truncated: 'This long post was shortened when it was saved on this PC.', textSaved: 'Text saved {time}',
    savedBelow: 'The saved text is still below.', next: 'Next', nextNew: 'new', inThisPost: 'In this post', contents: 'Contents of this post',
    back: 'Back to the front page', fetchPost: 'Fetch this post again', openCivitai: 'Open on Civitai',
    showing: 'Showing', ratingsTitle: 'Choose which content ratings to show', sources: 'Where the news comes from',
    find: 'Find in titles and saved text', findPlaceholder: 'Find in titles and saved text', post: 'Post',
  },
  ko: {
    'source-all': '전체', 'source-changelog': '변경 기록', 'source-announcement': '공지', 'source-justmaier': 'JustMaier 글',
    'source-civitaiofficial': 'CivitaiOfficial 글', 'source-articles': '공식 글',
    eyebrow: 'Civitai 소식', reading: '소식을 불러오는 중…', newCount: '새 소식 {count}개', found: '찾은 글 {count}개', nothingNew: '새 소식 없음',
    since: '오늘 이전에 마지막으로 들른 {date} 뒤로', lastWeek: '최근 7일 동안',
    showingOnly: '이것만 보는 중', showEverything: '전부 보기',
    allHere: '{window} 올라온 글이 이 한 장에 다 있습니다.', noneHere: '{window} 올라온 글이 없습니다. 전에 보신 글은 아래에 있습니다.',
    new: '새 글', pinned: '고정', notSaved: '아직 저장 안 됨', topic: '주제', topics: '주제',
    topicsCount: '주제 {count}개 · 고르면 그 주제의 글만 봅니다', anyTopic: '아무 주제나',
    readAgain: '저장된 목록 다시 읽기', unreachable: '새 글을 받지 못했습니다. 저장된 {count}개는 계속 읽을 수 있습니다.', skipped: '글 {count}개는 앱이 모르는 형식이라 빼고 보여 드려요.', tryAgain: '다시 시도',
    readingCivitai: 'Civitai에서 읽어오는 중…', noMatch: '여기에 맞는 저장된 소식이 없습니다.', noneSaved: '저장된 소식이 아직 없습니다. 한 번 받아오세요.', fetchNews: '소식 받아오기',
    seenBefore: '여기부터는 전에 보신 글', lastChecked: '마지막 확인 {time}',
    archived: '이 PC에 저장된 글 본문 {archived} / {count}', archiving: ' · {count}개 저장 중', offline: '저장된 글은 인터넷 없이도 읽을 수 있습니다.',
    readingSaved: '저장된 소식을 읽는 중…', checking: 'Civitai 확인 중…', fetching: '받아오는 중…', fetchNew: '새 글 받아오기',
    bringing: '본문을 불러오는 중…', notSavedText: '아직 저장되지 않은 본문입니다. “이 글 다시 받기”를 눌러 보세요.',
    changed: 'Civitai에서 글이 바뀌었습니다. 전에 저장한 본문을 보고 있습니다.', readLatest: '새 본문 읽기',
    edited: '수정 {date}', showingSaved: '저장한 본문을 보여 드립니다.', mediaHidden: '콘텐츠 등급 설정에 따라 일부 그림을 숨겼습니다.',
    noText: '본문 글이 없는 소식입니다.', truncated: '긴 글이라 이 PC에는 일부만 저장했습니다.', textSaved: '본문 저장 {time}',
    savedBelow: '저장된 본문은 아래에 그대로 있습니다.', next: '다음 글', nextNew: '새 글', inThisPost: '이 글의 차례', contents: '글 차례',
    back: '첫 장으로', fetchPost: '이 글 다시 받기', openCivitai: 'Civitai에서 열기',
    showing: '보는 등급', ratingsTitle: '표시할 콘텐츠 등급 고르기', sources: '소식 출처',
    find: '제목과 저장된 본문에서 찾기', findPlaceholder: '제목 · 저장된 본문에서 찾기', post: '글 본문',
  },
});

export const tr = (key: string, values?: Record<string, string | number>) => t('civitaiUpdates.' + key, values);
/** The source's name; an unknown source shows its own id. */
export const sourceLabel = (source: string) => { const key = 'civitaiUpdates.source-' + source, text = t(key); return text === key ? source : text; };
const locale = () => getLocale() === 'ko' ? 'ko-KR' : 'en-US';
const valid = (value: string | undefined): value is string => Boolean(value) && Number.isFinite(Date.parse(value!));
export const shortDate = (value: string | undefined) => valid(value) ? new Date(value).toLocaleDateString(locale(), { month: 'short', day: 'numeric' }) : '—';
export const dateTime = (value: string | undefined) => valid(value) ? new Date(value).toLocaleString(locale(), { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
export const monthLabel = (value: string | undefined) => valid(value) ? new Date(value).toLocaleDateString(locale(), { year: 'numeric', month: 'long' }) : '—';
