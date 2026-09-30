import { getLocale } from './i18n.js';

export const musicMaterialChoices = {
  mood:['tender','hopeful','wistful','defiant','calm'], viewpoint:['first','second','third'],
  progression:['scene','journey','resolve','open'], repetition:['none','hook','chorus'], language:['ko','en','mixed'],
};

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

const idea = (id, en, ko, enTheme, enHook, koTheme, koHook) => ({id,en,ko,theme:{en:enTheme,ko:koTheme},keyphrase:{en:enHook,ko:koHook}});

// These are authored starting points, not AI-generated ideas. Each hook belongs
// to its theme so an example shuffle never joins two unrelated stories.
export const musicThemeIdeas = [
  idea('last-train','Courage on the last train','막차에서 찾은 용기','Finding courage on the last train home','One more stop, one more chance','집으로 가는 막차에서 찾은 용기','한 정거장 더, 한 번의 기회 더'),
  idea('seaside-morning','A seaside morning','바닷마을의 아침','A small seaside town waking at sunrise','Let the morning find us','해돋이에 깨어나는 작은 바닷마을','아침이 우리를 찾아오게 해'),
  idea('reunion','A reunion after seasons apart','계절을 건너온 재회','A reunion after many changing seasons','We kept a light for each other','계절이 여러 번 바뀐 뒤의 재회','서로를 위해 불빛을 남겨뒀어'),
  idea('begin-again','Leaving to begin again','다시 시작하는 길','Leaving a familiar street to begin again','Take the long way into tomorrow','익숙한 거리를 떠나 다시 시작하는 날','먼 길을 돌아 내일로 가자'),
  idea('everyday-home','Home in small moments','일상 속 작은 안식처','Little everyday moments that become a home','Here is where we belong','집 같은 안식처가 되는 일상의 작은 순간들','우리가 머물 곳은 여기야'),
  idea('younger-self','A letter to your younger self','어린 나에게 보내는 편지','A letter to a younger version of yourself','You have more time than you know','어린 시절의 나에게 보내는 편지','생각보다 시간은 넉넉해'),
  idea('rain-goodbye','One umbrella and a goodbye','우산 아래 마지막 인사','Two people sharing an umbrella for the last time','The rain will carry what we cannot say','마지막으로 한 우산을 나눠 쓰며 건네는 이별','못다 한 말은 비가 데려가겠지'),
  idea('first-crush','A first crush at the bus stop','정류장의 첫 설렘','A first crush that turns an ordinary bus stop into a special place','I keep missing buses just to see you','평범한 버스 정류장을 특별하게 만드는 첫 설렘','너를 보려고 버스를 또 놓쳤어'),
  idea('old-friends','Old friends around a kitchen table','식탁에 다시 모인 친구들','Old friends laughing around a kitchen table after years apart','Some things never need an introduction','오랜만에 식탁에 모여 어제처럼 웃는 친구들','우리 사이엔 처음 인사가 필요 없어'),
  idea('night-drive','A night drive without a destination','목적지 없는 밤 드라이브','A night drive with open windows and no destination','Tonight the road can choose for us','창문을 열고 목적지 없이 달리는 밤의 드라이브','오늘 밤은 길이 우리를 골라도 돼'),
  idea('small-rebellion','A small everyday rebellion','일상의 작은 반란','Refusing the expectations that have made your days feel too small','I am taking back my own name','나를 좁게 만들던 기대에서 벗어나는 작은 반란','내 이름을 내가 다시 부를래'),
  idea('after-rain','Recovery after a difficult week','힘든 한 주 뒤의 회복','Taking a quiet walk after a difficult week and noticing life returning','Even a tired heart can open','힘든 한 주 뒤 산책하며 다시 살아나는 감각','지친 마음도 다시 열릴 수 있어'),
  idea('old-photo','A story inside an old photograph','낡은 사진 속 이야기','Imagining the life of a stranger in a faded photograph','Who were you before this moment','빛바랜 사진 속 낯선 사람의 삶을 상상하는 이야기','이 순간 이전의 너는 누구였을까'),
  idea('summer-festival','The last dance of summer','여름 축제의 마지막 춤','Dancing with friends at a summer festival as the last song begins','Keep the summer in our footsteps','마지막 곡이 흐르는 여름 축제에서 친구들과 추는 춤','우리 발걸음에 여름을 남겨'),
  idea('empty-room','Moving out of an empty room','텅 빈 방과의 작별','Saying goodbye to an empty room that held an important chapter of life','These walls remember us','소중한 시절을 담았던 텅 빈 방을 떠나는 날','이 벽들은 우리를 기억해'),
  idea('city-stargazer','A stargazer above the city','도시 위의 별 관찰자','A rooftop stargazer searching for a little wonder above the city lights','There is still a sky above us','도시 불빛 위 옥상에서 작은 경이로움을 찾는 별 관찰자','우리 위엔 아직 하늘이 있어'),
  idea('lost-and-found','A lost item and an unexpected meeting','잃어버린 물건이 만든 만남','A lost notebook bringing two strangers into an unexpected friendship','What I lost led me to you','잃어버린 공책 덕분에 뜻밖의 친구를 만나는 이야기','잃어버린 것이 너에게 데려왔어'),
  idea('family-kitchen','A family recipe remembered','부엌에서 기억하는 가족','Cooking an old family recipe and remembering the person who taught it','Love stays in the things we make','오래된 가족 요리를 만들며 가르쳐 준 사람을 기억하는 날','우리가 만드는 것에 사랑이 남아'),
  idea('quiet-ambition','A dream worked on after midnight','자정 뒤에 키우는 꿈','Working on a quiet personal dream after everyone else has gone to sleep','No one sees it growing yet','모두 잠든 뒤 조용히 나만의 꿈을 키우는 밤','아직 아무도 자라는 걸 모르지'),
  idea('winter-letter','An unsent winter letter','보내지 못한 겨울 편지','An unsent letter to someone far away on the first snowy night','Some words travel without a stamp','첫눈 오는 밤 멀리 있는 사람에게 쓰는 보내지 못한 편지','어떤 말은 우표 없이도 닿아'),
  idea('comic-morning','A morning when everything goes wrong','엉망진창 아침의 웃음','Finding humor in a morning when the alarm, coffee and train all go wrong','Maybe the mess is part of the dance','알람도 커피도 기차도 꼬인 아침을 웃어넘기는 이야기','엉망인 순간도 춤의 일부겠지'),
  idea('river-time','Watching time pass by a river','강가에서 바라보는 시간','Returning to a childhood river and noticing how you have changed','The water moves and so do I','어린 시절의 강가에 돌아와 달라진 나를 발견하는 날','물도 흐르고 나도 흘러가'),
  idea('make-believe','A little imaginary adventure','작은 상상 속 모험','Turning an ordinary afternoon into an imaginary adventure with a friend','We can make a world from here','친구와 평범한 오후를 상상 속 모험으로 바꾸는 이야기','여기서 우리 세상을 만들자'),
  idea('long-distance','A long-distance promise','멀리서 건네는 약속','Two people keeping their connection through small long-distance rituals','Same moon, different windows','멀리 떨어진 두 사람이 작은 습관으로 마음을 잇는 이야기','다른 창문에 같은 달이 떠'),
];

const choose = (values, random) => {
  const sample = Number(random());
  return values[Math.min(values.length - 1, Math.max(0, Math.floor((Number.isFinite(sample) ? sample : 0) * values.length)))];
};
const chooseChanged = (values, current, random) => {
  const alternatives = values.filter(value => value !== current);
  return choose(alternatives.length ? alternatives : values,random);
};
const validLocale = locale => locale === 'ko' ? 'ko' : 'en';
const textLocale = (language, locale) => language === 'ko' || language === 'en' ? language : validLocale(locale);
const readLocks = (value, keys) => Object.fromEntries(keys.filter(key => value?.[key] === true).map(key => [key,true]));
const findThemeIdea = current => musicThemeIdeas.find(item => ['en','ko'].some(language => item.theme[language] === current.theme?.trim()));
const findHookIdea = current => musicThemeIdeas.find(item => ['en','ko'].some(language => item.keyphrase[language] === current.keyphrase?.trim()));

export const musicStyleName = style => style[getLocale()] || style.en;
export const randomMusicStyle = (random = Math.random) => choose(musicStyles, random);

export function musicThemeIdeaValues(value, language = 'en', locale = getLocale()) {
  const selected = musicThemeIdeas.find(item => item.id === (typeof value === 'string' ? value : value?.id));
  const key = textLocale(language,locale);
  return selected
    ? {theme:selected.theme[key],keyphrase:selected.keyphrase[key],themeIdea:selected.id}
    : {theme:'',keyphrase:'',themeIdea:''};
}

export function randomMusicMaterials(current = {}, random = Math.random, locale = getLocale()) {
  const locks = readLocks(current.locks,['theme','keyphrase',...Object.keys(musicMaterialChoices)]);
  const language = locks.language ? current.language || '' : musicMaterialChoices.language.includes(current.language) ? current.language : validLocale(locale);
  const next = {...current,locks,language};
  const knownTheme = findThemeIdea(current), knownHook = findHookIdea(current);
  if (!locks.theme && !locks.keyphrase) {
    const previous = knownTheme?.id || knownHook?.id || current.themeIdea;
    const selected = chooseChanged(musicThemeIdeas.map(item => item.id),previous,random);
    Object.assign(next,musicThemeIdeaValues(selected,language,locale));
  } else if (locks.theme && !locks.keyphrase) {
    // A manually locked theme has no trustworthy authored hook. Keep its hook
    // (or leave it blank) until the user writes one or asks the writing AI.
    if (knownTheme) Object.assign(next,{keyphrase:musicThemeIdeaValues(knownTheme,language,locale).keyphrase,themeIdea:knownTheme.id});
    else next.themeIdea = '';
  } else if (locks.keyphrase && !locks.theme) {
    if (knownHook) Object.assign(next,{theme:musicThemeIdeaValues(knownHook,language,locale).theme,themeIdea:knownHook.id});
    else next.themeIdea = '';
  } else next.themeIdea = knownTheme?.id === knownHook?.id ? knownTheme?.id || '' : '';
  for (const [key, choices] of Object.entries(musicMaterialChoices)) {
    if (key !== 'language' && !locks[key]) next[key] = chooseChanged(choices,current[key],random);
  }
  return next;
}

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
