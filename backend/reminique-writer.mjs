import { modelRevision } from './reminique-ai-models.mjs';
import { receiptKey } from './reminique-keys.mjs';
import { localDay } from '../shared/local-day.js';
import { randomUUID } from 'node:crypto';
import {isWorkspaceRequest} from './reminique-assist.mjs';
import { BRAIN_ORDER } from './ai-brain.mjs';

// The request object stays on the server. Never take attribution from a
// client-edited draft or put model settings into the user's experience.
const drafts=new WeakMap();
export const identifiedWriter=actor=>!!actor&&!actor.endsWith(':unknown');
export const writerBase=actor=>actor?.replace(/:(?:[a-f0-9]{64}|unknown)$/,'');
export function writerActor(id,task) {
  return drafts.get(task)?.get(id)??id;
}
function actorsFor(ids,snapshot) {
  const actors=new Map();
  for(const id of ids){
    if(!snapshot || id==='original'){actors.set(id,id);continue;}
    const revision=modelRevision(id,snapshot.models?.[id]);
    const version=revision?receiptKey(['draft-v1',id,revision,snapshot.reasoning?.[id]]):'unknown';
    actors.set(id,id+':'+version);
  }
  return actors;
}
export const writerModes=['auto','device','ask','app'];
const fail=(statusCode,code)=>Object.assign(new Error('Check the drafting options and try again.'),{statusCode,code});
const changed=()=>fail(409,'writer-changed');

export function setupWriter(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS memory_writer_setting(
    id INTEGER PRIMARY KEY CHECK(id=1), mode TEXT NOT NULL);
    INSERT OR IGNORE INTO memory_writer_setting VALUES(1,'auto');`);
}

// Only compare the requested conditions. A repair counts towards the
// combined workflow only if it was checked on the very same draft.
export function writerEvidence(rows,topics) {
  const actors=new Map();
  for(const {actor,topic,at,outcome,verified} of rows){
    if(!topics.includes(topic))continue;
    const result=verified || outcome;
    if(!['match','missing','different'].includes(result))continue;
    if(!actors.has(actor))actors.set(actor,new Map());
    const byTopic=actors.get(actor);
    if(!byTopic.has(topic))byTopic.set(topic,new Map());
    const days=byTopic.get(topic),date=localDay(at);
    if(!days.has(date) && days.size>=7)continue;
    days.set(date,(days.get(date)||0)+(result==='match'?1:-1));
  }
  const strength=actor=>topics.map(topic=>{
    const votes=[...(actors.get(actor)?.get(topic)?.values()||[])];
    if(votes.length<3)return 0;
    if(votes.filter(n=>n>0).length>=votes.length*.75)return 1;
    if(votes.filter(n=>n<0).length>=votes.length*.75)return -1;
    return 0;
  });
  return {
    proven:actor=>topics.length>0 && strength(actor).every(n=>n===1),
    misses:actor=>strength(actor).includes(-1),
  };
}

// A choice is valid for this exact submission on this running app. Keep
// neither the idea nor the provider prompt while the person is deciding.
export function createWriterRouting({open,settings,now,allowPictureSuggestion,writers,selection}) {
  const tickets=new Map();
  function prepare({source,kind,text,language,choice,task}) {
    const localRequest=isWorkspaceRequest();
    const config=()=>{
      const row=open().prepare('SELECT mode,epoch FROM memory_writer_setting JOIN memory_model_control USING(id)').get();
      if(!writerModes.includes(row?.mode))throw changed();
      return row;
    };
    const {mode,epoch}=config();
    if(choice!==undefined && !localRequest)throw fail(403,'workspace-required');
    if(!localRequest && (mode==='ask' || mode==='device'))throw fail(403,'workspace-required');
    if(choice===undefined && !localRequest)return;
    const key=receiptKey([source,kind,text,language,mode,epoch]);
    let ticket;
    if(choice!==undefined){
      if(!choice || typeof choice.token!=='string' || typeof choice.id!=='string' || Object.keys(choice).length!==2)
        throw fail(400,'invalid-writer-choice');
      ticket=tickets.get(choice.token);
      tickets.delete(choice.token);
      if(!ticket || ticket.key!==key || !ticket.ids.includes(choice.id) || ticket.until<=now())throw changed();
    }
    function guard(){
      const live=config();
      if(live.mode!==mode || live.epoch!==epoch || (ticket && ticket.until<=now()))throw changed();
    }
    async function select(brain,snapshot) {
      guard();
      const device=brain.local.ready ? brain.local.modelId : '';
      const paid=mode==='device' ? [] : brain.connected.filter(id=>BRAIN_ORDER.includes(id));
      const ids=[...(device?[device]:[]),...paid,'original'];
      const actors=actorsFor(ids,snapshot);
      if(task)drafts.set(task,actors);
      if(mode==='app')return;
      if(ticket){
        if(!ids.includes(choice.id)||ticket.actors.get(choice.id)!==actors.get(choice.id))throw changed();
        return {id:choice.id,reason:'chosen'};
      }
      if(mode==='device' && device)return {id:device,reason:'device'};
      const primary=paid[0]||device;
      let recommended='',reason='';
      if(primary && ids.length>2 && task.writerTopics){
        const current=settings(),topics=task.writerTopics();
        if(current.active && topics.length && topics.every(t=>!current.blocked.has(t))){
          const rows=open().prepare(selection+" WHERE c.stage='draft' AND c.at>? ORDER BY c.at DESC").iterate(now()-90*86400000);
          const evidence=writerEvidence(rows,topics);
          const proven=id=>identifiedWriter(actors.get(id))&&evidence.proven(actors.get(id));
          if(device && proven(device) && !proven(primary)){
            recommended=device;reason='local-proven';
          }else if(identifiedWriter(actors.get(primary))&&evidence.misses(actors.get(primary))){
            const alternatives=paid.filter(id=>id!==primary && proven(id));
            if(alternatives.length===1){
              recommended=alternatives[0];reason='alternative';
              if(mode==='auto'){
                let permitted=false;
                if(current.style==='suggest' && allowPictureSuggestion){
                  try {permitted=await allowPictureSuggestion();}catch { /* Stay with the normal provider. */ }
                }
                guard();
                const live=settings();
                if(!permitted || live.scope!==current.scope || topics.some(t=>live.blocked.has(t)))return;
              }
            }
          }
        }
      }
      if(mode==='auto' && reason!=='alternative')return recommended ? {id:recommended,reason} : undefined;
      const token=randomUUID();
      for(const [id,value] of tickets)if(value.until<=now())tickets.delete(id);
      if(tickets.size>=32)tickets.delete(tickets.keys().next().value);
      tickets.set(token,{key,ids,actors,until:now()+300000});
      const options=ids.map(id=>({id,kind:id==='original'?'original':id===device?'local':'paid',
        name:writers.get(id)||''}));
      return {writerOffer:{token,options,recommended,reason:reason || (primary?'choose':'unavailable')}};
    }
    return {select,guard,deviceOnly:mode==='device'};
  }
  return {prepare,clear:()=>tickets.clear()};
}
