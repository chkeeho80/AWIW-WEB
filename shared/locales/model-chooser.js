import { registerMessages } from '../i18n.js';
registerMessages('modelChooser', {
  en: {
    title: 'Choose a model', choosing: 'Choosing', find: 'Find by name', close: 'Close', hint: 'Turn with the wheel or ← →, press the middle one to use it · drag the numbers sideways', hintOnly: 'Turn with the wheel or ← →, press the middle one to use it', loading: 'Reading your models…', failed: 'The models could not be read.', again: 'Try again',
    none: 'No model matches', use: 'Use this model', current: 'In use', useValues: 'Use these values', cannot: 'Cannot be used now', open: 'Open it to choose its files',
    steps: 'Steps', cfg: 'CFG', lora: 'LoRA', keep: 'Keep it with these values', keepName: 'My {name}', save: 'Save', saveNew: 'Save as new', official: 'Values of the official workflow', new: 'New preset', cancel: 'Cancel', startsFrom: 'Choose the model it starts from', nameIt: 'Name it', noName: 'No name yet', filled: 'Filled in from the official {name}', likeWhich: 'Which one is it made like?', madeLike: 'Its family is not known. Which one is it made like?', sampler: 'Sampler', scheduler: 'Scheduler', itsOwn: 'Its own', takeOff: 'Remove {name}', savePreset: 'Save preset', hintNew: 'Turn with the wheel or ← → · drag the numbers sideways', mine: 'Mine', off: 'Not usable yet', other: 'Family not known', rename: 'Name of this model', forget: 'Remove', forgetAsk: 'Remove “{name}” from your kept models? The model file and what was made with it stay.', yes: 'Remove', no: 'Leave it', saveFailed: 'It could not be kept.',
    auto: 'Chosen for you', autoNote: 'FLUX.3 for a face seen large and from the front, Qwen 2.1 for everything else: wide shots, small or turned faces',
    'why_no-way': 'The app has no way to make things with this family yet.', 'why_not-ready': 'Some of its files are missing in ComfyUI.', 'why_choose-files': 'Say once which of your files it should use.', 'why_file-gone': 'Its model file is no longer in ComfyUI.', 'why_unknown-family': 'It is not known which family this model is of. Choose how it is made:',
    'way_fasth3-omni': 'from a starting picture or reference pictures', 'way_minimax-h3': 'from words, or a starting and a last picture', chip: 'Model: {name}. Press to choose another',
  },
  ko: {
    title: '모델 고르기', choosing: '선택 중', find: '이름으로 찾기', close: '닫기', hint: '휠이나 좌우 키로 돌리고, 가운데 것을 누르면 들어가요 · 숫자는 좌우로 끌어요', hintOnly: '휠이나 좌우 키로 돌리고, 가운데 것을 누르면 들어가요', loading: '받아 둔 모델을 읽는 중…', failed: '모델 목록을 읽지 못했어요.', again: '다시 읽기',
    none: '맞는 모델이 없어요', use: '이 모델로', current: '지금 쓰는 모델', useValues: '이 값으로 쓰기', cannot: '지금은 못 써요', open: '골라서 파일 맞추기',
    steps: '스텝', cfg: 'CFG', lora: 'LoRA', keep: '이 값으로 저장해 두기', keepName: '내 {name}', save: '저장', saveNew: '새로 저장', official: '공식 워크플로의 값', new: '새 프리셋', cancel: '그만두기', startsFrom: '어떤 모델로 시작할지 골라 주세요', nameIt: '이름을 지어 주세요', noName: '아직 이름 없음', filled: '공식 {name} 값으로 채웠어요', likeWhich: '어느 것처럼 만들까요?', madeLike: '어느 계열인지 알 수 없는 모델이에요. 어느 것처럼 만들까요?', sampler: '샘플러', scheduler: '스케줄러', itsOwn: '원래 것', takeOff: '{name} 빼기', savePreset: '프리셋 저장', hintNew: '휠이나 좌우 키로 돌려요 · 숫자는 좌우로 끌어요', mine: '내 것', off: '아직 못 쓰는 것', other: '계열 모름', rename: '이 모델의 이름', forget: '지우기', forgetAsk: '“{name}”을 내 것에서 지울까요? 모델 파일과 만든 결과는 그대로 남아요.', yes: '지우기', no: '그대로 두기', saveFailed: '저장하지 못했어요.',
    auto: '알아서 고르기', autoNote: '얼굴이 크게 정면으로 나오면 FLUX.3, 나머지(넓은 장면, 작거나 돌린 얼굴)는 Qwen 2.1로 바꿔요',
    'why_no-way': '앱에 이 계열로 만드는 방법이 아직 없어요.', 'why_not-ready': 'ComfyUI에 이 모델의 파일이 일부 없어요.', 'why_choose-files': '어느 파일로 만들지 한 번만 골라 주세요.', 'why_file-gone': '이 모델 파일이 ComfyUI에 더 이상 없어요.', 'why_unknown-family': '어느 계열인지 알 수 없는 모델이에요. 만드는 방식을 골라 주세요.',
    'way_fasth3-omni': '시작 그림이나 참고 그림으로 만들기', 'way_minimax-h3': '글이나 시작·끝 그림으로 만들기', chip: '모델: {name}. 눌러서 바꾸기',
  },
});
