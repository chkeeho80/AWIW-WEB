import { registerMessages } from '../../shared/i18n.js';

registerMessages('composerVideoAI', {
  en: { close:'Close AI assistant', referenceVideo:'References · {count} images', endingFrame:'Ending frame', title: 'Video AI assistant', textVideo: 'Text to video', noImage: 'No starting image', duration: '{seconds} s', audioOn: 'Audio on', audioOff: 'Silent video', planning: 'Working…', recovery: 'Previously started motion request', recovering: 'Resuming previous request…' },
  ko: { close:'AI 도우미 닫기', referenceVideo:'참조 이미지 {count}개', endingFrame:'마지막 프레임', title: '영상 AI 도우미', textVideo: '텍스트로 영상', noImage: '시작 이미지 없음', duration: '{seconds}초', audioOn: '오디오 켜짐', audioOff: '무음 영상', planning: '작성 중…', recovery: '이전에 시작한 동작 프롬프트 요청', recovering: '이전 요청 확인 중…' },
});
