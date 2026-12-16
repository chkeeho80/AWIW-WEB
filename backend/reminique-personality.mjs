import {isWorkspaceRequest} from './reminique-assist.mjs';

const day=86400000;
const error=statusCode=>Object.assign(new Error('Invalid or stale personality request.'),{statusCode});
const date=at=>{
  const d=new Date(at);
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
};

// The only values eligible for a style instruction are these fixed choices.
// A bad day, silence, deletion, swearing or a single laugh are never a vote.
const directions={
  curiosity:['Stay with the specific question.','Explore one small unanswered detail if useful.'],
  initiative:['Let the user lead. Avoid unsolicited ideas.','Offer one useful next step within this reply when appropriate.'],
  adventure:['Start with a familiar, practical approach.','Consider an unexpected but feasible creative alternative.'],
  reflection:['Keep it brief and concrete.','Briefly explain a trade-off or reconsider an assumption.'],
  play:['Use straightforward language without jokes.','Allow a little playful wit if the current topic and tone invite it. Never mock the user.'],
  candor:['Give balanced options without picking a winner.','When asked for a view, make a clear personal choice and give a reason.'],
  warmth:['Use courteous, professional language.','Use relaxed, friendly language without claiming intimacy.'],
};
const patterns={
  curiosity:[/질문(?:은|을)?\s*(?:그만|줄여|빼)|묻지\s*마|no more questions|stop asking/i,
    /(?:계속|더|마음껏)\s*(?:궁금해|물어|파고들|질문해)|궁금한\s*(?:건|거|게)\s*(?:물어|말해)|ask me more|keep exploring/i],
  initiative:[/먼저\s*(?:말\s*걸지|제안하지|나서지)\s*마|내가\s*먼저\s*(?:할게|말할게)|let me lead/i,
    /(?:먼저|알아서)\s*(?:제안해|말\s*걸어|아이디어를?\s*(?:내|줘)|추천해)|be proactive|suggest the next step/i],
  adventure:[/익숙한\s*(?:쪽|걸|방식)|(?:이번엔\s*)?무난하게\s*(?:가자|해)|keep it conventional/i,
    /(?:엉뚱|파격|독특|색다른|과감|실험적).{0,16}(?:좋아|해\s*보자|해\s*봐|시도|가자|보여\s*줘)|(?:모험|실험)(?:을|도)?\s*(?:하자|해\s*보자)|surprise me|try something (?:bold|new|different)/i],
  reflection:[/핵심만|간단히\s*말해|짧게\s*(?:해|말해|답해)|keep it brief|just the answer/i,
    /(?:좀\s*)?더\s*깊이|다시\s*(?:생각해|돌아보자)|이유(?:도|까지)\s*(?:같이\s*)?(?:설명해|말해|알려)|think it through|explain your reasoning briefly/i],
  play:[/장난(?:은|을)?\s*(?:치지|그만|하지|빼|줄여)|농담(?:은|을)?\s*(?:그만|줄여|하지|빼)|진지하게\s*(?:해|말해|하자)|no jokes|be serious/i,
    /(?:농담|장난)(?:도|이|은|을)?\s*(?:좋아|괜찮아|재밌|재미있|해\s*줘|쳐도\s*돼|해도\s*돼)|keep joking|be playful|i like your jokes/i],
  candor:[/중립적으로|선택지만|골라\s*주지\s*마|stay neutral|just give me options/i,
    /(?:네|니|너의)\s*(?:생각|의견)(?:이|은|을|도)?\s*(?:말해|궁금|어때|뭐야|들려)|(?:너라면|네가|니가)\s*(?:뭘?\s*)?(?:고를|골라|선택할)|소신껏|give me your opinion|you (?:choose|pick)/i],
  warmth:[/존댓말|정중하게\s*(?:말해|해)|keep it formal/i,
    /(?:친구처럼|편하게|다정하게)\s*(?:말해|얘기해|대해)|반말(?:로|해)|keep it casual|talk like a friend/i],
};
const laughter=s=>/(?:ㅋ{2,}|ㅎ{2,}|하하+|\b(?:haha|lol)\b|😂|🤣)/iu.test(s);

export function signals(message,reply){
  if(typeof message!=='string'||message.length>220||/[\r\n"“”<>]|예를|가령|만약|라고|이라면|대사|번역|인용|(?:설정|프롬프트)에서|https?:|비밀번호|\b(?:quote|example|translate|pretend|if|prompt|password)\b/i.test(message))return [];
  const result=[];
  const temporary=/(?:오늘|지금은|이번[만엔]|이번에는|잠깐|\btoday\b|just for now|this time)/i.test(message);
  for(const [key,[low,high]] of Object.entries(patterns)){
    const negative=low.test(message),positive=high.test(message);
    if(negative===positive)continue;
    if(positive&&/(?:싫|안\s*좋|하지\s*마|말고|별로|않|아니|안\s*돼|지\s*말|없어|좋지\s*않|\b(?:not|never|don't|dislike)\b)/i.test(message))continue;
    result.push({key,side:positive?1:-1,source:'request',temporary});
  }
  if(!result.some(r=>r.key==='play')&&laughter(message)&&laughter(reply)&&
     /(?:재밌|웃기|웃겨|웃었|재미있|빵\s*터졌|funny|hilarious)/i.test(message)&&
     !/안\s*웃|안\s*재|없|않|싫|그만|비웃|not |never/i.test(message))
    result.push({key:'play',source:'shared',side:1,temporary});
  return result;
}

function grouped(events,now){
  const groups={};
  for(const e of events){
    if(!Object.hasOwn(directions,e.key)||e.at<=now-90*day||e.at>now)continue;
    const d=date(e.at),byDate=groups[e.key]??=new Map();
    const prev=byDate.get(d);
    // A direct request on that day has priority over an observation of the work.
    if(prev?.source==='request'&&e.source!=='request')continue;
    if(prev&&prev.source===e.source&&prev.at>e.at)continue;
    byDate.set(d,{...e,date:d});
  }
  return groups;
}
function summarize(rows,now){
  const recent=rows.filter(r=>r.at<=now&&r.at>now-90*day).slice(-7);
  let sum=0,total=0,positive=0,negative=0;
  for(const [rank,r] of recent.slice().reverse().entries()){
    const w=.82**rank*.5**((now-r.at)/(40*day));
    if(r.side>0)positive++;
    if(r.side<0)negative++;
    sum+=w*r.side;total+=w;
  }
  const side=Math.sign(sum);
  const lean=(side>0?positive:negative)>=3&&Math.abs(sum)>=.26*total&&total>=1.15?side:0;
  // The first few days leave a trace in the light, before the voice changes.
  const light=Math.round(Math.tanh(sum*.43)*(lean?1:.46)*100)/100;
  return {lean,light};
}
export function temperament(events,now=Date.now(),today=[]){
  const groups=grouped(events,now),days=new Map();
  const traits=Object.keys(directions).map(key=>{
    const rows=[...(groups[key]?.values()||[])].sort((a,b)=>a.at-b.at);
    const {lean,light}=summarize(rows,now);
    for(const row of rows)days.set(row.date,Math.max(days.get(row.date)||0,row.at));
    const override=today.find(r=>r.key===key)?.side||0;
    const previous=lean&&rows.length>=6&&rows.some((_,i)=>i>=2&&summarize(rows.slice(0,i+1),rows[i].at).lean===-lean);
    return {key,lean,light,override,previous,days:rows.slice(-7).map(({date,source,side})=>({date,source,side}))};
  });
  const timeline=[...days].sort((a,b)=>a[1]-b[1]).slice(-14).map(([date,at])=>({
    date,light:Object.fromEntries(traits.map(({key})=>[key,summarize([...(groups[key]?.values()||[])].sort((a,b)=>a.at-b.at),at).light])),
  }));
  return {traits,timeline};
}
function instructions(traits,local){
  const hints=[];
  for(const t of traits){
    const side=t.override||t.lean;
    if(!side||local&&['initiative','warmth','play'].includes(t.key))continue;
    hints.push(directions[t.key][side>0?1:0]);
  }
  if(!hints.length)return '';
  return ['Optional voice for Reminique. The current request and context take priority. Never mention a profile or imply past events. Do not change any permissions, tasks or factual judgments.',...hints].join(' ');
}

export function createPersonality(db,settings){
  db.exec( `
    CREATE TABLE IF NOT EXISTS personality_control(
      id INTEGER PRIMARY KEY CHECK(id=1),enabled INTEGER NOT NULL,revision INTEGER NOT NULL,since INTEGER NOT NULL);
    INSERT OR IGNORE INTO personality_control VALUES(1,1,0,0);
    CREATE TABLE IF NOT EXISTS personality_days(
      date TEXT NOT NULL,key TEXT NOT NULL,at INTEGER NOT NULL,side INTEGER NOT NULL,source TEXT NOT NULL,
      temporary INTEGER NOT NULL,PRIMARY KEY(date,key,temporary));
    CREATE TABLE IF NOT EXISTS personality_pauses(paused INTEGER PRIMARY KEY,resumed INTEGER);
  `);
  const control=db.prepare('SELECT enabled,revision,since FROM personality_control WHERE id=1');
  const recent=db.prepare('SELECT key,at,side,source,temporary FROM personality_days WHERE at>? ORDER BY at');
  const remove=db.prepare('DELETE FROM personality_days WHERE at<=? OR (temporary=1 AND date<>?)');
  const put=db.prepare('INSERT OR REPLACE INTO personality_days VALUES(?,?,?,?,?,?)');
  const eligible=journal=>!!(settings().active&&journal?.enabled&&journal.relationship?.enabled);
  function snapshot(journal,creative=[]){
    const now=Date.now(),{enabled,revision,since}=control.get();
    const available=eligible(journal),active=!!enabled&&available;
    const state={enabled:!!enabled,active,available,revision,quiet:journal?.relationship?.quietUntil>now};
    remove.run(now-90*day,date(now));
    if(!active)return {...state,...temperament([],now)};
    const rows=recent.all(now-90*day);
    const today=rows.filter(r=>r.temporary);
    const pauses=creative.length?db.prepare('SELECT paused,resumed FROM personality_pauses WHERE resumed>?').all(now-90*day):[];
    const visible=creative.filter(r=>r.at>since&&!pauses.some(p=>r.at>=p.paused&&r.at<=p.resumed));
    return {...state,...temperament([...rows.filter(r=>!r.temporary),...visible],now,today)};
  }
  function prepare(journal,message){
    const before=snapshot(journal);
    if(!before.active)return;
    const silence=before.quiet||/(?:진지|장난\s*치지|심각|그만|힘들|serious|no jokes)/i.test(message);
    const traits=before.traits.map(t=>silence&&t.key==='play'?{...t,override:-1}:t);
    return {voice:instructions(traits,false),finish(reply,latest){
      if(!eligible(latest)||latest.relationship.revision!==journal.relationship.revision||
          control.get().revision!==before.revision)return;
      const now=Date.now(),votes=signals(message,reply);
      if(!votes.length)return;
      db.exec('BEGIN IMMEDIATE');
      try{
        for(const {key,side,source,temporary} of votes){
          const d=date(now);
          const prev=db.prepare('SELECT side FROM personality_days WHERE date=? AND key=? AND temporary=?').get(d,key,+temporary);
          const sign=!temporary&&prev&&prev.side!==side?0:side;
          put.run(d,key,now,sign,source,+temporary);
        }
        db.exec('COMMIT');
      }catch(err){db.exec('ROLLBACK');throw err;}
    }};
  }
  function local(journal,creative){return instructions(snapshot(journal,creative).traits,true);}
  function update(body){
    const {enabled,action,revision}=body;
    if(!Number.isSafeInteger(revision)||control.get().revision!==revision)throw error(409);
    const prior=control.get();
    db.exec('BEGIN IMMEDIATE');
    try{
      const now=Date.now();
      if(action==='reset'){
        db.exec('DELETE FROM personality_days; DELETE FROM personality_pauses');
        if(!prior.enabled)db.prepare('INSERT INTO personality_pauses VALUES(?,NULL)').run(now);
      }else if(prior.enabled!==+enabled){
        db.prepare('DELETE FROM personality_pauses WHERE resumed<=?').run(now-90*day);
        if(enabled)db.prepare('UPDATE personality_pauses SET resumed=? WHERE resumed IS NULL').run(now);
        else db.prepare('INSERT OR REPLACE INTO personality_pauses VALUES(?,NULL)').run(now);
      }
      db.prepare('UPDATE personality_control SET enabled=?,revision=revision+1,since=? WHERE id=1')
        .run(action==='reset'?prior.enabled:+enabled,action==='reset'?now:prior.since);
      db.exec('COMMIT');
    }catch(err){db.exec('ROLLBACK');throw err;}
  }
  async function handle({method,body},getJournal,experiences){
    if(!isWorkspaceRequest())throw error(403);
    if(method!=='POST')throw error(405);
    const keys=body&&Object.keys(body).sort().join(',');
    if(!(body?.action==='read'&&keys==='action')&&!(body?.action==='reset'&&keys==='action,revision')&&
       !(body?.action==='toggle'&&keys==='action,enabled,revision'&&typeof body.enabled==='boolean'))throw error(400);
    const journal=await getJournal();
    if(body.action!=='read')update(body);
    const original=settings(),revision=control.get().revision;
    const events=eligible(journal)&&control.get().enabled?await experiences():[];
    const current=settings();
    if(current.revision!==original.revision||current.auto.revision!==original.auto.revision||control.get().revision!==revision)throw error(409);
    return {data:snapshot(await getJournal(),events)};
  }
  function clearChat(){
    db.exec('DELETE FROM personality_days; UPDATE personality_control SET revision=revision+1 WHERE id=1');
  }
  return {prepare,handle,local,clearChat};
}
