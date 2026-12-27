// Earlier pictures like what is being written, as every screen that floats them up shows them: three at a time, ready to be seen, and how each was made.
import { getLocale, koEn } from '../../shared/i18n.js';
import { thumbnail } from '../data/reminique.js';
import type { Earlier } from '../data/image-assistance.ts';

export const EARLIER_PAGE = 3;
export type EarlierShown = Earlier & { image: HTMLImageElement; ratio: number };
/** Loaded first, so that none is seen filling in; one that cannot be read is left out. */
export async function loadEarlier(items: Earlier[]): Promise<EarlierShown[]> {
  const rows = await Promise.all(items.map(async item => {
    const image = new Image(); image.src = thumbnail(item.id);
    try { await image.decode(); return { ...item, image, ratio: image.naturalWidth / image.naturalHeight }; } catch { return undefined; }
  }));
  return rows.filter(row => row !== undefined);
}
/** The page after (or before) the one that begins at `at`. */
export function turnPage(count: number, at: number, by: number, page = EARLIER_PAGE) {
  const last = Math.floor((count - 1) / page);
  return (Math.floor(at / page) + by + last + 1) % (last + 1) * page;
}
export const countText = (at: number, shown: number, total: number) => at ? koEn(`${at + 1}–${at + shown} / ${total}장`, `${at + 1}–${at + shown} of ${total}`) : koEn(`비슷한 그림 ${total}장`, `${total} like this`);
export function howMade(item: Pick<Earlier, 'steps' | 'cfg' | 'sampler' | 'loras'>, names: (files: string[]) => string[]) {
  const loras = item.loras.length ? 'LoRA ' + names(item.loras).join(', ') : koEn('LoRA 없이', 'No LoRA');
  return [item.steps && koEn(`${item.steps}단계`, `${item.steps} steps`), item.cfg && 'CFG ' + item.cfg, item.sampler, loras].filter(Boolean).join(' · ');
}
/** When it was made, as one would say it. */
export function madeWhen(at: number) {
  const when = new Date(at), today = new Date(), days = Math.round((new Date(today).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 864e5), ko = getLocale() === 'ko' ? 'ko' : 'en';
  const day = days < 2 ? new Intl.RelativeTimeFormat(ko, { numeric: 'auto' }).format(-days, 'day') : when.toLocaleDateString(ko, { ...(when.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }), month: 'long', day: 'numeric' });
  const hour = when.toLocaleTimeString(ko, { hour: 'numeric' });
  return koEn(`${day} ${hour}에 만듦`, `Made ${day}, ${hour}`);
}
export function earlierNotes({ missing, count, ready, byName }: Earlier) {
  return [count > 1 && koEn(`같은 글로 ${count}장`, `${count} from the same words`),
    !ready ? koEn('이 모델은 지금 없어요', 'This model is not here now') : missing.length ? koEn(`LoRA ${missing.length}개는 지금 없어 빼고 만들어요`, `Made without ${missing.length} LoRA${missing.length > 1 ? 's' : ''} no longer here`)
      : byName && koEn('이름이 같은 파일로 만들어요', 'Uses the file with the same name')].filter(Boolean).join(' · ');
}
/** Why its settings could not be had, or what of them is not here. */
export const noSettings = () => koEn('지금은 이 설정을 가져올 수 없어요. ComfyUI가 켜져 있는지 확인해 주세요.', 'These settings cannot be used now. Check that ComfyUI is on.');
export const absentText = (names: string[]) => koEn(`그때 쓴 ${names.join(', ')}은(는) 이 ComfyUI에 없어 기본값으로 바꿨어요.`, `${names.join(', ')} is not in this ComfyUI, so the default is used.`);
