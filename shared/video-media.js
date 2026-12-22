export function safeVideoMediaUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/api/comfy/') || value.startsWith('//') || /[\\\u0000-\u001f]/.test(value)) return '';
  return value;
}


const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);

// Entry links carry a registered asset identity only. They never import a
// generation source, create an edit, or turn a media URL into an input path.
export const videoEditorAssetLeaf=assetId=>identifier(assetId)?'video?asset='+encodeURIComponent(assetId):'';
export function savedVideoMaterialAssetId(item){
  if(item?.mediaType!=='video')return '';
  const value=item.assetId||item.provenance?.assetId;
  return identifier(value)?value:'';
}

export function completedVideoDurationMs(job) {
  if(job?.status!=='complete')return null;
  const timestamp=value=>{
    if(typeof value!=='string')return NaN;
    const parts=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
    if(!parts)return NaN;
    const [,year,month,day,hour,minute,second]=parts.map(Number);
    if(month<1||month>12||day<1||day>new Date(Date.UTC(year,month,0)).getUTCDate()||hour>23||minute>59||second>59)return NaN;
    return Date.parse(value);
  };
  const start=timestamp(job.startedAt),end=timestamp(job.finishedAt);
  return Number.isFinite(start)&&Number.isFinite(end)&&end>=start?end-start:null;
}

export const videoFile = job => {const files=job?.files||[],playable=item=>(!item.type||item.type==='output')&&item.role!=='download'&&safeVideoMediaUrl(item.url)&&(/\.(mp4|webm|mov|avi)$/i.test(item.filename||'')||item.mimeType?.startsWith('video/'));return files.find(item=>item.role==='preview'&&playable(item))||files.find(playable);};
export const videoFileIndex=(job,file)=>Number.isInteger(file?.index)&&file.index>=0?file.index:(job?.files||[]).findIndex(item=>item.url===file?.url);

const finite = value => typeof value === 'number' && Number.isFinite(value);

export function safeVideoAudioUrl(value) {
  return typeof value === 'string' && /^\/api\/(?:comfy|gallery)\//.test(value) && !/[\\\u0000-\u001f]/.test(value) ? value : '';
}

export function videoAudioTimingIssue(track, duration) {
  const start = track.trimStart ?? 0, end = track.trimEnd ?? duration;
  if (!(start >= 0 && end > start && end <= duration + .01)) return 'invalidTiming';
  return (track.fadeIn || 0) + (track.fadeOut || 0) <= end - start + .0001 ? '' : 'invalidFades';
}

// The fades end with the audible portion of the soundtrack, including a shorter video.
export function videoAudioAtTime(track, timelineTime, timelineDuration) {
  if (!track || !finite(timelineTime) || !finite(timelineDuration)) return { active: false, time: 0, gain: 0 };
  const start = Number(track.trimStart) || 0, end = track.trimEnd ?? track.sourceInfo?.duration;
  const length = Math.max(0, Math.min(Number(end) - start, timelineDuration - (Number(track.offset) || 0)));
  const at = timelineTime - (Number(track.offset) || 0);
  if (!finite(length) || length <= 0 || at < 0 || at >= length) return { active: false, time: start, gain: 0 };
  let fadeIn = Math.max(0, Number(track.fadeIn) || 0), fadeOut = Math.max(0, Number(track.fadeOut) || 0);
  const sum = fadeIn + fadeOut; if (sum > length) { fadeIn *= length / sum; fadeOut *= length / sum; }
  const fade = Math.min(fadeIn ? at / fadeIn : 1, fadeOut ? (length - at) / fadeOut : 1, 1);
  return { active: true, time: start + at, gain: Math.max(0, Math.min(1, 10 ** ((track.volumeDb ?? -12) / 20) * fade)) };
}
