import {css,html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import '../../../shared/locales/image-signature.js';
import {koEn as tr,t} from '../../../shared/i18n.js';
import '../question/question.ts';
import {textSignatureShape,signatureCentre,signatureDefaults,signatureBounds,signatureBrightness,signatureTone,ANCHORS,SNAP_PX,LOOKS,MODELS,FONTS,LIGHTS,DARKS} from '../../../shared/signature-shape.js';

const label=key=>t('imageSignature.'+key);
function panel({state,items,update,add,logo,batch,remove,maker,paint,draw,colour,trouble,dismiss}){
  const file=(key,title)=>html`<div class="line">
    <button type="button" @click=${()=>logo(key,false)}>${title}</button>
    <button type="button" @click=${()=>logo(key,true)}>${tr('자산','Assets')}</button>
    ${maker[key]?html`<img src=${maker[key].imageDataUrl} alt=${maker[key].name}>`:nothing}</div>`;
  const s={...signatureDefaults(),...state};
  const set=patch=>update({...s,...patch});
  const selected=items.find(r=>r.id===s.id);
  const {way='text',font=FONTS[0]}=maker,turn=patch=>{Object.assign(maker,patch);paint()};
  const words=(name,rows,on,pick)=>html`<div class="line" role="group" aria-label=${name}>${rows.map(([id,text,face])=>html`<button type="button" aria-pressed=${on===id}
    style=${styleMap({fontFamily:face})} @click=${()=>pick(id)}>${text}</button>`)}</div>`;
  const form=(run,content)=>html`<form class="lettering" @submit=${e=>{
    e.preventDefault();const text=String(new FormData(e.target).get('name')).trim();if(text)run(text);if(way==='text')e.target.reset();
  }}><input name="name" class="write" required maxlength="40" autocomplete="off" spellcheck="false" placeholder=${tr('서명할 글자를 쓰세요','Write your signature')} aria-label=${label('words')}
    style=${styleMap({fontFamily:way==='text'?font:null})}>${content}</form>`;
  const creation=html`${words(label('make'),[['text',tr('글자로','Letters')],['logo',label('tabLogo')],['ai',label('tabAi')]],way,way=>turn({way}))}
    ${way==='text'?form(name=>add({name,kind:'shape',origin:'text',dataUrl:textSignatureShape(name,font).url}),html`
      ${words(label('font'),FONTS.map((face,i)=>[face,['Aa','Georgia','Script'][i],face]),font,font=>turn({font}))}
      <button class="do">${tr('서명으로 저장','Save as a signature')}</button>`):
    way==='logo'?html`${file('logo',label('logoMain'))}
      ${maker.logo?html`<label><input type="checkbox" .checked=${!maker.mono} @change=${e=>turn({mono:!e.target.checked})}>${tr('원래 색 유지','Keep colours')}</label>
        ${maker.mono?nothing:file('bright',label('logoBright'))}
        <button type="button" class="do" @click=${()=>add({name:maker.logo.name,kind:maker.mono?'shape':'image',origin:'file',dataUrl:maker.logo.imageDataUrl,
          ...(!maker.mono&&maker.bright?{brightDataUrl:maker.bright.imageDataUrl}:{})})}>${tr('서명으로 저장','Save as a signature')}</button>`:nothing}`:
    html`${form(text=>{turn({words:text,drafts:[]});draw({text,look:maker.look||LOOKS[0],models:MODELS[maker.model||Object.keys(MODELS)[0]],count:2})},html`
      ${words(label('lookChoice'),LOOKS.map(k=>[k,label('look'+k[0].toUpperCase()+k.slice(1))]),maker.look||LOOKS[0],look=>turn({look}))}
      ${words(tr('모델','Model'),Object.keys(MODELS).map((k,i)=>[k,['FLUX.3 + Qwen','FLUX.3','Qwen'][i]]),maker.model||Object.keys(MODELS)[0],model=>turn({model}))}
      <button class="do">${tr('시안 그리기','Draw drafts')}</button>`)}
      <div class="line">${maker.drafts?.map(item=>html`<button type="button" class="thumb" @click=${()=>add({name:maker.words,draftId:item.id})}>
        <img src=${item.url} alt=${item.recipeId}>${tr('저장','Save')}</button>`)}</div>`}`;
  const kept=html`<div class="line">${items.map(row=>html`<button class="thumb" aria-pressed=${s.id===row.id} @click=${()=>set({id:row.id})}><img src=${row.url} alt="">${row.name}</button>`)}</div>`;
  const colours=selected?.kind==='shape'?['light','dark'].map((tone,i)=>html`<label>${label(tone)}
    <input type="color" .value=${selected[tone]||(i?DARKS:LIGHTS)[0]} @change=${e=>colour(selected,tone,e.target.value)}></label>`):nothing;
  const drop=()=>html`<button @click=${e=>remove(selected.id,e.target.closest('.panel').querySelector('awiw-question'))}>${tr('서명 삭제','Delete signature')}</button>`;
  // Its place, size and look are set on the picture or video itself and in the row; this window keeps, makes and (pictures) stamps.
  // The window lies over the screen: what it asks, what it is doing and what went wrong stand in it.
  const said=maker.drawing?html`<div class="line" role="status">${tr('시안을 그리고 있어요','Drawing the drafts')}
      <button type="button" @click=${()=>maker.drawing.abort()}>${tr('멈추기','Stop')}</button></div>`:
    trouble?html`<div class="line" role="alert" data-error>${trouble}<button type="button" aria-label=${tr('닫기','Close')} @click=${dismiss}>×</button></div>`:nothing;
  return html`<fieldset ?disabled=${!!maker.drawing}><h3>${label('mine')}</h3>${items.length?kept:html`<p>${label('empty')}</p>`}
    ${selected?html`<div class="line">${colours}${drop()}${batch?html`<button @click=${batch}>${tr('여러 그림에 찍기','Stamp several pictures')}</button>`:nothing}</div>`:nothing}
    <awiw-question></awiw-question></fieldset>${said}
    <fieldset ?disabled=${!!maker.drawing}><h3>${label('make').replace(/^\+ /,'')}</h3>${creation}</fieldset>`;
}
/** `shown` turns the brightness of the stored picture into the one it is shown and saved with. */
export function signatureFrame(s,items,surface,probe,rect=signatureBounds(surface),shown=lum=>lum){
  if(!s?.id)return;
  const item=items.find(row=>row.id===s.id);
  if(!rect||!item)return;
  const w=rect.width*s.size/100,h=w/(item.ratio||1);
  const {cx,cy,bw,bh}=signatureCentre(s,rect.width,rect.height,w,h);
  const lum=signatureBrightness(surface,rect,probe,(cx-bw/2)/rect.width,(cy-bh/2)/rect.height,bw/rect.width,bh/rect.height);
  return {s,item,rect,w,h,cx,cy,tone:signatureTone(s,shown(lum))};
}
export function signatureLayer(frame,move){
  if(!frame)return nothing;
  const {s,item,rect,w,h,cx,cy,tone}=frame;
  const url=tone==='dark'&&item.brightUrl?item.brightUrl:item.url;
  const shape=item.kind==='shape';
  return html`<div class="stamp" style=${styleMap({left:(rect.x+cx)+'px',top:(rect.y+cy)+'px',width:w+'px',height:h+'px',
    opacity:String(s.opacity/100),rotate:s.angle+'deg',filter:s.halo?'drop-shadow(0 0 2px '+(tone==='dark'?LIGHTS:DARKS)[0]+')':null})}
    @pointerdown=${e=>{
      if(e.button!==0)return;
      const el=e.currentTarget,box=el.getBoundingClientRect();
      el.drag={x:e.clientX-box.left-box.width/2,y:e.clientY-box.top-box.height/2,turn:e.target.hasAttribute('data-turn')};
      el.setPointerCapture(e.pointerId);
    }}
    @pointermove=${e=>{
      const el=e.currentTarget;
      if(!el.hasPointerCapture(e.pointerId))return;
      const parent=el.parentElement,box=parent.getBoundingClientRect(),scale=box.width/parent.clientWidth;
      const px=(e.clientX-box.left)/scale-rect.x,py=(e.clientY-box.top)/scale-rect.y;
      if(el.drag.turn){
        const angle=Math.atan2(px-cx,cy-py)*180/Math.PI,step=Math.round(angle/15)*15;
        move({...s,angle:Math.abs(step-angle)<3?step:Math.round(angle)});return;
      }
      const x=px-el.drag.x/scale,y=py-el.drag.y/scale;
      let anchor=null,distance=SNAP_PX;
      ANCHORS.forEach((_,i)=>{
        const point=signatureCentre({...s,anchor:i},rect.width,rect.height,w,h);
        const d=Math.hypot(point.cx-x,point.cy-y);
        if(d<distance){anchor=i;distance=d}
      });
      const limit=n=>Math.max(0,Math.min(1,n));
      move({...s,anchor,x:limit(x/rect.width),y:limit(y/rect.height)});
    }}>
    ${shape?html`<span role="img" aria-label=${item.name} style=${styleMap({maskImage:'url("'+url+'")',backgroundColor:item[tone]||(tone==='light'?LIGHTS:DARKS)[0]})}></span>`:
    html`<img draggable="false" src=${url} alt=${item.name}>`}
    <button data-turn aria-label=${label('angle')}>↻</button></div>`;
}
export const signatureStyles=css`
.panel fieldset {display:contents}
.panel fieldset~fieldset h3 {margin-top:26px}
.panel [data-error] {color:var(--create-warning)}
.panel .write {display:block;width:100%;height:84px;padding:0 16px;border:none;outline:none;border-radius:var(--radius-12);background:color-mix(in srgb,var(--create-paper) 6%,transparent);text-align:center;font-size:var(--font-size-36);color:var(--create-paper)}
.panel .write:focus-visible {background:color-mix(in srgb,var(--create-paper) 10%,transparent)}
.panel .write::placeholder {line-height:2.6;font-size:var(--font-size-create-body);color:var(--color-ink-muted)}
.panel .thumb {width:84px;padding-bottom:6px;border-bottom:2px solid transparent;overflow:hidden;text-overflow:ellipsis}
.panel .thumb[aria-pressed=true] {border-color:currentColor}
.stamp {position:absolute;translate:-50% -50%;cursor:move;touch-action:none}
.stamp :is(img,span) {display:block;width:100%;height:100%;mask-size:100% 100%}
.stamp button {position:absolute;left:50%;bottom:100%;translate:-50% 0;opacity:0;cursor:grab;background:var(--create-panel);color:var(--create-paper);padding:6px;border-radius:var(--radius-pill)}
.stamp:is(:hover,:focus-within) button{opacity:1}
`;

export function signaturePanel(v,api,state,update,environment,batch){
  const w=v.w, maker=v.maker;
  return panel({state,items:w.stamps,update,maker,batch,paint:()=>v.requestUpdate(),trouble:w.error,dismiss:()=>{w.error='';v.requestUpdate()},
    logo:(key,asset)=>asset?v.pick(key):v.file(key),
    add:data=>w.run(async()=>{
      const item=await api.signature('',data);await w.signatures();
      if(v.maker===maker){update({...signatureDefaults(),id:item.id});v.maker={};v.closeSignatures?.()}
    }),
    draw:settings=>w.run(async()=>{
      const environmentId=await environment();
      if(!environmentId)throw Error(tr('실행 환경을 선택해 주세요.','Choose an environment.'));
      const drawing=maker.drawing=new AbortController();v.requestUpdate();
      try{maker.drafts=(await api.signature('/drafts',{environmentId,...settings},undefined,drawing.signal)).items||[]}
      finally{maker.drawing=null;v.requestUpdate()}
    }),
    colour:(item,tone,value)=>w.run(async()=>{
      await api.signature('/'+encodeURIComponent(item.id),{light:item.light,dark:item.dark,[tone]:value},'PUT');
      await w.signatures();
    }),
    remove:async(id,question)=>{
      Object.assign(question,{text:tr('서명을 삭제할까요?','Delete signature?'),yesLabel:tr('삭제','Delete'),noLabel:tr('취소','Cancel'),danger:true});
      if(await question.ask('no'))await w.run(async()=>{
        await api.signature('/'+encodeURIComponent(id),undefined,'DELETE');
        if(v.maker===maker)update(null);
        await w.signatures();
      });
    }
  });
}
