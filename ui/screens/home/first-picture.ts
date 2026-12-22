import {html,nothing} from 'lit';
import {getLocale} from '../../../shared/i18n.js';
import type {PictureJob,PicturePlan,PictureState} from '../../data/first-run.ts';
import type {HomeModel} from '../../data/home.ts';
import {isPreparing} from './background.ts';
import type {Welcome} from './first-run.ts';
import {gigabytes,tr} from './first-run-text.ts';
import type {Option} from './talk.ts';

const MAKING=['downloading','generating','saving'];
const SHAPES=['square','portrait','landscape'];
const ABOUT:Record<string,string>={'z-image-turbo':'descZit',krea2:'descKrea','moss-image':'descMoss'};
const nameOf=(id:string,items:HomeModel[])=>items.find(item=>item.id===id)?.name||id;

/** Step 5: one sentence becomes the first picture. */
export async function firstPicture(welcome:Welcome):Promise<void>{
  const {talk,data}=welcome;
  let state=await talk.quiet(data.picture());
  if(state?.job&&MAKING.includes(state.job.status))return watch(welcome,state.job,state.items||[]);
  if(!state?.environment)state=await waitForEngine(welcome);
  const drafted=state&&await draft(welcome);
  if(!drafted)return talk.settle(tr('q_pic'),tr('a_later'));
  await talk.settle(tr('q_pic'),drafted.idea);
  return review(welcome,drafted.idea,drafted.plan,drafted.plan.items||state!.items||[]);
}
/** Goes on by itself once the engine is ready; nothing when the person does not wait. */
async function waitForEngine({talk,data,background}:Welcome):Promise<PictureState|null>{
  await talk.say(tr('picNoEngine'));
  if(!isPreparing(background.engine?.status)&&!isPreparing((await talk.quiet(data.engine()))?.status)){
    talk.add(tr('picEngineLater'));
    await talk.choose([['next',tr('goOn'),'main']]);
    return null;
  }
  talk.add(tr('picEngineWait'));
  background.watch('engine');
  let left=false;
  void talk.choose([['later',tr('later'),'quiet']]).then(()=>{left=true},()=>{});
  for(;;){
    await talk.wait(3000);
    if(left)return null;
    const state=await talk.quiet(data.picture());
    if(state?.environment){talk.clear();return state;}
  }
}
/** The sentence, and the draft an AI (or nobody) makes of it. Nothing when the person puts it off. */
async function draft({talk,data,context}:Welcome):Promise<{idea:string;plan:PicturePlan}|null>{
  const helped=(await talk.quiet(data.brain()))?.kind;
  await talk.say(tr('picQ'));
  talk.add(tr('picSub'));
  let idea='',note='',offered=false;
  const tell=(text:string)=>{note=text;talk.changed();};
  const form=talk.form<string|null>((done,checking)=>html`<form class="field wide" ?inert=${checking} @submit=${(event:SubmitEvent)=>{
        event.preventDefault();
        if(idea.trim()){done(idea.trim());return;}
        tell(tr('picField'));
      }}><label>${tr('picField')}<textarea class="idea" rows="2" maxlength="600" .value=${idea} @input=${({target}:{target:HTMLTextAreaElement})=>{idea=target.value}}
          @keydown=${(event:KeyboardEvent)=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();(event.target as HTMLTextAreaElement).form!.requestSubmit();}}}></textarea></label>
      ${offered?nothing:html`<div class="chips">${['picIdea1','picIdea2','picIdea3'].map(key=>html`<button type="button" class="chip" @click=${()=>{idea=tr(key);talk.changed();}}>${tr(key)}</button>`)}</div>
      <div class="actions"><button class="button main">${tr(!helped||helped==='none'?'picNext':'picAsk')}</button><button type="button" class="button quiet" @click=${()=>done(null)}>${tr('later')}</button></div>`}</form><p class="note" role="status">${note}</p>`,'.idea');
  for(;;){
    const answer=await form.next();
    if(answer===null)return null;
    offered=false;
    tell(tr('picWriting'));
    try{
      const body={idea:answer,language:getLocale()==='ko'?'ko':'en'};
      let plan=await data.suggestPicture(body);
      if(plan.writerOffer){
        const {text,options}=context.pictureWriter(plan.writerOffer);
        offered=true;
        tell(text);
        const {key}=await talk.choose([['later',tr('later'),'quiet'],...options.map(({id,title,best}):Option=>best?[id,title,'main']:[id,title])]);
        if(key==='later')return null;
        tell(tr('picWriting'));
        plan=await data.suggestPicture({...body,writerChoice:{token:plan.writerOffer.token,id:key}});
      }
      return {idea:answer,plan};
    }catch(error){
      talk.signal.throwIfAborted();
      offered=false;
      tell(tr('error',{message:(error as Error).message}));
    }
  }
}
/** The draft on the table: model, prompt and framing can still change before it is drawn. */
async function review(welcome:Welcome,idea:string,plan:PicturePlan,items:HomeModel[]):Promise<void>{
  const {talk,data,context}=welcome,draft=plan as Parameters<typeof context.pictureChoice>[0];
  const drafted=(plan.prompt||idea).trim(),framing=plan.shape as string||'square',other=context.pictureChoice(draft,items),writer=context.writerLabel(plan.brain);
  let model=plan.model,prompt=drafted,shape=framing,tookEdit=false;
  const mine=plan.editSuggestions?.shape as string|undefined;
  await talk.say(tr(plan.brain?.kind==='none'?'picPickedNone':'picPicked'));
  if(writer)talk.add(writer);
  if(plan.reason)talk.add(plan.reason);
  // Another model Reminique would pick is only worth saying while the prompt is the one it was compared with.
  const fits=()=>other&&prompt.trim()===drafted;
  talk.show(()=>fits()?html`<p class="sub">${other!.reason}</p>`:nothing);
  talk.show(()=>html`<div class="cards">${items.map(item=>html`<button type="button" class="card ${item.id===model?'on':''}" aria-pressed=${item.id===model} @click=${()=>{model=item.id;talk.changed();}}>
    <svg aria-hidden="true"><rect/></svg><span class="card-top">${fits()&&other!.model===item.id?other!.tag:item.id===model?tr('picRec'):''}<span class="check">✓</span></span>
    <strong>${item.name}</strong><span class="about">${tr(ABOUT[item.id]||'descZit')}</span>
    <span class="tags"><span class="tag ${item.owned?'have':''}">${item.owned?tr('picHave'):item.owned===false?tr('picNeed',{gb:gigabytes(item.missingBytes)}):tr('picUnknown')}</span>
      <span class="tag">${tr(item.license==='krea-community'?'licKrea':'licFree')}</span></span></button>`)}</div>`);
  talk.show(()=>html`<div class="field wide"><label>${tr('picPrompt')}<textarea class="prompt" rows="4" maxlength="4000" .value=${prompt} @input=${({target}:{target:HTMLTextAreaElement})=>{prompt=target.value;talk.changed();}}></textarea></label>
    <div class="chips" role="group">${SHAPES.map(name=>html`<button type="button" class="chip" aria-pressed=${name===shape} @click=${()=>{shape=name;talk.changed();}}>${tr('shape_'+name)}</button>`)}</div>
    ${mine?html`<button type="button" class="chip mine" @click=${()=>{tookEdit=true;shape=mine;talk.changed();}}>${tr(!tookEdit?'useEdit':shape===mine?'editTaken':'editAgain')} · ${tr('shape_'+mine)}</button>`
      :plan.editDefaults?.includes('shape')?html`<small>${tr('fromEdits')}</small>`:nothing}</div>`);
  for(;;){
    const act=await talk.answer<'draw'|'later'>(done=>{
      const chosen=items.find(item=>item.id===model);
      return html`<div class="actions"><button type="button" class="button main" @click=${()=>done('draw')}>${chosen?.owned===false?tr('picDrawDl',{gb:gigabytes(chosen.missingBytes)}):tr('picDraw')}</button>
        <button type="button" class="button quiet" @click=${()=>done('later')}>${tr('later')}</button></div>`;
    },'.actions .main');
    if(act==='later')return talk.settle(tr('q_pic'),tr('a_later'));
    const text=prompt.trim();
    if(!text)continue;
    try{
      const job=await data.createPicture({model,prompt:text,shape,pictureReceipt:plan.pictureReceipt,reviewedPicks:tookEdit?['shape']:[],...(shape===framing?{}:{editedFields:['shape']})});
      await talk.settle(tr('q_model'),nameOf(model,items));
      return await watch(welcome,{...job,intent:context.reviewCues(draft,text!==drafted)},items);
    }catch(error){talk.signal.throwIfAborted();talk.add(tr('error',{message:(error as Error).message}));}
  }
}
function stage({status,model,download,progress}:PictureJob,items:HomeModel[]):[string,number]{
  if(status==='saving')return [tr('picSave'),100];
  if(status==='generating'){
    const percent=Math.round(progress?.percent||0);
    return [tr('picGen')+' · '+(percent?percent+'%':tr('picLoad')),percent];
  }
  const {completedBytes=0,totalBytes=0}=download||{};
  return [`${tr('picDl',{model:nameOf(model,items)})} · ${gigabytes(completedBytes)} / ${gigabytes(totalBytes)}GB`,totalBytes?Math.min(100,completedBytes/totalBytes*100):0];
}
/** Download, drawing and saving as they happen; leaving keeps the job going. */
async function watch(welcome:Welcome,started:PictureJob,items:HomeModel[]):Promise<void>{
  const {talk,data,context}=welcome;
  let job=started,left=false;
  talk.show(()=>{
    const [text,percent]=stage(job,items);
    return html`<div class="making ${job.status==='generating'&&!percent?'waiting':''}">${text}<i><b style="width:${percent}%"></b></i></div>`;
  });
  void talk.choose([['leave',tr('picLeave'),'quiet']]).then(()=>{left=true},()=>{});
  while(MAKING.includes(job.status)){
    await talk.wait(1000);
    if(left){talk.clear();talk.add(tr('picBg'));return talk.settle(tr('q_pic'),tr('a_picLeft'));}
    job=await talk.quiet(data.pictureJob())||job;
    talk.changed();
  }
  talk.clear();
  if(job.status==='complete'){
    const {image,review}=job;
    talk.show(()=>html`<figure><img alt="" src=${image?.url||''}>${image?.assetUrl?html`<figcaption><a href=${image.assetUrl}>${tr('picOpen')}</a></figcaption>`:nothing}
      ${review?html`<button type="button" class="review" @click=${()=>welcome.review({...job,intent:job.id===started.id?started.intent:undefined})}>✧ ${context.reviewLabel(review)}</button>`:nothing}</figure>`);
    return talk.say(tr('picDone'));
  }
  await talk.say(tr('picFail',{message:job.error||job.status}));
  const {key}=await talk.choose([['retry',tr('retry'),'main'],['later',tr('later'),'quiet']]);
  await talk.settle(tr('q_pic'),key==='later'?tr('a_later'):'');
  if(key==='retry')return firstPicture(welcome);
}
