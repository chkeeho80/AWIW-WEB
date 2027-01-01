// The words My channel says in more than one place.
import { getLocale, koEn as L } from '../../../shared/i18n.js';

const locale = () => getLocale() === 'ko' ? 'ko-KR' : 'en-US';
export const number = (value: string | number | null | undefined) => value === null || value === undefined ? '–' : new Intl.NumberFormat(locale()).format(Number(value));
export const dayOf = (iso: string) => new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(new Date(iso));
export const momentOf = (iso: string) => new Intl.DateTimeFormat(locale(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));
export const lengthOf = (seconds: number | null | undefined) => seconds ? `${Math.floor(seconds / 60)}:${String(Math.round(seconds) % 60).padStart(2, '0')}` : '';
/** "Name | what it is" is written large as the name alone; small names go without pictographs too. */
export const shortTitle = (title: string) => title.split('|')[0]!.trim() || title;
export const plainTitle = (title: string) => shortTitle(title).replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '').trim() || title;
export const restOfTitle = (title: string) => title.split('|').slice(1).join('|').trim();

const CATEGORY: Record<string, [string, string]> = { 10: ['음악', 'music'], 1: ['영화·애니메이션', 'film & animation'], 24: ['엔터테인먼트', 'entertainment'], 22: ['인물·블로그', 'people & blogs'], 23: ['코미디', 'comedy'], 27: ['교육', 'education'] };
export const categoryName = (id: string) => CATEGORY[id] ? L(...CATEGORY[id]) as string : '';
export const privacyName = (id: string) => ({ public: L('공개', 'Public'), unlisted: L('일부 공개', 'Unlisted'), private: L('비공개', 'Private'), scheduled: L('예약', 'Scheduled') }[id] ?? id) as string;

const WHY: Record<string, () => string> = {
  youtube_auth_required: () => L('Google에 다시 연결해야 해요.', 'Connect to Google again.'), youtube_network: () => L('Google에 닿지 못했어요. 인터넷 연결을 봐 주세요.', 'Google could not be reached. Check the internet connection.'),
  youtube_read_timeout: () => L('YouTube가 제때 답하지 않았어요.', 'YouTube did not answer in time.'), youtube_quota_exceeded: () => L('오늘 YouTube에 물을 수 있는 횟수를 다 썼어요. 내일 다시 돼요.', 'Today’s YouTube requests are used up. It works again tomorrow.'),
  youtube_scope_required: () => L('설정의 YouTube에서 이 일을 허용해 주세요.', 'Allow this under YouTube in Settings.'), youtube_permission_denied: () => L('이 계정으로는 할 수 없어요.', 'This account cannot do that.'),
  youtube_api_disabled: () => L('Google Cloud에서 YouTube API를 켜 주세요.', 'Turn on the YouTube API in Google Cloud.'), youtube_connection_busy: () => L('먼저 보낸 것이 끝나야 해요.', 'What was sent before has to finish first.'),
  youtube_schedule_expired: () => L('예약 시각이 지났거나 너무 가까워요.', 'That time has passed or is too close.'), youtube_schedule_ineligible: () => L('한 번도 공개한 적 없는 비공개 영상만 예약할 수 있어요.', 'Only a private video that was never public can be scheduled.'),
  youtube_schedule_rejected: () => L('YouTube가 이 예약을 받지 않았어요. 전에 공개한 적이 있는지 봐 주세요.', 'YouTube refused this time. Check whether the video was public before.'),
  youtube_asset_changed: () => L('확인한 뒤에 영상 파일이 바뀌었어요.', 'The video file changed after it was checked.'), youtube_asset_invalid: () => L('이 영상 파일을 읽지 못했어요.', 'This video file could not be read.'),
  youtube_upload_expired: () => L('올리다 멈춘 영상을 YouTube가 더는 갖고 있지 않아요. 다시 올려 주세요.', 'YouTube no longer keeps this unfinished upload. Upload it again.'),
};
WHY.youtube_reauthorization_required = WHY.youtube_auth_required!; WHY.youtube_network_error = WHY.youtube_network!; WHY.youtube_scope_mismatch = WHY.youtube_scope_required!; WHY.youtube_insufficient_scope = WHY.youtube_scope_required!; WHY.youtube_job_busy = WHY.youtube_connection_busy!;
/** Why YouTube said no, where there is a word for it. */
export const whyOf = (code: string | null | undefined) => WHY[code ?? '']?.() ?? '';
