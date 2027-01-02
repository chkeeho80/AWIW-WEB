import { registerMessages, t } from '../../../shared/i18n.js';

registerMessages('civitaiRemix', {
  en: {
    word: 'Remix', about: 'AI picks materials from Featured and your collections and makes a new picture',
    subject: 'Subject', composition: 'Composition', light: 'Light', colour: 'Colour', mood: 'Mood', treatment: 'Treatment',
    spreading: 'Spreading out the materials', drawn: 'Forty drawn from {count} pictures', choosing: 'Choosing what to remix', reading: 'AI is reading the forty on the table',
    drawing: 'Drawing', checking: 'AI is looking at what was drawn', redrawing: 'Something of the idea is missing, so it is drawn once more',
    hands: 'Drawn with these LoRAs', stop: 'Stop', again: 'Remix again', first: 'Back to the start', past: 'Past remixes', toPast: 'Back to past remixes', soFar: '{count} remixes so far', soFarOne: 'One remix so far', source: 'See it on Civitai', open: 'Open the picture in the library',
    'no-ai': 'It needs an AI that is signed in on this PC.', 'no-ai-go': 'Connect an AI', 'no-engine': 'ComfyUI, which draws the picture, is not set up yet.', 'no-engine-go': 'Set up ComfyUI',
    'engine-off': 'ComfyUI, which draws the picture, is off.', 'engine-off-go': 'Turn on ComfyUI', 'engine-starting': 'ComfyUI is starting. Try again in a moment.',
    'no-model': 'It needs an image model: Krea 2, Z-Image Turbo or MOSS-Image.', 'no-model-go': 'Open Model Hub', 'no-materials': 'There are not enough pictures yet. Add a collection in Curate.', 'no-materials-go': 'Open Curate',
    'no-ai-answered': 'None of the connected AIs could answer. Try again later.',
    failed: 'The remix could not be made: {message}',
  },
  ko: {
    word: '리믹스', about: '피쳐드와 컬렉션에서 AI가 재료를 골라 새 그림을 만들어요',
    subject: '소재', composition: '구도', light: '빛', colour: '색', mood: '분위기', treatment: '표현',
    spreading: '재료를 펼치는 중', drawn: '{count}장에서 마흔 장을 뽑았어요', choosing: '리믹스할 후보를 고르는 중', reading: '펼친 마흔 장을 AI가 읽고 있어요',
    drawing: '그리는 중', checking: '그린 그림을 AI가 다시 보고 있어요', redrawing: '아이디어에서 빠진 게 있어서 한 번 더 그려요',
    hands: '함께 쓰는 LoRA', stop: '멈추기', again: '다시 리믹스', first: '처음 화면으로', past: '지난 리믹스', toPast: '지난 리믹스로', soFar: '지금까지 만든 리믹스 {count}장', soFarOne: '지금까지 만든 리믹스 한 장', source: 'Civitai에서 보기', open: '라이브러리에서 그림 열기',
    'no-ai': '이 PC에 로그인된 AI가 있어야 해요.', 'no-ai-go': 'AI 연결하기', 'no-engine': '그림을 그릴 ComfyUI가 아직 준비되지 않았어요.', 'no-engine-go': 'ComfyUI 준비하기',
    'engine-off': '그림을 그릴 ComfyUI가 꺼져 있어요.', 'engine-off-go': 'ComfyUI 켜러 가기', 'engine-starting': 'ComfyUI가 켜지는 중이에요. 잠시 뒤에 다시 눌러 주세요.',
    'no-model': '그림 모델이 있어야 해요: Krea 2, Z-Image Turbo, MOSS-Image 중 하나.', 'no-model-go': '모델 허브 열기', 'no-materials': '재료로 쓸 그림이 아직 모자라요. 큐레이션에서 컬렉션을 더해 주세요.', 'no-materials-go': '큐레이션 열기',
    'no-ai-answered': '연결된 AI가 모두 답하지 못했어요. 잠시 뒤에 다시 눌러 주세요.',
    failed: '리믹스를 만들지 못했어요: {message}',
  },
});
export const say = (key: string, values?: Record<string, string | number>) => t('civitaiRemix.' + key, values) as string;
