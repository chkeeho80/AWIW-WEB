// The window before anything is sent to YouTube: what it is for and exactly what will be sent. Only "Send" approves it.
import { html, nothing } from 'lit';
import { koEn as L } from '../../../shared/i18n.js';
import '../../parts/dialog/dialog.ts';
import { answer, type Sending } from './sending.ts';
import { categoryName, momentOf, number, privacyName } from './words.ts';

type Review = { target?: { channel?: { title?: string }; before?: { snippet?: { title?: string }; status?: { publishAt?: string } } }; asset?: { filename?: string; bytes?: number } };
const NAMES: Record<string, [string, string]> = { title: ['제목', 'Title'], description: ['설명', 'Description'], tags: ['태그', 'Tags'], privacyStatus: ['공개 범위', 'Visibility'], publishAt: ['공개되는 때', 'Goes public'],
  categoryId: ['카테고리', 'Category'], madeForKids: ['아동용', 'Made for kids'], syntheticMedia: ['AI로 만듦', 'Made with AI'] };

export function reviewWindow(now: Sending | null, close: () => void) {
  const receipt = now?.receipt;
  if (!now || now.state !== 'review' || !receipt) return nothing;
  const { publishAt, privacyStatus, ...rest } = receipt.arguments ?? {}, { target, asset } = (receipt.review ?? {}) as Review, uploads = now.step.tool === 'awiw_youtube_video_upload', release = typeof publishAt === 'string' ? publishAt : '';
  const input: Record<string, unknown> = { ...rest, ...(release ? {} : { privacyStatus }), publishAt };
  const say = (key: string, value: unknown) => key === 'publishAt' ? release ? momentOf(release) : L('예약을 지우고 비공개로 둠', 'Release time removed, stays private') : key === 'privacyStatus' ? privacyName(String(value)) : key === 'categoryId' ? categoryName(String(value)) || String(value)
    : Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? value ? L('예', 'Yes') : L('아니요', 'No') : String(value);
  const about = uploads ? [[L('채널', 'Channel'), target?.channel?.title], [L('파일', 'File'), asset?.filename && `${asset.filename} · ${number(Math.round((asset.bytes ?? 0) / 1048576))} MB`]] : [[L('영상', 'Video'), target?.before?.snippet?.title]];
  return html`<awiw-dialog open size="small" heading=${uploads ? L('YouTube에 올릴까요?', 'Upload to YouTube?') : L('YouTube에 이렇게 바꿀까요?', 'Change this on YouTube?')} close-label=${L('닫기', 'Close')} ?busy=${now.answering} @awiw-close=${close}>
    <div class="review"><dl>${[...about, ...Object.entries(input).filter(([key, value]) => NAMES[key] && value !== undefined && value !== '' && !(Array.isArray(value) && !value.length && uploads)).map(([key, value]) => [L(...NAMES[key]!), say(key, value)])]
      .filter(([, value]) => value !== undefined).map(([name, value]) => html`<div><dt>${name}</dt><dd>${value || L('비움', 'Emptied')}</dd></div>`)}</dl>
      <footer><button type="button" class="primary" autofocus data-answer="approve" ?disabled=${now.answering || !receipt.digest || !receipt.review} @click=${() => void answer('approve')}>${uploads ? L('올리기', 'Upload') : L('보내기', 'Send')}</button>
        <button type="button" class="quiet" data-answer="deny" ?disabled=${now.answering} @click=${() => void answer('deny')}>${L('보내지 않기', 'Do not send')}</button></footer></div></awiw-dialog>`;
}
