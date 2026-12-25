import { registerMessages } from '../i18n.js';

registerMessages('microphone', {
  en: {
    unsupported: 'Microphone recording is unavailable in this browser. Try Chrome at the same localhost address.',
    denied: 'Microphone access was not allowed. Allow it in browser site settings and try again.',
    missing: 'No microphone was found. Connect a microphone and try again.',
    busy: 'The microphone could not be opened. Check the device and other apps using it.',
    empty: 'The recording was too short or empty. Record a short sentence and try again.',
    failed: 'Could not prepare the recording. Check the microphone and try again.',
  },
  ko: {
    unsupported: '이 브라우저는 마이크 녹음을 지원하지 않아요. 같은 localhost 주소를 Chrome에서 열어보세요.',
    denied: '마이크 사용이 허용되지 않았어요. 브라우저의 사이트 설정에서 허용한 뒤 다시 눌러주세요.',
    missing: '마이크를 찾지 못했어요. 연결 상태를 확인해주세요.',
    busy: '마이크를 열지 못했어요. 장치나 마이크를 사용 중인 다른 앱을 확인해주세요.',
    empty: '녹음이 너무 짧거나 비어 있어요. 짧은 문장을 말한 뒤 다시 눌러주세요.',
    failed: '녹음을 준비하지 못했어요. 마이크를 확인하고 다시 시도해주세요.',
  },
});
