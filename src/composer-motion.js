// Motion: the person in a picture does what the person in a reference video does.
// The picture gives the face, the clothes and the place; the video gives only the movement and the expression.
// The hard parts (finding people, framing, blurring the reference face, following the person) run on local AI
// in the app's backend; this screen chooses the inputs, shows what was done and plays the result.
import { getLocale, t } from '../shared/i18n.js';
import { createStageFrame, renderStageRecipe, paintStageRecipe, paintStageWash } from './create-stage-frame.js';
import './locales/create-stage-frame.js';
import { mountMotionSettingsDeck } from './composer-motion-settings-deck.js';
import { createComposerWorkSession } from './composer-work-session.js';
import { workText } from './composer-workbar.js';
import { createImageEditSourcePicker } from './image-edit-source-picker.js';
import { modelHubTarget } from '../shared/model-hub-address.js';
import { engineDown, onEngineReady, reportEngine, reportEngineError, useEngine } from './comfy-engine.js';
import { renderIcon } from './icons.js';
import { motionStageLayout } from './motion-stage-layout.js';
import { mountMotionScene } from './motion-empty-scene.js';
import { environmentForNewWork } from '../shared/composer-execution-environment.js';
import { escapeHtml as defaultEscapeHtml } from '../shared/html-escape.js';
import { appRequest } from '../shared/app-request.js';

const FPS = 24, CHUNK = 81, STEP = 76;
const SIZES = { portrait: [640, 1120], landscape: [1120, 640] };
const LENGTHS = [3.4, 6.5, 9.7, 12.9, 16.0, 19.2, 22.4, 25.5, 28.7];
const SWAP_LENGTHS = [2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 30, 45, 60];
// Stock sites have no length filter in their search; results carry their length, so it is filtered here.
const STOCK_LENGTHS = { short: [0, 15], mid: [15, 60], long: [60, Infinity] };
const STOCK_IDEAS = ['solo dance', 'hip hop dance', 'k-pop dance', 'street dance', 'contemporary dance', 'dance studio', 'full body dance'];
const WORDS = {
  ko: {
    base: '기본 그림', baseHint: '결과의 얼굴·옷·배경이 이 그림에서 와요', ref: '참조 영상', refHint: '여기서는 동작과 표정만 가져와요',
    stSolo: '한 사람만', stUse: '이 동작으로', stNoPreview: '이 영상은 미리보기가 없어 멈춘 그림으로 보여요', stAssets: '자산에서', stComputer: '내 컴퓨터에서', stHint: '필름 한 칸의 너비가 영상 길이예요. 올려 두면 무대에서 움직이고, 누르면 골라져요.', stCount: '{n}개', stSoloHelp: '제목과 태그에 여럿·군중이라고 적힌 영상을 빼요',
    change: '바꾸기', assets: '자산', computer: '내 컴퓨터', search: '외부 검색', chooseBase: '사람이 크고 또렷하게 나온 그림을 골라 주세요', chooseRef: '따라 할 춤이나 동작 영상을 골라 주세요',
    source: '출처', framing: '구도', size: '크기', video: '영상', fromAsset: '자산 · {name}', fromComputer: '내 컴퓨터 · {name}',
    looking: '그림을 살펴보는 중…', lookingRef: '영상을 살펴보는 중…', baseNote: '얼굴이 작게 나온 그림이면 결과가 다른 사람처럼 보일 수 있어요.',
    closeUp: '얼굴 가까이', upperBody: '상반신', kneeUp: '무릎 위', fullBody: '전신',
    used: '사용 구간 {a} ~ {b}초', sec: '초', wider: '기본 그림보다 넓은 구도 → 자동으로 맞춰 자름',
    sourceLine: '출처 {site} #{id}', uploader: '올린 사람 {name}', page: '원본 페이지',
    result: '결과', resultHint: '왼쪽 참조 · 오른쪽 결과 (나란히 보기)', resultOnlyHint: '결과만 보기', pair: '나란히', single: '결과만', saveAsset: '자산에 저장',
    savedNote: '결과는 이미 자산 › 영상의 video/Motion 폴더에 저장돼 있어요', refCaption: '참조 영상', refCaptionDone: '참조 영상 (자동 처리 후)', resultCaption: '결과 · {s}초 · {t} 걸림',
    empty: '그림과 영상을 고르고 만들기를 누르면 여기에 결과가 나와요', making: '만드는 중… {step}', play: '재생', pause: '일시정지', loop: '반복',
    steps: '자동 처리', stepsHint: '사람이 하기 힘든 부분만 로컬 AI가 해요. {ai} 표시가 붙은 단계예요.', localAi: '로컬 AI',
    s1: '기본 그림 사람 오려내기', s1n: '사람 마스크 {n}개', s2: '얼굴 크기 확인', s2n: '얼굴 높이 {p}% · {v}', enough: '충분', small: '작음',
    s3: '참조 영상 화면 맞추기', s3fit: '{w}×{h}로 잘라 움직임이 다 들어오게 맞춤 (확대 없이)', s3n: '{from} → {to}로 잘라 기본 그림과 맞춤', s3same: '구도가 비슷해서 사람만 따라가며 잘라요', s3off: '꺼 둠', s3follow: ' · 사람을 따라가며 잘라요',
    noOthers: '옆 사람 없음', othersOut: '옆 사람은 빼고 따라 해요',
    s4: '원래 얼굴 지우기', s4n: '{total}프레임 중 {n}프레임에서 찾아 흐림 처리', s4none: '얼굴을 찾지 못해서 그대로 뒀어요',
    s5: '사람 따라가며 구분', s5n: 'SAM3 · {n}명', s6: '영상 만들기', s6n: 'SCAIL-2 · {mode}', fastMode: '속도 모드 6스텝', qualityMode: '품질 모드 40스텝',
    s7: '이어 붙이기 (긴 구간일 때)', s7n: '3.4초씩 나눠 만들고 끝 5프레임을 겹쳐 이어 붙여요', s7many: '{n}조각으로 나눠 만들고 끝 5프레임을 겹쳐 이어 붙여요',
    prompt: 'A young Korean man in a shiny burnt-orange satin suit dances on a city rooftop at golden hour.', hint: '보충 설명 (선택) · 배경과 분위기는 기본 그림에서 오니까 비워 둬도 돼요',
    make: '만들기', makingShort: '만드는 중…', stop: '멈추기',
    engine: '엔진', ready: 'Ready', notReady: '준비 안 됨', mode: '모드', fast: '속도 (6스텝)', quality: '품질 (40스텝)',
    sizeTitle: '크기', direction: '방향', portrait: '세로', landscape: '가로', width: '너비', height: '높이', length: '길이', fps: 'FPS', frames: '{s}초 ({f}프레임)',
    auto: '자동 처리', oFrame: '구도 자동 맞추기', oFrameHint: '움직임이 다 들어오게 결과 화면 모양으로 잘라요', oFaces: '원래 얼굴 지우기', oFacesHint: '참조 영상 얼굴이 결과에 섞이지 않게',
    oNeighbors: '옆 사람 빼기', oNeighborsHint: '화면 끝에 걸린 다른 사람을 잘라내요', oSound: '참조 영상 소리 넣기', oSoundHint: '원본 음악이나 소리를 결과에 붙여요',
    estimate: '예상', estimateText: '3.4초 한 컷에 <b>약 {one}</b> · 지금 {s}초 구간이면 {n}컷, <b>약 {m}</b>', save: '저장', format: '형식', folder: '폴더', auto2: '자동 (video/Motion)',
    pickRef: '참조 영상 고르기', pickBase: '기본 그림 고르기', pickPerson: '바꿔 넣을 사람 고르기', pickPersonHelp: '얼굴·머리·옷이 잘 보이는 전신 사진을 골라 주세요.', close: '닫기', searchAssets: '자산에서 찾기', noItems: '찾은 항목이 없어요', loading: '불러오는 중…',
    query: '예: hip hop dance', lenShort: '15초 이하', lenMid: '15초~1분', lenLong: '1분 이상', suggest: '추천 검색어', keyNeeded: '키 필요', filter: '로컬 AI로 후보 거르기', vertical: '세로', horizontal: '가로',
    keySave: '키 저장', keyGet: '키 받는 곳', business: '{site}는 사업자 요금제에서만 키를 줘서 아직 연결하지 않았어요.',
    siteKeys: '키 설정', keysNote: '무료 스톡 영상 사이트에서 찾을 때 쓰는 키예요. 저장하기 전에 사이트에서 확인하고, 저장한 키는 다시 보여 주지 않아요. 가져온 영상은 출처·올린 사람·원본 페이지·라이선스와 함께 자산에 저장돼요.',
    stConnected: '연결됨', stNoKey: '키 없음', stBusiness: '사업자 요금제 전용', stManual: 'API 없음', keyReplace: '바꾸려면 새 키를 넣으세요', keyRemove: '지우기', keyChecking: '확인하는 중…',
    keySaved: '키를 저장했어요', keyRemoved: '키를 지웠어요', keyFirst: '먼저 키를 넣으세요.', keyEnv: '환경 변수에서 관리해요.', manualNote: '사이트에서 받은 뒤 "내 컴퓨터"에서 고르세요.', openSite: '사이트 열기',
    footer: '받은 영상은 출처·올린 사람·라이선스와 함께 자산에 저장돼요. API가 없는 곳(Mixkit 등)은 <a href="https://mixkit.co/free-stock-video/dance/" target="_blank" rel="noopener noreferrer">사이트 열기</a> → 받아서 "내 컴퓨터"에서 고르세요.',
    pickRefHelp: '동작을 따라 할 영상을 골라 주세요.', pickBaseHelp: '결과에 나올 사람이 크게 나온 그림을 골라 주세요.', searchVideos: '영상 찾기', searchPictures: '그림 찾기', nModels: '동작 따라하기에 필요한 모델이 아직 없어요', nModelsHelp: '모델 허브에서 한 번에 받을 수 있어요. 받은 뒤 이 화면으로 돌아오면 바로 쓸 수 있어요.', nGet: '모델 허브에서 받기 · {size}', nCheck: '다시 확인', nNodes: 'ComfyUI를 업데이트해야 해요', nNodesHelp: '이 ComfyUI에는 SCAIL-2와 SAM3 영상 추적 기본 노드가 없어요: {nodes}', nUpdate: 'ComfyUI 업데이트 열기', nJudge: '3D·그래픽·실루엣 구분은 선택 모델(Gemma 4 E4B · {size})이 있어야 해요. 없으면 사람 수와 몸 크기만 봐요.', nJudgeGet: '받기', takes: '결과 기록', others: '다른 작업', othersOpen: '다른 작업 열기 · {title} · {date}', takesHint: '이 작업에서 만든 결과 {n}개 · 눌러서 다시 보기', takeLine: '{s}초 · {mode}', fastShort: '속도', qualityShort: '품질', removeTake: '목록에서 빼기 (자산 › 영상에는 그대로 남아요)', takeRunning: '만드는 중', takeFailed: '실패', takeStopped: '멈춤', useSettings: '이 설정 다시 쓰기', settingsBack: '이 결과를 만든 그림·영상·설정을 다시 불러왔어요', usePicture: '이 그림 쓰기', uploading: '올리는 중…', use: '이 영상 쓰기', importing: '받는 중…', checking: '살펴보는 중', out: '흐리게 표시: 조건에 안 맞음', pickFile: '파일 고르기', pickComputer: '이 컴퓨터에서 파일을 골라 주세요',
    bSolo: '사람 1명', bGroup: '여러 명', bFull: '전신', bPart: '몸 일부', bFar: '사람이 멀리 있음', bFace: '얼굴 보임', bNoPerson: '사람 없음', bAi: 'AI 생성 영상', bCg: '3D 캐릭터',
    bGraphic: '그래픽 효과 (사람 아님)', bSilhouette: '실루엣 (얼굴 없음)', bSide: '옆모습', bBack: '뒷모습', bFixed: '고정 카메라', bMoving: '카메라 움직임', bDance: '춤', bLong: '4초 이상', bShort: '짧음',
    faceGood: '얼굴 크기 충분', faceSmall: '얼굴이 작아서 다른 사람처럼 나올 수 있어요', noFace: '얼굴을 찾지 못했어요', maskReady: '사람 1명 · 마스크 완료',
    wNoPersonInBase: '기본 그림에서 사람을 찾지 못했어요', wCloserNoGain: '사람이 이미 화면을 넓게 써서 세로 구도로 자르지 않았어요', oCloser: '사람 중심 세로 구도', oCloserHint: '사람이 움직이는 범위를 모두 담아 세로로 잘라요. 사람이 화면을 크게 채워 얼굴이 더 선명해져요 (배경 양옆은 잘려요)', smallPerson: '사람이 화면 높이의 {p}%라 얼굴이 흐릿하게 나올 수 있어요. 사람이 크게 나오는 영상이 좋아요', smallPersonCloser: "'사람 중심 세로 구도'를 켜면 나아져요", wNoPersonInReference: '참조 영상에서 사람을 찾지 못했어요', wFaceSmall: '기본 그림 얼굴이 작아요', wFaceBlurFailed: '얼굴 흐리기를 하지 못했어요',
    way: '방식', wayMove: '내 사진 움직이기', waySwap: '사람만 바꾸기', wayMoveHint: '사진 속 사람·옷·장소로 새로', waySwapHint: '영상의 무대·음악은 그대로',
    swapEngine: 'MiniMax H3 · 사람 바꾸기', basePerson: '바꿔 넣을 사람', basePersonHint: '얼굴·머리·옷을 이 사진에서 가져와요', basePersonNote: '사진 속 배경과 자세는 쓰지 않아요. 머리부터 발끝까지 나온 전신 사진이 좋아요.',
    refSwapHint: '동작·무대·카메라·음악을 이 영상에서 가져와요', chooseBasePerson: '바꿔 넣을 사람의 전신 사진을 골라 주세요', swapLength: '{s}초 ({f}프레임)',
    oSoundSwap: '원본 음악 그대로 쓰기', oSoundSwapHint: '참조 영상의 소리를 결과에 그대로 붙여요',
    x1: '구간 잘라내기', x1n: '{s}초 · 24fps · 원본 소리 포함', x2: '사람 찾고 따라가기', x2n: 'SAM 3.1 · 가장 큰 사람 한 명', x3: '사람 바꾸기', pace: '만들기', paceDetail: '디테일 우선', paceFast: '빠르게', paceDetailHint: '한 번에 약 7초씩 그려요. 얼굴·입·손 같은 작은 부분이 더 잘 살아나요', paceFastHint: '한 번에 약 5초씩 그려요. 20~25% 빠르지만 작은 부분의 디테일이 조금 덜해요', x3piece: '{n}조각 중 {i}번째 만드는 중', x3pieces: '{n}조각으로 나눠 만든 뒤 이어 붙여요 (한 조각 최대 15초)', x3n: 'H3 Ref2VA + 사람 바꾸기 LoRA v1.5 · 8스텝 · 구간을 이어 만들기 (H3 Relay)', x4: '원본 소리 붙이기', x4off: '꺼 둠', x4none: '원본에 소리가 없어요',
    estimateSwap: '{s}초면 <b>약 {m}</b> · 처음 한 번은 모델을 불러오느라 더 걸려요', swapSpec: '권장 사양: 그래픽 메모리 32GB (RTX 5090급) · 시스템 메모리 64GB. 만드는 동안 그래픽 메모리를 거의 다 써서, 다른 생성 작업이나 게임은 꺼 두는 게 좋아요.', h3Short: 'H3 사람 바꾸기', nRelay: 'ComfyUI에 H3 Relay 노드가 필요해요', nRelayHelp: '영상 속 사람 바꾸기는 H3 Relay 커스텀 노드로 구간을 이어 만들어요. 설치한 뒤 ComfyUI를 다시 켜면 이 화면이 알아서 준비돼요.', nRelayOpen: 'H3 Relay 페이지 열기', wSoundFailed: '원본 소리를 붙이지 못했어요',
    findOutside: '외부에서 찾기', tAssets: '자산에서 고르기', tComputer: '내 컴퓨터에서 고르기', remove: '빼기', refEmpty: '따라 할 동작', refEmptyHelp: '춤이나 움직임이 담긴 영상', refEmptySwap: '바꿀 영상', refEmptySwapHelp: '사람이 크게 나온 춤·동작 영상',
    baseEmpty: '누가', baseEmptyHelp: '사람이 크고 또렷하게 나온 그림', baseEmptySwapHelp: '머리부터 발끝까지 나온 전신 사진', dropRef: '영상을 이 빛 안으로 끌어다 놓아도 돼요', dropBase: '그림을 이 빛 안으로 끌어다 놓아도 돼요', dropNeedsVideo: '여기에는 영상 파일을 놓아 주세요', dropNeedsImage: '여기에는 그림 파일을 놓아 주세요',
    cropLabel: '결과 모양으로 잘라 따라가요', makingTitle: '영상 만드는 중', timeLeft: '약 {t} 남음', almostDone: '곧 끝나요', flowMove: '동작·표정만', flowSwap: '사람만 바꿔요', helloKicker: '동작 따라하기', helloTitle: '누가, 어떤 동작을 따라 할까요?',
    helloHelp: '영상에서는 동작과 표정만 가져오고, 얼굴·옷·장소는 사람 그림에서 와요', helloTitleSwap: '영상 속 사람을 누구로 바꿀까요?', helloHelpSwap: '영상의 무대·카메라·음악은 그대로 두고, 사람만 사진 속 사람으로 바꿔요', stretch: '사용 구간', shorter: '더 짧게', longer: '더 길게', seek: '재생 위치',
    savedOpen: '자산에 저장됨 · 열기', sendVideo: '영상 만들기로 보내기', sentVideo: '이 결과를 영상 만들기로 보냈어요', editInputs: '구간·입력 바꾸기', estShort: '{s} · 약 {m}', footEmpty: '영상과 사람 그림을 고르면 걸리는 시간을 알려 드려요',
    needInputs: '기본 그림과 참조 영상을 골라 주세요.', stopped: '멈췄어요', failed: '만들지 못했어요', untitled: '새 동작 따라하기', min: '{n}분', minSec: '{m}분 {s}초', secOnly: '{s}초',
  },
  en: {
    base: 'Base picture', baseHint: 'Face, clothes and place come from this picture', ref: 'Reference video', refHint: 'Only the motion and expression come from here',
    stSolo: 'One person', stUse: 'Use this movement', stNoPreview: 'This video has no preview, so it is shown as a still', stAssets: 'From assets', stComputer: 'From this computer', stHint: 'A frame is as wide as its video is long. Rest on one and it moves on the stage; press it to choose it.', stCount: '{n}', stSoloHelp: 'Leaves out videos whose title or tags say group or crowd',
    change: 'Change', assets: 'Assets', computer: 'This computer', search: 'Stock search', chooseBase: 'Choose a picture with a large, clear person', chooseRef: 'Choose a video of the dance or movement to follow',
    source: 'Source', framing: 'Framing', size: 'Size', video: 'Video', fromAsset: 'Assets · {name}', fromComputer: 'This computer · {name}',
    looking: 'Looking at the picture…', lookingRef: 'Looking at the video…', baseNote: 'If the face is small in the picture, the result may look like someone else.',
    closeUp: 'Close-up', upperBody: 'Upper body', kneeUp: 'Knee-up', fullBody: 'Full body',
    used: 'Stretch {a} – {b} s', sec: 's', wider: 'Wider than the picture → cut to match automatically',
    sourceLine: 'Source {site} #{id}', uploader: 'by {name}', page: 'Original page',
    result: 'Result', resultHint: 'Left: reference · Right: result (side by side)', resultOnlyHint: 'Result only', pair: 'Side by side', single: 'Result only', saveAsset: 'Save to assets',
    savedNote: 'The result is already saved in Assets › Videos, folder video/Motion', refCaption: 'Reference', refCaptionDone: 'Reference (after automatic steps)', resultCaption: 'Result · {s} s · took {t}',
    empty: 'Choose a picture and a video, then press Make', making: 'Making… {step}', play: 'Play', pause: 'Pause', loop: 'Loop',
    steps: 'Automatic steps', stepsHint: 'Local AI does only what is hard by hand: the steps marked {ai}.', localAi: 'Local AI',
    s1: 'Cut out the person in the picture', s1n: '{n} person mask', s2: 'Check the face size', s2n: 'Face height {p}% · {v}', enough: 'enough', small: 'small',
    s3: 'Fit the reference to the result', s3fit: 'Cut to {w}×{h}, keeping all the movement (no zoom)', s3n: 'Cut from {from} to {to} to match the picture', s3same: 'Similar framing: the cut only follows the person', s3off: 'Off', s3follow: ' · the cut follows the person',
    noOthers: 'no one else', othersOut: 'others left out',
    s4: 'Blur the original face', s4n: 'Found in {n} of {total} frames and blurred', s4none: 'No face found; left as it is',
    s5: 'Follow each person', s5n: 'SAM3 · {n} person(s)', s6: 'Make the video', s6n: 'SCAIL-2 · {mode}', fastMode: 'speed mode, 6 steps', qualityMode: 'quality mode, 40 steps',
    s7: 'Join the pieces (long stretches)', s7n: 'Made 3.4 s at a time, joined over 5 frames', s7many: 'Made in {n} pieces joined over 5 frames',
    prompt: 'A young man in a shiny satin suit dances on a city rooftop at golden hour.', hint: 'Extra description (optional). The place and mood come from the picture, so this can stay empty.',
    make: 'Make', makingShort: 'Making…', stop: 'Stop',
    engine: 'Engine', ready: 'Ready', notReady: 'Not ready', mode: 'Mode', fast: 'Speed (6 steps)', quality: 'Quality (40 steps)',
    sizeTitle: 'Size', direction: 'Orientation', portrait: 'Portrait', landscape: 'Landscape', width: 'Width', height: 'Height', length: 'Length', fps: 'FPS', frames: '{s} s ({f} frames)',
    auto: 'Automatic steps', oFrame: 'Match the framing', oFrameHint: 'Cut the reference to the result shape, keeping all the movement', oFaces: 'Blur the original face', oFacesHint: 'Keep the reference face out of the result',
    oNeighbors: 'Leave out other people', oNeighborsHint: 'Cut out other people at the edges', oSound: 'Keep the reference sound', oSoundHint: 'Add the original music or sound',
    estimate: 'Estimate', estimateText: 'About <b>{one}</b> per 3.4 s · this {s} s stretch is {n} piece(s), <b>about {m}</b>', save: 'Save', format: 'Format', folder: 'Folder', auto2: 'Automatic (video/Motion)',
    pickRef: 'Choose a reference video', pickBase: 'Choose a base picture', pickPerson: 'Choose the person to put in', pickPersonHelp: 'Choose a full-body picture where the face, hair and clothes are clear.', close: 'Close', searchAssets: 'Search assets', noItems: 'Nothing found', loading: 'Loading…',
    query: 'e.g. hip hop dance', lenShort: 'Up to 15 s', lenMid: '15 s–1 min', lenLong: 'Over 1 min', suggest: 'Try', keyNeeded: 'key needed', filter: 'Screen with local AI', vertical: 'Vertical', horizontal: 'Horizontal',
    keySave: 'Save key', keyGet: 'Get a key', business: '{site} gives keys only with a business plan, so it is not connected yet.',
    siteKeys: 'Key settings', keysNote: 'Keys for searching free stock video sites. A key is checked with the site before it is saved, and it is never shown again. Imported videos keep their site, uploader, page and license in Assets.',
    stConnected: 'Connected', stNoKey: 'No key', stBusiness: 'Business plan only', stManual: 'No API', keyReplace: 'Enter a new key to replace it', keyRemove: 'Remove', keyChecking: 'Checking…',
    keySaved: 'Key saved', keyRemoved: 'Key removed', keyFirst: 'Enter a key first.', keyEnv: 'Managed by an environment variable.', manualNote: 'Download on the site, then choose the file with "This computer".', openSite: 'Open site',
    footer: 'Imported videos are saved with their source, uploader and license. Sites without an API (Mixkit and others): <a href="https://mixkit.co/free-stock-video/dance/" target="_blank" rel="noopener noreferrer">open the site</a> → download → "This computer".',
    pickRefHelp: 'Choose the video whose movement will be followed.', pickBaseHelp: 'Choose a picture where the person appears large.', searchVideos: 'Search videos', searchPictures: 'Search pictures', nModels: 'Motion needs models that are not on this computer yet', nModelsHelp: 'Model Hub downloads them in one go. Come back to this screen afterwards and it is ready to use.', nGet: 'Download in Model Hub · {size}', nCheck: 'Check again', nNodes: 'ComfyUI needs an update', nNodesHelp: 'This ComfyUI does not have the native SCAIL-2 and SAM3 video tracking nodes: {nodes}', nUpdate: 'Open ComfyUI updates', nJudge: 'Telling 3D, graphics and silhouettes apart needs the optional Gemma 4 E4B ({size}). Without it, only people and body size are checked.', nJudgeGet: 'Download', takes: 'Takes', others: 'Others', othersOpen: 'Open another work · {title} · {date}', takesHint: '{n} result(s) made in this work · click to view again', takeLine: '{s} s · {mode}', fastShort: 'Speed', qualityShort: 'Quality', removeTake: 'Remove from this list (it stays in Assets › Videos)', takeRunning: 'Making', takeFailed: 'Failed', takeStopped: 'Stopped', useSettings: 'Reuse these settings', settingsBack: 'The picture, video and settings of this take are back in place', usePicture: 'Use this picture', uploading: 'Uploading…', use: 'Use this video', importing: 'Downloading…', checking: 'Looking', out: 'Dimmed: does not fit', pickFile: 'Choose file', pickComputer: 'Choose a file from this computer',
    bSolo: 'One person', bGroup: 'Several people', bFull: 'Full body', bPart: 'Part of body', bFar: 'Person far away', bFace: 'Face visible', bNoPerson: 'No person', bAi: 'AI-made video', bCg: '3D character',
    bGraphic: 'Graphics (not a person)', bSilhouette: 'Silhouette (no face)', bSide: 'Side view', bBack: 'Back view', bFixed: 'Fixed camera', bMoving: 'Moving camera', bDance: 'Dance', bLong: '4 s or longer', bShort: 'Short',
    faceGood: 'Face is large enough', faceSmall: 'Small face: may look like someone else', noFace: 'No face found', maskReady: 'One person · mask ready',
    wNoPersonInBase: 'No person found in the picture', wCloserNoGain: 'The person already spans most of the width, so the upright crop was not applied', oCloser: 'Closer, upright', oCloserHint: 'Crops upright around everywhere the person goes, so they fill the picture and the face comes out sharper (the sides of the background are cut)', smallPerson: 'The person is {p}% of the frame height, so the face may come out soft. A video where the person is large works best', smallPersonCloser: "Turning on 'Closer, upright' helps", wNoPersonInReference: 'No person found in the reference', wFaceSmall: 'The face in the picture is small', wFaceBlurFailed: 'The reference face could not be blurred',
    way: 'Way', wayMove: 'Move my picture', waySwap: 'Swap the person', wayMoveHint: 'Your person, outfit and place', waySwapHint: "The video's stage and music stay",
    swapEngine: 'MiniMax H3 · Character swap', basePerson: 'Person to put in', basePersonHint: 'Face, hair and clothes come from this picture', basePersonNote: "The picture's background and pose are not used. A full-body picture, head to feet, works best.",
    refSwapHint: 'Movement, stage, camera and music come from this video', chooseBasePerson: 'Choose a full-body picture of the person to put in', swapLength: '{s} s ({f} frames)',
    oSoundSwap: 'Keep the original music', oSoundSwapHint: "Put the reference video's sound on the result as it is",
    x1: 'Cut the stretch', x1n: '{s} s · 24 fps · with its sound', x2: 'Find and follow the person', x2n: 'SAM 3.1 · the largest person', x3: 'Swap the person', pace: 'Making', paceDetail: 'More detail', paceFast: 'Faster', paceDetailHint: 'Draws about 7 s at a time. Small parts such as the face, mouth and hands keep more detail', paceFastHint: 'Draws about 5 s at a time. 20–25% faster, with a little less detail in small parts', x3piece: 'Making piece {i} of {n}', x3pieces: 'Made in {n} pieces of up to 15 s, then joined', x3n: 'H3 Ref2VA + Character Swap LoRA v1.5 · 8 steps · made in joined windows (H3 Relay)', x4: 'Put the original sound back', x4off: 'Off', x4none: 'The reference has no sound',
    estimateSwap: '<b>About {m}</b> for {s} s · the first run takes longer while the models load', swapSpec: 'Recommended: 32 GB graphics memory (RTX 5090 class) and 64 GB system memory. It uses almost all graphics memory while making, so close other generation jobs and games.', h3Short: 'H3 swap', nRelay: 'ComfyUI needs the H3 Relay nodes', nRelayHelp: 'Swapping the person makes the video in joined windows with the H3 Relay custom nodes. Install them and restart ComfyUI; this screen gets ready by itself.', nRelayOpen: 'Open H3 Relay', wSoundFailed: 'The original sound could not be put back',
    findOutside: 'Find online', tAssets: 'Choose from assets', tComputer: 'Choose from this computer', remove: 'Remove', refEmpty: 'The movement', refEmptyHelp: 'A video of a dance or movement', refEmptySwap: 'The video', refEmptySwapHelp: 'A dance or movement video with a large person',
    baseEmpty: 'Who', baseEmptyHelp: 'A picture with a large, clear person', baseEmptySwapHelp: 'A full-body picture, head to feet', dropRef: 'or drop a video into this light', dropBase: 'or drop a picture into this light', dropNeedsVideo: 'Drop a video file here', dropNeedsImage: 'Drop a picture file here',
    cropLabel: 'Cut to the result shape, following the person', makingTitle: 'Making the video', timeLeft: 'about {t} left', almostDone: 'almost done', flowMove: 'movement only', flowSwap: 'person swapped', helloKicker: 'Motion', helloTitle: 'Who follows which movement?',
    helloHelp: 'Only the movement and expression come from the video; the face, clothes and place come from the picture', helloTitleSwap: 'Who goes into the video?', helloHelpSwap: "The video's stage, camera and music stay; only the person becomes the one in the picture", stretch: 'Stretch', shorter: 'Shorter', longer: 'Longer', seek: 'Position',
    savedOpen: 'Saved in assets · open', sendVideo: 'Send to video making', sentVideo: 'Sent this result to video making', editInputs: 'Change stretch and inputs', estShort: '{s} · about {m}', footEmpty: 'Choose a video and a picture to see how long it takes',
    needInputs: 'Choose a base picture and a reference video.', stopped: 'Stopped', failed: 'Could not make it', untitled: 'New motion', min: '{n} min', minSec: '{m} min {s} s', secOnly: '{s} s',
  },
};
const BADGE = { solo: ['bSolo', 'ok'], group: ['bGroup', 'bad'], fullBody: ['bFull', 'ok'], partBody: ['bPart', 'warn'], far: ['bFar', 'bad'], face: ['bFace', 'ok'], noPerson: ['bNoPerson', 'bad'],
  aiMade: ['bAi', 'warn'], cg: ['bCg', 'bad'], graphic: ['bGraphic', 'bad'], silhouette: ['bSilhouette', 'warn'], side: ['bSide', 'warn'], back: ['bBack', 'warn'], fixedCamera: ['bFixed', 'ok'], movingCamera: ['bMoving', 'warn'],
  dance: ['bDance', 'ok'], long: ['bLong', 'ok'], short: ['bShort', 'warn'], faceGood: ['faceGood', 'ok'], faceSmall: ['faceSmall', 'warn'], noFace: ['noFace', 'bad'], maskReady: ['maskReady', 'ok'] };
const SHOWN = ['solo', 'group', 'fullBody', 'partBody', 'far', 'noPerson', 'fixedCamera', 'movingCamera', 'side', 'back', 'silhouette', 'aiMade', 'cg', 'graphic'];
const FRAMING_ORDER = ['closeUp', 'upperBody', 'kneeUp', 'fullBody'];

export function motionPieces(seconds) { const frames = Math.max(CHUNK, Math.round(seconds * FPS)); return Math.max(1, Math.ceil((frames - 7) / STEP)); }
export function motionFrames(seconds) { const pieces = motionPieces(seconds); return Math.min(Math.max(CHUNK, Math.round(seconds * FPS)), CHUNK + (pieces - 1) * STEP); }
// Measured on an RTX 5090: 3 s took 2 min 12 s, 12 s (two H3 Relay windows) took 13 min.
// Measured on an RTX 5090: the faster pace (124-frame windows) took 75–83% of the time at 8 s and 20 s.
export function estimateSwapSeconds(seconds, pace = 'detail') { const pieces = Math.max(1, Math.ceil(seconds / 15 - 1e-9)), each = seconds / pieces; return Math.round(pieces * Math.max(120, each * 75 - 90) * (pace === 'fast' && each * 24 > 124 ? 0.78 : 1)); }
export function estimateSeconds(seconds, quality) { return Math.round(25 + motionPieces(seconds) * (quality === 'quality' ? 520 : 105)); }
const freshDraft = () => ({ engine: 'scail', quality: 'fast', orientation: 'portrait', width: 640, height: 1120, start: 0, seconds: 3.4, prompt: '', options: { frame: true, faces: true, neighbors: true, sound: false } });

export function createMotionComposer({ escapeHtml, icon = () => '', toast = () => {}, navigate = () => {}, sendVideo, workStore } = {}) {
  const esc = escapeHtml || defaultEscapeHtml;
  const lang = () => getLocale?.() === 'ko' ? 'ko' : 'en';
  const tr = (key, values = {}) => String(WORDS[lang()][key] ?? WORDS.en[key] ?? key).replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
  let motionDeck = null;
  let wayMemory = {};
  let host = null, timer = null, catalogTimer = null, controller = null, lastHtml = {}, benchObserver = null, scene = null;
  const st = (key, values) => t(`createStage.${key}`, values);
  // Stage-first frame: the result owns the stage, the two inputs ride in the floating composer, settings slide in.
  const stageFrame = createStageFrame({ kind: 'motion', sections: { way: '.cmo-sec:has(.cmo-ways)', engine: '.cmo-sec:has(.cmo-ready)', size: '.cmo-sec:has([data-num=seconds])', auto: '.cmo-sec:has([data-opt])', save: '.cmo-sec:last-child' } });
  const state = { env: '', catalog: null, draft: freshDraft(), base: null, ref: null, look: null, refLook: null, job: null, takes: [], view: 'pair', picker: null, busy: false, error: '', loop: true, playing: true, bench: false, showSteps: false, measured: {} };

  // --- works: the same tabs, rename and duplicate as the other Create screens ------------------------------------------
  const settled = value => value && !value.loading && !value.error ? value : null;
  const snapshot = () => JSON.parse(JSON.stringify({ draft: state.draft, base: state.base, ref: state.ref, look: settled(state.look), refLook: settled(state.refLook), jobId: state.job?.id || '', resultAssetId: (state.job?.result?.assetId ? state.job : state.takes.find(take => take.result?.assetId))?.result?.assetId || '', jobIds: state.takes.map(take => take.id), view: state.view }));
  async function applySnapshot(value = {}) {
    clearTimeout(timer);
    state.draft = { ...freshDraft(), ...(value.draft || {}), options: { ...freshDraft().options, ...(value.draft?.options || {}) } };
    state.base = value.base || null; state.ref = value.ref || null; state.look = value.look || null; state.refLook = value.refLook || null; state.view = value.view === 'single' ? 'single' : 'pair';
    state.job = null; state.error = ''; state.picker = null; state.bench = false; state.showSteps = false; state.measured = {};
    state.takes = [];
    // Every take made in this work is listed, newest first; older works kept only their last one.
    const ids = [...new Set([...(Array.isArray(value.jobIds) ? value.jobIds : []), ...(value.jobId ? [value.jobId] : [])])].slice(0, 40);
    if (ids.length && state.env) {
      const found = await Promise.all(ids.map(id => api(route(`jobs/${id}`)).catch(() => null)));
      state.takes = found.filter(Boolean).sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      state.job = state.takes.find(take => take.id === value.jobId) || state.takes[0] || null;
      if (state.takes.some(take => ['queued', 'running'].includes(take.status))) poll();
    }
    paint();
    if (state.base && !state.look && state.catalog?.ready) lookAtBase();
    if (state.ref && !state.refLook && state.catalog?.ready) lookAtRef();
  }
  const workSession = createComposerWorkSession({ kind: 'motion', store: workStore, toast, getSnapshot: snapshot, applySnapshot, createSnapshot: () => ({ draft: freshDraft() }),
    deferEmptyWork: true, saveSettingsOnlyDraft: false, hasLegacyWork: false, hasAuthoredContent: value => Boolean(value.base || value.ref || value.jobId || value.jobIds?.length || value.draft?.prompt), isBusy: () => state.busy,
    onLastClose: () => workSession.createWork({ snapshot: { draft: freshDraft() }, transient: true }), onChange: () => paint() });
  // Assets are chosen in the app's shared library browser, the same one the other Create screens use.
  const assetPickers = Object.fromEntries(['base', 'ref'].map(kind => [kind, createImageEditSourcePicker({ escapeHtml: esc, icon, assetsOnly: true, assetMediaType: kind === 'ref' ? 'video' : 'image',
    getMessage: key => ({ assetsTitle: tr(kind === 'ref' ? 'pickRef' : state.draft?.engine === 'swap' ? 'pickPerson' : 'pickBase'), assetsDescription: tr(kind === 'ref' ? 'pickRefHelp' : state.draft?.engine === 'swap' ? 'pickPersonHelp' : 'pickBaseHelp'), search: tr(kind === 'ref' ? 'searchVideos' : 'searchPictures'), choose: tr(kind === 'ref' ? 'use' : 'usePicture'), useThis: tr(kind === 'ref' ? 'use' : 'usePicture') })[key],
    onChoose: async value => { await fromAsset(kind, value); return true; } })]));
  async function fromAsset(kind, value) {
    const saved = await api(`/api/comfy/environments/${encodeURIComponent(state.env)}/video/sources`, { method: 'POST', body: { assetId: value.assetId, mediaType: kind === 'ref' ? 'video' : 'image', ...(kind === 'ref' ? { purpose: 'motion' } : {}) } });
    const item = value.asset || {};
    choose(kind, { id: saved.id, assetId: value.assetId, from: 'assets', name: String(value.name || item.name || '').replace(/\.[a-z0-9]+$/i, ''), url: saved.url, duration: item.duration, width: saved.width || item.width, height: saved.height || item.height });
  }
  const edited = () => { try { workSession.capture({ userEdit: true }); } catch { /* The work bar shows its own state. */ } };
  const title = () => { const works = workSession.getState(), id = workSession.getActiveId(); return works.items.find(item => item.id === id)?.title || tr('untitled'); };

  async function api(url, { method = 'GET', body, signal } = {}) {
    return appRequest(url, { method, body: body || undefined, signal: signal || controller?.signal });
  }
  const route = rest => `/api/comfy/environments/${encodeURIComponent(state.env)}/motion/${rest}`;
  const badge = key => { const [label, tone] = BADGE[key] || [key, '']; return `<span class="cmo-badge ${tone}"><i></i>${esc(tr(label))}</span>`; };
  const clock = seconds => { const s = Math.max(0, Math.round(seconds)); const m = Math.floor(s / 60), r = s % 60; return m ? (r ? tr('minSec', { m, s: r }) : tr('min', { n: m })) : tr('secOnly', { s }); };
  // Which way of making is chosen, and the readiness that belongs to it.
  const swapOn = () => state.draft.engine === 'swap';
  const wayCat = () => swapOn() ? (engineOff() ? state.catalog : state.catalog?.swap) : state.catalog;
  const usedSeconds = seconds => swapOn() ? seconds : motionFrames(seconds) / FPS;
  const timeText = seconds => { const s = Math.max(0, Number(seconds) || 0); return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };

  // ComfyUI off is said once, under the composer; this screen reads its catalog again the moment it is on.
  // Whether ComfyUI can take work is kept in one place (comfy-engine.js); this screen reads its catalog again the moment it is on.
  const engineOff = () => engineDown(state.env);
  const caughtUp = () => { if (!host) return; paint(); if (state.catalog?.ready) { if (state.base && !state.look) lookAtBase(); if (state.ref && !state.refLook) lookAtRef(); } };
  onEngineReady(id => { if (host && id === state.env) void refreshCatalog().then(caughtUp); });
  async function refreshCatalog() {
    clearTimeout(catalogTimer);
    useEngine('motion', state.env);
    try { state.catalog = await api(route('catalog')); reportEngine(state.env, 'ready'); }
    catch (error) { const offline = reportEngineError(state.env, error); state.catalog = { ready: false, reason: offline ? '' : error.message, swap: { ready: false } }; }
    // An engine that is off is heard from the shared state; only a failed read tries again here.
    if (!state.catalog?.ready && !engineOff() && host) catalogTimer = setTimeout(async () => { await refreshCatalog(); caughtUp(); }, 5000);
  }
  async function findEnvironment() {
    const data = await api('/api/comfy/environments'), list = Array.isArray(data.items) ? data.items : [];
    state.env = environmentForNewWork(list)?.id || '';
    if (state.env) await refreshCatalog();
  }

  // --- painting: each region is replaced only when its markup changed, so playing videos keep playing ----------------
  function region(name, html) {
    const element = host?.querySelector(`[data-cmo-region="${name}"]`); if (!element) return;
    if (lastHtml[name] === html) return; lastHtml[name] = html; element.innerHTML = html;
    if (name === 'ref' || name === 'base') { measure(element); bindPlayers(); }
    if (name === 'ref') bindRef();
  }
  function paint() {
    if (!host) return;
    if (!host.querySelector('[data-cmo-root]')) {
      lastHtml = {}; placedOnce = false;
      host.innerHTML = `<section class="cmo" data-cmo-root data-cmo-step="empty"><div class="cmo-workbar" data-cmo-workbar></div>
        <div class="cmo-body"><div class="sf-wash cmo-wash" data-sf-wash aria-hidden="true"></div><main class="cmo-main"><div class="cmw" data-cmw>
          <div class="cmw-scene" data-cmw-scene aria-hidden="true"><i class="cmw-beam is-cool" data-beam="ref"></i><i class="cmw-beam is-warm" data-beam="base"></i><i class="cmw-floor"></i><canvas></canvas></div>
          <div class="cmo-notice" data-cmo-region="notice"></div><aside class="cmw-takes" data-cmo-region="takes"></aside>
          <header class="cmw-hello" data-cmw-box="hello" data-cmo-region="hello"></header>
          <section class="cmw-frame cmw-ref" data-cmw-box="ref" data-cmw-drop="ref" data-cmo-region="ref"></section>
          <div class="cmw-flow" data-cmw-box="flow" data-cmo-region="flow"></div>
          <section class="cmw-frame cmw-person" data-cmw-box="person" data-cmw-drop="base" data-cmo-region="base"></section>
          <div class="cmw-making" data-cmw-box="making" data-cmo-region="making" aria-live="polite"></div>
          <div class="cmw-trim" data-cmw-box="trim" data-cmo-region="trim"></div><div class="cmw-pfacts" data-cmw-box="facts" data-cmo-region="facts"></div>
          <div class="cmw-transport" data-cmw-box="transport" data-cmo-region="transport"></div><div class="cmw-acts" data-cmw-box="acts" data-cmo-region="acts"></div>
        </div></main>
        <div class="cmo-dock" data-sf-composer><div data-sf-recipe-slot></div><div class="cmw-line" data-cmo-region="line"></div><div class="cmw-foot" data-cmo-region="bar"></div></div>
        <aside class="cmo-side" data-sf-drawer-panel data-sf-drawer-scroll><div class="sf-drawer-head"><h2>${esc(st('settings'))}</h2><button type="button" class="sf-drawer-close" data-sf-close aria-label="${esc(st('closeSettings'))}" title="${esc(st('closeSettings'))}">${renderIcon('x')}</button></div><div class="cmo-sidein" data-cmo-region="side"></div></aside></div><div data-cmo-region="picker"></div><input type="file" hidden data-file="base" accept="image/png,image/jpeg,image/webp"><input type="file" hidden data-file="ref" accept="video/mp4,video/webm,video/quicktime"></section>`;
      stageFrame.mount(host.querySelector('[data-cmo-root]'));
      motionDeck?.unmount(); motionDeck = mountMotionSettingsDeck(host.querySelector('.cmo-side'));
      benchObserver?.disconnect(); benchObserver = globalThis.ResizeObserver ? new ResizeObserver(() => place()) : null; benchObserver?.observe(host.querySelector('[data-cmw]'));
      scene?.stop(); scene = mountMotionScene(host.querySelector('[data-cmw]'));
    }
    const bar = host.querySelector('[data-cmo-workbar]');
    if (!bar.firstElementChild) bar.innerHTML = workSession.render({ toolsHtml: `<button type="button" class="button sf-toggle" data-sf-toggle="motion" aria-expanded="false">${renderIcon('sliders-horizontal')}<span>${esc(st('settings'))}</span></button>` }); else workSession.paint();
    stageFrame.paint();
    region('notice', notice()); region('hello', hello()); region('ref', refFrame()); region('flow', flow()); region('base', personFrame()); region('making', making());
    region('trim', trim()); region('facts', personFacts()); region('takes', takesRow()); region('transport', transport()); region('acts', actions());
    region('line', line()); region('bar', footer()); region('side', side()); paintRecipe(); region('picker', state.picker ? picker() : '');
    place(); syncPlayers(stepNow());
  }
  function paintRecipe() {
    const d = state.draft, swap = swapOn(), cat = wayCat();
    const chips = [
      { section: 'way', label: tr(swap ? 'waySwap' : 'wayMove'), strong: true, dot: cat?.ready ? '#7cc4ff' : '#8a8a92' },
      { section: 'engine', label: swap ? 'H3 Ref2VA' : 'SCAIL-2', value: '' },
      { section: swap ? 'size' : 'engine', label: swap ? tr(d.swapPace === 'fast' ? 'paceFast' : 'paceDetail') : tr(d.quality === 'quality' ? 'quality' : 'fast') },
      swap ? null : { section: 'size', label: `${d.width} × ${d.height}` },
      { section: 'size', label: `${Math.round(usedSeconds(d.seconds) * 10) / 10} s` },
      { section: 'save', label: 'MP4' }
    ];
    paintStageRecipe(host?.querySelector('[data-sf-recipe-slot]'), renderStageRecipe({ chips, allLabel: st('allSettings'), esc }));
    const done = state.job?.status === 'done' ? state.job : null;
    paintStageWash(host?.querySelector('[data-sf-wash]'), done ? route(`jobs/${done.id}/thumb`) : '');
  }
  const gb = bytes => `${(bytes / 1e9).toFixed(bytes > 1e10 ? 0 : 1)} GB`;
  const hub = componentIds => navigate('comfy', modelHubTarget({ environmentId: state.env, bundleId: wayCat()?.bundleId || 'scail-2', returnTo: 'composer/motion', ...(componentIds ? { componentIds } : {}) }));
  // What is missing before anything can be made, and the one place to fix it.
  function notice() {
    const cat = wayCat(); if (!cat || cat.ready) return '';
    if (engineOff()) return ''; // said once, under the composer
    if (cat.missingModels?.length) {
      const total = cat.missingModels.reduce((sum, row) => sum + (row.bytes || 0), 0);
      return `<div class="cmo-noticebox"><div><b>${esc(tr('nModels'))}</b><p>${esc(tr('nModelsHelp'))}</p><ul>${cat.missingModels.map(row => `<li>${esc(row.label)}<span>${esc(gb(row.bytes || 0))}</span></li>`).join('')}</ul></div>
        <div class="cmo-acts"><button type="button" class="cmo-btn" data-act="recheck">${esc(tr('nCheck'))}</button><button type="button" class="cmo-btn primary" data-act="hub">${esc(tr('nGet', { size: gb(total) }))}</button></div></div>`;
    }
    if (cat.relay) return `<div class="cmo-noticebox"><div><b>${esc(tr('nRelay'))}</b><p>${esc(tr('nRelayHelp'))}</p></div><div class="cmo-acts"><button type="button" class="cmo-btn" data-act="recheck">${esc(tr('nCheck'))}</button><a class="cmo-btn primary" href="${esc(cat.relay.repository)}" target="_blank" rel="noopener noreferrer">${esc(tr('nRelayOpen'))}</a></div></div>`;
    if (cat.missingNodes?.length) return `<div class="cmo-noticebox"><div><b>${esc(tr('nNodes'))}</b><p>${esc(tr('nNodesHelp', { nodes: cat.missingNodes.join(', ') }))}</p></div><div class="cmo-acts"><button type="button" class="cmo-btn primary" data-act="updates">${esc(tr('nUpdate'))}</button></div></div>`;
    return `<div class="cmo-noticebox"><div><b>${esc(cat.reason || '')}</b></div><div class="cmo-acts"><button type="button" class="cmo-btn" data-act="recheck">${esc(tr('nCheck'))}</button></div></div>`;
  }
  // --- the workbench: the reference and the person stand on the stage; between steps they only move -----------------
  // empty: an input is missing · prep: both chosen, the stretch is picked under the reference
  // running: same places, the person frame shows the making · result: the person frame plays the result beside the cut followed.
  function stepNow() {
    const job = state.job, running = job && ['queued', 'running'].includes(job.status);
    if (job && !state.bench && !running) return 'result';
    if (!state.base || !state.ref) return 'empty';
    return running && !state.bench ? 'running' : 'prep';
  }
  const ic = (name, size = 16) => renderIcon(name, { size });
  const pickButtons = (kind, main) => (kind === 'ref' ? ['search', 'assets', 'computer'] : ['assets', 'computer']).map(tab =>
    `<button type="button" class="cmw-way${tab === main ? ' main' : ''}" data-pick="${kind}" data-tab="${tab}">${ic({ search: 'search', assets: 'folder-open', computer: 'upload' }[tab])}<span>${esc(tr(tab === 'search' ? 'findOutside' : tab))}</span></button>`).join('');
  const toolButtons = kind => [...(kind === 'ref' ? [['search', 'search', 'findOutside']] : []), ['assets', 'folder-open', 'tAssets'], ['computer', 'upload', 'tComputer']]
    .map(([tab, name, label]) => `<button type="button" data-pick="${kind}" data-tab="${tab}" title="${esc(tr(label))}" aria-label="${esc(tr(label))}">${ic(name)}</button>`).join('')
    + `<button type="button" data-act="remove-${kind}" title="${esc(tr('remove'))}" aria-label="${esc(tr('remove'))}">${ic('x')}</button>`;
  function emptyFrame(kind) {
    const swap = swapOn(), uploading = state.uploading === kind;
    const title = kind === 'ref' ? tr(swap ? 'refEmptySwap' : 'refEmpty') : tr(swap ? 'basePerson' : 'baseEmpty');
    const help = kind === 'ref' ? tr(swap ? 'refEmptySwapHelp' : 'refEmptyHelp') : tr(swap ? 'baseEmptySwapHelp' : 'baseEmptyHelp');
    // No frame: the place stands open under its light (the figure is drawn by the stage), named on the floor with its ways in.
    return `<div class="cmw-empty cmw-spotlabel"><h3>${esc(title)}</h3><p>${esc(help)}</p>${uploading ? `<p class="cmw-busy"><i class="cmo-spin"></i>${esc(tr('uploading'))}</p>`
      : `<div class="cmw-ways">${pickButtons(kind, kind === 'ref' ? 'search' : 'assets')}</div><p class="cmw-drop">${esc(tr(kind === 'ref' ? 'dropRef' : 'dropBase'))}</p>`}</div>`;
  }
  function refFrame() {
    const ref = state.ref, job = state.job; if (!ref) return emptyFrame('ref');
    const duration = ref.duration || state.refLook?.duration || 0, mine = job && job.referenceSourceId === ref.id;
    const info = [ref.name, duration ? `${duration.toFixed(1)}${tr('sec')}` : '', ref.width ? `${ref.width}×${ref.height}` : ''].filter(Boolean).join(' · ');
    const prepared = job?.prepared ? `<video class="cmw-media cmw-prepared" src="${esc(route(`jobs/${job.id}/prepared`))}" muted loop playsinline preload="auto" data-player="ref" data-aspect="prepared"></video>` : '';
    const vw = ref.width || state.refLook?.width, vh = ref.height || state.refLook?.height, crop = mine && job.crop && vw && vh ? job.crop : null;
    const cut = crop ? `<div class="cmw-crop" style="left:${(crop.x / vw * 100).toFixed(2)}%;top:${(crop.y / vh * 100).toFixed(2)}%;width:${(crop.w / vw * 100).toFixed(2)}%;height:${(crop.h / vh * 100).toFixed(2)}%"><span>${esc(tr('cropLabel'))}</span></div>` : '';
    return `<video class="cmw-media" src="${esc(ref.url)}" muted playsinline autoplay preload="auto" data-refvideo data-aspect="ref"></video>${prepared}${cut}
      <div class="cmw-tag"><b>${esc(tr('ref'))}</b><span>${esc(info)}</span></div><div class="cmw-tools">${toolButtons('ref')}</div>
      <span class="cmw-cap">${esc(tr(job?.prepared ? 'refCaptionDone' : 'refCaption'))}</span>`;
  }
  function personFrame() {
    const base = state.base, look = state.look, job = state.job, done = job?.status === 'done';
    const result = done ? `<video class="cmw-media cmw-result" src="${esc(route(`jobs/${job.id}/file`))}" muted loop playsinline preload="auto" data-player="result" data-aspect="result"></video>` : '';
    const took = done && job.startedAt && job.finishedAt ? (Date.parse(job.finishedAt) - Date.parse(job.startedAt)) / 1000 : 0;
    const failed = job && !done && !['queued', 'running'].includes(job.status) ? `<div class="cmw-fail"><b>${esc(job.status === 'stopped' ? tr('stopped') : tr('failed'))}</b>${job.status === 'stopped' ? '' : `<p>${esc(job.error || '')}</p>`}</div>` : '';
    const caption = done ? `<span class="cmw-cap">${esc(tr('resultCaption', { s: job.result?.seconds ?? '', t: clock(took) }))}</span>` : '';
    if (!base) return `${emptyFrame('base')}${result}${failed}${caption}`;
    return `<img class="cmw-media cmw-base" src="${esc(base.url)}" alt="" data-aspect="base">${result}${failed}
      <div class="cmw-tag"><b>${esc(tr(swapOn() ? 'basePerson' : 'base'))}</b>${look?.framing ? `<span>${esc(tr(look.framing))}</span>` : ''}</div><div class="cmw-tools">${toolButtons('base')}</div>${caption}`;
  }
  // The making shows on the person frame: what is done, what runs now and about how long is left.
  function making() {
    const job = state.job; if (!job || !['queued', 'running'].includes(job.status)) return '';
    const total = job.engine === 'swap' ? estimateSwapSeconds(job.seconds, job.options?.tune?.windowFrames ? 'fast' : 'detail') : estimateSeconds(job.seconds, job.quality);
    const passed = job.startedAt ? (Date.now() - Date.parse(job.startedAt)) / 1000 : 0, left = Math.max(0, total - passed);
    const rows = steps(), doneRows = (rows.match(/cmo-st done|cmo-st skip/g) || []).length, allRows = (rows.match(/class="cmo-st /g) || []).length || 1;
    return `<div class="cmw-mk"><h4>${esc(tr('makingTitle'))}<small>${esc(left > 5 ? tr('timeLeft', { t: clock(left) }) : tr('almostDone'))}</small></h4>
      <div class="cmw-bar"><i style="width:${Math.round(Math.max(.06, doneRows / allRows) * 100)}%"></i></div>${rows}</div>`;
  }
  function flow() {
    return `<svg viewBox="0 0 90 24" preserveAspectRatio="none" aria-hidden="true"><path class="cmw-line" d="M4 12H78"/><path class="cmw-head" d="M78 6l9 6-9 6z"/></svg><small>${esc(tr(swapOn() ? 'flowSwap' : 'flowMove'))}</small>`;
  }
  function hello() {
    return `<em>${esc(tr('helloKicker'))}</em><h2>${esc(tr(swapOn() ? 'helloTitleSwap' : 'helloTitle'))}</h2><p>${esc(tr(swapOn() ? 'helloHelpSwap' : 'helloHelp'))}</p>`;
  }
  // The stretch is picked under the reference: the window moves along the strip, the length steps up and down beside it.
  function trim() {
    const ref = state.ref, d = state.draft, look = state.refLook; if (!ref) return '';
    const duration = ref.duration || look?.duration || 0, seconds = usedSeconds(d.seconds), end = duration ? Math.min(duration, d.start + seconds) : d.start + seconds;
    const w = duration ? Math.min(1, Math.max(.02, (end - d.start) / duration)) : 1, x = duration ? d.start / duration : 0;
    const strip = route(`strip/${encodeURIComponent(ref.id)}`);
    const win = `<div class="cmw-win" data-sel style="left:${(x * 100).toFixed(3)}%;width:${(w * 100).toFixed(3)}%;background-image:url('${esc(strip)}');background-size:${(100 / w).toFixed(3)}% 100%;background-position:${w < 1 ? (x / (1 - w) * 100).toFixed(3) : 0}% 0"><i class="cmw-ph" data-ph></i></div>`;
    const canDown = Boolean(nextLength(-1)), canUp = Boolean(nextLength(1));
    const smallPerson = swapOn() && !look?.loading && look?.body?.h > 0 && look.body.h < 0.75;
    const badges = look?.loading ? `<span class="cmw-quiet">${esc(tr('lookingRef'))}</span>` : (look?.badges || []).filter(key => SHOWN.includes(key)).map(badge).join('')
      + (smallPerson ? `<span class="cmo-badge warn"><i></i>${esc(tr('smallPerson', { p: Math.round(look.body.h * 100) }))}</span>` : '');
    const src = ref.source, site = { pixabay: 'Pixabay', coverr: 'Coverr', pexels: 'Pexels' }[src?.site] || src?.site;
    return `<div class="cmw-strip" data-strip><img src="${esc(strip)}" alt="" draggable="false">${duration ? win : ''}</div>
      <div class="cmw-trimrow"><span>${esc(tr('stretch'))} <b>${d.start.toFixed(1)} – ${end.toFixed(1)}${esc(tr('sec'))}</b></span><span class="cmw-sp"></span>
        <span class="cmw-len"><span>${esc(tr('length'))}</span><button type="button" data-act="len" data-dir="-1" ${canDown ? '' : 'disabled'} aria-label="${esc(tr('shorter'))}">−</button><b>${esc(swapOn() ? `${d.seconds}${tr('sec')}` : `${seconds.toFixed(1)}${tr('sec')}`)}</b><button type="button" data-act="len" data-dir="1" ${canUp ? '' : 'disabled'} aria-label="${esc(tr('longer'))}">+</button></span></div>
      <div class="cmw-facts">${badges}</div>
      ${src ? `<p class="cmw-src">${esc(tr('sourceLine', { site, id: src.id }))}${src.author ? ` · ${esc(tr('uploader', { name: src.author }))}` : ''} · ${esc(src.license || '')}${src.page ? ` · <a href="${esc(src.page)}" target="_blank" rel="noopener noreferrer">${esc(tr('page'))}</a>` : ''}</p>` : ''}`;
  }
  function personFacts() {
    const look = state.look; if (!state.base || !look) return '';
    if (look.loading) return `<span class="cmw-quiet">${esc(tr('looking'))}</span>`;
    if (look.error) return `<span class="cmo-badge bad"><i></i>${esc(look.error)}</span>`;
    const small = look.badges?.includes('faceSmall');
    return look.badges.map(badge).join('') + (small ? `<p class="cmw-note">${esc(tr(swapOn() ? 'basePersonNote' : 'baseNote'))}</p>` : '');
  }
  function transport() {
    const job = state.job; if (job?.status !== 'done') return '';
    const single = state.view === 'single';
    return `<button type="button" class="cmw-play" data-act="play" aria-label="${esc(tr(state.playing ? 'pause' : 'play'))}" title="${esc(tr(state.playing ? 'pause' : 'play'))}">${state.playing ? '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>' : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>'}</button>
      <span class="cmw-time" data-time>0:00.0 / ${timeText(job.result?.seconds)}</span><div class="cmw-scrub" data-scrub role="slider" tabindex="0" aria-label="${esc(tr('seek'))}" aria-valuemin="0" aria-valuemax="${Number(job.result?.seconds) || 0}" aria-valuenow="0"><i data-scrubbed></i></div>
      <div class="cmw-seg"><button type="button" class="${single ? '' : 'on'}" data-view="pair">${esc(tr('pair'))}</button><button type="button" class="${single ? 'on' : ''}" data-view="single">${esc(tr('single'))}</button></div>
      <div class="cmw-seg"><button type="button" data-act="loop" class="${state.loop ? 'on' : ''}" aria-pressed="${state.loop}">${esc(tr('loop'))}</button></div>`;
  }
  function actions() {
    const job = state.job; if (!job) return '';
    const done = job.status === 'done';
    const warnings = (job.warnings || []).map(key => `<span class="cmo-badge warn"><i></i>${esc(tr('w' + key[0].toUpperCase() + key.slice(1)))}</span>`).join('');
    return `${done ? `<button type="button" class="cmw-act saved" data-act="save-asset">${ic('check')}<span>${esc(tr('savedOpen'))}</span></button>` : ''}
      ${done && job.result?.assetId && sendVideo ? `<button type="button" class="cmw-act" data-act="send-video">${ic('video')}<span>${esc(tr('sendVideo'))}</span></button>` : ''}
      <button type="button" class="cmw-act" data-act="reuse">${ic('rotate-ccw')}<span>${esc(tr('useSettings'))}</span></button>
      <button type="button" class="cmw-act" data-act="bench">${ic('pencil')}<span>${esc(tr('editInputs'))}</span></button><hr>
      <button type="button" class="cmw-act${state.showSteps ? ' on' : ''}" data-act="steps" aria-expanded="${Boolean(state.showSteps)}">${ic('list')}<span>${esc(tr('steps'))}</span></button>
      ${warnings ? `<div class="cmw-warns">${warnings}</div>` : ''}${state.showSteps ? `<div class="cmw-steps">${steps()}</div>` : ''}`;
  }
  // The composer's middle line: what goes in, as two pills; pressing one brings the workbench back.
  function line() {
    const ref = state.ref, base = state.base, d = state.draft, look = state.look;
    const end = ref ? Math.min(ref.duration || state.refLook?.duration || Infinity, d.start + usedSeconds(d.seconds)) : 0;
    const refPill = ref ? `<span class="cmw-pill" data-act="bench" role="button" tabindex="0" title="${esc(ref.name || '')}"><img src="${esc(route(`strip/${encodeURIComponent(ref.id)}`))}" alt=""><b>${esc(ref.name || tr('ref'))}</b><em>${d.start.toFixed(1)}–${end.toFixed(1)}${esc(tr('sec'))}</em><button type="button" class="cmw-x" data-act="remove-ref" title="${esc(tr('remove'))}" aria-label="${esc(tr('remove'))}">${ic('x', 13)}</button></span>`
      : `<button type="button" class="cmw-pill add" data-pick="ref" data-tab="search">＋ ${esc(tr(swapOn() ? 'refEmptySwap' : 'refEmpty'))}</button>`;
    const basePill = base ? `<span class="cmw-pill tall" data-act="bench" role="button" tabindex="0" title="${esc(base.name || '')}"><img src="${esc(base.url)}" alt=""><b>${esc(tr(swapOn() ? 'basePerson' : 'base'))}</b>${look?.framing ? `<em>${esc(tr(look.framing))}</em>` : ''}<button type="button" class="cmw-x" data-act="remove-base" title="${esc(tr('remove'))}" aria-label="${esc(tr('remove'))}">${ic('x', 13)}</button></span>`
      : `<button type="button" class="cmw-pill add" data-pick="base" data-tab="assets">＋ ${esc(tr(swapOn() ? 'basePerson' : 'baseEmpty'))}</button>`;
    return `${refPill}<span class="cmw-arrow" aria-hidden="true">→</span>${basePill}`;
  }
  function footer() {
    const d = state.draft, running = state.takes.find(take => ['queued', 'running'].includes(take.status)), ready = Boolean(wayCat()?.ready);
    const seconds = swapOn() ? d.seconds : Math.round(motionFrames(d.seconds) / FPS * 10) / 10;
    const total = swapOn() ? estimateSwapSeconds(d.seconds, d.swapPace) : estimateSeconds(d.seconds, d.quality);
    const text = state.error ? `<span class="cmo-error">${esc(state.error)}</span>`
      : running ? ''
      : state.base && state.ref ? `<span class="cmw-est">${tr('estShort', { s: `<b>${seconds}${esc(tr('sec'))}</b>`, m: `<b>${esc(clock(total))}</b>` })}</span>`
      : `<span class="cmw-est">${esc(tr('footEmpty'))}</span>`;
    return `${text}${running ? `<button type="button" class="cmw-stop" data-act="stop" data-stop="${esc(running.id)}">${esc(tr('stop'))}</button>` : ''}<button type="button" class="cmo-make" data-act="make" ${!ready || running || state.busy || !state.base || !state.ref ? 'disabled' : ''}>${esc(running ? tr('makingShort') : tr('make'))}</button>`;
  }

  // --- placing the frames --------------------------------------------------------------------------------------------
  const aspectOf = (width, height) => width > 0 && height > 0 ? width / height : 0;
  function aspects() {
    const m = state.measured, job = state.job, ref = state.ref, base = state.base;
    const refAr = m.ref || aspectOf(ref?.width || state.refLook?.width, ref?.height || state.refLook?.height);
    const result = m.result || (job?.engine === 'swap' ? 0 : aspectOf(job?.width, job?.height));
    return { ref: refAr, base: m.base || aspectOf(base?.width, base?.height), result, prepared: job?.prepared ? (m.prepared || result) : refAr };
  }
  let placedOnce = false;
  function place() {
    const bench = host?.querySelector('[data-cmw]'), root = host?.querySelector('[data-cmo-root]'); if (!bench || !root) return;
    const step = stepNow(); root.dataset.cmoStep = step;
    const notice = host.querySelector('[data-cmo-region="notice"]'), extra = notice?.firstElementChild ? notice.offsetHeight + 12 : 0;
    const layout = motionStageLayout({ width: bench.clientWidth, height: bench.clientHeight - extra, step, aspects: aspects(), takes: state.takes.length > 0 || Boolean(host.querySelector('.cmw-takes')?.firstElementChild), single: state.view === 'single', hasRef: Boolean(state.ref), hasBase: Boolean(state.base) });
    if (!placedOnce) bench.classList.add('is-still');
    for (const element of bench.querySelectorAll('[data-cmw-box]')) {
      const b = layout[element.dataset.cmwBox]; if (!b) continue;
      const sized = ['ref', 'person', 'making', 'flow'].includes(element.dataset.cmwBox);
      Object.assign(element.style, { left: `${b.x}px`, top: `${b.y + extra}px`, width: `${b.w}px`, ...(sized ? { height: `${b.h}px` } : {}) });
    }
    if (!placedOnce) { placedOnce = true; requestAnimationFrame(() => requestAnimationFrame(() => bench.classList.remove('is-still'))); }
    scene?.update(step);
  }
  // Media tell their own shape once loaded; the frames then take it.
  function measure(root) {
    for (const media of root.querySelectorAll('[data-aspect]')) {
      const key = media.dataset.aspect, take = () => { const ar = aspectOf(media.videoWidth || media.naturalWidth, media.videoHeight || media.naturalHeight); if (ar && Math.abs((state.measured[key] || 0) - ar) > 0.001) { state.measured[key] = ar; place(); } };
      if (media.tagName === 'IMG') { if (media.complete) take(); else media.addEventListener('load', take, { once: true }); }
      else if (media.readyState >= 1) take(); else media.addEventListener('loadedmetadata', take, { once: true });
    }
  }
  // The reference plays only inside the chosen stretch, with the playhead running through the window.
  function bindRef() {
    const video = host?.querySelector('[data-refvideo]'); if (!video) return;
    const loopStretch = () => {
      const d = state.draft, start = d.start, end = start + usedSeconds(d.seconds);
      if (video.currentTime < start - 0.05 || video.currentTime > end) video.currentTime = start;
      const ph = host?.querySelector('[data-ph]'); if (ph) ph.style.left = `${Math.max(0, Math.min(100, (video.currentTime - start) / Math.max(0.1, end - start) * 100))}%`;
    };
    video.addEventListener('loadedmetadata', () => { video.currentTime = state.draft.start; });
    video.addEventListener('timeupdate', loopStretch);
    video.addEventListener('ended', () => { video.currentTime = state.draft.start; video.play().catch(() => {}); });
  }
  // The next length up or down that still fits inside the reference.
  function nextLength(dir) {
    const d = state.draft, lengths = swapOn() ? SWAP_LENGTHS : LENGTHS, duration = state.ref?.duration || state.refLook?.duration || 0;
    const next = dir > 0 ? lengths.find(value => value > d.seconds + 0.05) : [...lengths].reverse().find(value => value < d.seconds - 0.05);
    return next && (!duration || usedSeconds(next) <= duration + 0.05) ? next : 0;
  }
  // The two videos play as one: the result leads and the reference follows it. Bound once per video element.
  function bindPlayers() {
    const result = host.querySelector('[data-player="result"]'), ref = () => host?.querySelector('[data-player="ref"]');
    for (const video of [result, ref()]) if (video) video.loop = state.loop;
    if (!result || result.dataset.bound) return;
    result.dataset.bound = '1';
    result.addEventListener('timeupdate', () => {
      const label = host?.querySelector('[data-time]'); if (label) label.textContent = `${timeText(result.currentTime)} / ${timeText(result.duration)}`;
      const fill = host?.querySelector('[data-scrubbed]'); if (fill && result.duration) fill.style.width = `${result.currentTime / result.duration * 100}%`;
      const other = ref(); if (other && Math.abs(other.currentTime - result.currentTime) > 0.15 && other.duration >= result.currentTime) other.currentTime = result.currentTime;
    });
    result.addEventListener('ended', () => { ref()?.pause(); state.playing = false; region('transport', transport()); });
  }
  // Only what is on the stage plays: the reference while preparing, the pair at the result.
  function syncPlayers(step) {
    const refVideo = host?.querySelector('[data-refvideo]');
    if (refVideo) { if (step === 'result') refVideo.pause(); else refVideo.play().catch(() => {}); }
    for (const video of host?.querySelectorAll('[data-player]') || []) { if (step === 'result' && state.playing) video.play().catch(() => {}); else video.pause(); }
  }
  // A new work has no takes yet: the rail lists the other Motion works that made something, to open them again.
  function otherWorks() {
    const here = workSession.getActiveId();
    return workSession.getRecentItems().filter(item => item.id !== here && item.snapshot?.jobId).slice(0, 8);
  }
  function takesRow() {
    if (!state.takes.length) {
      const others = state.env ? otherWorks() : []; if (!others.length) return '';
      const when = item => { const time = Date.parse(item.updatedAt || item.createdAt || ''); return time ? new Date(time).toLocaleDateString(lang() === 'ko' ? 'ko-KR' : 'en-US', { month: 'numeric', day: 'numeric' }) : ''; };
      return `<p class="cmw-otherhead">${esc(tr('others'))}</p><div class="cmo-takelist">${others.map(item => {
        const title = String(item.title || workText('untitled')), label = tr('othersOpen', { title, date: when(item) });
        return `<button type="button" class="cmo-take is-other" data-work-action="choose" data-work-id="${esc(item.id)}" title="${esc(label)}" aria-label="${esc(label)}"><span class="cmo-otherpic" style="background-image:url('${esc(route(`jobs/${encodeURIComponent(item.snapshot.jobId)}/thumb`))}')"></span></button>`;
      }).join('')}</div>`;
    }
    const cards = state.takes.map((take, index) => {
      const running = ['queued', 'running'].includes(take.status), done = take.status === 'done';
      const seconds = take.result?.seconds ?? (take.engine === 'swap' ? take.seconds : Math.round(motionFrames(take.seconds) / FPS * 10) / 10);
      const took = take.startedAt && take.finishedAt ? clock((Date.parse(take.finishedAt) - Date.parse(take.startedAt)) / 1000) : '';
      const picture = done ? `<img src="${esc(route(`jobs/${take.id}/thumb`))}" alt="" loading="lazy">` : `<span class="cmo-takeph">${running ? '<i class="cmo-spin"></i>' : ''}<em>${esc(tr(running ? 'takeRunning' : take.status === 'stopped' ? 'takeStopped' : 'takeFailed'))}</em></span>`;
      return `<div class="cmo-take ${take.id === state.job?.id ? 'on' : ''}" data-take="${esc(take.id)}" role="button" tabindex="0" title="${esc(take.error || `${t('createStage.take', { number: state.takes.length - index })} · ${seconds}${tr('sec')}`)}">${picture}
        <span class="cmo-takeinfo"><b>${esc(t('createStage.take', { number: state.takes.length - index }))} · ${esc(tr('takeLine', { s: seconds, mode: tr(take.engine === 'swap' ? 'h3Short' : take.quality === 'quality' ? 'qualityShort' : 'fastShort') }))}</b><small>${esc(new Date(take.createdAt).toLocaleString(lang() === 'ko' ? 'ko-KR' : 'en-US', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }))}${took ? ' · ' + esc(took) : ''}</small></span>
        <button type="button" class="cmo-takex" data-remove-take="${esc(take.id)}" title="${esc(tr('removeTake'))}" aria-label="${esc(tr('removeTake'))}">✕</button></div>`;
    }).join('');
    return `<div class="cmo-takeshead"><b>${esc(tr('takes'))}</b><span>${esc(tr('takesHint', { n: state.takes.length }))}</span></div><div class="cmo-takelist">${cards}</div>`;
  }
  // The swap way has its own short list: cut, follow the person, swap, sound.
  function swapSteps(job) {
    const stepOf = id => job?.steps?.find(row => row.id === id);
    const icon = status => ({ done: 'done', running: 'run', failed: 'bad', skipped: 'skip', waiting: 'wait' })[status] || 'wait';
    const took = row => row?.startedAt && row?.finishedAt ? clock((Date.parse(row.finishedAt) - Date.parse(row.startedAt)) / 1000) : '';
    const row = (status, label, note, ai, time) => `<div class="cmo-st ${icon(status)}"><span class="i"></span><div><b>${esc(label)}${ai ? `<em>${esc(tr('localAi'))}</em>` : ''}</b>${note ? `<p>${esc(note)}</p>` : ''}</div><span class="t">${esc(time || (['done', 'skipped'].includes(status) ? '-' : ''))}</span></div>`;
    const prepare = stepOf('prepare'), generate = stepOf('generate'), sound = stepOf('sound');
    const seconds = job?.seconds ?? state.draft.seconds, soundOn = job ? job.options?.sound : state.draft.options.sound;
    const soundNote = !soundOn ? tr('x4off') : sound?.status === 'skipped' ? tr('x4none') : '';
    return `<h3>${esc(tr('steps'))}</h3><div class="cmo-sub cmo-stepsub">${esc(tr('stepsHint', { ai: '\u0000' })).replace('\u0000', `<span class="cmo-ai">${esc(tr('localAi'))}</span>`)}</div>`
      + row(prepare?.status || 'wait', tr('x1'), tr('x1n', { s: seconds }), false, took(prepare))
      + row(generate?.status || 'wait', tr('x2'), tr('x2n'), true, '')
      + row(generate?.status || 'wait', tr('x3'), [tr('x3n'), generate?.status === 'running' && generate.detail?.pieces > 1 ? tr('x3piece', { i: generate.detail.piece, n: generate.detail.pieces }) : Math.ceil(seconds / 15 - 1e-9) > 1 ? tr('x3pieces', { n: Math.ceil(seconds / 15 - 1e-9) }) : ''].filter(Boolean).join(' · '), false, took(generate))
      + row(!soundOn ? 'skipped' : sound?.status || 'wait', tr('x4'), soundNote, false, took(sound));
  }
  function steps() {
    if (state.job ? state.job.engine === 'swap' : swapOn()) return swapSteps(state.job);
    const job = state.job, a = job?.analysis || {}, t = job?.timings || {}, stepOf = id => job?.steps?.find(row => row.id === id)?.status || 'wait';
    const s = { analyze: stepOf('analyze'), prepare: stepOf('prepare'), generate: stepOf('generate') };
    const icon = status => ({ done: 'done', running: 'run', failed: 'bad', skipped: 'skip', skip: 'skip', warn: 'warn', waiting: 'wait', wait: 'wait' })[status] || 'wait';
    const row = (status, label, note, ai, time) => `<div class="cmo-st ${icon(status)}"><span class="i"></span><div><b>${esc(label)}${ai ? `<em>${esc(tr('localAi'))}</em>` : ''}</b>${note ? `<p>${esc(note)}</p>` : ''}</div><span class="t">${esc(time || (['done', 'skip', 'skipped', 'warn'].includes(status) ? '-' : ''))}</span></div>`;
    const pieces = job?.result?.pieces || job?.steps?.find(item => item.id === 'generate')?.detail?.pieces || motionPieces(state.draft.seconds);
    const generate = job?.steps?.find(item => item.id === 'generate'), genTime = generate?.startedAt && generate?.finishedAt ? (Date.parse(generate.finishedAt) - Date.parse(generate.startedAt)) / 1000 : 0;
    const people = state.refLook?.people || (a.others ? 2 : 1);
    const face = a.baseFace || state.look?.face, facePct = face ? Math.round(face.h * 100) : 0, faceSmall = face && face.h < 0.07;
    const lookDone = Boolean(settled(state.look)), frameOn = job ? job.options?.frame : state.draft.options.frame, facesOn = job ? job.options?.faces : state.draft.options.faces;
    const frameNote = !job ? '' : !frameOn ? tr('s3off') : job.crop ? (job.crop.by === 'movement' ? tr('s3fit', { w: job.crop.w, h: job.crop.h }) : tr('s3same')) + ' · ' + tr(a.others ? 'othersOut' : 'noOthers') : '';
    const rows = [
      row(job ? s.analyze : lookDone ? 'done' : 'wait', tr('s1'), lookDone || a.basePerson ? tr('s1n', { n: 1 }) : '', true, t.analyze ? clock(t.analyze) : ''),
      row(face ? (faceSmall ? 'warn' : 'done') : 'wait', tr('s2'), face ? tr('s2n', { p: facePct, v: tr(faceSmall ? 'small' : 'enough') }) : '', false, ''),
      row(!frameOn ? 'skip' : !job ? 'wait' : job.crop || s.prepare === 'done' ? 'done' : s.analyze === 'done' ? 'running' : 'wait', tr('s3'), frameNote, true, t.frame ? clock(t.frame) : ''),
      row(!facesOn ? 'skip' : !job ? 'wait' : job.facesBlurred ? 'done' : s.prepare === 'done' ? 'skip' : s.analyze === 'done' ? 'running' : 'wait', tr('s4'),
        !job ? '' : job.facesBlurred ? tr('s4n', { n: a.blurFrames ?? 0, total: a.totalFrames ?? 0 }) : s.prepare === 'done' && facesOn ? tr('s4none') : '', true, t.blur ? clock(t.blur) : ''),
      row(job ? s.generate : 'wait', tr('s5'), job && s.generate !== 'wait' ? tr('s5n', { n: people }) : '', true, ''),
      row(job ? s.generate : 'wait', tr('s6'), tr('s6n', { mode: tr((job?.quality || state.draft.quality) === 'quality' ? 'qualityMode' : 'fastMode') }), false, genTime ? clock(genTime) : ''),
      row(job && pieces > 1 ? s.generate : 'wait', tr('s7'), pieces > 1 ? tr('s7many', { n: pieces }) : tr('s7n'), false, ''),
    ];
    return `<h3>${esc(tr('steps'))}</h3><div class="cmo-sub cmo-stepsub">${esc(tr('stepsHint', { ai: '\u0000' })).replace('\u0000', `<span class="cmo-ai">${esc(tr('localAi'))}</span>`)}</div>${rows.join('')}`;
  }
  function side() {
    const d = state.draft, cat = wayCat(), ready = Boolean(cat?.ready), seconds = usedSeconds(d.seconds), swap = swapOn();
    const seg = (name, items, value) => `<div class="cmo-seg">${items.map(([id, label]) => `<button type="button" class="${id === value ? 'on' : ''}" data-seg="${name}" data-value="${id}" aria-pressed="${id === value}">${esc(label)}</button>`).join('')}</div>`;
    const toggle = (name, label, hint) => `<label class="cmo-tg"><input type="checkbox" data-opt="${name}" ${d.options[name] ? 'checked' : ''}><span class="cmo-sw"></span><span><b>${esc(label)}</b><small>${esc(hint)}</small></span></label>`;
    const known = LENGTHS.some(value => Math.abs(value - d.seconds) < 0.05);
    const wayIcon = { scail: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="4.5" r="2"/><path d="M12 7.5v6l-3 6M12 13.5l3 6M7.5 10.5l4.5-1.5 4.5 1.5"/><path d="M3.5 8.5h2M2.5 12h2.5M3.5 15.5h2" opacity=".55"/></svg>',
      swap: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2.5" opacity=".55"/><circle cx="12" cy="9.5" r="2"/><path d="M8.5 16.5c.6-2 1.9-3 3.5-3s2.9 1 3.5 3"/><path d="M17.5 2.5l2 1.5-2 1.5M6.5 21.5l-2-1.5 2-1.5" opacity=".9"/></svg>' };
    const way = `<div class="cmo-sec"><h4>${esc(tr('way'))}</h4><div class="cmo-ways" role="radiogroup" aria-label="${esc(tr('way'))}">${[['scail', 'wayMove', 'wayMoveHint'], ['swap', 'waySwap', 'waySwapHint']].map(([id, title, hint]) => { const on = (swap ? 'swap' : 'scail') === id; return `<button type="button" role="radio" class="cmo-way${on ? ' on' : ''}" data-seg="engine" data-value="${id}" aria-checked="${on}"><span class="cmo-way-i">${wayIcon[id]}</span><span class="cmo-way-t"><b>${esc(tr(title))}</b><small>${esc(tr(hint))}</small></span><span class="cmo-way-dot"></span></button>`; }).join('')}</div></div>`;
    if (swap) {
      const swapKnown = SWAP_LENGTHS.includes(d.seconds);
      return way + `<div class="cmo-sec"><h4>${esc(tr('engine'))} <span class="cmo-ready ${ready ? '' : 'off'}">${esc(ready ? tr('ready') : tr('notReady'))}</span></h4>
        <div class="cmo-f"><div class="cmo-inp">${esc(tr('swapEngine'))}</div></div><p class="cmo-spec">${esc(tr('swapSpec'))}</p>${!ready && cat?.reason ? `<p class="cmo-muted">${esc(cat.reason)}</p>` : ''}</div>
      <div class="cmo-sec"><h4>${esc(tr('sizeTitle'))}</h4>
        <div class="cmo-two"><div class="cmo-f"><label>${esc(tr('length'))}</label><select class="cmo-inp" data-num="seconds">${SWAP_LENGTHS.map(value => `<option value="${value}" ${value === d.seconds ? 'selected' : ''}>${esc(tr('swapLength', { s: value, f: value * FPS }))}</option>`).join('')}${swapKnown ? '' : `<option selected value="${d.seconds}">${esc(tr('swapLength', { s: d.seconds, f: Math.round(d.seconds * FPS) }))}</option>`}</select></div>
          <div class="cmo-f"><label>${esc(tr('fps'))}</label><div class="cmo-inp">24</div></div></div>
        <div class="cmo-f"><label>${esc(tr('pace'))}</label>${seg('swapPace', [['detail', tr('paceDetail')], ['fast', tr('paceFast')]], d.swapPace === 'fast' ? 'fast' : 'detail')}<p class="cmo-muted cmo-pacehint">${esc(tr(d.swapPace === 'fast' ? 'paceFastHint' : 'paceDetailHint'))}</p></div></div>
      <div class="cmo-sec"><h4>${esc(tr('auto'))}</h4>${toggle('frame', tr('oCloser'), tr('oCloserHint'))}${toggle('sound', tr('oSoundSwap'), tr('oSoundSwapHint'))}</div>
      <div class="cmo-sec"><h4>${esc(tr('save'))}</h4><div class="cmo-f"><label>${esc(tr('format'))}</label><div class="cmo-inp">MP4</div></div><div class="cmo-f"><label>${esc(tr('folder'))}</label><div class="cmo-inp dim">${esc(tr('auto2'))}</div></div></div>`;
    }
    return way + `<div class="cmo-sec"><h4>${esc(tr('engine'))} <span class="cmo-ready ${ready ? '' : 'off'}">${esc(ready ? tr('ready') : tr('notReady'))}</span></h4>
        <div class="cmo-f"><div class="cmo-inp">SCAIL-2 · ${/fp8/i.test(cat?.models?.model || 'fp8') ? 'fp8' : 'fp16'}</div></div>${!ready && cat?.reason ? `<p class="cmo-muted">${esc(cat.reason)}</p>` : ''}
        <div class="cmo-f"><label>${esc(tr('mode'))}</label>${seg('quality', [['fast', tr('fast')], ['quality', tr('quality')]], d.quality)}</div></div>
      <div class="cmo-sec"><h4>${esc(tr('sizeTitle'))}</h4>
        <div class="cmo-f"><label>${esc(tr('direction'))}</label>${seg('orientation', [['portrait', tr('portrait')], ['landscape', tr('landscape')]], d.orientation)}</div>
        <div class="cmo-two"><div class="cmo-f"><label>${esc(tr('width'))}</label><input class="cmo-inp" type="number" step="32" min="256" max="1280" data-num="width" value="${d.width}"></div><div class="cmo-f"><label>${esc(tr('height'))}</label><input class="cmo-inp" type="number" step="32" min="256" max="1280" data-num="height" value="${d.height}"></div></div>
        <div class="cmo-two"><div class="cmo-f"><label>${esc(tr('length'))}</label><select class="cmo-inp" data-num="seconds">${LENGTHS.map(value => `<option value="${value}" ${Math.abs(value - d.seconds) < 0.05 ? 'selected' : ''}>${esc(tr('frames', { s: value.toFixed(1), f: motionFrames(value) }))}</option>`).join('')}${known ? '' : `<option selected value="${d.seconds}">${esc(tr('frames', { s: seconds.toFixed(1), f: motionFrames(d.seconds) }))}</option>`}</select></div>
          <div class="cmo-f"><label>${esc(tr('fps'))}</label><div class="cmo-inp">24</div></div></div></div>
      <div class="cmo-sec"><h4>${esc(tr('auto'))}</h4>${toggle('frame', tr('oFrame'), tr('oFrameHint'))}${toggle('faces', tr('oFaces'), tr('oFacesHint'))}${toggle('neighbors', tr('oNeighbors'), tr('oNeighborsHint'))}${toggle('sound', tr('oSound'), tr('oSoundHint'))}</div>
      <div class="cmo-sec"><h4>${esc(tr('save'))}</h4><div class="cmo-f"><label>${esc(tr('format'))}</label><div class="cmo-inp">MP4</div></div><div class="cmo-f"><label>${esc(tr('folder'))}</label><div class="cmo-inp dim">${esc(tr('auto2'))}</div></div></div>`;
  }

  // --- the chooser: assets, this computer, stock search --------------------------------------------------------------
  function stockShown() {
    const p = state.picker, range = STOCK_LENGTHS[p.length];
    return (p.results || []).filter(item => (!p.orientation || (p.orientation === 'vertical' ? item.height > item.width : item.width >= item.height))
      && (!range || item.duration >= range[0] && item.duration < range[1]) && (p.solo === false || !item.badges?.includes('group')));
  }
  const stockKey = item => `${item.site}:${item.id}`;
  function stockStage(item) {
    if (!item) return '';
    const sites = state.picker.sites || [], label = sites.find(row => row.id === item.site)?.label || item.site, thumb = route(`stock/${item.site}/${item.id}/thumb`);
    return `<div class="cms-screen ${item.height > item.width ? 'tall' : 'wide'}"><img src="${esc(thumb)}" alt="">${item.hasPreview ? `<video muted loop playsinline autoplay preload="auto" src="${esc(route(`stock/${item.site}/${item.id}/preview`))}"></video>` : ''}</div>
      <div class="cms-say"><b>${esc(item.title || `${label} #${item.id}`)}</b><small>${esc(label)}${item.author ? ` · ${esc(item.author)}` : ''} · ${item.duration}${esc(tr('sec'))}${item.width && item.height ? ` · ${item.width}×${item.height}` : ''}</small>${item.hasPreview ? '' : `<small>${esc(tr('stNoPreview'))}</small>`}</div>`;
  }
  // The stage shows one result without repainting the screen, so resting on a frame never restarts the others.
  function stockShow(key) {
    const p = state.picker, node = host?.querySelector('[data-stock-stage]'); if (!p || !node) return;
    const item = stockShown().find(row => stockKey(row) === key); if (!item || node.dataset.stockStage === key) return;
    node.dataset.stockStage = key; node.innerHTML = stockStage(item);
    for (const frame of host.querySelectorAll('[data-hit]')) frame.classList.toggle('at', frame.dataset.hit === key);
  }
  function picker() {
    const p = state.picker, kind = p.kind, sites = (p.sites || []).filter(row => !row.manual), items = stockShown();
    const word = (on, attrs, label, title = '') => `<button type="button" class="cms-word ${on ? 'on' : ''}" ${attrs} aria-pressed="${on ? 'true' : 'false'}"${title ? ` title="${esc(title)}"` : ''}>${esc(label)}</button>`;
    const siteWords = sites.map(row => { const on = p.selected.includes(row.id) && row.configured; return `<button type="button" class="cms-word ${on ? 'on' : ''} ${row.configured ? '' : 'lock'}" data-site="${esc(row.id)}" aria-pressed="${on ? 'true' : 'false'}">${esc(row.label)}${row.configured ? '' : ` · ${esc(tr('keyNeeded'))}`}</button>`; }).join('');
    const current = items.find(row => stockKey(row) === p.chosen) || items[0] || null;
    const strip = items.map(item => `<button type="button" class="cms-frame ${p.chosen === stockKey(item) ? 'pick' : ''} ${current && stockKey(current) === stockKey(item) ? 'at' : ''}" data-hit="${esc(stockKey(item))}" style="--w:${Math.round(Math.min(300, Math.max(84, 70 + item.duration * 3.2)))}px" aria-label="${esc(item.title || item.id)} · ${item.duration}${esc(tr('sec'))}"><img src="${esc(route(`stock/${item.site}/${item.id}/thumb`))}" alt="" loading="lazy" draggable="false"><i>${item.duration}${esc(tr('sec'))}</i></button>`).join('');
    return `<div class="cms-shade" data-act="close-picker"></div><div class="cms" role="dialog" aria-modal="true" aria-label="${esc(kind === 'ref' ? tr('pickRef') : tr(swapOn() ? 'pickPerson' : 'pickBase'))}">
      <header class="cms-top"><input class="cms-find" type="search" data-stock-query value="${esc(p.query || '')}" placeholder="${esc(tr('query'))}" aria-label="${esc(tr('search'))}">
        ${word(p.solo !== false, 'data-solo="1"', tr('stSolo'), tr('stSoloHelp'))}<i class="cms-dot"></i>${word(p.orientation === 'vertical', 'data-orient="vertical"', tr('vertical'))}${word(p.orientation === 'horizontal', 'data-orient="horizontal"', tr('horizontal'))}<i class="cms-dot"></i>${Object.keys(STOCK_LENGTHS).map(id => word(p.length === id, `data-len="${id}"`, tr('len' + id[0].toUpperCase() + id.slice(1)))).join('')}
        <span class="cms-right"><button type="button" class="cms-word" data-tab-switch="assets">${esc(tr('stAssets'))}</button><button type="button" class="cms-word" data-tab-switch="computer">${esc(tr('stComputer'))}</button><button type="button" class="cms-gear ${p.keys ? 'on' : ''}" data-act="toggle-keys" aria-expanded="${p.keys ? 'true' : 'false'}" aria-label="${esc(tr('siteKeys'))}" title="${esc(tr('siteKeys'))}">${renderIcon('settings', { size: 16 })}</button><button type="button" class="cms-x" data-act="close-picker" aria-label="${esc(tr('close'))}">✕</button></span></header>
      <div class="cms-ideas"><span>${esc(tr('suggest'))}</span>${STOCK_IDEAS.map(idea => `<button type="button" class="cms-word ${p.query === idea ? 'on' : ''}" data-idea="${esc(idea)}">${esc(idea)}</button>`).join('')}<i class="cms-dot"></i>${siteWords}</div>
      ${p.keys ? keysPanel() : ''}
      <section class="cms-stage"><div class="cms-floor" aria-hidden="true"></div>
        ${p.loading ? `<p class="cms-note">${esc(tr('loading'))}</p>` : current ? `<div class="cms-show" data-stock-stage="${esc(stockKey(current))}">${stockStage(current)}</div>` : `<p class="cms-note">${esc(p.searched ? tr('noItems') : '')}</p>`}
        ${p.error ? `<p class="cmo-error cms-error">${esc(p.error)}</p>` : ''}
        <button type="button" class="cms-use" data-act="use-hit" ${p.chosen && !p.importing ? '' : 'disabled'}>${esc(p.importing ? tr('importing') : tr('stUse'))}</button></section>
      <div class="cms-strip" data-stock-strip>${strip}</div>
      <footer class="cms-foot"><span>${esc(tr('stHint'))}${items.length ? ` · ${esc(tr('stCount', { n: items.length }))}` : ''}</span><span class="cmo-lic">${tr('footer')}</span></footer>
    </div>`;
  }

  // Site keys: each stock site's state, with save, replace and remove. Keys are kept by the app, never shown again,
  // and only the person enters them (no AI path), the same keys for every ComfyUI environment.
  function keysPanel() {
    const p = state.picker, busy = p.keyBusy || '';
    const rows = (p.sites || []).map(site => {
      const status = site.manual ? tr('stManual') : site.business ? tr('stBusiness') : site.configured ? tr('stConnected') : tr('stNoKey');
      const link = (href, label) => `<a class="cmo-btn" href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(label)}</a>`;
      const controls = site.manual ? `<span class="cmo-key-note">${esc(tr('manualNote'))}</span>${link(site.home, tr('openSite'))}`
        : site.business ? `<span class="cmo-key-note">${esc(tr('business', { site: site.label }))}</span>${link(site.keyUrl, tr('keyGet'))}`
        : site.keySource === 'environment' ? `<span class="cmo-key-note">${esc(tr('keyEnv'))}</span>`
        : `<input class="cmo-inp" type="password" autocomplete="off" spellcheck="false" data-key="${esc(site.id)}" placeholder="${esc(site.configured ? tr('keyReplace') : 'API key')}" ${busy ? 'disabled' : ''}>
          <button type="button" class="cmo-btn primary" data-act="save-key" data-key-site="${esc(site.id)}" ${busy ? 'disabled' : ''}>${esc(busy === site.id ? tr('keyChecking') : tr('keySave'))}</button>
          ${site.configured ? `<button type="button" class="cmo-btn" data-act="remove-key" data-key-site="${esc(site.id)}" ${busy ? 'disabled' : ''}>${esc(tr('keyRemove'))}</button>` : ''}${link(site.keyUrl, tr('keyGet'))}`;
      return `<div class="cmo-key-site ${p.keyFocus === site.id ? 'focus' : ''}"><div class="cmo-key-head"><b>${esc(site.label)}</b><span class="cmo-key-state ${site.configured && !site.manual ? 'ok' : ''}">${esc(status)}</span></div>
        <div class="cmo-key-lic">${esc(site.license || '')}</div><div class="cmo-key-ctl">${controls}</div></div>`;
    }).join('');
    return `<div class="cmo-keys"><p class="cmo-key-intro">${esc(tr('keysNote'))}</p><div class="cmo-key-list">${rows}</div></div>`;
  }

  // Assets open the shared library browser and This computer opens the file dialog at once; only stock search is a window of its own.
  async function openPicker(kind, tab) {
    if (tab === 'assets') { if (state.picker) { state.lastPicker = state.picker; state.picker = null; paint(); } assetPickers[kind].openAssets(); return; }
    if (tab === 'computer') { if (state.picker) { state.lastPicker = state.picker; state.picker = null; paint(); } host?.querySelector(`[data-file="${kind}"]`)?.click(); return; }
    const previous = state.picker || state.lastPicker;
    state.picker = { kind, tab: 'search', query: previous?.query || 'dance', selected: previous?.selected || [], orientation: previous?.orientation || '', length: previous?.length || '', scans: previous?.scans || {}, solo: previous?.solo !== false, chosen: previous?.chosen || null, results: previous?.results || [], sites: previous?.sites, searched: previous?.searched, keys: previous?.keys || false, error: '' };
    paint();
    if (!state.picker.sites) {
      try { state.picker.sites = (await api(route('stock/sites'))).items; if (!state.picker.selected.length) state.picker.selected = state.picker.sites.filter(row => row.configured).map(row => row.id); } catch (error) { state.picker.error = error.message; }
      paint();
    }
    // Opening the search shows results at once instead of waiting for Enter.
    if (state.picker?.tab === 'search' && !state.picker.searched && !state.picker.loading) stockSearch();
  }
  async function useFile(kind, file) {
    if (!file) return;
    state.uploading = kind; state.error = ''; paint();
    try {
      const dataUrl = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });
      const saved = await api(`/api/comfy/environments/${encodeURIComponent(state.env)}/video/sources`, { method: 'POST', body: { dataUrl, name: file.name, mediaType: kind === 'ref' ? 'video' : 'image', ...(kind === 'ref' ? { purpose: 'motion' } : {}) } });
      state.uploading = ''; choose(kind, { id: saved.id, from: 'computer', name: file.name.replace(/\.[a-z0-9]+$/i, ''), url: saved.url, width: saved.width, height: saved.height });
    } catch (error) { state.uploading = ''; state.error = error.message; paint(); }
  }
  async function stockSearch() {
    const p = state.picker, sites = (p.sites || []).filter(row => p.selected.includes(row.id) && row.configured);
    p.loading = true; p.chosen = null; p.searched = true; paint();
    try {
      const answers = await Promise.allSettled(sites.map(row => api(route(`stock/search?${new URLSearchParams({ site: row.id, q: p.query || 'dance' })}`))));
      const lists = answers.filter(row => row.status === 'fulfilled').map(row => row.value.items.sort((a, b) => b.badges.includes('dance') - a.badges.includes('dance')));
      // Sites take turns, so one site does not fill the first rows.
      p.results = []; for (let index = 0; lists.some(list => list[index]); index++) for (const list of lists) if (list[index]) p.results.push(list[index]);
      const failed = answers.find(row => row.status === 'rejected'); p.error = failed && !p.results.length ? failed.reason.message : '';
    } catch (error) { p.error = error.message; p.results = []; } finally { p.loading = false; paint(); }
  }
  async function useHit() {
    const p = state.picker, [site, id] = String(p.chosen || '').split(':'), item = (p.results || []).find(row => row.site === site && row.id === id); if (!item) return;
    p.importing = true; paint();
    try {
      const saved = await api(route(`stock/${item.site}/${item.id}/import`), { method: 'POST', body: {} });
      choose('ref', { id: saved.id, from: 'search', name: item.title || `${item.site} #${item.id}`, url: saved.url, duration: item.duration, width: item.width, height: item.height, source: saved.source });
    } catch (error) { p.error = error.message; p.importing = false; paint(); }
  }
  // An empty key removes the site's key; a newly connected site joins the search at once, a removed one leaves it.
  async function saveKey(id, remove = false) {
    const p = state.picker; if (!p || !id || p.keyBusy) return;
    const input = host.querySelector(`[data-key="${CSS.escape(id)}"]`), value = remove ? '' : (input?.value || '').trim();
    if (!remove && !value) { p.error = tr('keyFirst'); p.keyFocus = id; paint(); return; }
    p.keyBusy = id; p.error = ''; paint();
    try {
      p.sites = (await api(route(`stock/keys/${encodeURIComponent(id)}`), { method: 'PUT', body: { key: value } })).items;
      const connected = p.sites.find(row => row.id === id)?.configured;
      p.selected = connected ? [...new Set([...p.selected, id])] : p.selected.filter(site => site !== id);
      toast(tr(remove ? 'keyRemoved' : 'keySaved'));
      if (connected && !remove) { p.keyBusy = ''; stockSearch(); return; }
    } catch (error) { p.error = error.message; }
    p.keyBusy = ''; paint();
  }
  function choose(kind, value) {
    state.lastPicker = state.picker; state.picker = null;
    state.bench = true; delete state.measured[kind];
    if (kind === 'base') { state.base = value; state.look = null; lookAtBase(); }
    else { state.ref = value; state.refLook = null; state.draft.start = 0; lookAtRef(); }
    edited(); paint();
  }
  async function lookAtBase() {
    if (!state.base || !state.env) return;
    const id = state.base.id; state.look = { loading: true }; paint();
    try { const look = await api(route('look'), { method: 'POST', body: { baseSourceId: id } }); if (state.base?.id === id) state.look = look; } catch (error) { if (state.base?.id === id) state.look = { error: error.message }; }
    edited(); paint();
  }
  async function lookAtRef() {
    if (!state.ref || !state.env) return;
    const id = state.ref.id; state.refLook = { loading: true }; paint();
    try {
      const look = await api(route('look-reference'), { method: 'POST', body: { referenceSourceId: id } });
      if (state.ref?.id === id) { state.refLook = look; if (!state.ref.duration && look.duration) state.ref.duration = look.duration; if (!state.ref.width && look.width) Object.assign(state.ref, { width: look.width, height: look.height }); }
    } catch (error) { if (state.ref?.id === id) state.refLook = { error: error.message, badges: [] }; }
    edited(); paint();
  }

  // --- making ---------------------------------------------------------------------------------------------------------
  async function make() {
    const d = state.draft; state.error = '';
    if (!state.base || !state.ref) { state.error = tr('needInputs'); paint(); return; }
    state.busy = true; paint();
    try {
      state.job = await api(route('jobs'), { method: 'POST', body: { engine: swapOn() ? 'swap' : 'scail', baseSourceId: state.base.id, referenceSourceId: state.ref.id, start: d.start, seconds: d.seconds, width: d.width, height: d.height,
        quality: d.quality, prompt: '', title: title(), options: swapOn() && d.swapPace === 'fast' ? { ...d.options, windowFrames: 124 } : d.options, ...(state.ref.source ? { source: state.ref.source } : {}) } });
      state.takes = [state.job, ...state.takes.filter(take => take.id !== state.job.id)]; state.playing = true; state.bench = false; state.showSteps = false; edited(); poll();
    } catch (error) { state.error = error.message; } finally { state.busy = false; paint(); }
  }
  // A take's own picture, video and settings, put back to make a variation of it.
  function reuse(job) {
    const d = state.draft, file = id => `/api/comfy/environments/${encodeURIComponent(state.env)}/video/sources/${encodeURIComponent(id)}/file`;
    Object.assign(d, { engine: job.engine === 'swap' ? 'swap' : 'scail', start: job.start, seconds: job.seconds, ...(job.engine === 'swap' ? {} : { width: job.width, height: job.height }), quality: job.quality || d.quality, prompt: job.prompt || '', orientation: (job.engine === 'swap' ? d.width > d.height : job.width > job.height) ? 'landscape' : 'portrait', options: { ...d.options, ...job.options } });
    // The pace comes back from the window the job used; tuning values stay with that job.
    if (d.engine === 'swap') d.swapPace = job.options?.tune?.windowFrames ? 'fast' : 'detail';
    if (d.options) { delete d.options.tune; delete d.options.seed; delete d.options.windowFrames; }
    if (state.base?.id !== job.baseSourceId) { state.base = { id: job.baseSourceId, from: 'assets', name: job.title, url: file(job.baseSourceId) }; state.look = null; lookAtBase(); }
    if (state.ref?.id !== job.referenceSourceId) { state.ref = { id: job.referenceSourceId, from: 'assets', name: job.source?.title || job.title, url: file(job.referenceSourceId), ...(job.source ? { source: job.source } : {}) }; state.refLook = null; lookAtRef(); }
    state.bench = true; state.showSteps = false; toast(tr('settingsBack')); edited(); paint();
  }
  function poll() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      if (!host) return;
      const running = state.takes.filter(take => ['queued', 'running'].includes(take.status)); if (!running.length) return;
      await Promise.all(running.map(async take => {
        try { const job = await api(route(`jobs/${take.id}`)); state.takes = state.takes.map(row => row.id === job.id ? job : row); if (state.job?.id === job.id) state.job = job; } catch { /* Next round. */ }
      }));
      paint();
      if (state.takes.some(take => ['queued', 'running'].includes(take.status))) poll();
    }, 2500);
  }

  // --- choosing the stretch on the strip -----------------------------------------------------------------------------
  let drag = null;
  function stripPointer(event) {
    const strip = event.target.closest('[data-strip]'); if (!strip || !state.ref) return;
    const duration = state.ref.duration || state.refLook?.duration || 0; if (!duration) return;
    const rect = strip.getBoundingClientRect(), length = Math.min(duration, usedSeconds(state.draft.seconds));
    const at = x => Math.max(0, Math.min(1, (x - rect.left) / rect.width)) * duration;
    const grab = event.target.closest('[data-sel]') ? at(event.clientX) - state.draft.start : length / 2;
    const move = x => {
      state.draft.start = Math.round(Math.max(0, Math.min(duration - length, at(x) - grab)) * 10) / 10; region('trim', trim()); region('line', line());
      const video = host?.querySelector('[data-refvideo]'); if (video && Math.abs(video.currentTime - state.draft.start) > 0.2) video.currentTime = state.draft.start;
    };
    move(event.clientX);
    drag = { move: e => move(e.clientX), up: () => { window.removeEventListener('pointermove', drag.move); window.removeEventListener('pointerup', drag.up); drag = null; const video = host?.querySelector('[data-refvideo]'); if (video) video.currentTime = state.draft.start; edited(); } };
    window.addEventListener('pointermove', drag.move); window.addEventListener('pointerup', drag.up);
    event.preventDefault();
  }

  // --- events ---------------------------------------------------------------------------------------------------------
  function onClick(event) {
    const take = event.target.closest('[data-take]');
    if (take && !event.target.closest('[data-remove-take]') && host.contains(take)) { state.job = state.takes.find(row => row.id === take.dataset.take) || state.job; state.playing = true; state.bench = false; state.showSteps = false; delete state.measured.result; delete state.measured.prepared; edited(); paint(); return; }
    const target = event.target.closest('button, [data-act]'); if (!target || !host.contains(target) || target.closest('[data-composer-workbar]')) return;
    const d = state.draft, p = state.picker;
    if (target.dataset.pick) { openPicker(target.dataset.pick, target.dataset.tab); return; }
    if (target.dataset.tabSwitch) { openPicker(state.picker?.kind || 'ref', target.dataset.tabSwitch); return; }
    if (target.dataset.view) { state.view = target.dataset.view; edited(); paint(); return; }
    if (target.dataset.seg) {
      const { seg, value } = target.dataset;
      if (seg === 'orientation') { d.orientation = value; [d.width, d.height] = SIZES[value]; }
      else if (seg === 'engine') {
        if (d.engine === value) return;
        // Each way has its own lengths; the music is kept by default when the person is swapped.
        // Coming back to a way brings back its own length and options instead of a guess from the other way.
        wayMemory[d.engine] = { seconds: d.seconds, sound: d.options.sound, frame: d.options.frame };
        d.engine = value === 'swap' ? 'swap' : 'scail';
        const kept = wayMemory[d.engine];
        if (kept) { d.seconds = kept.seconds; d.options.sound = kept.sound; d.options.frame = kept.frame; }
        else if (d.engine === 'swap') { d.seconds = 8; d.options.sound = true; d.options.frame = false; }
        else { d.seconds = LENGTHS.reduce((best, value) => Math.abs(value - d.seconds) < Math.abs(best - d.seconds) ? value : best, LENGTHS[0]); d.options.sound = false; d.options.frame = true; }
        const duration = state.ref?.duration || 0, length = usedSeconds(d.seconds); if (duration && d.start + length > duration) d.start = Math.max(0, Math.round((duration - length) * 10) / 10);
      }
      else d[seg] = value;
      edited(); paint(); return;
    }
    if (target.dataset.hit) {
      p.chosen = target.dataset.hit; stockShow(p.chosen);
      for (const frame of host.querySelectorAll('[data-hit]')) frame.classList.toggle('pick', frame.dataset.hit === p.chosen);
      const use = host.querySelector('[data-act="use-hit"]'); if (use) use.disabled = Boolean(p.importing);
      return;
    }
    if (target.dataset.solo) { p.solo = p.solo === false; paint(); return; }
    if (target.dataset.site) {
      const row = p.sites.find(item => item.id === target.dataset.site);
      if (!row?.configured) { p.keys = true; p.keyFocus = row.id; paint(); host.querySelector(`[data-key="${CSS.escape(row.id)}"]`)?.focus(); return; }
      p.selected = p.selected.includes(row.id) ? p.selected.filter(id => id !== row.id) : [...p.selected, row.id]; paint(); return;
    }
    if (target.dataset.orient) { p.orientation = p.orientation === target.dataset.orient ? '' : target.dataset.orient; paint(); return; }
    if (target.dataset.len) { p.length = p.length === target.dataset.len ? '' : target.dataset.len; paint(); return; }
    if (target.dataset.idea) { p.query = target.dataset.idea; stockSearch(); return; }
    if (target.dataset.removeTake) {
      const id = target.dataset.removeTake; state.takes = state.takes.filter(take => take.id !== id);
      if (state.job?.id === id) state.job = state.takes[0] || null;
      edited(); paint(); return;
    }
    const act = target.dataset.act;
    if (act === 'close-picker') { state.lastPicker = state.picker; state.picker = null; paint(); }
    else if (act === 'use-hit') useHit();
    else if (act === 'save-key') saveKey(target.dataset.keySite);
    else if (act === 'remove-key') saveKey(target.dataset.keySite, true);
    else if (act === 'toggle-keys') { p.keys = !p.keys; p.keyFocus = ''; paint(); }
    else if (act === 'make') make();
    else if (act === 'hub') hub(wayCat()?.missingModels?.map(row => row.component).filter(Boolean));
    else if (act === 'hub-judge') { state.lastPicker = state.picker; state.picker = null; paint(); hub(['judge']); }
    else if (act === 'updates') navigate('comfy', 'updates');
    else if (act === 'recheck') refreshCatalog().then(() => { paint(); if (state.catalog?.ready) { if (state.base && !state.look) lookAtBase(); if (state.ref && !state.refLook) lookAtRef(); } });
    else if (act === 'reuse' && state.job) reuse(state.job);
    else if (act === 'save-asset') { toast(tr('savedNote')); navigate('assets', 'videos'); }
    // The finished motion film is a Library video: Create › Video opens a new work with it as the first clip.
    else if (act === 'send-video' && state.job?.result?.assetId) { if (sendVideo?.({ assetId: state.job.result.assetId, name: state.job.result.name || state.base?.name || '', mediaType: 'video' }) !== false) toast(tr('sentVideo')); }
    else if (act === 'play') {
      state.playing = !state.playing;
      for (const video of host.querySelectorAll('[data-player]')) state.playing ? video.play().catch(() => {}) : video.pause();
      region('transport', transport()); host.querySelector('[data-act="play"]')?.focus();
    }
    else if (act === 'bench') { state.bench = true; state.showSteps = false; paint(); }
    else if (act === 'steps') { state.showSteps = !state.showSteps; paint(); }
    else if (act === 'remove-ref' || act === 'remove-base') {
      const kind = act.slice(7); delete state.measured[kind];
      if (kind === 'ref') { state.ref = null; state.refLook = null; state.draft.start = 0; } else { state.base = null; state.look = null; }
      state.bench = true; edited(); paint();
    }
    else if (act === 'len') {
      const next = nextLength(Number(target.dataset.dir)); if (!next) return;
      d.seconds = next; const duration = state.ref?.duration || state.refLook?.duration || 0, length = usedSeconds(d.seconds);
      if (duration && d.start + length > duration) d.start = Math.max(0, Math.round((duration - length) * 10) / 10);
      edited(); paint();
    }
    else if (act === 'loop') { state.loop = !state.loop; for (const video of host.querySelectorAll('[data-player]')) video.loop = state.loop; target.classList.toggle('on', state.loop); }
    else if (act === 'stop' && (target.dataset.stop || state.job)) api(route(`jobs/${target.dataset.stop || state.job.id}/stop`), { method: 'POST', body: {} }).then(job => { state.job = job; state.takes = state.takes.map(row => row.id === job.id ? job : row); paint(); }).catch(error => { state.error = error.message; paint(); });
  }
  function onChange(event) {
    const target = event.target, d = state.draft;
    if (target.dataset.opt) { d.options[target.dataset.opt] = target.checked; edited(); paint(); }
    else if (target.dataset.num) {
      const value = Number(target.value); if (!Number.isFinite(value)) return;
      if (['width', 'height'].includes(target.dataset.num)) d[target.dataset.num] = Math.min(1280, Math.max(256, Math.round(value / 32) * 32));
      else d[target.dataset.num] = Math.round(value * 10) / 10;
      const duration = state.ref?.duration || 0, length = usedSeconds(d.seconds); if (duration && d.start + length > duration) d.start = Math.max(0, Math.round((duration - length) * 10) / 10);
      edited(); paint();
    }
    else if (target.dataset.file) { const file = target.files?.[0]; target.value = ''; useFile(target.dataset.file, file); }
  }
  function onInput() {}
  function onKey(event) {
    if (event.key === 'Enter' && event.target.matches('[data-take]')) { event.target.click(); return; }
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('.cmw-pill[data-act]')) { event.preventDefault(); event.target.click(); return; }
    if (event.target.matches('[data-scrub]') && ['ArrowLeft', 'ArrowRight'].includes(event.key)) { const result = host?.querySelector('[data-player="result"]'); if (result?.duration) { result.currentTime = Math.max(0, Math.min(result.duration, result.currentTime + (event.key === 'ArrowRight' ? 0.5 : -0.5))); event.preventDefault(); } return; }
    if (event.key === 'Escape' && state.picker) { state.lastPicker = state.picker; state.picker = null; paint(); }
    if (event.key === 'Enter' && event.target.matches('[data-key]')) { saveKey(event.target.dataset.key); return; }
    if (event.key === 'Enter' && event.target.matches('[data-stock-query]')) { state.picker.query = event.target.value; stockSearch(); }
  }
  // Resting on a frame of the film puts that result on the stage, moving; leaving the film returns to the chosen one.
  let hoverTimer = null;
  function onHover(event) {
    const hit = event.target.closest?.('[data-hit]'); if (!hit || !host?.contains(hit) || hit.contains(event.relatedTarget)) return;
    clearTimeout(hoverTimer); hoverTimer = setTimeout(() => { if (hit.isConnected && hit.matches(':hover')) stockShow(hit.dataset.hit); }, 140);
  }
  function onLeave(event) {
    const strip = event.target.closest?.('[data-stock-strip]'); if (!strip || strip.contains(event.relatedTarget)) return;
    clearTimeout(hoverTimer); const back = state.picker?.chosen || stockShown()[0] && stockKey(stockShown()[0]); if (back) stockShow(back);
  }
  // The wheel over the film moves along it.
  function onWheel(event) {
    const strip = event.target.closest?.('[data-stock-strip]'); if (!strip || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    strip.scrollLeft += event.deltaY; event.preventDefault();
  }
  function onPointer(event) {
    if (event.button !== 0) return;
    if (event.target.closest('[data-strip]')) { stripPointer(event); return; }
    const scrub = event.target.closest('[data-scrub]'), result = host?.querySelector('[data-player="result"]');
    if (scrub && result?.duration) {
      const seek = x => { const rect = scrub.getBoundingClientRect(); result.currentTime = Math.max(0, Math.min(1, (x - rect.left) / rect.width)) * result.duration; };
      seek(event.clientX);
      const move = e => seek(e.clientX), up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
      window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); event.preventDefault();
    }
  }
  // A picture or a video dropped on its frame is used as that input.
  function onDrag(event) {
    const zone = event.target.closest?.('[data-cmw-drop]'); if (!zone || !host?.contains(zone)) return;
    if (event.type === 'dragover') { if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return; event.preventDefault(); zone.classList.add('is-over'); return; }
    if (event.type === 'dragleave') { if (!zone.contains(event.relatedTarget)) zone.classList.remove('is-over'); return; }
    event.preventDefault(); zone.classList.remove('is-over');
    const file = event.dataTransfer?.files?.[0], kind = zone.dataset.cmwDrop; if (!file) return;
    if (!String(file.type).startsWith(kind === 'ref' ? 'video/' : 'image/')) { toast(tr(kind === 'ref' ? 'dropNeedsVideo' : 'dropNeedsImage'), { kind: 'error' }); return; }
    useFile(kind, file);
  }

  // Assets › "Follow a movement": a picture becomes the person, a video the movement, in the work that is open here.
  let pending = null;
  async function takePending() {
    if (!pending || !host || !state.env || !workSession.hasCurrent()) return;
    const value = pending; pending = null;
    // A work that already has results keeps them as they are: what is sent starts a work of its own.
    if (state.takes.length) await workSession.createWork({ snapshot: { draft: freshDraft() } });
    try { await fromAsset(value.role, value); edited(); } catch (error) { toast(error.message, { kind: 'error' }); }
  }

  return {
    openAsset(value) {
      const assetId = typeof value?.assetId === 'string' ? value.assetId : '';
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(assetId)) return false;
      pending = { assetId, name: value.name, asset: value.asset, role: value.mediaType === 'video' ? 'ref' : 'base' };
      if (host) void takePending(); else navigate('composer', 'motion');
      return true;
    },
    async mount(element, options = {}) {
      host = element; controller = new AbortController(); lastHtml = {}; host.innerHTML = '';
      for (const [name, fn] of [['click', onClick], ['change', onChange], ['input', onInput], ['keydown', onKey], ['pointerdown', onPointer], ['mouseover', onHover], ['mouseout', onLeave], ['wheel', onWheel], ['dragover', onDrag], ['dragleave', onDrag], ['drop', onDrag]]) host.addEventListener(name, fn);
      paint();
      for (const picker of Object.values(assetPickers)) picker.mount(host);
      try { await findEnvironment(); } catch (error) { state.error = error.message; }
      if (!host) return;
      paint();
      // Like the other Create pages: coming in from the menu starts on the empty stage; a work is reopened only when
      // this page was already open in this visit (restoreCurrent) or something was sent here to use.
      await workSession.mount(host, options);
      if (!workSession.hasCurrent()) await workSession.createWork({ snapshot: { draft: freshDraft() }, transient: true });
      paint();
      await takePending();
    },
    unmount() {
      clearTimeout(timer); clearTimeout(catalogTimer); controller?.abort();
      try { workSession.capture(); workSession.unmount(); } catch { /* Nothing to keep. */ }
      for (const picker of Object.values(assetPickers)) { try { picker.closeAssets({ restoreFocus: false }); picker.unmount(); } catch { /* Already closed. */ } }
      if (host) { for (const [name, fn] of [['click', onClick], ['change', onChange], ['input', onInput], ['keydown', onKey], ['pointerdown', onPointer], ['mouseover', onHover], ['mouseout', onLeave], ['wheel', onWheel], ['dragover', onDrag], ['dragleave', onDrag], ['drop', onDrag]]) host.removeEventListener(name, fn); host.innerHTML = ''; }
      benchObserver?.disconnect(); benchObserver = null; scene?.stop(); scene = null;
      stageFrame.unmount(); motionDeck?.unmount(); motionDeck = null; wayMemory = {}; host = null;
    },
  };
}
