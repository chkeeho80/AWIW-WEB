> 외부 저장소의 로컬 조사 근거: 이 문서의 다른 저장소를 가리키는 절대 경로는 조사 당시 개발 PC에서 확인한 소스 위치입니다. AWIW-WEB 배포본에 포함되거나 다른 PC에서 열리는 링크가 아니며, 현재 웹앱의 동작 검증을 대신하지 않습니다.

> Historical prototype reference map. Current implementation and verification are recorded in [web-implementation.md](web-implementation.md) and the workspace port documents. Prototype-scope sections below describe the earlier milestone.

# Desktop 기능 참조 지도

이 문서는 `AWIW-Desktop`의 현재 작업 트리에서 실제 코드로 확인한 기능과 표시 항목을 새 웹 프로토타입의 콘텐츠 근거로 정리한다. 참조 저장소의 문서에 있던 우선순위, 금지 규칙, 화면 구조를 AWIW-WEB의 요구사항으로 승계하지 않는다. Desktop은 기능 참고 자료이며 WEB은 브라우저를 중심으로 만드는 독립 제품이다.

아래의 **프로토타입 참조 범위**는 구현할 콘텐츠와 상태 표현의 범위다. Desktop의 파일 처리·Core·네트워크 기능이 웹에 연결되었다는 뜻이 아니다. 실제 웹 구현 상태는 README 및 웹 소스를 기준으로 확인한다. 이 조사에서는 Desktop 실행, 사용자 라이브러리 읽기, 실제 서비스 연결 검증을 하지 않았다.

## 표시 이름과 위치

Desktop의 영어 원문과 한국어 번역은 다음과 같다. 이 위치를 웹에 그대로 복제해야 한다는 의미는 아니다.

| Desktop 위치 | 영어 표시 이름 | 한국어 번역 | 근거 |
| --- | --- | --- | --- |
| 작업 영역 | Assets | 자산 | [Main.qml:201](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:201) |
| Assets 하위 | Models / Gallery | 모델 / 갤러리 | [Main.qml:204](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:204) |
| 작업 영역 | Prompts | 프롬프트 | [Main.qml:209](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:209) |
| Prompts 하위 | Compose | 작성 | [Main.qml:212](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:212) |
| Compose 내부 재료 | Style / Color Weather / Prompt Library | 스타일 / 색상과 날씨 / 프롬프트 라이브러리 | [PromptMaterialsRail.qml:31](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/PromptMaterialsRail.qml:31) |
| 전역 도구 | Tasks / Settings | 작업 / 설정 | [Main.qml:959](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:959) |

## Assets — Models

### 실제 구현

- 등록한 모델 폴더를 스캔해 모델·해시·Civitai 메타데이터를 관리한다. 화면은 coordinator와 read port를 통해 Core 데이터를 사용한다. [session_coordinator.py:652](C:/GitHub/AWIW-Desktop/src/awiw_desktop/session_coordinator.py:652)
- 탐색 모드는 `Classification`과 `Folders`. 분류는 `All models`, `Checkpoints`, `Diffusion`, `LoRAs`, `Other`이며 모델 유형 아래에 family 범위가 있다. [ModelScopeRail.qml:51](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ModelScopeRail.qml:51), [ModelScopeRail.qml:242](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ModelScopeRail.qml:242)
- 상태 필터는 `All statuses`, `Needs sync`, `Civitai matched`, `No current match`, `No preview`, `Sync or preview failed`, `Missing local file`, `Outside managed folders`. 단순히 연결됨/연결 안 됨으로 합치지 않는다. [AssetsModelsPage.qml:182](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsModelsPage.qml:182)
- 검색 안내는 `Search models, filename, family…`. 정렬은 `Name A–Z`, `Name Z–A`, `Modified newest`, `Modified oldest`; 보기는 `Small`, `Large`, `List`. [AssetsModelsPage.qml:823](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsModelsPage.qml:823), [AssetsModelsPage.qml:1321](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsModelsPage.qml:1321), [AssetsModelsPage.qml:1365](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsModelsPage.qml:1365)
- 로컬 상세 필드는 `Filename`, `Folder`, `Size`, `Modified`, `SHA-256`이며 상태에 따라 이름 변경·이동·삭제 이력이 추가된다. [ModelSummary.qml:1392](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ModelSummary.qml:1392)
- Civitai 상세에는 모델/버전 식별, base model, `Creator`, `Format`, `Created`, `Updated`, `Trigger words`, provider 참조 정보가 있다. [ModelSummary.qml:1203](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ModelSummary.qml:1203), [ModelSummary.qml:1829](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ModelSummary.qml:1829), [ModelSummary.qml:1872](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ModelSummary.qml:1872)
- 실제 액션에는 폴더 관리, 메타데이터 동기화/갱신, 미리보기, `Rename`, `Move`, `Delete`, 누락된 모델의 `Remove from library`, `Visit Civitai`가 있다. 파일 변경은 Core API로 연결되어 있다. [ModelSummary.qml:1272](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ModelSummary.qml:1272), [core/host.py:3339](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:3339)
- 모델과 관련 생성 이미지를 양방향으로 탐색한다. full hash 기반 `exact`와 filename/short hash 기반 `candidate`를 구분한다. LoRA는 열린 Comfy LoRA Studio 대상으로 보내는 경로도 있다. [asset_relations_port.py:78](C:/GitHub/AWIW-Desktop/src/awiw_desktop/asset_relations_port.py:78), [ModelSummary.qml:1706](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ModelSummary.qml:1706)

### 프로토타입 참조 범위

실제 분류·검색·정렬·보기 방식·상태 이름·상세 필드·관련 이미지 이동 구조를 콘텐츠 기준으로 사용한다. 샘플 모델 레코드는 **예시 데이터**로 표시하고, 파일명/크기/해시/provider 식별자를 사용자의 실제 파일처럼 제시하지 않는다. 폴더 스캔, 파일 이동/삭제, 메타데이터 동기화, 실제 LoRA 전송을 연결하지 않았다면 실행 성공을 표현하지 않는다.

## Assets — Gallery

### 실제 구현

- 등록 폴더의 이미지 인덱스, 썸네일, 폴더 범위 탐색, 페이지 추가 로딩이 있다. `All images`와 등록된 폴더 트리로 범위를 선택한다. [GalleryFolderTree.qml:87](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/GalleryFolderTree.qml:87), [core/gallery_library.py:2133](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/gallery_library.py:2133)
- 검색은 `Search images or filename…`; 정렬은 `Newest`, `Oldest`, `Name A–Z`, `Name Z–A`; 보기는 `Small`, `Large`. Models의 `List`를 Gallery에 이미 구현된 기능으로 혼동하지 않는다. [AssetsGalleryPage.qml:1776](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsGalleryPage.qml:1776), [AssetsGalleryPage.qml:1858](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsGalleryPage.qml:1858), [AssetsGalleryPage.qml:2162](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/AssetsGalleryPage.qml:2162)
- 상세 섹션은 `Generation`, `Models`, `File`. 생성 정보는 Positive/Negative 프롬프트, Steps, CFG, Sampler, Scheduler, Seed 등을 읽어 정규화한다. 이미지 메타데이터의 존재와 Comfy workflow 가용성도 표현한다. [GallerySummary.qml:349](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/GallerySummary.qml:349), [GalleryMetadataSection.qml:399](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/GalleryMetadataSection.qml:399), [core/gallery_metadata.py:1](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/gallery_metadata.py:1)
- 프롬프트별 복사·전체 복사·Seed 복사, 원본/확대 보기, 이미지 선택·이동·삭제, 메타데이터 제거 clean copy가 있다. clean copy는 픽셀을 재인코딩하지 않는 컨테이너 처리 로직을 사용한다. [GalleryMetadataSection.qml:545](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/GalleryMetadataSection.qml:545), [core/gallery_clean_copy.py:1](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/gallery_clean_copy.py:1), [core/host.py:3032](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:3032)
- 사용한 모델은 `Models & LoRAs in this image`에서 확인한다. 모델의 로컬 존재·관계 확실성·후보 상태를 구분한다. [GalleryUsedModelsShelf.qml:47](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/GalleryUsedModelsShelf.qml:47)
- Positive 또는 Negative를 Compose의 별도 초안으로 열 수 있다. 출처 이미지/필드별 draft를 만들며 기존 직접 작성 초안을 곧바로 덮어쓰는 구조가 아니다. [Main.qml:1231](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:1231), [prompt_handoff.py:190](C:/GitHub/AWIW-Desktop/src/awiw_desktop/prompt_handoff.py:190)
- `New Civitai draft`, `Add to draft…`, article cover 선택으로 이어진다. 이는 로컬 초안 준비 동작이며 그 버튼 자체가 원격 업로드를 뜻하지 않는다. [GalleryImageActions.qml:12](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/GalleryImageActions.qml:12)

### 프로토타입 참조 범위

예시 이미지에 생성 메타데이터·관련 모델·파일 정보를 구분해 표시하고, 검색/정렬/선택/상세 탐색과 프롬프트 가져오기 흐름을 사용한다. 예시 메타데이터를 실제 파일에서 추출했다는 표현은 피한다. 샘플 이미지에 workflow 표시가 있더라도 실행 가능한 graph가 연결되었다는 의미로 사용하지 않는다.

## Prompts — Compose

### 실제 구현

- `Natural` / `Tags` 작성 형식, 텍스트 블록/태그의 편집·선택·활성화·삭제·이동, `Undo`, `Redo`, `Clean` separator 미리보기, 결과 복사와 library 저장이 있다. 도메인은 독립 Python 서비스다. [PromptComposePage.qml:670](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/PromptComposePage.qml:670), [core/prompt_compose.py:2391](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/prompt_compose.py:2391)
- 재료는 `Style`, `Color Weather`, `Prompt Library`. 현재 번들 JSON에 스타일 286개와 Color Weather 12개가 정의되어 있다. `Anime Style`, `Ghibli Style`, `70s Anime`, `Amber Hearth`, `Teal Ember` 등은 실제 리소스 항목이다. [prompt_styles_v1.json:5](C:/GitHub/AWIW-Desktop/src/awiw_desktop/assets/prompt_styles_v1.json:5), [prompt_color_weather_v1.json:6](C:/GitHub/AWIW-Desktop/src/awiw_desktop/assets/prompt_color_weather_v1.json:6)
- Style은 검색·선택·문구 확인 후 `Beginning`/`End`에 삽입한다. Color Weather는 색상 swatch와 `Hint`, `Blend`, `Theme` 강도별 Natural/Tags 문구가 있다. 이미지에 색을 적용하는 이미지 편집 기능과 구분해야 한다. [PromptComposePage.qml:1606](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/PromptComposePage.qml:1606), [PromptComposePage.qml:2203](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/PromptComposePage.qml:2203)
- Prompt Library는 제목/텍스트 검색, New item, Edit, Delete, Beginning/End 삽입, Replace draft, 현재 output/선택 단위 저장을 지원한다. 저장 형식은 Natural/Tags이며 원문을 보존한다. [PromptLibraryPopup.qml:493](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/PromptLibraryPopup.qml:493), [PromptLibraryPopup.qml:883](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/PromptLibraryPopup.qml:883)
- Compose 세션은 메모리 기반이고 보관함은 `prompt_library_v1.json`으로 저장한다. 확인된 Compose는 결정적 편집/조합 기능이며 LLM 자동 작성이나 이미지 생성 기능이 아니다. [core/prompt_compose.py:1](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/prompt_compose.py:1), [core/prompt_library.py:272](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/prompt_library.py:272)

### 프로토타입 참조 범위

기존의 generic 분위기 문구 대신 실제 리소스와 필드 구조를 선별해 사용한다. 브라우저 초안/보관함 저장을 구현한 경우 저장 위치를 명시하고, Desktop의 Core 저장과 혼동하지 않는다. 다중 초안·정교한 Tags parser·undo/revision 계약은 실제 구현된 범위만 표시한다.

## Tasks

### 실제 구현

- 전역 작업 목록이며 `Downloads, managed Comfy installs, and Comfy updates`를 모은다. 생성 실행을 흉내 내는 진행률 데모가 아니다. 필터는 `All tasks`, `Active`, `Attention`. [TasksUtilityPage.qml:250](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/TasksUtilityPage.qml:250), [TasksUtilityPage.qml:356](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/TasksUtilityPage.qml:356)
- 항목 필드는 title, kind, origin, status, stage, progress, destination, engine, error, result disposition/연결된 Assets 결과다. Desktop 다운로드와 Browser Agent 출처를 구분한다. [TasksUtilityPage.qml:89](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/TasksUtilityPage.qml:89), [TasksUtilityPage.qml:506](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/TasksUtilityPage.qml:506), [TasksUtilityPage.qml:631](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/TasksUtilityPage.qml:631)
- 상태는 Queued, Checking file, Downloading, Verifying, Saving, Adding to Models, Completed, Failed, Canceled, Interrupted 등을 구분한다. **다운로드 완료와 Assets 인덱스 등록 완료는 별도 상태**다. [TasksUtilityPage.qml:24](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/TasksUtilityPage.qml:24)
- 지원되는 상태에서 Cancel, Retry / Retry indexing, Remove from history, Open in Assets 또는 원래 Comfy 페이지 열기를 제공한다. task kind별 실제 coordinator 액션으로 연결된다. [TasksUtilityPage.qml:675](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/TasksUtilityPage.qml:675), [task_center.py:1020](C:/GitHub/AWIW-Desktop/src/awiw_desktop/task_center.py:1020)
- 인증 오류에서는 Civitai 설정, 엔진 문제에서는 Downloads 설정으로 이동하고 작업 문맥으로 돌아온다. [TasksUtilityPage.qml:658](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/TasksUtilityPage.qml:658), [Main.qml:1594](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:1594)

### 프로토타입 참조 범위

실제 작업 유형·필드·상태 분리·필터·상세 및 관련 화면 이동을 기준으로 삼는다. 연결된 실제 작업이 없다면 빈 상태 또는 명확히 표시한 예시 작업을 사용한다. 예시 항목 조작이 실제 다운로드/설치/취소를 수행한 것처럼 보이지 않게 한다.

## Settings

### 실제 구현

| 섹션 | 필드 / 액션 | Desktop 동작과 주의점 |
| --- | --- | --- |
| General | Language: System default / English / Korean | UI 언어 preference를 저장한다. |
| General | Interface size: System(100%) / 125% / 150%, Reset, Apply & restart | Qt 앱 재시작을 전제로 한 확대 설정이다. 이 재시작 흐름은 웹의 필수 요구가 아니다. |
| General | Reduce motion | 탐색/Gallery 애니메이션 감소를 즉시 반영한다. |
| Civitai | Visit site: civitai.com / civitai.red | Visit 링크의 도메인을 선택한다. 다운로드 provider URL은 별개다. |
| Civitai | Personal API key: Save key / Get API key / Remove key | Desktop Windows 계정에 보호 저장한다. `Connected` 표시는 코드상 키 저장 상태 `configured`이며 원격 로그인/권한 검증 성공을 뜻하지 않는다. |
| Downloads | Engine: Built-in only / Built-in + aria2 | 자동 모드는 aria2가 설치된 경우 2 GiB 이상 파일에 사용하며 감지 상태를 표시한다. |

근거: [SettingsUtilityPage.qml:231](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:231), [SettingsUtilityPage.qml:387](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:387), [SettingsUtilityPage.qml:434](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:434), [SettingsUtilityPage.qml:710](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:710), [SettingsUtilityPage.qml:815](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:815), [SettingsUtilityPage.qml:874](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:874), [SettingsUtilityPage.qml:1118](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/SettingsUtilityPage.qml:1118), [preferences.py:1880](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1880).

### 프로토타입 참조 범위

브라우저에서 실제 반영하는 인터페이스 설정을 우선 구분한다. API key/다운로드 엔진은 실제 연결·보호 저장·실행 환경이 준비되지 않은 상태에서 연결됨이나 설치됨으로 표시하지 않는다. 프로토타입 입력을 곧바로 안전한 credential 저장 기능이라고 표현하지 않는다.

## 이 조사에서 확인한 구현 경계

- Assets/Prompts/Tasks/Settings는 표시만 있는 placeholder가 아니라 Desktop에서 UI → coordinator/port → Core 또는 preference 저장으로 연결된 기능이다. 현재 라이브 동작 성공 여부를 이번 조사에서 검증한 것은 아니다.
- `unavailable`와 비활성 액션은 보통 서비스/파일/현재 상태에 따른 가용성 처리다. 문자열이 있다는 이유만으로 미구현 placeholder라고 분류하지 않는다.
- Desktop의 local Core는 loopback·서명 요청을 요구하고 Origin을 가진 브라우저 요청을 거부한다. 웹에서 재사용하려면 별도 경계 설계가 필요하다. [core/host.py:1607](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:1607)
- 모델/Gallery에는 로컬 파일 경로, watcher, SQLite/cache, Windows 휴지통 등이 포함된다. UI 콘텐츠 참고와 해당 기능의 웹 연결을 분리한다.
- Comfy/Civitai의 화면별 기능과 연결 경계는 아래의 추가 조사에 정리한다.

## Comfy — 화면과 기능

현재 Desktop 내비게이션의 leaf는 `Launcher`, `Workspace`, `Updates`, `Console`, `Custom Nodes`다. `Setup`은 Launcher에서 들어가는 설치 흐름이며 독립 leaf가 아니다. [Main.qml:216](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:216)

| 화면 | 실제 입력·목록·상태 | 실제 액션과 근거 |
| --- | --- | --- |
| Launcher | 관리 설치 선택, 실행 상태, Installation / Runtime / Endpoint / Process owner, 런타임 로그 | Start Comfy / Start once, Restart / Apply & restart, Stop, Open Comfy, Refresh, Setup. 상태·실행 소유권·옵션 검증에 따라 가용성이 달라진다. [ComfyRuntimePage.qml:441](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyRuntimePage.qml:441), [ComfyRuntimePage.qml:528](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyRuntimePage.qml:528) |
| Launch options | Common / Paths / Advanced. Preset, Manager 모드, Memory mode, Attention backend, Output directory, Models directory, Extra model path configurations, 추가 인자 | 프리셋 저장/이름 변경/삭제, 경로 선택, YAML 추가·폴더로 YAML 구성, 옵션 검증 후 실행. Sage/Flash 등 선택 가능 여부는 설치 환경 및 검증된 구성요소에 의존한다. [ComfyLaunchOptionsEditor.qml:1320](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyLaunchOptionsEditor.qml:1320), [ComfyLaunchOptionsEditor.qml:1663](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyLaunchOptionsEditor.qml:1663) |
| Setup | PC check → Install plan → Review → Install. Graphics, Video memory, System memory, System drive, 발견된 설치 목록, 설치 위치·런타임, 이전 미리보기 | Scan again, Preview migration, Plan migration / Plan clean install, Review plan, Install Comfy. 이전 검토 항목은 Settings / Workflows / Model folders / Output folders / Custom Nodes. [ComfySetupPage.qml:436](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfySetupPage.qml:436), [ComfySetupPage.qml:478](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfySetupPage.qml:478), [ComfySetupPage.qml:1030](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfySetupPage.qml:1030) |
| Workspace | 실행 중인 Comfy의 실제 웹 캔버스, 장치·버전·큐·리소스 정보, 검색 가능한 노드 목록과 즐겨찾기 | Refresh status, Reload canvas, Browser, Focus, 노드 삽입. 임베디드 페이지의 Comfy frontend API와 LiteGraph에 연결한다. [ComfyWorkspacePage.qml:745](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyWorkspacePage.qml:745), [ComfyWorkspacePage.qml:823](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyWorkspacePage.qml:823), [ComfyEmbeddedSurface.qml:39](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyEmbeddedSurface.qml:39) |
| Updates | 로컬 Core, Runtime components, Custom nodes 목록. 현재/대상 버전·커밋, Git 상태, 업데이트 제외/실패 이유, 검토 계획, 진행률, 백업·복구 결과 | Refresh local, Check updates, 검토, Apply update, Cancel update, 이전 결과/복구 상세 확인. 단순 버전 안내를 넘어 실제 작업 실행 경로가 있다. [ComfyUpdatesPage.qml:1237](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyUpdatesPage.qml:1237), [ComfyUpdatesPage.qml:1925](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyUpdatesPage.qml:1925), [ComfyUpdatesPage.qml:2476](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyUpdatesPage.qml:2476) |
| Custom Nodes | 설치 노드 목록·상세, 출처·폴더·브랜치·커밋·Git 상태·의존성/lifecycle 파일. 설치 소스는 Registry / GitHub URL / Local folder | 설치 소스 검색/입력, 버전·목적지·의존성·install.py 영향 검토 후 설치. 기존 노드는 Review enable / Review disable / Review removal, 제거 복구 경로 확인. [ComfyCustomNodesPage.qml:1080](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyCustomNodesPage.qml:1080), [ComfyCustomNodesPage.qml:3050](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyCustomNodesPage.qml:3050), [ComfyCustomNodesPage.qml:4878](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyCustomNodesPage.qml:4878) |
| Console | 세션 목록, Environment, 실제 프로세스 transcript, 명령 입력, Helper의 Quick checks / Recent / Saved | New session, Run, Interrupt, Clear, End. 명령 보관/편집/삭제 및 입력 칸 삽입. Helper는 명령을 자동 실행하지 않는다. [ComfyConsolePage.qml:845](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyConsolePage.qml:845), [ComfyConsolePage.qml:1064](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/ComfyConsolePage.qml:1064) |

### 구현 근거와 웹 연결 경계

- Core host는 실제 `OnlineComfyInstallBackend`, runtime control, console, live bridge를 생성한다. 화면만 있는 설치/실행 placeholder는 아니다. [core/host.py:613](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:613), [core/host.py:652](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:652), [core/host.py:676](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:676)
- Console은 지속 `cmd.exe` 세션, 런처/설치기는 Python·Git·파일시스템·프로세스 제어를 사용한다. 웹 화면을 만드는 것과 사용자의 PC에서 이 동작을 실행하는 것은 별도 구현이다. [core/comfy_console.py:111](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/comfy_console.py:111), [core/comfy_runtime_control.py:1192](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/comfy_runtime_control.py:1192)
- Workspace의 상태 조회는 실제 Comfy의 `system_stats`와 `prompt` 상태를 읽는다. 노드 카탈로그는 `object_info`를 읽는다. 현재 조사에서 별도 AWIW 생성 엔진이나 독립적인 생성 `POST /prompt` 경로는 찾지 못했다. 생성과 캔버스 편집은 임베디드 Comfy 프런트엔드가 담당한다. [core/comfy_live_bridge.py:1231](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/comfy_live_bridge.py:1231), [core/comfy_live_bridge.py:1288](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/comfy_live_bridge.py:1288)
- `Unavailable...` 서비스나 조건부 비활성 컨트롤은 구성·검증·현재 상태의 실패를 표현하는 경로다. 해당 이름만 보고 기능 전체를 미구현으로 분류하지 않는다.

### 현재 웹 프로토타입

`src/integrations.js`는 위 기능을 웹에서 검토할 수 있도록 본문 그룹·필드·목록·상세로 선별해 표현한다. Launcher의 설정 입력, Setup 전환, Workspace의 **구조 예시** 단계 선택·필드 편집·노드 검색/즐겨찾기/추가, 업데이트 검토 항목, 설치 소스 탭, Console helper 삽입·세션 명령 보관은 브라우저 안에서 동작한다.

실제 Desktop/Comfy에 연결하지 않았다. 설치 검색, 시작/중지, 실제 캔버스, 생성 큐, 업데이트 적용, 노드 설치/삭제, 명령 실행은 수행하지 않는다. 해당 버튼은 비활성화하고 `연결 후 사용`으로 표시한다. Python/Torch 버전, 실행 프로세스, GPU, 큐 등 미확인 정보에 가짜 정상값이나 성공 진행률을 제공하지 않는다.

## Civitai — 화면과 기능

현재 Desktop leaf는 `Curate`, `Search`, `Studio`, `Updates`. Studio 내부 모드는 `Images`와 `Articles`다. 현재 메뉴에 별도의 Civitai Library는 없다. Search는 모델 탐색, Curate는 조건 기반 이미지 피드다. [Main.qml:227](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/Main.qml:227), [CivitaiStudioHostPage.qml:85](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiStudioHostPage.qml:85)

| 화면 | 실제 입력·목록·상태 | 실제 액션과 근거 |
| --- | --- | --- |
| Search | `Model name, model:…, version:…, hash, AIR, or URL` 입력, 모델 썸네일·유형·제작자·버전 수, Versions and files, 파일 크기·형식·정밀도·primary·보유 상태 | 검색·추가 페이지·버전/파일 상세, Open on Civitai, 파일별 다운로드 또는 Assets 결과로 이동. [CivitaiSearchPage.qml:260](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiSearchPage.qml:260), [CivitaiSearchPage.qml:991](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiSearchPage.qml:991), [CivitaiSearchPage.qml:1188](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiSearchPage.qml:1188) |
| Curate | 저장 Curate와 즐겨찾기. Feed name, People, Models 또는 exact versions, Base models, Prompt rules 포함/제외, Feed order, Time window. 이미지 카드와 상세 | 소스 검색/추가, 규칙 미리보기 적용 후 저장, 수정/삭제·갱신·페이지 추가. 상세는 Why this matched / Models used / Generation facts / Prompt / Negative prompt와 보유 상태·파일별 액션. [CivitaiCuratePage.qml:3087](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiCuratePage.qml:3087), [CivitaiCuratePage.qml:3601](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiCuratePage.qml:3601), [CivitaiCuratePage.qml:4235](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiCuratePage.qml:4235) |
| Studio — Images | Local drafts, Image order, Selected image, Post and image editing. 제목·태그·설명, 이미지별 Positive/Negative/Hide prompt, Resources, Generation settings | Gallery 이미지로 초안 생성·추가·순서 변경, 리소스 검색/추가, Save/Delete local draft, Review Civitai submission, 미게시 초안 생성·원격 상태 확인·중단 제출 재개. [CivitaiStudioPage.qml:831](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiStudioPage.qml:831), [CivitaiStudioPage.qml:1398](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiStudioPage.qml:1398), [CivitaiStudioPage.qml:2553](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiStudioPage.qml:2553) |
| Studio — Articles | Writing / Post settings / Article drafts / Markdown preview / Attachments. 제목·태그·등급·카테고리·표지·본문·첨부, 단어/문자 수, 초안 검색. Blank article / Image showcase / Guide or tutorial | rich text 및 Markdown 작성, 링크·본문 이미지·임베드·타임스탬프, 표지 선택·교체·제거, 첨부 추가·제거, 로컬 저장/삭제/미리보기, 원격 Draft 생성/갱신. [CivitaiArticleStudioPage.qml:2073](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiArticleStudioPage.qml:2073), [CivitaiArticleStudioPage.qml:3428](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiArticleStudioPage.qml:3428), [civitai_article_studio_session.py:937](C:/GitHub/AWIW-Desktop/src/awiw_desktop/civitai_article_studio_session.py:937), [civitai_article_studio_session.py:1193](C:/GitHub/AWIW-Desktop/src/awiw_desktop/civitai_article_studio_session.py:1193) |
| Updates | Sources: All updates / Official announcement / Changelog / JustMaier article. 제목·본문 검색, 날짜순 목록·표지·NEW/Pinned·출처, 상세 본문·가용성/축약 상태 | 소스 필터·검색·갱신, Read text, Reading focus / Show timeline, Open / Read on Civitai. [CivitaiUpdatesPage.qml:295](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiUpdatesPage.qml:295), [CivitaiUpdatesPage.qml:720](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiUpdatesPage.qml:720), [CivitaiUpdatesPage.qml:1513](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiUpdatesPage.qml:1513) |

Curate 정렬 항목은 Most reactions / Most comments / Most collected / Newest / Oldest / Random, 기간은 All time / Week / Month / Year / Day다. 여러 공개 Images API 필터 스트림과 커서를 Core에서 합치고 저장된 규칙에 맞춰 필터링한다. [CivitaiCuratePage.qml:56](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiCuratePage.qml:56), [core/civitai_curate_query.py:294](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_curate_query.py:294)

Images의 생성 설정 기본 항목은 Seed / Steps / Guidance / CFG / Sampler이며 메타데이터에서 읽은 추가 항목도 유지한다. [CivitaiStudioPage.qml:336](C:/GitHub/AWIW-Desktop/src/awiw_desktop/qml/CivitaiStudioPage.qml:336)

### 구현 근거와 원격 연동 구분

- 읽기 기능의 상당 부분은 `/api/v1/models`, `/model-versions`, `/images`, `/users`, `/articles` 등 REST 경로를 사용한다. 다만 changelog에는 tRPC/웹페이지 경로가 있으므로 전체를 공개 REST API만으로 구현했다고 설명하지 않는다. [core/civitai_client.py:55](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_client.py:55)
- Studio는 `mcp.civitai.com` MCP와 `/api/trpc/article.upsert`, `/post.createWithImages`, 이미지 메타데이터 변경 등을 함께 사용한다. tRPC 요청에는 저장된 API key의 Bearer 인증을 사용하며 브라우저 쿠키를 가져오는 Studio 인증 구조는 아니다. [core/civitai_mcp.py:49](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_mcp.py:49), [core/civitai_mcp.py:1325](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_mcp.py:1325), [core/civitai_mcp.py:1697](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_mcp.py:1697), [core/civitai_mcp.py:1945](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_mcp.py:1945)
- 실제 이미지/아티클 제출은 Core host에서 서비스에 연결된다. **미게시 초안 생성/갱신이 구현 범위**이며 공개 게시 기능으로 바꾸어 설명하지 않는다. Article runtime은 publish 동작이 없으며 전송 payload와 결과를 Draft로 제한한다. [core/host.py:3117](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:3117), [core/host.py:3181](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:3181), [core/civitai_article_runtime.py:258](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_article_runtime.py:258), [core/civitai_mcp.py:1740](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_mcp.py:1740)
- Article의 **rich 문서 경로는 로컬 본문 이미지 삽입과 명시적 제출 시 업로드를 지원**한다. Markdown 전용 경로에 남은 이미지 제한 문구를 전체 Article 기능의 미구현 근거로 읽지 않는다. 실제 편집기는 TipTap JavaScript이며, Qt bridge와 `awiw-article-media` 로컬 URL 스킴을 사용한다. [core/civitai_article_runtime.py:647](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_article_runtime.py:647), [web/article_editor/editor.js:1](C:/GitHub/AWIW-Desktop/src/awiw_desktop/web/article_editor/editor.js:1), [web/article_editor/editor.js:676](C:/GitHub/AWIW-Desktop/src/awiw_desktop/web/article_editor/editor.js:676)
- 브라우저 확장 프로그램은 별도 **보유 상태·다운로드** 연동이다. Civitai 모델/이미지 페이지에서 얻은 숫자 식별자를 Native Messaging으로 전달하고, 서비스 워커 요청은 `credentials: "omit"`를 사용한다. Studio 게시 기능이나 브라우저 로그인 쿠키 전달과 혼동하지 않는다. [service-worker.js:599](C:/GitHub/AWIW-Desktop/browser_extension/awiw-civitai/service-worker.js:599), [service-worker.js:822](C:/GitHub/AWIW-Desktop/browser_extension/awiw-civitai/service-worker.js:822)
- Desktop API key 저장은 Windows DPAPI이고 기존 Core는 Origin이 있는 브라우저 요청을 거부한다. 코드를 참고하는 것만으로 새 웹의 인증·보호 저장·서비스 연결이 완성되는 것은 아니다. [civitai_credentials.py:55](C:/GitHub/AWIW-Desktop/src/awiw_desktop/civitai_credentials.py:55), [core/host.py:1607](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:1607)

### 현재 웹 프로토타입

Search는 샘플 모델 검색·버전 선택·파일 정보·학습 단어와 Compose 이동을 보여준다. Curate는 규칙 입력·샘플 텍스트 필터·세션 보관·인라인 상세를 제공한다. Studio는 Images/Articles 전환, 이미지 순서/선택, 필드 편집, 템플릿, 텍스트 미리보기, 세션 초안 보관·제출 검토를 제공한다. Updates는 샘플 소스 필터·검색·상세를 제공한다.

모델·이미지의 설명과 크기·버전 등은 명시된 샘플 레코드다. 프로토타입 사진은 UI 시연용 stock 사진으로 실제 모델 생성 결과나 Civitai 게시물이 아니다. 실제 원격 검색·보유 검사·다운로드·API key 저장·업로드·Draft 생성·공개 게시를 연결하지 않았다. rich text/본문 이미지/임베드/첨부 업로드도 현재 웹에 완성된 기능으로 표시하지 않는다. 편집과 보관은 현재 모듈의 브라우저 세션 메모리에 한정된다.

## Comfy/Civitai 조사 검증 범위

위 내용은 Desktop의 현재 소스와 QML, UI 액션과 Core 서비스 연결을 읽어 확인했다. Desktop 앱이나 사용자 Comfy를 실행하지 않았고, 사용자 라이브러리·비밀정보를 읽거나 변경하지 않았다. 실제 Civitai API, MCP/tRPC, Registry, GitHub 또는 Comfy 서버에 요청을 보내 가용성/권한/성공을 검증하지 않았다. 따라서 **구현 경로가 있음**과 **현재 실제 서비스가 정상 연결됨**을 구분한다. 새 웹의 실제 연결 상태는 별도 구현과 검증이 필요하다.
