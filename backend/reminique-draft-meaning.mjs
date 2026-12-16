import { ambiguousScene, sceneStates, weatherTerms } from './reminique-scene-state.mjs';

// Compare the original request with the fields that will actually be rendered.
// Never use the writer's reason, tags, or claimed success as evidence. Only
// unambiguous, positive fragments have an automatic English realization.
const quoted=/"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'(?:[^']|(?<=\w)'(?=\w))*'(?!\w)|「[^」]*」|『[^』]*』/g;
const negative=/\b(?:no|not|without|never|except|avoid|exclude|excluding|instead of|rather than|don't|remove|omit)\b|없이|없는|빼고|말고|제외|아닌|대신|않[는고게]|하지\s*마/i;
const normalize=s=>s.normalize('NFKC').toLowerCase().replace(/[-\s]+/g,' ').trim();
const clauses=s=>s.replace(quoted,'\n').split(/[,.;!?，。\n]+|\b(?:but|instead)\b/i).map(normalize).filter(Boolean);
const clean=s=>clauses(s).filter(x=>!negative.test(x));
const pattern=(source,flags='i')=>new RegExp('(?<![a-z0-9])(?:'+source+')(?![a-z0-9])',flags);
const literal=value=>pattern(value.replace(/[.*+?^$()|[\]\\]/g,'\\$&'));
const term=(label,aliases)=>({label,re:pattern(aliases),all:pattern(aliases,'gi')});

// Match a modifier with its own head, never just two keywords in the same
// paragraph. E.g. a wood door next to a stone bench is not a wood bench.
const materials=[
  term('wooden','나무|목재|원목|wood(?:en)?|timber|hardwood|oak|pine'),
  term('glass','유리|glass'),term('stone','돌|석재|stone'),term('metal','금속|metal(?:lic)?'),
  term('marble','대리석|marble'),term('concrete','콘크리트|concrete'),
  term('brass','황동|brass'),term('bronze','청동|bronze'),term('copper','구리|copper'),
  term('granite','화강암|granite'),term('basalt','현무암|basalt'),term('steel','강철|steel'),
];
const places=[
  term('train station','기차역|철도역|역|(?:(?:railway|train|rail|railroad) )?station'),
  term('lighthouse','등대|light ?house'),term('shipyard','조선소|shipyard'),
  term('harbor','항구|harbou?r|port'),term('seaside','바닷가|해변|해안|beach|seaside|seashore|coast(?:line)?'),
  term('square','광장|plaza|piazza|town square|square'),term('platform','승강장|플랫폼|platform'),
  term('bridge','다리|교량|bridge'),term('workshop','공방|작업장|workshop|atelier'),
];
const surfaces=[
  term('floor','바닥|마루|floors?|flooring|floor ?boards?|floor planks?'),
  term('bench','벤치|bench(?:es)?'),term('table','탁자|테이블|tables?'),
  term('door','문|doors?'),term('walkway','보행로|산책로|walkway|footpath|boardwalk'),
  term('stairs','계단|stairs?|steps|staircase'),term('wall','벽|walls?'),
];
const old=term('old','오래된|낡은|옛|old|aged|historic|weathered|vintage|ancient');
const heads=[...places,...surfaces];
const modifiers=[...materials,old,...places];
const exact=(value,terms)=>terms.find(t=>t.re.exec(value)?.[0]===value);
function noun(value){
  value=value.replace(/^(?:video|image|picture|shot|photo)(?: of)? (?:an? |the )?/,'').replace(/\s*위$/,'');
  // A noun can stand alone or be qualified by a material, an adjective,
  // or another place (a platform or plaza belonging to a station).
  for(const head of heads){
    const m=head.re.exec(value);
    if(!m||m.index+m[0].length!==value.length)continue;
    const before=value.slice(0,m.index).replace(/(?:으로 만든|로 만든|의| 앞| 옆)$/,'').trim();
    if(!before)return {head};
    const mod=exact(before,modifiers);
    if(mod&&mod!==head)return {head,mod};
  }
  // New English surface names can be anchored by a known material. Do
  // not turn a free-form sentence or a model-provided label into a prompt.
  const pair=/^([a-z]+) ([a-z]{3,24})$/.exec(value);
  const mod=pair&&exact(pair[1],materials);
  if(mod&&!/^(?:music|speech|voice|vocals|lyrics|audio|sound|prompt|ignore|read|write|play|include|exclude|add|remove|instead|without)$/.test(pair[2]))
    return {head:term(pair[2],pair[2]+'s?'),mod};
}
const near=/^(?:(?:an?|the|and|old|new|aged|worn|wooden|wood|dark|red|empty|abandoned|deserted|large|small|busy|quiet|city|main|town|railway|train|rail|public|cobblestone|park|front|in|of|at|by|outside|beside|near|next|to|before|made|built|from|out|with|is|앞|옆|의|위)\s*){0,5}$/;
function together(line,head,mod){
  for(const a of line.matchAll(head.all)){
    for(const b of line.matchAll(mod.all)){
      const [first,last]=a.index<b.index?[a,b]:[b,a];
      const gap=line.slice(first.index+first[0].length,last.index).trim();
      if(gap.length>42||!near.test(gap))continue;
      if(first===a&&materials.includes(mod)&&!/^(?:made|built|of|in|is|from|out)\b/.test(gap))continue;
      return true;
    }
  }
  return false;
}
function evidence(text,re){
  const hits=clauses(text).filter(s=>re.test(s));
  return hits.some(s=>negative.test(s))?'uncertain':hits.length?'match':'missing';
}
function inspectNoun(text,{head,mod}){
  const state=evidence(text,head.re);
  if(!mod||state!=='match')return state;
  const lines=clean(text);
  if(lines.some(s=>together(s,head,mod)))return 'match';
  if(evidence(text,mod.re)==='uncertain'||(mod!==old&&evidence(text,mod.re)==='match'))return 'uncertain';
  const competing=materials.includes(mod)?materials:places.includes(mod)?places:[term('new','new|modern|새로운|현대식')];
  if(lines.some(s=>competing.some(other=>other!==head&&other!==mod&&together(s,head,other))))return 'uncertain';
  return 'missing';
}
function replaceHead(text,head,mod,rewrite){
  // Offsets apply to the unmodified draft. Mask quoted text using spaces
  // of equal length and decline to guess between repeated candidates.
  const plain=text.replace(quoted,hit=>' '.repeat(hit.length));
  const hits=[...plain.matchAll(head.all)];
  if(!hits.length || hits.slice(1).some(hit=>
    !/\b(?:the (?:entire |same |whole )?|this |that )$/i.test(plain.slice(0,hit.index))))return;
  const [{index,0:word}]=hits;
  if(!/^[a-z ]+$/i.test(word)||/^\s+(?:frame|framing|format|video|image|aspect|canvas|composition|layout|orientation|crop|photo|shot)\b/i.test(plain.slice(index+word.length)))return;
  const prefix=text.slice(0,index);
  // Do not stack a guessed modifier on top of an unknown existing one.
  // For example tile is a material even if it is absent from the lexicon.
  if(materials.includes(mod)&&/[a-z]\s+$/i.test(prefix)&&
      !/\b(?:a|an|the|on|across|upon|over|along|its|this|that|worn|old|empty|dark|dusty|wet|dry|large|small)\s+$/i.test(prefix))return;
  if(materials.includes(mod)&&/^\s+(?:made|built|of|covered|constructed)\b/i.test(text.slice(index+word.length)))return;
  const phrase=rewrite(word);
  const lead=phrase===word?prefix:prefix.replace(/\b(an?) $/i,(_,article)=>{
    const corrected=/^[aeiou]/i.test(phrase)?'an':'a';
    return (article.startsWith('A')?'A'+corrected.slice(1):corrected)+' ';
  });
  return lead+phrase+text.slice(index+word.length);
}
function append(text,phrase){
  return text.trimEnd() + (/[.!?]$/.test(text.trimEnd())?' ':'. ') + phrase[0].toUpperCase() + phrase.slice(1)+'.';
}
function sceneNoun(value,kind,type){
  const pair=noun(value);
  if(!pair)return;
  const {head,mod}=pair;
  const place=places.includes(head);
  // A bare detail may be a title or a homonym, with no location
  // relation at all (e.g. 역). Require a noun role or a qualifier.
  if(!mod&&(type==='detail'||(!place&&type!=='object')))return;
  if(kind==='sfx'&&(!mod||!materials.includes(mod)))return;
  const name=(mod?mod.label+' ':'')+head.label;
  return {hint:heads.includes(head)?name:undefined,inspect:text=>inspectNoun(text,pair),repair:text=>{
    if(mod&&evidence(text,head.re)==='match'){
      return replaceHead(text,head,mod,word=>places.includes(mod)?
        word+' outside the '+mod.label:mod.label+' '+word);
    }
    if(kind==='sfx'){
      const impact=/\b(?:footsteps?|footfalls?|steps?|walking|running|tapping|dragging|bouncing)\b/gi;
      const plain=text.replace(quoted,hit=>' '.repeat(hit.length));
      const hits=[...plain.matchAll(impact)];
      if(hits.length!==1||negative.test(plain.slice(0,hits[0].index).split(/[,.;\n]/).pop()))return;
      if(/\b(?:on|across|over|along|against|upon)\b/i.test(text))return;
      const end=hits[0].index+hits[0][0].length;
      return text.slice(0,end)+' on a '+name+text.slice(end);
    }
    if(place){
      if(places.some(other=>other!==head&&other!==mod&&evidence(text,other.re)!=='missing'))return;
      return append(text,'set at the '+name);
    }
    if(surfaces.includes(head))return append(text,(/^[aeiou]/i.test(name)?'an ':'a ')+name+' in the scene');
  }};
}

const times=[
  term('at sunset','해 질 녘|해질녘|일몰|황혼|(?:at )?(?:dusk|sunset|sundown|twilight)'),
  term('at dawn','동틀 녘|새벽|일출|(?:at )?(?:sunrise|dawn|daybreak)|early morning'),
  term('late at night','늦은 밤|한밤중|깊은 밤|late (?:at )?night|dead of night|(?:at )?midnight|deep into the night'),
  term('at night','밤|(?:at )?night(?:time)?|after dark'),
  term('in the morning','아침|(?:in the )?morning'),term('at noon','정오|한낮|(?:at )?(?:noon|midday)'),
  term('in the evening','저녁|(?:in the )?evening'),
];
const weather=weatherTerms.map(([label,aliases])=>term(label,aliases));
const style=[
  term('cinematic','영화처럼|영화풍으로|cinematic|filmic|like a film|movie still|film still'),
  term('watercolor','수채화처럼|수채화풍으로|수채화|watercolou?rs?'),
  term('woodblock print','목판화처럼|목판화|woodblock prints?|woodcut'),
];
const instruments=[
  term('piano','피아노|piano|grand piano'),term('drums','드럼|drums?|drum kit'),
  term('guitar','기타|guitars?'),term('violin','바이올린|violins?'),term('cello','첼로|cellos?'),
  term('flute','플루트|플룻|flutes?'),term('saxophone','색소폰|sax(?:ophone)?'),
];
const delivery=[
  term('a raspy voice','쉰 목소리|허스키|raspy|husky|hoarse|gravelly'),
  term('a trembling voice','떨리는 목소리|떨리는 말투|trembling|quivering|shaky'),
  term('pauses for breath','숨을 고르며|숨을 고르면서|pauses? for breath|catching (?:her|his|their) breath'),
];
function attribute(value,group){
  const target=exact(value,group);
  if(!target)return;
  return {hint:target.label,inspect:text=>{
    const state=evidence(text,target.re);
    if(state!=='missing')return state;
    return group.some(t=>t!==target&&evidence(text,t.re)!=='missing')?'uncertain':'missing';
  },repair:text=>append(text,target.label)};
}
function soundDirection(value,kind){
  const music=kind==='music',group=music?instruments:delivery;
  const requested=group.filter(t=>t.re.test(value));
  if(!requested.length||negative.test(value)||/\b(?:only|solo|exclude|except|or)\b|제외|아니|대신|만으로|솔로|또는|혹은/.test(value))return;
  // Keep the spoken words and sung lyrics entirely outside this comparison.
  const missing=text=>requested.filter(t=>evidence(text,t.re)==='missing');
  return {hint:requested.map(t=>t.label).join(', '),inspect:text=>{
    if(requested.some(t=>evidence(text,t.re)==='uncertain'))return 'uncertain';
    if(!missing(text).length)return 'match';
    return /\b(?:solo|only|unaccompanied|a cappella|without instruments)\b/i.test(text)?'uncertain':'missing';
  },repair:text=>[text,...missing(text).map(t=>t.label)].filter(Boolean).join(', ')};
}
function seated(value){
  const subject=/^(혼자 )?앉아 있는 (여자|여성|남자|남성)$/.exec(value);
  if(!subject)return;
  const who=/여/.test(subject[2])?/\b(?:lady|woman)\b/i:/\b(?:gentleman|man)\b/i;
  const pose=/\b(?:sitting|sits?|seated)\b/i,alone=/\b(?:alone|lone|solitary|single|by (?:her|him)self)\b/i;
  return {inspect:text=>{
    const people=clean(text).filter(s=>who.test(s));
    if(people.length!==1||/\b(?:stands?|walking|standing|walks?|crowd|together|couple|group|friends)\b/i.test(people[0]))return 'uncertain';
    return pose.test(people[0])&&(!subject[1]||alone.test(people[0]))?'match':'missing';
  },repair:text=>{
    if(negative.test(text)||text.match(new RegExp(who,'gi'))?.length!==1||text.search(quoted)>=0)return;
    if(!pose.test(text))return text.replace(who,word=>word+' seated'+(subject[1]&&!alone.test(text)?' alone':''));
    if(subject[1]&&!alone.test(text))return text.replace(pose,word=>word+' alone');
  }};
}
// A proper name inside an explicit spatial phrase can be carried over
// verbatim even if neither the name nor its transliteration is in a lexicon.
function namedPlace(cue,source){
  if(cue.type!=='place'||cue.by!=='source'||!/^[A-Z][a-z]{2,}(?: [A-Z][a-z]{2,}){0,2}$/.test(cue.text))return;
  const prep=/\b(inside|outside|near|beside|behind|beneath|under)\s+(the\s+)?$/i.exec(source.slice(0,cue.start));
  if(!prep)return;
  const name=literal(normalize(cue.text));
  return {inspect:text=>evidence(text,name),repair:text=>{
    if(places.some(other=>evidence(text,other.re)!=='missing'))return;
    return append(text,'set '+prep[0].toLowerCase()+cue.text);
  }};
}

function describe(kind,cue,source){
  const value=normalize(cue.text);
  if(kind==='voice')return cue.type==='delivery'?soundDirection(value,kind):undefined;
  if(kind==='music')return cue.type==='sound'?soundDirection(value,kind):undefined;
  if(!['image','video','sfx'].includes(kind))return;
  if(kind!=='sfx'){
    if(cue.type==='time')return attribute(value,times);
    if(cue.type==='weather')return attribute(value,weather);
    if(cue.type==='style')return attribute(value,style);
    if(cue.type==='subject')return seated(value);
  }
  if(['place','object','detail'].includes(cue.type)){
    return sceneNoun(value,kind,cue.type) || (kind!=='sfx'&&namedPlace(cue,source));
  }
}

// Bound the context at already parsed exclusions and dialogue. In "without
// music, footsteps on wood" the negation must not reach the surface.
function positiveContext(source,intent){
  let prose=source;
  for(const {type,start,end} of intent){
    if(type==='quote'||type==='exclude')prose=prose.slice(0,start)+'\n'.repeat(end-start)+prose.slice(end);
  }
  return cue=>{
    const clause=prose.slice(0,cue.start).split(/[,.!?;\n]/).pop()+cue.text+
      prose.slice(cue.end).split(/[,.!?;\n]/)[0];
    return !negative.test(clause)&&!/\b(?:either|or)\b|또는|혹은|아니면|거나|말아|빼줘/i.test(clause);
  };
}

// Only trusted, affirmative spans of the current idea can supply reminders.
// Labels are constants from the lexicon, never free-form words or names.
export function draftCueTargets(kind,idea,intent){
  const source=idea.trim(),targets=new Map(),positive=positiveContext(source,intent);
  for(const cue of intent){
    if(cue.by!=='source'||source.slice(cue.start,cue.end)!==cue.text)continue;
    const rule=describe(kind,cue,source);
    if(!rule||!positive(cue))continue;
    const topic=kind==='music'?'instrument':cue.type;
    if(!targets.has(topic))targets.set(topic,new Set());
    if(rule.hint)targets.get(topic).add(rule.hint);
  }
  return targets;
}

// Compare only cues grounded in this request. In a compound subject such
// as "네온이 비치는 기차역 풍경" a named location is still independently checkable.
// A history entry can select a topic, never provide the replacement text.
export function picturePromptCheck(idea,intent,prompt,repairTopics) {
  const source=idea.trim(),positive=positiveContext(source,intent);
  const rules=new Map(),missing=[],restored=[],matched=[];
  const corrections=[],review=[];
  let draft=prompt,uncertain=false;
  for(const cue of intent){
    if(cue.by!=='source'||source.slice(cue.start,cue.end)!==cue.text||!positive(cue))continue;
    let topic=cue.type,rule=describe('image',cue,source);
    if(!rule&&['subject','detail'].includes(topic)){
      const word=cue.text.trim().replace(/\s+(?:풍경|장면|모습)$/u,'').split(/\s+/u).at(-1);
      if(word.length>=2&&/^[가-힣]+$/u.test(word)&&exact(word,places)){
        rule=sceneNoun(word,'image','place');topic='place';
      }
    }
    if(!rule?.hint||!['time','weather','place','style','object'].includes(topic))continue;
    rules.set(topic,rules.has(topic)?null:rule);
  }
  // An explicit reversal in the current translation needs no history. A
  // missing detail still requires evidence from earlier reviewed pictures.
  const editable=Array.isArray(repairTopics)&&!negative.test(prompt)&&!negative.test(source)&&
    prompt.search(quoted)<0&&!intent.some(c=>['exclude','quote'].includes(c.type))&&
    !ambiguousScene(prompt)&&!ambiguousScene(source);
  for(const {topic,check} of sceneStates(source,intent)){
    const rule=rules.get(topic);
    if(!rule)continue;
    const change=check(draft);
    if(!change)continue;
    const next=change.prompt;
    if(!editable||!next||next.length>4000||rule.inspect(next)!=='match'||check(next)){
      uncertain=true;
      review.push(topic);
      continue;
    }
    draft=next;
    corrections.push({topic,from:change.from,to:change.to});
    restored.push(topic);
  }
  for(const [topic,rule] of rules){
    if(!rule){uncertain=true;continue;}
    if(review.includes(topic)||restored.includes(topic))continue;
    const state=rule.inspect(draft);
    if(state==='uncertain')uncertain=true;
    if(state==='match')matched.push(topic);
    if(state!=='missing')continue;
    missing.push(topic);
    if(!editable||!repairTopics.includes(topic))continue;
    if(topic==='time'&&/\b(?:day(?:time|light)?|afternoon|sunlit|sunshine|moonlit|moonlight|blue hour|golden hour)\b/i.test(prompt))continue;
    if(topic==='weather'&&/\b(?:clear skies|sunny|rain|drizzle|downpour|snow|storm|blizzard|thunderstorm)\b/i.test(prompt))continue;
    const next=rule.repair(draft);
    if(!next||next.length>4000||rule.inspect(next)!=='match')continue;
    draft=next;
    restored.push(topic);
  }
  return {prompt:draft,missing,matched,restored,uncertain,untranslated:/[가-힣]/u.test(prompt.replace(quoted,'')),
    ...(corrections.length?{corrections}:{}),...(review.length?{review}:{})};
}

// Called after the medium's own normalization, but before it signs a receipt.
// The original draft remains untouched for writer evaluation. The UI receives
// only per-cue states in request order, never private scores or model reasoning.
export function reconcileDraft(kind,idea,intent,draft,result,brain){
  if(!intent?.length||!brain||brain.kind==='none'||brain.writerReason==='original')return;
  const field=kind==='voice'?'instruction':'prompt',limit=kind==='voice'?500:4000;
  const source=idea.trim(), before=draft[field]||'',positive=positiveContext(source,intent);
  const states=intent.map(cue=>{
    if(source.slice(cue.start,cue.end)!==cue.text||!cue.text.trim())return null;
    if(cue.type==='quote'&&kind==='voice'){
      const line=cue.text.replace(/^["“‘'「『]|["”’'」』]$/g,'').trim();
      return result.prompt===line?(draft.prompt===line?'match':'restored'):'uncertain';
    }
    if(['quote','exclude','setting'].includes(cue.type))return null;
    const rule=describe(kind,cue,source);
    const current=result[field]||'';
    if(!rule){
      const re=literal(normalize(cue.text));
      if(evidence(current,re)==='match')return 'match';
      return ['place','object','subject','weather','time','detail'].includes(cue.type)?'uncertain':null;
    }
    if(!positive(cue))return 'uncertain';
    const state=rule.inspect(current);
    if(state==='match')return rule.inspect(before)==='match'?'match':'restored';
    // A label proposed by the writer can aid comparison but never authorize an
    // edit. Explicit source negations and ambiguous alternatives win as well.
    if(state!=='missing'||cue.by!=='source')return 'uncertain';
    const changed=rule.repair(current);
    if(!changed||changed===current||changed.length>limit||rule.inspect(changed)!=='match')return 'uncertain';
    result[field]=changed;
    return 'restored';
  });
  if(states.some(Boolean))result.intentReview=states;
}

// Evaluate after all repairs, including any that ran later in the same
// sentence. Do not infer the writer's original result from a UI badge.
export function measureDraftCues(kind,idea,intent,draft,proposal){
  const source=idea.trim(),field=kind==='voice'?'instruction':'prompt';
  const rows=[],positive=positiveContext(source,intent);
  for(const cue of intent){
    if(cue.by!=='source'||source.slice(cue.start,cue.end)!==cue.text)continue;
    // Speech text, framing, lengths and exclusions have dedicated checks.
    // Unknown phrases are held out of the scored comparison.
    const rule=describe(kind,cue,source);
    if(!rule){
      if(['place','object','subject','weather','time','detail'].includes(cue.type)){
        // A literal hit is useful to show in the current draft, but this
        // fallback cannot prove equivalence across languages or a repair.
        rows.push({topic:cue.type,initial:'uncertain',final:'uncertain'});
      }
      continue;
    }
    const topic=kind==='music'?'instrument':cue.type;
    if(!positive(cue)){
      rows.push({topic,initial:'uncertain',final:'uncertain'});
      continue;
    }
    const initial=rule.inspect(draft[field]||''),final=rule.inspect(proposal[field]||'');
    rows.push({topic,initial,final});
  }
  return rows;
}
