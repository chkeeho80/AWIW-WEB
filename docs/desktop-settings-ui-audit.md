# Desktop Settings 실제 UI 감사

확인일: 2026-09-23. 비교 대상은 `C:\GitHub\AWIW-Desktop`의 현재 소스와 `C:\GitHub\AWIW-WEB`의 현재 소스다.

이 문서는 **렌더링되는 컨트롤, 이벤트 연결, 실제 화면 위치**를 확인한 정적 감사다. 앱 실행, 네트워크 호출, 다운로드, 테스트 실행, 사용자 설정 파일 열람은 하지 않았다. 따라서 아래의 “연결됨”은 현재 코드에서 렌더링 경로와 이벤트 대상이 확인된다는 뜻이며, 이번 감사에서 실제 저장·인증·다운로드가 성공했다는 뜻은 아니다. 기존 테스트는 검증 의도를 확인하는 근거로만 읽었다. 과거 디자인 문서나 재설계 우선순위를 웹 구현의 요구사항으로 가져오지 않았다.

## 1. 핵심 결과

- 실제 Desktop Settings는 **General, Civitai, Downloads 세 구역**이다. `SettingsUtilityPage.qml` 전체에 모델 종류별 폴더, 기본 다운로드 폴더, 미디어 로딩, 캐시 삭제, Gallery 경로, Comfy 설정을 편집하는 컨트롤은 없다.
- Desktop Downloads가 제공하는 설정은 **다운로드 엔진 선택**이다. `Built-in only` 또는 `Built-in + aria2`를 선택하고, aria2 감지 상태를 새로 읽거나 공식 배포 페이지를 열 수 있다.
- 모델 다운로드 위치는 Settings가 아니라 **Civitai 파일 선택 → 별도 폴더 대화상자 → 등록·스캔된 Models 폴더 선택** 흐름에 있다. 모델 종류별 기본 폴더를 이 UI에서 설정하거나 자동 선택하지 않는다.
- 모델 폴더 등록·스캔·등록 해제, Civitai 미리보기 캐시, Gallery 폴더 관리, Comfy 실행 경로는 각 기능 화면에 있다. 모두 Settings로 옮겨야 한다는 결론은 이 코드에서 나오지 않는다.
- 웹은 같은 세 구역 이름을 쓰지만 동등하지 않다. 웹에는 기본 다운로드 폴더, Civitai 미리보기 토글, 원격 연결 확인이 있고, Desktop의 인터페이스 크기·Visit 도메인·aria2 선택은 없다.

화면 진입 근거: [Main.qml:1603](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:1603)은 `SettingsUtilityPage`에 실제 `window.preferences`, `window.applicationLifecycle`을 전달한다. [application.py:98](C:/GitHub/AWIW-Desktop/src/awiw_desktop/application.py:98)은 이 객체들을 QML 초기 속성으로 주입한다. 단순 미사용 QML 조각을 설정 화면으로 집계한 것이 아니다.

## 2. Settings 안에 실제로 있는 항목

| 구역 / 컨트롤 | 화면에 보이는 값·조건 | 연결된 동작 | 소스 근거 |
|---|---|---|---|
| General · Language | System default / English / Korean | 선택 시 `preferences.uiLanguage = currentValue` | [SettingsUtilityPage.qml:379](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:379), 386–404 |
| General · Interface size | 100%는 기본값 표기, 125%, 150%; − / Reset / + | 100↔125↔150 단계 변경. Reset은 100. 최소·최대에서 버튼 비활성화 | [SettingsUtilityPage.qml:442](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:442), 458–544 |
| General · Apply & restart | 배율 변경으로 재시작 필요 시 표시. 진행 중 Restarting…, 실패 시 Try again | `applicationLifecycle.requestRestart()`; 진행 중 재시도 비활성화 | [SettingsUtilityPage.qml:570](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:570), 633–666 |
| General · Reduce motion | 토글 | `preferences.reducedMotion = checked`; 탐색/Gallery 애니메이션에 즉시 적용한다는 접근성 설명 | [SettingsUtilityPage.qml:697](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:697), 720–731 |
| Civitai · Visit site | civitai.com / civitai.red | `preferences.civitaiVisitDomain = currentValue`. 설명상 Visit 버튼 대상이며 다운로드 제공자 URL은 유지 | [SettingsUtilityPage.qml:795](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:795), 798–837 |
| Civitai · Personal API key 상태 | configured→Connected, invalid→Invalid key, error→Secure storage error, 나머지→Public access | 저장소 상태 속성 표시. **이 표시만으로 원격 연결 검증 성공을 뜻하지 않음** | [SettingsUtilityPage.qml:881](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:881), 886–896 |
| Civitai · Manage API key | 처음에는 접힌 상태; 관리 버튼으로 펼침 | `apiKeyDetailsOpen` 토글 | [SettingsUtilityPage.qml:17](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:17), [SettingsUtilityPage.qml:910](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:910) |
| Civitai · 키 입력 / Save key | 비밀번호 마스킹; 입력이 비어 있으면 저장 비활성화 | `saveCivitaiApiToken(text)`이 true일 때 입력을 비우고 접음. Enter도 저장 버튼 호출 | [SettingsUtilityPage.qml:960](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:960), 969–1002 |
| Civitai · Get API key | 키 관리 펼침 안에 표시 | `Qt.openUrlExternally(preferences.civitaiApiKeyPageUrl)` | [SettingsUtilityPage.qml:1036](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1036), 1039–1042 |
| Civitai · Remove key | 저장된 키가 있을 때 표시·활성화 | `removeCivitaiApiToken()` | [SettingsUtilityPage.qml:1065](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1065), 1067–1074 |
| Downloads · Engine | Built-in only / Built-in + aria2 | `preferences.downloadEngineMode = currentValue` | [SettingsUtilityPage.qml:1154](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1154), 1163–1179 |
| Downloads · aria2 상태 / Check again | Built-in + aria2일 때만 표시. detected / not detected | `refreshDownloadEngineStatus()` | [SettingsUtilityPage.qml:1184](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1184), 1187–1217 |
| Downloads · 설치 안내 / Open official aria2 releases | Built-in + aria2이며 미감지일 때만 표시 | 공식 배포 URL을 외부 브라우저로 열기. 앱 내 설치 버튼이 아님 | [SettingsUtilityPage.qml:1229](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1229), 1232–1251 |

`Built-in + aria2`는 UI 설명상 **2 GiB 이상 파일에서 aria2를 사용하되 설치되어 있어야 하는 모드**다. 미감지 시 내장 다운로더를 쓴다고 명시한다. 크기 임계값 자체를 사용자가 편집하는 컨트롤은 없다. 설치 안내는 `C:/aria2`에 `aria2c.exe`를 풀거나 PATH에 추가한 뒤 AWIW를 다시 시작하라는 내용이다. [SettingsUtilityPage.qml:1118](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1118), [SettingsUtilityPage.qml:1234](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1234)

언어는 선택 즉시 번역을 다시 적용하는 연결이 있다. System default를 고르면 OS 언어가 한국어일 때 ko, 나머지는 en을 선택한다. 메뉴에 System default가 있다고 해서 제품 초기값이 system인 것은 아니다. 소스 기본값은 en, civitai.com, builtin_only다. [application.py:100](C:/GitHub/AWIW-Desktop/src/awiw_desktop/application.py:100), [application.py:115](C:/GitHub/AWIW-Desktop/src/awiw_desktop/application.py:115), [application.py:156](C:/GitHub/AWIW-Desktop/src/awiw_desktop/application.py:156), [preferences.py:60](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:60)

### 공통 상태와 복귀 동작

- 세 구역은 한 화면에서 유지되고 선택된 ScrollView만 visible/enabled가 된다. 탭의 좌우 방향키 이동도 연결되어 있다. [SettingsUtilityPage.qml:35](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:35), [SettingsUtilityPage.qml:225](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:225)
- 재시작 필요/실패 상태는 다른 구역에서도 General로 돌아가는 Review를 제공한다. 키 invalid/error 상태도 다른 구역에서 Civitai로 가는 Review를 제공한다. [SettingsUtilityPage.qml:284](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:284)
- Settings가 표시될 때 엔진 상태와 키 저장 상태를 다시 읽는다. 숨길 때 키 상세를 접고 팝업과 숨겨진 포커스를 정리한다. **저장하지 않은 키 입력을 숨김 시 지우지는 않는다.** [SettingsUtilityPage.qml:1261](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1261), [test_settings_workspace_qml.py:246](C:/GitHub/AWIW-Desktop/tests/test_settings_workspace_qml.py:246)
- Tasks 또는 Studio의 문제 복구로 열면 Back to…와 원래 작업 설명을 표시한다. Main은 Tasks의 `onSettingsRequested`를 `openSettingsRecovery`로 연결하고 Settings의 `returnRequested`를 `returnFromSettings`로 연결한다. [SettingsUtilityPage.qml:195](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:195), [Main.qml:1593](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:1593)
- Settings로 이동하거나 돌아가는 것만으로 다운로드를 재시도하지 않도록 한 테스트가 있다. 실패한 원래 작업이 사용한 엔진 역시 설정 방문만으로 바꾸지 않는다. [test_settings_recovery_qml.py:115](C:/GitHub/AWIW-Desktop/tests/test_settings_recovery_qml.py:115), [test_settings_recovery_qml.py:154](C:/GitHub/AWIW-Desktop/tests/test_settings_recovery_qml.py:154)

### 소스에 있으나 화면에 보이지 않는 항목

`interfaceLanguageDescription`, `interfaceSizeDescription`, `civitaiVisitDescription`, `downloadEngineDescription`는 `visible: false`인 설명 Text다. 설명 내용은 일부 Accessible.description에도 쓰지만 화면의 추가 설정 행으로 세면 안 된다. 특히 `aria2ExecutablePathText`도 `visible: false`이므로 “감지된 실행 파일 경로를 설정 화면에서 보여준다”는 설명은 맞지 않는다. 경로 편집기 역시 없다. [SettingsUtilityPage.qml:354](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:354), [SettingsUtilityPage.qml:417](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:417), [SettingsUtilityPage.qml:799](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:799), [SettingsUtilityPage.qml:1131](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1131), [SettingsUtilityPage.qml:1221](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1221)

## 3. 다운로드·모델 종류·폴더는 어디에 있는가

### Civitai에서 실제 파일을 받는 흐름

1. Civitai Search의 버전별 파일 행에서 정확한 modelId / versionId / fileId를 선택한다.
2. 로컬에 정확히 한 파일이 있으면 Assets 열기, 같은 파일의 작업이 있으면 Tasks 열기로 동작한다. 다운로드할 수 있는 경우에만 `beginExternalCivitaiDownload(modelId, versionId, fileId)`로 이어진다.
3. Main에 실제 부착된 `CivitaiDownloadDestinationDialog`가 `taskController.pending`일 때 열린다. pending 제목·파일 이름·종류·상태를 표시한다.
4. `FolderScopeTree`에서 목적지를 클릭하면 `taskController.enqueuePending(nodeId)`를 호출한다. 대상은 등록·스캔된 Models 폴더이며 트리의 `status === "ready"`인 노드만 선택 가능하다. 이 대화상자 안에는 기본 폴더 저장, 종류별 매핑, 새 폴더 등록 컨트롤이 없다.

근거: [CivitaiSearchPage.qml:1230](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiSearchPage.qml:1230), [CivitaiSearchPage.qml:1337](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiSearchPage.qml:1337), [Main.qml:1621](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:1621), [CivitaiDownloadDestinationDialog.qml:12](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiDownloadDestinationDialog.qml:12), [CivitaiDownloadDestinationDialog.qml:266](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiDownloadDestinationDialog.qml:266), [FolderScopeTree.qml:199](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/FolderScopeTree.qml:199)

입력·응답의 불확실성에 대한 UI도 구현돼 있다. 제출 중 또는 정확한 파일을 확인하는 동안에는 트리 조작을 잠그고, 요청이 이미 접수되었을 수 있는 상태에서는 파일·목적지를 고정하며 동일 요청 결과 확인을 제공한다. 대화상자 안내는 파일 이름·SHA-256·크기를 먼저 검사한다고 적혀 있다. 이는 상태를 가진 다운로드 흐름이며 단순 외부 URL 버튼과 다르다. [CivitaiDownloadDestinationDialog.qml:208](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiDownloadDestinationDialog.qml:208), 217–251, 274–300

### 모델 종류와 지원 범위를 혼동하지 않기

| 구분 | 현재 코드에 있는 범위 | 의미 |
|---|---|---|
| Assets 탐색 분류 | All models / Checkpoints / Diffusion / LoRAs / Other | 목록의 탐색 범주. 사용자 편집형 종류 설정이 아님 |
| Civitai Search 다운로드 모델 종류 검사 | `lora`, `locon`, `dora`, `checkpoint` | 이 UI의 다운로드 지원 여부 판단 |
| Civitai Search 다운로드 파일 확장자 검사 | `.safetensors`, `.ckpt`, `.pt`, `.pth`, `.bin`, `.gguf` | 종류와 확장자 조건을 모두 만족해야 버튼이 활성화될 수 있음 |
| 목적지 대화상자 종류 라벨 | diffusion_model→DIFFUSION, checkpoint→CHECKPOINT, lora→LORA, 그 밖은 대문자 | 표시용 helper. 이 함수만 보고 모든 종류가 Search에서 다운로드된다고 판단할 수 없음 |

근거: [AssetsModelsPage.qml:106](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsModelsPage.qml:106), [CivitaiSearchPage.qml:114](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiSearchPage.qml:114), [CivitaiSearchPage.qml:1293](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiSearchPage.qml:1293), [CivitaiDownloadDestinationDialog.qml:16](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiDownloadDestinationDialog.qml:16)

## 4. Settings 밖에 있는 실제 설정·관리 UI

| 기능 | 실제 화면과 연결 | 감사에서 확인한 경계 |
|---|---|---|
| Models 폴더 등록 | Assets Models에서 folderMode를 열면 `FolderManagementPage`; 네이티브 FolderDialog 선택 → `addModelSource()` | 최상위 폴더를 등록하고 하위 폴더를 재귀 스캔. 종류별 다운로드 경로 설정은 아님 |
| Models 폴더 갱신 / 해제 | 등록 폴더마다 `rescanModelSource(sourceId)`, `removeModelSource(sourceId)` | 해제 툴팁은 라이브러리에서 제거하고 디스크 파일은 유지한다고 설명 |
| Civitai 모델 미리보기 캐시 | Assets Models의 Cache previews → `startCivitaiThumbnailSync()` | 지원·대상 개수·현재 실행·이동 잠금 상태에 따라 노출/활성화. Settings의 영구 자동 다운로드 토글은 아님 |
| Gallery 폴더 등록 | Assets Gallery 네이티브 FolderDialog → `controller.addSource()` | Models 폴더 등록과 별개의 Gallery source 관리 |
| Gallery 폴더 관리 | `GalleryFolderManagementPopup`; `rescanSource()`, 확인 후 `removeSource()` | 안내상 등록 해제 시 AWIW 색인·썸네일 캐시를 제거하고 원본 이미지는 유지 |
| Comfy 실행 옵션 | ComfyRuntimePage의 실제 `ComfyLaunchOptionsEditor`에 runtimeController·preferences·installationId 주입 | 설치별 실행 설정이며 전역 Settings의 항목이 아님 |
| Comfy 경로 | Output directory, Models directory, Extra model path YAML; 폴더/파일 선택과 YAML 생성 helper 호출 | 공란은 해당 Comfy 설치의 기본 경로 사용. Civitai 기본 다운로드 위치나 Gallery 등록을 대신하지 않음 |
| Comfy 프리셋 / 고급 인자 | 프리셋 선택·저장·이름 변경·삭제, Memory mode, Attention backend, Advanced arguments, Revert | 코드상 연결은 있으나 이번 감사는 Comfy의 모든 실행 옵션에 대한 완전한 기능 검증은 아님 |

근거:

- [AssetsModelsPage.qml:1897](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsModelsPage.qml:1897), [AssetsModelsPage.qml:1933](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsModelsPage.qml:1933), [FolderManagementPage.qml:76](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/FolderManagementPage.qml:76), [FolderManagementPage.qml:509](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/FolderManagementPage.qml:509)
- [AssetsModelsPage.qml:996](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsModelsPage.qml:996), [AssetsGalleryPage.qml:550](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsGalleryPage.qml:550), [AssetsGalleryPage.qml:1610](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsGalleryPage.qml:1610)
- [GalleryFolderManagementPopup.qml:170](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/GalleryFolderManagementPopup.qml:170), [GalleryFolderManagementPopup.qml:310](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/GalleryFolderManagementPopup.qml:310), [GalleryFolderManagementPopup.qml:534](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/GalleryFolderManagementPopup.qml:534)
- [ComfyRuntimePage.qml:654](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyRuntimePage.qml:654), [ComfyLaunchOptionsEditor.qml:258](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyLaunchOptionsEditor.qml:258), [ComfyLaunchOptionsEditor.qml:933](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyLaunchOptionsEditor.qml:933), [ComfyLaunchOptionsEditor.qml:1663](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyLaunchOptionsEditor.qml:1663), [ComfyLaunchOptionsEditor.qml:1822](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyLaunchOptionsEditor.qml:1822)

`preferences.py`에 Comfy 프리셋·워크스페이스 즐겨찾기·콘솔 명령·Civitai 즐겨찾기 저장 키가 존재한다는 이유로 이를 Settings에 노출된 컨트롤로 분류하지 않는다. 저장 기능의 존재, 화면에 배치된 위치, 실제 연결을 각각 확인해야 한다. [preferences.py:45](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:45)

## 5. 현재 웹 Settings와 비교

현재 웹도 [app.js:31](C:/GitHub/AWIW-WEB/src/app.js:31)에 General / Civitai / Downloads를 선언하고, [app.js:102](C:/GitHub/AWIW-WEB/src/app.js:102)에서 `createUtilities`의 실제 화면을 mount한다.

| 항목 | Desktop | 현재 웹 | 판단 |
|---|---|---|---|
| 언어 | system / en / ko | en / ko | system 선택은 웹에 없음. 두 제품 모두 코드 기본 언어는 en |
| 저장 위치 | ProductPreferences 연결 | 언어·Reduce motion은 브라우저 localStorage | 웹은 동일 PC의 다른 브라우저/프로필과 자동 공유되는 전역 설정이라고 볼 수 없음 |
| 인터페이스 크기 | 100 / 125 / 150 + 재시작 | 없음 | Desktop 기능과 미동등 |
| Reduce motion | 실제 설정 속성 변경 | body class + localStorage | 양쪽 UI 모두 이벤트 연결됨. 구현 범위 검증은 별도 |
| Visit 도메인 | .com / .red | 없음 | Desktop 기능과 미동등 |
| API 키 관리 | 접이식 입력, 저장/제거, 키 페이지 열기 | 입력, 저장/제거, 연결 확인 | 웹에는 Get API key 버튼이 없고 원격 확인 액션이 추가됨 |
| 키 상태 설명 | configured를 Connected로 표시 | API key saved와 Check connection 분리 | Desktop 문구를 그대로 옮기면 저장과 원격 확인을 혼동할 수 있음 |
| Civitai 미리보기 | 전역 Settings 토글 없음 | Load Civitai previews 토글 → `mediaEnabled` | 웹의 별도 확장 항목 |
| 다운로드 엔진 | builtin_only / automatic_aria2 | 선택 UI 없음 | Desktop 기능과 미동등 |
| 기본 다운로드 폴더 | Settings 컨트롤 없음 | 등록 model source 목록의 단일 `downloadSourceId`; 빈 값은 매번 선택 | 웹의 별도 확장 항목. 종류별 매핑은 아님 |
| 저장 시점 | 보통 컨트롤 변경 즉시 setter, 키만 명시적 저장 | 언어/motion/media 즉시, 기본 폴더는 Save settings | 화면의 저장 동작도 동일하지 않음 |

웹 근거: [utilities.js:13](C:/GitHub/AWIW-WEB/src/utilities.js:13)–15의 화면 생성, [utilities.js:46](C:/GitHub/AWIW-WEB/src/utilities.js:46)의 `/api/civitai/settings` 및 `/api/civitai/check` 호출, [app.js:120](C:/GitHub/AWIW-WEB/src/app.js:120)의 언어/motion 이벤트, [app.js:146](C:/GitHub/AWIW-WEB/src/app.js:146)의 motion 복구, [i18n.js:1](C:/GitHub/AWIW-WEB/src/i18n.js:1) 및 [i18n.js:25](C:/GitHub/AWIW-WEB/src/i18n.js:25)의 언어 저장.

웹 Civitai Search에는 이미 등록 모델 폴더 선택과 파일별 다운로드 버튼이 있다. `POST /api/civitai/download`에 versionId, fileId, sourceId를 전달한다. 처음 mount할 때 `state.destination`이 비어 있는 경우 Settings의 `downloadSourceId`를 채운다. 따라서 Settings에서 기본값을 바꾼 후에도 이미 선택된 작업 화면 목적지는 그대로 남을 수 있는 코드 구조다. 이는 소스에서 확인한 상태 유지 동작이며 실제 브라우저에서 재현한 결과는 아니다. [civitai.js:15](C:/GitHub/AWIW-WEB/src/civitai.js:15), [civitai.js:31](C:/GitHub/AWIW-WEB/src/civitai.js:31), [civitai.js:41](C:/GitHub/AWIW-WEB/src/civitai.js:41), [civitai.js:46](C:/GitHub/AWIW-WEB/src/civitai.js:46)

### `data.js`를 근거로 오판하지 않기

`src/data.js` 첫 줄은 사용자 파일 스캔/서비스 데이터가 아닌 대표 예시 레코드임을 명시한다. VAE·Upscaler와 모델 종류 그룹, 예시 다운로드 작업이 있지만 이 데이터가 다운로드 지원 범위나 사용자 설정이라는 뜻은 아니다. 현재 `app.js`는 Models에 `models.js`, Gallery에 `gallery.js`를 직접 사용한다. `assets.js`가 예시 `data.js`를 import한다는 사실만 보고 현재 실행 중인 Models가 전부 예시라고 결론 내리는 것도 부정확하다. [data.js:1](C:/GitHub/AWIW-WEB/src/data.js:1), [data.js:18](C:/GitHub/AWIW-WEB/src/data.js:18), [app.js:1](C:/GitHub/AWIW-WEB/src/app.js:1), [app.js:48](C:/GitHub/AWIW-WEB/src/app.js:48), [app.js:94](C:/GitHub/AWIW-WEB/src/app.js:94)

## 6. 확인된 테스트와 검증 한계

| 기존 테스트 | 소스가 확인하려는 동작 | 이번 감사 결과의 의미 |
|---|---|---|
| `test_settings_workspace_qml.py` | 320/350/380px 구역 표시, 방향키, 독립 스크롤·키 초안 유지, 마스킹, 숨김 포커스, 재시작/키 오류 Review | 현재 컨트롤과 상호작용의 테스트 코드가 있음. 이번 실행 결과는 아님 |
| `test_settings_recovery_qml.py` | Tasks/Studio로 복귀, 미저장 Studio 버퍼 유지, 인증/엔진 오류별 Settings 경로, 방문만으로 다운로드 명령을 보내지 않음 | 설정이 작업 복구 흐름에 연결되어 있음을 보여 줌 |
| `test_motion_settings_qml.py` | 포인터·키보드 토글과 재시작 없는 반영/저장 | 토글 전용 검증이 있음 |
| `test_qml.py`의 Settings 테스트 | 언어·Visit·엔진 값 변경과 compact 행, aria2 조건별 표시, 배율 재시작 UI | QML 정적 문자열 검사만 존재하는 것은 아님 |
| `test_preferences.py` | 정확한 enum과 기본값, 즉시 sync 및 재로드, 배율 단계, 엔진 정책 연동, 키 보호 | UI 아래의 저장·정책 테스트 범위. 실제 사용자 설정을 읽은 결과가 아님 |

근거: [test_settings_workspace_qml.py:185](C:/GitHub/AWIW-Desktop/tests/test_settings_workspace_qml.py:185), [test_settings_workspace_qml.py:226](C:/GitHub/AWIW-Desktop/tests/test_settings_workspace_qml.py:226), [test_settings_workspace_qml.py:300](C:/GitHub/AWIW-Desktop/tests/test_settings_workspace_qml.py:300), [test_settings_recovery_qml.py:115](C:/GitHub/AWIW-Desktop/tests/test_settings_recovery_qml.py:115), [test_settings_recovery_qml.py:215](C:/GitHub/AWIW-Desktop/tests/test_settings_recovery_qml.py:215), [test_motion_settings_qml.py:96](C:/GitHub/AWIW-Desktop/tests/test_motion_settings_qml.py:96), [test_qml.py:10155](C:/GitHub/AWIW-Desktop/tests/test_qml.py:10155), [test_preferences.py:55](C:/GitHub/AWIW-Desktop/tests/test_preferences.py:55)

다음 구현의 기준은 “Desktop Settings를 확인했다”는 포괄적 표현이 아니라 위 항목별 판정이어야 한다. 특히 **모델 종류별 폴더는 기존 Settings 이식 항목이 아니며**, **기존 Civitai 파일 다운로드 흐름과 새로운 카드 다운로드 진입점을 어떻게 연결할지**는 별도의 구체적인 구현 결정이다. 이 감사에서는 런타임 코드를 바꾸지 않았다.
