import {html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import {imagePostprocessingHistogram} from '../../../shared/image-viewport.js';
import {previewPixels,paintFilter,paintImageLutRamp} from '../../../shared/image-filter.js';
import {imageAdjustmentFields} from '../../../shared/image-adjustment-fields.js';
import {getLocale,koEn as tr} from '../../../shared/i18n.js';

export class Surface{
  constructor(view){
    this.view=view;
    // Heard before the picture engine, which would otherwise zoom once more from its own wheel and drag its handles while the view is moved.
    this.wheel.capture=this.pointer.capture=true;
  }
  dispose(){
    this.end();this.pan=this.space=false;
    cancelAnimationFrame(this.frame);cancelAnimationFrame(this.plotFrame);this.grid=null;this.state=null;this.sample=null;this.plot=null;
  }
  get field(){return imageAdjustmentFields.find(x=>x.key===this.view.field)}
  get label(){return this.field.label[getLocale()==='ko'?1:0]}
  get tuning(){return this.view.tool==='tune'&&this.view.review==='edit'}
  end=()=>{
    clearTimeout(this.hold);clearTimeout(this.fade);
    if(this.drag?.peek)this.view.compare('edit');
    this.drag=null;this.hud=null;this.view.requestUpdate();
  };
  set(value){
    const {min,max,step=1,key}=this.field;
    const next=Math.max(min,Math.min(max,Math.round(value/step)*step));
    if(next===this.hud)return;
    this.hud=next;this.view.w.photo.setPhoto(key,next);
    this.view.requestUpdate();
  }
  // Space held: the picture moves instead of the value, until the key comes up or the window loses focus.
  hold(on){
    if(on===!!this.space)return;
    this.space=on;this.view.requestUpdate();
  }
  pointer=e=>{
    const {w}=this.view,el=e.currentTarget;
    if(e.type==='pointerup'||e.type==='pointercancel'||e.type==='lostpointercapture'){
      if(e.pointerId===this.drag?.id){
        if(e.type==='pointerup'&&this.hud!=null&&!this.drag.pan&&!this.drag.peek){
          this.set(this.drag.start+(e.clientX-this.drag.x)*(this.field.max-this.field.min)/600);
        }
        this.end();
      }return;
    }
    if(!w.enabled||!w.photo?.ready||!e.isPrimary)return;
    if(e.type==='pointerdown'){
      const pan=e.button===1||this.pan||this.space||e.shiftKey;
      if(!pan&&(e.button!==0||!this.tuning||e.metaKey||e.ctrlKey))return;
      if(w.photo.crop?.view==='crop')return;
      if(pan)e.stopPropagation();
      this.end();el.setPointerCapture(e.pointerId);
      this.drag={id:e.pointerId,x:e.clientX,start:w.photo.adjustment(this.field.key),pan};
      if(!pan)this.hold=setTimeout(()=>{
        if(this.drag&&w.enabled&&this.tuning){this.drag.peek=true;this.view.compare('original')}
      },340);
      return;
    }
    const d=this.drag;
    if(!d||e.pointerId!==d.id||d.peek)return;
    if(d.pan){
      const scale=el.getBoundingClientRect().width/el.clientWidth;
      w.photo.viewport.panBy(e.movementX/scale,e.movementY/scale);return;
    }
    const dx=e.clientX-d.x;
    if(this.hud==null&&Math.abs(dx)<5)return;
    clearTimeout(this.hold);
    this.set(d.start+dx*(this.field.max-this.field.min)/600);
  };
  wheel=e=>{
    const {w}=this.view;
    if(!w.enabled||!w.photo?.ready||this.view.review!=='edit')return;
    e.preventDefault();e.stopPropagation();
    if(!e.shiftKey||!this.tuning){
      // The point under the pointer stays where it is; the shell may scale the page, so the anchor goes back to layout pixels.
      const stage=e.currentTarget.querySelector('.konvajs-content')||e.currentTarget,r=stage.getBoundingClientRect(),scale=r.width/stage.clientWidth;
      const step=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?stage.clientHeight:1)*.0012;
      w.photo.viewport.zoomBy(Math.exp(-Math.max(-.6,Math.min(.6,step))),{x:(e.clientX-r.left)/scale,y:(e.clientY-r.top)/scale});return;
    }
    const {key,min,max,step=1}=this.field;
    this.set((this.hud??w.photo.adjustment(key))+((e.deltaY||e.deltaX)<0?1:-1)*step*(max-min>50?2:1));
    clearTimeout(this.fade);this.fade=setTimeout(this.end,700);
  };
  overlay(){
    const {w,tool,review}=this.view,p=w.photo;
    if(!p?.ready||review!=='edit')return nothing;
    if(tool==='crop'&&p.guide){
      const {x,y,width,height,ellipse,output}=p.guide;
      return html`<div class="guides" ?data-ellipse=${ellipse} style=${styleMap({left:x+'px',top:y+'px',width:width+'px',height:height+'px'})}><span>${output.width} × ${output.height}</span></div>`;
    }
    if(tool==='resize'&&p.size){
      const {source}=w.basic;
      return html`<span class="size-note">${source.width} × ${source.height} → ${p.size.width} × ${p.size.height}</span>`;
    }
    return this.hud==null?nothing:html`<output class="meter">${this.label}<strong>${this.hud>0?'+':''}${this.hud}</strong><i style=${styleMap({'--progress':100*(this.hud-this.field.min)/(this.field.max-this.field.min)+'%'})}></i></output>`;
  }
  hint(){
    return this.tuning&&!this.pan&&!this.space&&this.view.w.photo?.ready?html`<span class="hint">${tr('그림 위에서 좌우로 끌기 · '+this.label+' · 누르고 있으면 원본','Drag across the picture · '+this.label+' · hold for original')}</span>`:nothing;
  }
  refresh(){
    const {w,tool,shadowRoot:root,review,preview}=this.view,p=w?.photo;
    if(!p?.ready||w.e.mode!=='basic')return;
    if(tool==='lut'){
      for(const target of root.querySelectorAll('canvas[data-lut]')){
        const samples=w.luts.find(row=>row.id===target.dataset.lut)?.swatch;
        paintImageLutRamp(target,samples,target.dataset.lut===w.basic.lutId?w.basic.lutStrength:1);
      }
    }
    if(tool==='filter'&&root.querySelector('canvas[data-filter]')!==this.grid){
      this.grid=root.querySelector('canvas[data-filter]');
      try{
        const {original,filterContext}=previewPixels(p.size,p.state,p.editor);
        const nodes=[...root.querySelectorAll('canvas[data-filter]')];
        const draw=()=>{
          if(this.view.w.photo!==p||!nodes[0]?.isConnected)return;
          for(const node of nodes.splice(0,6)){
            paintFilter(node,original,filterContext,p.filters.find(row=>row.id===node.dataset.filter)||{});
          }
          if(nodes.length)this.frame=requestAnimationFrame(draw);
        };
        draw();
      }catch(e){w.report(e)}
    }
    const plot=root.querySelector('canvas[data-histogram]');
    if(!plot)return;
    if(this.plot===plot&&this.state===p.state&&this.review===review&&this.preview===preview)return;
    this.plot=plot;this.state=p.state;this.review=review;this.preview=preview;
    cancelAnimationFrame(this.plotFrame);
    this.plotFrame=requestAnimationFrame(()=>{
      if(!plot.isConnected||w.photo!==p)return;
      const source=root.querySelector('.cover canvas,.cover img')||root.querySelector('.native canvas');
      if(!source)return;
      const paint=()=>{
        if(!plot.isConnected||!source.isConnected||w.photo!==p)return;
        const sample=this.sample??=document.createElement('canvas');
        sample.width=192;sample.height=108;
        const ctx=sample.getContext('2d',{willReadFrequently:true});
        ctx.drawImage(source,0,0,192,108);
        const bins=imagePostprocessingHistogram(ctx.getImageData(0,0,192,108).data);
        const max=Math.max(1,...bins),draw=plot.getContext('2d');
        draw.clearRect(0,0,plot.width,plot.height);draw.fillStyle=getComputedStyle(plot).color;
        bins.forEach((count,i)=>{const height=Math.sqrt(count/max)*plot.height;draw.fillRect(i*4,plot.height-height,3,height)});
      };
      if(source.complete===false)source.addEventListener('load',paint,{once:true,signal:w.scope.signal});else paint();
    });
  }
}
