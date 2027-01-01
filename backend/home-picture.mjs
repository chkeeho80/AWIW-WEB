import { requestWords } from './request-words.mjs';

// Corrects the draft where it goes against what the sentence plainly asks. No second model runs here.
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
function choice(text, options) {
  const found = new Set();
  for (const [value, pattern] of Object.entries(options)) {
    for (const match of text.matchAll(new RegExp(pattern, 'gi'))) {
      if (negative.test(text.slice(0, match.index)) || rejected.test(text.slice(match.index + match[0].length))) continue;
      found.add(value);
    }
  }
  if (found.size === 1) return [...found][0];
}

// Home offers three sizes. A ratio can determine orientation, not exact pixels.
// Avoid converting times, dates or counts into a canvas direction.
export function framing(text) {
  const aspect = /(?<!\d)(\d{1,4})\s*(:|x|×|대|by)\s*(\d{1,4})(?!\d)/gi;
  const words = text.replace(aspect, (raw, w, separator, h, index) => {
    if (!+w || !+h) return raw;
    if (separator === ':' && h.length === 2 && +w < 24 && +h < 60) {
      if (!['9:16', '10:16', '16:10'].includes(w + ':' + h) ||
          /오전|오후|\bat\b/i.test(text.slice(Math.max(0, index - 5), index))) return raw;
    }
    return ' ' + (+w === +h ? '정사각형' : +w < +h ? '세로형' : '가로형');
  });
  return choice(words, shapes);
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
const vividColors=/높은\s*채도|채도[를는만]?\s*(?:더\s*)?(?:높|올려|올리)|(?<![가-힣])(?:색(?:감|상)?|컬러)[이을가를은는]?\s*쨍(?:하게|하|한)|쨍한\s*(?:색|컬러|사진|이미지|영상)|고채도|\b(?:(?:high|more|increase(?:d| the)?)[- ]saturation|(?:highly saturated|vivid) colou?rs?)\b/i;
const grades = [
  {
    cases: {
      warmer: [/색온도[를는만]?\s*(?:더\s*)?따뜻하|따뜻한\s*(?:색감|색조|톤|색상)|웜톤|난색(?:계열)?|\bwarm(?:er)?[- ](?:colou?r palette|colou?rs?|tones?|palette|hues?|toned)\b|(?<=\bpalette is )warm\b|(?<=(?:^|[.!?]\s+)(?:the )?(?:overall )?colou?rs are )warm(?=[,.!?]|$)/i, 'warm color palette'],
      cooler: [/색온도[를는만]?\s*(?:더\s*)?차갑게|(?:차가운|차갑게|시원한)\s*(?:색감|색조|톤|색상)|쿨톤|한색(?:계열)?|\b(?:cool(?:er)?|cold)[- ](?:colou?r palette|colou?rs?|tones?|palette|hues?|toned)\b|(?<=\bpalette is )cool\b|(?<=(?:^|[.!?]\s+)(?:the )?(?:overall )?colou?rs are )cool(?=[,.!?]|$)/i, 'cool color palette'],
    },
  },
  {
    cases: {
      strongerContrast: [/(?:강한|높은|뚜렷한)\s*(?:명암\s*)?대비|(?:명암\s*)?대비[를는만]?\s*(?:더\s*)?(?:높|강하|올려|올리)|고대비|\b(?:high|strong|stronger|more|increase(?:d| the)?)[- ]contrast\b/i, 'high contrast'],
      softerContrast: [/(?:약한|낮은|부드러운)\s*(?:명암\s*)?대비|(?:명암\s*)?대비[를는만]?\s*(?:더\s*)?(?:낮|약하|내려|내리|줄여|줄이)|저대비|\b(?:low|soft|softer|less|reduce(?:d| the)?)[- ]contrast\b/i, 'low contrast'],
    },
  },
  {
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

function gradeTargets(idea) {
  const text = unquoted(idea);
  return grades.map(({ cases }) => {
    const patterns = Object.fromEntries(Object.entries(cases).map(([key, [pattern]]) => [key, pattern]));
    return { cases, target: choice(text, patterns), seen: false };
  }).filter(row => row.target);
}

export function checkPictureProposal(idea, proposal, written = true) {
  const text = unquoted(idea);
  const requestedShape = framing(text);
  const shape = requestedShape || proposal.shape || 'square';
  // With no writer the prompt is the original idea, not a draft to rewrite.
  if (!written) return { ...proposal, shape };
  const missing = [];
  const checkWeather = choice(text, { afterRain }) && !activeRain.test(text);
  const targets = gradeTargets(idea);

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
  return { ...proposal, shape, prompt: prompt.length <= 4000 ? prompt : proposal.prompt };
}
