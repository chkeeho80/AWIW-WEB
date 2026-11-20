import * as z from 'zod/v4';

const time = z.string().max(35).regex(/^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d{1,3})?)?(?:Z|[+-]\d\d:\d\d)?$/);
export const uploadPublishAt = time.optional().describe('Future public release time for a private upload. YYYY-MM-DDTHH:mm without an offset uses Korea time (KST, UTC+09:00); RFC 3339 offsets and Z are also accepted. Omission leaves the selected visibility unscheduled.');
export const editPublishAt = time.nullable().optional().describe('Send only videoId and publishAt to set or replace the public release time of a never-published private video. A time without an offset uses KST. Explicit null cancels the schedule and keeps the video private. Omission preserves it.');
export const reviewedPublishAt = time.nullable().optional();

export function cardKst(value) {
  if (value == null) return '예약 없음';
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return '시각 확인 필요';
  return new Date(time + 9 * 3600000).toISOString().replace('T', ' ').replace(/(?:\.000)?Z$/, '') + ' KST';
}
