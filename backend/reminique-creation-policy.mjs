import { choiceDomains } from './reminique-choice-domains.mjs';
import { isWorkspaceRequest } from './reminique-assist.mjs';

const basic={mode:'off',domains:[]};
const invalid=()=>{throw Object.assign(Error('Check the review settings again.'),{statusCode:400});};
const conflict=()=>{throw Object.assign(Error('Review settings changed.'),{statusCode:409});};

// A separate grant for preview reviews. Writer preferences, provider login
// and the one-shot Synavique review never grant background access.
export function creationPolicy(db,advisor,conversations){
  db.exec(`CREATE TABLE IF NOT EXISTS memory_creation_review (
    id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL, config TEXT NOT NULL
  )`);
  const load=db.prepare('SELECT revision,config FROM memory_creation_review WHERE id=1');
  const read=()=>{
    const row=load.get();
    return row?{...JSON.parse(row.config),revision:row.revision}:{...basic,revision:0};
  };
  let life=new AbortController();
  const cancel=()=>{life.abort();life=new AbortController();};
  async function options(){
    if(!advisor)return [];
    try{
      const store=await conversations();
      const modelFor=id=>store.getDefaults().models?.[id];
      const list=await advisor.options(modelFor);
      return list.filter(item=>item.identified).map(({id,model,kind,key})=>({id,model:model||id,kind,key}));
    }catch{return [];}
  }
  async function settings(body){
    if(!isWorkspaceRequest())invalid();
    const save=body.action==='reviewSave';
    if(!save&&body.action!=='reviewSettings')invalid();
    const available=save&&body.mode!=='auto'?[]:await options();
    if(save){
      const {revision,mode,domains}=body;
      if(read().revision!==revision)conflict();
      if(!['off','manual','auto'].includes(mode)||!Array.isArray(domains)||
        new Set(domains).size!==domains.length||!domains.every(d=>choiceDomains.includes(d))||
        (mode==='off'?domains.length!==0:!domains.length))invalid();
      const config={mode,domains};
      if(mode==='auto'){
        const selected=available.find(o=>o.key===body.key);
        if(!selected||selected.kind==='subscription'&&body.allowExternal!==true)invalid();
        config.selected=selected;
      }
      const result=db.prepare(`INSERT INTO memory_creation_review VALUES(1,?,?)
        ON CONFLICT(id) DO UPDATE SET revision=excluded.revision,config=excluded.config WHERE revision=?`)
        .run(revision+1,JSON.stringify(config),revision);
      if(!result.changes)conflict();
      cancel();
    }
    return {policy:read(),options:save?undefined:available};
  }
  async function review(input,experience,source,signal,readStated){
    const policy=read();
    if(!advisor||!isWorkspaceRequest()||policy.mode==='off'||!input)return;
    const {idea,shown,action}=input;
    const auto=policy.mode==='auto';
    if(action!=='start'&&(auto||!['inspect','ask'].includes(action)))return;
    const stop=life.signal;
    const store=await conversations();
    const modelFor=id=>store.getDefaults().models?.[id];
    const budget=signal?AbortSignal.any([signal,stop]):stop;
    const call=body=>experience.review(body,advisor,modelFor,source,budget,readStated,policy);
    if(action!=='start'||!auto)return call(input);
    const preview=await call({idea,shown,action:'inspect'});
    if(!preview?.ticket||budget.aborted)return;
    const reviewer=policy.selected.id;
    const result=await call({idea,shown,action:'ask',ticket:preview.ticket,reviewer});
    if(result&&!budget.aborted)return {...result,reviewer};
  }
  return {settings,review,cancel};
}
