import {html,nothing} from 'lit';
import {prepareDefault} from '../../data/comfy-setup.ts';
import {hasStopped,isPreparing} from './background.ts';
import type {Welcome} from './first-run.ts';
import {gigabytes,tr} from './first-run-text.ts';

/** Step 2: the built-in ComfyUI. */
export async function prepareEngine({talk,data,background}:Welcome){
  const engine=await talk.quiet(data.engine()),status=engine?.status||'';
  const tell=async(text:string,sub:string,answer:string)=>{
    await talk.say(tr(text));
    talk.add(tr(sub));
    if(status==='complete')await talk.wait(1700);
    else await talk.choose([['next',tr('goOn'),'main']]);
    await talk.settle(tr('q_engine'),tr(answer));
  };
  background.engine=engine;
  if(status==='complete')return tell('engineReady','engineReadySub','a_ready');
  if(status==='unsupported')return tell('engineUnsupported','engineUnsupportedSub','a_later');
  if(isPreparing(status)){background.watch('engine');return tell('enginePreparing','engineBgSub','a_preparing');}
  const space=await talk.quiet(data.engineSpace());
  await talk.say(tr(hasStopped(status)?'engineRetryQ':'engineQ'));
  if(space)talk.add(tr('engineSub',{gb:gigabytes(space)}));
  const {key}=await talk.choose([['prepare',tr('enginePrepare'),'main'],['later',tr('later'),'quiet']]);
  if(key==='prepare'){await prepareDefault();background.watch('engine');}
  await talk.settle(tr('q_engine'),tr(key==='prepare'?'a_preparing':'a_later'));
}

/** Step 3: the Civitai key. The server keeps it and asks Civitai whose it is; a key Civitai refused is not kept. */
export async function askKey({talk,data,root}:Welcome){
  const check=async():Promise<{state:'accepted'|'refused'|'unreached';name?:string}>=>{
    try{return {state:'accepted',name:(await data.checkKey()).username||''}}
    catch(error){
      talk.signal.throwIfAborted();
      const {code,status}=error as {code?:string;status?:number};
      return {state:code==='invalid-key'||status===400?'refused':'unreached'};
    }
  };
  const done=async({state,name}:Awaited<ReturnType<typeof check>>)=>{
    await talk.say(state==='unreached'?tr('keyUnreached'):name?tr('keyOkUser',{name}):tr('keyOk'));
    await talk.wait(1500);
    await talk.settle(tr('q_key'),tr(state==='unreached'?'a_keySaved':'a_keyOk'));
  };
  const saved=await talk.quiet(data.civitaiKey());
  if(saved?.configured){
    const line=talk.add(tr('keyChecking')),result=await check();
    talk.drop(line);
    if(result.state!=='refused')return done(result);
    await talk.say(tr('keySavedBad'));
    if(saved.source==='environment'){
      talk.add(tr('keyEnv'));
      await talk.choose([['next',tr('goOn'),'main']]);
      return talk.settle(tr('q_key'),tr('a_later'));
    }
  }else{await talk.say(tr('keyQ'));talk.add(tr('keySub'));}
  let note='';
  const form=talk.form<string|null>((answer,checking)=>html`<form class="field" novalidate ?inert=${checking} @submit=${(event:SubmitEvent)=>{
        event.preventDefault();
        const input=(event.currentTarget as HTMLFormElement).querySelector('input')!,value=input.value.trim();
        if(value){answer(value);return;}
        note=tr('keyEmpty');talk.changed();input.focus();
      }}><label>${tr('keyField')}<input type="password" class="key" autocomplete="off" spellcheck="false" maxlength="200"></label>
      <div class="actions"><button class="button main">${tr('keySave')}</button><button type="button" class="button quiet" @click=${()=>answer(null)}>${tr('later')}</button></div></form><p class="note" role="status">${note}</p>`,'.key');
  for(;;){
    const key=await form.next();
    if(key===null)return talk.settle(tr('q_key'),tr('a_skip'));
    note=tr('keyChecking');talk.changed();
    try{
      await data.saveKey(key);
      root().querySelector<HTMLInputElement>('.key')!.value='';
      const result=await check();
      if(result.state!=='refused'){talk.drop(form.block);return await done(result);}
      await talk.quiet(data.saveKey(''));
      note=tr('keyBad');
    }catch(error){talk.signal.throwIfAborted();note=tr('error',{message:(error as Error).message});}
    talk.changed();
  }
}

const PAID:Record<string,string>={claude:'Claude',codex:'Codex',grok:'Grok',gemini:'Gemini'};
/** Step 4: who helps. A signed-in paid AI answers first, else the small AI on this PC. */
export async function meetHelper({talk,data,background}:Welcome){
  const brain=await talk.quiet(data.brain(true)),connected=(brain?.connected||[]).map(id=>PAID[id]||id);
  const {supported=true,ready=false,preparing=false,missingBytes=0}=brain?.local||{},paid=brain?.kind==='paid',size={gb:gigabytes(missingBytes)};
  if(preparing)background.watch('ai');
  const kind=paid?'Paid':ready?'Local':'None';
  await talk.say(tr({Paid:'aiQ',Local:'aiQLocal',None:'aiQNone'}[kind]));
  talk.add(tr({Paid:'aiSub',Local:'aiLocalSub',None:'aiNoneSub'}[kind]));
  const state=!supported?tr('aiLocalNo'):ready?tr('aiLocalReady'):preparing?tr('aiLocalBusy'):tr('aiLocalNeed',size);
  const card=(top:string,name:string,on:boolean,tag='')=>html`<div class="card still ${on?'on':''}"><svg aria-hidden="true"><rect/></svg>
    <span class="card-top">${top}${on||tag===tr('aiLocalReady')?html`<span class="check">✓</span>`:nothing}</span><strong>${name}</strong>${tag?html`<span class="tags"><span class="tag">${tag}</span></span>`:nothing}</div>`;
  talk.show(()=>html`<div class="cards">${connected.map((name,i)=>card(tr(i?'aiLinked':'aiFirst'),name,true))}${card(tr(paid?'aiLocalBackup':'aiLocal'),tr('aiSmall'),ready&&!paid,state)}</div>`);
  const answer=paid?tr('a_aiPaid',{name:connected[0]!,n:connected.length}):ready?tr('a_aiReady'):preparing?tr('a_aiLocal'):tr('a_aiNone');
  const missing=supported&&!ready&&!preparing&&missingBytes>0;
  const {key}=await talk.choose(!missing?[['next',tr('goOn'),'main']]
    :paid?[['next',tr('goOn'),'main'],['local',tr('aiPrepareToo',size)]]:[['local',tr('aiPrepare',size),'main'],['next',tr('aiWithout'),'quiet']]);
  if(key==='local'){await data.prepareLocalAi();background.watch('ai');}
  await talk.settle(tr('q_ai'),key!=='local'?answer:paid?answer+' · '+tr('a_aiLocal'):tr('a_aiLocal'));
}
