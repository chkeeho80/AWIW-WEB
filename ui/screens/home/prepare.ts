import {html} from 'lit';
import {prepareDefault} from '../../data/comfy-setup.ts';
import {hasStopped,isPreparing} from '../../data/first-run.ts';
import type {Welcome} from './first-run.ts';
import type {Vector} from './first-run-space.ts';
import {gigabytes,tr} from './first-run-text.ts';
import type {Said} from './first-run-words.ts';

/** Step 2: the built-in ComfyUI. The setup window prepares it, so there is only something to ask when that did not happen. */
export async function prepareEngine({words,scene,data,background}:Welcome){
  const known=await words.known(data.engine,()=>tr('missedEngine'));
  if(!known)return;
  const engine=background.engine=known.answer,status=engine?.status||'';
  if(status==='complete')return;
  if(isPreparing(status)){background.watch('engine');return;}
  scene.round({pitch:.3,yaw:.55,distance:30,y:-1.4});
  await words.move();
  if(status==='unsupported'){await words.ask(()=>tr('engineUnsupported'),()=>tr('engineUnsupportedSub'),[['next',()=>tr('goOn')]]);return;}
  const space=await words.quiet(data.engineSpace());
  const answer=await words.ask(()=>tr(hasStopped(status)?'engineRetryQ':'engineQ'),space?()=>tr('engineSub',{gb:gigabytes(space)}):null,[['prepare',()=>tr('enginePrepare')],['later',()=>tr('later')]]);
  if(answer==='prepare'){await prepareDefault();background.watch('engine');}
}

type Checked={state:'accepted'|'refused'|'unreached';name?:string};
/** Step 3: the Civitai key. The server keeps it and asks Civitai whose it is; a key Civitai refused is not kept. */
export async function askKey({words,scene,data}:Welcome){
  const check=async():Promise<Checked>=>{
    try{return {state:'accepted',name:(await data.checkKey()).username||''}}
    catch(error){
      words.signal.throwIfAborted();
      const {code,status}=error as {code?:string;status?:number};
      return {state:code==='invalid-key'||status===400?'refused':'unreached'};
    }
  };
  const told=({state,name}:Checked):Said=>()=>state==='unreached'?tr('keyUnreached'):name?tr('keyOkUser',{name}):tr('keyOk');
  scene.round({pitch:.13,yaw:.75,distance:24,y:-1.6});
  const known=await words.known(data.civitaiKey,()=>tr('missedKey'));
  if(!known)return;
  const saved=known.answer;
  let title:Said=()=>tr('keyQ'),note:Said|null=null,bad=false;
  if(saved?.configured){
    const result=await check();
    // A key that is there and works needs no question; it is told on the way to the next one.
    if(result.state!=='refused'){
      await words.move();
      words.title(told(result));
      return scene.wait(2200);
    }
    title=()=>tr('keySavedBad');
    if(saved.source==='environment'){await words.move();await words.ask(title,()=>tr('keyEnv'),[['next',()=>tr('goOn')]]);return;}
  }
  await words.move();
  words.title(title);words.say(()=>tr('keySub'));
  const tell=(text:Said|null,wrong=false)=>{note=text;bad=wrong;words.changed();};
  const form=words.form<string|null>((answer,checking)=>html`<form novalidate ?inert=${checking} @submit=${(event:SubmitEvent)=>{
      event.preventDefault();
      const input=(event.currentTarget as HTMLFormElement).querySelector('input')!,value=input.value.trim();
      if(value){answer(value);return;}
      tell(()=>tr('keyEmpty'),true);input.focus();
    }}><p class="note ${bad?'bad':''}" role="status">${note?.()}</p><input type="password" class="key ${bad?'bad':''}" aria-label=${tr('keyField')} placeholder=${tr('keyPlace')} autocomplete="off" spellcheck="false" maxlength="200" @input=${()=>{if(note)tell(null);}}>${words.buttons([['submit',()=>tr('keySave')],['later',()=>tr('later')]],()=>answer(null))}</form>`,'.key');
  for(;;){
    const key=await form.next();
    if(key===null)return;
    tell(()=>tr('keyChecking'));
    try{
      await data.saveKey(key);
      const result=await check();
      if(result.state!=='refused'){
        words.find<HTMLInputElement>('.key')!.value='';
        tell(told(result));
        return await scene.wait(1300);
      }
      await words.quiet(data.saveKey(''));
      tell(()=>tr('keyBad'),true);
    }catch(error){words.signal.throwIfAborted();tell(()=>tr('error')+': '+(error as Error).message,true);}
  }
}

const PAID:Record<string,string>={claude:'Claude',codex:'Codex',grok:'Grok',gemini:'Gemini'};
// Where the AIs stand on the disc: how far out, and at which turn. In the order they answer; the one that stands apart is last.
const ORDER=[[9,3.6],[7.5,4.75],[9.5,5.75]] as const,APART=[9,2.1] as const;
/** Step 4: who helps. A signed-in paid AI answers first, else the small AI on this PC. */
export async function meetHelper({words,scene,data,background,helpers,name}:Welcome){
  scene.round({pitch:1.02,yaw:1.35,distance:27,y:-2.6});
  await words.move();
  let asked:typeof helpers|undefined=helpers;
  const known=await words.known(()=>{const early=asked;asked=undefined;return early??data.brain(true);},()=>tr('missedAi'));
  if(!known)return;
  const brain=known.answer,connected=(brain.connected||[]).slice(0,4);
  const {supported=true,ready=false,preparing=false,missingBytes=0}=brain.local||{},size=()=>tr('size',{gb:gigabytes(missingBytes)});
  if(preparing)background.watch('ai');
  const n=connected.length,missing=supported&&!ready&&!preparing&&missingBytes>0,order=connected.filter(id=>id!=='grok');
  await scene.wait(1700);
  const on=([away,turn]:readonly [number,number]):Vector=>[Math.cos(turn)*away,0,Math.sin(turn)*away];
  for(const id of connected){
    // Grok works in the canvas and in talks and stands beside.
    const place=order.indexOf(id);
    name(on(ORDER[place]??APART),()=>PAID[id]||id,()=>place<0?tr('aiGrok'):order.length>1?tr('aiPlace'+(place+1)):'');
    await scene.wait(260);
  }
  if(!n&&ready)name(on(ORDER[0]),()=>tr('aiSmall'),()=>tr('aiLocal'));
  const answer=await words.ask(()=>n===1?tr('ai1_'+connected[0]):n?tr('ai'+n):tr(ready?'aiQLocal':'aiQNone'),
    ()=>tr(order.length>1?'aiSub':n?'aiSub1':ready?'aiLocalSub':'aiNoneSub')+(preparing&&!n?' '+tr('aiLocalBusy'):''),
    !missing?[['next',()=>tr('goOn')]]:n?[['next',()=>tr('goOn')],['local',()=>tr('aiPrepareToo'),size]]:[['local',()=>tr('aiPrepare'),size],['next',()=>tr('aiWithout')]]);
  if(answer==='local'){await data.prepareLocalAi();background.watch('ai');}
  scene.clear();
}
