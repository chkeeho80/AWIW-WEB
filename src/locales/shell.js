import { registerMessages } from '../../shared/i18n.js';

registerMessages('shell', {
  en: {
    navYouTube:'YouTube',youtubeSettings:'Connect your YouTube account and read your channel and uploaded videos.',
    navGroupKeep:'Keep',navGroupMake:'Make',navGroupConnect:'Connect',navHome:'Home',homeWorkspace:'Resume a saved work, explore your library, or start something new.',navRecords:'Records',searchShort:'Search',searchNavigate:'Search and navigate',searchHint:'Find assets, workspaces and settings',searchNoResults:'No matching workspaces or assets.',searchAssets:'Assets',searchWorkspaces:'Workspaces',
    navEdit:'Edit', editLabel:'Image and video editing', imageEditorTitle:'Image editor', videoEditorTitle:'Video editor', imageEditor:'Edit an existing image and save a new result.', videoEditor:'Finish your video with framing, titles, captions, watermarks and color.',
    navAudioAssets:'Music & voice',modelLibraryTabs:'Model library sections',navCharacterAssets:'Characters', characterAssets:'Browse each character’s approved references and previous generated images.',
    navCanvasAssets: 'Film', canvasAssets: 'What the films made, film by film.',
    documentTitle: 'Assets · AWIW',
    navReminique:'Reminique', navReminiqueSpace:'Memory map', reminiqueLabel:'Creative memory', reminiqueSpace:'Explore connections between works, media and conversations.',
    navSynavique:'SYNAVIQUE', navSynaviqueChat:'SYNAVIQUE', synaviqueLabel:'AI collaboration', synaviqueChat:'Discuss with your locally signed-in Codex and Claude CLIs. Conversations stay in the local database.',
    navAssets: 'Library', navComposer: 'Create', navComfy: 'ComfyUI', navCivitai: 'Civitai', navSettings: 'Settings',
    navModels: 'Models', navComponents: 'Components', navImages: 'Images', navVideos: 'Videos', navMusic: 'Music', navVoice:'Voice', navMotion:'Motion', motionComposer:'Make the person in a picture follow the motion of a reference video', voiceComposer:'Create speech or transcribe audio with local models',  
     navImage: 'Image', navVideo: 'Video',  navDirector: 'Director', navFilm: 'Film', navCanvas: 'Canvas', navStories: 'Stories',       
    navLauncher: 'Launcher', navWorkspace: 'Workspace', navModelHub: 'Model Hub', navUpdates: 'Updates', navCustomNodes: 'Custom Nodes', navConsole: 'Console',
    navCurate: 'Curate', navSearch: 'Search', navStudio: 'Studio', navGeneral: 'General', navAiConnections: 'AI connections', aiConnections: 'Connect external AI apps to local AWIW tools, and manage the ChatGPT web tunnel.', navDownloads: 'Downloads', navAppUpdates: 'Updates', appUpdates: 'Check AWIW versions, read release notes and update the app.',
     
    navCharacterStudio: 'Character', characterStudio: 'Define a character, choose a canonical portrait and create reusable reference images.',
    
     
    workspaceLoading: 'Loading workspace…', workspaceLoadError: 'The workspace could not be loaded. Please try again.', workspaceUpdated: 'AWIW was updated after this page opened. Refresh to open it.', reload: 'Refresh',
    imageComposer: 'Create new images with your local models and references.',
    
    musicComposer: 'Write lyrics and song styles, choose a music engine, then generate.',
    videoComposer: 'Generate or import video clips, arrange your timeline, and assemble your video.',
    directorFilm: 'Watch what is made as a film, cut by cut, and say what to change.',
    directorCanvas: 'Put text, pictures and videos anywhere, wire them together and make new ones from them.',
    directorStories: 'Keep each story\'s bible — its people, places, rules, episodes and scenes — and make it scene by scene on the film.',
    directorLabel: 'Director',
    skip: 'Skip to workspace', navigation: 'Main navigation', home: 'AWIW home', workspaces: 'Workspaces', utilities: 'Utilities',
    liveModels: 'Models is connected',  openNavigation: 'Open navigation', about: 'About AWIW',
      subnavigation: 'Workspace navigation', closePanel: 'Close panel', 
     
      
     
     continue: 'Continue exploring',
    assetsLabel: 'Models · Images · Videos · Music · Prompts', promptsLabel: 'Prompts · Images · Videos · Music', comfyLabel: 'Environments · Workflows', civitaiLabel: 'Explore · Prepare posts',
    musicAssets: 'Listen to your music and radio dramas, and reopen supported settings in the matching composer.',
    models: 'Browse registered model folders and inspect file information and metadata.', components: 'Manage encoders, VAEs and other supporting model files in your library.', imageAssets: 'Browse your images, generation details and related models.', videoAssets: 'Browse your videos and bring them into Video Composer.',
    compose: 'Compose prompts with styles, color, and optional local AI.', launcher: 'Register a local ComfyUI installation and configure how it starts.',
    workspace: 'Work with workflows, nodes, prompts, and results in one place.', modelHub: 'Browse and install models for the selected ComfyUI environment.', comfyUpdates: 'Review ComfyUI and component versions and update plans.', nodes: 'Review installed nodes, available additions, and missing dependencies.', console: 'Use commands and view output for the selected environment.',
    curate: 'Build image feeds with people, models, base models, and prompt rules.', search: 'Find models, versions, files, and local availability.', studio: 'Prepare image posts and article drafts.', civitaiUpdates: 'Read announcements, changelogs, and articles.',
    tasksTitle: 'Tasks', activityTitle: 'Activity', tasks: 'Follow ongoing work and recent results. Completed work stays in Activity.', activity: 'Find past changes, results, and details across your workspaces.', general: 'Choose your interface language and display preferences.', civitaiSettings: 'Manage Civitai connection and account settings.', downloads: 'Choose default and category-specific download folders.',
    readOnly: 'Original files are read-only', preview: 'Feature preview',  sample: 'Sample', origin: 'Origin', stage: 'Stage', destination: 'Destination', openAssets: 'Open in Assets', cancel: 'Cancel', retry: 'Retry', removeHistory: 'Remove from history',
    appearance: 'Display and behavior', language: 'Language',  size: 'Interface size', sizeHelp: 'The workspace adapts to your window size.', motion: 'Reduce motion', 
    connection: 'Civitai connection', connectionHelp: 'Connection settings preview. API keys are not collected or stored yet.',  apiKey: 'Personal API key',  disconnected: 'Not connected', 
    downloadSettings: 'Download settings',  engine: 'Engine', downloadDestination: 'Choose a destination when selecting a file to download in Civitai.', saveSettings: 'Save settings',
     storageUnavailable: 'Language changed for this session. Browser storage is unavailable.',  active: 'Active', attention: 'Attention'
  },
  ko: {
    navYouTube:'YouTube',youtubeSettings:'YouTube 계정을 연결하고 내 채널과 업로드한 영상을 조회하세요.',
    navGroupKeep:'보관',navGroupMake:'제작',navGroupConnect:'연결',navHome:'홈',homeWorkspace:'저장한 작업을 이어가거나 라이브러리를 둘러보고 새 작업을 시작하세요.',navRecords:'기록',searchShort:'검색',searchNavigate:'검색 · 이동',searchHint:'자산·작업 공간·설정 찾기',searchNoResults:'일치하는 작업 공간이나 자산이 없어요.',searchAssets:'자산',searchWorkspaces:'작업 공간',
    navEdit:'편집', editLabel:'이미지와 영상 편집', imageEditorTitle:'이미지 편집', videoEditorTitle:'영상 편집', imageEditor:'기존 이미지를 편집하고 새 결과로 저장하세요.', videoEditor:'화면 구성·제목·자막·워터마크·색감으로 영상을 마무리하세요.',
    navAudioAssets:'음악·음성',modelLibraryTabs:'모델 라이브러리 분류',navCharacterAssets:'캐릭터', characterAssets:'캐릭터별로 승인된 참조와 이전 생성 이미지를 살펴보세요.',
    navCanvasAssets: '필름', canvasAssets: '영화에서 만든 것을 영화별로 봅니다.',
    documentTitle: '자산 · AWIW',
    navReminique:'레미니크', navReminiqueSpace:'기억 지도', reminiqueLabel:'창작 기억', reminiqueSpace:'작업과 자료, 대화 사이의 연결을 따라가요.',
    navSynavique:'시나비크', navSynaviqueChat:'SYNAVIQUE', synaviqueLabel:'AI 협업', synaviqueChat:'로컬 CLI에 로그인한 Codex와 Claude가 함께 대화합니다. 기록은 웹앱의 DB에 보관합니다.',
    navAssets: '라이브러리', navComposer: '만들기', navComfy: 'ComfyUI', navCivitai: 'Civitai', navSettings: '설정',
    navModels: '모델', navComponents: '보조 모델', navImages: '이미지', navVideos: '영상', navMusic: '음악', navVoice:'음성', navMotion:'동작 따라하기', motionComposer:'그림 속 사람이 참조 영상의 동작을 따라 하게 만듭니다', voiceComposer:'로컬 모델로 음성을 만들거나 오디오를 텍스트로 받아씁니다',  
     navImage: '이미지', navVideo: '영상',  navDirector: '디렉터', navFilm: '필름', navCanvas: '캔버스', navStories: '스토리',        
    navLauncher: '실행 환경', navWorkspace: '작업 공간', navModelHub: '모델 허브', navUpdates: '업데이트', navCustomNodes: '커스텀 노드', navConsole: '콘솔',
    navCurate: '큐레이션', navSearch: '검색', navStudio: '스튜디오', navGeneral: '일반', navAiConnections: '외부 AI 연결', aiConnections: '외부 AI 앱에 로컬 AWIW 도구를 연결하고 ChatGPT 웹 터널을 관리합니다.', navDownloads: '다운로드', navAppUpdates: '업데이트', appUpdates: 'AWIW 버전과 변경 내용을 확인하고 앱을 업데이트합니다.',
     
    navCharacterStudio: '캐릭터', characterStudio: '캐릭터의 외형을 정하고 기준 얼굴과 재사용할 참조 이미지를 만드세요.',
    
     
    workspaceLoading: '작업 공간을 불러오는 중…', workspaceLoadError: '작업 공간을 불러오지 못했어요. 다시 시도해 주세요.', workspaceUpdated: '이 페이지를 연 뒤 AWIW가 새로 바뀌었어요. 새로고침하면 열려요.', reload: '새로고침',
    imageComposer: '내 모델과 레퍼런스로 새 이미지를 만드세요.',
    
    musicComposer: '가사와 곡 스타일을 작성하고 음악 엔진을 골라 생성하세요.',
    videoComposer: '영상을 생성하거나 가져와 타임라인에 배치하고 하나의 작품으로 이어 붙이세요.',
    directorFilm: '만든 것을 컷별 영화로 보고, 바꿀 점을 말하세요.',
    directorCanvas: '글, 그림, 영상을 어디에나 놓고 선으로 이어서 새로 만드세요.',
    directorStories: '스토리마다 바이블(인물, 장소, 규칙, 회차와 장면)을 정리해 두고, 필름에서 장면별로 만들어요.',
    directorLabel: '디렉터',
    skip: '작업 영역으로 건너뛰기', navigation: '주요 탐색', home: 'AWIW 홈', workspaces: '작업 공간', utilities: '공통 도구',
    liveModels: '모델 실제 연결',  openNavigation: '내비게이션 열기', about: 'AWIW 안내',
      subnavigation: '세부 기능', closePanel: '패널 닫기', 
     
      
     
     continue: '계속 둘러보기',
    assetsLabel: '모델 · 이미지 · 영상 · 음악 · 프롬프트', promptsLabel: '프롬프트 · 이미지 · 영상 · 음악', comfyLabel: '환경 · 워크플로', civitaiLabel: '탐색 · 게시 준비',
    musicAssets: '음악과 라디오 드라마를 듣고 지원되는 생성 설정을 해당 컴포저에서 다시 사용합니다.',
    models: '등록한 모델 폴더를 탐색하고 파일 정보와 메타데이터를 확인합니다.', components: '인코더, VAE 등 생성에 필요한 보조 모델 파일을 관리합니다.', imageAssets: '이미지와 생성 정보, 관련 모델을 살펴봅니다.', videoAssets: '보관한 영상을 살펴보고 영상 컴포저에서 다시 사용합니다.',
    compose: '스타일과 색을 조합하고 필요할 때 로컬 AI로 프롬프트를 다듬습니다.', launcher: '로컬 ComfyUI 설치 환경을 등록하고 실행 방법을 설정합니다.', workspace: '워크플로, 노드, 프롬프트와 결과를 같은 공간에서 다룹니다.',
    comfyUpdates: 'ComfyUI와 구성요소의 버전 및 업데이트 계획을 확인합니다.', nodes: '설치한 노드, 추가할 노드와 누락된 의존성을 살펴봅니다.', console: '선택한 환경의 명령 입력과 실행 출력을 확인합니다.',
    modelHub: '선택한 ComfyUI 환경에서 사용할 모델을 탐색하고 설치합니다.',
    curate: '사용자, 모델, 기반 모델과 프롬프트 규칙으로 이미지 피드를 구성합니다.', search: '모델의 버전, 파일과 로컬 보유 여부를 확인합니다.', studio: '이미지 게시물과 아티클의 초안을 준비합니다.', civitaiUpdates: '공식 공지, 변경내역과 아티클을 확인합니다.',
    tasksTitle: '작업', activityTitle: '활동 기록', tasks: '진행 중인 작업과 최근 결과를 확인합니다. 완료된 내용은 활동 기록에 남습니다.', activity: '각 작업 공간에서 변경한 내용과 지난 결과를 찾아봅니다.', general: '화면 언어와 표시 방식을 설정합니다.', civitaiSettings: 'Civitai 접속과 계정 연결 정보를 관리합니다.', downloads: '기본 저장 폴더와 분류별 다운로드 폴더를 설정합니다.',
    readOnly: '원본 파일 읽기 전용', preview: '기능 구성 미리보기',  sample: '예시', origin: '출처', stage: '단계', destination: '저장 위치', openAssets: '자산에서 보기', cancel: '취소', retry: '다시 시도', removeHistory: '기록에서 제거',
    appearance: '표시와 동작', language: '언어',  size: '화면 크기', sizeHelp: '작업 공간은 창 크기에 맞춰 배치됩니다.', motion: '움직임 줄이기', 
    connection: 'Civitai 연결', connectionHelp: '연결 설정 미리보기입니다. API 키는 아직 입력하거나 저장하지 않습니다.',  apiKey: '개인 API 키',  disconnected: '미연결', 
    downloadSettings: '다운로드 설정',  engine: '엔진', downloadDestination: 'Civitai에서 다운로드할 파일을 선택할 때 저장 위치를 지정합니다.', saveSettings: '설정 저장',
     storageUnavailable: '이번 세션의 언어를 변경했습니다. 브라우저 저장소를 사용할 수 없습니다.',  active: '진행 중', attention: '확인 필요'
  }
});
