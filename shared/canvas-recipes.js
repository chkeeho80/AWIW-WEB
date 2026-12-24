// Starting points for a card made by hand on the canvas (the add window's "Make it yourself"), and the one set that lays
// out the combination that came out best: a face close-up, the upper body and the clothes alone (not worn), all wired
// into a video card. The words are what the picture model gets; a part in [square brackets] is the blank to fill in.
// The face and the upper body are made with no clothes on: clothes in a person's picture came out in the video unasked
// (2026-12-15), so what is worn comes only from a clothes card wired in, or from the words of the video.
// The same list is read by the AI tools (awiw_canvas_recipes), so a card the AI puts down from a recipe is the same card.

export const CANVAS_RECIPES = Object.freeze([
  {
    id: 'face', kind: 'image', ratio: '3:4', recipeId: 'krea2-turbo',
    prompt: '[who: age, look, hair] — a front-facing close-up of the face, from the top of the head to just below the chin, the whole hair and both ears in view, a calm neutral expression, bare shoulders with no clothing and no jewelry, plain light grey background, soft even daylight, photo.',
    label: { en: 'Face close-up', ko: '얼굴 클로즈업' }, short: { en: 'A face for this video', ko: '이번 영상용 얼굴' },
    tip: { en: 'A clear front face, with no clothes, to wire into later cards. It is not added to Characters.', ko: '옷 없이 만드는 정면 얼굴이에요. 캐릭터 자산에는 넣지 않아요.' },
  },
  {
    id: 'upper', kind: 'image', ratio: '3:4', recipeId: 'krea2-turbo', from: 'face',
    prompt: 'The same person as the wired face, seen from the front from the top of the head to the waist, shoulders square to the camera, arms relaxed at the sides, a [build: slim, athletic, broad] build, shirtless with bare shoulders and chest, no clothing on the upper body and no jewelry, plain light grey background, soft even daylight, photo.',
    label: { en: 'Upper body', ko: '상반신' }, short: { en: 'Wire a face: same person', ko: '얼굴을 넣으면 같은 사람' },
    tip: { en: 'Made with no clothes on. Wire a face card into it and it is the same person.', ko: '옷 없이 만들어요. 얼굴 카드를 재료로 연결하면 같은 사람이 돼요.' },
  },
  {
    id: 'outfit', kind: 'image', ratio: '3:4', recipeId: 'krea2-turbo',
    prompt: '[which clothes] alone, laid out flat and straight from the front, no person and no mannequin, the whole garment in view, plain light grey background, soft shadow, product photo.',
    label: { en: 'Clothes only', ko: '의상만' }, short: { en: 'No one wearing them', ko: '사람 없이 옷만' },
    tip: { en: 'Clothes given on their own, not worn, came out more natural in a video.', ko: '사람에게 입히지 않고 옷만 참조시키면 더 자연스러웠던 방법이에요.' },
  },
  {
    id: 'place', kind: 'image', ratio: '16:9', recipeId: 'krea2-turbo',
    prompt: '[which place], empty of people, a wide view at eye level, [time of day and light], photo.',
    label: { en: 'Place', ko: '장소' }, short: { en: 'A setting, no one in it', ko: '사람 없는 배경' },
    tip: { en: 'An empty place to give a video as its setting.', ko: '영상의 배경 참조로 쓰는 빈 장소예요.' },
  },
  {
    id: 'prop', kind: 'image', ratio: '1:1', recipeId: 'krea2-turbo',
    prompt: '[which object] alone, seen from the front, the whole of it in view, plain light grey background, product photo.',
    label: { en: 'Prop', ko: '소품' }, short: { en: 'One object', ko: '물건 하나' },
    tip: { en: 'An object to put into a video, such as something held.', ko: '손에 드는 물건처럼 영상에 넣을 물건이에요.' },
  },
  {
    id: 'free', kind: 'image', recipeId: 'krea2-turbo', prompt: '',
    label: { en: 'Free', ko: '자유롭게' }, short: { en: 'Start from blank', ko: '빈칸에서 시작' },
    tip: { en: 'The same as an empty picture card.', ko: '지금의 빈 그림 카드와 같아요.' },
  },
]);

export const CANVAS_RECIPE_SETS = Object.freeze([
  {
    id: 'person-video', cards: ['face', 'upper', 'outfit'],
    video: { prompt: '[what happens in this shot: one action] They wear the clothes in the clothes picture.', seconds: 5 },
    // Wires: the face into the upper body (same person) and every picture into the video.
    wires: [['face', 'upper'], ['face', 'video'], ['upper', 'video'], ['outfit', 'video']],
    label: { en: 'One person + a video', ko: '인물 한 명 + 영상' },
    short: { en: 'Makes a face close-up, the upper body and the clothes alone, wired into a video card', ko: '얼굴 클로즈업 · 상반신 · 의상만 세 장을 만들고, 영상 카드에 미리 연결해요' },
    // (On a canvas of cards made by hand a person is one card: their face, and their build when it is asked for.)
    byHand: { en: 'A person card and the clothes alone, wired into a video card', ko: '인물 카드와 의상 카드를 놓고, 영상 카드에 미리 연결해요' },
  },
]);

export const canvasRecipe = id => CANVAS_RECIPES.find(row => row.id === id) || null;
// The first [blank] in a recipe's words, to select it when the card opens.
export const firstBlank = text => { const at = String(text || '').indexOf('['), end = at < 0 ? -1 : String(text).indexOf(']', at); return at < 0 || end < 0 ? null : [at, end + 1]; };
