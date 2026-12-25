import {loadFilerobot} from '../../../shared/image-postprocessing-draft.js';
import {createImagePostprocessingViewport,imagePostprocessingDraftGeometry,imagePostprocessingBeforeCanvas} from '../../../shared/image-viewport.js';
import {previewPixels,filterIdFromState,filterStrengthFromState,prepareFilterDesignState,createStrengthFilter} from '../../../shared/image-filter.js';
import {photoAdjustmentStatePatch,photoAdjustmentsFromState,preparePhotoDesignState} from '../../../shared/image-postprocessing-photo.js';
import {imagePostprocessingCropValues,imagePostprocessingCropGuide,nativeRect,cropPreset,normalizedRotation,levelShare} from '../../../shared/image-crop.js';
import {dimensionPatch,validImageSize,imagePostprocessingResizeView} from '../../../shared/image-resize.js';
import {imagePostprocessingOutputDimensions} from '../../../shared/image-output-size.js';
import {filerobotKoreanMessages} from '../../../shared/locales/image-postprocessing.js';
import {getLocale,koEn} from '../../../shared/i18n.js';

// The vendor owns the live image, coordinate conversion and undo stack. Never
// encode a full resolution PNG merely to update a tab or an inspector.
export class Photo{
  constructor(host,basic,change,paint){
    this.paint=paint;this.host=host;this.basic=basic;this.change=change;this.filters=[];
    this.viewport=createImagePostprocessingViewport({getHost:()=>host,getEditor:()=>this.editor,onViewChange:()=>this.measure()});
  }
  async start(){
    const {source,designState,photoAdjustments,filterStrength}=this.basic;
    const Vendor=await loadFilerobot();
    if(this.stopped)return;
    this.filters=(Vendor.AWIW_FILTERS||[]).filter(row=>typeof row.filterFn==='function'&&filterIdFromState({filter:row.id}));
    this.editor=new Vendor(this.host,{
      source:source.url,loadableDesignState:designState||undefined,language:getLocale(),
      translations:getLocale()==='ko'?filerobotKoreanMessages:undefined,
      useBackendTranslations:false,useCloudimage:false,noCrossOrigin:true,defaultSavedImageType:'png',savingPixelRatio:1,
      removeSaveButton:true,showBackButton:false,avoidChangesNotSavedAlertOnLeave:true,
      tabsIds:['Adjust','Finetune','Filters','Resize'],defaultTabId:'Finetune',defaultToolId:'Brightness',
      awiwCropZoom:true,observePluginContainerSize:true,onSave:()=>{},
      onModify:state=>{
        if(this.stopped||!this.ready||!this.viewport.observeDesignState(state))return;
        // The vendor can deliver a delayed intermediate value after the last
        // pointer move. Read its live state before persisting this change.
        this.schedule(true);
      }
    });
    this.editor.render();
    const ok=await this.viewport.start(designState,{sourceUrl:source.url});
    if(this.stopped)return;
    if(!ok)throw Error(koEn('편집할 그림을 준비하지 못했어요.','Could not prepare the photo.'));
    const row=this.filters.find(f=>f.id===filterIdFromState(designState));
    this.editor.updateState(state=>{
      this.state=state;
      const patch=photoAdjustmentStatePatch(state,photoAdjustments,{record:false});
      return row?{...patch,filter:createStrengthFilter(row.filterFn,filterStrength,row.id)}:patch;
    });
    this.ready=true;this.measure();
  }
  measure(modified=false){
    if(this.stopped||!this.ready)return;
    this.editor.updateState(state=>{
      if(!this.stopped){if(modified)this.observe(state);else this.state=state;this.paint()}
      return null;
    });
  }
  cropMode(on){
    if(!this.ready)return;
    this.editor.updateState(state=>{
      if((state.toolId==='Crop')===on)return null;
      return {tabId:'Adjust',toolId:on?'Crop':'Rotate'};
    });
    this.schedule();
  }
  schedule(modified=false){
    this.modified||=modified;
    if(this.frame)return;
    this.frame=requestAnimationFrame(()=>{
      const changed=this.modified;
      this.frame=null;this.modified=false;this.measure(changed);this.viewport.refresh();
    });
  }
  get guide(){return imagePostprocessingCropGuide(this.state,this.basic.source)}
  observe(state){
    this.state=state;
    const {source}=this.basic;
    const keys=['adjustments','resize','annotations','finetunes','finetunesProps','shownImageDimensions'];
    const values=Object.fromEntries(keys.filter(k=>state[k]!=null).map(k=>[k,state[k]]));
    values.filter=filterIdFromState(state)||null;
    values.imgSrc=source.url;
    const design=imagePostprocessingDraftGeometry(preparePhotoDesignState(values),source);
    const basic=this.basic;
    basic.designState=JSON.parse(JSON.stringify(design,(_,v)=>typeof v==='function'?v.finetuneName||v.name:v));
    basic.photoAdjustments=photoAdjustmentsFromState(state);
    basic.filterStrength=filterStrengthFromState(state);
    this.change();
  }
  stop(){cancelAnimationFrame(this.frame);this.stopped=true;this.ready=false;this.viewport.dispose();this.editor?.terminate();this.host.replaceChildren()}
  before(){
    const canvas=imagePostprocessingBeforeCanvas(this.state);
    if(!canvas)throw Error(koEn('원본 비교를 준비하지 못했어요.','Comparison unavailable.'));
    return canvas;
  }
  get crop(){return imagePostprocessingCropValues(this.state,this.basic.source)}
  /** What is kept of the picture once it is straightened: the part with no empty corner, or null for all of it. */
  get level(){return levelShare(this.crop)}
  get size(){
    const {level}=this,size=imagePostprocessingOutputDimensions(this.basic);
    return size&&level?{width:Math.max(1,Math.round(size.width*level.width)),height:Math.max(1,Math.round(size.height*level.height))}:size;
  }
  /** A box around the whole output, cut to what is kept. */
  kept(box){
    const {level}=this;if(!box||!level)return box;
    const width=box.width*level.width,height=box.height*level.height;
    return {x:box.x+(box.width-width)/2,y:box.y+(box.height-height)/2,width,height};
  }
  /** Small pixels of the picture without its filter, to try filters on. */
  pixels(long){
    const made=previewPixels(imagePostprocessingOutputDimensions(this.basic),this.state,this.editor,long),{original}=made;
    if(!this.level)return made;
    const canvas=document.createElement('canvas');canvas.width=original.width;canvas.height=original.height;
    const context=canvas.getContext('2d'),box=this.whole(canvas);context.putImageData(original,0,0);
    return {...made,original:context.getImageData(box.x,box.y,box.width,box.height)};
  }
  whole(canvas,size){
    const box=this.kept({x:0,y:0,width:canvas.width,height:canvas.height}),width=Math.max(1,size?.width||Math.floor(box.width)),height=Math.max(1,size?.height||Math.floor(box.height));
    return {x:Math.max(0,Math.round((canvas.width-width)/2)),y:Math.max(0,Math.round((canvas.height-height)/2)),width,height};
  }
  /** Whether the picture is anything but the one that came. */
  get touched(){
    const {designState,photoAdjustments,source}=this.basic,{crop,rotation,isFlippedX,isFlippedY}=designState?.adjustments||{};
    return !!(rotation||isFlippedX||isFlippedY||filterIdFromState(designState)||Object.values(photoAdjustments||{}).some(Boolean)||this.dimensions.changed||
      crop?.width&&(Math.round(crop.width)!==source.width||Math.round(crop.height)!==source.height));
  }
  adjustment(key){
    return photoAdjustmentsFromState(this.state)?.[key]||0;
  }
  setPhoto(key,value){
    this.editor.updateState(s=>{
      const patch=photoAdjustmentStatePatch(s,key?{...photoAdjustmentsFromState(s),[key]:value}:{});
      this.state={...s,...patch};
      return patch;
    });
    this.schedule(true);
  }
  filter(id,strength){
    const row=this.filters.find(f=>f.id===id);
    this.editor.updateState(()=>({filter:row?createStrengthFilter(row.filterFn,strength,id):null,isDesignState:true}));
  }
  transform(options){
    this.editor.updateState(s=>{
      const ad={...s.adjustments};
      if(options.reset){
        const {source}=this.basic;
        ad.rotation=0;ad.isFlippedX=false;ad.isFlippedY=false;
        ad.crop=nativeRect(s,source,{x:0,y:0,width:source.width,height:source.height},{ratio:'custom',ratioTitleKey:'custom'});
      }
      if(options.axis)ad[options.axis]=!ad[options.axis];
      if(options.turn)ad.rotation=normalizedRotation((ad.rotation||0)+options.turn);
      if(options.angle!==undefined)ad.rotation=normalizedRotation(imagePostprocessingCropValues(s,this.basic.source).quarter+options.angle);
      if(options.preset)ad.crop=cropPreset(s,this.basic.source,options.preset);
      if(options.rect){
        const {source}=this.basic,current=imagePostprocessingCropValues(s,source);
        ad.crop=nativeRect(s,source,{...current.rect,...options.rect},{},Object.keys(options.rect)[0]);
      }
      return {adjustments:ad,isDesignState:true};
    });
    // While the area is being set the vendor draws the photo unturned, so a turn is shown in the result.
    if(options.turn||options.angle!==undefined)this.cropMode(false);
  }
  get dimensions(){return imagePostprocessingResizeView(this.state,this.basic.source,this.level||undefined)}
  resize(key,n){
    const view=this.dimensions,{level}=this;
    if(level&&(key==='width'||key==='height'))n/=level[key];
    const resize=key==='width'||key==='height'?dimensionPatch(this.state.resize,view,key,n)
      :key==='locked'?{...this.state.resize,ratioUnlocked:!n}
      :key&&key!=='original'?{...view.presetSizes[key],ratioUnlocked:false}
      :{width:null,height:null,ratioUnlocked:false,manualChangeDisabled:false};
    if(key&&key!=='locked'&&key!=='original'&&!validImageSize(resize))throw Error(koEn('이미지 크기를 확인해 주세요.','Check the dimensions.'));
    this.editor.updateState(()=>({resize,isDesignState:true}));
  }
  history(action){this.host.querySelector('.FIE_topbar-'+action+'-button')?.click()}
  capture(){
    if(!this.ready)throw Error(koEn('원본을 준비하고 있어요.','Waiting for the original.'));
    const frame=this.editor.getCurrentImgData({extension:'png'},1,true);
    try{
      let canvas=frame.imageData.imageCanvas;
      if(canvas&&this.level){
        const box=this.whole(canvas,this.size),cut=document.createElement('canvas');cut.width=box.width;cut.height=box.height;
        cut.getContext('2d').drawImage(canvas,-box.x,-box.y);canvas=cut;
      }
      const dataUrl=canvas?.toDataURL('image/png')||frame.imageData.imageBase64;
      const {source,photoAdjustments,filterStrength}=this.basic;
      const designState={...prepareFilterDesignState(preparePhotoDesignState(frame.designState)),imgSrc:source.url};
      if(photoAdjustments&&Object.values(photoAdjustments).some(Boolean))designState.awiwPhotoAdjustments=photoAdjustments;
      if(filterStrength!==1)designState.filterStrength=filterStrength;
      this.basic.designState=imagePostprocessingDraftGeometry(prepareFilterDesignState(preparePhotoDesignState(designState)),source);
      return {dataUrl,designState};
    }finally{frame?.hideLoadingSpinner?.()}
  }
}
