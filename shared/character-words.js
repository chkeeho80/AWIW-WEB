import {registerMessages,t,getLocale} from './i18n.js';

registerMessages('characterStage', {
  en: {
    sent: 'Words sent', sentReset: 'Back to suggested',
    factsRuns: 'Runs on', factsAdded: 'Added for every character', factsLast: 'Words sent last time', ready: 'ready', notReady: 'not ready', copySent: 'Copy the words sent', promptOwn: 'Your own words', promptSuggested: 'Suggested words',
    sentenceMore: 'It has {brows} brows over {eyeColor} eyes, a {nose} nose and {lips} lips. Facial hair: {facialHair}. On the skin: {skinDetails}.',
    name: 'Name', stop: 'Stop', size: 'Size', close: 'Close',
    sentence: 'A {age}-year-old {heritage} {gender}, {height} tall with a {bodyType} build. The skin is {skinTone}, the face {faceShape}, the eyes {eyes}, the hair {hairStyle} and {hairColor}. Wearing {outfit}, {style}.',
  },
  ko: {
    sent: '보내는 글', sentReset: '추천 글로',
    factsRuns: '실행하는 곳', factsAdded: '모든 캐릭터에 덧붙일 말', factsLast: '지난번에 보낸 글', ready: '준비됨', notReady: '준비 안 됨', copySent: '보낸 글 복사', promptOwn: '직접 고친 글', promptSuggested: '추천 글',
    sentenceMore: '{facialHair}, {brows}, 눈동자는 {eyeColor}. {nose}, {lips}, {skinDetails}.',
    name: '이름', stop: '멈추기', size: '크기', close: '닫기',
    sentence: '{age} {heritage} {gender}, 키 {height}에 {bodyType} 몸. 피부는 {skinTone}, {faceShape} 얼굴에 {eyes} 눈. {hairStyle}, 머리색은 {hairColor}. {outfit} 차림, {style}.',
  },
});
export const st = (key, values = {}) => t('characterStage.' + key, values);

export const CHARACTER_STAGE_WORDS = ['age', 'heritage', 'gender', 'height', 'bodyType', 'skinTone', 'faceShape', 'eyes', 'hairStyle', 'hairColor', 'outfit', 'style'];
export const CHARACTER_STAGE_MORE_WORDS = ['facialHair', 'brows', 'eyeColor', 'nose', 'lips', 'skinDetails'];
export const NUMBER_WORDS = new Set(['age', 'height']);
export const SIZE_PRESETS = ['1024x1536', '1536x1024', '1024x1024', '768x1152', '576x1024'];
const KEEP_CASE = new Set(['heritage']);
export function describeWord(key,appearance,optionLabel){
  const english=!getLocale().startsWith('ko');
  const label=optionLabel(key,appearance[key]);
  if(english&&key==='age')return String(appearance.age??label).replace(/\D+$/,'');
  return english&&!KEEP_CASE.has(key)?label.toLocaleLowerCase():label;
}
