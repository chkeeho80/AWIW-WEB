import { registerMessages } from '../i18n.js';

registerMessages('directorCanvasChat', {
  en: {
    title: 'Canvas AI', provider: 'AI', system: 'Canvas AI',
    scope: 'Ask your subscribed AI to work on this canvas: it puts cards down, wires them and makes them through the shared AWIW tools, and you see it happen. This canvas has its own saved conversation and queue. Existing permissions and approvals still apply.',
    noConnection: 'Choose a signed-in AI for this canvas.', loading: 'Loading this canvas’s conversation…',
    empty: 'Say what you want on the canvas, or pick cards and say what to change.',
    prompt: 'Talk about this canvas', placeholder: 'What should be made or changed on this canvas?',
    wholeFilm: 'This canvas', clearTarget: 'Talk about the whole canvas',
    queuedNotice: 'Your message was saved to this canvas’s queue.', deleted: 'This canvas is not available.',
    show: 'Open the canvas AI chat', hide: 'Hide the canvas AI chat', unavailable: 'Open a canvas before connecting your AI.',
  },
  ko: {
    title: '캔버스 AI', provider: 'AI', system: '캔버스 AI',
    scope: '구독 중인 AI에게 이 캔버스 작업을 맡기세요. AI가 공용 AWIW 도구로 카드를 놓고, 잇고, 만들며, 그 과정이 화면에 그대로 보입니다. 이 캔버스에는 따로 저장되는 대화와 대기열이 있습니다. 기존 권한과 승인은 그대로 적용됩니다.',
    noConnection: '이 캔버스에 쓸 로그인된 AI를 골라 주세요.', loading: '이 캔버스의 대화를 불러오는 중…',
    empty: '캔버스에 무엇을 만들지 말하거나, 카드를 고르고 어떻게 바꿀지 말해 주세요.',
    prompt: '이 캔버스에 대해 말하기', placeholder: '이 캔버스에 무엇을 만들거나 바꿀까요?',
    wholeFilm: '이 캔버스', clearTarget: '캔버스 전체에 대해 말하기',
    queuedNotice: '메시지를 이 캔버스의 대기열에 저장했습니다.', deleted: '이 캔버스를 쓸 수 없습니다.',
    show: '캔버스 AI 채팅 열기', hide: '캔버스 AI 채팅 숨기기', unavailable: 'AI를 연결하려면 먼저 캔버스를 열어 주세요.',
  },
});
