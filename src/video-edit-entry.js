import {t,registerMessages} from '../shared/i18n.js';
import {renderIcon} from './icons.js';
import {workEscape} from './composer-workbar.js';

registerMessages('videoEditEntry',{en:{open:'Edit video'},ko:{open:'영상 편집'}});
const identifier=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);

// Entry links carry a registered asset identity only. They never import a
// generation source, create an edit, or turn a media URL into an input path.
export const videoEditorAssetRoute=assetId=>identifier(assetId)?'#edit/video?asset='+encodeURIComponent(assetId):'';
export function renderVideoEditorLink(assetId,{className=''}={}){
  const href=videoEditorAssetRoute(assetId);if(!href)return '';
  return '<a class="button'+(className?' '+workEscape(className):'')+'" href="'+href+'" data-edit-video-asset="'+workEscape(assetId)+'">'+renderIcon('sliders-horizontal',{size:15})+'<span>'+workEscape(t('videoEditEntry.open'))+'</span></a>';
}
export function savedVideoMaterialAssetId(item){
  if(item?.mediaType!=='video')return '';
  const value=item.assetId||item.provenance?.assetId;
  return identifier(value)?value:'';
}
