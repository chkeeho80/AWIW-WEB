import { voiceCues } from '../shared/reminique-voice-line.js';
import { readerCode, rememberedDirection } from '../shared/voice-direction.js';
import { suggestionsVisible, watchSuggestions } from '../shared/image-pair.js';
import { memoryData } from '../ui/data/reminique.js';
import { variationPicker } from './reminique-variation.js';
import { isExpression, expressionLabel, varyExpression, withExpression } from '../shared/reminique-expression-fields.js';
import { getLocale } from '../shared/i18n.js';
import { resolveVideoDuration } from '../shared/composer-video-duration.js';

const writing=['image','video','music','voice'];
const korean=()=>getLocale()==='ko';
function label({field,value,words,reused}){
  if(reused&&field==='writtenDirection')return (korean()?'다시 쓴 작품의 연출 · ':'Direction from reused works · ')+words;
  if(field==='writtenDirection')return (korean()?'보관한 목소리의 연출 · ':'Kept voice direction · ')+words;
  if(field==='voice')return rememberedDirection(value);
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
  function fresh(id,seeded=false){
    clear();
    active=id&&writing.includes(surface)?{id,seeded,touched:new Set(),fixed:{}}:null;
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
    revisit(active,true);
  }
  function mount(root,signal,owner,inspect,editor){
    const doc=root.ownerDocument;
    let timer,version=0;
    const matches=work=>{
      if(!work||active!==work||signal.aborted)return false;
      const current=owner();
      return (current?.scene||current?.work)===work.id;
    };
    clear=()=>{
      clearTimeout(timer);version++;
      if(active){active.seeded=false;delete active.updateOffer;}
      editor.show();
    };
    signal.addEventListener('abort',()=>{
      fresh();clear=revisit=()=>{};
    },{once:true});

    watchSuggestions(doc.defaultView,signal,clear);
    function read(work){
      if(!matches(work)||!suggestionsVisible(doc.defaultView))return;
      const snap=inspect(),d=snap?.draft;
      if(!d||snap.pendingImage||snap.editorVisible||snap.workspace==='edit-image'||snap.jobIds?.length)return;
      if(surface==='music'&&(d.taskType==='repaint'||d.sourceAssetId))return;
      if(surface==='voice'&&(!readerCode(snap)||!d.text?.trim()))return;
      if(surface==='video'&&(!snap.recipe||Object.entries(d).some(([key,value])=>/SourceId$/.test(key)&&value||/SourceIds$/.test(key)&&value?.length)))return;
      // Voice lines and lyrics are content, never instructions.
      const idea=surface==='voice'?'':surface==='music'?d.style||'':d.prompt||'';
      if(idea.length>4000||(!idea.trim()&&['image','video'].includes(surface)))return;
      return {snap,d,idea,key:JSON.stringify([idea,d.recipeId,d.model,d.mode,d.fps,d.taskType,surface==='voice'?[readerCode(snap),d.text]:null])};
    }

    function changes(context,choices,work){
      const {snap,d}=context;
      const result=[];
      // Validate the sound switch against the chosen length, even if sound
      // was edited more recently and comes first in the history.
      for(const choice of [...choices].sort((a,b)=>Number(a.field==='generateAudio')-Number(b.field==='generateAudio'))){
        const {field,value}=choice;
        if(work.touched.has(field)||field==='writtenDirection'&&work.touched.has('voice'))continue;
        if(isExpression(field))continue;
        if(field==='seconds'&&surface==='music'&&(d.lyrics?.trim()||!snap.durationAuto||d.maxDuration===value))continue;
        if(field==='bpm'&&(!snap.aceTempoAuto||d.bpm===value))continue;
        if(field==='generateAudio'){
          const seconds=result.find(r=>r.field==='seconds'&&(!choice.automatic||r.automatic))?.value??d.frames/d.fps;
          if(!resolveVideoDuration(snap.recipe,seconds,d.fps,{generateAudio:value}).valid)continue;
        }
        const apply=editor.prepare(field,field==='writtenDirection'?choice:value);
        if(apply)result.push({...choice,apply});
      }
      const key=surface==='music'?'style':surface==='voice'?'direction':'prompt';
      const original=d[key]||'';
      const cues=result.some(c=>c.field==='voice')?[]:choices.filter(c=>isExpression(c.field)&&!c.automatic&&!work.touched.has(c.field));
      if(cues.length&&(surface!=='voice'||!original.trim())){
        const next=withExpression(surface,original,cues);
        const apply=next!==original&&editor.prepare(key,next);
        if(apply)cues.forEach((cue,i)=>result.push({...cue,apply:()=>i===0&&(d[key]||'')===original&&apply()}));
      }
      return result;
    }
    function offer(work,items,confirmation,review){
      const box=doc.createElement('div');
      box.className='rwc-offer';box.setAttribute('role','group');
      box.setAttribute('aria-label',korean()?'레미니크 제안':'Reminique suggestion');
      const apply=doc.createElement('button'),dismiss=doc.createElement('button');
      apply.type=dismiss.type='button';
      apply.className='rwc-apply';dismiss.className='rwc-dismiss';
      const summary=doc.createElement('span');
      const verb=doc.createElement('strong');verb.textContent=korean()?'적용':'Apply';
      const star=doc.createElement('i');
      star.className='rm-pair-star';star.setAttribute('aria-hidden','true');
      apply.append(star,summary,verb);
      const variation=variationPicker(doc,items,!korean(),()=>work.updateOffer());
      work.updateOffer=()=>{
        items=items.filter(item=>!work.touched.has(item.field==='writtenDirection'?'voice':item.field));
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
      editor.show(box,review);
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
      const data=await memoryData.model({action:'compose',surface,idea:before.idea,...(surface==='voice'?{voiceCues:voiceCues(before.d.text)}:{}),...requested,confirm,variation:confirm?selection?.find(c=>c.varied)?.field:undefined,fixed:Object.keys(work.fixed).length?work.fixed:undefined},{signal});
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
        if(item.apply()&&!isExpression(item.field))remember(target,item);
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
      if(remaining.length)offer(work,remaining,data.offer,data.semantic?{idea:before.idea,token:data.offer}:undefined);
    }
    revisit=(work,fromControl=false)=>{
      if(!matches(work))return;
      clear();
      const serial=version;
      timer=setTimeout(()=>{
        if(fromControl){
          const context=read(work);
          if(!context||(!context.idea.trim()&&!context.d.lyrics?.trim()))return;
        }
        void refresh(work,serial).catch(()=>{if(version===serial)clear();});
      },650);
    };
    function input(event){
      if(!matches(active))return;
      const target=event.target;
      if(!event.isTrusted)return;
      // Protect an unfinished number before blur commits it. This is not a vote.
      const field=target.dataset?.workEditing;
      if(field){touch(field);return;}
      if(!target.hasAttribute('data-work-writing'))return;
      if(event.isComposing)clear();
      else revisit(active);
    }
    // Let the field commit its value before dismissing an offer repaints the draft.
    root.addEventListener('input',input,{signal});
    root.addEventListener('compositionend',input,{signal});
  }
  // A link can supply writing before the screen has loaded its catalog.
  // Any real input, invalidation or work switch cancels that initial lookup.
  function ready(){if(active?.seeded)revisit(active);}
  return {mount,fresh,ready,touch,invalidate:()=>clear()};
}
