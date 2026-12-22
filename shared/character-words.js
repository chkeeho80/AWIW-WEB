import {registerMessages,t,getLocale} from './i18n.js';

registerMessages('characterStage', {
  en: {
    kicker: 'Create a character', whoTitle: 'Who are you making?', whoHelp: 'Tap an underlined word to change it — the person on the stage follows.',
    facesKicker: 'The face', facesTitle: 'Whose face is it?', facesHelp: 'Tap a circling face to see it large, then make it this person.',
    making: 'Making faces · {done} of {total}', waiting: 'The faces appear here as they are made',
    sent: 'Words sent', sentTitle: 'Words sent to make the faces', sentReset: 'Back to suggested', sizeOwn: 'Own size',
    factsMade: 'First made with', factsRuns: 'Runs on', factsFace: 'face', factsViews: 'views', factsFiles: 'Files', factsSize: 'Size of {view}', factsWeights: 'LoRA strength', factsAdded: 'Added for every character', factsLast: 'Words sent last time', noLora: 'no LoRA', ready: 'ready', notReady: 'not ready', copySent: 'Copy the words sent', promptOwn: 'Your own words', promptSuggested: 'Suggested words', promptLabel: 'Words {view} is made with',
    sentenceMore: '{facialHair}, {brows}, {eyeColor} eyes. {nose}, {lips}, {skinDetails}.', settingsTitle: 'Settings',
    name: 'Name', namePlaceholder: 'Give your character a name', details: 'More details', settings: 'All settings', fromAssets: 'From Assets',
    makeFaces: 'Make face candidates', moreFaces: 'Make {count} more', made: '{count} made', editLook: 'Change the look', stop: 'Stop',
    plan: '{count} face candidates', wayOne: 'One model', wayMany: 'Each model', size: 'Size', close: 'Close',
    sentence: 'A {age}-year-old {heritage} {gender}, {height} tall with a {bodyType} build. {skinTone} skin, a {faceShape} face, {eyes} eyes. {hairStyle} hair in {hairColor}. Wearing {outfit}, {style}.',
  },
  ko: {
    kicker: '캐릭터 만들기', whoTitle: '누구를 만들까요?', whoHelp: '밑줄 친 말을 눌러 바꾸면 무대의 사람이 따라 바뀌어요',
    facesKicker: '기준 얼굴', facesTitle: '누구의 얼굴일까요?', facesHelp: '돌고 있는 얼굴을 눌러 크게 보고, 이 사람으로 정해요',
    making: '얼굴을 만드는 중 · {done}/{total}', waiting: '얼굴이 만들어지는 대로 여기에 나타나요',
    sent: '보내는 글', sentTitle: '얼굴을 만들 때 보내는 글', sentReset: '추천 글로', sizeOwn: '크기 직접 적기',
    factsMade: '처음 만든 방법', factsRuns: '실행하는 곳', factsFace: '얼굴', factsViews: '시점', factsFiles: '쓰는 파일', factsSize: '{view} 크기', factsWeights: 'LoRA 세기', factsAdded: '모든 캐릭터에 덧붙일 말', factsLast: '지난번에 보낸 글', noLora: 'LoRA 없음', ready: '준비됨', notReady: '준비 안 됨', copySent: '보낸 글 복사', promptOwn: '직접 고친 글', promptSuggested: '추천 글', promptLabel: '{view}을(를) 만들 때 보내는 글',
    sentenceMore: '{facialHair}, {brows}, 눈동자는 {eyeColor}. {nose}, {lips}, {skinDetails}.', settingsTitle: '설정',
    name: '이름', namePlaceholder: '캐릭터에게 이름을 지어 주세요', details: '세부 모습', settings: '모든 설정', fromAssets: '자산에서 고르기',
    makeFaces: '얼굴 후보 만들기', moreFaces: '{count}장 더', made: '{count}장 나옴', editLook: '모습 고치기', stop: '멈추기',
    plan: '얼굴 후보 {count}장', wayOne: '한 모델로', wayMany: '모델마다', size: '크기', close: '닫기',
    sentence: '{age} {heritage} {gender}, 키 {height}에 {bodyType} 몸. 피부는 {skinTone}, {faceShape} 얼굴에 {eyes} 눈. {hairStyle}, 머리색은 {hairColor}. {outfit} 차림, {style}.',
  },
});
export const st = (key, values = {}) => t('characterStage.' + key, values);

export const CHARACTER_STAGE_WORDS = ['age', 'heritage', 'gender', 'height', 'bodyType', 'skinTone', 'faceShape', 'eyes', 'hairStyle', 'hairColor', 'outfit', 'style'];
export const CHARACTER_STAGE_MORE_WORDS = ['facialHair', 'brows', 'eyeColor', 'nose', 'lips', 'skinDetails'];
export const NUMBER_WORDS = new Set(['age', 'height']);
export const SIZE_PRESETS = ['1024x1536', '1536x1024', '1024x1024', '768x1152', '576x1024'];
const KEEP_CASE = new Set(['heritage']);
registerMessages('characterStudioStage', {
  en: {
    modes: 'What is on the stage', modeStudio: 'Views', modeLineup: 'Side by side', modeUse: 'Use',
    more: 'More', firstLook: 'The look it was made from', faceCandidates: 'The face candidates', back: 'Back to the stage',
    group_base: 'View', group_expression: 'Expression · pose', group_body: 'Body · optional',
    scoreHelp: 'alike to the chosen face', scoreHelpBack: 'checked by AI against the front', scoreNone: 'no score yet',
    emptyTitle: 'Not taken yet', emptyHelp: 'This camera has not taken its picture. Take it here, or bring one from your assets.',
    making: 'Taking it now…', compare: 'Next to the chosen face', turnHint: 'Drag sideways to turn the head',
    emptyCount: '{count} empty', emptyNone: 'Every camera has its picture', stageHelp: 'Click a picture on the floor to bring it forward · an empty mark has no picture yet',
    lineHelp: 'One person, one body: every view at one size', useHelp: 'Where they go next, and what they bring',
     archiveHelp: 'What was decided before the face was chosen: it stays as it was.',
  },
  ko: {
    modes: '무대에 보일 것', modeStudio: '시점', modeLineup: '나란히', modeUse: '쓰기',
    more: '더 보기', firstLook: '처음 정한 모습', faceCandidates: '얼굴 후보들', back: '무대로 돌아가기',
    group_base: '기본 시점', group_expression: '표정 · 자세', group_body: '몸 · 선택',
    scoreHelp: '기준 얼굴과 닮은 정도', scoreHelpBack: 'AI가 앞모습과 비교', scoreNone: '아직 점수 없음',
    emptyTitle: '아직 찍지 않은 자리', emptyHelp: '이 카메라는 아직 사진이 없어요. 여기서 찍거나, 자산에서 가져올 수 있어요.',
    making: '지금 찍는 중…', compare: '기준 얼굴과 나란히', turnHint: '좌우로 끌어 고개를 돌려 보세요',
    emptyCount: '빈 자리 {count}곳', emptyNone: '모든 카메라에 사진이 있어요', stageHelp: '바닥의 사진을 누르면 앞으로 나와요 · 빈 표시는 아직 사진이 없는 자리예요',
    lineHelp: '같은 사람, 같은 몸인지 같은 크기로 나란히 봐요', useHelp: '이 캐릭터를 어디에 쓰고, 무엇을 함께 가져갈지',
     archiveHelp: '얼굴을 정하기 전에 정한 것들이에요. 그대로 남아 있어요.',
  },
});
export const ss = (key, values = {}) => t('characterStudioStage.' + key, values);
export function describeWord(key,appearance,optionLabel){
  const english=!getLocale().startsWith('ko');
  const label=optionLabel(key,appearance[key]);
  if(english&&key==='age')return String(appearance.age??label).replace(/\D+$/,'');
  return english&&!KEEP_CASE.has(key)?label.toLocaleLowerCase():label;
}
export const wordChoices = key=>key==='age'?[20,22,25,28,30,35,40,50]:[165,170,175,180,185,190];
