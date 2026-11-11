import * as z from 'zod/v4';

const videoId = z.string().regex(/^[A-Za-z0-9_-]{11}$/);
const date = z.string().max(40).refine(value => Number.isFinite(Date.parse(value)));
const integerText = z.string().regex(/^(?:0|[1-9]\d{0,19})$/).refine(value => /^(?:0|[1-9]\d{0,19})$/.test(value) && BigInt(value) <= 18446744073709551615n).nullable();
const failureReasons = ['other', 'streamingFailed', 'transcodeFailed', 'uploadFailed', 'codec', 'conversion', 'emptyFile', 'invalidFile', 'tooSmall', 'uploadAborted', 'claim', 'copyright', 'duplicate', 'inappropriate', 'legal', 'length', 'termsOfUse', 'trademark', 'uploaderAccountClosed', 'uploaderAccountSuspended'];
const notices = ['processing_progress_is_estimate', 'source_resolution_is_input_only', 'hd_definition_does_not_confirm_4k', '4k_rendition_readiness_not_exposed', 'processing_details_not_returned', 'processing_information_terminated', 'processing_state_conflict', 'processing_progress_inconsistent', 'source_resolution_not_returned', 'failure_reason_not_returned'];
const pick = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] !== undefined).map(key => [key, value[key]]));
const processingSchema = z.strictObject({
  status: z.literal('available'), videoId, channelId: z.string().regex(/^UC[A-Za-z0-9_-]{22}$/), checkedAt: date,
  uploadStatus: z.enum(['deleted', 'failed', 'processed', 'rejected', 'uploaded']).nullable(),
  processingStatus: z.enum(['processing', 'succeeded', 'failed', 'terminated']).nullable(), processingComplete: z.boolean().nullable(),
  processingProgress: z.strictObject({ partsProcessed: integerText, partsTotal: integerText, timeLeftMs: integerText, percent: z.number().finite().min(0).max(100).nullable() }).nullable(),
  sourceResolution: z.strictObject({ width: z.number().int().min(1).max(4294967295), height: z.number().int().min(1).max(4294967295), ultraHdInput: z.boolean() }).nullable(),
  definition: z.enum(['hd', 'sd']).nullable(),
  failureReason: z.enum(failureReasons).nullable(), notices: z.array(z.enum(notices)).max(notices.length),
});

// Processing is optional observation, never approval or proof of another write.
// A bad/missing observation cannot revoke an already confirmed upload receipt.
export function publicYouTubeCardProcessing(value, expectedVideoId) {
  if (value === undefined) return undefined;
  const expected = videoId.safeParse(expectedVideoId);
  if (!expected.success) return undefined;
  const unavailable = { status: 'unavailable', videoId: expectedVideoId };
  if (value?.status !== 'available' || value.videoId !== expectedVideoId) return unavailable;
  const parsed = processingSchema.safeParse(pick(value, ['status', 'videoId', 'channelId', 'checkedAt', 'uploadStatus', 'processingStatus', 'processingComplete', 'processingProgress', 'sourceResolution', 'definition', 'failureReason', 'notices']));
  if (!parsed.success) return unavailable;
  const result = parsed.data;
  const positive = result.processingStatus === 'succeeded' || result.uploadStatus === 'processed';
  const negative = ['processing', 'failed'].includes(result.processingStatus) || ['deleted', 'failed', 'rejected'].includes(result.uploadStatus);
  if (result.processingComplete !== (positive && negative ? null : positive ? true : negative ? false : null)) return unavailable;
  result.url = 'https://www.youtube.com/watch?v=' + encodeURIComponent(expectedVideoId);
  result.ultraHdReady = null;
  result.ultraHdReadiness = 'not_exposed_by_youtube_data_api';
  return result;
}

// Shared inline source keeps both independently sandboxed card documents on the
// same observation-only display and polling contract. It has no network code.
export const YOUTUBE_PROCESSING_CARD_CSS = '.processing{margin-top:12px;padding-top:11px;border-top:1px solid light-dark(#e5e5e5,#424242)}.processing-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;margin:0}.processing-detail{font-size:11px;line-height:1.55;color:light-dark(#666,#bbb);margin:5px 0 0}.processing.failed .processing-heading{color:light-dark(#92551c,#efbe87)}.processing.succeeded .processing-heading{color:light-dark(#427224,#b7dc88)}.processing progress{margin-top:7px}';
export const YOUTUBE_PROCESSING_CARD_SCRIPT = `
function processingSnapshot(value,expected){if(!value||typeof value!=='object'||value.videoId!==expected)return null;if(value.status==='unavailable')return {status:'unavailable',videoId:expected};if(value.status!=='available'||!['processing','succeeded','failed','terminated',null].includes(value.processingStatus)||!['deleted','failed','processed','rejected','uploaded',null].includes(value.uploadStatus))return {status:'unavailable',videoId:expected};return value}
function youtubeProcessingPending(value){return value?.status==='available'&&value.processingStatus==='processing'&&!['failed','rejected','deleted'].includes(value.uploadStatus)}
function youtubeProcessingSection(value,expected,element){const p=processingSnapshot(value,expected);if(!p)return null;const failed=p.processingStatus==='failed'||['failed','rejected','deleted'].includes(p.uploadStatus),ready=p.processingComplete===true&&!failed;const section=element('section','processing '+(failed?'failed':ready?'succeeded':'pending')),heading=element('p','processing-heading');let title=p.status!=='available'?'처리 상태 확인 필요':p.uploadStatus==='deleted'?'YouTube 영상 삭제됨':failed?'YouTube 처리 실패':ready?'YouTube 처리 완료':youtubeProcessingPending(p)?'YouTube 처리 중':p.processingStatus==='terminated'?'처리 정보 제공 종료':'처리 상태 확인 필요';heading.append(element('strong','',title));const percent=p.processingProgress?.percent;if(youtubeProcessingPending(p)&&typeof percent==='number'&&Number.isFinite(percent)&&percent>=0&&percent<=100)heading.append(element('span','',Math.floor(percent)+'%'));section.append(heading);if(youtubeProcessingPending(p)){const progress=element('progress');progress.setAttribute('aria-label','YouTube 처리 진행률');if(typeof percent==='number'&&Number.isFinite(percent)&&percent>=0&&percent<=100){progress.max=100;progress.value=percent}section.append(progress)}const size=p.sourceResolution;if(size&&Number.isInteger(size.width)&&Number.isInteger(size.height)&&size.width>0&&size.height>0)section.append(element('p','processing-detail','업로드 원본 · '+size.width+' × '+size.height+(size.ultraHdInput?' · 4K 원본':'')));section.append(element('p','processing-detail','4K 출력 준비 여부는 YouTube API로 확인할 수 없습니다.'));if(failed)section.append(element('p','processing-detail','영상 전송은 완료됐습니다. 같은 영상을 다시 업로드하지 말고 YouTube Studio에서 처리 상태를 확인하세요.'));else if(p.status==='unavailable')section.append(element('p','processing-detail','영상 전송은 완료됐습니다. 상태 확인으로 다시 조회할 수 있습니다.'));return section}
`;
