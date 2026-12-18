import { musicStyles } from './music-sound-core.js';
export { musicStyles, musicSoundChoices, MUSIC_SOUND_VERSION, musicSoundDefaults, restoreMusicSound, buildMusicStyle, mergeMusicSoundStyle, randomMusicSound } from './music-sound-core.js';
import { getLocale } from '../shared/i18n.js';

export const musicMaterialChoices = {
  mood:['tender','hopeful','wistful','defiant','calm'], viewpoint:['first','second','third'],
  progression:['scene','journey','resolve','open'], repetition:['none','hook','chorus'], language:['ko','en','mixed'],
};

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
