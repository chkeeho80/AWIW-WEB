import { createCueAssessment } from './reminique-assessment.mjs';
import { isCueTopic } from './reminique-draft-attribution.mjs';
import { readCreativeIntent } from './reminique-creative-intent.mjs';
import { draftCueTargets } from './reminique-draft-meaning.mjs';

const cues={
  place:'exact setting',object:'object and its material',subject:'subject and pose',
  detail:'scene detail',weather:'weather',time:'time of day',style:'visual style',
  instrument:'requested instruments',delivery:'vocal delivery',
};

export function cueReminders(db,blocked,writers,now,actor,kind){
  if(blocked.has('medium'))return [];
  const groups=new Map();
  const query='SELECT actor,kind,topic,initial,at,reminded FROM memory_draft_pairs WHERE at>? AND at<=?'+
    (actor?' AND actor=? AND kind=?':'')+' ORDER BY at DESC';
  const rows=db.prepare(query).iterate(now-90*86400000,now,...(actor?[actor,kind]:[]));
  for(const row of rows){
    if(!writers.has(row.actor)||blocked.has(row.topic)||!isCueTopic(row.kind,row.topic)||
      !['match','different','missing','uncertain'].includes(row.initial))continue;
    const key=[row.actor,row.kind,row.topic].join('/');
    if(!groups.has(key))groups.set(key,{actor:row.actor,kind:row.kind,topic:row.topic,sample:createCueAssessment()});
    groups.get(key).sample.observe(row);
  }
  return [...groups.values()].map(({sample,...group})=>({...group,...sample.results(now)}));
}

// The history can select a category, never supply its content. Keep the
// intervention on the chosen writer's single request and out of routing.
export function planDraftReminder(db,blocked,writers,now,actor,medium,idea){
  if(!writers.has(actor)||blocked.has('medium'))return;
  const kind=medium==='auto'?'image':medium;
  const targets=draftCueTargets(kind,idea,readCreativeIntent(idea,kind));
  if(!targets.size)return;
  const needed=new Set(cueReminders(db,blocked,writers,now,actor,kind).filter(row=>row.needed).map(row=>row.topic));
  const exposure=new Map(),parts=[];
  for(const [topic,labels] of targets){
    if(blocked.has(topic)||!isCueTopic(kind,topic))continue;
    if(!needed.has(topic)){exposure.set(topic,0);continue;}
    if(parts.length>=3)continue;
    const hint=[...labels].join(', ');
    parts.push(cues[topic]+(hint&&hint.length<=80?' ('+hint+')':''));
    exposure.set(topic,1);
  }
  if(kind==='voice'&&exposure.get('delivery')===1){
    const directions=[...targets.get('delivery')].join(', ');
    const note='Keep these details from the Idea in the instruction field only. Start the English instruction with "'+
      directions+'", then add the other requested directions. Keep the spoken line verbatim in prompt.';
    return {actor,kind,exposure,note};
  }
  const field=kind==='music'?'prompt field, not the lyrics':
    kind==='sfx'?'prompt field together with the requested sound, distance and intensity':'prompt field';
  const preserve=kind==='sfx'?' Set the seconds field to the requested duration.':' Preserve all other requested details and constraints.';
  const note=parts.length?(medium==='auto'?'Only if kind is image: ':'')+
    'Keep these details from the Idea in the '+field+': '+parts.join('; ')+'.'+preserve:'';
  return {actor,kind,exposure,note};
}
