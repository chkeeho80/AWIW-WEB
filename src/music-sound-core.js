// Pure musical sound/style core; importing it does not read browser storage.
// Descriptive musical ingredients, independent of a checkpoint or named performer.
export const musicStyles = [
  {id:'acoustic',en:'Acoustic pop',ko:'어쿠스틱 팝',text:'Acoustic pop, warm intimate vocals, fingerpicked acoustic guitar, soft piano, gentle percussion, 90 BPM'},
  {id:'ballad',en:'Piano ballad',ko:'피아노 발라드',text:'Piano ballad, expressive lead vocal, delicate piano, warm strings, restrained verses and an expansive chorus, 72 BPM'},
  {id:'indie',en:'Indie pop',ko:'인디 팝',text:'Indie pop, clear conversational vocals, jangly guitars, melodic bass, relaxed live drums, bright memorable chorus, 108 BPM'},
  {id:'synth',en:'Synth pop',ko:'신스 팝',text:'Synth pop, smooth lead vocals, warm analog synths, pulsing bass, crisp electronic drums, shimmering chorus, 116 BPM'},
  {id:'rnb',en:'Soul / R&B',ko:'소울 / R&B',text:'Contemporary soul and R&B, soulful lead vocals, warm electric piano, deep bass, laid-back pocket drums, subtle harmonies, 82 BPM'},
  {id:'rock',en:'Pop rock',ko:'팝 록',text:'Pop rock, energetic lead vocal, driving electric guitars, punchy bass and live drums, anthemic chorus, 128 BPM'},
  {id:'folk',en:'Folk story',ko:'포크 스토리',text:'Folk, intimate storytelling vocals, acoustic guitar, light mandolin, brushed percussion, organic room sound, 84 BPM'},
  {id:'jazz',en:'Jazz lounge',ko:'재즈 라운지',text:'Vocal jazz, warm relaxed lead voice, acoustic piano, upright bass, brushed drums, gentle swing, 96 BPM'},
  {id:'dance',en:'Dance pop',ko:'댄스 팝',text:'Dance pop, confident melodic vocals, four-on-the-floor kick, bright synth hooks, deep rhythmic bass, soaring chorus, 124 BPM'},
  {id:'hiphop',en:'Melodic hip-hop',ko:'멜로딕 힙합',text:'Melodic hip-hop, rhythmic verses and sung hooks, mellow keys, rounded sub bass, crisp syncopated drums, 92 BPM'},
  {id:'dream',en:'Dream pop',ko:'드림 팝',text:'Dream pop, airy gentle vocals, spacious reverb guitars, soft synth pads, unhurried drums, hazy atmosphere, 88 BPM'},
  {id:'country',en:'Country folk',ko:'컨트리 포크',text:'Country folk, warm storytelling vocals, acoustic guitar, subtle pedal steel, steady brushed drums, singable chorus, 100 BPM'},
];

const choose = (values, random) => {
  const sample = Number(random());
  return values[Math.min(values.length - 1, Math.max(0, Math.floor((Number.isFinite(sample) ? sample : 0) * values.length)))];
};
const chooseChanged = (values, current, random) => {
  const alternatives = values.filter(value => value !== current);
  return choose(alternatives.length ? alternatives : values,random);
};
const readLocks = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] === true).map(key => [key,true]));

export const musicSoundChoices = {
  vocalist:['preset','female','male','duet','mixedDuet'],
  vocals:['preset','warm','clear','airy','powerful','soulful','rhythmic'],
  instruments:['preset','acoustic','piano','electric','synth','keys','jazz','beats','ambient','strings'],
  tempo:['preset','slow','relaxed','medium','fast'],
};
export const MUSIC_SOUND_VERSION = 2;
export const musicSoundDefaults = {version:MUSIC_SOUND_VERSION,preset:'custom',vocalist:'preset',vocals:'preset',instruments:'preset',tempo:'preset',customStyle:'',locks:{}};

const soundText = {
  vocalist:{female:'female lead vocals',male:'male lead vocals',duet:'a duet with two contrasting voices',mixedDuet:'a male and female vocal duet'},
  vocals:{warm:'warm intimate lead vocals',clear:'clear conversational lead vocals',airy:'airy gentle lead vocals',powerful:'powerful expressive lead vocals',soulful:'soulful expressive lead vocals',rhythmic:'rhythmic verses and melodic sung hooks'},
  timbre:{warm:'warm intimate vocal tone',clear:'clear conversational vocal tone',airy:'airy gentle vocal tone',powerful:'powerful expressive vocal tone',soulful:'soulful expressive vocal tone',rhythmic:'rhythmic vocal phrasing and melodic sung hooks'},
  instruments:{acoustic:'fingerpicked acoustic guitar, soft piano and gentle percussion',piano:'acoustic piano with understated bass and soft drums',electric:'electric guitars, punchy bass and live drums',synth:'warm analog synths, pulsing bass and electronic drums',keys:'warm electric piano, deep bass and laid-back drums',jazz:'acoustic piano, upright bass and brushed drums',beats:'mellow keys, rounded sub bass and crisp syncopated drums',ambient:'spacious reverb guitars, soft synth pads and unhurried percussion',strings:'warm strings, delicate piano and gentle percussion'},
  tempo:{slow:72,relaxed:90,medium:108,fast:128},
};

// Keep category segments separate: choosing a different voice, instrument
// arrangement or tempo replaces that category instead of appending conflicts.
const styleParts = {
  acoustic:{genre:'Acoustic pop',vocals:'warm intimate vocals',instruments:'fingerpicked acoustic guitar, soft piano, gentle percussion',feel:'',bpm:90,voices:['preset','warm','clear','female','male'],arrangements:['preset','acoustic','piano'],tempos:['preset','slow','relaxed']},
  ballad:{genre:'Piano ballad',vocals:'expressive lead vocal',instruments:'delicate piano, warm strings',feel:'restrained verses and an expansive chorus',bpm:72,voices:['preset','warm','powerful','female','male','duet'],arrangements:['preset','piano','strings'],tempos:['preset','slow','relaxed']},
  indie:{genre:'Indie pop',vocals:'clear conversational vocals',instruments:'jangly guitars, melodic bass, relaxed live drums',feel:'bright memorable chorus',bpm:108,voices:['preset','clear','airy','female','male'],arrangements:['preset','acoustic','electric'],tempos:['preset','relaxed','medium']},
  synth:{genre:'Synth pop',vocals:'smooth lead vocals',instruments:'warm analog synths, pulsing bass, crisp electronic drums',feel:'shimmering chorus',bpm:116,voices:['preset','clear','airy','female','male'],arrangements:['preset','synth','ambient'],tempos:['preset','medium','fast']},
  rnb:{genre:'Contemporary soul and R&B',vocals:'soulful lead vocals',instruments:'warm electric piano, deep bass, laid-back pocket drums',feel:'subtle harmonies',bpm:82,voices:['preset','soulful','warm','female','male','duet'],arrangements:['preset','keys','piano'],tempos:['preset','slow','relaxed']},
  rock:{genre:'Pop rock',vocals:'energetic lead vocal',instruments:'driving electric guitars, punchy bass and live drums',feel:'anthemic chorus',bpm:128,voices:['preset','powerful','clear','female','male'],arrangements:['preset','electric'],tempos:['preset','medium','fast']},
  folk:{genre:'Folk',vocals:'intimate storytelling vocals',instruments:'acoustic guitar, light mandolin, brushed percussion',feel:'organic room sound',bpm:84,voices:['preset','warm','clear','female','male','duet'],arrangements:['preset','acoustic','strings'],tempos:['preset','slow','relaxed']},
  jazz:{genre:'Vocal jazz',vocals:'warm relaxed lead voice',instruments:'acoustic piano, upright bass, brushed drums',feel:'gentle swing',bpm:96,voices:['preset','warm','soulful','female','male'],arrangements:['preset','jazz','piano'],tempos:['preset','relaxed','medium']},
  dance:{genre:'Dance pop',vocals:'confident melodic vocals',instruments:'four-on-the-floor kick, bright synth hooks, deep rhythmic bass',feel:'soaring chorus',bpm:124,voices:['preset','powerful','clear','female','male'],arrangements:['preset','synth','beats'],tempos:['preset','fast']},
  hiphop:{genre:'Melodic hip-hop',vocals:'rhythmic verses and sung hooks',instruments:'mellow keys, rounded sub bass, crisp syncopated drums',feel:'',bpm:92,voices:['preset','rhythmic','soulful','female','male'],arrangements:['preset','beats','keys'],tempos:['preset','relaxed','medium']},
  dream:{genre:'Dream pop',vocals:'airy gentle vocals',instruments:'spacious reverb guitars, soft synth pads, unhurried drums',feel:'hazy atmosphere',bpm:88,voices:['preset','airy','warm','female','male'],arrangements:['preset','ambient','synth'],tempos:['preset','slow','relaxed']},
  country:{genre:'Country folk',vocals:'warm storytelling vocals',instruments:'acoustic guitar, subtle pedal steel, steady brushed drums',feel:'singable chorus',bpm:100,voices:['preset','warm','clear','female','male','duet'],arrangements:['preset','acoustic','strings'],tempos:['preset','relaxed','medium']},
};

export function restoreMusicSound(value, currentStyle = '') {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const currentPreset = musicStyles.find(item => item.text === currentStyle);
  const preset = source.preset === 'custom' || musicStyles.some(item => item.id === source.preset) ? source.preset : currentPreset?.id || 'custom';
  const result = {...musicSoundDefaults,preset,customStyle:typeof source.customStyle === 'string' ? source.customStyle : typeof currentStyle === 'string' ? currentStyle : '',locks:readLocks(source.locks,['preset','vocalist','vocals','instruments','tempo','customStyle'])};
  for (const [key,choices] of Object.entries(musicSoundChoices)) if (choices.includes(source[key])) result[key] = source[key];
  const legacy = source.version !== MUSIC_SOUND_VERSION && !Object.hasOwn(source,'vocalist');
  if (legacy && ['female','male','duet'].includes(source.vocals)) {
    result.vocalist = source.vocals;
    if (result.locks.vocals) result.locks.vocalist = true;
    delete result.locks.vocals;
  }
  // Old custom mode did not apply its guided voice controls. Restoring it must
  // retain the actual prose, rather than suddenly activate dormant choices.
  if (legacy && preset === 'custom') {
    result.vocalist = result.vocals = 'preset';
    delete result.locks.vocalist; delete result.locks.vocals;
  }
  return result;
}

const voiceAttributes = 'warm|intimate|clear|conversational|airy|gentle|powerful|expressive|soulful|rhythmic|breathy|smooth|relaxed|energetic|confident|melodic|storytelling|soft|whispered|raspy|husky|hoarse|smoky|bright|dark|gritty';
const vocalNoun = '(?:vocal tone|vocal timbre|vocals?|voices?|singers?|singing)';
const vocalLead = `(?:(?:${voiceAttributes}|lead|backing|sung)\\s+){0,6}`;

function replaceVoiceDirections(prose, sound, voiceContext = false) {
  const identity = sound.vocalist !== 'preset', timbre = sound.vocals !== 'preset';
  if (!identity && !timbre) return prose;
  const noun = voiceContext ? `(?:${vocalNoun}|tone|timbre)` : vocalNoun;
  const protectedProse = [];
  let marker = '__MUSIC_VOICE_PROSE_';
  while (prose.includes(marker)) marker += '_';
  const protect = value => `${marker}${protectedProse.push(value) - 1}__`;
  // Sampled voices are arrangement ingredients, not the lead singer. Keep
  // these clauses and compatible negative instructions exactly as written.
  let next = prose.replace(new RegExp(`\\b(?:(?:no|without|avoid|not)\\s+)?(?:(?:male|female)(?:\\s*(?:and|&|\\/)\\s*(?:male|female))?\\s+)?${vocalLead}vocals?(?:\\s*\\/\\s*(?:male|female)\\s+vocals?)?\\s+(?:samples?|chops|pads)\\b`,'gi'),protect);
  const negative = new RegExp(`\\b(?:no|without|avoid|not)\\s+(?:(?:male|female|solo|duet)\\s+)?${vocalLead}${noun}\\b`,'gi');
  next = next.replace(negative, clause => {
    const blockedIdentity = identity && ((sound.vocalist === 'female' || sound.vocalist === 'mixedDuet') && /\bfemale\b/i.test(clause) || (sound.vocalist === 'male' || sound.vocalist === 'mixedDuet') && /\bmale\b/i.test(clause) || ['duet','mixedDuet'].includes(sound.vocalist) && /\bduet\b/i.test(clause));
    const blockedTimbre = timbre && new RegExp(`\\b${sound.vocals}\\b`,'i').test(clause);
    const blockedVocals = /^(?:no|without|avoid|not)\s+(?:lead\s+)?(?:vocals?|voices?|singers?|singing)$/i.test(clause);
    return blockedIdentity || blockedTimbre || blockedVocals ? '' : protect(clause);
  });
  if (identity) {
    next = next
      .replace(/\ba duet with two contrasting voices(?: and gentle vocal harmonies)?\b/gi,'vocals')
      .replace(/\b(?:a )?male and female vocal duet\b|\b(?:a )?(?:male\s*\/\s*female|female\s*\/\s*male) duet\b/gi,'vocals')
      .replace(/\btwo contrasting voices\b/gi,'vocals')
      .replace(/\b(?:a )?(?:vocal duet|duet vocals?|duet singing)\b/gi,'vocals')
      .replace(new RegExp(`\\b(?:male|female)(?:\\s*(?:and|&|\\/)\\s*(?:male|female))?\\s+(?=${vocalLead}${noun}\\b)`,'gi'),'')
      .replace(/(?:남녀|혼성)\s*듀엣|(?:남성|여성|남자|여자)\s*(?=(?:(?:리드|메인)\s*)?(?:보컬|목소리|가수))/g,'');
    if (['duet','mixedDuet'].includes(sound.vocalist)) next = next.replace(new RegExp(`\\bsolo\\s+(?=${vocalLead}${noun}\\b)`,'gi'),'');
  }
  if (timbre) {
    next = next
      .replace(/\brhythmic verses and (?:melodic )?sung hooks\b|\brhythmic vocal phrasing and melodic sung hooks\b/gi,'vocals')
      .replace(new RegExp(`\\b(?:${voiceAttributes})(?:\\s+(?:${voiceAttributes})){0,5}\\s+(?=(?:(?:male|female)\\s+)?(?:(?:lead|backing|sung)\\s+)?${noun}\\b)`,'gi'),'');
  }
  next = next.replace(new RegExp(`${marker}(\\d+)__`,'g'),(_,index) => protectedProse[Number(index)]);
  return next.replace(/^\s*[,;]\s*/,'').replace(/,\s*,/g,',').replace(/;\s*;/g,';');
}

function customVoiceStyle(sound) {
  const original = sound.customStyle;
  if (!original.trim() || sound.vocalist === 'preset' && sound.vocals === 'preset') return original;
  const managed = original.match(/(?:\r?\n)?Vocal direction:\s*([^\r\n]*)$/i);
  let prose = managed ? original.slice(0,managed.index).trimEnd() : original;
  if (managed) {
    // Preserve the unselected half of an existing voice direction, including
    // AI-written timbres, when replacing only singer type or only vocal tone.
    const leftovers = managed[1].trim().replace(/\.$/,'').split(';').map(part => replaceVoiceDirections(part.trim(),sound,true).trim())
      .filter(part => part && !/^(?:a )?(?:(?:lead|backing)\s+)?(?:vocals?|voices?|singers?|vocal tone|vocal timbre|timbre|tone)$/i.test(part));
    for (const part of leftovers) if (!prose.includes(part)) prose += `${prose ? ', ' : ''}${part}`;
  }
  prose = replaceVoiceDirections(prose,sound).trimEnd();
  const direction = [soundText.vocalist[sound.vocalist],soundText.timbre[sound.vocals]].filter(Boolean).join('; ');
  return `${prose}\nVocal direction: ${direction}.`;
}

function presetVoiceStyle(sound, original) {
  const voice = soundText.vocals[sound.vocals] || original;
  if (sound.vocalist === 'preset') return voice;
  if (['female','male'].includes(sound.vocalist)) return /\b(?:vocals?|voices?)\b/i.test(voice) ? `${sound.vocalist} ${voice}` : `${soundText.vocalist[sound.vocalist]} with ${voice}`;
  return `${soundText.vocalist[sound.vocalist]} with ${voice.replace(/lead vocals?/gi,'vocals')}`;
}

export function buildMusicStyle(value = {}) {
  const sound = restoreMusicSound(value);
  if (sound.preset === 'custom') return customVoiceStyle(sound);
  const preset = musicStyles.find(item => item.id === sound.preset);
  if (Object.keys(musicSoundChoices).every(key => sound[key] === 'preset')) return preset.text;
  const parts = styleParts[sound.preset];
  return [parts.genre,presetVoiceStyle(sound,parts.vocals),soundText.instruments[sound.instruments] || parts.instruments,parts.feel,`${soundText.tempo[sound.tempo] || parts.bpm} BPM`].filter(Boolean).join(', ');
}

export function mergeMusicSoundStyle(previousSound, incomingStyle = '') {
  const previous = restoreMusicSound(previousSound), style = typeof incomingStyle === 'string' ? incomingStyle : '';
  const sound = restoreMusicSound(undefined,style);
  for (const key of ['vocalist','vocals']) if (previous.locks[key]) {
    sound[key] = previous[key]; sound.locks[key] = true;
  }
  return {sound,style:buildMusicStyle(sound)};
}

export function randomMusicSound(current = {}, random = Math.random) {
  const next = restoreMusicSound(current), {locks} = next;
  if (!locks.preset) next.preset = chooseChanged(musicStyles.map(item => item.id),next.preset,random);
  const parts = styleParts[next.preset];
  if (!parts) return next; // A locked custom style remains exactly editable.
  for (const [key,choices] of [['vocalist',musicSoundChoices.vocalist],['vocals',parts.voices.filter(choice => musicSoundChoices.vocals.includes(choice))],['instruments',parts.arrangements],['tempo',parts.tempos]]) {
    if (!locks[key]) next[key] = chooseChanged(choices,next[key],random);
  }
  return next;
}
