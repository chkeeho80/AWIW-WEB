import { registerMessages, t } from './i18n.js';

// Character's room once the face is chosen: the pictures a video takes of the person are how near one stands (whole body,
// upper body, face) and which side one sees (front, back). The screen draws it: ui/screens/create-character/room.ts.

registerMessages('characterRoom', {
  en: {
    stops: 'How near you stand', face: 'Face', upper: 'Upper body', full: 'Whole body', bare: 'Bare body', front: 'Front', back: 'Back',
    stateWaiting: 'not confirmed yet', stateEmpty: 'no picture yet', stateMaking: 'being taken…',
    voice: 'Voice', voiceNone: 'No voice yet', play: 'Hear the voice', pause: 'Stop',
    scoreHelp: 'alike to the chosen face', scoreHelpBack: 'checked by AI against the front',
  },
  ko: {
    stops: '서 있는 거리', face: '얼굴', upper: '상반신', full: '전신', bare: '맨몸', front: '앞', back: '뒤',
    stateWaiting: '아직 확정 전', stateEmpty: '아직 사진 없음', stateMaking: '찍는 중…',
    voice: '목소리', voiceNone: '아직 목소리가 없어요', play: '목소리 듣기', pause: '멈추기',
    scoreHelp: '기준 얼굴과 닮은 정도', scoreHelpBack: 'AI가 앞모습과 비교',
  },
});
export const rr = (key, values = {}) => t('characterRoom.' + key, values);

// Nearest first, as the list reads; `at` is the distance the stage uses (0 whole body, 1 upper body, 2 face, 3 bare body).
export const ROOM_STOPS = [
  { key: 'face', at: 2, front: 'portrait', back: '' },
  { key: 'upper', at: 1, front: 'front', back: 'back' },
  { key: 'full', at: 0, front: 'fullbody', back: '' },
  { key: 'bare', at: 3, front: 'bodyFront', back: 'bodyBack', optional: true },
];
export const ROOM_ROLES = ROOM_STOPS.flatMap(stop => [stop.front, stop.back]).filter(Boolean);
export function roomPlace(role) {
  for (const stop of ROOM_STOPS) {
    if (stop.front === role) return { at: stop.at, side: 'front', stop };
    if (stop.back === role) return { at: stop.at, side: 'back', stop };
  }
  return { at: 0, side: 'front', stop: ROOM_STOPS[2] };
}
