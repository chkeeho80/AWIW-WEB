import {LitElement,html,nothing} from 'lit';
import {live} from 'lit/directives/live.js';
import {keyed} from 'lit/directives/keyed.js';
import {styleMap} from 'lit/directives/style-map.js';
import {base} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {tiltStage} from '../../parts/create/stage.ts';
import {generationProgress} from '../../parts/create/generation-progress.ts';
import {createImageEditSourcePicker} from '../../parts/asset-picker/index.ts';
import '../../parts/question/question.ts';
import {signaturePlacement} from '../../../shared/signature-shape.js';
import {Surface} from './surface.js';
import {toolLight,placeLight} from '../../parts/edit/tool-light.js';
import {signatureStyles,signatureLayer,signatureFrame} from '../../parts/edit/signature.js';
import {type CreationContext} from '../../data/creation-context.ts';
import '../../parts/create/comfy-off.ts';
import {engineDown} from '../../../shared/comfy-engine.js';
import {imageInput} from '../../data/edit-image.js';
import {describeSavedWork} from '../../../shared/composer-work-summary.js';
import {koEn as tr,t} from '../../../shared/i18n.js';
import {ImageWork} from './work.js';
import {SelectionMask} from './mask.ts';
import {style} from './style.ts';
import {editBlocker,wholeImageConflict} from '../../data/edit-ai.js';
import {basicPanel,aiPanel,aiControls} from './inspector.js';

type Input={imageDataUrl?:string;dataUrl?:string;name?:string;assetId?:string;sourceId?:string;environmentId?:string;promptId?:string;fileIndex?:number;characterEdit?:unknown};
type Region={url:string;crop:{x:number;y:number;width:number;height:number}};
type Context=CreationContext<unknown>&{
  iconPath?:(key:string)=>string;
  hub:(engine:string,environment:string)=>void;
  character?:Record<string,Function>;receiveEditedAsset?:(input:unknown)=>Promise<unknown>;
  gallery?:(id:string)=>void;
};
const placements=[[-330,-150,-9],[300,-140,7],[-390,90,6],[370,80,-6],[-250,10,-3],[255,20,4]];
const tools=[['crop','크롭','Crop'],['tune','색보정','Adjust'],['filter','필터','Filter'],['lut','LUT','LUT'],['resize','크기 조절','Resize'],['signature','서명','Signature']];

class EditImage extends LitElement{
  static styles=[base,controls,workStyles,signatureStyles,toolLight,style];
  w!:ImageWork;
  private menu=new WorkMenu(()=>this.requestUpdate(),row=>describeSavedWork('image',row));
  private picker?:ReturnType<typeof createImageEditSourcePicker>;
  private surface=new Surface(this);
  private probe=document.createElement('canvas');
  histogram=false;
  maker:Record<string,any>={};
  private mask=new SelectionMask();
  private resize?:ResizeObserver;
  private get root(){return this.shadowRoot!}
  private get canvas(){return this.root.querySelector<HTMLCanvasElement>('.ai-board canvas')}
  private filePurpose='';
  private split=50;
  tool='tune';field='exposure';
  preview='';review='edit';region:Region|null=null;checkAgain=false;
  reset(){
    this.surface.dispose();this.histogram=false;this.maker={};this.originalCanvas=undefined;this.tool='tune';this.field='exposure';this.preview='';this.review='edit';
    this.region=null;this.checkAgain=false;this.mask=new SelectionMask();this.requestUpdate();
  }
  async start(context:Context,restoreCurrent=false){
    const w=this.w=new ImageWork({...context,restoreCurrent},this);
    this.requestUpdate();await this.updateComplete;
    this.resize=new ResizeObserver(()=>{if(['original','split'].includes(this.review))this.review='edit';this.requestUpdate()});this.resize.observe(this);
    const signal=w.life.signal;
    window.addEventListener('blur',this.surface.end,{signal});
    // Making a preview disables the control that had the focus, so Escape is heard from the page.
    window.addEventListener('keydown',e=>{
      if(e.key!=='Escape'||e.isComposing||e.defaultPrevented||this.root.querySelector('dialog[open],:popover-open')||(!this.region&&!this.preview&&this.review==='edit'))return;
      this.review='edit';this.preview='';this.region=null;this.requestUpdate();
    },{signal});
    const space=(e:KeyboardEvent)=>{
      if(e.key!==' ')return;
      if(e.type==='keyup')return this.surface.hold(false);
      if(w.e.mode!=='basic'||!w.photo?.ready||this.review!=='edit'||this.root.querySelector('dialog[open]')||e.composedPath().some(x=>x instanceof HTMLElement&&x.matches('input,textarea,select,button,[contenteditable]')))return;
      e.preventDefault();this.surface.hold(true);
    };
    window.addEventListener('keydown',space,{signal});window.addEventListener('keyup',space,{signal});
    window.addEventListener('blur',()=>this.surface.hold(false),{signal});
    this.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()},{signal});
    this.addEventListener('drop',e=>{
      if(!e.dataTransfer?.files.length)return;
      e.preventDefault();if(e.dataTransfer.files.length===1)void this.receive(e.dataTransfer.files[0],'original');
    },{signal});
    this.root.addEventListener('keydown',event=>{
      const e=event as KeyboardEvent;
      if(e.isComposing||this.root.querySelector('dialog[open],:popover-open')||(e.target as HTMLElement)?.matches('input,textarea,select'))return;
      if(w.enabled&&w.photo?.ready&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();w.photo.history(e.shiftKey?'redo':'undo')}
    },{signal});
    await w.start();
  }
  disconnectedCallback(){this.surface.dispose();this.resize?.disconnect();this.picker?.unmount();this.w?.close();super.disconnectedCallback()}
  pick(purpose='original'){
    const w=this.w;if(!w.enabled)return;
    const scope=w.scope!;
    this.picker?.unmount();
    this.picker=createImageEditSourcePicker({assetsOnly:true,multiple:purpose==='batch',iconPath:w.ctx.iconPath,fetcher:w.ctx.fetcher,
      onChoose:(choice,current)=>w.choose(choice,purpose,()=>!scope.signal.aborted&&current()),
      onError:message=>{if(message)w.report(message)}});
    this.picker.mount(this.root.querySelector('.assets'));this.picker.openAssets();
  }
  file(purpose='original'){
    this.filePurpose=purpose;
    const el=this.root.querySelector<HTMLInputElement>('input[type=file]')!;
    el.accept=purpose==='lut'?'.cube':'image/png,image/jpeg,image/webp,image/avif';el.value='';el.click();
  }
  async receive(file:File,purpose:string){
    const w=this.w,scope=w.scope!;
    if(!w.enabled)return;
    try{
      if(purpose==='lut')return await w.run(async()=>{
        const item=await w.api!.addLut(file);w.luts=await w.api!.luts();w.basic.lutId=item.id;w.touch();
      });
      const value=await imageInput(file);if(scope.signal.aborted)return;
      if(purpose==='logo'||purpose==='bright')return this.logo(purpose,value);
      await w.choose(value,purpose,()=>!scope.signal.aborted);
    }catch(e){w.report(e)}
  }
  logo(purpose:string,value:{imageDataUrl:string;name:string}){
    if(purpose==='logo')delete this.maker.bright;
    this.maker[purpose]=value;this.requestUpdate();
  }
  private stamp(){
    return signatureFrame(this.w.basic.signature,this.w.stamps,this.root.querySelector('.konvajs-content'),this.probe);
  }
  placement(resolve=false){
    return signaturePlacement(this.w.basic.signature,resolve?this.stamp()?.tone:undefined);
  }
  ask(text:string,yesLabel:string,danger=false){
    const question=this.root.querySelector('awiw-question')!;
    question.text=text;question.yesLabel=yesLabel;question.noLabel=tr('취소','Cancel');question.danger=danger;
    return question.ask();
  }
  async restoreMask(){
    this.requestUpdate();await this.updateComplete;
    if(this.canvas&&this.w.ai.source)await this.mask.load(this.canvas,this.w.ai);
  }
  private maskChanged(value:string){
    this.w.modify({maskId:'',maskDataUrl:value,points:[],hasMask:!!value});
  }
  private stroke=(e:PointerEvent)=>{
    const w=this.w;if(!w.enabled||w.ai.candidate||w.ai.generationMode!=='masked')return;
    this.mask.stroke(e,w.ai,points=>void w.run(()=>w.submit('segment',points)),value=>this.maskChanged(value));
  };
  private landing(ai:boolean){
    const w=this.w;
    return html`<section class="landing">
      ${ai?nothing:html`<div class="recent">${w.recent.map((row:{id:string;name:string;width:number;height:number},i:number)=>{
        const [x,y,r]=placements[i];
        return html`<button title=${row.name} style=${styleMap({'--x':x+'px','--y':y+'px','--r':r+'deg','--delay':(.1+i*.07)+'s','--ratio':String(Math.min(1.6,Math.max(.66,row.width/row.height)))})}
          @click=${()=>w.incoming({assetId:row.id,name:row.name})}><img alt=${row.name} src=${'/api/gallery/images/'+encodeURIComponent(row.id)+'/thumbnail'}></button>`;
      })}</div>`}
      <div class="plate" data-lean @pointermove=${tiltStage} @pointerleave=${tiltStage}>
        <strong>${ai?tr('이미지 추가','Add a picture'):tr('어떤 그림을 손볼까요?','Which picture would you like to edit?')}</strong>
        <small>${ai?tr('이미지를 추가하면 영역을 선택하고 편집할 수 있어요.','Add a picture to select an area and edit.'):tr('주변의 그림을 고르거나 아래에서 가져오세요','Choose a picture or import one below.')}</small>
      </div>
      <div class="pick"><button @click=${()=>this.pick()}>${tr('자산에서 선택','Choose from assets')}</button>
        <button @click=${()=>this.file()}>${tr('파일 불러오기','Open file')}</button></div>
      ${!ai&&w.recent.length?html`<small class="recent-note">${tr('· 흩어진 것은 최근에 만든 그림이에요','· These are your recent pictures.')}</small>`:nothing}
      ${ai?html`<div class="hint">${engineDown(w.env.environmentId)?this.power():html`${tr('AI 편집에 사용할 실행 환경과 모델을 확인하세요.','Check your environment and model.')}
        <button @click=${()=>w.ctx.hub(w.ai.engine,w.env.environmentId)}>${tr('모델 허브 열기','Model hub')}</button>`}</div>`:nothing}
    </section>`;
  }
  private power(){
    const w=this.w;
    return html`<awiw-comfy-off .engine=${w.env.environmentId} .launcher=${()=>w.ctx.navigate?.('comfy','launcher')}></awiw-comfy-off>`;
  }
  private slide=(e:PointerEvent)=>{
    const el=e.currentTarget as HTMLElement;
    if(e.type==='pointerdown')el.setPointerCapture(e.pointerId);
    if(!el.hasPointerCapture(e.pointerId))return;
    const r=el.parentElement!.getBoundingClientRect();
    this.split=Math.max(0,Math.min(100,100*(e.clientX-r.left)/r.width));this.requestUpdate();
  };
  compare(mode:string){
    try{
      if(mode!=='edit'&&this.review!=='split'&&this.review!=='original')this.originalCanvas=this.w.photo!.before();
      this.review=mode;this.requestUpdate();
    }catch(e){this.w.report(e)}
  }
  private originalCanvas?:HTMLCanvasElement;
  private picture(){
    const w=this.w,b=w.basic;
    const s=this.surface;
    return html`<div class="native" @pointerdown=${s.pointer} @pointermove=${s.pointer} @pointerup=${s.pointer}
      @pointercancel=${s.pointer} @lostpointercapture=${s.pointer} @wheel=${s.wheel} ?data-pan=${s.pan||s.space}></div>
      ${s.overlay()}
      ${this.review==='edit'?signatureLayer(this.stamp(),(signature:object)=>{b.signature=signature;w.touch()}):
      html`<div class="cover ${this.review==='split'?'split':''}">${this.review==='preview'?html`<img alt="" src=${this.preview}>`:this.originalCanvas}</div>
        ${this.review==='split'?html`<button class="divider" aria-label=${tr('비교 경계','Compare')} @pointerdown=${this.slide} @pointermove=${this.slide}
          @keydown=${(e:KeyboardEvent)=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){this.split=Math.min(100,Math.max(0,this.split+(e.key==='ArrowLeft'?-2:2)));this.requestUpdate()}}}></button>`:nothing}`}`;
  }
  private peek=false;
  // Holding the result shows the picture it was made from; letting go brings the result back.
  private hold=(e:PointerEvent)=>{
    const on=e.type==='pointerdown';
    if(on&&(e.button!==0||!this.w.ai.candidate||this.w.ai.compare)||on===this.peek)return;
    if(on){e.preventDefault();(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)}
    this.peek=on;this.requestUpdate();
  };
  private aiPicture(){
    const w=this.w,a=w.ai;
    const {width,height}=a.source,at=(x:number,y:number)=>({left:100*x/width+'%',top:100*y/height+'%'});
    const crop=this.region?.crop;
    return html`<div class="ai-board">${keyed(a.candidate?.id||a.source.url,html`<img src=${a.candidate&&!a.compare&&!this.peek?a.candidate.url:a.source.url} alt=${a.source.name}
      @pointerdown=${this.hold} @pointerup=${this.hold} @pointercancel=${this.hold} @lostpointercapture=${this.hold}>`)}
      <canvas ?hidden=${!!a.candidate||a.generationMode!=='masked'} @pointerdown=${this.stroke} @pointermove=${this.stroke}
       @pointerup=${this.stroke} @pointercancel=${this.stroke} @lostpointercapture=${this.stroke}
       @wheel=${(e:WheelEvent)=>{if(w.enabled&&!a.candidate&&this.mask.resize(e,a))this.requestUpdate()}}
       @pointerleave=${()=>{this.root.querySelector<HTMLElement>('.brush')!.hidden=true}}></canvas>
      <i class="brush" hidden></i>
      <div class="sheet" ?data-working=${w.running}>
        ${a.candidate||a.generationMode!=='masked'?nothing:html`
          ${a.points.map((p:{x:number;y:number;label:number})=>html`<span class="point" style=${styleMap(at(p.x,p.y))} aria-hidden="true">${p.label?'+':'−'}</span>`)}
          ${crop?html`<i class="region" style=${styleMap({'mask-image':`url("${this.region!.url}")`})}></i>
            <i class="around" style=${styleMap({...at(crop.x,crop.y),width:100*crop.width/width+'%',height:100*crop.height/height+'%'})}></i>`:nothing}`}
      </div></div>`;
  }
  private async showTool(key:string){
    this.surface.end();this.surface.pan=false;this.w.photo?.cropMode(key==='crop');
    this.tool=key;this.review='edit';this.requestUpdate();
    // Reading the list must not lock the screen: a press on the next tool would be lost.
    if(key==='signature')await this.w.signatures().catch((e:unknown)=>this.w.report(e));
  }
  private basicFoot(){
    const w=this.w,p=w.photo,b=w.basic;
    return html`<footer><div class="review">
      ${[['edit','편집','Edit'],['original','원본','Original'],['split','밀어서 비교','Compare']].map(([mode,ko,en])=>html`<button aria-pressed=${this.review===mode}
        @click=${()=>this.compare(mode)}>${tr(ko,en)}</button>`)}
      <button @click=${()=>p?.viewport.fit()}>${tr('화면 맞춤','Fit')}</button><button @click=${()=>p?.viewport.actualSize()}>1:1</button>
      <button aria-pressed=${this.surface.pan} @click=${()=>{this.surface.pan=!this.surface.pan;this.requestUpdate()}}>${tr('이동','Pan')}</button>
      <button aria-pressed=${this.histogram} @click=${()=>{this.histogram=!this.histogram;this.requestUpdate()}}>${tr('히스토그램','Histogram')}</button>
      <button aria-label=${tr('되돌리기','Undo')} @click=${()=>p?.history('undo')}>↶</button><button aria-label=${tr('다시 실행','Redo')} @click=${()=>p?.history('redo')}>↷</button></div>
      <div class="tools" data-light>${tools.map(([key,ko,en])=>html`<button data-tool=${key} aria-pressed=${this.tool===key} @click=${()=>this.showTool(key)}>${tr(ko,en)}</button>`)}</div>
      <div class="commands">${b.savedResult?html`<div class="saved">
        <img src=${'/api/gallery/images/'+encodeURIComponent(b.savedResult.assetId)+'/thumbnail'} alt="">${b.savedResult.width} × ${b.savedResult.height}
        ${w.ctx.gallery?html`<button @click=${()=>w.ctx.gallery(b.savedResult.assetId)}>${tr('자산','Assets')}</button>`:nothing}
        <button data-reopen @click=${()=>w.incoming({assetId:b.savedResult.assetId,name:b.source.name})}>${tr('다시 편집','Edit saved copy')}</button></div>`:nothing}
        <div>${p?.size?.width} × ${p?.size?.height}<br>
        ${['png','hdr-avif'].map(format=>html`<button aria-pressed=${b.outputFormat===format} @click=${()=>{b.outputFormat=format;w.touch();if(format!=='png'){void w.checkHdr();this.settings()}}}>${format==='png'?'PNG':'HDR AVIF'}</button> `)}</div>
        <button aria-label=${tr('출력 설정','Output settings')} @click=${()=>this.settings()}>ⓘ</button>
        <button aria-label=${tr('작업 저장','Save work')} @click=${()=>w.session.save().catch((e:unknown)=>w.report(e))}>↓</button>
        ${this.saveButton()}</div></footer>${this.surface.hint()}`;
  }
  private saveButton(primary=true){
    const w=this.w;
    return w.e.mode==='basic'&&w.character?.savedAsset&&!w.character.appliedAssetId&&!w.basic.dirty?html`<button class="primary" @click=${()=>w.run(()=>w.returnCharacter())}>${tr('캐릭터에 적용','Apply to character')}</button>`:
      html`<button class=${primary?"primary":""} data-save ?disabled=${!w.enabled||w.e.mode==='basic'&&w.basic.outputFormat==='hdr-avif'&&!w.hdrStatus?.available} @click=${()=>w.run(()=>w.output(true))}>${tr('새 이미지로 저장','Save new image')}</button>`;
  }
  private settings(){this.root.querySelector<HTMLDialogElement>('#output')!.showModal()}
  private fillMask(all:boolean){
    if(this.canvas)this.maskChanged(this.mask.fill(this.canvas,this.w.ai,all));
  }
  showAiDialog(id:string){
    const dialog=this.root.querySelector<HTMLDialogElement>('#'+id)!;
    const details=dialog.querySelector('details');if(details)details.open=true;
    dialog.showModal();
  }
  private aiSide(){
    const w=this.w,a=w.ai;
    const area=html`<div class="line"><button @click=${()=>this.fillMask(false)}>${tr('영역 초기화','Clear mask')}</button>
      <button @click=${async()=>{if(!this.canvas)return;const canvas=this.canvas,url=await this.mask.revert(canvas,w.ai);if(canvas===this.canvas&&url!==undefined)this.maskChanged(url)}}>${tr('되돌리기','Undo')}</button>
      <button data-all @click=${()=>this.fillMask(true)}>${tr('전체 선택','Select all')}</button></div>`;
    return html`<div class="mask-tools">${aiPanel(this,area)}
      <div class="review">
      ${a.accepted.length?html`<button @click=${()=>w.run(()=>w.previous())}>${tr('이전 원본','Previous source')}</button>`:nothing}</div>
    </div><div class="prints"><small>${tr('편집 결과','Edit results')}</small>
      ${a.candidate?nothing:this.saveButton(false)}
      <div class="versions" aria-label=${tr('편집 결과','Edit results')}>
        <button aria-pressed=${!a.candidate||a.compare} @click=${()=>{a.compare=!!a.candidate;this.requestUpdate()}}>
          <img src=${a.source.url} alt=${tr('원본','Original')}></button>
        ${a.comparisonResults.map((row:{instruction:string,result:{id:string,url:string}},i:number)=>html`<button title=${row.instruction}
          aria-pressed=${!a.compare&&a.candidate?.id===row.result.id} @click=${()=>w.run(()=>w.selectResult(row))}>
          <img src=${row.result.url} alt=${tr('결과 ','Result ')+(i+1)}></button>`)}
      </div>
      ${a.candidate?html`<div class="verdict"><button data-compare-engines title=${t('imageEditor.engineComparisonHelp')} @click=${()=>this.tryEngine()}>${t('imageEditor.engineComparison')} ›</button>
        <button data-accept @click=${()=>w.run(()=>w.accept())}>${t('imageEditor.apply')}</button>
        <div class="line"><button aria-pressed=${a.compare} @click=${()=>{a.compare=!a.compare;this.requestUpdate()}}>${tr('원본 비교','Compare')}</button>
          <button data-retry @click=${()=>w.run(()=>w.retry())}>${t('imageEditor.retry')}</button>
          <button data-keep @click=${()=>w.keepOriginal()}>${t('imageEditor.discard')}</button>
          <a href=${a.candidate.downloadUrl||a.candidate.url} download=${a.candidate.name||'Edited.png'} title=${t('imageEditor.download')}>${tr('내려받기','Download')}</a></div></div>`:nothing}
    </div>`;
  }
  private async tryEngine(){
    this.w.keepOriginal();await this.updateComplete;
    this.root.querySelector<HTMLElement>('[data-method]')?.focus();
  }
  private example(){
    const a=this.w.ai;
    return t('imageEditor.'+(a.generationMode==='guided'?'generationPromptPlaceholder':a.engine==='moss-reference-edit'?'mossInstructionPlaceholder':
      a.operation==='remove'?'removeRequestPlaceholder':a.engine==='flux3-reference-edit'?'flux3CaptionPlaceholder':
      a.operation+(a.engine==='native-inpaint'?'TargetPlaceholder':'Placeholder')));
  }
  /** What is being made and how far it is. It stands outside the locked controls so that Cancel stays usable. */
  private running(){
    const w=this.w,a=w.ai,row=w.progress,from=Date.parse(row?.startedAt||row?.createdAt||'');
    const heading=t('imageEditor.'+(a.guideJob?'guideExtracting':a.jobKind==='segment'?'selecting':a.generationMode==='guided'?'guidedGenerating':'generating'));
    return html`<section class="running">${w.error?html`<p role="alert">${w.error}</p>`:
        generationProgress(heading,{...row?.progress?.node,percent:row?.progress?.percent,elapsedMs:Date.now()-from})}
      ${this.checkAgain?html`<button @click=${()=>w.poll()}>${tr('다시 확인','Check again')}</button>`:nothing}
      <button data-cancel @click=${()=>w.client.cancel(a.guideJob||a.job).catch((e:Error)=>w.report(e))}>${t('imageEditor.cancel')}</button></section>`;
  }
  private aiFoot(){
    const w=this.w,a=w.ai,guided=a.generationMode==='guided',moss=a.engine==='moss-reference-edit',key=guided?'generationPrompt':'replacementPrompt';
    const off=engineDown(w.env.environmentId),reason=editBlocker(a,w.catalog);
    return html`<div class="ai-foot">
      <div class="editor-ask">
        <div class="sentence">
          <span>${guided?tr('이 그림의 구도를 따라','Following this picture’s structure:'):moss||a.wholeImage?tr('그림 전체를','The whole picture:'):tr('칠한 곳을','The painted place:')}</span>
          ${guided?nothing:[['modify','수정','Change'],['add','추가','Add'],['remove','지우기','Remove']].map(([op,ko,en])=>html`
            <button aria-pressed=${a.operation===op} ?disabled=${moss&&op!=='modify'} @click=${()=>w.modify({operation:op})}>${tr(ko,en)}</button>`)}
          <textarea class="instruction" rows="1" name=${key} maxlength=${moss?8000:4000} aria-label=${guided?tr('생성할 장면','Scene'):tr('편집 요청','Instructions')}
            placeholder=${this.example()} .value=${live(a[key]||'')}
            @input=${(e:Event)=>w.modify({[key]:(e.target as HTMLTextAreaElement).value})}></textarea>
        </div>
        ${aiControls(this)}
      </div>
      <div class="edit-run">
        ${w.running?nothing:a.candidate?this.saveButton():html`
          ${wholeImageConflict(a)&&a.operation!=='remove'?html`<button data-use-reference @click=${()=>w.chooseEngine('reference-edit')}>${t('imageEditor.useReference')}</button>`:nothing}
          ${this.power()}
          <small aria-live="polite">${off?nothing:reason}</small>
          <button class="primary" ?disabled=${!!reason} @click=${()=>w.run(()=>w.submit('generate'))}>${t('imageEditor.'+(guided?'generateFromGuide':'generate'))}</button>`}
      </div>
    </div>`;
  }
  protected updated(){
    const w=this.w;
    if(!w?.api||w.life.signal.aborted)return;
    placeLight(this.root);
    if(w.e.mode==='ai'){
      w.guidance.update({...w.ai,environmentId:w.env.environmentId,catalog:w.catalog,blocked:!w.enabled});
    }else this.surface.refresh();
  }
  protected render(){
    const w=this.w;if(!w)return nothing;
    const ai=w.e.mode==='ai',source=ai?w.ai.source:w.basic.source,b=w.basic;
    return html`<main>
      ${source&&(ai||w.photo?.ready)?html`<img class="ambient" aria-hidden="true" alt="" src=${source.url}>`:nothing}
      ${this.menu.view(w.session,true,false,'edit-image')}
      <div class="modes">${[['basic','기본 편집','Basic'],['ai','AI 편집','AI edit']].map(([key,ko,en])=>html`<button ?disabled=${!w.enabled} data-mode=${key}
        aria-pressed=${w.e.mode===key} @click=${()=>w.run(()=>w.switchMode(key))}>${tr(ko,en)}</button>`)}</div>
      <fieldset ?disabled=${!w.enabled||!ai&&!!source&&!w.photo?.ready}>
      ${source?html`<section class="studio" style=${styleMap({'--shape':String((ai?source:w.photo?.size)?.width/(ai?source:w.photo?.size)?.height||1)})} data-panel=${ai?"ai":this.tool} ?data-running=${w.running}><div class="stage" style=${styleMap({'--split':this.split+'%'})}>${ai?this.aiPicture():this.picture()}</div>
        <aside class="panel" ?data-ai=${ai}>${!ai&&this.histogram?html`<canvas data-histogram width="192" height="52"></canvas>`:nothing}${ai?this.aiSide():basicPanel(this)}</aside></section>
        ${ai?this.aiFoot():this.basicFoot()}`:w.session.waiting||w.loading?nothing:this.landing(ai)}
      </fieldset>
      ${w.running&&ai&&source?this.running():nothing}
      ${w.running&&!ai?html`<div class="message">${w.error||tr('처리 중','Processing')} <button @click=${()=>w.client.cancel(w.ai.job||w.ai.guideJob).catch((e:Error)=>w.report(e))}>${tr('취소','Cancel')}</button>
        ${this.checkAgain?html`<button @click=${()=>w.poll()}>${tr('다시 확인','Check again')}</button>`:nothing}</div>`:nothing}
      ${w.loading||w.session.waiting&&!source?html`<div class="message" role="status">${tr('이미지 여는 중','Opening image')}<progress></progress></div>`:nothing}
      ${!w.running&&!w.loading&&(w.error||w.notice||w.busy)?html`<div role="status" class="message">${w.error||w.notice||tr('준비 중','Preparing')}

        ${w.error&&source&&!ai&&!w.photo?.ready?html`<button data-retry @click=${()=>w.install(w.work)}>${tr('다시 열기','Retry')}</button>`:nothing}
        <button ?hidden=${w.busy} @click=${()=>{w.error=w.notice='';this.requestUpdate()}}>×</button></div>`:nothing}
      <awiw-question></awiw-question>
      <div class="assets"></div>
      <input hidden type="file" @change=${(e:Event)=>{const file=(e.target as HTMLInputElement).files?.[0];if(file)void this.receive(file,this.filePurpose)}}>
      <dialog id="output"><h3>${tr('출력 설정','Output settings')}</h3><p>${b.source?.name} · ${b.outputFormat}</p>
        <p>${b.source?.width} × ${b.source?.height} → ${w.photo?.size?.width} × ${w.photo?.size?.height}</p>
        ${b.outputFormat==='hdr-avif'?html`
          <p role="status">${!w.hdrStatus?tr('확인 중','Checking'):w.hdrStatus.available?tr('HDR 저장 가능','HDR ready'):w.hdrStatus.reason||tr('HDR 저장 불가','HDR unavailable')}</p>
          <button @click=${()=>w.checkHdr(true)}>${tr('다시 확인','Check again')}</button>
          <label>${tr('목표 밝기','Target nits')}<input type="number" min="100" max="2000" .value=${String(b.targetNits)}
          @change=${(e:Event)=>{const el=e.target as HTMLInputElement;if(el.reportValidity()){b.targetNits=el.valueAsNumber;w.touch()}}}></label>
          <label>${tr('배경','Background')}<input type="color" .value=${b.hdrBackground}
            @input=${(e:Event)=>{b.hdrBackground=(e.target as HTMLInputElement).value;w.touch()}}></label>`:nothing}
        <form method="dialog"><button>${tr('닫기','Close')}</button></form></dialog>
    </main>`;
  }
}
customElements.define('awiw-edit-image',EditImage);
export function mount(host:HTMLElement,context:Context,options:{restoreCurrent?:boolean}={}){
  const screen=new EditImage();host.replaceChildren(screen);
  const ready=screen.start(context,options.restoreCurrent);
  return {ready,unmount:()=>screen.remove(),openImage:async(input:Input)=>{await ready;return screen.w.incoming(input)}};
}
