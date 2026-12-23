import { composerHint } from './composer-hints.js';
import { koEn } from './i18n.js';
import { videoDecodingSelection } from './composer-video-decoding.js';
import { videoReferenceIds } from './video-references.js';
import { videoDurationOptions } from './composer-video-duration.js';
import { videoModelChoices } from './composer-video-models.js';
import { videoSamplingInfo } from './composer-video-settings.js';
export function videoSetupReason(state,item,referenceSource,tr){
    const settings=item.settings;
    if(settings.recipeId==='minimax-h3-ref2va')return tr('retiredRef2va');
    const selected=state.catalog?.recipes?.find(value=>value.id===settings.recipeId);
    if(!selected?.available)return composerHint(selected)||tr('unavailable');
    if(!videoDecodingSelection(selected,settings).supported)return tr('decodingUnavailable');
    const labels={primary:'modelName',secondary:'lowNoiseModelName',textEncoder:'encoderName',projection:'projection',vae:'vaeName',audioVae:'audioVaeName',videoDecoder:'videoDecoderName'};
    const missing=videoModelChoices(selected,settings).current.missingFields.map(key=>tr(labels[key]));
    if(missing.length)return tr('generationMissingModels',{fields:missing.join(', ')});
    if(videoModelChoices(selected,settings).current.conflictingFields.length)return tr('wanModelPair');
    const sampling=videoSamplingInfo(settings,selected,tr,composerHint);if(sampling?.reason)return sampling.reason;
    if(settings.generateAudio&&(!selected.audioSupport?.available||!selected.models?.audioVaes?.includes(settings.models?.audioVae)))return composerHint(selected.audioSupport)||tr('audioUnavailable');
    if(!videoDurationOptions(selected,settings).current.valid)return koEn('현재 입력 범위 밖','Outside current input limits');
    if(settings.mode==='image'&&!item?.continuation&&(!settings.sourceId||item?.id===state.sceneId&&!state.source))return tr('imageRequired');
    if(settings.lastSourceId&&(settings.mode!=='image'||selected.supportsLastFrame!==true||item?.id===state.sceneId&&state.lastSource?.id!==settings.lastSourceId))return tr('endingImageUnavailable');
    if(settings.mode==='reference'){
      if(!settings.referenceSourceIds?.length&&!settings.referenceVideoSourceIds?.length)return tr(settings.recipeId==='fasth3-omni'?'referenceVisualRequired':'referencesRequired');
      if(item?.id===state.sceneId&&videoReferenceIds(settings).some(id=>!referenceSource(id)))return tr('referenceMissing');
      if(settings.guideSourceId&&item?.id===state.sceneId&&state.guideSource?.id!==settings.guideSourceId)return tr('referenceGuideUnavailable');
    }
    if(selected.limits?.maxPixels&&settings.width*settings.height>selected.limits.maxPixels)return tr('resolutionLimit',{grid:selected.limits.width.step,pixels:selected.limits.maxPixels.toLocaleString(),edge:selected.limits.width.max});
    return '';
  }
