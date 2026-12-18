import { automaticTopics, requestWords } from './reminique-intent.mjs';
import { vividColors } from './reminique-style.mjs';
import { mentionedTopics } from './reminique-context.mjs';

// Only correct the editable suggestion. Memory has already been scoped to
// this request by workspaceHint. Never read history or run a second model here.
const quoted = /"[^"]*"|“[^”]*”|‘[^’]*’|(?<!\w)'[^']*'(?!\w)|「[^」]*」/g;
const unquoted = text => requestWords(text.replace(quoted, ' '));
const negative = /\b(?:not|no|avoid|without|except|never|exclude|instead of|don't(?: use)?)\s+(?:(?:a|an|the)\s+)?$/i;
const rejected = /^\s*(?:은|는|을|를|이|가|으로|로)?\s*(?:(?:이|추)?지\s*(?:마|말|않)|말고|대신|빼|제외|없이|아니|아닌|싫|금지|피해|(?:게\s*)?하지\s*(?:마|말|않)|안\s*돼)/;

// A cue like "portrait of a woman" or "town square" is not a canvas size.
const frameWords = (ko, en, direction) => new RegExp(
  '(?<![가-힣])(?:' + ko + ')(?:형|로|으로|\\s*(?:구도|비율|방향|화면|그림|사진|이미지|포스터)|(?=$|[ ,.!?와과는은]))' +
  '|\\b(?:' + en + ')[- ](?:format|orientation|framing|composition|layout|aspect|frame|image|picture|poster|canvas)\\b' +
  (direction ? '|\\b' + direction + '(?=$|[.!?,])' : ''), 'i');
const shapes = {
  portrait: frameWords('세로|수직형', 'vertical|portrait', 'vertical'),
  landscape: frameWords('가로|수평형', 'horizontal|landscape', 'horizontal'),
  square: frameWords('정사각형?', 'square'),
};
function choice(text, options, fallback, accept) {
  const found = new Set();
  let mentioned = false;
  for (const [value, pattern] of Object.entries(options)) {
    for (const match of text.matchAll(new RegExp(pattern, 'gi'))) {
      mentioned = true;
      if (negative.test(text.slice(0, match.index)) || rejected.test(text.slice(match.index + match[0].length))) continue;
      found.add(value);
      accept?.(match[0]);
    }
  }
  if (!mentioned) return Object.hasOwn(options, fallback) ? fallback : undefined;
  if (found.size === 1) return [...found][0];
}

// Home offers three sizes. A ratio can determine orientation, not exact pixels.
// Avoid converting times, dates or counts into a canvas direction.
export function framing(text, fallback) {
  const aspect = /(?<!\d)(\d{1,4})\s*(:|x|×|대|by)\s*(\d{1,4})(?!\d)/gi;
  const words = text.replace(aspect, (raw, w, separator, h, index) => {
    if (!+w || !+h) return raw;
    if (separator === ':' && h.length === 2 && +w < 24 && +h < 60) {
      if (!['9:16', '10:16', '16:10'].includes(w + ':' + h) ||
          /오전|오후|\bat\b/i.test(text.slice(Math.max(0, index - 5), index))) return raw;
    }
    return ' ' + (+w === +h ? '정사각형' : +w < +h ? '세로형' : '가로형');
  });
  return choice(words, shapes, fallback);
}

function alignFraming(prompt, shape) {
  const direction = { portrait: 'vertical', landscape: 'horizontal', square: 'square' }[shape];
  const align = word => word.toLowerCase() === shape || word.toLowerCase() === direction ? word : direction;
  return prompt.replace(/\b(?:vertical|horizontal|portrait|landscape|square)(?=[- ](?:format|orientation|framing|composition|layout|aspect ratio|canvas)\b)/gi,
    (word, offset) => negative.test(prompt.slice(0, offset)) ? word : align(word))
    .replace(/\b((?:framing|composition|format|orientation) is )(vertical|horizontal|portrait|landscape|square)\b/gi,
      (_, lead, word) => lead + align(word));
}

// The closed vocabulary keeps original user text and private observations
// out of the added English cues. Local light sources need not match the grade.
const grades = [
  {
    topic: 'photoTemperature',
    cases: {
      warmer: [/색온도[를는만]?\s*(?:더\s*)?따뜻하|따뜻한\s*(?:색감|색조|톤|색상)|웜톤|난색(?:계열)?|\bwarm(?:er)?[- ](?:colou?r palette|colou?rs?|tones?|palette|hues?|toned)\b|(?<=\bpalette is )warm\b|(?<=(?:^|[.!?]\s+)(?:the )?(?:overall )?colou?rs are )warm(?=[,.!?]|$)/i, 'warm color palette'],
      cooler: [/색온도[를는만]?\s*(?:더\s*)?차갑게|(?:차가운|차갑게|시원한)\s*(?:색감|색조|톤|색상)|쿨톤|한색(?:계열)?|\b(?:cool(?:er)?|cold)[- ](?:colou?r palette|colou?rs?|tones?|palette|hues?|toned)\b|(?<=\bpalette is )cool\b|(?<=(?:^|[.!?]\s+)(?:the )?(?:overall )?colou?rs are )cool(?=[,.!?]|$)/i, 'cool color palette'],
    },
  },
  {
    topic: 'photoContrast',
    cases: {
      strongerContrast: [/(?:강한|높은|뚜렷한)\s*(?:명암\s*)?대비|(?:명암\s*)?대비[를는만]?\s*(?:더\s*)?(?:높|강하|올려|올리)|고대비|\b(?:high|strong|stronger|more|increase(?:d| the)?)[- ]contrast\b/i, 'high contrast'],
      softerContrast: [/(?:약한|낮은|부드러운)\s*(?:명암\s*)?대비|(?:명암\s*)?대비[를는만]?\s*(?:더\s*)?(?:낮|약하|내려|내리|줄여|줄이)|저대비|\b(?:low|soft|softer|less|reduce(?:d| the)?)[- ]contrast\b/i, 'low contrast'],
    },
  },
  {
    topic: 'photoSaturation',
    cases: {
      richerColor: [vividColors, 'high saturation'],
      mutedColor: [/낮은\s*채도|채도[를는만]?\s*(?:더\s*)?(?:낮|내려|내리|줄여|줄이)|저채도|\b(?:(?:low|less|reduce(?:d| the)?)[- ]saturation|(?:muted|desaturated) colou?rs?)\b/i, 'low saturation'],
    },
  },
];

const afterRain = /비[가도]?\s*(?:그친|갠|멎은|그치고|온\s*(?:뒤|후))|\b(?:after (?:the )?rain|post[- ]rain|rain (?:has |had )?(?:stopped|ended|let up))\b/i;
const activeRain = /비[가도]?\s*(?:내리|오는|오고|쏟아)|빗속|\b(?:rainy|raining|falling rain|in the rain|rain (?:is )?(?:falling|falls|pouring|pours))\b/i;
function restoreWeather(prompt) {
  const positive = replacement => (match, index, source) => negative.test(source.slice(0, index)) ? match : replacement;
  return prompt.replace(/\brainy\b/gi, positive('post-rain'))
    .replace(/\b(?:in|under) (?:the |a )?(?:light |heavy |pouring )?rain\b/gi, positive('after the rain'))
    .replace(/\b(?:it is (?:still )?raining|rain (?:is )?(?:falling|falls|pouring|pours)(?: gently| softly| heavily| down)?|falling rain)\b/gi, positive('the rain has stopped'));
}

// The same quoted lettering and weather safeguards apply to a single shot.
export function alignShot(text,prompt,shape) {
  const clear=choice(text,{afterRain}) && !activeRain.test(text) &&
    !/다시\s*비|비가\s*다시|\brain(?:s|ing)? again\b/i.test(text);
  let result=prompt.split(new RegExp('('+quoted.source+')','g')).map((part,i)=>{
    if (i%2) return part;
    if (shape) part=alignFraming(part,shape).replace(/\b(vertical|horizontal|portrait|landscape|square)(?=[- ](?:video|clip|shot)\b)/gi,
      (word,index)=>negative.test(part.slice(0,index))?word:{portrait:'vertical',landscape:'horizontal',square:'square'}[shape]);
    if (clear) part=restoreWeather(part)
      .replace(/\bduring (?:the |a )?(?:light |heavy |gentle )?rain\b/gi,'after the rain')
      .replace(/\braindrops falling (?:softly|gently|steadily)\b/gi,'raindrops glistening on wet surfaces');
    return part;
  }).join('');
  if (clear && !afterRain.test(result.replace(quoted,' '))) result='The rain has stopped. '+result;
  return result.length<=4000?result:prompt;
}

function gradeTargets(idea, defaults, collect) {
  // The writer and final check can receive precomputed defaults. Check the
  // original request before using them, never as a veto on explicit choices.
  const text = unquoted(idea);
  const hasGrade = defaults.pickedImagePalette || grades.some(({topic}) => defaults[topic]);
  const open = hasGrade ? automaticTopics(['imageShape'], idea, true) : null;
  const palette = { warmPalette: 'warmer', coolPalette: 'cooler' }[defaults.pickedImagePalette];
  return grades.map(({ topic, cases }) => {
    const patterns = Object.fromEntries(Object.entries(cases).map(([key, [pattern]]) => [key, pattern]));
    const fallback = open?.has(topic) ? defaults[topic] || (topic === 'photoTemperature' && palette) : undefined;
    const target = choice(text, patterns, fallback, collect && (phrase=>collect(topic,phrase)));
    return { topic, cases, target, seen: false };
  }).filter(row => row.target);
}

// Judge only the settings actually submitted, including any last-minute edits.
export function pictureTargets(prompt) {
  return Object.fromEntries(gradeTargets(prompt, {}).map(row => [row.topic, row.target]));
}

// Only retain words matched by the same finite grade vocabulary. A caption,
// veto, conflicting target or multiple phrasings cannot name a single cue.
export function pictureExpressions(prompt) {
  const words=new Map();
  const targets=gradeTargets(prompt,{},(topic,phrase)=>{
    words.set(topic,words.has(topic)?null:phrase.toLowerCase());
  });
  return targets.map(({topic,target})=>({topic,target,phrase:words.get(topic)}));
}

// The same closed choices drive both the short drafting instruction and the
// independent check afterwards. Never send a track record or another draft.
export function pictureTask(task, idea, receipt) {
  const context = {task,text:idea,defaults:{},onDefaults:values=>{ context.defaults = values; }};
  if (!receipt?.focus) return context;
  const text = unquoted(idea);
  if (task === 'home') {
    const mentioned = mentionedTopics(text);
    if (!mentioned.has('imageShape') || mentioned.has('direction') || mentioned.has('tempo')) return context;
  }
  context.writerTopics = () => [
    ...(framing(text,context.defaults.imageShape)?['imageShape']:[]),
    ...gradeTargets(idea,context.defaults).map(row=>row.topic),
  ];
  context.prepareDraft = (brain,system,schema) => {
    const shape = framing(text,context.defaults.imageShape);
    const colors = gradeTargets(idea,context.defaults);
    if (!shape && !colors.length) return;
    const focus = receipt.focus(brain);
    const framingNeeded = shape && focus.has('imageShape');
    const cues = colors.filter(row=>focus.has(row.topic)).map(row=>row.cases[row.target][1]);
    if (!framingNeeded && !cues.length) return;
    const steps = [task === 'home' ? 'Only if kind is image:' : 'For this picture:'];
    if (framingNeeded) {
      steps.push('Include the JSON field "shape": "'+shape+'".');
      // Home normally permits omission. Require the field from a local image
      // writer, without forcing a value or narrowing any other medium.
      if (brain.kind === 'local' && task === 'picture' && !schema.required.includes('shape'))
        schema = {...schema,required:[...schema.required,'shape']};
    }
    if (cues.length) steps.push('Start the English prompt field with exactly "'+cues.join(', ')+'." Then describe the scene.');
    return {system:system+'\n\n'+steps.join(' '),schema};
  };
  return context;
}

export function checkPictureProposal(idea, proposal, defaults = {}, checks, verified) {
  const text = unquoted(idea);
  const requestedShape = framing(text, defaults?.imageShape);
  const shape = requestedShape || proposal.shape || 'square';
  // With no writer the prompt is the original idea, not a draft to rewrite.
  if (!defaults) return { ...proposal, shape };
  const missing = [];
  const checkWeather = choice(text, { afterRain }) && !activeRain.test(text);
  const targets = gradeTargets(idea, defaults);
  // Re-read both texts against the same targets. Applying a replacement is
  // not evidence that it worked, especially with conflicting or long drafts.
  function assess(draft, results) {
    const raw = draft.prompt.replace(quoted, ' ');
    const frame = framing(raw);
    if (requestedShape) results.push({topic:'imageShape',state:
      (frame && frame !== requestedShape) || (draft.shape && draft.shape !== requestedShape)
        ? 'different' : draft.shape ? 'match' : 'missing'});
    const seen = pictureTargets(raw);
    for (const {topic,target,cases} of targets) {
      const mentioned = Object.values(cases).some(([pattern]) => pattern.test(raw));
      results.push({topic,state:seen[topic] ? (seen[topic] === target ? 'match' : 'different') :
        mentioned ? 'uncertain' : 'missing'});
    }
  }
  if (checks) assess(proposal,checks);

  // Leave lettering alone, including words which happen to be style cues.
  let prompt = proposal.prompt.split(new RegExp('(' + quoted.source + ')', 'g')).map((part, i) => {
    if (i % 2) return part;
    if (requestedShape) part = alignFraming(part, requestedShape);
    if (checkWeather) part = restoreWeather(part);
    for (const row of targets) {
      for (const [key, [pattern]] of Object.entries(row.cases)) {
        part = part.replace(new RegExp(pattern, 'gi'), (phrase, offset, source) => {
          if (negative.test(source.slice(0, offset))) return phrase;
          row.seen = true;
          if (key === row.target) return phrase;
          if (/^(?:warm|cool)$/i.test(phrase)) return row.target === 'warmer' ? 'warm' : 'cool';
          return row.cases[row.target][1];
        });
      }
    }
    return part;
  }).join('');
  if (checkWeather && !afterRain.test(prompt.replace(quoted, ' '))) missing.push('the rain has stopped');
  for (const { seen, target, cases } of targets) if (!seen) missing.push(cases[target][1]);
  if (missing.length) {
    const cues = missing.join(', ');
    prompt = cues[0].toUpperCase() + cues.slice(1) + '. ' + prompt;
  }
  // Never truncate the user's scene to fit the renderer's 4,000-character limit.
  const result = { ...proposal, shape, prompt: prompt.length <= 4000 ? prompt : proposal.prompt };
  if (verified) assess(result,verified);
  return result;
}
