import {css,html,nothing} from 'lit';
import {styleMap} from 'lit/directives/style-map.js';
import '../../../shared/locales/image-signature.js';
import {koEn as tr,t} from '../../../shared/i18n.js';
import {textSignatureShape,signatureCentre,signatureDefaults,signatureBounds,signatureBrightness,signatureTone,ANCHORS,SNAP_PX,LOOKS,MODELS,FONTS,LIGHTS,DARKS} from '../../../shared/signature-shape.js';

const label=key=>t('imageSignature.'+key);
function panel({state,items,update,add,logo,batch,remove,maker,paint,draw,colour}){
  const file=(key,title)=>html`<div class="line">
    <button type="button" @click=${()=>logo(key,false)}>${title}</button>
    <button type="button" @click=${()=>logo(key,true)}>${tr('자산','Assets')}</button>
    ${maker[key]?html`<img src=${maker[key].imageDataUrl} alt=${maker[key].name}>`:nothing}</div>`;
  const s={...signatureDefaults(),...state};
  const set=patch=>update({...s,...patch});
  const selected=items.find(r=>r.id===s.id);
  const range=(label,key,min,max)=>html`<label>${label} <output>${s[key]}</output>
    <input type="range" min=${min} max=${max} .value=${String(s[key])} @input=${e=>set({[key]:e.target.valueAsNumber})}></label>`;
  const creation=html`
    <form class="lettering" @input=${e=>{
      const form=e.currentTarget;
      form.querySelector('output').textContent=form.elements.namedItem('name').value||'Aa';
      form.querySelector('output').style.fontFamily=form.elements.namedItem('font').value;
    }} @submit=${e=>{
      e.preventDefault();const fields=new FormData(e.target),name=String(fields.get('name')).trim();
      if(name)add({name,kind:'shape',origin:'text',dataUrl:textSignatureShape(name,String(fields.get('font'))).url});
    }}><output style=${styleMap({fontFamily:FONTS[0]})}>Aa</output><label>${tr('글자 서명','Text signature')}<input name="name" required maxlength="40"></label>
    <select name="font" aria-label=${label('font')}>${FONTS.map((font,i)=>html`<option value=${font}>${['Aa','Georgia','Script'][i]}</option>`)}</select>
    <div class="line"><button>${tr('글자로 저장','Save text')}</button></div></form>
    <details><summary>${label('tabLogo')}</summary>
      ${file('logo',label('logoMain'))}
      ${maker.logo?html`<label><input type="checkbox" .checked=${!maker.mono}
        @change=${e=>{maker.mono=!e.target.checked;paint()}}>${tr('원래 색 유지','Keep colours')}</label>
        ${maker.mono?nothing:file('bright',label('logoBright'))}
        <button @click=${()=>add({name:maker.logo.name,kind:maker.mono?'shape':'image',origin:'file',dataUrl:maker.logo.imageDataUrl,
          ...(!maker.mono&&maker.bright?{brightDataUrl:maker.bright.imageDataUrl}:{})})}>${tr('로고 저장','Save logo')}</button>`:nothing}
    </details>
    <details><summary>${label('tabAi')}</summary>
      <form data-draw @submit=${e=>{
        e.preventDefault();const f=new FormData(e.target),text=String(f.get('text')).trim();
        if(text){maker.words=text;maker.drafts=[];draw({text,look:f.get('look'),models:MODELS[f.get('model')],count:2})}
      }}>
      <label>${label('words')}<input required maxlength="40" name="text"></label>
      <label>${label('lookChoice')}<select name="look">${LOOKS.map(k=>html`<option value=${k}>${label('look'+k[0].toUpperCase()+k.slice(1))}</option>`)}</select></label>
      <label>${tr('모델','Model')}<select name="model">${Object.keys(MODELS).map((k,i)=>html`<option value=${k}>${['FLUX.3 + Qwen','FLUX.3','Qwen'][i]}</option>`)}</select></label>
      <button>${tr('시안 그리기','Draw drafts')}</button></form>
      <div class="line">${maker.drafts?.map(item=>html`<button class="thumb" @click=${()=>add({name:maker.words,draftId:item.id})}>
        <img src=${item.url} alt=${item.recipeId}>${tr('저장','Save')}</button>`)}</div>
    </details>`;
  return html`${batch?html`<h3>${label('eyebrow')}</h3>`:html`<p>${label('mine')} · ${label('mineHint')}</p>`}
    ${!batch&&!items.length?html`<p>${label('empty')}</p>`:html`
    <div class="line"><button @click=${()=>set({id:''})}>${tr('없음','None')}</button>
      ${items.map(row=>html`<button class="thumb" aria-pressed=${s.id===row.id} @click=${()=>set({id:row.id})}>
        <img src=${row.url} alt="">${row.name}</button>`)}</div>`}
    ${batch?creation:html`<details class="signature-maker"><summary>${label('make')}</summary>${creation}</details>`}
    ${selected?html`<div class="anchors">${Array.from({length:9},(_,i)=>html`<button aria-label=${label('anchor'+i)}
      aria-pressed=${s.anchor===i} @click=${()=>set({anchor:i})}>${s.anchor===i?'●':'○'}</button>`)}</div>
      ${selected.kind==='shape'?['light','dark'].map((tone,i)=>html`<label>${label(tone)}
        <input type="color" .value=${selected[tone]||(i?DARKS:LIGHTS)[0]} @change=${e=>colour(selected,tone,e.target.value)}></label>`):nothing}
      ${range(tr('크기','Size'),'size',4,40)}${range(tr('회전','Rotation'),'angle',-180,180)}${range(tr('불투명도','Opacity'),'opacity',10,100)}
      <div class="line">${['auto','light','dark'].map((tone,i)=>html`<button aria-pressed=${s.tone===tone} @click=${()=>set({tone})}>${tr(['자동','밝게','어둡게'][i],tone)}</button>`)}</div>
      <label><input type="checkbox" .checked=${s.halo} @change=${e=>set({halo:e.target.checked})}>${tr('외곽선','Outline')}</label>
      <div class="line">${batch?html`<button @click=${batch}>${tr('여러 그림에 적용','Stamp pictures')}</button>`:nothing}
      <button @click=${()=>remove(selected.id)}>${tr('서명 삭제','Delete signature')}</button></div>`:nothing}`;
}
export function signatureFrame(s,items,surface,probe,rect=signatureBounds(surface)){
  if(!s?.id)return;
  const item=items.find(row=>row.id===s.id);
  if(!rect||!item)return;
  const w=rect.width*s.size/100,h=w/(item.ratio||1);
  const {cx,cy,bw,bh}=signatureCentre(s,rect.width,rect.height,w,h);
  const lum=signatureBrightness(surface,rect,probe,(cx-bw/2)/rect.width,(cy-bh/2)/rect.height,bw/rect.width,bh/rect.height);
  return {s,item,rect,w,h,cx,cy,tone:signatureTone(s,lum)};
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
.lettering output {display:grid;place-items:center;min-height:76px;max-width:100%;padding:12px;background:var(--create-surface);border:1px solid var(--create-line);border-radius:var(--radius-12);font-size:var(--font-size-22);color:var(--create-paper);overflow-wrap:anywhere}
.panel .thumb {width:66px}
.panel .thumb[aria-pressed=true] {box-shadow:var(--shadow-ring-accent)}
.anchors {display:grid;grid-template-columns:repeat(3,1fr);width:96px}
.anchors [aria-pressed=true] {color:var(--color-accent)}
.stamp {position:absolute;translate:-50% -50%;cursor:move;touch-action:none}
.stamp :is(img,span) {display:block;width:100%;height:100%;mask-size:100% 100%}
.stamp button {position:absolute;left:50%;bottom:100%;translate:-50% 0;opacity:0;cursor:grab;background:var(--create-panel);color:var(--create-paper);padding:6px;border-radius:var(--radius-pill)}
.stamp:is(:hover,:focus-within) button{opacity:1}
`;

export function signaturePanel(v,api,state,update,environment,batch){
  const w=v.w, maker=v.maker;
  return panel({state,items:w.stamps,update,maker,batch,paint:()=>v.requestUpdate(),
    logo:(key,asset)=>asset?v.pick(key):v.file(key),
    add:data=>w.run(async()=>{
      const item=await api.signature('',data);await w.signatures();
      if(v.maker===maker){update({...signatureDefaults(),id:item.id});v.maker={}}
    }),
    draw:settings=>w.run(async()=>{
      const environmentId=await environment();
      if(!environmentId)throw Error(tr('실행 환경을 선택해 주세요.','Choose an environment.'));
      maker.drafts=(await api.signature('/drafts',{environmentId,...settings})).items||[];v.requestUpdate();
    }),
    colour:(item,tone,value)=>w.run(async()=>{
      await api.signature('/'+encodeURIComponent(item.id),{light:item.light,dark:item.dark,[tone]:value},'PUT');
      await w.signatures();
    }),
    remove:id=>w.run(async()=>{
      if(!await v.ask(tr('서명을 삭제할까요?','Delete signature?'),tr('삭제','Delete'),true))return;
      await api.signature('/'+encodeURIComponent(id),undefined,'DELETE');
      if(v.maker===maker)update(null);
      await w.signatures();
    })
  });
}
