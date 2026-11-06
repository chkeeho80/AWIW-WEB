import { registerMessages } from '../i18n.js';

registerMessages('videoUpscale',{en:{modelHub:'Prepare SeedVR2 models',nodeSetup:'Prepare AWIW nodes'},ko:{modelHub:'SeedVR2 모델 준비',nodeSetup:'AWIW 노드 준비'}});

registerMessages('videoUpscale', {
  en: {
    singleClip:'Selected video',singleClipHelp:'Uses the selected video’s trim and original audio.',singleSequence:'Video with trim and soundtrack',singleSequenceHelp:'Uses the saved video range and soundtrack settings.',singleNoSequence:'No saved video range is available yet.',singleTemporal:'SeedVR2 restores the selected range together, keeping neighboring frames in context.',singleOriginal:'The original video stays unchanged. Track the new MP4 in Exports.',
    title: 'AI video upscale', help: 'Improve video detail and save a separate 2× MP4 with SeedVR2.', close: 'Close',
    target: 'Video to upscale', sequence: 'Full timeline', sequenceHelp: '{count} clips, in order with their trims.', clip: 'Previewed clip', clipHelp: 'Upscale this clip with its timeline trim when selected.', noClip: 'Preview a completed video first.', noSequence: 'Add clips to the timeline first.',
    scale: '2× resolution', dimensions: '{width} × {height} → {outputWidth} × {outputHeight}', dimensionsPending: 'Source dimensions will be checked before export starts.',
    output: 'SDR MP4 · Keeps frame rate and audio when present', mixedSizes: 'Clips with different sizes fit inside the first clip’s output size.',
    temporal: 'SeedVR2 restores each selected clip range together. It does not smooth transitions between clips.', memory: 'Processes short windows of {frames} frames. Memory use still depends on resolution and the model.',
    memoryUnknown: 'Memory use depends on the selected range, resolution and model.',
    memoryWhole: 'The selected range is checked against a {gib} GiB working-tensor budget. Shorten the range if it exceeds this budget. GPU memory use also depends on the model.',
    releaseOn: 'Auto release unloads models after the export.', releaseOff: 'Auto release is off. Models may stay loaded after the export.',
    original: 'Original clips stay unchanged. Track the new MP4 in Exports.', advanced: 'Model files', model: 'Upscale model', vae: 'VAE', chooseModel: 'Choose an installed model', chooseVae: 'Choose an installed VAE',
    checking: 'Checking SeedVR2…', ready: 'SeedVR2 is ready', refresh: 'Check again', loadFailed: 'SeedVR2 availability could not be checked.',
    noEnvironment: 'Choose a ComfyUI environment and start it to check AI upscaling.', noProject: 'Open a video project first.',
    unavailable: 'SeedVR2 is not ready in this environment. Check its nodes and installed model files.', missingNodes: 'Missing ComfyUI nodes: {nodes}',
    disabled: 'Finish the current project operation before upscaling.', selectionRequired: 'Choose an installed upscale model and VAE.',
    tooLarge: 'The 2× output for {name} ({width} × {height}) exceeds this engine’s limit. Use a smaller source video.',
    tooFast: '{name} uses {fps} FPS. This engine supports up to {maxFps} FPS; choose a lower-frame-rate source.',
    limit: 'Maximum side: {side} px · Maximum pixels: {pixels}', selectedVideo: 'Selected video', submit: 'Upscale 2×', submitting: 'Starting upscale…', failed: 'The upscale export could not be started. Try again.',
  },
  ko: {
    singleClip:'선택한 영상',singleClipHelp:'선택한 영상의 자르기 범위와 원본 오디오를 사용해요.',singleSequence:'자르기·오디오를 적용한 영상',singleSequenceHelp:'저장된 영상 구간과 사운드트랙 설정을 사용해요.',singleNoSequence:'저장된 영상 구간이 아직 없어요.',singleTemporal:'선택한 구간을 함께 복원해 인접한 프레임의 맥락을 유지해요.',singleOriginal:'원본 영상은 그대로 유지돼요. 새 MP4의 진행 상황은 내보내기에서 확인하세요.',
    title: 'AI 영상 업스케일', help: 'SeedVR2로 영상의 디테일을 복원하고 별도의 2배 해상도 MP4로 저장해요.', close: '닫기',
    target: '업스케일할 영상', sequence: '타임라인 전체', sequenceHelp: '클립 {count}개를 순서와 트림대로 처리해요.', clip: '미리보기 클립', clipHelp: '타임라인 클립을 선택했다면 트림 범위대로 처리해요.', noClip: '완성된 영상을 먼저 미리보기하세요.', noSequence: '타임라인에 클립을 먼저 추가하세요.',
    scale: '해상도 2배', dimensions: '{width} × {height} → {outputWidth} × {outputHeight}', dimensionsPending: '내보내기 전에 원본 해상도를 확인해요.',
    output: 'SDR MP4 · 프레임 속도와 기존 오디오 유지', mixedSizes: '크기가 다른 클립은 첫 클립의 출력 크기에 맞춰 배치해요.',
    temporal: '각 클립에서 선택한 구간을 함께 복원해요. 클립 사이의 전환을 매끄럽게 만드는 기능은 아니에요.', memory: '프레임 {frames}개씩 짧은 구간으로 처리해요. 메모리 사용량은 해상도와 모델에 따라 달라요.',
    memoryUnknown: '메모리 사용량은 선택 구간, 해상도와 모델에 따라 달라요.',
    memoryWhole: '선택 구간의 작업 텐서를 최대 {gib}GiB 예산으로 확인해요. 초과하면 구간을 줄여주세요. GPU 메모리 사용량은 모델에 따라서도 달라요.',
    releaseOn: '자동 해제가 켜져 있어 내보내기 후 모델을 해제해요.', releaseOff: '자동 해제가 꺼져 있어 내보내기 후 모델이 메모리에 남을 수 있어요.',
    original: '원본 클립은 그대로 유지돼요. 새 MP4의 진행 상황은 내보내기에서 확인하세요.', advanced: '모델 파일', model: '업스케일 모델', vae: 'VAE', chooseModel: '설치된 모델 선택', chooseVae: '설치된 VAE 선택',
    checking: 'SeedVR2 확인 중…', ready: 'SeedVR2 사용 가능', refresh: '다시 확인', loadFailed: 'SeedVR2 사용 가능 여부를 확인하지 못했어요.',
    noEnvironment: 'ComfyUI 환경을 선택하고 실행하면 AI 업스케일을 확인할 수 있어요.', noProject: '영상 프로젝트를 먼저 여세요.',
    unavailable: '이 환경에서 SeedVR2를 사용할 준비가 되지 않았어요. 노드와 설치된 모델 파일을 확인하세요.', missingNodes: '필요한 ComfyUI 노드: {nodes}',
    disabled: '진행 중인 프로젝트 작업을 마친 뒤 업스케일하세요.', selectionRequired: '설치된 업스케일 모델과 VAE를 선택하세요.',
    tooLarge: '{name}의 2배 출력({width} × {height})이 엔진의 처리 한도를 넘어요. 더 작은 원본 영상을 사용하세요.',
    tooFast: '{name}의 프레임 속도는 {fps}FPS예요. 이 엔진은 최대 {maxFps}FPS까지 지원하므로 더 낮은 프레임 속도의 원본을 선택하세요.',
    limit: '긴 변 최대 {side}px · 픽셀 수 최대 {pixels}', selectedVideo: '선택한 영상', submit: '2배 업스케일', submitting: '업스케일 시작 중…', failed: '업스케일 내보내기를 시작하지 못했어요. 다시 시도하세요.',
  },
});
