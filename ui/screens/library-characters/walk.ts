import {enKo as L} from '../../../shared/i18n.js';
import {setup,install,walks,changeWalk,type Setup,type Person} from '../../data/library-characters.ts';
import {still,stageRole,type CastStage,type figures} from './stage.ts';

type Hooks={
  signal:AbortSignal;state:CastStage;refresh:()=>void;current:()=>Person|undefined;
  toast:(s:string,o?:{kind:string})=>void;load:(id:string)=>void;role:ReturnType<typeof figures>;
};
export function walking({signal,state,current,refresh,role,toast,load}:Hooks){
  let making=new Map<string,string>(),status:Setup|undefined,asking='',forPerson:Person|undefined;
  let poll=0,check=0;
  const error=(e:unknown)=>{if(!signal.aborted)toast((e as Error).message,{kind:'error'});};
  signal.addEventListener('abort',()=>{clearTimeout(poll);clearTimeout(check);},{once:true});
  function watch(){
    clearTimeout(poll);if(!making.size||signal.aborted)return;
    const previous=making;
    poll=window.setTimeout(async()=>{
      try{
        const made=await walks(signal);
        if(signal.aborted||previous!==making)return;
        making=new Map((made.making||[]).map(x=>[x.characterId,x.stage]));
        for(const id of previous.keys())if(!making.has(id)){
          const fig=state.figs.find(f=>f.p.id===id),walk=made.items?.find(v=>v.characterId===id),why=made.failed?.find(x=>x.characterId===id);
          if(why)toast(L('The walk could not be made: ','워킹을 만들지 못했습니다: ')+why.message,{kind:'error'});
          else if(fig&&walk){
            fig.p.walk=walk;still(fig);fig.walk.removeAttribute('src');fig.walk.load();fig.canWalk=false;
            toast(L(fig.p.name+' has a walk now.',fig.p.name+'의 워킹이 만들어졌습니다.'));
            if(state.mode!=='far'){
              await role(fig,stageRole(fig.p));
              if(state.mode==='line'&&state.on===fig.i)state.on=-1;else fig.fresh=true;
            }
          }
        }
        refresh();
      }catch{/* Re-read a transient failure while this screen is mounted. */}
      watch();
    },3000);
  }
  async function run(p:Person,remove=false){
    asking='';if(making.has(p.id)||signal.aborted||current()!==p)return;
    try{
      await changeWalk(p.id,remove);
      if(signal.aborted)return;
      if(remove){if(current()===p)load(p.id);}
      else{making.set(p.id,'video');watch();}
    }catch(e){error(e);}
    refresh();
  }
  function checkInstall(){
    clearTimeout(check);if(signal.aborted)return;
    check=window.setTimeout(async()=>{
      try{status=await setup(signal);}catch{checkInstall();return;}
      if(signal.aborted)return;
      if(status.installing)checkInstall();
      else if(status.ready){
        toast(L('BEN3 is installed.','BEN3를 설치했습니다.'));
        if(asking==='setup'&&forPerson&&current()===forPerson&&state.mode==='near')void run(forPerson);
      }else if(status.error)toast(L('BEN3 could not be installed: ','BEN3를 설치하지 못했습니다: ')+status.error,{kind:'error'});
      refresh();
    },2000);
  }
  async function act(a:string){
    const p=current();if(!p||signal.aborted)return;
    if(a==='walk'){
      if(making.has(p.id))return;
      const s=await setup(signal).catch(()=>null);
      if(signal.aborted||current()!==p||state.mode!=='near')return;
      if(s&&!s.ready){
        forPerson=p;status=s;asking='setup';if(s.installing)checkInstall();
      }else if(p.walk)asking='walk';else await run(p);
    }else if(a==='setup-yes'&&p===forPerson&&asking==='setup'&&status?.canInstall&&!status.installing){
      status={...status,installing:true};refresh();
      try{status=await install();checkInstall();}
      catch(e){status=undefined;asking='';error(e);}
    }else if((a==='walk-yes'||a==='walk-remove')&&asking==='walk')await run(p,a==='walk-remove');
    else if(a==='trash')asking='trash';
    else asking='';
    refresh();
  }
  return {act,reset:(jobs?:Map<string,string>)=>{asking='';forPerson=undefined;if(jobs){making=jobs;watch();}},
    get status(){return status;},get making(){return making;},get asking(){return asking;}};
}
