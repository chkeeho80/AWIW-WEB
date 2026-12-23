import { normalizeSearch } from './gallery-search.mjs';
import { ambiguousScene } from './reminique-scene-state.mjs';

export const sceneSimilarityGap=0.04;

// Only concrete props/subjects constrain a visual recommendation. Setting
// cues can promote a search result but never prove that its subject is there.
const subjects = [
  '고양이 cat cats kitten', '강아지 dog dogs puppy', '조류 bird birds', 'horse horses',
  '나비 butterfly butterflies', '토끼 rabbit rabbits', '드래곤 dragon dragons',
  '자동차 승용차 car cars', '버스 bus buses', '자전거 bicycle bicycles', '오토바이 motorcycle motorcycles',
  '역 기차역 station', '케이블카 cablecar', '기차 열차 train trains', '비행기 airplane aircraft', '우산 umbrella umbrellas',
  '꽃 flower flowers', 'guitar guitars', '피아노 piano', '칼 검 sword swords',
  '날개 wings', '책 book books', '시계 clock', '안경 glasses', '모자 hat hats',
];
const settings = [
  '숲 forest woods', '나무 tree trees', '산 mountain mountains', '강 river', '호수 lake',
  '바다 ocean sea', '하늘 sky', '구름 clouds cloud', '물 water', '달 moon', '별 stars',
  '비 rain rainy raining', '눈 snow snowy snowing', '안개 fog foggy mist', '눈밭 snowfield',
  '밤 night nighttime', '아침 morning', '새벽 dawn', '일출 sunrise', '노을 일몰 sunset',
  '거리 street streets', '도시 city cityscape', '네온 네온사인 neon', '창문 창가 window windows',
  '사막 desert', '성 castle', '골목 alley', '건물 building buildings', '공원 park',
  '실내 indoor indoors interior', '야외 outdoor outdoors exterior',
];
const terms = new Map();
for (const group of [...subjects,...settings]) {
  for (const word of group.split(' ')) terms.set(word,group);
}

function words(text) {
  // Preserve compounds before tokenization so a place or vehicle name
  // cannot attest to a different object.
  const tokens=normalizeSearch(text)
    .replace(/\bcable[ -]+cars?\b/g,'cablecar')
    .replace(/\btrain[ -]+(?=station|platform|tracks?|rails?|yard|bridge|tunnel|ticket|route)/g,'')
    .match(/[a-z]+|[가-힣]+/g)??[];
  return new Set(tokens.map(word=>{
    const stem=word.replace(/(?:에서|으로|[은는이가을를의에와과])$/,'');
    return terms.get(word)??terms.get(stem)??word;
  }));
}

const negative=/말고|제외|빼고|없이|없는|없게|아닌|대신|금지|\b(?:no|not|without|never|omit|except|avoid|exclude)\b/i;

export function visualEvidence(text) {
  if (ambiguousScene(text)||negative.test(text)) return;
  const cues=[...words(text)].filter(word=>word.includes(' ')||(/^[a-z]{3,}$/.test(word)&&
    !/^(the|and|with|from|for|this|that|image|photo|picture|scene|show|make|draw|create|into|under|near|over)$/.test(word)));
  if (!cues.length) return;
  const required=cues.filter(word=>subjects.includes(word));
  return prompt=>{
    const present=words(prompt.split(/[,.;\n]/).filter(part=>!negative.test(part)).join(' '));
    const supported=required.every(word=>present.has(word));
    const coverage=cues.filter(word=>present.has(word)).length/cues.length;
    return {supported,bonus:supported?0.08*coverage:0,corroborated:cues.length>=2 && coverage===1};
  };
}
