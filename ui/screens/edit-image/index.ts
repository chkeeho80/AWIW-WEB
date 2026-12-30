import {LitElement,html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import {base} from '../../parts/base.ts';
import {controls} from '../../parts/controls.ts';
import {WorkMenu,workStyles} from '../../parts/create/work-menu.ts';
import {createStyles,tiltStage} from '../../parts/create/stage.ts';
import {boxStyles,followLight} from '../../parts/create/composer-box.ts';
import {dockStyles} from '../../parts/edit/dock.ts';
import {createImageEditSourcePicker} from '../../parts/asset-picker/index.ts';
import '../../parts/question/question.ts';
import {signaturePlacement,signatureBounds} from '../../../shared/signature-shape.js';
import {signatureStyles,signatureLayer,signatureFrame,signaturePanel} from '../../parts/edit/signature.js';
import {type CreationContext} from '../../data/creation-context.ts';
import {imageInput} from '../../data/edit-image.js';
import {stopEnlarge} from '../../data/image-enlarge.ts';
import {workSentence} from '../../../shared/composer-work-summary.js';
import {koEn as tr} from '../../../shared/i18n.js';
import {imageAdjustmentFields} from '../../../shared/image-adjustment-fields.js';
import {imageLutName,paintFilter,filterIdFromState} from '../../../shared/image-filter.js';
import {ImageWork} from './work.js';
import {looksOf,lookName,groupOf,bandEdges,type Look} from './looks.ts';
import {rows} from './rows.ts';
import {style} from './style.ts';

type Input={imageDataUrl?:string;dataUrl?:string;name?:string;assetId?:string;sourceId?:string;environmentId?:string;promptId?:string;fileIndex?:number;characterEdit?:unknown};
type Context=CreationContext<unknown>&{
  iconPath?:(key:string)=>string;openFix:(value:Input)=>void;
  character?:Record<string,Function>;receiveEditedAsset?:(input:unknown)=>Promise<unknown>;
  gallery?:(id:string)=>void;
};
const placements=[[-330,-150,-9],[300,-140,7],[-390,90,6],[370,80,-6],[-250,10,-3],[255,20,4]];
const TOOLS=[['tune','빛과 색','Light and colour'],['filter','필터','Filters'],['crop','자르기','Crop'],['resize','크기','Size'],['signature','서명','Signature']];
export const LUTS='lut';

export class EditImage extends LitElement{
  static styles=[base,controls,createStyles,workStyles,boxStyles,dockStyles,signatureStyles,style];
  w!:ImageWork;
  tool='tune';field='brightness';group='0';
  maker:Record<string,any>={};
  /** A word beside the picture while a value moves. */
  private over=-1;open=false;
  private painted='';
  /** What the picture looks like through the chosen LUT, which only the server can draw. */
  private through={key:'',url:''};private throughTimer?:number;
  private original:HTMLCanvasElement|null=null;
  private space=false;
  private drag:{id:number;x:number;start:number;moved:boolean;pan:boolean;peek:number}|null=null;
  private menu=new WorkMenu(()=>this.requestUpdate(),{kind:'image',sentence:row=>workSentence('image',row)});
  private picker?:ReturnType<typeof createImageEditSourcePicker>;
  private probe=document.createElement('canvas');
  private resize?:ResizeObserver;
  private filePurpose='';
  private get root(){return this.shadowRoot!}
  get photo(){return this.w.photo?.ready?this.w.photo:null}
  get luts():{id:string;name:string}[]{return this.w.luts}
  private get surface(){return this.root.querySelector<HTMLElement>('.konvajs-content')}

  reset(){
    clearTimeout(this.throughTimer);this.drag=null;this.maker={};this.original=null;this.tool='tune';this.field='brightness';this.group='0';this.over=-1;this.open=false;this.painted='';
    this.through={key:'',url:''};this.requestUpdate();
  }
  async start(context:Context,restoreCurrent=false){
    const w=this.w=new ImageWork({...context,restoreCurrent},this),{signal}=w.life;
    this.requestUpdate();await this.updateComplete;
    this.resize=new ResizeObserver(()=>this.requestUpdate());this.resize.observe(this);
    const typing=(e:Event)=>e.composedPath().some(x=>x instanceof HTMLElement&&x.matches('input,textarea,select,[contenteditable]'));
    window.addEventListener('keydown',e=>{
      if(e.isComposing||e.defaultPrevented||typing(e)||!this.photo||this.root.querySelector('dialog[open],:popover-open'))return;
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&w.enabled){e.preventDefault();w.photo!.history(e.shiftKey?'redo':'undo')}
      else if(e.key===' '&&!e.composedPath().some(x=>x instanceof HTMLElement&&x.matches('button,[role=slider]'))){e.preventDefault();this.space=true;this.requestUpdate()}
      else if(e.key==='Escape'&&this.open&&this.tool==='filter'){this.open=false;this.over=-1;this.requestUpdate()}
    },{signal});
    const rest=()=>{if(this.space){this.space=false;this.requestUpdate()}};
    window.addEventListener('keyup',e=>{if(e.key===' ')rest()},{signal});
    window.addEventListener('blur',()=>{rest();this.look(false)},{signal});
    this.addEventListener('dragover',e=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault()},{signal});
    this.addEventListener('drop',e=>{
      if(!e.dataTransfer?.files.length)return;
      e.preventDefault();if(e.dataTransfer.files.length===1)void this.receive(e.dataTransfer.files[0],'original');
    },{signal});
    await w.start();
  }
  disconnectedCallback(){clearTimeout(this.throughTimer);this.resize?.disconnect();this.picker?.unmount();this.menu.leave();this.w?.close();super.disconnectedCallback()}

  // ---------- pictures in ----------
  pick(purpose='original'){
    const {w}=this;if(!w.enabled)return;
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
    el.accept=purpose===LUTS?'.cube':'image/png,image/jpeg,image/webp,image/avif';el.value='';el.click();
  }
  async receive(file:File,purpose:string){
    const {w}=this,scope=w.scope!;
    if(!w.enabled)return;
    try{
      if(purpose===LUTS)return await w.run(async()=>{
        const item=await w.api!.addLut(file);w.luts=await w.api!.luts();w.basic.lutId=item.id;this.group=LUTS;this.open=false;w.touch();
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
  ask(text:string,yesLabel:string,danger=false){
    const question=this.root.querySelector('awiw-question')!;
    question.text=text;question.yesLabel=yesLabel;question.noLabel=tr('취소','Cancel');question.danger=danger;
    return question.ask();
  }

  // ---------- the signature ----------
  private stamp(){return signatureFrame(this.w.basic.signature,this.w.stamps,this.surface,this.probe,this.bounds)}
  private get bounds(){return this.photo?.kept(signatureBounds(this.surface))||null}
  placement(resolve=false){return signaturePlacement(this.w.basic.signature,resolve?this.stamp()?.tone:undefined)}

  // ---------- tools ----------
  async show(tool:string){
    this.look(false);this.tool=tool;this.over=-1;this.photo?.cropMode(tool==='crop');
    if(tool==='filter'){this.photo?.viewport.fit();const id=filterIdFromState(this.w.basic.designState);this.group=id?groupOf(id):this.w.basic.lutId?LUTS:this.group;this.open=!!(id||this.w.basic.lutId)}
    this.painted='';this.requestUpdate();
    // Reading the list must not lock the screen: a press on the next tool would be lost.
    if(tool==='resize')await this.w.readWays().catch((e:unknown)=>this.w.report(e));
    if(tool==='signature')await this.w.signatures().catch((e:unknown)=>this.w.report(e));
  }
  get tone(){return imageAdjustmentFields.find(field=>field.key===this.field)!}
  toneName=(field=this.tone)=>tr(field.label[1],field.label[0]) as string;
  setTone(value:number,key=this.field){
    const field=imageAdjustmentFields.find(row=>row.key===key)!,next=Math.max(field.min,Math.min(field.max,Math.round(value)));
    this.field=key;this.w.photo!.setPhoto(key,next);this.requestUpdate();
  }
  /** All of it as it came. */
  begin(){
    const {w,photo}=this;if(!photo)return;
    photo.setPhoto();photo.filter('',1);photo.resize();photo.transform({reset:true});
    Object.assign(w.basic,{lutId:'',lutStrength:1,signature:null,outputFormat:'png',enlarge:undefined});this.open=false;this.over=-1;w.touch();photo.viewport.fit();
  }

  // ---------- filters over the picture ----------
  get looks():(Look&{lut?:boolean})[]{
    return [{id:'',label:tr('원본','Original') as string},...(this.group===LUTS?this.luts.map(row=>({id:row.id,label:imageLutName(row),lut:true})):looksOf(this.group,this.photo?.filters||[]))];
  }
  get chosenLook(){return this.group===LUTS?this.w.basic.lutId:filterIdFromState(this.w.basic.designState)}
  strength(value?:number){
    const {basic}=this.w,{photo}=this,lut=this.group===LUTS;
    if(value===undefined)return lut?basic.lutStrength:basic.filterStrength;
    if(lut){basic.lutStrength=value;this.w.touch()}else photo!.filter(this.chosenLook,value);
    this.requestUpdate();return value;
  }
  choose(id:string){
    const {w}=this;
    if(this.group===LUTS){w.basic.lutId=id;w.basic.lutStrength=1;w.touch()}else w.photo!.filter(id,1);
    this.open=!!id;if(!id)this.over=-1;this.requestUpdate();
  }
  gather(group:string){this.group=group;this.open=false;this.over=-1;this.painted='';this.requestUpdate()}
  private paintBands(){
    const {photo,w}=this,nodes=[...this.root.querySelectorAll<HTMLCanvasElement>('.bands canvas')];
    if(!photo||!nodes.length)return;
    const {adjustments,resize,finetunesProps}=w.basic.designState||{},key=JSON.stringify([this.group,this.looks.map(look=>look.id),w.basic.source.id,adjustments,resize,finetunesProps]);
    if(key===this.painted)return;
    this.painted=key;
    try{
      const {original,filterContext}=photo.pixels(900);
      this.looks.forEach((look,i)=>{
        paintFilter(nodes[i],original,filterContext,look);
        if(look.lut)void this.lutPicture(nodes[i],look.id,()=>this.painted===key).then(url=>{
          if(!url||this.painted!==key)return;
          const image=new Image();image.onload=()=>{if(this.painted===key)nodes[i].getContext('2d')!.drawImage(image,0,0,nodes[i].width,nodes[i].height)};image.src=url;
        }).catch((e:unknown)=>w.report(e));
      });
    }catch(e){w.report(e)}
  }
  private lutTurn:Promise<void>=Promise.resolve();
  private async lutPicture(canvas:HTMLCanvasElement,lutId:string,wanted:()=>boolean){
    const {w}=this,{api}=w;
    // The server draws two pictures at once and turns the third away. One at a time leaves room for saving.
    const before=this.lutTurn;let done=()=>{};this.lutTurn=new Promise<void>(next=>{done=next});
    try{
      await before;if(api!==w.api||!wanted())return '';
      const shown=await api!.render({...w.basic,lutId,lutStrength:1},{dataUrl:canvas.toDataURL('image/png'),designState:w.basic.designState},w.env,false);
      return api===w.api?shown.dataUrl:'';
    }finally{done()}
  }
  /** The LUT lies over the live picture; a change underneath draws it again once the hand rests. */
  private keepThrough(){
    const {photo,w}=this,{lutId,designState,source}=w.basic;
    const key=lutId&&photo?JSON.stringify([lutId,source.id,designState?.adjustments,designState?.resize,designState?.finetunesProps,designState?.filter,w.basic.filterStrength]):'';
    if(key===this.through.key)return;
    this.through={key,url:''};clearTimeout(this.throughTimer);
    if(key)this.throughTimer=window.setTimeout(async()=>{
      try{
        const canvas=document.createElement('canvas'),shown=photo!.editor.getCurrentImgData({extension:'png',size:this.shownSize()},1,true),from=shown.imageData.imageCanvas;
        shown.hideLoadingSpinner?.();canvas.width=from.width;canvas.height=from.height;canvas.getContext('2d')!.drawImage(from,0,0);
        const url=await this.lutPicture(canvas,lutId,()=>this.through.key===key);
        if(url&&this.through.key===key){this.through={key,url};this.requestUpdate()}
      }catch(e){if(this.through.key===key)w.report(e)}
    },260);
    this.requestUpdate();
  }
  private shownSize(){const {width,height}=this.photo!.size!,scale=Math.min(1,1600/Math.max(width,height));return {width:Math.round(width*scale),height:Math.round(height*scale)}}

  // ---------- the hand on the picture ----------
  /** The picture as it came, for as long as it is held. */
  look(on:boolean){
    if(on===!!this.original)return;
    try{this.original=on&&this.photo?this.photo.before():null;this.requestUpdate()}catch(e){this.w.report(e)}
  }
  private hand=(e:PointerEvent)=>{
    const {w,photo,drag}=this,el=e.currentTarget as HTMLElement;
    if(e.type==='pointerup'||e.type==='pointercancel'||e.type==='lostpointercapture'){
      if(!drag||e.pointerId!==drag.id)return;
      clearTimeout(drag.peek);this.drag=null;
      const held=!!this.original;this.look(false);
      if(e.type==='pointerup'&&!drag.moved&&!drag.pan&&!held&&this.tool==='filter')this.press();
      return;
    }
    if(!w.enabled||!photo||!e.isPrimary)return;
    if(e.type==='pointerdown'){
      const pan=e.button===1||this.space||e.shiftKey;
      if(!pan&&(e.button!==0||!['tune','filter'].includes(this.tool)))return;
      e.stopPropagation();if(!pan)this.reach(e);
      el.setPointerCapture(e.pointerId);
      this.drag={id:e.pointerId,x:e.clientX,start:this.tool==='filter'?this.strength()*100:photo.adjustment(this.field),moved:false,pan,
        peek:pan||this.tool!=='tune'?0:window.setTimeout(()=>this.look(true),340)};
      return;
    }
    if(!drag){this.reach(e);return}
    if(e.pointerId!==drag.id||this.original)return;
    if(drag.pan){const scale=el.getBoundingClientRect().width/el.clientWidth;photo.viewport.panBy(e.movementX/scale,e.movementY/scale);return}
    const dx=e.clientX-drag.x;
    if(!drag.moved&&Math.abs(dx)<5)return;
    if(!drag.moved){drag.moved=true;clearTimeout(drag.peek)}
    if(this.tool==='tune')this.setTone(drag.start+dx/3);
    else if(this.open&&this.chosenLook)this.strength(Math.max(0,Math.min(1,(drag.start+dx/4)/100)));
  };
  /** The engine drags the whole picture by the mouse, which is only its business in the crop frame. */
  private keep=(e:Event)=>{if(this.tool!=='crop'||this.space||(e as MouseEvent).shiftKey||(e as MouseEvent).button===1)e.stopPropagation()};
  private reach(e:PointerEvent){
    if(this.tool!=='filter'||this.open)return;
    const box=this.root.querySelector('.bands')?.getBoundingClientRect();if(!box)return;
    const x=(e.clientX-box.left)/box.width*100,inside=x>=0&&x<=100&&e.clientY>=box.top&&e.clientY<=box.bottom;
    const at=inside?bandEdges(this.looks.length,this.over,false).findIndex(([from,to])=>x>=from&&x<to):-1;
    if(at!==this.over){this.over=at;this.requestUpdate()}
  }
  private press(){
    if(this.open){this.open=false;this.over=this.looks.findIndex(look=>look.id===this.chosenLook);this.requestUpdate();return}
    const look=this.looks[this.over];if(look)this.choose(look.id);
  }
  private leave=()=>{if(this.tool==='filter'&&!this.open&&this.over>=0){this.over=-1;this.requestUpdate()}};
  private wheel=(e:WheelEvent)=>{
    const {w,photo,tool}=this;if(!w.enabled||!photo)return;
    e.preventDefault();e.stopPropagation();
    const way=-Math.sign(e.deltaY||e.deltaX);
    if(!e.ctrlKey&&!e.metaKey){
      if(tool==='tune')return this.setTone(photo.adjustment(this.field)+way*2);
      if(tool==='filter'&&this.open&&this.chosenLook)return void this.strength(Math.max(0,Math.min(1,this.strength()+way*.05)));
      if(tool==='signature'&&w.basic.signature?.id){w.basic.signature={...w.basic.signature,size:Math.max(4,Math.min(40,w.basic.signature.size+way))};return w.touch()}
    }
    // The point under the pointer stays where it is; the shell may scale the page, so the anchor goes back to layout pixels.
    const stage=this.surface||e.currentTarget as HTMLElement,box=stage.getBoundingClientRect(),scale=box.width/stage.clientWidth;
    photo.viewport.zoomBy(Math.exp(way*.12),{x:(e.clientX-box.left)/scale,y:(e.clientY-box.top)/scale});
  };
  private hold={
    pointerdown:(e:PointerEvent)=>{if(e.button===0){(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);this.look(true)}},
    key:(e:KeyboardEvent)=>{if([' ','Enter'].includes(e.key)){e.preventDefault();this.look(e.type==='keydown')}},
  };

  // ---------- views ----------
  private landing(){
    const {w}=this;
    return html`<section class="landing">
      <div class="recent">${w.recent.map((row:{id:string;name:string;width:number;height:number},i:number)=>{
        const [x,y,r]=placements[i];
        return html`<button title=${row.name} style=${styleMap({'--x':x+'px','--y':y+'px','--r':r+'deg','--delay':(.1+i*.07)+'s','--ratio':String(Math.min(1.6,Math.max(.66,row.width/row.height)))})}
          @click=${()=>w.incoming({assetId:row.id,name:row.name})}><img alt=${row.name} src=${'/api/gallery/images/'+encodeURIComponent(row.id)+'/thumbnail'}></button>`;
      })}</div>
      <div class="plate" data-lean @pointermove=${tiltStage} @pointerleave=${tiltStage}>
        <strong>${tr('어떤 그림을 다듬을까요?','Which picture shall we touch up?')}</strong>
        <small>${w.recent.length?tr('주변의 그림을 고르거나 아래에서 가져오세요','Choose a picture around, or bring one from below'):tr('아래에서 가져오세요','Bring one from below')}</small></div>
      <div class="pick"><button @click=${()=>this.pick()}>${tr('자산에서 선택','Choose from assets')}</button>
        <button @click=${()=>this.file()}>${tr('파일 불러오기','Open file')}</button></div></section>`;
  }
  private picture(){
    const {w,photo,tool,original}=this,result=photo&&(tool!=='crop'||photo.crop?.view!=='crop')?this.bounds:null,frame=tool==='crop'?null:result;
    const cut=result&&photo!.level?{clipPath:`rect(${result.y}px ${result.x+result.width}px ${result.y+result.height}px ${result.x}px)`}:{};
    const place=frame?styleMap({left:frame.x+'px',top:frame.y+'px',width:frame.width+'px',height:frame.height+'px'}):nothing,bands=tool==='filter'&&frame&&!original;
    return html`<div class="stage" ?data-pan=${this.space} data-tool=${tool} @mousedown=${{capture:true,handleEvent:this.keep}} @touchstart=${{capture:true,passive:true,handleEvent:this.keep}} @pointerdown=${{capture:true,handleEvent:this.hand}} @pointermove=${{capture:true,handleEvent:this.hand}}
        @pointerup=${this.hand} @pointercancel=${this.hand} @lostpointercapture=${this.hand} @pointerleave=${this.leave} @wheel=${{capture:true,passive:false,handleEvent:this.wheel}}
        @dblclick=${()=>tool!=='crop'&&photo?.viewport.fit()}>
      <div class="native" style=${styleMap(cut)}></div>
      ${frame&&this.through.url&&!original?html`<img class="through" alt="" src=${this.through.url} style=${styleMap({left:frame.x+'px',top:frame.y+'px',width:frame.width+'px',height:frame.height+'px',opacity:String(w.basic.lutStrength)})}>`:nothing}
      ${bands?this.bands(place,frame!.width):nothing}
      ${original||!result?nothing:signatureLayer(this.stamp(),(signature:object)=>{w.basic.signature=signature;w.touch()})}
      ${original?html`<div class="cover" style=${styleMap(cut)}>${original}</div>`:nothing}
      ${tool==='crop'&&photo?.guide&&!original?html`<span class="note" style=${styleMap({left:photo.guide.x+photo.guide.width/2+'px',top:photo.guide.y+photo.guide.height+'px'})}>${photo.guide.output.width} × ${photo.guide.output.height}</span>`:nothing}</div>`;
  }
  private bands(place:unknown,width:number){
    const {looks,open}=this,over=open?looks.findIndex(look=>look.id===this.chosenLook):this.over,edges=bandEdges(looks.length,over,open);
    // Names that do not fit side by side stand upright.
    const upright=width/looks.length<Math.max(...looks.map(look=>lookName(look).length*(/[가-힣]/.test(lookName(look))?14:8.5)))+12;
    return html`<div class="bands" style=${place} ?data-open=${open} ?data-upright=${upright}>
      ${looks.map((_,i)=>html`<canvas style=${styleMap({clipPath:`inset(0 ${100-edges[i][1]}% 0 ${edges[i][0]}%)`})}></canvas>`)}
      ${looks.map((look,i)=>html`<span style=${styleMap({left:(edges[i][0]+edges[i][1])/2+'%'})} ?data-on=${i===over} ?data-mine=${!open&&!!look.id&&look.id===this.chosenLook}>${lookName(look)}</span>`)}</div>`;
  }
  private box(){
    const {w,tool,photo}=this,b=w.basic,{savedResult}=b,mine=w.character?.savedAsset&&!w.character.appliedAssetId&&!b.dirty;
    const blocked=!w.enabled||!photo||!b.dirty||b.outputFormat==='hdr-avif'&&!w.hdrStatus?.available;
    return html`<div class="dock" @pointermove=${followLight}>
      <div class="row" data-row=${tool}>${photo?rows(this):nothing}</div>
      <div class="ask"><nav class="kinds">${TOOLS.map(([key,ko,en])=>html`<button type="button" data-tool=${key} aria-current=${tool===key?'true':nothing} @click=${()=>this.show(key)}>${tr(ko,en)}</button>`)}</nav>
        ${mine?html`<button type="button" class="run" ?disabled=${!w.enabled} @click=${()=>w.run(()=>w.returnCharacter())}>${tr('캐릭터에 쓰기','Use for the character')}</button>`:
          html`<button type="button" class="run" data-save ?disabled=${blocked} @click=${()=>w.run(()=>w.save())}>${w.enlarging?tr('키우는 중','Enlarging'):w.busy?tr('저장하는 중','Saving'):savedResult&&!b.dirty?tr('저장했어요','Saved'):tr('새 그림으로 저장','Save as a new picture')}</button>`}</div>
      <div class="how"><nav class="chips">
        <button type="button" class="hold" aria-pressed=${!!this.original} @pointerdown=${this.hold.pointerdown} @pointerup=${()=>this.look(false)} @pointercancel=${()=>this.look(false)} @lostpointercapture=${()=>this.look(false)}
          @keydown=${this.hold.key} @keyup=${this.hold.key}>${tr('누르고 있으면 원본','Hold for the original')}</button>
        <button type="button" ?disabled=${!b.dirty&&!savedResult} @click=${()=>this.begin()}>${tr('처음으로','Start over')}</button>
        <button type="button" @click=${()=>w.run(()=>w.say())}>${tr('말로 고치기 →','Change by words →')}</button>
        ${savedResult&&!b.dirty&&w.ctx.gallery?html`<button type="button" class="kept" @click=${()=>w.ctx.gallery(savedResult.assetId)}>${tr('저장한 그림 보기','See the saved picture')}</button>`:nothing}
        </nav><button type="button" class="keep" @click=${()=>w.session.save().catch((e:unknown)=>w.report(e))}>${tr('작업 저장','Save work')}</button></div></div>`;
  }
  protected updated(){
    const {w}=this;if(!w?.api||w.life.signal.aborted||!this.photo)return;
    w.resume();this.keepThrough();if(this.tool==='filter')this.paintBands();
  }
  protected render(){
    const {w}=this;if(!w)return nothing;
    const {source}=w.basic,{photo}=this;
    return html`<main>
      ${source&&photo?html`<img class="ambient" aria-hidden="true" alt="" src=${source.url}>`:nothing}
      ${this.menu.view(w.session,false,w.basic.savedResult?.assetId||'')}
      ${source?html`${this.picture()}<fieldset ?disabled=${!w.enabled||!photo}>${this.box()}</fieldset>`:w.session.waiting||w.loading?nothing:this.landing()}
      ${w.loading||w.session.waiting&&!source?html`<div class="message" role="status">${tr('그림 여는 중','Opening the picture')}</div>`:
        w.error||w.notice?html`<div role="status" class="message" ?data-error=${!!w.error}>${w.error||w.notice}
          ${w.error&&source&&!photo?html`<button @click=${()=>w.install(w.work)}>${tr('다시 열기','Retry')}</button>`:nothing}
          <button aria-label=${tr('닫기','Close')} @click=${()=>{w.error=w.notice='';this.requestUpdate()}}>×</button></div>`:nothing}
      ${w.enlarging?html`<div role="status" class="message">${tr('AI로 키우는 중이에요','Making it larger with AI')}<button @click=${()=>stopEnlarge(w.enlarging).catch((e:unknown)=>w.report(e))}>${tr('멈추기','Stop')}</button></div>`:nothing}
      <awiw-question></awiw-question>
      <div class="assets"></div>
      <input hidden type="file" @change=${(e:Event)=>{const file=(e.target as HTMLInputElement).files?.[0];if(file)void this.receive(file,this.filePurpose)}}>
      <dialog id="signatures" @click=${(e:MouseEvent)=>{if(e.target===e.currentTarget)(e.currentTarget as HTMLDialogElement).close()}}><div class="panel">
        ${this.tool==='signature'&&w.api?html`${w.batch?this.batchLine():nothing}
          ${signaturePanel(this,w.api,w.basic.signature,(signature:object|null)=>{w.basic.signature=signature;w.touch()},()=>w.env.environmentId,()=>{this.closeSignatures();this.pick('batch')})}`:nothing}
        <form method="dialog"><button>${tr('닫기','Close')}</button></form></div></dialog>
    </main>`;
  }
  openSignatures(){this.root.querySelector<HTMLDialogElement>('#signatures')!.showModal()}
  closeSignatures(){this.root.querySelector<HTMLDialogElement>('#signatures')!.close()}
  private batchLine(){
    const {w}=this,{batch}=w;
    return html`<div class="line">${tr('서명 저장','Stamped')} ${batch.saved.length} / ${batch.total}
      ${batch.failed.length?html`<button data-retry-stamps @click=${()=>w.stamp(batch)}>${tr('실패한 그림만 다시 저장','Retry failed copies')} (${batch.failed.length})</button>`:nothing}
      ${batch.saved.length&&w.ctx.gallery?html`<button @click=${()=>w.ctx.gallery(batch.saved.at(-1))}>${tr('마지막 결과','Last result')}</button>`:nothing}</div>`;
  }
}
customElements.define('awiw-edit-image',EditImage);
export function mount(host:HTMLElement,context:Context,options:{restoreCurrent?:boolean}={}){
  const screen=new EditImage();host.replaceChildren(screen);
  const ready=screen.start(context,options.restoreCurrent);
  return {ready,unmount:()=>screen.remove(),openImage:async(input:Input)=>{await ready;return screen.w.incoming(input)}};
}
