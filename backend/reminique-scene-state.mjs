// A scene can name the right phenomenon at the wrong point in time.
// Source spans select the event and phase. A translation can only supply
// the position of an edit, never an instruction or an extra scene detail.
const events=[
  {name:'rain',subject:'비(?:가)?',past:'갠|그친|멎은',present:'오는|내리는|쏟아지는',
    adjective:'rainy',noun:'rain(?:fall)?',during:'in the rain',after:'after the rain',verb:'ended|stopped|cleared|let up',
    active:'raining|falling rain|rain (?:is falling|falls|is pouring)'},
  {name:'snow',subject:'눈(?:이)?',past:'그친|멎은',present:'오는|내리는|쏟아지는',
    adjective:'snowy',noun:'snow(?:fall)?',during:'in falling snow',after:'after the snow has stopped',verb:'ended|stopped|cleared',
    active:'snowing|falling snow|snow (?:is falling|falls)'},
  {name:'fog',subject:'안개(?:가)?',past:'걷힌|갠|사라진',present:'낀|깔린',
    adjective:'foggy|misty',noun:'fog|mist',during:'in the fog',after:'after the fog has lifted',verb:'lifted|cleared|dispersed',
    active:'fog rolls in|mist rolls in'},
];
const phases=events.map(event=>{
  const noun='(?:'+event.noun+')';
  const done='(?:(?:has|had) )?(?:just )?(?:'+event.verb+')';
  const later=event.name==='fog'?'':'|(?:온|내린) ?(?:직후|뒤|후)';
  const past=event.subject+' ?(?:(?:'+event.past+')(?: ?(?:직후|뒤|후))?'+later+')';
  const present=event.subject+' ?(?:'+event.present+')';
  const ended='(?:just )?after (?:the )?'+noun+'(?: '+done+')?|post[ -]'+noun+'|(?:the )?'+noun+' '+done;
  const ongoing=event.adjective+'|'+event.active+'|(?:in|during) (?:the |falling )?'+noun;
  return {...event,past,present,ended,ongoing};
});

// Shared with omission detection and the per-cue review of English drafts.
export const weatherTerms=phases.flatMap(e=>[
  [e.name==='fog'?'the fog has lifted':'the '+e.name+' has stopped',e.past+'|'+e.ended],
  [e.name==='fog'?'foggy':'falling '+e.name,e.present+'|'+e.ongoing+(e.name==='fog'?'|fog|mist':'')],
]);
const pastWeather=new RegExp(phases.map(e=>'(?:'+e.past+')|\\b(?:'+e.ended+')\\b').join('|'),'iu');
export const describesPastWeather=text=>pastWeather.test(text.replace(/\s+/g,' '));

const times=[
  ['일출','at sunrise','sunset|dusk|sundown'],
  ['동틀 녘|새벽','at dawn','sunset|dusk|sundown'],
  ['일몰|해 ?질 ?녘','at sunset','sunrise|dawn|daybreak'],
  ['황혼','at dusk','sunrise|dawn|daybreak'],
  ['아침','in the morning','evening'],
  ['저녁','in the evening','morning'],
  ['정오|한낮','at noon','midnight'],
  ['한밤중','at midnight','noon|midday'],
];
const exact=(pattern,s)=>new RegExp('^(?:'+pattern+')$','u').test(s);
const words=(s,pattern)=>[...s.matchAll(new RegExp('\\b(?:'+pattern+')\\b','gi'))];
const ambiguous=/\b(?:either|or|versus|vs|then|before|until|between|from .{0,40} to|diptych|panels?|split screen|no longer|stopped (?:raining|snowing)|isn['’]t|wasn['’]t|never|except|instead|sign reads|titled)\b|또는|혹은|아니면|거나|말아|빼줘|아니|않|전후|두 장면|다가|말고|빼고|제외|넣지\s*마|(?:것|날|밤)처럼|[<>{}[\]()"“”‘’「」『』]/iu;
const weatherWords='rain(?:s|y|ing|fall)?|snow(?:s|y|ing|fall)?|fog(?:gy)?|mist(?:y)?|drizzl(?:e|ing)|downpour|storm(?:y)?|blizzard';
const timeWords=[...new Set(times.map(t=>t[2])),'night(?:time)?','daytime','afternoon','twilight'].join('|');
const boundary=/^(?:$|[.,;!?]|\s+(?:with|in|on|by|at|under|near|and|over|beside|outside)\b)/i;
const hold={review:true};
function replace(text,hit,to){
  const from=hit[0];
  if(/^[A-Z]/.test(from))to=to[0].toUpperCase()+to.slice(1);
  return {from,to,prompt:text.slice(0,hit.index)+to+text.slice(hit.index+from.length)};
}
function checkTime(text,[,target,opposite]){
  const mentions=words(text,timeWords);
  if(!mentions.some(m=>exact(opposite,m[0].toLowerCase())))return;
  const hit=words(text,'(?:at |in the )(?:'+opposite+')')[0];
  if(!hit||mentions.length!==1||!/(?:^|[\s,])$/.test(text.slice(0,hit.index))||
      !boundary.test(text.slice(hit.index+hit[0].length)))return hold;
  return replace(text,hit,target);
}
function checkWeather(text,event,after){
  const ended=words(text,event.ended),active=words(text,event.ongoing);
  const wrong=after?active:ended;
  if(!wrong.length)return;
  const markers=words(text,weatherWords);
  const hit=wrong[0],phrase=hit[0].toLowerCase();
  const left=text.slice(0,hit.index),right=text.slice(hit.index+hit[0].length);
  if(wrong.length!==1||/\b(?:heavy|light|pouring|slightly|very|still|already|nearly|almost|looks?|seems?|through|during|after|of|like)\s*$/i.test(left)||
      /[-/]\s*$/.test(left)||/^\s*[-/]/.test(right))return hold;
  // An adjective belongs to its head. Preserve the exact time phrase and
  // collapse "rainy night after the rain" rather than adding a second ending.
  if(after&&exact(event.adjective,phrase)){
    const time=/^ ((?:(?:early|late) )?(?:night|morning|evening|afternoon|dawn|dusk|day|noon|midnight|sunrise|sunset)(?: (?:scene|view|landscape))?)\b/i.exec(right);
    if(!time)return hold;
    const head=time[1],rest=right.slice(time[0].length);
    const duplicate=ended.length===1&&ended[0].index===hit.index+phrase.length+time[0].length+1&&/^ (?:just )?after /i.test(rest);
    if(markers.length!==(duplicate?2:1)||(!duplicate&&!boundary.test(rest)))return hold;
    const article=/\ba $/i.test(left)&&/^[aeiou]/i.test(head);
    const index=hit.index-(article?2:0);
    const end=hit.index+hit[0].length+time[0].length;
    return replace(text,{index,0:text.slice(index,end)},(article?'an ':'')+head+(duplicate?'':' '+event.after));
  }
  if(markers.length!==1||!boundary.test(right))return hold;
  if(/^(?:in |during |(?:just )?after )/.test(phrase))
    return replace(text,hit,after?event.after:event.during);
  if(!left.trim()||/[.,;]\s*$/.test(left)){
    const sentence=after?(event.name==='fog'?'the fog has lifted':'the '+event.name+' has stopped'):
      (event.name==='fog'?'it is foggy':'it is '+event.name+'ing');
    if(!right.trim()||/^[.,;]/.test(right))return replace(text,hit,sentence);
  }
  return hold;
}

// Require one unambiguous, affirmative source span per axis. Preserve
// quotations, alternatives and transitions as authored.
export function sceneStates(source,intent){
  if(ambiguous.test(source)||intent.some(c=>c.type==='quote'||c.type==='exclude'))return [];
  const states=[];
  for(const topic of ['weather','time']){
    const spans=intent.filter(c=>c.type===topic);
    if(spans.length!==1)continue;
    const [cue]=spans;
    if(cue.by!=='source'||source.slice(cue.start,cue.end)!==cue.text||/[가-힣a-z]/i.test(source[cue.start-1]||''))continue;
    const value=cue.text.replace(/\s+/g,' ');
    if(topic==='weather'){
      const e=phases.find(e=>exact(e.past,value)||exact(e.present,value));
      if(e)states.push({topic,check:text=>checkWeather(text,e,exact(e.past,value))});
    }else{
      const time=times.find(t=>exact(t[0],value));
      if(time)states.push({topic,check:text=>checkTime(text,time)});
    }
  }
  return states;
}
export const ambiguousScene=text=>ambiguous.test(text);
