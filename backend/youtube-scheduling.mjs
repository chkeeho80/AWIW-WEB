export const scheduleErrors = {
  youtube_schedule_invalid: [400, 'Enter a valid publication date and time. Times without an offset use KST.'],
  youtube_schedule_expired: [409, 'The publication time has passed or is too close to send safely. Choose a later time.'],
  youtube_schedule_ineligible: [409, 'Only a private video that has never been public can be scheduled.'],
  youtube_schedule_separate: [400, 'Change the schedule separately from other video metadata.'],
  youtube_schedule_missing: [409, 'This video has no publication schedule to cancel.'],
  youtube_schedule_rejected: [400, 'YouTube rejected this schedule. Check the time and whether the video has ever been public.'],
};

// A time without an offset is a Korean wall-clock time, regardless of the server timezone.
export function canonicalPublishAt(value) {
  if (typeof value !== 'string') return null;
  const parts = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(\.\d{1,3})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.exec(value);
  if (!parts) return null;
  const [, day, hour, minute, second = '00', fraction = '', offset = '+09:00'] = parts;
  const midnight = Date.parse(day + 'T00:00:00Z');
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return null;
  const instant = Date.parse(day + 'T' + hour + ':' + minute + ':' + second + fraction + offset);
  return Number.isFinite(instant) ? new Date(instant).toISOString() : null;
}

// Keep normalization independent of the clock: old cards and duplicate requests
// must still be readable after their approved publication time.
export function normalizeSchedule(action, input, error) {
  if (!Object.hasOwn(input, 'publishAt')) return;
  if (action === 'video_update') {
    if (Object.keys(input).some(key => !['videoId', 'publishAt'].includes(key))) throw error('youtube_schedule_separate');
    if (input.publishAt === null) return;
  } else if (action !== 'upload' || (input.privacyStatus !== undefined && input.privacyStatus !== 'private')) {
    throw error('youtube_schedule_ineligible');
  }
  const value = canonicalPublishAt(input.publishAt);
  if (!value) throw error('youtube_schedule_invalid');
  input.publishAt = value;
}

export function requireFuturePublication(value, now, error) {
  if (!canonicalPublishAt(value) || Date.parse(value) <= now) throw error('youtube_schedule_expired');
}

export function uploadMetadata(input) {
  const status = { privacyStatus: input.privacyStatus };
  if (input.madeForKids !== undefined) status.selfDeclaredMadeForKids = input.madeForKids;
  if (input.syntheticMedia !== undefined) status.containsSyntheticMedia = input.syntheticMedia;
  if (input.publishAt !== undefined) status.publishAt = input.publishAt;
  return { snippet: { title: input.title, description: input.description, tags: input.tags, categoryId: input.categoryId }, status };
}
