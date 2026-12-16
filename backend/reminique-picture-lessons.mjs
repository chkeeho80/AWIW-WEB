import { receiptKey } from './reminique-creation.mjs';
import { revisionKey } from './reminique-evidence.mjs';
import { requestIntent, requestWords } from './reminique-intent.mjs';
import { readCreativeIntent } from './reminique-creative-intent.mjs';
import { picturePromptCheck } from './reminique-draft-meaning.mjs';
import { sceneStates } from './reminique-scene-state.mjs';

const standard=text=>requestIntent(requestWords(text))==='standard';
export const requestKey=text=>receiptKey(requestWords(text));
const modelKey=model=>receiptKey([model.id,model.fileRevision]);
export const pairKeys=pair=>({base:modelKey(pair.base),lora:modelKey(pair.lora)});
const same=(a,b)=>a.base===b.base&&a.lora===b.lora;
const sceneTopics=['setting','subject'];
const horizon=90*86400000;

// Distinguish upstream omissions from downstream disagreements. Never grade
// a pairing on a translation gap, a technical failure or an inconclusive read.
export function diagnosePicture(report,target,settings,pair,restored=[]) {
  const eligible=!report.edited&&standard(target)&&standard(settings.prompt);
  const {missing=[],matched=[],untranslated,uncertain}=eligible&&/[가-힣]/u.test(target)?
    picturePromptCheck(target,readCreativeIntent(target,'image'),settings.prompt):{};
  const different=report.checks.filter(c=>c.state==='different').map(c=>c.topic);
  const scene=report.scene==='ready'&&sceneTopics.some(t=>different.includes(t));
  const reason=report.size==='different'?'size':untranslated?'untranslated':missing.length?'translation':uncertain?'ambiguous':scene?'scene':
    different.includes('weather')?'weather':different.some(t=>t.startsWith('photo'))?'color':
    report.scene!=='ready'?'incomplete':null;
  const diagnosis={reason,missing};
  if(!eligible||!pair||report.size!=='match'||untranslated)return {diagnosis};
  // An assisted match says nothing about what the translator can do alone.
  const learning={...pairKeys(pair),source:requestKey(target),matched:matched.filter(t=>!restored.includes(t))};
  const {seed,...generation}=settings.generation||{};
  if(!missing.length&&!uncertain&&report.scene==='ready'&&Number.isSafeInteger(seed)&&
      settings.loras?.length===1&&!settings.includeRefiner&&!settings.includeUpscale&&
      report.checks.some(c=>sceneTopics.includes(c.topic)&&['different','match'].includes(c.state))){
    // Exclude the seed and the two candidate identities only. Compare the
    // same submitted text, pipeline and strengths. Count a seed once.
    learning.condition=receiptKey([settings.prompt,settings.negativePrompt,settings.recipeId,
      settings.width,settings.height,settings.clipName1,settings.clipName2,settings.vaeName,
      generation,settings.loras.map(l=>[l.strengthModel,l.strengthClip])]);
    learning.seed=receiptKey(seed);
  }
  return {diagnosis,learning};
}

export function readPictureLessons({db,gallery,excluded,scope,tests,now},text) {
  if(!scope||!standard(text))return [];
  const rows=db.prepare(`SELECT asset,revision,report FROM memory_picture_reviews
    WHERE scope=? AND at>? AND at<=? ORDER BY at DESC,run DESC LIMIT 256`).all(scope,now-horizon,now);
  const evidence=[],seen=new Set(),source=requestKey(text);
  for(const row of rows){
    if(seen.has(row.asset)||excluded.has(row.asset)||tests.has(row.revision))continue;
    const {learning,diagnosis,checks}=JSON.parse(row.report);
    if(!learning||!diagnosis)continue; // Older summaries are display-only.
    if(learning.source!==source&&!learning.matched.length&&!diagnosis.missing.length)continue;
    try {
      const asset=gallery.getDeletionAsset(row.asset);
      if(asset.availability!=='available'||!asset.signature||revisionKey(row.asset,asset.signature)!==row.revision)continue;
    } catch {continue;}
    seen.add(row.asset);
    evidence.push({...learning,exact:learning.source===source,missing:diagnosis.missing,checks});
  }
  return evidence;
}

// One miss can help the same request. Generalize a topic only after the
// latest two distinct requests both lost it. A newer success clears the hint.
export function promptLessons(rows) {
  const topics=new Set(rows.flatMap(r=>r.missing));
  return [...topics].filter(topic=>{
    const recent=rows.filter(r=>r.missing.includes(topic)||r.matched.includes(topic));
    const first=recent.find(r=>r.exact);
    if(first)return first.missing.includes(topic);
    if(!recent[0].missing.includes(topic))return false;
    return recent.find(r=>r.source!==recent[0].source)?.missing.includes(topic);
  }).sort();
}

export function pictureIntentTopics(text) {
  if(!/[가-힣]/u.test(text)||!standard(text))return [];
  return sceneStates(text.trim(),readCreativeIntent(text,'image')).map(c=>c.topic);
}

export function repairPicturePrompt(text,prompt,topics=[]) {
  if(!standard(text)||!standard(prompt)||prompt.length>4000)return {status:'unchanged'};
  const result=picturePromptCheck(text,readCreativeIntent(text,'image'),prompt,topics);
  if(result.untranslated)return {status:'unchanged'};
  const {restored,corrections,review}=result;
  const warning=review?{review}:{};
  return restored.length?{status:'ready',prompt:result.prompt,restored,...(corrections?{corrections}:{}),...warning}:
    {status:'unchanged',...warning};
}

function alternative(choices,rows,bases) {
  if(choices.length<2&&!bases.length)return;
  const current=pairKeys(choices[0].pair);
  const history=rows.filter(r=>r.exact);
  const latest=history.find(r=>same(r,current));
  if(!latest?.condition)return;
  const outcome=(row,topic)=>row.checks.find(c=>c.topic===topic)?.state;
  let trial;
  for(const topic of sceneTopics){
    const misses=new Set();
    for(const row of history){
      if(!same(row,current))continue;
      if(row.condition!==latest.condition||outcome(row,topic)!=='different')break;
      misses.add(row.seed);
    }
    if(misses.size<2)continue;
    for(const choice of [...choices.slice(1),...bases]){
      const other=pairKeys(choice.pair);
      const winner=history.find(r=>same(r,other));
      if(!winner&&current.base===other.base&&current.lora!==other.lora)trial??={trial:choice,topic};
      if(winner?.condition!==latest.condition||outcome(winner,topic)!=='match'||winner.checks.some(c=>c.state==='different'))continue;
      return {choice,topic,change:current.base===other.base?'lora':current.lora===other.lora?'model':'pair'};
    }
  }
  return trial;
}

// Reorder only candidates the existing library search admitted. Re-sign the
// displayed plan so stale approval cannot silently use a different lesson.
export function guidePictureChoices(choices,rows,text,bases=[]) {
  if(!choices.length||!rows.length)return;
  const plan=alternative(choices,rows,bases);
  const changed=plan?.choice?plan:null;
  if(changed?.change==='model')choices[0]=changed.choice;
  else if(changed)choices.unshift(...choices.splice(choices.indexOf(changed.choice),1));
  const cues=/[가-힣]/u.test(text)?picturePromptCheck(text,readCreativeIntent(text,'image'),'').missing:[];
  const topics=promptLessons(rows).filter(t=>cues.includes(t));
  // Sign the optional comparison candidate first. No change of the top
  // recommendation without an observed match in comparable conditions.
  for(const choice of [...choices].reverse()){
    const current=pairKeys(choice.pair);
    const last=rows.find(r=>r.exact&&same(r,current));
    const check=last?.condition&&last.checks.find(c=>sceneTopics.includes(c.topic)&&c.state==='different');
    const change=choice===changed?.choice?changed.change:undefined;
    if(!topics.length&&!change&&!check)continue;
    const compare=choice===choices[0]?plan?.trial?.item.token:undefined;
    const lesson={topics,change,compare,topic:change||compare?plan.topic:check?.topic};
    choice.item.lesson=lesson;
    choice.item.token=choice.pair.token=receiptKey([choice.pair.token,lesson]);
  }
}
