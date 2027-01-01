import {html,nothing} from 'lit';
import {koEn as L} from '../../../shared/i18n.js';
import {draftFromRecord} from '../../../shared/comfy-metadata-workflow.js';
import {original,type ImageDetail} from '../../data/library-media.ts';
import type {FileActions} from '../../parts/library/file-actions.ts';
import type {ImageActions} from './index.ts';
import type {Notes} from './notes.ts';
import type {Unseen} from '../../parts/library/unseen.ts';
import type {Selection} from './selection.ts';
import type {Picture} from './camera.ts';

type Entry=[string,string,string,boolean?];
const entries=(list:(Entry|false|undefined)[])=>list.filter((e):e is Entry=>!!e);
function save(url:string,name:string){
  const a=document.createElement('a');a.href=url;a.download=name;a.click();
}
function download(blob:Blob,name:string){
  const url=URL.createObjectURL(blob);
  try{save(url,name);}finally{window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
async function clean(d:ImageDetail,signal:AbortSignal){
  const img=new Image();img.src=original(d.id);await img.decode();
  if(signal.aborted)return;
  if(img.naturalWidth*img.naturalHeight>64000000)throw new Error(L('사본을 만들기에는 그림이 너무 커요','This picture is too large for a clean copy'));
  const canvas=document.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
  canvas.getContext('2d')!.drawImage(img,0,0);
  const fmt=d.format?.toLowerCase(),mime=fmt==='webp'?'image/webp':fmt==='jpg'||fmt==='jpeg'?'image/jpeg':'image/png';
  const blob=await new Promise<Blob|null>(done=>canvas.toBlob(done,mime,.95));
  canvas.width=canvas.height=1;
  if(signal.aborted)return;
  if(!blob)throw new Error(L('사본을 만들지 못했어요','The copy could not be made'));
  download(blob,d.name+'.clean.'+(blob.type==='image/jpeg'?'jpg':blob.type==='image/webp'?'webp':'png'));
}

export function moreActions(d:ImageDetail,p:Picture,notes:Notes|undefined,selected:boolean,app:ImageActions,pick:Selection,
  files:FileActions,close:()=>void,signal:AbortSignal,unseen:Unseen){
  const keep=unseen.word(d.id);
  const m=d.metadata||{},here=d.availability==='available',first=d.originalMetadata||m;
  const recorded=!m.workflow&&!m.promptGraph&&!!(m.positive||m.negative||first.parameters?.length||(d.generationReferences||first.references)?.length);
  const settings=here?app.imageGenerationSettings(m.workflow?.extra?.awiw_composer):null;
  const send=entries([
    here && app.openMotion && ['motion', L('동작 따라하기', 'Follow a movement'), L('이 사진 속 인물이 영상의 동작을 따라 하게 합니다', 'Have the person in this picture follow a movement')],
    app.openStudio && ['studio', L('스튜디오로', 'To Studio'), L('이 그림과 프롬프트를 스튜디오로 가져갑니다', 'Take this picture and its prompt to Studio')],
    !!settings && app.openImageSettings && ['settings', L('이 설정 그대로 만들기', 'Make with these settings'), L('만들 때 쓴 설정을 만들기 화면에 그대로 채웁니다', 'Fill Create with the settings this was made with')],
    !!m.workflow && app.openWorkflow && ['workflow', L('워크플로 열기', 'Open workflow'), L('그림에 들어 있는 ComfyUI 워크플로를 엽니다', 'Open the ComfyUI workflow stored in the picture')],
    !!m.promptGraph && app.openWorkflow && ['graph', L('실행 그래프 열기', 'Open run graph'), L('그림에 들어 있는 ComfyUI 실행 그래프를 엽니다', 'Open the ComfyUI run graph stored in the picture')],
    recorded && app.openMetadataWorkflow && ['recorded', L('기록으로 워크플로 만들기', 'Workflow from the record'), L('워크플로가 없는 그림이라, 남아 있는 프롬프트와 설정으로 새 워크플로를 짭니다', 'This picture has no workflow, so one is drafted from its prompt and settings')],
  ]);
  const file=entries([
    here && ['download', L('내려받기', 'Download'), L('원본 파일을 그대로 내려받습니다', 'Download the original file')],
    ['export', L('정보 내보내기', 'Export info'), L('프롬프트·설정·내가 붙인 것을 JSON 파일로 저장합니다', 'Save prompt, settings and your additions as a JSON file')],
    here && ['clean', L('정보 뺀 사본', 'Clean copy'), L('프롬프트와 설정이 들어 있지 않은 사본을 따로 저장합니다. 원본은 그대로예요', 'Save a separate copy without the prompt and settings inside. The original is unchanged')],
    ['pick', selected ? L('고른 것에서 빼기', 'Unpick this picture') : L('고르기에 담기', 'Pick this picture'), L('이 그림 한 장을 여러 장 고르기에 담습니다', 'Puts this one picture among the picked ones')],
    !!keep && ['unseen', keep, L('레미가 이 그림을 보지도, 기억하지도, 꺼내지도 않아요. 그림과 기록은 그대로예요', 'Remi neither sees, remembers nor brings up this picture. The picture and its record stay')],
    here && ['move', L('다른 폴더로 옮기기…', 'Move to a folder…'), L('옮길 곳을 고르고 확인한 뒤에 옮깁니다', 'Choose where, review, then move')],
    here && ['delete', L('지우기…', 'Delete…'), L('지울지 확인하고, 기록도 지울지 고른 뒤 휴지통으로 보냅니다', 'Confirm, choose whether the record goes too, then send it to the Recycle Bin'), true],
  ]);
  const act=async (action:string)=>{
    close();
    if(['motion','studio','workflow','graph','recorded'].includes(action))app.remember();
    const value={assetId:d.id,name:d.file};
    try{
      switch(action){
        case 'motion':await app.openMotion?.({...value,mediaType:'image',asset:d});break;
        case 'studio':app.openStudio?.({imageIds:[d.id],source:'gallery',positive:m.positive,negative:m.negative});break;
        case 'settings':await app.openImageSettings?.({...value,generation:{version:1,kind:'image',settings}});break;
        case 'workflow':case 'graph':
          app.openWorkflow?.({name:d.name,workflow:action==='workflow'?m.workflow:m.promptGraph,
            format:action==='workflow'?'comfy-ui':'comfy-api',source:{type:'gallery',id:d.id}});break;
        case 'recorded':app.openMetadataWorkflow?.(draftFromRecord(d));break;
        case 'download':save(app.previewUrl(d.previewUrl)||original(d.id),d.file);break;
        case 'export':download(new Blob([JSON.stringify({image:{id:d.id,file:d.file},generation:d.metadata,localEdits:notes?.localEdits??d.annotation??{}},null,2)],{type:'application/json'}),d.name+'.metadata.json');break;
        case 'clean':await clean(d,signal);if(!signal.aborted)app.toast?.(L('정보 뺀 사본을 저장했어요','Clean copy saved'));break;
        case 'pick':pick.toggle(p);break;
        case 'unseen':await unseen.turn(d.id);break;
        case 'move':case 'delete':files.open(action==='move',[{...d,name:d.name||d.file,kind:'image',assetId:d.id}]);break;
      }
    }catch(e){if(!signal.aborted)app.toast?.((e as Error).message,{kind:'error'});}
  };
  const column=(title:string,list:Entry[],start:number)=>html`<div><h3>${title}</h3>
    ${list.map(([key,label,help,risk],i)=>html`<button type="button" style=${'--i:'+(start+i)} title=${help}
      data-lt-do=${key} class=${risk?'is-risky':''} @click=${()=>act(key)}>${label}</button>`)}
    ${list.length?nothing:html`<p>${L('보낼 수 있는 곳이 없어요','Nowhere to send it')}</p>`}</div>`;
  return html`${column(L('보내기','Send to'),send,0)}${column(L('파일','File'),file,send.length)}`;
}
