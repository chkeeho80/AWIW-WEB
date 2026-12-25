import { registerMessages } from '../i18n.js';
registerMessages('modelBlend', {
  en: {
    name: 'AWIW blend', mix: 'Mix with other models', back: 'Back to one model', ratio: 'Change the ratio', choose: 'choose a model', more: 'one more',
    into: 'Into ', with: ' mix ', and: ' and ', end: '', endMore: ' · ', drop: 'Leave it out', dropHelp: 'The remaining models are mixed', other: 'Another model', otherHelp: 'Only models of the same family are shown',
    family: 'Only models of the same family mix. No new file is made.',
    taste: 'Create draws this picture large and sharp. Small details may differ a little.', direct: 'Drawn at this ratio right away, without a taste.',
    look: 'Tastes {count} ratios with your words, small. If you know the ratio, press its cell.', pick: 'Only the ratio differs from cell to cell. Press the one you like.',
    waiting: 'Waiting for the job before it', loading: 'Reading the models. The first time takes a minute or two.', count: '{done} / {all} cells',
    make: 'Create at {ratio}', fill: 'Show the ratios · {time}', minute: 'about 1 min', seconds: 'about {n} s', stop: 'Stop there', pickCell: 'Pick a cell', pickModel: 'Choose a model',
    noRoom: 'There is not enough free graphics memory. Wait for other work on the graphics card to finish, or mix fewer models.', notKin: 'These models are not of the same family and cannot be mixed.', light: 'A model saved in a light 8-bit form cannot be mixed. Choose its full file.',
    empty: 'Nothing drawn yet', emptyCell: 'This ratio is not drawn yet', chooser: 'Mix in', cells: 'Ratios of the models. Move with the arrow keys, choose with Enter',
  },
  ko: {
    name: 'AWIW 블렌드', mix: '다른 모델과 섞기', back: '한 모델로 돌아가기', ratio: '비율 바꾸기', choose: '모델 고르기', more: '하나 더',
    into: '', with: '에 ', and: '와 ', end: '를 섞습니다', endMore: '를 섞습니다 · ', drop: '빼기', dropHelp: '남은 모델로 섞습니다', other: '다른 모델로', otherHelp: '같은 계열의 모델만 보입니다',
    family: '같은 계열의 모델만 섞입니다. 새 파일은 만들지 않습니다.',
    taste: '생성하면 이 그림을 크고 선명하게 다시 그립니다. 작은 부분은 조금 달라질 수 있습니다.', direct: '미리 보지 않고 이 비율로 바로 그립니다.',
    look: '적어 둔 글로 {count}칸을 작게 그려 봅니다. 아는 비율이면 칸을 바로 눌러도 됩니다.', pick: '칸마다 비율만 다르고 나머지는 같습니다. 마음에 드는 칸을 누르세요.',
    waiting: '앞의 작업이 끝나기를 기다립니다', loading: '모델을 읽는 중입니다. 처음에는 1~2분 걸립니다.', count: '{done} / {all}칸',
    make: '{ratio}로 생성', fill: '비율 펼쳐 보기 · {time}', minute: '1분쯤', seconds: '{n}초쯤', stop: '그만 채우기', pickCell: '칸을 고르세요', pickModel: '모델을 고르세요',
    noRoom: '그래픽 메모리가 모자랍니다. 그래픽카드를 쓰는 다른 작업이 끝난 뒤 다시 하거나 모델 수를 줄이세요.', notKin: '같은 계열의 모델이 아니라서 섞을 수 없습니다.', light: '8비트로 줄인 모델은 섞을 수 없습니다. 원래 파일을 고르세요.',
    empty: '아직 그리지 않았습니다', emptyCell: '아직 그리지 않은 비율', chooser: '섞을 모델', cells: '모델을 섞는 비율. 화살표로 옮기고 엔터로 고릅니다',
  },
});
