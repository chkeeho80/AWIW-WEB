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
