import { receiptKey } from './reminique-keys.mjs';
import { requestWords } from './reminique-intent.mjs';
import { adjustmentGrade, reservesGrade } from './reminique-style.mjs';

// Only whole instructions may be removed from the scene comparison. Descriptive
// nouns in the scene are not requests to change those parts of the picture.
const subjects = {
  color: /^(?:색감|색상|색조|톤|colou?rs?|palette)$/,
  photoTemperature: /^(?:색온도|colou?r temperature)$/,
  photoSaturation: /^(?:채도|saturation)$/,
  photoContrast: /^(?:명암|대비|명암 대비|contrast)$/,
  outfit: /^(?:의상|옷|복장|outfit|clothes|clothing|costume)$/,
  background: /^(?:배경|background)$/,
  lighting: /^(?:조명|lighting)$/,
  framing: /^(?:구도|구성|프레이밍|framing|composition)$/,
};
const subject = text => Object.keys(subjects).find(key=>subjects[key].test(text));
const keep = /^(?:keep|retain|preserve|do not (?:change|adjust|alter)) (?:the )?(?:original |natural )?(.+)$|^(.+?) (?:unchanged|intact|as is)$|^(.+?)(?:은|는|을|를)?\s*(?:그대로(?:\s*두)?|유지(?:해|하)?|보존(?:해|하)?)(?:\s*(?:줘|주세요))?$/;
const change = /^(?:change|replace|adjust|modify) (?:only )?(?:the )?(.+?)(?: only)?$|^(.+?)(?:만|을|를|은|는)?\s*(?:다시\s*)?(?:바꿔|변경해|교체해|수정해)(?:\s*(?:줘|주세요))?$/;

// The shared vocabulary recognizes Korean stems. Only complete instructions
// can be removed from a scene, never a veto or a following object.
function wholeCue(text,cues) {
  return cues.find(({phrase})=>{
    if (!phrase||!text.startsWith(phrase)) return false;
    const tail=text.slice(phrase.length);
    if (phrase.endsWith('낮')) return /^(?:춰|추기)(?:\s*(?:줘|주세요))?$/.test(tail);
    if (phrase.endsWith('높')) return /^(?:여|이기)(?:\s*(?:줘|주세요))?$/.test(tail);
    if (phrase.endsWith('하')) return /^게(?:\s*해)?(?:\s*(?:줘|주세요))?$/.test(tail);
    return /^(?:\s*(?:줘|주세요))?$/.test(tail);
  });
}

export function renderFocus(prompt,cues) {
  const text=requestWords(prompt.replace(/\r?\n/g,', ')).toLowerCase();
  if (!text || /["“”‘’「」『』']/.test(text)) return;
  const changes=[],preserve=[],scene=[];
  let exclusive=false;
  for (const part of text.split(/[.,;!]|(?<=그대로 두|유지하|보존하)고\s+| 그리고 /)) {
    const clause=part.trim();
    if (!clause) continue;
    const fixed=clause.match(keep);
    if (fixed) {
      const name=fixed[1]||fixed[2]||fixed[3];
      const topic=subject(name)||wholeCue(name,cues)?.topic;
      if (!topic) return;
      preserve.push(topic);
      continue;
    }
    // A connector can also extend a negation or a scene description.
    // Accept a list only if every member is itself a complete grade.
    const list=clause.split(/ and |[와과] /).map(item=>wholeCue(item,cues));
    if (list.every(Boolean)) {
      for (const {topic,target,phrase} of list) changes.push({topic,target,wording:receiptKey(phrase)});
    } else {
      const action=clause.match(change);
      const topic=action&&subject(action[1]||action[2]);
      if (!topic) {scene.push(clause);continue;}
      changes.push({topic,wording:receiptKey(clause)});
    }
    if (/\bonly\b|만/.test(clause)) exclusive=true;
  }
  if (!changes.length || (exclusive&&changes.length>1) || changes.length!==new Set(changes.map(c=>c.topic)).size) return;
  const locked=preserve.includes('color')||reservesGrade(scene.join(' '));
  if (changes.some(c=>preserve.includes(c.topic)||locked&&(c.topic==='color'||c.topic.startsWith('photo')))) return;
  return {scene:receiptKey([scene,preserve.sort()]),changes,preserve};
}

const deferred=reason=>({status:'deferred',reason});

// Re-evaluate the current end of the work. A new, unsupported attempt must
// retire the earlier hypothesis even when the earlier pair is still visible.
export function renderImprovement(before,after,comparison,partial) {
  if (partial) return deferred('partial');
  if (!comparison) return deferred('single');
  if (comparison.incomplete) return deferred('incomplete');
  if (comparison.changed.length!==1||comparison.changed[0]!=='prompt') return deferred('settings');
  const a=before.info.focus,b=after.info.focus;
  if (!a||!b) return deferred('unclear');
  if (a.scene!==b.scene) return deferred('context');
  if (a.changes.length!==b.changes.length) return deferred('shift');
  const goals=[];
  for (const {wording,...goal} of b.changes) {
    const prior=a.changes.find(c=>c.topic===goal.topic);
    if (!prior||prior.target!==goal.target) return deferred('shift');
    if (prior.wording!==wording) goals.push(goal);
  }
  if (!goals.length) return deferred('unchanged');
  return {status:'inferred',goals,preserve:b.preserve,from:before.asset,to:after.asset};
}

// A single unbranched series is evidence of repeated editing, not a final
// selection. With branches only the live adoption path can settle the tie.
export function editImprovement(work,tree) {
  if (!work||work.members.length<3) return;
  let end=work.chosen;
  if (!end) {
    const leaves=new Set(work.members);
    for (const id of work.members) leaves.delete(tree.parents.get(id));
    if (leaves.size!==1) return;
    end=leaves.values().next().value;
  }
  const from=tree.parents.get(end);
  const manual=id=>{
    const change=tree.changes.get(id);
    if (change?.adjustments&&!change.correction) return adjustmentGrade(change.adjustments);
  };
  const prior=manual(from),last=manual(end);
  if (!prior||!last) return;
  const goals=Object.entries(last).filter(([key,target])=>target&&prior[key]===target)
    .map(([topic,target])=>({topic,target}));
  if (goals.length) return {status:'inferred',goals,from,to:end};
}
