import {html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import {live} from 'lit/directives/live.js';
import {koEn as tr,getLocale,t} from '../../../shared/i18n.js';
import {presetLabels} from '../../../shared/image-resize.js';
import {imageAdjustmentFields} from '../../../shared/image-adjustment-fields.js';
import {imagePostprocessingCropRatios} from '../../../shared/image-crop.js';
import {filterIdFromState,imageLutName} from '../../../shared/image-filter.js';
import {editEngines,guideModes,defaultSteps} from '../../../shared/image-edit-draft.js';
import {guidancePanel} from './guidance.js';
import {engineInfo,guideCapability} from '../../data/edit-ai.js';
import {engineDown} from '../../../shared/comfy-engine.js';
import {signaturePanel} from '../../parts/edit/signature.js';

const range=(label,key,value,min,max,step,set)=>html`<label>${label}<output>${value}</output>
  <input name=${key} type="range" min=${min} max=${max} step=${step} .value=${live(String(value))} @input=${e=>set(e.target.valueAsNumber)}></label>`;
const number=(label,key,value,set,min=0,max=65536,step=1)=>html`<label>${label}
  <input type="number" name=${key} step=${step} min=${min} max=${max} .value=${live(String(value??''))} @change=${e=>{
    if(e.target.reportValidity())set(e.target.value===''?null:e.target.valueAsNumber);
  }}></label>`;
const choices=(list,key,set)=>html`<div class="line">${list.map(([id,label])=>html`<button aria-pressed=${id===key} @click=${()=>set(id)}>${label}</button>`)}</div>`;
const input=(name,label,value,set)=>html`<label>${label}<textarea name=${name} .value=${live(value||'')} @input=${e=>set(e.target.value)}></textarea></label>`;
export function basicPanel(v){
  const w=v.w,p=w.photo,b=w.basic;
  if(!p?.ready)return nothing;
  const patch=props=>{Object.assign(b,props);w.touch()};
  const select=id=>{v.field=id;v.requestUpdate()};
  switch(v.tool){
    case 'crop':{
      const crop=p.crop;
      if(!crop)return nothing;
      return html`${choices(imagePostprocessingCropRatios.map(r=>[r.id,(getLocale()==='ko'?r.ko:r.en)||r.id]),crop.ratio,id=>p.transform({preset:imagePostprocessingCropRatios.find(r=>r.id===id)}))}
        <div class="line"><button @click=${()=>p.transform({turn:-90})}>↶ 90°</button><button @click=${()=>p.transform({turn:90})}>↷ 90°</button>
          <button @click=${()=>p.transform({axis:'isFlippedX'})}>${tr('좌우 반전','Flip X')}</button>
          <button @click=${()=>p.transform({axis:'isFlippedY'})}>${tr('상하 반전','Flip Y')}</button></div>
        ${choices([['crop',tr('영역 조절','Adjust area')],['result',tr('결과','Result')]],crop.view,view=>p.cropMode(view==='crop'))}
        ${range(tr('수평 맞추기','Straighten'),'rotate',crop.straighten,-45,45,.1,angle=>p.transform({angle}))}
        <button @click=${()=>p.transform({reset:true})}>${tr('크롭 초기화','Reset crop')}</button>
        ${['x','y','width','height'].map((key,i)=>number(tr(['X','Y','폭','높이'][i],key),key,Math.round(crop.rect[key]),n=>p.transform({rect:{[key]:n}}),i<2?0:1))}`;
    }
    case 'tune':return html`<button @click=${()=>p.setPhoto()}>${tr('색보정 초기화','Reset adjustments')}</button>
      ${imageAdjustmentFields.map(({key,group,label,min,max,step},i)=>{
        const value=p.adjustment(key),name=label[getLocale()==='ko'?1:0];
        return html`${imageAdjustmentFields[i-1]?.group===group?nothing:html`<h4>${tr({light:'빛',color:'색',texture:'질감'}[group],group)}</h4>`}
          <button class="tune" aria-pressed=${v.field===key} @click=${()=>select(key)}>${name}${v.field===key||value?html`<output>${value}</output>`:nothing}</button>
          ${v.field===key?html`<input type="range" aria-label=${name} min=${min} max=${max} step=${step} .value=${live(String(value))}
            @input=${e=>p.setPhoto(key,e.target.valueAsNumber)} @dblclick=${()=>p.setPhoto(key,0)}>`:nothing}`;
      })}`;
    case 'filter':{
      const id=filterIdFromState(b.designState);
      return html`<div class="line filters">${[{id:'',label:tr('없음','None')},...p.filters].map(r=>html`<button
        aria-pressed=${r.id===id} @click=${()=>p.filter(r.id,1)}><canvas data-filter=${r.id}></canvas>${r.label||r.id}</button>`)}</div>
        ${id?range(tr('강도','Intensity'),'strength',b.filterStrength,0,1,.01,value=>p.filter(id,value)):nothing}`;
    }
    case 'lut':return html`<button @click=${()=>v.file('lut')}>${tr('LUT 가져오기','Import LUT')}</button>
      <div class="line ramps">${[{id:'',name:tr('없음','None')},...w.luts].map(r=>html`<button aria-pressed=${r.id===b.lutId}
        @click=${()=>patch({lutId:r.id})}>${imageLutName(r)}${r.id?html`<canvas data-lut=${r.id} width="180" height="14"></canvas>`:nothing}</button>`)}</div>
      ${range(tr('강도','Intensity'),'lut',b.lutStrength,0,1,.01,lutStrength=>patch({lutStrength}))}
      <button @click=${()=>w.run(()=>w.output(false))}>${tr('미리보기','Preview')}</button>`;
    case 'resize':{
      const dimensions=p.dimensions,resize=(key,n)=>{try{p.resize(key,n)}catch(e){w.report(e)}};
      return html`<h3>${dimensions.percent}% · ${dimensions.ratio}</h3>
        <div class="diagram">${['natural','output'].map(key=>{
          const rect=dimensions.diagram[key],size=dimensions[key];
          return rect?html`<div><div class="extent"><span style=${styleMap({width:rect.width+'%',height:rect.height+'%'})}></span></div>
            ${key==='natural'?tr('원본','Original'):tr('결과','Output')} · ${size.width}×${size.height}</div>`:nothing;
        })}</div>
        ${choices(Object.entries(presetLabels).map(([id,labels])=>[id,labels[getLocale()==='ko'?1:0]]),dimensions.selectedPreset,
          id=>id==='custom'?v.shadowRoot.querySelector('[name=width]').focus():resize(id))}
        <label><input type="checkbox" .checked=${dimensions.linked} @change=${e=>resize('locked',e.target.checked)}>${tr('비율 유지','Lock aspect')}</label>
        ${['width','height'].map((key,i)=>number(tr(i?'높이':'폭',key),key,p.size[key],value=>resize(key,value),1))}
        <button @click=${()=>resize()}>${tr('크기 초기화','Reset size')}</button>`;
    }
    case 'signature':return html`${w.batch?html`<div class="line">
      ${tr('서명 저장','Stamped')} ${w.batch.saved.length} / ${w.batch.total}
      ${w.batch.failed.length?html`<button data-retry-stamps @click=${()=>w.stamp(w.batch)}>
        ${tr('실패한 그림만 다시 저장','Retry failed copies')} (${w.batch.failed.length})</button>`:nothing}
      ${w.batch.saved.length&&w.ctx.gallery?html`<button @click=${()=>w.ctx.gallery(w.batch.saved.at(-1))}>${tr('마지막 결과','Last result')}</button>`:nothing}
      </div>`:nothing}
      ${signaturePanel(v,w.api,b.signature,signature=>patch({signature}),()=>w.env.environmentId,()=>v.pick('batch'))}`;
  }
}
export function aiPanel(v,area){
  const w=v.w,a=w.ai,guided=a.generationMode==='guided';
  const edit=(key,label,min,max,step=1)=>range(label,key,a[key],min,max,step,value=>w.modify({[key]:value,...(key.endsWith('Threshold')?{guide:null}:{})}));
  const cap=guideCapability(w.catalog,a.guideMode),setup=t('imageEditor.guideReadiness_setup');
  return html`
    ${a.engine==='moss-reference-edit'&&!a.candidate?html`<h3>${t('imageEditor.wholeImageShort')}</h3><p>${t('imageEditor.mossWholeImageHelp')}</p>`:nothing}
    ${a.generationMode==='masked'&&!a.candidate?html`<small>${tr('어디를','Where')}</small>
      ${['include','exclude','paint','erase'].map(tool=>html`<button class="tune"
        ?disabled=${['include','exclude'].includes(tool)&&!w.catalog?.selection?.available} aria-pressed=${a.tool===tool}
        @click=${()=>{a.tool=tool;v.requestUpdate()}}>${t('imageEditor.'+tool)}</button>`)}
      <div class="sliders">
        ${range(tr('브러시 크기','Brush size'),'brushSize',a.brushSize,4,240,1,n=>{a.brushSize=n;v.requestUpdate()})}
        ${edit('maskExpansion',tr('넓히기','Expand'),0,32)}
        ${edit('feather',tr('번짐','Feather'),0,16)}
      </div>
      <div class="line"><button aria-pressed=${a.contextPadding==null} @click=${()=>w.modify({contextPadding:a.contextPadding==null?128:null})}>${tr('주변은 알아서 살피기','Automatic surroundings')}</button>
        <button data-region aria-pressed=${!!v.region} ?disabled=${!a.hasMask} title=${t('imageEditor.regionPreviewReady')}
          @click=${()=>{if(v.region){v.region=null;v.requestUpdate()}else void w.run(async()=>{v.region=await w.client.preview(a)})}}>${tr('다듬은 영역 보기','Preview region')}</button></div>
      ${a.contextPadding==null?nothing:html`<div class="sliders">${range(tr('주변 폭','Padding'),'padding',a.contextPadding,32,512,1,n=>w.modify({contextPadding:n}))}</div>`}
      ${v.region?html`<p>${t('imageEditor.regionPreviewReady')}</p>`:nothing}
      ${area}`:nothing}
    ${a.engine==='native-inpaint'&&(guided||a.operation!=='remove')&&!a.candidate?html`<div class="structure">
      <small>${tr('구조 가이드','Structure guide')}</small>
      <div class="line">
        ${guided?nothing:html`<button aria-pressed=${!a.guideEnabled} @click=${()=>w.modify({guideEnabled:false,guide:null})}>${tr('사용 안 함','Off')}</button>`}
        ${guideModes.map(mode=>{
          const missing=!guideCapability(w.catalog,mode)?.available;
          return html`<button ?data-setup=${missing} title=${missing?setup:t('imageEditor.guideMode_'+mode)}
            aria-pressed=${(guided||a.guideEnabled)&&a.guideMode===mode} @click=${()=>w.modify({guideEnabled:true,guideMode:mode,guide:null})}>${t('imageEditor.guideMode_'+mode).split(' · ')[0]}</button>`;
        })}
      </div>
      ${guided||a.guideEnabled?html`
        ${a.guideMode==='canny'?html`${edit('lowThreshold',tr('하한','Low'),0,1,.01)}${edit('highThreshold',tr('상한','High'),0,1,.01)}`:nothing}
        ${cap?.available?nothing:html`<p role="status">${setup}</p>`}
        <div class="line"><button ?disabled=${!cap?.available} @click=${()=>w.run(()=>w.submit('guide'))}>${tr('추출','Extract')}</button>
        ${cap?.importAvailable?html`<button @click=${()=>v.file('guide')}>${tr('가이드 파일','Guide file')}</button>`:nothing}
        ${a.guide?html`<img src=${a.guide.url} alt=""><button @click=${()=>w.modify({guide:null})}>×</button>`:nothing}</div>`:nothing}
    </div>`:nothing}`;
}

export function aiControls(v){
  const w=v.w,a=w.ai,cap=engineInfo(w.catalog,a),isMoss=a.engine==='moss-reference-edit',guided=a.generationMode==='guided';
  const set=(key,value)=>w.modify({[key]:value});
  const field=(key,label)=>input(key,label,a[key],value=>set(key,value));
  const native=a.engine==='native-inpaint';
  return html`<div class="edit-line">
    <button ?disabled=${!w.catalog?.editing?.nativeGuidedGeneration?.available} aria-pressed=${guided}
      @click=${()=>w.guided(!guided)}>${tr('가이드 생성','Guided generation')}</button>
    ${!guided&&!isMoss&&a.operation!=='remove'?html`<span class="reference">${a.reference?html`<img src=${a.reference.url} alt="" title=${a.reference.name}>`:nothing}
      <button @click=${()=>v.pick('reference')}>${tr('참조 이미지','Reference image')}</button>
      ${a.reference?html`<button aria-label=${tr('참조 제거','Remove reference')} title=${tr('참조 제거','Remove reference')} @click=${()=>set('reference',null)}>×</button>`:nothing}</span>`:nothing}
    <button @click=${()=>v.showAiDialog('ideas')}>${tr('편집 아이디어','Edit ideas')}</button>
    <button @click=${()=>v.showAiDialog('advanced')}>${tr('모든 설정','All settings')}</button>
    <select data-method aria-label=${tr('편집 방식','Edit method')} @change=${e=>w.chooseEngine(e.target.value)}>
      ${editEngines.map((id,i)=>html`<option .value=${id} .selected=${a.engine===id}>${[tr('Qwen 참조 편집','Qwen reference'),'Fun Union',tr('FLUX.3 참조 편집','FLUX.3 reference'),tr('MOSS 자연어 편집','MOSS')][i]}</option>`)}
    </select>
    ${number(tr('스텝','Steps'),'steps',a.steps??defaultSteps(a.engine,a.operation,cap),n=>set('steps',n),1,100)}
    <button ?disabled=${a.steps==null} aria-label=${t('imageEditor.stepsDefault')} title=${t('imageEditor.stepsDefault')} @click=${()=>set('steps',null)}>↺</button>
    <label>${tr('시드','Seed')}<input type="number" min="0" max=${Number.MAX_SAFE_INTEGER} name="seed" placeholder=${tr('새 시드','Random')} .value=${live(String(a.seed??''))}
      @change=${e=>{if(e.target.reportValidity())set('seed',e.target.value===''?null:e.target.valueAsNumber)}}></label>
    ${native?number(tr('강도','Strength'),'controlStrength',a.controlStrength,n=>set('controlStrength',n),0,1,.01):nothing}
  </div>
  ${!cap?.available&&!engineDown(w.env.environmentId)?html`<button @click=${()=>w.ctx.hub?.(a.engine,w.env.environmentId)}>${tr('모델 허브 열기','Model hub')}</button>`:nothing}
  <dialog id="ideas" class="panel"><form method="dialog"><button>${tr('닫기','Close')}</button></form>${guidancePanel(w)}</dialog>
  <dialog id="advanced" class="panel"><form method="dialog"><button>${tr('닫기','Close')}</button></form>
    ${!isMoss&&!guided?html`${field('scenePrompt',tr('장면 설명','Scene'))}
      ${a.operation!=='remove'?html`<button @click=${()=>v.file('reference')}>${tr('참조 파일','Reference file')}</button>`:nothing}`:nothing}
    ${a.uncertain?html`<p>${tr('전송 여부를 확인할 수 없어요. Comfy에서 진행 중인 요청을 확인해 주세요.','Check Comfy before continuing.')}</p>
      <button @click=${()=>w.modify({uncertain:false})}>${tr('확인했어요','Checked')}</button>`:nothing}
    <details><summary>${tr('모든 설정','All settings')} · ${w.environments.find(env=>env.id===w.env.environmentId)?.name}</summary>
    <label>${tr('실행 환경','Environment')}<select .value=${w.env.environmentId} @change=${e=>w.run(()=>w.environment(e.target.value))}>
    ${w.environments.map(env=>html`<option value=${env.id} ?selected=${env.id===w.env.environmentId}>${env.name||env.id}</option>`)}</select></label>
    <button data-refresh @click=${()=>w.refresh()}>${tr('준비 상태 새로고침','Refresh availability')}</button></details>
    ${isMoss?nothing:html`<details><summary>${tr('영문 준비','English prompt')}</summary>
      <p>${w.assist?.reason}</p>
      ${field('manualReplacementPrompt',tr('직접 작성','Custom English'))}${guided?nothing:field('manualScenePrompt',tr('영문 장면','English scene'))}
      <button @click=${()=>w.run(async()=>{await w.guidance.stopForGeneration();a.prepared=await w.client.prepare(a,!!(a.manualReplacementPrompt||a.manualScenePrompt));a.preparedAccepted=true;w.change()})}>${tr('준비','Prepare')}</button>
      <p>${a.prepared?.prepared?.replacementPrompt} ${a.prepared?.prepared?.scenePrompt}</p></details>`}
    ${isMoss&&(a.mossSettingsInvalid||a.mossSettings)?html`<p>${t('imageEditor.'+(a.mossSettingsInvalid?'mossSettingsInvalid':'mossPinnedSettings'))}</p>
      <button ?disabled=${!cap?.available} @click=${()=>w.modify({mossSettings:null,mossSettingsInvalid:false})}>${t('imageEditor.mossUseCurrentModels')}</button>`:nothing}
    <div class="line"><button @click=${()=>w.run(async()=>{const h=await w.client.request('/resources',{engine:a.engine});w.notice=h.canGenerate?tr('준비됨','Ready'):tr('메모리 확인 필요','Check resources')})}>${tr('자원 확인','Resources')}</button>
    <button @click=${()=>w.run(()=>w.client.api.request(w.client.base+'/memory/release',{}))}>${tr('메모리 반환','Release models')}</button></div>
  </dialog>`;
}
