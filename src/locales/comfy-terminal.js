import { registerMessages } from '../i18n.js';
registerMessages('comfyTerminal', {
  en: {
    hello:'Talk to ComfyUI’s Python',helloSub:'Install or remove packages and check versions here. ComfyUI does not have to be on.',often:'Often used',saveThis:'+ Save what I typed',backToNew:'↓ Back to the newest output',stopShort:'Stop',openSession:'Open a session',placeholder:'Type a command or pick one below',placeholderReply:'Running · if it asks something, answer here',otherPython:'As typed, this goes to this PC’s own Python, not ComfyUI’s.',useEnvPython:'Use ComfyUI’s Python',placeholderWait:'Waiting for the shell…',placeholderClosed:'Open a session to type commands',
    
    fullTranscript:'Full session transcript',legacyOutput:'Earlier session output',legacyHelp:'This output predates structured command records. Its command boundaries and exit codes are not inferred.',recordsDropped:'Earlier command records omitted ({count})',record_running:'Running',record_completed:'Completed',record_failed:'Failed',record_interrupted:'Interrupted',record_unknown:'Completion unconfirmed',unknownExit:'The shell did not report a verified command exit code.',commandExit:'Exit code {code}',commandDuration:'{seconds}s',recordTruncated:'Earlier output trimmed',
    sessionInfo:'This session',environment:'Environment',shell:'Shell',pythonExecutable:'Python',started:'Started',retainedCommands:'Commands retained',liveCommand:'Current command',replyMode:'Reply to running command',userPermissions:'Commands run with your local user permissions.',sessionOutput:'Session transcript',insert:'Insert',

    sessionActions: 'Session controls',
    removeSession: 'Remove session', endBeforeRemove: 'End a session before removing it from this list.', removedSessions: 'Removed sessions ({count})', restoreSession: 'Restore', restoreSessionNamed: 'Restore {name}',
    workingFolder: 'Working folder', environmentHelp: 'Local shell · ComfyUI does not need to be running', close: 'Close', about: 'About this console', idle: 'No session',
    title: 'Console', description: 'A persistent shell in this ComfyUI environment. Working folder and environment changes stay in this session.', limitation: 'Line-based programs and interactive replies are supported. Full-screen terminal programs are not supported.',
    newSession: 'New session', sessions: 'Sessions', noSession: 'Open a console session to run commands in the selected environment.', noEnvironment: 'Select a local ComfyUI environment first.',
    starting: 'Starting', ready: 'Ready', running: 'Running command', interrupting: 'Interrupting', ended: 'Ended',
    interrupt: 'Interrupt command', end: 'End session', follow: 'Follow output', copy: 'Copy transcript', copied: 'Transcript copied.', output: 'Console output', command: 'Command', input: 'Reply to running command', run: 'Run command', sendInput: 'Send input',
    commandHelp: 'Enter to run · Up / Down for command history. Commands run with your local user permissions.', inputHelp: 'Your reply goes to the running program. It is not saved in command history.',
    save: 'Save command', saved: 'Saved commands', noSaved: 'Save commands you want to reuse.', remove: 'Remove saved command', templates: 'Insert diagnostic command', chooseTemplate: 'Choose a template…', python: 'Python version', pythonPath: 'Python executable', pip: 'Pip version', packages: 'Installed Python packages',
    templateHelp: 'Templates and saved commands fill the input; they run only when you press Run.', loading: 'Loading console…', error: 'Console request failed.', endedHelp: 'This transcript is retained. Open a new session to run commands.', truncated: 'Earlier output was trimmed to keep this transcript bounded.', reset: 'The shell restarted during an interrupt; its working folder was retained, but shell variables were reset.',
  },
  ko: {
    hello:'ComfyUI의 Python에게 말하기',helloSub:'패키지를 깔거나 지우고, 버전을 확인하는 곳이에요. ComfyUI가 꺼져 있어도 돼요.',often:'자주 쓰는 것',saveThis:'+ 지금 쓴 명령 저장',backToNew:'↓ 새 출력으로',stopShort:'멈추기',openSession:'세션 열기',placeholder:'명령을 쓰거나 아래에서 고르세요',placeholderReply:'실행 중이에요 · 무언가 물어보면 여기에 대답하세요',otherPython:'이대로 쓰면 ComfyUI가 아니라 이 PC의 다른 Python으로 가요.',useEnvPython:'ComfyUI의 Python으로 바꾸기',placeholderWait:'셸을 기다리는 중…',placeholderClosed:'세션을 열면 명령을 쓸 수 있어요',
    
    fullTranscript:'세션 전체 출력',legacyOutput:'이전 세션 출력',legacyHelp:'명령별 기록 기능 이전의 출력입니다. 명령 경계나 종료 코드를 추정하지 않습니다.',recordsDropped:'이전 명령 기록 {count}개 생략',record_running:'실행 중',record_completed:'완료',record_failed:'실패',record_interrupted:'중단됨',record_unknown:'완료 확인 안 됨',unknownExit:'셸이 확인된 명령 종료 코드를 보고하지 않았습니다.',commandExit:'종료 코드 {code}',commandDuration:'{seconds}초',recordTruncated:'이전 출력 일부 생략',
    sessionInfo:'이 세션',environment:'환경',shell:'셸',pythonExecutable:'Python',started:'시작',retainedCommands:'보관된 명령',liveCommand:'현재 명령',replyMode:'실행 중인 명령에 응답',userPermissions:'명령은 이 PC의 현재 사용자 권한으로 실행됩니다.',sessionOutput:'세션 출력',insert:'넣기',

    sessionActions: '세션 관리',
    removeSession: '세션 삭제', endBeforeRemove: '목록에서 삭제하려면 먼저 세션을 종료하세요.', removedSessions: '삭제한 세션 ({count})', restoreSession: '복구', restoreSessionNamed: '{name} 복구',
    workingFolder: '작업 폴더', environmentHelp: '로컬 셸 · ComfyUI가 꺼져 있어도 사용할 수 있어요', close: '닫기', about: '콘솔 사용 안내', idle: '세션 없음',
    title: '콘솔', description: '선택한 ComfyUI 환경에서 유지되는 셸입니다. 작업 폴더와 환경 변수 변경은 이 세션에 유지됩니다.', limitation: '줄 단위 명령과 실행 중 응답 입력을 지원합니다. 전체 화면 터미널 프로그램은 지원하지 않습니다.',
    newSession: '새 세션', sessions: '세션', noSession: '콘솔 세션을 열면 선택한 환경에서 명령을 실행할 수 있습니다.', noEnvironment: '먼저 로컬 ComfyUI 환경을 선택하세요.',
    starting: '시작 중', ready: '입력 가능', running: '명령 실행 중', interrupting: '중단 중', ended: '종료됨',
    interrupt: '명령 중단', end: '세션 종료', follow: '새 출력 따라가기', copy: '기록 복사', copied: '콘솔 기록을 복사했습니다.', output: '콘솔 출력', command: '명령', input: '실행 중인 명령에 응답', run: '명령 실행', sendInput: '응답 보내기',
    commandHelp: 'Enter로 실행 · 위/아래 화살표로 이전 명령. 명령은 현재 사용자 권한으로 실행됩니다.', inputHelp: '입력은 실행 중인 프로그램으로 전달되며 명령 기록에는 저장하지 않습니다.',
    save: '명령 저장', saved: '저장한 명령', noSaved: '다시 사용할 명령을 저장할 수 있습니다.', remove: '저장한 명령 삭제', templates: '진단 명령 넣기', chooseTemplate: '템플릿 선택…', python: 'Python 버전', pythonPath: 'Python 실행 파일', pip: 'Pip 버전', packages: '설치된 Python 패키지',
    templateHelp: '템플릿과 저장한 명령은 입력란에만 들어갑니다. 실행 버튼을 눌러야 실행됩니다.', loading: '콘솔 불러오는 중…', error: '콘솔 요청을 처리하지 못했습니다.', endedHelp: '이 세션의 기록은 보관됩니다. 새 세션을 열면 명령을 실행할 수 있습니다.', truncated: '기록 크기 제한으로 오래된 출력 일부가 생략되었습니다.', reset: '중단 과정에서 셸이 다시 시작되었습니다. 작업 폴더는 유지됐지만 셸 변수는 초기화됐습니다.',
  },
});
