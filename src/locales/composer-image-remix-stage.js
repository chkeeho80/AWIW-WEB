import { registerMessages } from '../i18n.js';

registerMessages('imageRemixStage', {
  en: {
    enter: 'Remix', back: 'Back to the picture', subject: 'Subject', composition: 'Framing', style: 'Style', background: 'Place', lighting: 'Light', color: 'Color', mood: 'Mood',
    keep: 'Kept', change: 'Changed', notSeen: 'Nothing read for this line',
    readingTitle: 'Reading the picture…', readingHelp: 'The AI on this PC looks at the picture and writes down what it sees.',
    readTitle: 'This is how the picture is built', readHelp: 'Press the lines to change. The rest stays as written.',
    idea: 'Direction', ideaPlaceholder: 'Which way? Leave empty to let it choose', make: 'Make three',
    keepNote: 'A kept line keeps its description, not the very same pixels: the new pictures are drawn again from the words.',
    makingTitle: 'Making three', madeTitle: 'Three ways it changed', thinking: 'Writing the sentence…', thinkingPaid: 'Thinking of a way…', making: 'Making…', openThis: 'Open this picture →',
    more: 'Three more →', reread: 'Choose the lines again',
    avoidLocal: 'Chosen from the app\'s materials; the {n} already used in this work are left out.', avoidPaid: 'What was already made in this work is not repeated.',
    whoLocal: 'Read by the AI on this PC. What changes is chosen from the app\'s materials.', whoPaid: 'Read by the AI on this PC. {name} writes what changes.',
    needReader: 'The AI that reads pictures is not ready on this PC. Prepare it in Create › Prompt (Prompt AI).', needWriter: 'The AI that writes prompts is not ready on this PC. Prepare it in Create › Prompt (Prompt AI).',
    toLocal: 'Choose from materials instead', toPaid: 'Let {name} write it',
    pictureGone: 'This picture file can no longer be read.', failed: 'The remix could not be finished.', canceled: 'The remix was stopped.',
  },
  ko: {
    enter: '리믹스', back: '그림으로 돌아가기', subject: '피사체', composition: '구도', style: '스타일', background: '배경', lighting: '조명', color: '색', mood: '분위기',
    keep: '그대로', change: '바꿈', notSeen: '이 줄은 읽은 것이 없습니다',
    readingTitle: '그림을 읽는 중…', readingHelp: '이 PC의 AI가 그림을 보고 본 것을 적습니다.',
    readTitle: '이 그림은 이렇게 되어 있어요', readHelp: '바꿀 줄을 누르세요. 나머지는 적힌 그대로 둡니다.',
    idea: '방향', ideaPlaceholder: '어느 쪽으로 바꿀까요? 비워 두면 알아서 고릅니다', make: '세 장 만들기',
    keepNote: '"그대로"는 같은 묘사를 지킨다는 뜻입니다. 새 그림은 글에서 다시 그리므로 똑같은 사람·자리가 되지는 않습니다.',
    makingTitle: '세 장을 만드는 중', madeTitle: '세 장으로 바꿔 봤어요', thinking: '문장을 쓰는 중…', thinkingPaid: '바꿀 길을 생각하는 중…', making: '만드는 중…', openThis: '이 그림 열기 →',
    more: '다른 세 장 →', reread: '바꿀 줄 다시 고르기',
    avoidLocal: '앱의 재료에서 고릅니다. 이 작업에서 이미 쓴 {n}개는 뺍니다.', avoidPaid: '이 작업에서 이미 만든 것은 다시 내지 않습니다.',
    whoLocal: '이 PC의 AI가 그림을 읽습니다. 바꿀 것은 앱의 재료에서 고릅니다.', whoPaid: '이 PC의 AI가 그림을 읽고, 바꿀 것은 {name}가 씁니다.',
    needReader: '그림을 읽는 AI가 이 PC에 준비되어 있지 않습니다. 만들기 › 프롬프트(프롬프트 AI)에서 준비하세요.', needWriter: '문장을 쓰는 AI가 이 PC에 준비되어 있지 않습니다. 만들기 › 프롬프트(프롬프트 AI)에서 준비하세요.',
    toLocal: '재료에서 고르기로', toPaid: '{name}에게 맡기기',
    pictureGone: '이 그림 파일을 더 읽을 수 없습니다.', failed: '리믹스를 끝내지 못했습니다.', canceled: '리믹스를 멈췄습니다.',
  },
});
