import { registerMessages } from '../i18n.js';

// Words of the Edit > Video stage (edit-video-stage.js). Older editVideo.* messages stay for dialogs and server-side reasons.
registerMessages('editVideoStage', {
  en: {
    newWork: 'New', savedWorks: 'Saved edits', swap: 'Another video', loading: 'Loading…',
    tool_source: 'Trim', tool_frame: 'Frame', tool_captions: 'Captions', tool_audio: 'Sound', tool_color: 'Colour', tool_text: 'Watermark', tool_upscale: 'Upscale',
    sec: 's', play: 'Play', pause: 'Pause',
    trimHelp: 'Pull the two ends of the film to keep only the part you use.', startHere: 'Start here', endHere: 'End here', useAll: 'Use all of it again', lead_trim: 'seconds are used', lead_trimOf: '{a}–{b} s of {d} s',
    frameHelp: 'Pick the shape for where it goes.', ratio_original: 'As it is', ratio_custom: 'Custom', fitPad: 'Keep whole', fitFill: 'Fill the frame', padColor: 'Edge colour', cropStart: 'Cut the picture', cropDone: 'Done cutting', cropReset: 'Undo the cut', lead_frame: 'Frame',
    capHelp: 'Put words where the film stands. Drag them on the picture to move them.', capNew: '+ A caption here', capDelete: 'Remove', capStart: 'From', capEnd: 'To', capSize: 'Size', capColor: 'Colour', capCenter: 'Back to bottom centre', capSrt: 'Bring in an SRT file', capPlaceholder: 'Caption', lead_captions: 'lines of captions', capOne: 'line of captions',
    audioHelp: 'Drag the sound line under the film up or down.', audioNone: 'This video has no sound.', volume: 'Volume', muted: 'Off', mute: 'Sound off', fadeIn: 'Fade in', fadeOut: 'Fade out', lead_audioOff: 'Sound',
    colorHelp: 'Hold one and drag left or right across the picture.', brightness: 'Brightness', contrast: 'Contrast', saturation: 'Saturation', colorReset: 'Undo colour',
    markHelp: 'A mark that stays in one corner for the whole video.', markAdd: 'Put one on', markRemove: 'Take it off', markText: 'Words', markImage: 'Picture', markPick: 'Choose a picture', markFile: 'From a file', markOpacity: 'Strength', markSize: 'Size', markPlaceholder: 'Channel name', markDrag: 'Drag it on the picture to move it.', lead_mark: 'Watermark', none: 'None',
    upHelp: 'Makes the video larger and sharper. A short preview shows the difference under a magnifier.', asIs: 'As it is', x2: '2×', k4: '4K', k4Only: '4K runs on RTX VSR.', upPreview: 'Preview {n} s', upHub: 'Open Model Hub', upMore: 'More', upLess: 'Less', upEnv: 'Runs on', upModel: 'Model', upVae: 'VAE', upQuality: 'Quality', upStrength: 'Strength', upSlow: 'Slower, sharpest.', upTooBig: 'SeedVR2 is for small videos: its result can be about {max} million pixels at most, and this one would be {now} million. Use RTX VSR.', upFast: 'Fast. Up to 4K.', lead_up: 'Sharper', loupeNow: 'Before', loupeUp: 'Upscaled',
    holdOriginal: 'Hold the picture to see the original', undo: 'Undo', redo: 'Redo', space: 'Space pauses',
    backToEdit: 'Back to editing', seeResult: 'See the result', stale: 'Settings changed since', inLibrary: 'See it in the Library', download: 'Download',
    quality_balanced: 'Balanced', quality_high: 'High', preview: 'Preview {n} s', folder: 'Save folder', folderAuto: 'Automatic', goes: 'Exports go straight into the Library.',
    export: 'Export', stop: 'Stop', saved: 'Saved', saving: 'Saving…', unsaved: 'Not saved yet', working: 'Making · {n}%', waiting: 'Getting ready…', importing: 'Bringing in · {n}%', stopped: 'Stopped.',
    emptyTitle: 'Put a finished video here', emptyHelp: 'Trim it, fit the frame, add captions, sharpen it — then export. The original stays as it is.', fromAssets: 'Choose from the Library', fromFile: 'Open a file', recent: 'Made lately', emptyResult: 'The result will show here', hiddenOn: 'Earlier settings this screen no longer has are still on: {list}.', hiddenOff: 'Turn them off', old_title: 'title', old_bars: 'top and bottom bars', old_color: 'colour match', old_fps: 'frame rate', old_webm: 'WebM'
  },
  ko: {
    newWork: '새 작업', savedWorks: '저장한 작업', swap: '다른 영상으로', loading: '불러오는 중…',
    tool_source: '자르기', tool_frame: '화면', tool_captions: '자막', tool_audio: '소리', tool_color: '색', tool_text: '워터마크', tool_upscale: '업스케일',
    sec: '초', play: '재생', pause: '멈춤',
    trimHelp: '필름의 양 끝을 끌어 쓸 구간만 남깁니다.', startHere: '여기서 시작', endHere: '여기서 끝', useAll: '전체 다시 쓰기', lead_trim: '초를 씁니다', lead_trimOf: '{a}–{b}초 · 전체 {d}초',
    frameHelp: '올릴 곳에 맞는 모양을 고릅니다.', ratio_original: '원본', ratio_custom: '직접 정한 크기', fitPad: '여백 두기', fitFill: '꽉 채우기', padColor: '여백 색', cropStart: '그림 잘라내기', cropDone: '자르기 끝', cropReset: '자른 것 되돌리기', lead_frame: '화면',
    capHelp: '필름을 멈춘 자리에 글자를 놓습니다. 그림 위에서 끌면 자리가 옮겨집니다.', capNew: '+ 지금 자리에 자막', capDelete: '지우기', capStart: '시작', capEnd: '끝', capSize: '크기', capColor: '색', capCenter: '가운데 아래로', capSrt: 'SRT 파일 불러오기', capPlaceholder: '자막', lead_captions: '줄의 자막', capOne: '줄의 자막',
    audioHelp: '필름 아래 소리 줄을 위아래로 끌면 커지고 작아집니다.', audioNone: '이 영상에는 소리가 없습니다.', volume: '음량', muted: '끔', mute: '소리 끄기', fadeIn: '서서히 켜기', fadeOut: '서서히 끄기', lead_audioOff: '소리',
    colorHelp: '하나를 쥐고 그림 위를 좌우로 끕니다.', brightness: '밝기', contrast: '대비', saturation: '채도', colorReset: '색 되돌리기',
    markHelp: '영상 내내 한쪽에 떠 있는 표시입니다.', markAdd: '얹기', markRemove: '빼기', markText: '글자', markImage: '그림', markPick: '그림 고르기', markFile: '파일에서', markOpacity: '진하기', markSize: '크기', markPlaceholder: '채널 이름', markDrag: '그림 위에서 끌어 옮깁니다.', lead_mark: '워터마크', none: '없음',
    upHelp: '영상을 더 크고 선명하게 만듭니다. 짧게 미리 뽑으면 돋보기로 차이가 보입니다.', asIs: '그대로', x2: '2배', k4: '4K', k4Only: '4K는 RTX VSR로 만듭니다.', upPreview: '{n}초 미리 보기', upHub: '모델 허브 열기', upMore: '자세히', upLess: '접기', upEnv: '실행 환경', upModel: '모델', upVae: 'VAE', upQuality: '품질', upStrength: '세기', upSlow: '느리지만 가장 선명합니다.', upTooBig: 'SeedVR2는 작은 영상용입니다. 결과가 약 {max}백만 화소까지인데 이 영상은 {now}백만 화소가 됩니다. RTX VSR을 쓰세요.', upFast: '빠릅니다. 4K까지 됩니다.', lead_up: '선명하게', loupeNow: '키우기 전', loupeUp: '키운 뒤',
    holdOriginal: '그림을 누르고 있으면 원본', undo: '되돌리기', redo: '다시 하기', space: 'Space 멈춤',
    backToEdit: '편집으로 돌아가기', seeResult: '만든 결과 보기', stale: '그 뒤 설정이 바뀜', inLibrary: '라이브러리에서 보기', download: '내려받기',
    quality_balanced: '균형', quality_high: '높음', preview: '{n}초 미리 보기', folder: '저장 위치', folderAuto: '자동', goes: '내보내면 라이브러리에 바로 들어갑니다.',
    export: '내보내기', stop: '멈추기', saved: '저장됨', saving: '저장 중…', unsaved: '아직 저장 안 됨', working: '만드는 중 · {n}%', waiting: '준비 중…', importing: '가져오는 중 · {n}%', stopped: '멈췄습니다.',
    emptyTitle: '마무리할 영상을 올려놓으세요', emptyHelp: '앞뒤를 자르고, 화면을 맞추고, 자막을 얹고, 선명하게 키운 뒤 내보냅니다. 원본은 그대로 남습니다.', fromAssets: '라이브러리에서 고르기', fromFile: '파일 열기', recent: '최근 만든 영상', emptyResult: '만든 결과가 여기에 보입니다', hiddenOn: '이 화면에 없는 예전 설정이 켜져 있습니다: {list}.', hiddenOff: '끄기', old_title: '제목', old_bars: '위아래 띠', old_color: '색 맞추기', old_fps: '프레임 수', old_webm: 'WebM'
  }
});
