// What the Create, Edit, Library and Synavique screens in ui/ get from the parts that still live in src/.
// Loaded with the first of those screens, not with the shell.
import {svg} from 'lit';
import {unsafeSVG} from 'lit/directives/unsafe-svg.js';
import {escapeHtml} from '../shared/html-escape.js';
import {koEn} from '../shared/i18n.js';
import {modelHubTarget} from '../shared/model-hub-address.js';
import {imageGenerationSettings} from '../shared/image-generation-settings.js';
import {createCharacterStudioApi} from '../shared/character-studio-api.js';
export {carryLight, leaveLight} from '../ui/parts/create/stage.ts';
import '../shared/locales/image-edit-source-picker.js';
import '../shared/locales/library-canvas.js';
import {createImageEditSourcePicker} from '../ui/parts/asset-picker/index.ts';
import * as character from './character-edit-session.js';
import {environmentList} from '../ui/data/comfy-environments.ts';
import {builtinPreparationHint, readBuiltinPreparation} from '../shared/comfy-preparation.js';
import {createCharacterDeletionDialog} from './character-delete-dialog.js';
import {sourceProgress} from './asset-progress.js';
import {relatedPreviewUrl} from './related-assets.js';
import {iconPath} from './icons.js';
import {memoryIcon, openReminique} from './reminique.js';
import {createWorkControls} from './reminique-work-controls.js';
import {chooseOnePicture, takeOnePicture} from './reminique-one-picture.js';
import {rememberPictureReview, showPictureReview} from './reminique-picture-evaluation.js';
import {mountAssistantPairs} from './reminique-prompt-pair.js';
import {pictureChoice,pictureWriter,reviewCues,reviewLabel,showPictureReview as reviewJob,writerLabel} from './reminique-picture-review.js';
import {variationPicker} from './reminique-variation.js';
import {createDirectorRecall} from './reminique-director.js';

const fetcher=(...args)=>fetch(...args);
// The shell reads the environment list again and again: a screen hears of it only when an engine came, went or changed.
function watch(notify,signal){
  const stamp=data=>JSON.stringify(data.items.map(row=>[row.id,row.runtimeState,row.connection]));
  let known=environmentList.get().loaded?stamp(environmentList.get()):undefined;
  const stop=environmentList.subscribe(data=>{if(data.error)return;const next=stamp(data),changed=known!==undefined&&next!==known;known=next;if(changed)notify();});
  signal.addEventListener('abort',stop,{once:true});
}
const hubBundle={'moss-reference-edit':'moss-image-edit','flux3-reference-edit':'flux3-image-klein','native-inpaint':'qwen-image-2.1-fun-union'};

/** Create and Edit. `surface` names the work to Reminique; it follows picture, video, video edit, music and voice. */
export const workContext=(shell,surface)=>({...shell,fetcher,storage:localStorage,sessionStorage,iconPath,watch,
  workControls:createWorkControls(surface),
  preparation:value=>builtinPreparationHint(readBuiltinPreparation(value)),
  chooseFolder:initialPath=>shell.chooseFolder({initialPath}),
  launcher:()=>shell.navigate('comfy','launcher')});
export const pictureContext=shell=>({...workContext(shell,'image'),workflow:shell.openWorkflow,
  gallery:()=>shell.navigate('assets','images'),
  chooseOnePicture:request=>chooseOnePicture({...request,esc:escapeHtml}),takeOnePicture,
  recordReview:rememberPictureReview,review:showPictureReview});
export const pictureEditContext=shell=>({...workContext(shell,'image'),character,
  gallery:id=>id?shell.showImage(id,{mediaType:'image'}):shell.navigate('assets','images'),
  hub:(engine,environmentId)=>shell.navigate('comfy',modelHubTarget({environmentId,bundleId:hubBundle[engine]||'qwen-image-2.1',returnTo:'edit/image'}))});
export const characterContext=shell=>({...workContext(shell,'character'),
  openImageEdit(data){
    const characterEdit=character.createCharacterEditSession(data),{sourceAssetId:assetId,environmentId,characterName:name}=characterEdit.context;
    return shell.openImage({assetId,environmentId,name,characterEdit});
  }});
export const libraryContext=shell=>({...shell,iconPath,sourceProgress,previewUrl:relatedPreviewUrl,imageGenerationSettings,
  memoryIcon:()=>svg`${unsafeSVG(memoryIcon)}`,
  openReminique:request=>openReminique({esc:escapeHtml,...request}),
  lifecycle:value=>createCharacterStudioApi({fetcher}).lifecycle(value),
  deletion:isCurrent=>createCharacterDeletionDialog({getRoot:()=>document.body,isCurrent,escapeHtml,fetcher})});
export const talkContext=shell=>({...shell,iconPath,createPicker:createImageEditSourcePicker,mountAssistantPairs});
export const directorContext=shell=>({...shell,iconPath,recallFor:createDirectorRecall});
export const homeContext=shell=>({...shell,pictureChoice,pictureWriter,writerLabel,reviewLabel,reviewCues,variationPicker,
  mountAssistantPairs:options=>mountAssistantPairs({fetcher,esc:escapeHtml,L:koEn,...options}),
  review:(job,closed)=>reviewJob(document.body,job,fetcher,closed)});
