import { registerMessages } from '../i18n.js';

// Words of the Edit > Video stage (edit-video-stage.js). Older editVideo.* messages stay for dialogs and server-side reasons.
registerMessages('editVideoStage', {
  en: {
    newWork: 'New', savedWorks: 'Saved edits', swap: 'Another video', loading: 'Loading…',
    tool_source: 'Trim', tool_frame: 'Frame', tool_captions: 'Captions', tool_audio: 'Sound', tool_color: 'Colour', tool_text: 'Signature', tool_upscale: 'Upscale',
    sec: 's', play: 'Play', pause: 'Pause',
    trimHelp: 'Pull the two ends of the film to keep only the part you use.', startHere: 'Start here', endHere: 'End here', useAll: 'Use all of it again', lead_trim: 'seconds are used', lead_trimOf: '{a}–{b} s of {d} s',
    frameHelp: 'Pick the shape for where it goes.', ratio_original: 'As it is', ratio_custom: 'Custom', fitPad: 'Keep whole', fitFill: 'Fill the frame', padColor: 'Edge colour', cropStart: 'Cut the picture', cropDone: 'Done cutting', cropReset: 'Undo the cut', lead_frame: 'Frame',
    capHelp: 'Put words where the film stands. Drag them on the picture to move them.', capNew: '+ A caption here', capDelete: 'Remove', capStart: 'From', capEnd: 'To', capSize: 'Size', capColor: 'Colour', capCenter: 'Back to bottom centre', capSrt: 'Bring in an SRT file', capPlaceholder: 'Caption', lead_captions: 'lines of captions', capOne: 'line of captions',
    audioHelp: 'Drag the sound line under the film up or down.', audioNone: 'This video has no sound.', volume: 'Volume', muted: 'Off', mute: 'Sound off', fadeIn: 'Fade in', fadeOut: 'Fade out', lead_audioOff: 'Sound',
    soundOwn: 'Sound of the video', soundAdd: 'Add a sound', soundAddHelp: 'Lays one piece of music or a voice over the film, from where the film stands.', soundLibrary: 'From the Library', soundAdded: 'Added sound', soundHelp: 'Drag the green line sideways to move it, up or down to make it louder or softer. Its ends cut it.', soundSwap: 'Another sound', soundKeep: 'Keep this one', soundRemove: 'Take it out',
    soundTitle: 'Choose a sound', soundSearch: 'Search music and voices', soundUse: 'Lay it over the film', soundEmpty: 'The Library has no sounds yet.', soundFrom: 's onwards', soundTo: 's is where it ends', soundLine: 'Added sound {name}, {a} to {b} seconds. Left and right move it, up and down change its volume.',
    record: 'Record a voice', recording: 'Recording', recordOpening: 'Allow the microphone in the browser.', recordHelp: 'Speak while you watch. It lands where you said it. The video plays without its sound so it is not recorded too.', recordStop: 'Finish recording', recordingName: 'Recording {n} s', format: 'Change the file type',
    colorHelp: 'Hold one and drag left or right across the picture.', brightness: 'Brightness', contrast: 'Contrast', saturation: 'Saturation', colorReset: 'Undo colour', lead_mark: 'Signature', none: 'None',
    upHelp: 'Makes the video larger and sharper. A short preview shows the difference under a magnifier.', asIs: 'As it is', x2: '2×', k4: '4K', k4Only: '4K runs on RTX VSR.', upPreview: 'Preview {n} s', upHub: 'Open Model Hub', upNodes: 'Prepare nodes',
    rtxSetup: 'Prepare RTX VSR', rtxRunning: 'Preparing RTX VSR. You can leave this page; it goes on.', rtxInstalled: 'The RTX parts are installed.', rtxRestart: 'The RTX parts are installed. Start ComfyUI in the Launcher, then refresh.', rtxLauncher: 'Open the Launcher',
    rtxReview: 'About {mb} MB of NVIDIA parts are downloaded under NVIDIA’s own terms. AWIW’s ComfyUI restarts once if it is idle; works and settings stay as they are.', rtxTerms: 'Read the terms', rtxPrepare: 'Download and restart ComfyUI', upMore: 'More', upLess: 'Less', upEnv: 'Runs on', upModel: 'Model', upVae: 'VAE', upQuality: 'Quality', upStrength: 'Strength', upSlow: 'Slower, sharpest.', upTooBig: 'SeedVR2 is for small videos: its result can be about {max} million pixels at most, and this one would be {now} million. Use RTX VSR.', upFast: 'Fast. Up to 4K.', lead_up: 'Sharper', loupeNow: 'Before', loupeUp: 'Upscaled',
    holdOriginal: 'Hold the picture to see the original', undo: 'Undo', redo: 'Redo', space: 'Space pauses',
    backToEdit: 'Back to editing', seeResult: 'See the result', stale: 'Settings changed since', inLibrary: 'See it in the Library', download: 'Download',
    quality_balanced: 'Balanced', quality_high: 'High', preview: 'Preview {n} s', folder: 'Save folder', folderAuto: 'Automatic', goes: 'Exports go straight into the Library.',
    export: 'Export', stop: 'Stop', saved: 'Saved', saving: 'Saving…', unsaved: 'Not saved yet', working: 'Making · {n}%', waiting: 'Getting ready…', importing: 'Bringing in · {n}%', stopped: 'Stopped.',
    emptyTitle: 'Put a finished video here', emptyHelp: 'Trim it, fit the frame, add captions, sharpen it — then export. The original stays as it is.', fromAssets: 'Choose from the Library', fromFile: 'Open a file', recent: 'Made lately', emptyResult: 'The result will show here', hiddenOn: 'Earlier settings this screen no longer has are still on: {list}.', hiddenOff: 'Turn them off', old_title: 'title', old_mark: 'an earlier watermark (words or picture)', old_bars: 'top and bottom bars', old_color: 'colour match', old_fps: 'frame rate'
  },
  ko: {
    newWork: '새 작업', savedWorks: '저장한 작업', swap: '다른 영상으로', loading: '불러오는 중…',
    tool_source: '자르기', tool_frame: '화면', tool_captions: '자막', tool_audio: '소리', tool_color: '색', tool_text: '서명', tool_upscale: '업스케일',
    sec: '초', play: '재생', pause: '멈춤',
    trimHelp: '필름의 양 끝을 끌어 쓸 구간만 남깁니다.', startHere: '여기서 시작', endHere: '여기서 끝', useAll: '전체 다시 쓰기', lead_trim: '초를 씁니다', lead_trimOf: '{a}–{b}초 · 전체 {d}초',
    frameHelp: '올릴 곳에 맞는 모양을 고릅니다.', ratio_original: '원본', ratio_custom: '직접 정한 크기', fitPad: '여백 두기', fitFill: '꽉 채우기', padColor: '여백 색', cropStart: '그림 잘라내기', cropDone: '자르기 끝', cropReset: '자른 것 되돌리기', lead_frame: '화면',
    capHelp: '필름을 멈춘 자리에 글자를 놓습니다. 그림 위에서 끌면 자리가 옮겨집니다.', capNew: '+ 지금 자리에 자막', capDelete: '지우기', capStart: '시작', capEnd: '끝', capSize: '크기', capColor: '색', capCenter: '가운데 아래로', capSrt: 'SRT 파일 불러오기', capPlaceholder: '자막', lead_captions: '줄의 자막', capOne: '줄의 자막',
    audioHelp: '필름 아래 소리 줄을 위아래로 끌면 커지고 작아집니다.', audioNone: '이 영상에는 소리가 없습니다.', volume: '음량', muted: '끔', mute: '소리 끄기', fadeIn: '서서히 켜기', fadeOut: '서서히 끄기', lead_audioOff: '소리',
    soundOwn: '영상의 소리', soundAdd: '소리 더 넣기', soundAddHelp: '음악이나 목소리를 하나 얹습니다. 필름이 멈춘 자리부터 들어갑니다.', soundLibrary: '라이브러리에서', soundAdded: '넣은 소리', soundHelp: '아래 초록 줄을 좌우로 끌면 자리가, 위아래로 끌면 크기가 바뀝니다. 양 끝을 끌면 잘립니다.', soundSwap: '다른 소리로', soundKeep: '그대로 두기', soundRemove: '빼기',
    soundTitle: '넣을 소리 고르기', soundSearch: '음악과 음성 검색', soundUse: '영상에 넣기', soundEmpty: '라이브러리에 아직 소리가 없습니다.', soundFrom: '초부터', soundTo: '초까지', soundLine: '넣은 소리 {name}, {a}초부터 {b}초까지. 좌우 화살표로 옮기고 위아래 화살표로 크기를 바꿉니다.',
    record: '녹음하기', recording: '녹음 중', recordOpening: '브라우저에서 마이크 사용을 허용해 주세요.', recordHelp: '영상을 보면서 말하세요. 말한 자리에 그대로 들어갑니다. 영상 소리가 함께 녹음되지 않도록 그동안은 소리 없이 재생됩니다.', recordStop: '녹음 끝내기', recordingName: '녹음 {n}초', format: '파일 형식 바꾸기',
    colorHelp: '하나를 쥐고 그림 위를 좌우로 끕니다.', brightness: '밝기', contrast: '대비', saturation: '채도', colorReset: '색 되돌리기', lead_mark: '서명', none: '없음',
    upHelp: '영상을 더 크고 선명하게 만듭니다. 짧게 미리 뽑으면 돋보기로 차이가 보입니다.', asIs: '그대로', x2: '2배', k4: '4K', k4Only: '4K는 RTX VSR로 만듭니다.', upPreview: '{n}초 미리 보기', upHub: '모델 허브 열기', upNodes: '노드 준비하기',
    rtxSetup: 'RTX VSR 준비하기', rtxRunning: 'RTX VSR을 준비하고 있습니다. 다른 화면에 있어도 계속됩니다.', rtxInstalled: 'RTX 구성 요소가 설치되어 있습니다.', rtxRestart: 'RTX 구성 요소가 설치됐습니다. 런처에서 ComfyUI를 켠 뒤 다시 확인해 주세요.', rtxLauncher: '런처 열기',
    rtxReview: 'NVIDIA 구성 요소 약 {mb}MB를 NVIDIA의 별도 이용 조건으로 내려받습니다. 일이 없는 AWIW의 ComfyUI를 한 번 다시 켭니다. 작품과 설정은 그대로입니다.', rtxTerms: '이용 조건 보기', rtxPrepare: '내려받고 ComfyUI 다시 켜기', upMore: '자세히', upLess: '접기', upEnv: '실행 환경', upModel: '모델', upVae: 'VAE', upQuality: '품질', upStrength: '세기', upSlow: '느리지만 가장 선명합니다.', upTooBig: 'SeedVR2는 작은 영상용입니다. 결과가 약 {max}백만 화소까지인데 이 영상은 {now}백만 화소가 됩니다. RTX VSR을 쓰세요.', upFast: '빠릅니다. 4K까지 됩니다.', lead_up: '선명하게', loupeNow: '키우기 전', loupeUp: '키운 뒤',
    holdOriginal: '그림을 누르고 있으면 원본', undo: '되돌리기', redo: '다시 하기', space: 'Space 멈춤',
    backToEdit: '편집으로 돌아가기', seeResult: '만든 결과 보기', stale: '그 뒤 설정이 바뀜', inLibrary: '라이브러리에서 보기', download: '내려받기',
    quality_balanced: '균형', quality_high: '높음', preview: '{n}초 미리 보기', folder: '저장 위치', folderAuto: '자동', goes: '내보내면 라이브러리에 바로 들어갑니다.',
    export: '내보내기', stop: '멈추기', saved: '저장됨', saving: '저장 중…', unsaved: '아직 저장 안 됨', working: '만드는 중 · {n}%', waiting: '준비 중…', importing: '가져오는 중 · {n}%', stopped: '멈췄습니다.',
    emptyTitle: '마무리할 영상을 올려놓으세요', emptyHelp: '앞뒤를 자르고, 화면을 맞추고, 자막을 얹고, 선명하게 키운 뒤 내보냅니다. 원본은 그대로 남습니다.', fromAssets: '라이브러리에서 고르기', fromFile: '파일 열기', recent: '최근 만든 영상', emptyResult: '만든 결과가 여기에 보입니다', hiddenOn: '이 화면에 없는 예전 설정이 켜져 있습니다: {list}.', hiddenOff: '끄기', old_title: '제목', old_mark: '예전 워터마크(글자·그림)', old_bars: '위아래 띠', old_color: '색 맞추기', old_fps: '프레임 수'
  }
});
