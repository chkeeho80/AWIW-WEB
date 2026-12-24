import { creatorValue } from './reminique-creator-analysis.mjs';
import { sceneSimilarityGap, visualEvidence } from './reminique-visual-evidence.mjs';
import { receiptKey } from './reminique-keys.mjs';
import { modelExample, safeWord } from './reminique-recovery.mjs';
import { currentVisualModel } from './reminique-image-knowledge.mjs';
import { judgePairing } from './reminique-pair-outcomes.mjs';
import { restrictsImagePair, wantsImagePair } from '../shared/reminique-pair-intent.js';
import { pictureSignals } from './reminique-lora-pairs.mjs';
import { specifiesPictureLook } from './reminique-style.mjs';
import { automaticTopics, skipsSuggestions, skipsMemory } from './reminique-intent.mjs';
import { exampleChoice, pairRecipeId, pairChoice, preparePairDraft } from './reminique-pair-draft.mjs';
import { guidePictureChoices, pictureIntentTopics, promptLessons, repairPicturePrompt } from './reminique-picture-lessons.mjs';
import { verifiedTests } from './reminique-evidence.mjs';

const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode});
const usable=m=>currentVisualModel(m) &&
  m.fileRevision && m.family && typeof m.file==='string' && !!m.file && !/[:\\/\p{Cc}\p{Cf}]/u.test(m.file);
const tokens=text=>text.normalize('NFKC').replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().match(/[\p{L}\p{N}]+/gu)||[];

// Match arbitrary names and tags directly. These small synonym groups bridge
// common Korean scene descriptions and English model metadata without a model.
const synonyms=[
  '비 빗속 빗물 빗방울 비오는 우천 rain rainy raining raindrops rainfall',
  '밤 밤거리 야경 야간 밤하늘 night nighttime nightscape midnight',
  '네온 네온사인 neon neonlight neonlights', '도시 도심 city urban cityscape',
  '거리 골목 골목길 street streets alley', '기차역 역 station railway train',
  '노을 일몰 석양 sunset dusk', '해돋이 일출 새벽 sunrise dawn',
  '눈 눈꽃 눈보라 설경 snow snowy snowfall', '안개 fog foggy mist misty',
  '바다 해변 ocean sea beach seaside', '숲 숲속 forest woods woodland',
  '풍경 풍경화 배경 landscape scenery background', '빛 조명 lighting light',
  '역광 테두리조명 backlight backlit rim rimlight', '반사 reflection reflections',
  '사이버펑크 cyberpunk', '판타지 fantasy', '영화 영화풍 cinematic film',
  '수채화 수채화풍 watercolor watercolour', '유화 유화풍 oilpainting',
  '스케치 sketch pencil', '흑백 monochrome grayscale', '픽셀 픽셀아트 pixel pixelart',
  '만화 애니 애니메이션 anime manga', '일러스트 일러스트레이션 illustration',
  '실사 사실적 현실적 photo photographic realistic photorealistic realism',
  '따뜻한 warm', '파스텔 pastel', '부드러운 soft', '빈티지 복고 retro vintage',
];
const alias=new Map();
for (const group of synonyms) {
  const words=group.split(' ');
  for (const word of words) alias.set(word,words[0]);
}
const ignore=new Set('a an as the on in at for with to of and by is from my make create please like scene style art image model lora picture version prompt 그림 이미지 장면 느낌 분위기 만들어줘 그려줘 표현해줘 스타일 화풍 추천 조합 모델 로라 어느 있는 없는 나는 내 더 한 그 하고 그리고'.split(' '));
const negative=new Set(['no','without','exclude','not','제외','없이','말고','빼고']);
const wordKey=word=>alias.get(word)||word;
function brief(text) {
  const parts=tokens(text),wanted=new Map(),omit=new Set();
  for (const [i,raw] of parts.entries()) {
    if (negative.has(raw)) continue;
    const word=alias.has(raw) ? raw : raw.replace(/(?<=[가-힣])(?:으로|처럼|에서|에는|같은|이랑|의|에|이|가|을|를|과|와|은|는|로|도)$/u,'');
    if (ignore.has(word) || /^\d+$/.test(word) || (word.length<2 && !alias.has(word))) continue;
    const key=wordKey(word);
    if (['no','without','exclude','not'].includes(parts[i-1]) || ['제외','없이','말고','빼고'].includes(parts[i+1])) omit.add(key);
    else if (!wanted.has(key)) wanted.set(key,word);
  }
  for (const key of omit) wanted.delete(key);
  // Single syllables such as 달 or 성 may be significant even if too
  // short to search for by themselves. Do not drop them from this guard.
  const compound=parts.filter(word=>!ignore.has(word) && !negative.has(word)).length>1;
  return {wanted,omit,compound};
}

// Decode only search words, never an instruction or a generation prompt.
function syncedTerms(version) {
  const list=values=>Array.isArray(values)?values.slice(0,200):[];
  const triggers=list(version.triggerWords).map(value=>typeof value==='string' && value.length<=200
    ? value.replace(/^@([\w-]+)$/,'$1').replace(/^\(([^():]+):(?:\d+\.?\d*|\.\d+)\)$/,'$1') : '');
  const names=[version.modelName,version.name].map(safeWord).filter(Boolean);
  return {names,triggers:triggers.map(safeWord).filter(Boolean),tags:list(version.tags).map(safeWord).filter(Boolean)};
}

function matchModel(model,{wanted,omit,compound},synced,evidence) {
  const meta=model.metadataSummary,version=model.civitai?.version;
  const fields=[model.file.replace(/\.[^.]+$/,''),model.name,model.displayName,meta?.title,version?.modelName,version?.name,
    ...(Array.isArray(meta?.tags)?meta.tags.slice(0,24):[]),...(Array.isArray(model.triggerWords)?model.triggerWords.slice(0,24):[])];
  const words=new Set(fields.filter(s=>typeof s==='string'&&!s.includes('://')).flatMap(s=>tokens(s.slice(0,200))).map(wordKey));
  const hits=()=>[...wanted].filter(([key])=>words.has(key)).map(([,word])=>word);
  const local=hits();
  let extra,identified=false;
  if (synced) {
    const {names,triggers,tags}=syncedTerms(synced);
    extra=[...names,...tags,...triggers];
    for (const value of extra) for (const token of tokens(value)) words.add(wordKey(token));
    identified=triggers.some(trigger=>tokens(trigger).some(word=>wanted.has(wordKey(word))));
  }
  if ([...omit].some(key=>words.has(key))) return;
  if (model.group==='loras' && (['lightning','distill','distilled','lcm','가속','accelerator','acceleration'].some(key=>words.has(key)) ||
      model.roleEvidence?.some(row=>row.role==='auxiliary'))) return;
  const combined=hits();
  // One incidental tag cannot establish a multi-part request.
  if (combined.length===local.length || (!identified && combined.length===1 && compound) ||
      (evidence && !evidence(extra.join(',')).supported)) return {model,hits:local,local};
  return {model,hits:combined,local,source:[synced.modelId,synced.id]};
}

function libraryPool(library) {
  const models=[];
  let total;
  do {
    const page=library.listModels({domain:'visual',status:'available',view:'summary',limit:500,offset:models.length});
    total=page.total;
    if (!page.items.length) break;
    models.push(...page.items);
  } while (models.length<total && models.length<2500);
  return {models,limited:models.length<total};
}

export function rankIntent({text,scope,models,rows,matches,lessons,synced}) {
  const query=brief(text),pool=new Map(),bases=new Map(),history=new Map();
  if (!query.wanted.size) return [];
  const evidence=synced?.size ? visualEvidence(text) : null;
  for (const model of models) {
    if (!usable(model) || !['checkpoints','diffusion','loras'].includes(model.group)) continue;
    const entry=matchModel(model,query,synced?.get(model.id),evidence);
    if (!entry) continue;
    pool.set(model.id,entry);
    if (model.group==='loras') continue;
    if (!bases.has(model.family)) bases.set(model.family,[]);
    bases.get(model.family).push(entry);
  }
  // A favorite is a preference signal, never sufficient evidence for a scene.
  // Only a close text-to-image match can supply a pair without a matching tag.
  const eligible=new Map();
  for (const row of rows) {
    const members=row.models.map(id=>pool.get(id));
    if (members.some(item=>!item)) continue;
    const owners=members.filter(entry=>entry.model.group!=='loras');
    if (owners.length!==1) continue;
    const owner=owners[0],base=owner.model;
    owner.uses??={count:0,selected:0,references:0};
    owner.uses.count++;
    if (row.selected) owner.uses.selected++;
    if (row.reference) owner.uses.references++;
    for (const {model} of members) {
      if (model.group!=='loras' || model.family!==base.family) continue;
      if (!history.has(model.id)) history.set(model.id,new Map());
      const byBase=history.get(model.id);
      if (!byBase.has(base.id)) byBase.set(base.id,{count:0,selected:0,references:0,examples:[],visual:0});
      const h=byBase.get(base.id);
      h.count++;
      if (row.selected) h.selected++;
      if (row.reference) h.references++;
      // A stack with multiple LoRAs cannot represent one of them in isolation.
      if(members.length===2){
        h.samples??=[];
        if(h.samples.length<2)h.samples.push({id:row.id,revision:row.revision});
      }
      const m=row.match;
      if (!m || m.score<0.22 || matches[m.index]?.id!==row.id || !pairRecipeId(base)) continue;
      if (!eligible.has(row.id)) eligible.set(row.id,{row,m,histories:[]});
      eligible.get(row.id).histories.push(h);
    }
  }
  // Count works, not LoRAs. Only a verified, runnable stack can consume a
  // recommendation slot or set the similarity floor for another stack.
  const candidates=[...eligible.values()];
  const best=Math.max(...candidates.map(c=>c.m.score));
  const close=candidates.filter(c=>c.m.score>=best-sceneSimilarityGap)
    .sort((a,b)=>a.m.index-b.m.index).slice(0,5);
  for (const {row,m,histories} of close) {
    for (const h of histories) {
      h.visual=Math.max(h.visual,m.score);
      h.examples.push({id:row.id,revision:row.revision,index:m.index});
    }
  }
  // For a new pairing choose one compatible base using its own evidence.
  // Keep that evidence separate from counts of the two files used together.
  const preferred=new Map();
  for (const [family,entries] of bases) {
    const [best]=entries.sort((a,b)=>b.local.length-a.local.length ||
      (b.uses?.selected||0)-(a.uses?.selected||0) || (b.uses?.references||0)-(a.uses?.references||0) ||
      (b.uses?.count||0)-(a.uses?.count||0) || b.hits.length-a.hits.length || a.model.id.localeCompare(b.model.id));
    if (entries.length===1 || best.hits.length || best.uses) preferred.set(family,best.model.id);
  }
  const choices=[];
  for (const {model:lora,hits,local,source} of pool.values()) {
    if (lora.group!=='loras') continue;
    const prior=history.get(lora.id),options=new Set(prior?.keys());
    if (hits.length && preferred.has(lora.family)) options.add(preferred.get(lora.family));
    for (const id of options) {
      const {model:base,hits:baseHits,local:baseLocal,uses,source:baseSource}=pool.get(id);
      const h=prior?.get(id);
      if (!hits.length && !h?.visual) continue;
      const terms=[...new Set([...hits,...baseHits])];
      const examples=h?.examples.sort((a,b)=>a.index-b.index).slice(0,3)||[];
      const baseCount=h ? 0 : uses?.count||0;
      const proof=[text,scope,terms,h?.count,h?.selected,h?.references,examples,baseCount];
      if (source || baseSource) proof.push(source,baseSource);
      const pair=pairChoice(proof,'intent',base,lora);
      if (!pair) continue;
      // Synced labels break ties and admit new matches without outweighing
      // direct local terms or a verified visual example.
      const localCount=new Set([...local,...baseLocal]).size;
      const score=localCount*4+local.length+Math.min(1,(terms.length-localCount)*0.25)+(h ? 1 : 0)+(h?.visual ? 4+h.visual : 0)+
        Math.min(2,(h?.selected||0)*0.8+(h?.references||0)*0.5+(h?.count||0)*0.1);
      const item={base:base.file,file:lora.file,family:base.family,terms:terms.slice(0,5),examples:examples.map(m=>m.id),
        count:h?.count||0,selected:h?.selected||0,references:h?.references||0,baseCount,token:pair.token};
      const sceneKey=JSON.stringify([hits,baseHits,h?.visual]);
      choices.push({pair,item,score,sceneKey,samples:h?.samples,source:examples[0]});
    }
  }
  choices.sort((a,b)=>b.score-a.score||a.item.file.localeCompare(b.item.file)||a.item.base.localeCompare(b.item.base));
  const seen=new Set(),shortlist=[];
  for(const choice of choices){
    const {lora}=choice.pair;
    const identity=lora.hashStatus==='ready'&&lora.hash || lora.file.toLowerCase();
    if(seen.has(identity))continue;
    seen.add(identity);
    shortlist.push(choice);
    if(shortlist.length===3)break;
  }
  if(lessons?.length&&shortlist.length){
    // Deduplication normally hides other bases for the same LoRA. Include
    // them in the comparison, but still display that LoRA only once.
    const first=shortlist[0],bases=choices.filter(c=>c!==first&&c.pair.lora.id===first.pair.lora.id);
    guidePictureChoices(shortlist,lessons,text,bases);
  }
  return shortlist;
}

// Resolve only ties in the scene search. Keep the user's instructions,
// confirmed scene matches and previous corrections ahead of visual taste.
function comparison(choices,text) {
  const [first]=choices;
  if(choices.length<2||!first.item.count||choices.some(c=>c.item.lesson))return;
  if(!wantsImagePair('home-image',text)||!automaticTopics(['imageShape'],text).has('imageShape')||
     specifiesPictureLook(text))return;
  // Only raw generation volume may differ. Never trade off a stronger
  // match, a direct selection or a saved reference for this prediction.
  const peers=[];
  for(const c of choices){
    if(c.sceneKey!==first.sceneKey||c.item.selected!==first.item.selected||
       c.item.references!==first.item.references||c.samples?.length!==first.samples?.length)break;
    if(!c.samples?.length)return;
    peers.push(c);
  }
  if(peers.length<2)return;
  const groups=peers.map(c=>c.samples);
  return {groups,key:receiptKey(peers.map(c=>[c.pair.token,c.samples]))};
}

// Enrich only the displayed shortlist. Creator text never supplies settings,
// ranking votes or prompt text. Bind the displayed guidance to the same
// recheck as the files, including when a sync finishes during draft creation.
function creatorGuidance(choices,knowledge,prompt) {
  if (!choices.length || !knowledge) return;
  const ids=new Set(choices.flatMap(({pair})=>[pair.base.id,pair.lora.id]));
  let records;
  try { records=knowledge.read([...ids]); }
  catch { return; } // Missing optional knowledge must not suppress local matches.
  if (!records.size) return;
  const words=new Set(prompt.normalize('NFKC').toLowerCase().split(/[^\p{L}\p{N}_-]+/u));
  const {omit}=brief(prompt);
  for (const {pair,item} of choices) {
    const base=records.get(pair.base.id),lora=records.get(pair.lora.id);
    if (!base&&!lora) continue;
    const guide={};
    for (const [record,field,name] of [[base,'steps','steps'],[base,'cfg','cfg'],[lora,'start','weight']]) {
      const value=creatorValue(record,field);
      if (value!==undefined) guide[name]=value;
    }
    const trigger=creatorValue(lora,'trigger')?.normalize('NFKC').toLowerCase();
    if (trigger&&words.has(trigger)&&!omit.has(wordKey(trigger))) guide.trigger=true;
    // References identify a topic to check, not a claim that this specific
    // combination will fail. Conditional and withheld values stay private.
    if ([base,lora].some(r=>r?.facts.some(f=>f.state==='reference'&&!f.condition&&['risk','limit'].includes(f.field)))) guide.caution=true;
    if (!Object.keys(guide).length) continue;
    item.creator=guide;
    item.token=pair.token=receiptKey([pair.token,base?.sourceKey,lora?.sourceKey,guide]);
  }
}

export async function intentPairs({body,signal,scope,assets,gallery,pairHost,excluded,signals,automatic=false,recipesOnly=false,onVerified}) {
  const {text,token}=body||{};
  const draft=token!==undefined;
  const checking=!draft&&body?.translated!==undefined;
  if (typeof text!=='string' || !text.trim() || text.length>(automatic?2000:240) || /<[|_]|<embedding>|[\p{Cc}\p{Cf}]/u.test(text) ||
      (draft && (typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))) || Object.keys(body).length!==(draft||checking?2:1))
    throw fail(400,'Enter a short description of your picture.');
  const initial=scope(),paused={status:'paused'},changed={status:'changed'};
  if (!initial || !pairHost || skipsSuggestions(text) || (!checking && restrictsImagePair(text))) return paused;
  if(checking){
    const {translated}=body;
    if(typeof translated!=='string'||!translated.trim()||translated.length>4000)throw fail(400,'Choose a translation.');
    if(!signals?.lessons||skipsMemory(translated))return paused;
    const tests=await verifiedTests(signals.dataDir);
    signal?.throwIfAborted();
    if(initial!==scope())return paused;
    return repairPicturePrompt(text,translated,promptLessons(signals.lessons(text,tests)));
  }
  let snapshot;
  const prompt=text.trim();
  const visualScope=automatic && !recipesOnly && prompt.length<=240 && signals.imageChoiceScope?.();
  const permitted=()=>initial===scope() && (!visualScope || visualScope===signals.imageChoiceScope());
  const read=async()=>{
    if (initial!==scope()) return;
    const experience=await pictureSignals({...signals,signal});
    signal?.throwIfAborted();
    if (initial!==scope()) return;
    if (!snapshot) {
      if (!automatic) snapshot=await assets.scene(prompt,signal,experience.groups);
      else {
        // Recipe lookups outside Composer must not start the visual worker.
        if (visualScope)
          snapshot=await assets.promptScene(prompt,signal,experience.groups,permitted);
        snapshot??=()=>({vision:'metadata',matches:[]});
      }
      signal?.throwIfAborted();
    }
    const collect=()=>{
      const current=snapshot();
      if (!current || !permitted()) return;
      const {models,limited}=libraryPool(pairHost.library);
      const {rows,partial}=gallery.reminiquePairHistory({matches:current.matches,excluded,experience,models});
      const lessons=recipesOnly?undefined:signals.lessons?.(text,experience.tests);
      let synced;
      if (!recipesOnly) {
        try { synced=pairHost.cachedModelTerms?.(models); }
        catch { /* The local library remains usable if the sync cache is offline. */ }
      }
      const choices=rankIntent({text:text.trim(),scope:initial,models,rows,matches:current.matches,lessons,synced});
      if (!automatic && !recipesOnly && gallery.reminiqueVisualRecipes && choices.some(c=>c.source)) {
        const lookup=gallery.reminiqueVisualRecipes(excluded,experience.tests);
        for (const choice of choices) {
          if (!choice.source) continue;
          const recipe=lookup(choice.source);
          if (recipe?.base.id===choice.pair.base.id && recipe.ids.has(choice.pair.lora.id)) choice.recipe=recipe;
        }
      }
      return {choices,partial:partial||limited,vision:current.vision};
    };
    const data=collect();
    if(!data||data.partial||recipesOnly||!signals.comparePairings||!gallery.cachedPicturePreview)return data;
    const batch=comparison(data.choices,text);
    if(!batch)return data;
    let verdict,readPreview=false;
    const preview=(sample,signal)=>{
      readPreview=true;
      return gallery.cachedPicturePreview(sample,signal);
    };
    try {
      verdict=await signals.comparePairings(batch.groups,preview,signal);
    } catch { /* An unavailable preview must not block the ordinary pairing. */ }
    signal?.throwIfAborted();
    if(initial!==scope())return;
    if(!verdict&&!readPreview)return data;
    // The gallery and the model library can change during preview decoding.
    const latest=collect();
    if(!verdict||!latest||latest.partial||comparison(latest.choices,text)?.key!==batch.key)return latest;
    const peers=latest.choices.slice(0,batch.groups.length).map(c=>c.pair);
    let prior;
    try {
      prior=judgePairing(signals.outcomes?.(experience.tests)||[],text,peers,verdict.pick,verdict.trendSeq);
    } catch {return latest;}
    if(prior.hold)return latest;
    const [winner]=latest.choices.splice(prior.pick,1);
    winner.item.byPictureChoice=true;
    if(prior.reason)winner.item.priorChoice=prior.reason;
    winner.item.token=winner.pair.token=receiptKey([winner.pair.token,batch.key,verdict.proof,prior.proof]);
    latest.choices.unshift(winner);
    return latest;
  };
  const recommendations=async()=>{
    const data=await read();
    if (automatic&&!recipesOnly&&data) creatorGuidance(data.choices,assets?.creatorKnowledge,prompt);
    return data;
  };
  const data=await recommendations();
  if (!data) return paused;
  if (recipesOnly) return {recipes:data.choices.map(({pair})=>({recipeId:pair.recipeId}))};
  if (!draft) {
    // Attach references only to the local UI, after ranking. Never feed
    // provider examples to assistant recipes, lessons or drafts.
    const items=data.choices.map(({item,pair,recipe})=>{
      const external=modelExample(pair.lora,pairHost.cachedExamples);
      const example=recipe && {...recipe.card,token:exampleChoice(pair,recipe)?.token};
      return {...item,...(example?{example}:{}),...(external?{external}:{})};
    });
    return {status:'ready',vision:data.vision,partial:data.partial,items};
  }
  function resolve(choices) {
    for (const choice of choices) {
      if (choice.pair.token===token) return choice;
      const pair=exampleChoice(choice.pair,choice.recipe);
      if (pair?.token===token) return {...choice,pair};
    }
  }
  const choice=resolve(data.choices);
  if (!choice) return changed;
  const result=await preparePairDraft(pairHost,choice.pair,signal);
  if (result.status!=='ready') return result;
  const latest=await recommendations();
  if (!latest) return paused;
  const verified=resolve(latest.choices);
  if(!verified)return changed;
  if (verified.pair.example) return result;
  onVerified?.({...verified.pair,byPictureChoice:verified.item.byPictureChoice===true});
  if(verified.item.lesson)result.lesson=verified.item.lesson;
  const topics=pictureIntentTopics(text);
  if(topics.length)result.intentTopics=topics;
  return result;
}
