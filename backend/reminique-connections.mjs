import { createHash } from 'node:crypto';
import { isWorkspaceRequest } from './reminique-assist.mjs';
import { keyOf } from './reminique-creation.mjs';
import { validWork } from './reminique-works.mjs';
import { permitsMemory } from './reminique-dreams.mjs';
import { createMeaning } from './reminique-meaning.mjs';
import { createProposal,moves } from './reminique-proposal.mjs';
import { createExperience } from './reminique-experience.mjs';

// Each match must point to words in an observation or current work note.
// Keep these bilingual cues narrow. Titles, reactions and generated ideas
// aren't evidence. The order breaks ties in favour of specific details.
const cues=[
  ['fade',/(?:서서히|천천히|점점|조금씩)\s*(?:사라|약해|흐려|희미해|어두워|작아|잦아|꺼져|꺼지|줄어|멀어)[가-힣]*|잦아들[가-힣]*|페이드\s*아웃|\b(?:fad(?:e[sd]?|ing) (?:out|away)|dies? (?:away|down)|gradually (?:dims?|fades?|disappears?))\b/i],
  ['echo',/메아리|잔향|잔상|반사된|수면에\s*비친|\b(?:echo(?:es|ing)?|reverberation|afterimages?|reflections?)\b/i],
  ['pulse',/깜[빡박][가-힣]*|맥박|규칙적[가-힣]*\s*(?:박자|비트|리듬)|점멸|\b(?:puls(?:e[sd]?|ing)|flicker(?:ing|s)?|steady beat|blinking)\b/i],
  ['pause',/여백|정적(?:이|을|과|으로|$|(?=\s))|고요[가-힣]*|숨을\s*고르[가-힣]*|무음\s*구간|\b(?:negative space|stillness|silence|silent pause|empty space)\b/i],
  ['rain',/빗(?:소리|방울|줄기|물)|비가\s*(?:내리|오|쏟아)[가-힣]*|비\s*오는|\b(?:rain(?:drops?|fall|ing|y)?|drizzle)\b/i],
  ['sea',/바닷[가-힣]+|바다(?:가|를|로|에|와|의|는|$|(?=[\s.,]))|파도[가-힣]*|물결|\b(?:ocean|sea|surf|waves? (?:crash|lap|break)\w*)\b/i],
  ['dusk',/노을|해질녘|석양|황혼|\b(?:sunset|dusk|twilight)\b/i],
  ['moon',/달빛|초승달|보름달|\b(?:moon(?:light|lit)?|crescent moon)\b/i],
  ['window',/창문|창가|창밖|창\s*너머|\bwindow(?:s|pane|sill)?\b/i],
  ['piano',/피아노|\bpiano\b/i],
  ['rim',/역광|실루엣|윤곽[을에]\s*따라|\b(?:backlit|backlighting|rim light(?:ing)?|silhouettes?)\b/i],
  ['warm',/(?:따뜻|포근)한\s*(?:주황[빛색]?\s*)?(?:조명|빛|불빛|햇살)|주황빛|황금빛|\b(?:warm(?:ly)?|golden|amber)(?:[ ,]+(?:soft|orange|yellow|natural|ambient|diffused|golden|warm|and)){0,3}[ ,]+(?:light(?:ing)?|lit|glow|sunlight)\b/i],
  ['blur',/흐릿한\s*배경|배경[을이은]?\s*흐[릿리려]|아웃포커[싱스]|보케|\b(?:bokeh|shallow depth of field|(?:blurred|out.of.focus) background|background (?:is )?(?:softly )?blurred)\b/i],
  ['contrast',/강한\s*(?:명암|대비)|어두운\s*(?:배경|바탕)|검은\s*배경|\b(?:(?:dark|black) (?:background|backdrop)|high.contrast|strong contrast)\b/i],
  ['soft',/(?:부드러운|은은한)\s*(?:빛|조명|햇살)|확산광|\b(?:soft(?:ly)?|diffused) (?:natural |ambient |warm )?(?:light(?:ing)?|sunlight|lit|glow)\b/i],
  ['close',/클로즈\s*업|얼굴[을이]?\s*(?:가까이|크게)|\b(?:close[ -]?up|tight shot)\b/i],
];
const uncertain=/[?？]|(?:빼[고자줘기야]|쓰지|빼는|금하|피하|넣지|제치|하지\s*마|빼\s*줘|뺀|제외|없[는이다어게애]|싫|말고|말자|말아|말기|제거|지 말|않[아는고을게기]|아니|그만|대신|아닌|안\s*(?:쓰|넣|쓸|할|하|써|보기)|금지|삭제|취소|버리|고민|보류)|\b(?:no|not|never|without|remove|avoid|instead|drop|skip|exclude|omit|discard|rather than|maybe|unsure|don['’]t)\b/i;
const normalized=text=>text.toLowerCase().replace(/[\s\p{P}]+/gu,'');
const failure=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const note=row=>row.workKey&&!row.sequence&&row.subject!=='purpose'&&(row.kind==='note'||row.kind==='plan');
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const idOf=(left,right)=>digest([left.token,right.token].sort());
function canPair(left,right,a,b){
  return left.key!==right.key&&!left.owners?.has(right.key)&&!right.owners?.has(left.key)&&
    !(left.sample&&left.sample===right.sample)&&normalized(a)!==normalized(b);
}

function signals(sources){
  const groups=new Map();
  for(const source of sources){
    for(const {text,time} of source.lines){
      if(!text||uncertain.test(text))continue;

      for(const [theme,pattern] of cues){
        const match=pattern.exec(text);
        if(!match)continue;
        if(!groups.has(theme))groups.set(theme,new Map());
        const group=groups.get(theme);
        // Newest note or earliest matching frame per work and cue.
        if(!group.has(source.key))group.set(source.key,{source,quote:{...source.info,text,time,start:match.index,end:match.index+match[0].length}});
      }
    }
  }
  return groups;
}

export function findConnections(sources,scope,hidden,showHidden,known=new Set()){
  const pairs=new Map();
  for(const [theme,group] of signals(sources)){
    const entries=[...group.values()];
    if(scope){
      const selected=group.get(scope);
      if(!selected)continue;
      entries.splice(entries.indexOf(selected),1);
      entries.unshift(selected);
    }
    for(let i=0;i<(scope?1:entries.length);i++)for(let j=i+1;j<entries.length;j++){
      const a=entries[i],b=entries[j];
      const left=a.source,right=b.source;
      if(!canPair(left,right,a.quote.text,b.quote.text))continue;
      const key=[left.key,right.key].sort().join('/');
      const score=(a.quote.kind!==b.quote.kind?4:0)+(a.quote.origin!==b.quote.origin?2:0)+1/group.size;
      if(pairs.has(key)&&pairs.get(key).score>=score)continue;
      pairs.set(key,{score,at:Math.max(left.stamp,right.stamp),theme,a,b});
    }
  }
  const sorted=[...pairs.values()].sort((a,b)=>b.score-a.score||b.at-a.at);
  const items=[],themes=new Set();
  let hiddenCount=0;
  for(const {theme,a,b} of sorted){
    if(!hidden.size&&themes.has(theme))continue;
    const id=idOf(a.source,b.source);
    if(known.has(id))continue;
    const suppressed=hidden.has(id);
    if(suppressed)hiddenCount++;
    if(suppressed!==showHidden||(!showHidden&&themes.has(theme)))continue;
    themes.add(theme);
    items.push({id,theme,first:a.quote,second:b.quote});
  }
  return {items,hiddenCount};
}

export function createConnections({db,works,continuity,impressions,discover}){
  // Rebuild from current permissions and references. A dismissal saves no
  // source content, does not train taste and never modifies either work.
  db.exec('CREATE TABLE IF NOT EXISTS hidden_connections(id TEXT PRIMARY KEY)');
  const hidden=db.prepare('SELECT id FROM hidden_connections');
  const meaning=createMeaning({db,discover,impressions,canPair,idOf});
  const experience=createExperience({db,digest,collect,moves});
  const propose=createProposal({continuity,discover,impressions,meaning,experience});
  async function collect({scope,showHidden,signal,search,work,preview,writing,browse}){
    let state=await continuity.snapshot(false,preview&&!work);
    const disabled={enabled:false,items:[],hiddenCount:0};
    if(!state.active||state.omitted.has('medium'))return disabled;
    const ids=new Map(),sources=[];
    const focus=work&&{key:scope.slice(2),id:work.id,signal,assets:new Set()};
    const withNotes=state.rows.some(note);
    if(focus||withNotes){
      const catalog=await works.catalog(withNotes?undefined:work,(key,kind,item)=>ids.set(key,item.id),focus);
      state=await continuity.snapshot(false,preview);
      if(!state.active||state.omitted.has('medium'))return disabled;
      const current=focus&&catalog.get(focus.key);
      if(focus&&(!current||!permitsMemory(state.omitted,current.kind,current.title,1)))focus.assets.clear();
      for(const row of state.rows.filter(note)){
        const saved=catalog.get(row.workKey);
        if(!saved||!permitsMemory(state.omitted,saved.kind,row.text)||!permitsMemory(state.omitted,saved.kind,saved.title,1))continue;
        const info={origin:row.kind,id:ids.get(row.workKey),kind:saved.kind,name:saved.title};
        sources.push({info,key:'w:'+row.workKey,token:'m:'+row.id,stamp:row.at,lines:[{text:row.text}]});
      }
    }
    signal?.throwIfAborted();
    const owners=db.prepare("SELECT 'w:'||owner AS ref FROM links WHERE asset=? AND kind='work' UNION SELECT owner AS ref FROM memory_events WHERE asset=? AND owner LIKE 'w:%'");
    const sample=db.prepare("SELECT sample_key FROM taste_choices WHERE asset=? AND observed=? AND origin=''");
    for(const {id,kind,name,content,stamp,version} of impressions.list(state)){
      if(!permitsMemory(state.omitted,kind,name))continue;
      const lines=[{text:content.scene},...(content.timeline||[]).map(f=>({text:f.scene,time:f.at})),{text:content.sound}]
        .filter(line=>permitsMemory(state.omitted,kind,line.text));
      // Group current notes and observations for this comparison only. Keep
      // original evidence IDs so hidden pairs and local readings still apply.
      sources.push({key:focus?.assets.has(id)?scope:'a:'+id,token:digest([id,version,stamp]),stamp,info:{origin:'impression',kind,id,name,stamp},lines,
        owners:new Set(owners.all(id,id).map(r=>r.ref)),sample:sample.get(id,stamp)?.sample_key});
    }
    sources.sort((a,b)=>b.stamp-a.stamp);
    const excluded=new Set(hidden.all().map(row=>row.id));
    const related=meaning.list(sources,scope,state.omitted);
    const known=new Set(related.map(item=>item.id));
    const ordinary=findConnections(sources,scope,excluded,showHidden,known);

    if(search){
      const blocked=new Set([...excluded,...known,...ordinary.items.map(item=>item.id)]);
      const eligible=sources.map(source=>({...source,lines:source.lines.filter(line=>!uncertain.test(line.text))}));
      const fingerprint=digest([state.revision,[...state.omitted].sort(),eligible.map(s=>[s.key,s.token,s.lines,s.sample,s.owners&&[...s.owners].sort()]),[...excluded].sort()]);
      return {enabled:true,sources:eligible,omitted:state.omitted,blocked,fingerprint};
    }
    const selected=related.filter(item=>excluded.has(item.id)===showHidden);
    const items=[...selected,...ordinary.items];
    const hiddenCount=showHidden?items.length:ordinary.hiddenCount+related.filter(item=>excluded.has(item.id)).length;
    if(scope&&(writing||browse)){
      for(const pair of items)pair.evidence=digest([scope,pair,state.revision,[...state.omitted].sort()]);
    }
    if(writing)return {enabled:true,items,sources,excluded,omitted:state.omitted};
    return {enabled:true,items,hiddenCount,mayHint:state.mayHint};
  }
  async function handle({method,body,signal}){
    if(!isWorkspaceRequest())throw failure(403,'Open Reminique in the app.');
    if(method!=='POST')throw failure(405,'Unsupported method.');
    const {action,id,work,asset,auto,language}=body||{};
    if(['experience','experienceRecording','rateProposal','clearExperience'].includes(action))return {data:await experience.handle(body,signal)};
    const change=action==='hide'||action==='restore';
    const bad=()=>failure(400,'Invalid connection request.');
    if(action==='automatic'){
      if(Object.keys(body).length!==3||typeof body.automatic!=='boolean'||!Number.isSafeInteger(body.revision))throw bad();
      if(!meaning.toggle(body.automatic,body.revision))throw failure(409,'Settings changed.');
      return {data:meaning.control()};
    }
    const preview=action==='association',idle=action==='associateIdle',writing=action==='propose';
    if(!change&&!preview&&!idle&&!writing&&!['read','hidden','browse','discover'].includes(action))throw bad();
    if(change&&(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)))throw bad();
    if(work!==undefined&&!validWork(work))throw bad();
    if(asset!==undefined&&(typeof asset!=='string'||!/^[\w-]{1,160}$/.test(asset)))throw bad();
    if((preview||idle||writing)&&!work&&!asset)throw bad();
    const scope=work?'w:'+keyOf(work.kind,work.id):asset?'a:'+asset:'';
    if(writing){
      if(work&&asset||typeof auto!=='boolean'||!['ko','en'].includes(language)||Object.keys(body).length!==(auto?4:5)||
          (!auto&&(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))))throw bad();
      return {data:await propose({scope,auto,language,id,kind:work?.kind,signal,collect:()=>collect({scope,signal,work,writing,showHidden:false})})};
    }
    const searching=action==='discover'||idle;
    if(searching&&!['ko','en'].includes(language))throw bad();
    if(action==='discover'&&(typeof auto!=='boolean'||(auto&&(work||asset))))throw bad();
    if((work&&asset)||Object.keys(body).length!==1+Number(change)+Number(!!(work||asset))+(idle?1:searching?2:0))throw bad();
    if(searching)return {data:await meaning.search({scope,signal,language,auto:idle||auto,
      collect:()=>collect({scope,signal,search:true,work,showHidden:false})})};
    const {mayHint,...data}=await collect({scope,signal,work,preview,browse:action==='browse',showHidden:action==='hidden'||action==='restore'});
    if(preview){
      const first=data.items[0];
      return {data:first?{count:data.items.length,mayHint,theme:first.theme,title:first.meaning?.title}:{count:0}};
    }
    if(action==='browse')data.meaning=meaning.control();
    if(!change)return {data};
    if(!data.items.some(item=>item.id===id))throw failure(409,'Connection changed.');
    db.prepare(action==='hide'?'INSERT OR IGNORE INTO hidden_connections VALUES(?)':'DELETE FROM hidden_connections WHERE id=?').run(id);
    if(action==='hide')experience.hide(id);
    return {data:{updated:true}};
  }
  function discuss({work,asset,message,proposals},signal){
    const scope=work?'w:'+keyOf(work.kind,work.id):'a:'+asset;
    return experience.discuss({scope,work,message,signal,receipts:proposals});
  }
  return {handle,discuss,reset:experience.reset};
}
