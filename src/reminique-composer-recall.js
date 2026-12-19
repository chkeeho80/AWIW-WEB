import { variationPicker } from './reminique-variation.js';
import { isExpression, expressionLabel, varyExpression, withExpression } from '../shared/reminique-expression-fields.js';
import { getLocale } from '../shared/i18n.js';
import { resolveVideoDuration } from '../shared/composer-video-duration.js';

const writing={
  image:'[data-ci-field="prompt"]',video:'[data-cv-field="prompt"]',
  music:'[data-cm-field="style"],[data-cm-field="lyrics"],[data-cm-material]',
  voice:'[data-voice-field="text"]',
};
const shapeOf=(w,h)=>w===h?'square':w>h?'landscape':'portrait';
const korean=()=>getLocale()==='ko';
function label({field,value}){
  if(isExpression(field))return expressionLabel({field,value},!korean());
  if(field==='shape')return korean()?{landscape:'가로',portrait:'세로',square:'정사각형'}[value]:{landscape:'Landscape',portrait:'Portrait',square:'Square'}[value];
  if(field==='seconds')return value+(korean()?'초':' s');
  if(field==='bpm')return value+' BPM';
  if(field==='generateAudio')return value?(korean()?'소리 포함':'Sound on'):(korean()?'무음':'Silent');
  return value[0].toUpperCase()+value.slice(1);
}

// A proposal belongs to one new document, not to the tab's URL or the
// previously selected work. The first video scene survives its initial save.
export function createComposerRecall(surface,remember=()=>{}){
  let active,clear=()=>{},revisit=()=>{};
  function fresh(id){
    clear();
    active=id&&writing[surface]?{id,touched:new Set(),fixed:{}}:null;
  }
  function touch(field,value){
    if(!active)return;
    active.touched.add(field);
    active.updateOffer?.();
    if(surface!=='video'&&surface!=='music')return;
    const valid=field==='shape'?['portrait','landscape','square'].includes(value):
      field==='generateAudio'?typeof value==='boolean':
      field==='bpm'?Number.isInteger(value)&&value>=10&&value<=300:
      Number.isFinite(value)&&(surface==='video'?value>=3&&value<=15:value>=10&&value<=240);
    if(!valid&&!Object.hasOwn(active.fixed,field))return;
    if(valid)active.fixed[field]=value;
    else delete active.fixed[field];
    revisit(active);
  }
  function mount(root,signal,owner,inspect){
    if(!writing[surface])return;
    const doc=root.ownerDocument;
    let timer,version=0,strip,observer;
    const matches=work=>{
      if(!work||active!==work||signal.aborted)return false;
      const current=owner();
      return (current?.scene||current?.work)===work.id;
    };
    clear=()=>{
      clearTimeout(timer);version++;
      if(active)delete active.updateOffer;
      observer?.disconnect();strip?.remove();strip=null;
    };
    signal.addEventListener('abort',()=>fresh(),{once:true});

    function read(work){
      if(!matches(work))return;
      const snap=inspect(),d=snap?.draft;
      if(!d||snap.pendingImage||snap.editorVisible||snap.workspace==='edit-image'||snap.jobIds?.length)return;
      if(surface==='music'&&(d.taskType==='repaint'||d.sourceAssetId))return;
      if(surface==='voice'&&(snap.mode!=='tts'||d.model!=='qwen3-tts-custom-voice'||d.way!=='reader'||snap.referenceChoice==='custom'||!d.text?.trim()))return;
      if(surface==='video'&&(!snap.recipe||Object.entries(d).some(([key,value])=>/SourceId$/.test(key)&&value||/SourceIds$/.test(key)&&value?.length)))return;
      // Voice lines and lyrics are content, never instructions.
      const idea=surface==='voice'?'':surface==='music'?d.style||'':d.prompt||'';
      if(idea.length>4000||(!idea.trim()&&['image','video'].includes(surface)))return;
      return {snap,d,idea,key:JSON.stringify([idea,d.recipeId,d.model,d.mode,d.fps,d.taskType])};
    }

    // Run the same handlers as the editor, including frame alignment and
    // manual tempo/length switches. Synthetic events never count as votes.
    function changes(context,choices,work){
      const {snap,d}=context;
      const query=key=>root.querySelector('[data-'+({music:'cm',video:'cv',image:'ci',voice:'voice'})[surface]+'-field="'+key+'"]');
      const editable=el=>el&&!el.disabled&&!el.readOnly;
      function canSet(key,value){
        if((key==='duration'||key==='maxDuration')&&root.querySelector('[data-sd-duration].is-dragging,[data-sd-duration] .sd-dial-input'))return false;
        const input=query(key);
        if(!editable(input))return false;
        if(input.type==='number'){
          const check=input.cloneNode();check.value=String(value);
          return Number.isFinite(value)&&check.validity.valid;
        }
        if(input.tagName==='SELECT')return [...input.options].some(o=>o.value===value&&!o.disabled);
        return input.type==='checkbox'&&typeof value==='boolean';
      }
      function set(key,value){
        const input=query(key);
        if(!editable(input))return;
        if(input.type==='checkbox')input.checked=value;
        else input.value=String(value);
        input.dispatchEvent(new doc.defaultView.Event(input.tagName==='SELECT'?'change':'input',{bubbles:true}));
      }
      const result=[];
      // Validate the sound switch against the chosen length, even if sound
      // was edited more recently and comes first in the history.
      for(const choice of [...choices].sort((a,b)=>Number(a.field==='generateAudio')-Number(b.field==='generateAudio'))){
        const {field,value}=choice;
        if(work.touched.has(field))continue;
        const add=apply=>result.push({...choice,apply});
        if(field==='shape'){
          if(!d.width||!d.height||shapeOf(d.width,d.height)===value)continue;
          if(surface==='image'){
            const button=root.querySelector('[data-ci-action="size"][data-value="'+value+'"]');
            if(editable(button))add(()=>button.click());
          }else{
            const short=Math.min(d.width,d.height),long=Math.max(d.width,d.height);
            // Do not invent a different resolution to rotate a square.
            if(short===long)continue;
            const w=value==='landscape'?long:short,h=value==='portrait'?long:short;
            if(canSet('width',w)&&canSet('height',h))add(()=>{set('width',w);set('height',h);});
          }
        }else if(field==='seconds'&&surface==='video'){
          const duration=resolveVideoDuration(snap.recipe,value,d.fps,{generateAudio:d.generateAudio});
          if(duration.valid&&duration.frames!==d.frames&&canSet('duration',value))add(()=>set('duration',value));
        }else if(field==='generateAudio'){
          if(d.generateAudio===value||!canSet('generateAudio',value))continue;
          if(value&&(!snap.recipe.audioSupport?.available||!(snap.recipe.models?.audioVaes||[]).includes(d.models?.audioVae||snap.recipe.defaults?.models?.audioVae)))continue;
          const seconds=result.find(r=>r.field==='seconds'&&(!choice.automatic||r.automatic))?.value??d.frames/d.fps;
          if(resolveVideoDuration(snap.recipe,seconds,d.fps,{generateAudio:value}).valid)add(()=>set('generateAudio',value));
        }else if(field==='seconds'&&surface==='music'){
          if(!d.lyrics?.trim()&&snap.durationAuto&&d.maxDuration!==value&&canSet('maxDuration',value))add(()=>set('maxDuration',value));
        }else if(field==='bpm'){
          if(d.recipeId==='ace-step-1.5'&&snap.aceTempoAuto&&d.bpm!==value&&canSet('bpm',value))add(()=>set('bpm',value));
        }else if(field==='voice'&&d.speaker!==value&&canSet('speaker',value)){
          add(()=>set('speaker',value));
        }
      }
      const key=surface==='music'?'style':surface==='voice'?'instruct':'prompt';
      const original=d[key]||'',input=query(key);
      const cues=choices.filter(c=>isExpression(c.field)&&!c.automatic&&!work.touched.has(c.field));
      if(cues.length&&editable(input)&&input.value===original&&(surface!=='voice'||!original.trim())){
        const next=withExpression(surface,original,cues);
        if(next!==original&&(!(input.maxLength>0)||next.length<=input.maxLength)){
          // All listed cues share one apply button. Write once to avoid
          // losing the next cue during an editor rerender.
          cues.forEach((cue,i)=>result.push({...cue,apply:()=>{
            if(!i&&query(key)?.value===original)set(key,next);
          }}));
        }
      }
      return result;
    }
    function offer(work,items,confirmation){
      const box=strip=doc.createElement('div');
      box.setAttribute('data-work-accessory','');
      box.className='rwc-offer';box.setAttribute('role','group');
      box.setAttribute('aria-label',korean()?'레미니크 제안':'Reminique suggestion');
      const apply=doc.createElement('button'),dismiss=doc.createElement('button');
      apply.type=dismiss.type='button';
      apply.className='rwc-apply';dismiss.className='rwc-dismiss';
      const summary=doc.createElement('span');
      const verb=doc.createElement('strong');verb.textContent=korean()?'적용':'Apply';
      apply.append(summary,verb);
      const variation=variationPicker(doc,items,!korean(),()=>work.updateOffer());
      work.updateOffer=()=>{
        items=items.filter(item=>!work.touched.has(item.field));
        if(!items.length){clear();return;}
        const preview=varyExpression(items,variation?.value);
        summary.textContent=preview.map(label).join(' · ');
        summary.setAttribute('aria-live','polite');
        apply.title=(korean()?'레미니크가 기억한 설정 적용 · ':'Apply remembered settings · ')+summary.textContent;
        apply.setAttribute('aria-label',apply.title);
      };
      work.updateOffer();
      dismiss.textContent='×';dismiss.title=korean()?'이번 작업에서 제안 닫기':'Dismiss for this work';
      dismiss.setAttribute('aria-label',dismiss.title);
      dismiss.onclick=()=>fresh();
      apply.onclick=event=>{
        if(!event.isTrusted||apply.disabled)return;
        apply.disabled=true;
        // Recheck consent, saved preferences and controls at selection time.
        const serial=version;
        if(variation)variation.disabled=true;
        void refresh(work,serial,varyExpression(items,variation?.value),confirmation).catch(()=>{if(serial===version)clear();});
      };
      box.append(apply);
      if(variation)box.append(variation);
      box.append(dismiss);
      const attach=()=>{
        if(!matches(work)){clear();return;}
        const bar=root.querySelector('[data-composer-workbar="'+surface+'"]');
        if(bar&&box.parentNode!==bar)bar.append(box);
      };
      observer=new doc.defaultView.MutationObserver(attach);
      observer.observe(root,{childList:true,subtree:true});attach();
    }
    async function refresh(work,serial,selection,confirm){
      const before=read(work);
      if(!before){if(selection)clear();return;}
      // A video's first autosave changes its work id but preserves the
      // scene. Wait off the saving path and issue receipts for the final id.
      if(before.snap.initialSave){
        await before.snap.initialSave;
        if(serial===version)return refresh(work,serial,selection,confirm);
        return;
      }
      const requested=owner();
      const response=await fetch('/api/reminique/model-experience',{method:'POST',signal,
        headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},
        body:JSON.stringify({action:'compose',surface,idea:before.idea,...requested,confirm,variation:confirm?selection?.find(c=>c.varied)?.field:undefined,fixed:Object.keys(work.fixed).length?work.fixed:undefined})});
      const data=response.ok?await response.json():null;
      if(serial!==version)return;
      const context=read(work);
      if(!data?.choices?.length||context?.key!==before.key){clear();return;}
      const target=owner();
      if(surface==='video'&&requested.work==='new'&&(target.work!=='new'||context.snap.initialSave)){
        // The old one-use confirmation may already have been consumed.
        return refresh(work,serial,selection);
      }
      if(selection&&!confirm&&data.offer)return refresh(work,serial,selection,data.offer);
      const apply=item=>{
        if(!isExpression(item.field))remember(target,item);
        item.apply();
      };
      if(selection){
        const approved=data.choices.filter(row=>(!isExpression(row.field)||row.confirmed)&&selection.some(prev=>prev.field===row.field&&prev.value===row.value));
        const selected=changes(context,approved,work);
        if(selection.some(c=>c.varied)&&!selected.some(c=>c.varied&&c.confirmed)){clear();return;}
        fresh();
        for(const item of selected)apply(item);
        return;
      }
      const options=changes(context,data.choices,work);
      for(const item of options.filter(row=>row.automatic)){
        touch(item.field);apply(item);
      }
      const remaining=options.filter(row=>!row.automatic);
      if(remaining.length)offer(work,remaining,data.offer);
    }
    revisit=work=>{
      if(!matches(work))return;
      clear();
      const serial=version;
      timer=setTimeout(()=>{
        const context=read(work);
        if(!context||(!context.idea.trim()&&!context.d.lyrics?.trim()))return;
        void refresh(work,serial).catch(()=>{if(version===serial)clear();});
      },650);
    };
    function input(event){
      if(!matches(active))return;
      const target=event.target;
      if(target.matches('[data-cm-duration-auto],[data-cv-field="frames"],[data-cv-field="fps"]'))touch('seconds');
      if(target.matches('[data-cm-tempo-auto]'))touch('bpm');
      if(target.matches('[data-cv-field="recipeId"],[data-ci-field="recipeId"],[data-cm-recipe],[data-voice-field="model"]')){fresh();return;}
      if(!event.isTrusted||!target.matches(writing[surface]))return;
      clear();
      if(event.isComposing)return;
      const work=active,serial=version;
      timer=setTimeout(()=>void refresh(work,serial).catch(()=>{if(version===serial)clear();}),650);
    }
    root.addEventListener('input',input,{signal,capture:true});
    root.addEventListener('compositionend',input,{signal,capture:true});
    root.addEventListener('click',event=>{
      if(event.isTrusted&&event.target.closest('[data-ci-action="reuse"],[data-cv-action="reuse"],[data-cm-action="reuse"],[data-voice-action="reuse"]'))fresh();
    },{signal,capture:true});
  }
  return {mount,fresh,touch};
}
