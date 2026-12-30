import {html} from 'lit';
import {prepareDefault} from '../../data/comfy-setup.ts';
import {hasStopped,isPreparing} from '../../data/first-run.ts';
import type {Welcome} from './first-run.ts';
import {sun} from './first-run-light.ts';
import {gigabytes,tr} from './first-run-text.ts';

/** Step 2: the built-in ComfyUI. The setup window prepares it, so there is only something to ask when that did not happen. */
export async function prepareEngine({words,scene,data,background}:Welcome){
  scene.space.fill=Math.max(.35,scene.space.fill);
  const engine=background.engine=await words.quiet(data.engine()),status=engine?.status||'';
  if(status==='complete')return;
  if(isPreparing(status)){background.watch('engine');return;}
  await words.move();
  if(status==='unsupported'){await words.ask(tr('engineUnsupported'),tr('engineUnsupportedSub'),[['next',tr('goOn')]]);return;}
  const space=await words.quiet(data.engineSpace());
  const answer=await words.ask(tr(hasStopped(status)?'engineRetryQ':'engineQ'),space?tr('engineSub',{gb:gigabytes(space)}):'',[['prepare',tr('enginePrepare')],['later',tr('later')]]);
  if(answer==='prepare'){await prepareDefault();background.watch('engine');}
}

type Checked={state:'accepted'|'refused'|'unreached';name?:string};
/** Step 3: the Civitai key. The server keeps it and asks Civitai whose it is; a key Civitai refused is not kept. */
export async function askKey({words,scene,data}:Welcome){
  const {light}=scene,check=async():Promise<Checked>=>{
    light.toSize=1.5;
    try{return {state:'accepted',name:(await data.checkKey()).username||''}}
    catch(error){
      words.signal.throwIfAborted();
      const {code,status}=error as {code?:string;status?:number};
      return {state:code==='invalid-key'||status===400?'refused':'unreached'};
    }finally{light.toSize=1;}
  };
  const told=({state,name}:Checked)=>state==='unreached'?tr('keyUnreached'):name?tr('keyOkUser',{name}):tr('keyOk');
  scene.space.fill=Math.max(.5,scene.space.fill);
  const saved=await words.quiet(data.civitaiKey());
  let title=tr('keyQ'),sub=tr('keySub'),note='',bad=false;
  if(saved?.configured){
    const result=await check();
    // A key that is there and works needs no question; it is told on the way to the next one.
    if(result.state!=='refused'){
      await words.move();
      await words.title(told(result));
      return scene.wait(1300);
    }
    title=tr('keySavedBad');
    if(saved.source==='environment'){await words.move();await words.ask(title,tr('keyEnv'),[['next',tr('goOn')]]);return;}
  }
  await words.move();
  const said=words.title(title);
  words.say(sub);
  const tell=(text:string,wrong=false)=>{note=text;bad=wrong;words.changed();};
  const form=words.form<string|null>((answer,checking)=>html`<form novalidate ?inert=${checking} @submit=${(event:SubmitEvent)=>{
      event.preventDefault();
      const input=(event.currentTarget as HTMLFormElement).querySelector('input')!,value=input.value.trim();
      if(value){answer(value);return;}
      tell(tr('keyEmpty'),true);input.focus();
    }}><input type="password" class="key ${bad?'bad':''}" aria-label=${tr('keyField')} placeholder=${tr('keyPlace')} autocomplete="off" spellcheck="false" maxlength="200" @input=${()=>{if(note)tell('');}}>
    <p class="note ${bad?'bad':''}" role="status">${note}</p>${words.buttons([['submit',tr('keySave')],['later',tr('later')]],()=>answer(null))}</form>`,'.key',said);
  for(;;){
    const key=await form.next();
    if(key===null)return;
    tell(tr('keyChecking'));
    try{
      await data.saveKey(key);
      const result=await check();
      if(result.state!=='refused'){
        words.find<HTMLInputElement>('.key')!.value='';
        tell(told(result));
        return await scene.wait(1300);
      }
      await words.quiet(data.saveKey(''));
      tell(tr('keyBad'),true);
    }catch(error){words.signal.throwIfAborted();tell(tr('error')+': '+(error as Error).message,true);}
  }
}

const PAID:Record<string,string>={claude:'Claude',codex:'Codex',grok:'Grok',gemini:'Gemini'};
// Two to four stars over the question, never on one height.
const OVER:Record<number,(readonly [number,number,number])[]>={1:[[.5,.2,-20]],2:[[.33,.24,-20],[.67,.17,-25]],3:[[.2,.26,-20],[.5,.14,-25],[.8,.22,-18]],4:[[.14,.27,-20],[.38,.15,-25],[.66,.2,-18],[.88,.3,-26]]};
/** Step 4: who helps. A signed-in paid AI answers first, else the small AI on this PC. */
export async function meetHelper({words,scene,data,background,helpers,show}:Welcome){
  scene.space.fill=Math.max(.7,scene.space.fill);
  const brain=await helpers,connected=(brain?.connected||[]).slice(0,4);
  const {supported=true,ready=false,preparing=false,missingBytes=0}=brain?.local||{},size={gb:gigabytes(missingBytes)};
  if(preparing)background.watch('ai');
  await words.move();
  const n=connected.length,missing=supported&&!ready&&!preparing&&missingBytes>0;
  const said=words.title(n===1?tr('ai1_'+connected[0]):n?tr('ai'+n):tr(ready?'aiQLocal':'aiQNone'));
  words.say(tr(n>1?'aiSub':n?'aiSub1':ready?'aiLocalSub':'aiNoneSub')+(preparing&&!n?' '+tr('aiLocalBusy'):''));
  const asked=words.choose(!missing?[['next',tr('goOn')]]:n?[['next',tr('goOn')],['local',tr('aiPrepareToo',size)]]:[['local',tr('aiPrepare',size)],['next',tr('aiWithout')]],said);
  scene.lines=0;
  void rise().catch(()=>{});
  const answer=await asked;
  if(answer==='local'){await data.prepareLocalAi();background.watch('ai');}
  scene.clear();

  /** One star after the other, joined in the order they answer. Grok works in the canvas and in talks and stands beside. */
  async function rise(){
    await said;
    const order=connected.filter(id=>id!=='grok');
    for(const [i,id] of connected.entries()){
      const place=order.indexOf(id),joined=place>=0;
      const star=sun(...OVER[n]![i]!,place===0?1.15:.8,{under:true,joined:joined&&order.length>1,colour:joined?'255,214,176':'186,206,255'});
      show(star,{name:PAID[id]||id,about:joined?n>1?tr('aiPlace'+(place+1)):'':tr('aiGrok')});
      if(joined&&place)await scene.over(600,u=>{scene.lines=place-1+u;});
      await scene.wait(160);
    }
    if(!n&&ready)show(sun(...OVER[1]![0]!,1,{under:true}),{name:tr('aiSmall'),about:tr('aiLocal')});
  }
}
