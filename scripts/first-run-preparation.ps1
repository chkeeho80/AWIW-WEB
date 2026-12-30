# Pure preparation state and existing-owner adapters. Loading this file performs
# no I/O, installation, UI creation, or network requests.
# The one place that names the app's own Node.js version.
. (Join-Path $PSScriptRoot 'managed-node-bootstrap.ps1')

function Read-AwiwFirstRunWindowsUiLanguage {
    # The process UI culture can differ from Windows' actual display language.
    # Read the native user UI language without changing locale or preferences.
    if (-not ('Awiw.FirstRun.WindowsLanguage' -as [type])) {
        Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
namespace Awiw.FirstRun {
    public static class WindowsLanguage {
        [DllImport("kernel32.dll")]
        public static extern ushort GetUserDefaultUILanguage();
    }
}
'@ -ErrorAction Stop | Out-Null
    }
    $languageId = [Awiw.FirstRun.WindowsLanguage]::GetUserDefaultUILanguage()
    return [Globalization.CultureInfo]::GetCultureInfo([int]$languageId).Name
}

function Get-AwiwFirstRunLanguage {
    try {
        $name = Read-AwiwFirstRunWindowsUiLanguage
        if ($name -is [string] -and $name -match '^ko(?:-[a-zA-Z0-9]+)*$') { return 'ko' }
    } catch { }
    return 'en'
}

function Get-AwiwFirstRunText([string]$Text, [string]$Language = 'en') {
    if ($Language -ne 'ko') { return $Text }
    # Deliberately exact lookups, of the whole text, then of each line and of a line that ends in a path, an address or a
    # file name: unknown technical/tool messages remain intact.
    $korean = @{
        'AWIW Setup' = 'AWIW 시작 준비'
        'Starting your workspace' = '작업실을 시작하고 있어요'
        'AWIW is starting. You can open it as soon as it is ready.' = 'AWIW를 시작하고 있어요. 준비가 끝나면 열 수 있어요.'
        'Checking the app-owned runtime' = '앱 실행 환경을 확인하고 있어요'
        'Checking application dependencies' = '앱 부품을 확인하고 있어요'
        'Startup logs' = '시작 로그'
        'Startup has paused. Existing files are preserved.' = '시작이 잠시 멈췄어요. 기존 파일은 보존돼요.'
        'AWIW keeps running if you close this window.' = '이 창을 닫아도 AWIW는 계속 실행돼요.'
        'AWIW is not ready anymore. Run AWIW again to check its current state.' = '앱 상태가 바뀌었어요. AWIW를 다시 실행해 현재 상태를 확인해 주세요.'
        'AWIW Environment Recovery' = 'AWIW 환경 복구'
        'Restoring your workspace' = '작업실 환경을 복구하고 있어요'
        'Checking existing components and recovering what needs attention.' = '기존 부품을 확인하고 필요한 부분을 복구해요.'
        'Continue recovery' = '이어서 복구하기'
        'Recovery has paused. Existing files are preserved.' = '복구가 잠시 멈췄어요. 기존 파일은 보존돼요.'
        'Recovery logs' = '복구 로그'
        'Existing preparation records or required files need attention. Check the recovery logs and ComfyUI › Launcher in AWIW. Existing files are preserved.' = '기존 준비 기록이나 필수 파일을 확인해야 해요. 복구 로그와 AWIW의 ComfyUI › 실행 환경을 확인해 주세요. 기존 파일은 보존돼요.'
        'Recovery continues if you close this window.' = '창을 닫아도 복구는 계속돼요.'
        'Preparing your workspace' = '작업실을 준비하고 있어요'
        'Setting up what AWIW needs on this PC.' = '이 PC에서 AWIW를 시작할 준비를 하고 있어요.'
        'Preparation status is unavailable. Your files are preserved. Check the logs, then try again.' = '준비 상태를 읽지 못했어요. 기존 파일은 보존됐습니다. 로그를 확인한 뒤 다시 실행해 주세요.'
        'Check again' = '다시 확인'
        'Your workspace is ready' = '작업실이 준비됐어요'
        'Open AWIW' = 'AWIW 열기'
        'Close' = '닫기'
        'Hehe, this one takes a while' = '헤헷, 좀 걸리네요?'
        'This is the big one. Hang on' = '이게 제일 커요. 조금만요'
        'Let me have a look' = '어디까지 됐나 볼까요'
        "I'm right here!" = '저 여기 있어요!'
        'Coffee break?' = '커피 한 잔 어때요?'
        'You can close this. I keep going' = '창은 닫아도 돼요. 계속할게요'
        'What will you make first?' = '제일 먼저 뭐 만들 거예요?'
        'One, two! One, two!' = '하나, 둘! 하나, 둘!'
        'Nice view up here' = '여기 경치 좋네요'
        'I was not asleep' = '앗, 안 잤어요'
        'Hey, that tickles!' = '앗, 간지러워요!'
        'Hee hee' = '히힛'
        'Whoa!' = '으악!'
        'Hm? Did you call me?' = '응? 저 불렀어요?'
        'Ow, stop poking me' = '아야, 그만 눌러요'
        'Too loud! Stop it!' = '시끄러워! 그만 눌러!'
        'I said STOP!' = '그만하라니까!!'
        'Now I am really angry!' = '나 진짜 화났어!'
        'AAARGH!!' = '으아아아악!!'
        'Hmph. Go and press that one' = '흥. 저기 열기나 눌러'
        'You again?' = '또 너야?'
        '... gone?' = '…갔나?'
        'I told you to stop!' = '아까 그만하랬지!'
        'You never listen!' = '말을 안 듣네?!'
        'Stop! Stop! STOP!' = '그만! 그만! 그만!!'
        'This is my last warning!' = '마지막 경고야!'
        'I said, press THAT one' = '열기 누르라고 했다?'
        'Haah ... do as you like' = '하… 마음대로 해'
        '... are you bored?' = '…혹시 심심해요?'
        'All right, friends then!' = '좋아요, 친구 해요!'
        'Come back any time' = '심심하면 또 와요'
        'Minimize' = '최소화'
        'Continue setup' = '이어서 준비하기'
        'Setup has paused. Completed files are preserved.' = '준비가 잠시 멈췄어요. 완료한 파일은 보존돼요.'
        'Generation models can be added when you need them.' = '생성 모델은 필요한 기능에서 준비할 수 있어요.'
        'Setup logs' = '설치 로그'
        'Setup continues if you close this window.' = '창을 닫아도 설치는 계속돼요.'
        'Unable to refresh setup status. Please check the setup logs.' = '상태 표시를 갱신하지 못했어요. 설치 로그를 확인해 주세요.'
        'Git tools' = 'Git 도구'
        'ComfyUI source' = 'ComfyUI 소스'
        'Python runtime' = 'Python 실행 환경'
        'PyTorch and ComfyUI packages' = 'PyTorch · ComfyUI 패키지'
        'AWIW extensions' = 'AWIW 확장 기능'
        'GPU acceleration (optional)' = 'GPU 가속 준비 (선택)'
        'Runtime checks' = '실행 환경 검사'
        'Built-in environment' = '내장 환경 연결'
        'Starting ComfyUI' = 'ComfyUI 시작'
        'Downloading' = '다운로드 중'
        'Verifying files' = '파일 확인 중'
        'Extracting' = '압축을 푸는 중'
        'Installing' = '설치 중'
        'Checking requirements' = '필요 항목 확인 중'
        'Checking runtime' = '실행 확인 중'
        'Preparing' = '준비 중'
        'Verified' = '확인 완료'
        'Visual C++ runtime' = 'Visual C++ 실행 라이브러리'
        'Checking Windows runtime libraries' = 'Windows 실행 라이브러리를 확인하고 있어요'
        'Downloading the official Microsoft installer' = 'Microsoft 공식 설치 파일 다운로드 중'
        'Verifying the Microsoft signature and installer' = 'Microsoft 서명과 설치 파일 확인 중'
        'Installing Windows components. An administrator prompt may appear.' = 'Windows 설치 진행 중 · 관리자 확인창이 나타날 수 있어요'
        'Waiting for Windows administrator approval' = 'Windows 관리자 확인을 기다리고 있어요'
        'The Windows installer is still running' = 'Windows 설치 프로그램이 실행 중이에요'
        'Runtime verification is not yet confirmed' = '실행 라이브러리 검사가 아직 확인되지 않았어요'
        'Windows restart required. Save your work, then restart.' = 'Windows 재시작이 필요해요. 작업을 저장한 뒤 재시작해 주세요.'
        'Check the Windows installation status' = 'Windows 설치 상태를 확인해 주세요'
        'Basic setup can continue. Check the app for details.' = '기본 실행은 계속할 수 있어요. 자세한 내용은 앱에서 확인하세요.'
        'Windows needs to restart. Save your work, restart Windows, then launch AWIW again.' = 'Windows 재시작이 필요해요. 작업을 저장하고 재시작한 뒤 AWIW를 다시 실행해 주세요.'
        'The Windows installer is running or its result is not yet confirmed. Check its status, then check again.' = 'Windows 설치가 실행 중이거나 결과를 아직 확인하지 못했어요. 설치 상태를 확인한 뒤 다시 확인해 주세요.'
        'Automatic built-in setup is not supported on this PC. Check the supported environment requirements.' = '이 PC에서는 내장 환경 자동 준비를 지원하지 않아요. 지원 환경 안내를 확인해 주세요.'
        'The installation record does not match the current connection. Existing files are preserved. Check the connection status.' = '설치 기록과 현재 연결이 일치하지 않아요. 기존 파일은 보존하고 연결 상태를 확인해 주세요.'
        'Setup has paused. Check your connection and free disk space, then resume.' = '준비가 멈췄어요. 연결과 여유 공간을 확인한 뒤 이어서 진행할 수 있어요.'
        'Check the current setup status again.' = '현재 준비 상태를 다시 확인해 주세요.'
        'Setup is taking longer than expected. The installation is still running. Check again in a moment.' = '준비에 시간이 걸리고 있어요. 이미 진행 중인 설치는 유지됩니다. 잠시 뒤 다시 확인해 주세요.'
        'The setup status has changed. Check the current status again.' = '준비 상태가 바뀌었어요. 현재 상태를 다시 확인해 주세요.'
        'Node.js runtime' = 'Node.js 실행 환경'
        'AWIW app components' = 'AWIW 앱 부품'
        'Starting AWIW' = 'AWIW 시작'
        'Downloading official Node.js' = '공식 Node.js 다운로드 중'
        'Verifying the download' = '다운로드 파일 확인 중'
        'Extracting the runtime' = '실행 환경을 준비하는 중'
        'Checking the runtime' = '실행 환경 확인 중'
        'Preparing the runtime' = '실행 환경 준비 중'
        'The preparation folder was redirected. Existing files were preserved.' = '준비 폴더가 다른 위치로 연결돼 있어요. 기존 파일은 보존했습니다.'
        'This application data belongs to another workspace.' = '이 앱 데이터는 다른 작업 폴더에 속해 있어요.'
        'Application instance changed. Run AWIW again to recover its current state.' = '앱 실행 상태가 바뀌었어요. AWIW를 다시 실행해 현재 상태를 확인해 주세요.'
        'The application owner changed while checking readiness.' = '준비 상태를 확인하는 동안 앱 실행 주체가 바뀌었어요.'
        'The application instance changed while checking readiness.' = '준비 상태를 확인하는 동안 앱 실행 상태가 바뀌었어요.'
        # Why a start stopped: every message the start scripts can show.
        'AWIW could not prepare its app-owned Node runtime. Check your connection and available space, then run start.cmd again. Your system Node.js and settings were not changed.' = 'AWIW 전용 Node.js를 준비하지 못했어요. 인터넷 연결과 여유 공간을 확인한 뒤 start.cmd를 다시 실행해 주세요. PC에 설치된 Node.js와 설정은 바꾸지 않았어요.'
        'Logs:' = '로그:'
        'Help:' = '도움말:'
        'AWIW is being updated right now. It opens by itself when that is done; if it does not, start it again in a few minutes.' = 'AWIW를 업데이트하고 있어요. 끝나면 저절로 열려요. 열리지 않으면 몇 분 뒤에 다시 켜 주세요.'
        'An interrupted AWIW update needs recovery before the application can start. Existing files and recovery backups were preserved.' = '중간에 멈춘 AWIW 업데이트를 먼저 복구해야 앱을 켤 수 있어요. 기존 파일과 복구용 백업은 보존했어요.'
        'AWIW could not use the runtime included in this application package.' = '이 앱 묶음에 든 실행 환경을 쓸 수 없어요.'
        'Download the complete Windows application package again and extract it into a new folder. Keep your .awiw-data, runtimes and output folders; do not overwrite or delete them.' = 'Windows용 앱 묶음 전체를 다시 받아 새 폴더에 풀어 주세요. .awiw-data, runtimes, output 폴더는 덮어쓰거나 지우지 말고 그대로 두세요.'
        'AWIW did not switch to or change your system Node.js, and did not install packages.' = 'PC에 설치된 Node.js는 쓰거나 바꾸지 않았고, 다른 것을 설치하지도 않았어요.'
        'The application package is incomplete or its release manifest is damaged.' = '앱 묶음에 빠진 파일이 있거나 파일 목록이 손상됐어요.'
        'This package includes an unsupported Node.js version. AWIW requires Node.js 24 or newer.' = '이 묶음에 든 Node.js 버전은 지원하지 않아요. Node.js 24 이상이 필요해요.'
        'The included Node.js executable is missing (node/node.exe).' = '묶음에 들어 있어야 할 Node.js 실행 파일(node/node.exe)이 없어요.'
        'The included Node.js executable could not be read. Windows may have blocked it or the package may be incomplete.' = '묶음에 든 Node.js 실행 파일을 읽지 못했어요. Windows가 막았거나 빠진 파일이 있을 수 있어요.'
        'The included Node.js executable does not match this application package.' = '묶음에 든 Node.js 실행 파일이 이 앱과 맞지 않아요.'
        'The included Node.js executable could not start. Windows may have blocked it or the package may be damaged.' = '묶음에 든 Node.js가 켜지지 않았어요. Windows가 막았거나 파일이 손상됐을 수 있어요.'
        'The included Node.js version is older than 24.' = '묶음에 든 Node.js가 24보다 오래된 버전이에요.'
        'The included Node.js version differs from the release manifest.' = '묶음에 든 Node.js 버전이 파일 목록에 적힌 버전과 달라요.'
        'This package runtime does not match this Windows platform or architecture.' = '이 묶음은 이 PC의 Windows 종류와 맞지 않아요.'
        'The image library''s Windows files are incomplete, so it would run in its slow fallback mode.' = '그림을 다루는 부품의 Windows용 파일이 빠져 있어서 아주 느리게 돌게 돼요.'
        'The included application files or dependencies could not load.' = '묶음에 든 앱 파일이나 부품을 불러오지 못했어요.'
        'The included runtime could not start the application.' = '묶음에 든 실행 환경으로 앱을 켜지 못했어요.'
        'AWIW automatic startup requires Windows x64 or ARM64.' = 'AWIW는 x64 또는 ARM64 Windows에서만 켤 수 있어요.'
        'Prepared application packages cannot reinstall source dependencies.' = '준비된 앱 묶음에서는 부품을 다시 설치할 수 없어요.'
        'The app-owned Node package is incomplete: its npm entry point is missing. Run start.cmd again after checking the runtime folder.' = 'AWIW 전용 Node.js에 npm이 빠져 있어요. runtimes 폴더를 확인한 뒤 start.cmd를 다시 실행해 주세요.'
        'This source folder links to shared dependencies. AWIW will not reinstall into that shared location. Use an independent application folder for first-run preparation.' = '이 폴더는 다른 곳과 부품을 함께 쓰고 있어서 다시 설치하지 않았어요. 따로 받은 AWIW 폴더에서 처음 준비를 해 주세요.'
        'Another AWIW launch is still preparing dependencies. Wait for it to finish, then run start.cmd again.' = '먼저 켠 AWIW가 아직 부품을 준비하고 있어요. 끝난 뒤 start.cmd를 다시 실행해 주세요.'
        'The app-owned Node runtime could not start. Check the runtime files and run start.cmd again.' = 'AWIW 전용 Node.js가 켜지지 않았어요. runtimes 폴더의 파일을 확인한 뒤 start.cmd를 다시 실행해 주세요.'
        'The app-owned Node runtime does not match this application version or Windows architecture. Check the runtime files and run start.cmd again.' = 'AWIW 전용 Node.js가 이 앱 버전이나 Windows 종류와 맞지 않아요. runtimes 폴더의 파일을 확인한 뒤 start.cmd를 다시 실행해 주세요.'
        'Application components need recovery. Existing files are preserved.' = '앱 부품을 복구해야 해요. 기존 파일은 보존돼요.'
        'AWIW dependency preparation failed. Check your connection, then run start.cmd again. See:' = '앱 부품을 준비하지 못했어요. 인터넷 연결을 확인한 뒤 start.cmd를 다시 실행해 주세요. 자세한 기록:'
        'The image library''s Windows files are still incomplete after npm ci. Close other programs using this folder, then run start.cmd again. See:' = '부품을 다시 설치했지만 그림을 다루는 부품의 Windows용 파일이 아직 빠져 있어요. 이 폴더를 쓰는 다른 프로그램을 닫고 start.cmd를 다시 실행해 주세요. 자세한 기록:'
        'AWIW runtime dependencies are still unavailable after npm ci. See:' = '부품을 다시 설치했지만 아직 쓸 수 없어요. 자세한 기록:'
        'AWIW could not start. See' = 'AWIW가 켜지지 않았어요. 자세한 기록:'
        'AWIW is taking longer than expected to start. See the server logs in' = 'AWIW가 켜지는 데 예상보다 오래 걸리고 있어요. 자세한 기록이 있는 폴더:'
        'The current managed registration needs recovery.' = '내장 환경의 연결 기록을 복구해야 해요.'
        'AWIW supports dedicated Node.js on Windows x64 and arm64 only.' = 'AWIW 전용 Node.js는 x64와 ARM64 Windows에서만 쓸 수 있어요.'
        'The dedicated Node.js path is outside the AWIW application folder.' = '전용 Node.js의 위치가 AWIW 폴더 밖이에요.'
        'A dedicated Node.js path was redirected. Existing files were preserved.' = '전용 Node.js 폴더가 다른 위치로 연결돼 있어요. 기존 파일은 보존했어요.'
        'A required dedicated Node.js path is missing.' = '전용 Node.js에 필요한 폴더가 없어요.'
        'Dedicated Node.js downloads must use the fixed official HTTPS address.' = '전용 Node.js는 정해진 공식 주소에서만 받을 수 있어요.'
        'The Node.js download timeout is invalid.' = 'Node.js를 받을 때 기다리는 시간의 값이 잘못됐어요.'
        'The official Node.js server returned a redirect or unexpected response.' = 'Node.js 공식 서버가 예상과 다른 답을 보냈어요.'
        'The Node.js archive exceeds the permitted download size.' = 'Node.js 파일이 허용한 크기보다 커요.'
        'The dedicated Node.js download exceeded its elapsed time limit.' = '전용 Node.js를 받는 데 시간이 너무 오래 걸려 멈췄어요.'
        'The Node.js archive download was incomplete.' = 'Node.js 파일을 끝까지 받지 못했어요.'
        'The official Node.js download failed or timed out. Check access to https://nodejs.org and launch AWIW again. Existing runtimes and system settings were preserved.' = 'Node.js를 공식 사이트에서 받지 못했거나 시간이 너무 오래 걸렸어요. https://nodejs.org 에 접속되는지 확인한 뒤 AWIW를 다시 실행해 주세요. 기존 실행 환경과 PC 설정은 그대로예요.'
        'The dedicated Node.js archive has an invalid size.' = '받은 Node.js 파일의 크기가 맞지 않아요.'
        'The dedicated Node.js archive does not match its fixed official SHA-256.' = '받은 Node.js 파일이 공식 파일과 달라요(SHA-256 불일치).'
        'The Node.js archive has an invalid entry count.' = 'Node.js 압축 파일 안의 파일 수가 맞지 않아요.'
        'The Node.js archive contains an unexpected path.' = 'Node.js 압축 파일에 예상하지 못한 위치의 파일이 있어요.'
        'The Node.js archive contains an unsafe path.' = 'Node.js 압축 파일에 안전하지 않은 위치의 파일이 있어요.'
        'The Node.js archive contains duplicate Windows paths.' = 'Node.js 압축 파일에 위치가 겹치는 파일이 있어요.'
        'The Node.js archive contains a linked or special entry.' = 'Node.js 압축 파일에 링크나 특수 파일이 들어 있어요.'
        'The expanded Node.js archive exceeds its permitted size.' = 'Node.js 압축을 푼 크기가 허용한 크기보다 커요.'
        'The official Node.js archive is missing a required file:' = 'Node.js 압축 파일에 꼭 필요한 파일이 없어요:'
        'The dedicated Node.js runtime could not start.' = '전용 Node.js가 켜지지 않았어요.'
        'The dedicated Node.js runtime check exceeded 15 seconds.' = '전용 Node.js가 15초 안에 답하지 않았어요.'
        'The dedicated Node.js runtime check failed.' = '전용 Node.js 확인에 실패했어요.'
        'The dedicated Node.js runtime returned an invalid response.' = '전용 Node.js가 예상과 다른 답을 보냈어요.'
        'The dedicated Node.js runtime does not match the required version, platform or architecture.' = '전용 Node.js의 버전이나 Windows 종류가 필요한 것과 달라요.'
        'The dedicated Node.js runtime receipt is too large. Existing files were preserved.' = '전용 Node.js의 설치 기록이 너무 커요. 기존 파일은 보존했어요.'
        'The dedicated Node.js runtime receipt is invalid. Existing files were preserved.' = '전용 Node.js의 설치 기록이 맞지 않아요. 기존 파일은 보존했어요.'
        'A dedicated Node.js runtime directory is missing.' = '전용 Node.js에 빠진 폴더가 있어요.'
        'A dedicated Node.js runtime file is missing.' = '전용 Node.js에 빠진 파일이 있어요.'
        'A dedicated Node.js runtime file differs from its official archive. Existing files were preserved.' = '전용 Node.js의 파일이 공식 파일과 달라요. 기존 파일은 보존했어요.'
        'Unexpected files are present in the dedicated Node.js runtime. Existing files were preserved.' = '전용 Node.js 폴더에 원래 없던 파일이 있어요. 기존 파일은 보존했어요.'
        'The dedicated Node.js runtime did not pass its exact version and architecture check.' = '전용 Node.js가 버전과 Windows 종류 확인을 통과하지 못했어요.'
        'The Node.js staging directory name is invalid.' = 'Node.js 임시 폴더의 이름이 맞지 않아요.'
        'The AWIW application folder is missing.' = 'AWIW 폴더를 찾을 수 없어요.'
        'The dedicated Node.js distribution specification is invalid.' = '받을 Node.js의 버전 정보가 맞지 않아요.'
        'Another AWIW launch is preparing dedicated Node.js. Wait for it to finish, then launch again.' = '먼저 켠 AWIW가 전용 Node.js를 준비하고 있어요. 끝난 뒤 다시 실행해 주세요.'
        'Invalid preparation session.' = '준비 창의 기록 번호가 맞지 않아요.'
        'Invalid application owner.' = '실행 중인 앱의 기록이 맞지 않아요.'
    }
    $key = $Text.Replace("`r`n", "`n")
    if ($korean.ContainsKey($key)) { return $korean[$key] }
    return @($key.Split("`n") | ForEach-Object {
        if ($korean.ContainsKey($_)) { $korean[$_] }
        elseif ($_ -match '^(.+?) ((?:[A-Za-z]:\\|\\\\|https://).*|\S+)$' -and $korean.ContainsKey($Matches[1])) { $korean[$Matches[1]] + ' ' + $Matches[2] }
        else { $_ }
    }) -join "`n"
}

function Get-AwiwPreparationDataRoot([string]$Workspace) {
    if ($env:AWIW_DATA_DIR) { return [IO.Path]::GetFullPath($env:AWIW_DATA_DIR) }
    return Join-Path $Workspace '.awiw-data'
}

function Assert-AwiwPreparationPath([string]$Path) {
    $current = [IO.Path]::GetFullPath($Path)
    while ($current) {
        try {
            if (([IO.File]::GetAttributes($current) -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw 'The preparation folder was redirected. Existing files were preserved.' }
        } catch [IO.FileNotFoundException] { } catch [IO.DirectoryNotFoundException] { }
        $parent = [IO.Path]::GetDirectoryName($current)
        if (-not $parent -or $parent -eq $current) { break }
        $current = $parent
    }
}

function Get-AwiwPreparationSessionPath([string]$Workspace, [string]$Session) {
    if ($Session -notmatch '^[a-f0-9]{32}$') { throw 'Invalid preparation session.' }
    return Join-Path (Join-Path (Get-AwiwPreparationDataRoot $Workspace) 'runtime\first-run') ($Session + '.json')
}

function Read-AwiwPreparationState([string]$Path, [string]$Session) {
    try {
        Assert-AwiwPreparationPath $Path
        if (([IO.FileInfo]$Path).Length -gt 65536) { return $null }
        $value = [IO.File]::ReadAllText($Path) | ConvertFrom-Json
        if ($value.schema -ne 1 -or $value.session -cne $Session -or ($value.sequence -isnot [int] -and $value.sequence -isnot [long]) -or $value.sequence -lt 0 -or $value.rows -isnot [array] -or @($value.rows).Count -gt 24 -or $value.status -notin @('preparing','ready','failed','detached') -or ($value.mode -and $value.mode -notin @('launching','first-run','recovery','ready'))) { return $null }
        return $value
    } catch { return $null }
}

function Write-AwiwPreparationState {
    if (-not $script:AwiwPreparationState -or -not $script:AwiwPreparationStatePath) { return }
    # Progress reporting must never turn a successful installation into failure.
    try {
        $script:AwiwPreparationState.sequence++
        $script:AwiwPreparationState.updatedAt = [DateTime]::UtcNow.ToString('o')
        $path = $script:AwiwPreparationStatePath
        Assert-AwiwPreparationPath $path
        [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path)) | Out-Null
        $temporary = $path + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
        [IO.File]::WriteAllText($temporary, ($script:AwiwPreparationState | ConvertTo-Json -Depth 8 -Compress), [Text.UTF8Encoding]::new($false))
        if ([IO.File]::Exists($path)) { [IO.File]::Replace($temporary, $path, [NullString]::Value) }
        else { [IO.File]::Move($temporary, $path) }
    } catch { }
}

function Initialize-AwiwPreparationState([string]$Workspace, [string]$Session, [ValidateSet('en','ko')][string]$Language = 'en') {
    $script:AwiwFirstRunLanguage = $Language
    $script:AwiwPreparationStatePath = Get-AwiwPreparationSessionPath $Workspace $Session
    $script:AwiwPreparationState = [ordered]@{ schema = 1; session = $Session; language = $Language; sequence = 0; status = 'preparing'; updatedAt = [DateTime]::UtcNow.ToString('o'); rows = @(); message = ''; retryAllowed = $false }
    Write-AwiwPreparationState
}

function Set-AwiwPreparationRow([string]$Id, [string]$Title, [string]$State = 'running', [string]$Mode = 'indeterminate', [long]$ReceivedBytes = 0, [long]$TotalBytes = -1, [string]$Detail = '') {
    if (-not $script:AwiwPreparationState -or $Id -notmatch '^[a-z][a-z0-9-]{0,39}$' -or $State -notin @('running','complete','failed','warning')) { return }
    $row = [ordered]@{ id = $Id; title = $Title; state = $State; mode = 'indeterminate'; receivedBytes = $null; totalBytes = $null; detail = $Detail }
    if ($State -eq 'running' -and $Mode -eq 'determinate' -and $TotalBytes -gt 0 -and $ReceivedBytes -ge 0 -and $ReceivedBytes -le $TotalBytes) {
        $row.mode = 'determinate'; $row.receivedBytes = $ReceivedBytes; $row.totalBytes = $TotalBytes
    }
    $rows = @($script:AwiwPreparationState.rows)
    $found = $false
    for ($index = 0; $index -lt $rows.Count; $index++) { if ($rows[$index].id -eq $Id) { $rows[$index] = $row; $found = $true; break } }
    if (-not $found -and $rows.Count -lt 24) { $rows += $row }
    $script:AwiwPreparationState.rows = $rows
    Write-AwiwPreparationState
}

function New-AwiwFirstRunRow([string]$Id, [string]$Title, [string]$State, $Progress, [string]$Detail = '') {
    $row = [ordered]@{ id = $Id; title = (Get-AwiwFirstRunText $Title $script:AwiwFirstRunLanguage); state = $State; mode = 'indeterminate'; receivedBytes = $null; totalBytes = $null; detail = (Get-AwiwFirstRunText $Detail $script:AwiwFirstRunLanguage) }
    if ($State -eq 'running' -and $Progress.mode -eq 'determinate' -and $null -ne $Progress.totalBytes -and $Progress.totalBytes -gt 0 -and $null -ne $Progress.receivedBytes -and $Progress.receivedBytes -ge 0 -and $Progress.receivedBytes -le $Progress.totalBytes) {
        $row.mode = 'determinate'; $row.receivedBytes = [long]$Progress.receivedBytes; $row.totalBytes = [long]$Progress.totalBytes
    }
    return [pscustomobject]$row
}

function Get-AwiwFirstRunRows($Builtin) {
    $labels = @{ tools = 'Git tools'; source = 'ComfyUI source'; python = 'Python runtime'; dependencies = 'PyTorch and ComfyUI packages'; nodes = 'AWIW extensions'; accelerators = 'GPU acceleration (optional)'; verify = 'Runtime checks'; register = 'Built-in environment'; start = 'Starting ComfyUI' }
    $phaseLabels = @{ downloading = 'Downloading'; verifying = 'Verifying files'; extracting = 'Extracting'; installing = 'Installing'; checking = 'Checking requirements'; 'checking-runtime' = 'Checking runtime'; working = 'Preparing'; ready = 'Verified' }
    foreach ($step in @($Builtin.steps)) {
        if (-not $labels.ContainsKey([string]$step.id) -or $step.status -notin @('running','complete','failed','skipped')) { continue }
        if ($step.id -eq 'dependencies' -and $Builtin.vcRuntime) {
            $vc = $Builtin.vcRuntime
            $vcState = if ($vc.ready -eq $true) { 'complete' } elseif ($vc.status -in @('checking','downloading','verifying-installer','installing','waiting-for-permission','still-running')) { 'running' } else { 'failed' }
            $vcDetail = switch ($vc.status) {
                'checking' { 'Checking Windows runtime libraries' }
                'downloading' { 'Downloading the official Microsoft installer' }
                'verifying-installer' { 'Verifying the Microsoft signature and installer' }
                'installing' { 'Installing Windows components. An administrator prompt may appear.' }
                'waiting-for-permission' { 'Waiting for Windows administrator approval' }
                'still-running' { 'The Windows installer is still running' }
                'ready' { 'Runtime verification is not yet confirmed' }
                'restart-required' { 'Windows restart required. Save your work, then restart.' }
                default { 'Check the Windows installation status' }
            }
            if ($vcState -eq 'complete') { $vcDetail = '' }
            $vcProgress = if ($Builtin.progress.component -eq 'visual-cpp' -and $vc.status -eq 'downloading') { $Builtin.progress } else { $null }
            New-AwiwFirstRunRow 'visual-cpp' 'Visual C++ runtime' $vcState $vcProgress $vcDetail
            if ($vcState -ne 'complete') { continue }
        }
        $state = if ($step.status -eq 'complete') { 'complete' } elseif ($step.status -eq 'skipped' -or ($step.id -eq 'accelerators' -and $step.status -eq 'failed')) { 'warning' } elseif ($step.status -eq 'failed') { 'failed' } else { 'running' }
        $progress = if ($Builtin.progress.stage -eq $step.id) { $Builtin.progress } else { $null }
        $detail = if ($state -eq 'warning') { 'Basic setup can continue. Check the app for details.' } elseif ($state -eq 'complete') { '' } elseif ($progress -and $phaseLabels.ContainsKey([string]$progress.phase)) { $phaseLabels[[string]$progress.phase] } else { 'Preparing' }
        New-AwiwFirstRunRow ([string]$step.id) $labels[[string]$step.id] $state $progress $detail
    }
}

function Test-AwiwPreparationOwnerReady($Runtime, $Owner, $Builtin, [string]$Workspace) {
    if (-not $Runtime -or -not $Owner -or -not $Builtin) { return $false }
    try { $sameRoot = [IO.Path]::GetFullPath([string]$Owner.projectRoot).TrimEnd('\') -ieq [IO.Path]::GetFullPath($Workspace).TrimEnd('\') } catch { return $false }
    return [bool]($sameRoot -and $Runtime.managed -eq $true -and $Runtime.state -eq 'running' -and $Runtime.supervisorId -and $Runtime.supervisorId -ceq $Owner.supervisorId -and $Builtin.status -eq 'complete' -and $Builtin.environmentId)
}

function Test-AwiwPreparationReady($Runtime, $Owner, $Builtin, $Health, [string]$Workspace) {
    return [bool]((Test-AwiwPreparationOwnerReady $Runtime $Owner $Builtin $Workspace) -and $Health -and $Health.status -eq 'online' -and $Health.environmentId -ceq $Builtin.environmentId)
}

function Get-AwiwFirstRunRecovery($Builtin) {
    $blockedVc = @('installation-running','installation-state-unknown','restart-required','still-running','waiting-for-permission')
    $retry = $Builtin.status -in @('failed','canceled','interrupted') -and $Builtin.recovery.action -in @('retry-preparation','resume-installation') -and $Builtin.vcRuntime.status -notin $blockedVc -and -not $Builtin.vcRuntime.rebootRequired
    $message = if ($Builtin.vcRuntime.rebootRequired -or $Builtin.vcRuntime.status -eq 'restart-required') { 'Windows needs to restart. Save your work, restart Windows, then launch AWIW again.' }
        elseif ($Builtin.vcRuntime.status -in $blockedVc) { 'The Windows installer is running or its result is not yet confirmed. Check its status, then check again.' }
        elseif ($Builtin.status -eq 'unsupported') { 'Automatic built-in setup is not supported on this PC. Check the supported environment requirements.' }
        elseif ($Builtin.status -eq 'registration-missing') { 'The installation record does not match the current connection. Existing files are preserved. Check the connection status.' }
        elseif ($retry) { 'Setup has paused. Check your connection and free disk space, then resume.' }
        else { 'Check the current setup status again.' }
    return [pscustomobject]@{ canRetry = [bool]$retry; action = $(if ($retry) { 'retry-preparation' } else { 'refresh-status' }); message = (Get-AwiwFirstRunText $message $script:AwiwFirstRunLanguage) }
}

function Read-AwiwPreparationOwner([string]$Workspace) {
    $path = Join-Path (Get-AwiwPreparationDataRoot $Workspace) 'runtime\app-server.lock'
    Assert-AwiwPreparationPath $path
    if (([IO.FileInfo]$path).Length -gt 16384) { throw 'Invalid application owner.' }
    $owner = [IO.File]::ReadAllText($path) | ConvertFrom-Json
    if ([IO.Path]::GetFullPath([string]$owner.projectRoot).TrimEnd('\') -ine [IO.Path]::GetFullPath($Workspace).TrimEnd('\') -or -not $owner.supervisorId -or $owner.port -lt 1 -or $owner.port -gt 65535) { throw 'This application data belongs to another workspace.' }
    return $owner
}

function Read-AwiwPreparationLive([string]$Workspace, [switch]$SkipComfyHealth) {
    $owner = Read-AwiwPreparationOwner $Workspace
    $url = 'http://127.0.0.1:' + [int]$owner.port
    $runtime = Invoke-RestMethod -Uri ($url + '/api/app/runtime') -TimeoutSec 3
    if (-not $runtime.managed -or $runtime.supervisorId -cne $owner.supervisorId) { throw 'Application instance changed. Run AWIW again to recover its current state.' }
    $environments = Invoke-RestMethod -Uri ($url + '/api/comfy/environments') -TimeoutSec 5
    $health = $null; $registered = @()
    if ($environments.builtin.status -eq 'complete' -and $environments.builtin.environmentId) {
        $registered = @($environments.items | Where-Object { $_.id -ceq $environments.builtin.environmentId -and $_.setup.managed -eq $true })
        if ($registered.Count -eq 1 -and -not $SkipComfyHealth) { $health = Invoke-RestMethod -Uri ($url + '/api/comfy/environments/' + [Uri]::EscapeDataString($environments.builtin.environmentId) + '/health') -TimeoutSec 5 }
    }
    # Re-read the retained owner after network awaits, including a worker restart.
    $currentOwner = Read-AwiwPreparationOwner $Workspace
    if ($currentOwner.supervisorId -cne $owner.supervisorId -or $currentOwner.port -ne $owner.port) { throw 'The application owner changed while checking readiness.' }
    $currentRuntime = Invoke-RestMethod -Uri ($url + '/api/app/runtime') -TimeoutSec 3
    if ($currentRuntime.instanceId -cne $runtime.instanceId -or $currentRuntime.supervisorId -cne $runtime.supervisorId -or $currentRuntime.state -ne 'running') { throw 'The application instance changed while checking readiness.' }
    # Existing-installation recovery needs the app and its exact managed
    # registration, not a stopped generation engine. First setup still requires
    # the real online engine proof above. No engine is started by these reads.
    $recoveryReady = $registered.Count -eq 1 -and (Test-AwiwPreparationOwnerReady $runtime $owner $environments.builtin $Workspace)
    return [pscustomobject]@{ owner = $owner; runtime = $runtime; builtin = $environments.builtin; health = $health; url = $url; recoveryReady = [bool]$recoveryReady; ready = (Test-AwiwPreparationReady $runtime $owner $environments.builtin $health $Workspace) }
}

function Get-AwiwPreparationWindowCopy([ValidateSet('launching','first-run','recovery','ready')][string]$Mode = 'first-run') {
    if ($Mode -eq 'launching') {
        return [pscustomobject]@{ title = 'AWIW'; heading = 'Starting your workspace'; subtitle = 'AWIW is starting. You can open it as soon as it is ready.'; retry = 'Check again'; paused = 'Startup has paused. Existing files are preserved.'; logs = 'Startup logs'; closing = 'AWIW keeps running if you close this window.' }
    }
    if ($Mode -eq 'ready') {
        return [pscustomobject]@{ title = 'AWIW'; heading = 'Your workspace is ready'; subtitle = ''; retry = 'Check again'; paused = ''; logs = ''; closing = 'AWIW keeps running if you close this window.' }
    }
    if ($Mode -eq 'recovery') {
        return [pscustomobject]@{ title = 'AWIW Environment Recovery'; heading = 'Restoring your workspace'; subtitle = 'Checking existing components and recovering what needs attention.'; retry = 'Continue recovery'; paused = 'Recovery has paused. Existing files are preserved.'; logs = 'Recovery logs'; closing = 'Recovery continues if you close this window.' }
    }
    return [pscustomobject]@{ title = 'AWIW Setup'; heading = 'Preparing your workspace'; subtitle = 'Setting up what AWIW needs on this PC.'; retry = 'Continue setup'; paused = 'Setup has paused. Completed files are preserved.'; logs = 'Setup logs'; closing = 'Setup continues if you close this window.' }
}

function Get-AwiwPreparationRoute([string]$Workspace) {
    # Read-only display routing, not permission to install or proof of runtime
    # health. Normal startup still validates Node/dependencies and the owner.
    # A stopped Comfy/server and an absent optional UI cache are not damage.
    $previous = $false
    try {
        $workspacePath = [IO.Path]::GetFullPath($Workspace).TrimEnd('\')
        $data = Get-AwiwPreparationDataRoot $Workspace
        $markerPath = Join-Path $data 'runtime\first-run-complete.json'
        $receiptPath = Join-Path $workspacePath 'runtimes\native\.awiw-managed-install.json'
        $journalPath = Join-Path $data 'comfy\managed-setup.json'
        $previous = [IO.File]::Exists($markerPath) -or [IO.File]::Exists($receiptPath) -or [IO.File]::Exists($journalPath)
        foreach ($path in @($markerPath, $receiptPath, $journalPath)) { Assert-AwiwPreparationPath $path }
        if (-not [IO.File]::Exists($receiptPath)) { throw 'installation-record-missing' }
        if (([IO.FileInfo]$receiptPath).Length -gt 262144) { throw 'installation-record-invalid' }
        $receipt = [IO.File]::ReadAllText($receiptPath) | ConvertFrom-Json
        $previous = $previous -or $receipt.status -eq 'complete'
        if (-not [IO.File]::Exists($journalPath) -or ([IO.FileInfo]$journalPath).Length -gt 4194304) { throw 'installation-history-unavailable' }
        $journal = [IO.File]::ReadAllText($journalPath) | ConvertFrom-Json
        $target = Join-Path $workspacePath 'runtimes\native'
        $root = Join-Path $target 'ComfyUI'
        $python = Join-Path $root 'venv\Scripts\python.exe'
        $jobs = @($journal.jobs | Where-Object { $_.target -is [string] -and $_.target -ieq $target -and -not ($_.preparationOnly -and $_.supersededBy) })
        if (@($jobs | Where-Object { $_.status -eq 'complete' }).Count -gt 0) { $previous = $true }
        $job = $jobs | Select-Object -Last 1
        if ($receipt.schema -ne 1 -or $receipt.status -ne 'complete' -or -not $receipt.id -or -not $receipt.environmentId -or -not $receipt.ownerToken -or
            $receipt.target -ine $target -or $receipt.root -ine $root -or $receipt.python -ine $python -or
            -not $job -or $job.status -ne 'complete' -or $job.id -cne $receipt.id -or $job.ownerToken -cne $receipt.ownerToken -or
            $job.environmentId -cne $receipt.environmentId -or $job.root -ine $root -or $job.python -ine $python -or $job.profile -cne $receipt.profile) { throw 'installation-identity-unconfirmed' }
        foreach ($stage in @('tools','source','python','dependencies','nodes','verify','register','start')) {
            $steps = @($job.steps | Where-Object { $_.id -ceq $stage })
            if ($steps.Count -ne 1 -or $steps[0].status -ne 'complete') { throw 'installation-incomplete' }
        }
        # A cache from another data/workspace must not conceal that mismatch.
        # Missing/corrupt display hints alone do not invalidate owned files.
        if ([IO.File]::Exists($markerPath) -and ([IO.FileInfo]$markerPath).Length -le 8192) {
            $marker = $null
            try { $marker = [IO.File]::ReadAllText($markerPath) | ConvertFrom-Json } catch { }
            if ($marker -and $marker.workspace -and $marker.workspace -ine $workspacePath) { throw 'preparation-workspace-mismatch' }
        }
        $node = if ([IO.File]::Exists((Join-Path $workspacePath 'node\node.exe'))) { Join-Path $workspacePath 'node\node.exe' }
            else { Join-Path $workspacePath ('runtimes\node\' + (Get-AwiwManagedNodeSpec 'x64' $workspacePath).Version + '\x64\node.exe') }
        foreach ($path in @($node, (Join-Path $workspacePath 'node_modules\sharp\package.json'), (Join-Path $root 'main.py'), $python, (Join-Path $root 'venv\Lib\site-packages\torch\__init__.py'))) {
            Assert-AwiwPreparationPath $path
            if (-not [IO.File]::Exists($path)) { throw 'prepared-component-missing' }
        }
        return [pscustomobject]@{ showWindow = $false; mode = 'ready'; reason = 'owned-installation-prepared' }
    } catch {
        return [pscustomobject]@{ showWindow = $true; mode = $(if ($previous) { 'recovery' } else { 'first-run' }); reason = 'preparation-needed' }
    }
}

function Test-AwiwFirstRunNeeded([string]$Workspace) {
    return [bool](Get-AwiwPreparationRoute $Workspace).showWindow
}

function Save-AwiwFirstRunComplete([string]$Workspace, $Live, [ValidateSet('first-run','recovery')][string]$Mode = 'first-run') {
    if (-not ($Live.ready -or ($Mode -eq 'recovery' -and $Live.recoveryReady))) { throw 'Preparation is not currently ready.' }
    $path = Join-Path (Get-AwiwPreparationDataRoot $Workspace) 'runtime\first-run-complete.json'
    Assert-AwiwPreparationPath $path
    $value = [ordered]@{ schema = 1; workspace = [IO.Path]::GetFullPath($Workspace); jobId = $Live.builtin.jobId; environmentId = $Live.builtin.environmentId; checkedAt = [DateTime]::UtcNow.ToString('o') }
    [IO.File]::WriteAllText($path, ($value | ConvertTo-Json -Compress), [Text.UTF8Encoding]::new($false))
}

function Wait-AwiwFirstRunReady([string]$Workspace, [switch]$RetryPreparation, [ValidateSet('first-run','recovery')][string]$Mode = 'first-run') {
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $retryPending = [bool]$RetryPreparation
    $publicationChecks = 0
    while ($clock.Elapsed.TotalMinutes -lt 45) {
        if ([IO.File]::Exists($script:AwiwPreparationStatePath + '.closed')) { $script:AwiwPreparationState.status = 'detached'; Write-AwiwPreparationState; return }
        $live = Read-AwiwPreparationLive $Workspace
        foreach ($row in @(Get-AwiwFirstRunRows $live.builtin)) { Set-AwiwPreparationRow $row.id $row.title $row.state $row.mode ([long]$row.receivedBytes) $(if ($null -eq $row.totalBytes) { -1 } else { [long]$row.totalBytes }) $row.detail }
        if ($live.ready -or ($Mode -eq 'recovery' -and $live.recoveryReady)) {
            # A running old process can still answer after a file is removed.
            # Health alone must not declare that a local repair has completed.
            if ((Get-AwiwPreparationRoute $Workspace).showWindow) {
                # Completion is announced in memory just before the installer
                # publishes its receipt/journal. Allow only a short bounded
                # refresh window; persistent missing files still fail closed.
                $publicationChecks++
                if ($publicationChecks -lt 4) { Start-Sleep -Milliseconds 800; continue }
                $script:AwiwPreparationState.status = 'failed'; $script:AwiwPreparationState.retryAllowed = $false
                $script:AwiwPreparationState.message = Get-AwiwFirstRunText 'Existing preparation records or required files need attention. Check the recovery logs and ComfyUI › Launcher in AWIW. Existing files are preserved.' $script:AwiwFirstRunLanguage
                Write-AwiwPreparationState
                return
            }
            try { Save-AwiwFirstRunComplete $Workspace $live -Mode $Mode } catch { } # A display-routing hint cannot invalidate live readiness.
            $script:AwiwPreparationState.status = 'ready'; $script:AwiwPreparationState.message = ''; $script:AwiwPreparationState.retryAllowed = $false
            Write-AwiwPreparationState
            return
        }
        if ($live.builtin.status -in @('failed','canceled','interrupted','registration-missing','unsupported')) {
            $recovery = Get-AwiwFirstRunRecovery $live.builtin
            if ($retryPending -and $recovery.canRetry) {
                $retryPending = $false
                # Canonical owner admission rechecks disk, active installers,
                # ownership and revision; the GUI never supplies a new profile.
                $null = Invoke-RestMethod -Uri ($live.url + '/api/comfy/setup/managed/prepare-default') -Method Post -ContentType 'application/json' -Body '{}' -TimeoutSec 30
            } else {
                $script:AwiwPreparationState.status = 'failed'; $script:AwiwPreparationState.message = $recovery.message; $script:AwiwPreparationState.retryAllowed = $recovery.canRetry
                Write-AwiwPreparationState
                return
            }
        }
        Start-Sleep -Milliseconds 800
    }
    $script:AwiwPreparationState.status = 'failed'; $script:AwiwPreparationState.retryAllowed = $false
    $script:AwiwPreparationState.message = Get-AwiwFirstRunText 'Setup is taking longer than expected. The installation is still running. Check again in a moment.' $script:AwiwFirstRunLanguage
    Write-AwiwPreparationState
}

function Open-AwiwPreparedBrowser([string]$Workspace, [ValidateSet('first-run','recovery','ready')][string]$Mode = 'first-run') {
    # Only a user click reaches this function. Normal opening checks the current
    # app/registration/files without requiring or starting the generation engine.
    $live = Read-AwiwPreparationLive $Workspace -SkipComfyHealth:($Mode -eq 'ready')
    if (-not ($live.ready -or ($Mode -in @('recovery','ready') -and $live.recoveryReady)) -or (Get-AwiwPreparationRoute $Workspace).showWindow) {
        $message = if ($Mode -eq 'ready') { 'AWIW is not ready anymore. Run AWIW again to check its current state.' } else { 'The setup status has changed. Check the current status again.' }
        throw (Get-AwiwFirstRunText $message $script:AwiwFirstRunLanguage)
    }
    Start-AwiwPreparedBrowserUrl ($live.url + '/')
}

function Start-AwiwPreparedBrowserUrl([string]$Url) {
    $info = [Diagnostics.ProcessStartInfo]::new()
    $info.FileName = $Url; $info.UseShellExecute = $true
    try { $null = [Diagnostics.Process]::Start($info) }
    catch {
        # Use an already installed Windows browser only if URL shell dispatch
        # fails. No browser download, association or privacy setting changes.
        $candidates = @((Join-Path ${env:ProgramFiles(x86)} 'Microsoft\Edge\Application\msedge.exe'), (Join-Path $env:ProgramFiles 'Microsoft\Edge\Application\msedge.exe'))
        $edge = $candidates | Where-Object { [IO.File]::Exists($_) } | Select-Object -First 1
        if (-not $edge) { throw }
        $null = Start-Process -FilePath $edge -ArgumentList $Url -PassThru
    }
}
