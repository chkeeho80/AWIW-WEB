export function safeVideoMediaUrl(value) {
  if (typeof value !== 'string' || !value.startsWith('/api/comfy/') || value.startsWith('//') || /[\\\u0000-\u001f]/.test(value)) return '';
  return value;
}


const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);

// Entry links carry a registered asset identity only. They never import a
// generation source, create an edit, or turn a media URL into an input path.
export const videoEditorAssetLeaf=assetId=>identifier(assetId)?'video?asset='+encodeURIComponent(assetId):'';

export const videoFile = job => {const files=job?.files||[],playable=item=>(!item.type||item.type==='output')&&item.role!=='download'&&safeVideoMediaUrl(item.url)&&(/\.(mp4|webm|mov|avi)$/i.test(item.filename||'')||item.mimeType?.startsWith('video/'));return files.find(item=>item.role==='preview'&&playable(item))||files.find(playable);};
export const videoFileIndex=(job,file)=>Number.isInteger(file?.index)&&file.index>=0?file.index:(job?.files||[]).findIndex(item=>item.url===file?.url);
