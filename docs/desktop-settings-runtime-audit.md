# Desktop SETTINGS 저장·실행 연결 감사

작성일: 2026-09-23. 참조 대상은 `C:\GitHub\AWIW-Desktop`, 현재 작업 대상은 `C:\GitHub\AWIW-WEB`이다. 이 문서는 현행 코드와 테스트 정의를 읽은 결과이며 설정 변경, 앱/서버 재시작, 실제 다운로드, 테스트 실행을 하지 않았다. 사용자 INI·DB·환경변수 값·토큰 파일은 읽지 않았다. 아래 기본값은 코드 기본값이며 현재 사용자의 설정값을 뜻하지 않는다.

## 확인 결과

Desktop SETTINGS는 일반 UI 선호값, Civitai 방문 도메인·API 키, 다운로드 엔진을 다룬다. **모델 종류별 다운로드 경로, 파일명 템플릿, 중복 시 덮어쓰기/번호 붙이기, 미디어 저장 규칙을 관리하는 설정 체계는 해당 SETTINGS/`ProductPreferences` 구현에 없다.** 다운로드 자체는 이미 별도 Core 서비스로 구현되어 있으며, 등록된 Models 폴더를 사용자가 고르면 Civitai가 반환한 파일명으로 저장한다. Comfy의 모델 경로 옵션은 Comfy 실행 인수 생성용이다.

따라서 Desktop 설정 화면을 그대로 옮기는 것과 다운로드 저장 규칙을 설계하는 것은 범위가 다르다. 현재 웹에도 실제 다운로드 서비스와 단일 기본 저장 소스 설정은 있으나, Desktop과 동일한 설정·실행 계약은 아니다.

## 1. 저장 위치와 저장 성공의 의미

| 항목 | 코드로 확인한 동작 | 근거 |
|---|---|---|
| 일반 선호값 | 실행 시 확정한 제품 데이터 폴더 아래 `desktop-settings-v1.ini`를 `ProductPreferences`에 전달한다. | [__main__.py:344](C:/GitHub/AWIW-Desktop/src/awiw_desktop/__main__.py:344), [__main__.py:358](C:/GitHub/AWIW-Desktop/src/awiw_desktop/__main__.py:358) |
| 데이터 기본 위치 | `%LOCALAPPDATA%/Anythingwhatiwant/AWIW-Desktop/data/ProductModelLibrary`; `AWIW_PRODUCT_DATA_DIR` 및 CLI의 제품 데이터 경로로 바꿀 수 있다. 이 경로의 실제 사용자 파일은 확인하지 않았다. | [product_data.py:9](C:/GitHub/AWIW-Desktop/src/awiw_desktop/product_data.py:9), [__main__.py:128](C:/GitHub/AWIW-Desktop/src/awiw_desktop/__main__.py:128), [__main__.py:299](C:/GitHub/AWIW-Desktop/src/awiw_desktop/__main__.py:299) |
| 격리 | 명시한 INI만 사용한다. `QSettings.setFallbacksEnabled(False)`로 다른 조직/앱 설정 fallback을 막는다. | [preferences.py:801](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:801) |
| 읽기 검증 | 알 수 없는 enum은 기본값으로 읽고, INI 형식 오류 때 일반 설정을 기본값으로 초기화한다. reduced motion은 bool 또는 정확한 `true` 문자열을 처리한다. | [preferences.py:859](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:859), [preferences.py:932](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:932) |
| 일반 선택 저장 | enum/정수/reduced motion/전체 배율 setter는 값을 검증하고 메모리 값을 바꾼 뒤 `setValue → sync → changed`를 실행한다. 같은 값이나 잘못된 값은 무시한다. | [preferences.py:941](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:941), [preferences.py:971](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:971), [preferences.py:1008](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1008), [preferences.py:1080](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1080) |
| 저장 실패 처리의 차이 | 위 일반 setter에는 `sync()` 뒤 `status()` 확인이나 실패 반환이 없다. 디스크 쓰기가 실패해도 메모리 선택/변경 신호는 이미 바뀔 수 있다. 반면 마지막 route, 창 위치, Comfy preset 저장은 상태를 확인하고 bool을 반환한다. `flush()`도 상태를 반환한다. 일반 설정의 영구 저장 성공까지 화면 변경으로 단정하면 안 된다. | [preferences.py:1040](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1040), [preferences.py:1064](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1064), [preferences.py:1071](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1071), [preferences.py:1479](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1479) |

## 2. SETTINGS 항목의 기본값과 실제 효과

| 항목 | 허용값 / 기본값 | 실제 적용 |
|---|---|---|
| 언어 | `system`, `en`, `ko`; 기본 `en` | 설정 변경 signal이 앱 번역 갱신에 연결된다. system은 OS가 한국어면 ko, 그 외에는 en이다. [preferences.py:62](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:62), [application.py:101](C:/GitHub/AWIW-Desktop/src/awiw_desktop/application.py:101), [application.py:115](C:/GitHub/AWIW-Desktop/src/awiw_desktop/application.py:115) |
| 인터페이스 배율 | `100`, `125`, `150`; 기본 `100` | 저장값과 프로세스에 이미 적용된 배율을 비교해 재시작 필요 여부를 표시한다. Qt 앱 생성 **전** 저장값을 읽어 환경 배율을 적용하므로 저장만으로 실행 중 앱 전체 배율이 바뀌지는 않는다. [interface_scale.py:17](C:/GitHub/AWIW-Desktop/src/awiw_desktop/interface_scale.py:17), [preferences.py:1075](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1075), [__main__.py:177](C:/GitHub/AWIW-Desktop/src/awiw_desktop/__main__.py:177) |
| 모션 줄이기 | bool; 기본 false | QML에서 바로 읽는 선호값이며 설정 변경 신호를 낸다. 화면 동작의 상세 연결은 별도 UI 감사 대상이다. [preferences.py:858](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:858), [preferences.py:1004](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1004) |
| Civitai 방문 도메인 | `civitai.com`, `civitai.red`; 기본 `.com` | 모델·이미지·게시물·기사 등의 **브라우저 방문 URL**을 만든다. Core API 클라이언트의 base URL을 바꾸는 설정으로 연결되어 있지 않다. [preferences.py:1100](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1100), [preferences.py:1907](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1907), [host.py:394](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:394) |
| Civitai API 키 | 별도 보호 저장소; 기본 키 없음 | INI에 저장하지 않고 Windows DPAPI 보호 파일 `civitai-api-token-v1.bin`에 저장한다. 저장/삭제는 성공 bool과 configured/invalid/error 상태를 반환한다. Core 검색·메타데이터·다운로드는 같은 저장소의 `load_or_empty`를 공급자로 사용한다. 키 유효성 검사는 토큰 형태/암호화 저장 검증이며 이 저장 동작 자체가 Civitai 계정 원격 인증 성공을 뜻하지 않는다. [civitai_credentials.py:1](C:/GitHub/AWIW-Desktop/src/awiw_desktop/civitai_credentials.py:1), [civitai_credentials.py:43](C:/GitHub/AWIW-Desktop/src/awiw_desktop/civitai_credentials.py:43), [civitai_credentials.py:218](C:/GitHub/AWIW-Desktop/src/awiw_desktop/civitai_credentials.py:218), [preferences.py:1880](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1880), [host.py:400](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:400) |
| 다운로드 엔진 | `builtin_only`, `automatic_aria2`; 기본 builtin_only | 시작 시와 변경 시 CoreClient의 다운로드 요청 기본 모드로 전달한다. 새 작업 enqueue 때 Core가 크기·aria2 설치 여부를 보고 실제 엔진을 결정하고 작업 DB에 기록한다. 이미 만들어진 작업을 일반 설정 변경으로 다시 쓰는 구현은 아니다. [__main__.py:168](C:/GitHub/AWIW-Desktop/src/awiw_desktop/__main__.py:168), [client.py:2388](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/client.py:2388), [civitai_download_store.py:819](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_store.py:819) |

### 엔진 자동 선택은 실제 구현이다

- 임계값은 2 GiB다. 자동 모드에서 크기 미상/0 또는 2 GiB 미만은 builtin, 그 이상이고 aria2가 있으면 aria2, 없으면 builtin + `aria2_unavailable` fallback 사유를 기록한다. [download_engine.py:17](C:/GitHub/AWIW-Desktop/src/awiw_desktop/download_engine.py:17), [download_engine.py:106](C:/GitHub/AWIW-Desktop/src/awiw_desktop/download_engine.py:106)
- aria2는 PATH의 `aria2c`, Windows에서는 추가로 `C:/aria2/aria2c.exe`를 찾는다. SETTINGS에 설치 경로 입력값을 저장하는 기능은 없고, 새로고침은 설치 상태를 다시 읽는다. [download_engine.py:69](C:/GitHub/AWIW-Desktop/src/awiw_desktop/download_engine.py:69), [preferences.py:1858](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1858)
- 이 임계값은 엔진 정책 생성자의 코드 매개변수이지 SETTINGS의 사용자가 조절하는 숫자 항목이 아니다.

## 3. 다운로드 폴더·이름·중복·후처리의 실제 계약

| 질문 | 구현된 동작 | 구분 |
|---|---|---|
| 어디에 저장하나? | `TaskCenterCoordinator.enqueuePending(node_id)`가 Models 라이브러리의 ready 폴더와 ready source를 조회한다. `source_id + relative_path`를 다운로드 요청에 넣는다. Core는 등록 소스가 ready이고 제거 중이 아닌지, 실제 루트와 하위 폴더가 존재하는지, 링크/경로 변경이 없는지 다시 검사한다. | 요청별 폴더 선택. 전역 다운로드 경로나 모델 종류별 자동 목적지 규칙이 아님. [task_center.py:854](C:/GitHub/AWIW-Desktop/src/awiw_desktop/task_center.py:854), [civitai_download_service.py:1447](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_service.py:1447) |
| 모델 종류는? | 다운로드 store가 허용하는 asset type은 `checkpoint`, `diffusion_model`, `lora`다. 해당 종류를 폴더명으로 자동 변환하는 설정은 없다. | 큐가 허용하는 종류와 목적지 라우팅을 구분해야 함. [civitai_download_store.py:55](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_store.py:55), [civitai_download_store.py:808](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_store.py:808) |
| 이름은? | enqueue 직전에 Civitai file intent를 다시 조회하여 반환된 `filename`, SHA256, 크기, asset type을 사용한다. filename은 240자 이내·Windows 금지문자/예약명·지원 확장자 등의 조건을 검증한다. | 모델명/버전명 템플릿으로 재작성하는 설정이 아님. [task_center.py:899](C:/GitHub/AWIW-Desktop/src/awiw_desktop/task_center.py:899), [civitai_download_store.py:162](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_store.py:162) |
| 하위 폴더를 자동 생성하나? | 상대 폴더를 검증하며 작업 실행에서 각 하위 폴더를 실제로 찾아 통과시킨다. 이 실행 경로는 없는 목적지 계층을 템플릿으로 만들어 주지 않는다. | 선택한 기존 라이브러리 폴더에 쓰기. [civitai_download_store.py:200](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_store.py:200), [civitai_download_service.py:1478](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_service.py:1478) |
| 같은 큐 요청은? | source + 정규화 상대폴더 + 대소문자 구분 없는 filename을 active key로 삼는다. 같은 identity의 활성 요청은 합치고, 동일 목적지인데 identity가 다르면 conflict다. 요청 ID 재사용도 fingerprint로 검사한다. | 고정 중복 방지 동작이며 사용자 선택형 skip/rename/overwrite 정책이 아님. [civitai_download_store.py:826](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_store.py:826), [civitai_download_store.py:866](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_store.py:866) |
| 같은 파일명이 이미 있으면? | 파일을 SHA256으로 검증한다. 정확히 같은 파일이면 전송 없이 채택하고, 다른 파일이면 `destination_conflict`로 실패한다. | 덮어쓰기나 `(1)` 자동 이름 변경 없음. [civitai_download_service.py:1826](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_service.py:1826) |
| 완료는 언제인가? | 목적지의 `.awiw-<job_id>.part`에 전송 → SHA256 검증 → 안전한 publish → 정확한 Assets index 검증 뒤 complete 처리한다. 메타데이터/썸네일 보강은 별도로 복구 가능하며 보강 실패가 성공한 파일 다운로드를 실패로 되돌리지는 않는다. | 실제 구현. 다만 이번 조사에서는 실다운로드를 검증하지 않음. [civitai_download_service.py:1494](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_service.py:1494), [civitai_download_service.py:1926](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_service.py:1926), [civitai_download_service.py:1991](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_service.py:1991) |

## 4. SETTINGS 밖의 저장 상태·캐시·Comfy

`ProductPreferences`에는 Settings 화면 항목 외에 마지막 앱 route, 창 위치, Civitai Curate 즐겨찾기, Studio 즐겨찾기/최근 리소스, Comfy 설치별 실행 preset, workspace 즐겨찾기, workspace 글자 배율, console 저장 명령이 있다. 이런 보조 상태가 저장된다는 사실을 곧 SETTINGS에 노출된 설정 항목으로 해석하면 안 된다. [preferences.py:47](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:47), [preferences.py:783](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:783)

- **Comfy**: 기본 launch config는 memory/attention automatic, manager disabled, output/models 경로 공백, extra model paths 빈 목록, advanced arguments 공백이다. 설치 ID를 해시한 별도 키에 preset을 저장하고 정확한 스키마·선택값을 검증한다. immutable Default를 직접 덮어쓰는 대신 사용자 preset을 만든다. [comfy_launch_options.py:246](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/comfy_launch_options.py:246), [preferences.py:229](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:229), [preferences.py:1666](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1666)
- **Comfy 경로 효과**: models/output/extra model paths는 `--models-directory`, `--output-directory`, `--extra-model-paths-config` 실행 인수로 컴파일된다. 입력한 모델 루트로 AWIW 소유 YAML을 생성하는 helper도 있지만, 이것은 Comfy가 읽을 모델 폴더 연결이다. Civitai 다운로드 목적지나 Assets 자동 등록을 뜻하지 않는다. [preferences.py:1753](C:/GitHub/AWIW-Desktop/src/awiw_desktop/preferences.py:1753), [comfy_launch_options.py:445](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/comfy_launch_options.py:445)
- **미디어·캐시**: 로컬 모델 미리보기와 Civitai 썸네일 캐시는 제품 데이터 아래 별도 디렉터리다. Civitai 영상 512 MiB/24개, full preview 256 MiB/256개 같은 상수 기반 pruning이 있다. 이 값들은 SETTINGS로 저장·조정되는 사용자 선호값이 아니다. [model_library.py:169](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/model_library.py:169), [model_library.py:1417](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/model_library.py:1417), [civitai_preview_video.py:27](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_preview_video.py:27), [civitai_preview_video.py:208](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_preview_video.py:208)
- **스캔**: Core 생성 때 Models sync와 watch 서비스를 구성한다. watch의 기본 polling은 1초이며 서비스 매개변수다. 다운로드 후 index 갱신도 다운로드 서비스가 호출한다. SETTINGS의 사용자 스캔 주기·완료 후 스캔 toggle이 아니다. [host.py:417](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/host.py:417), [model_watch.py:302](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/model_watch.py:302), [civitai_download_service.py:1991](C:/GitHub/AWIW-Desktop/src/awiw_desktop/core/civitai_download_service.py:1991)

## 5. 현행 웹 백엔드와의 차이

웹 구현을 읽은 범위는 `backend/civitai.mjs`의 설정 저장·미디어·다운로드와 관련 다운로드 테스트다. 전체 웹 UI 또는 모든 설정 모듈의 전수 감사는 아니다.

| 항목 | 현행 AWIW-WEB |
|---|---|
| 설정 저장 | `civitai.sqlite3`의 settings 테이블. `downloadSourceId` 기본 공백, `mediaEnabled` 기본 true. GET/POST `/api/civitai/settings`. [civitai.mjs:24](C:/GitHub/AWIW-WEB/backend/civitai.mjs:24), [civitai.mjs:47](C:/GitHub/AWIW-WEB/backend/civitai.mjs:47), [civitai.mjs:178](C:/GitHub/AWIW-WEB/backend/civitai.mjs:178) |
| API 키 | 환경 `CIVITAI_API_KEY`가 로컬 저장 키보다 우선한다. 로컬 키는 AES-256-GCM 암호문을 DB에, 암호화 키를 같은 dataDir의 별도 `.credentials-key` 파일에 둔다. Desktop의 Windows 사용자 DPAPI 저장 방식과 다르다. 파일 내용은 열지 않았다. [civitai.mjs:39](C:/GitHub/AWIW-WEB/backend/civitai.mjs:39) |
| 저장 시 검증 | API key는 문자열·길이·개행을 검증한다. downloadSourceId는 문자열이면 저장하며 실제 등록 소스 존재 여부는 다운로드 요청에서 검증한다. 따라서 저장만으로 목적지가 유효하다고 볼 수 없다. [civitai.mjs:50](C:/GitHub/AWIW-WEB/backend/civitai.mjs:50), [civitai.mjs:205](C:/GitHub/AWIW-WEB/backend/civitai.mjs:205) |
| 기본 다운로드 폴더 | 요청의 sourceId 또는 저장된 단일 downloadSourceId를 사용한다. 선택한 등록 source의 **루트 바로 아래**에 provider filename으로 쓴다. 종류별 목적지·하위 폴더 템플릿·파일명 템플릿은 이 요청 계약에 없다. [civitai.mjs:204](C:/GitHub/AWIW-WEB/backend/civitai.mjs:204), [civitai.mjs:214](C:/GitHub/AWIW-WEB/backend/civitai.mjs:214) |
| 실제 전송 | fetch stream을 part 파일에 쓰고 SHA256, 전송 길이, 목적지 identity를 확인한다. 모델 최대 100 GiB, 최초 응답 timeout 45초, 읽기 idle timeout 120초. aria2 엔진 선호값을 읽는 실행 분기는 없다. [civitai.mjs:217](C:/GitHub/AWIW-WEB/backend/civitai.mjs:217), [civitai.mjs:228](C:/GitHub/AWIW-WEB/backend/civitai.mjs:228), [civitai.mjs:235](C:/GitHub/AWIW-WEB/backend/civitai.mjs:235) |
| 기존 같은 이름 | 존재하면 conflict로 거부한다. Desktop처럼 같은 SHA 파일을 채택하는 분기는 이 경로에 없다. hardlink publish도 기존 파일이 있으면 실패하므로 덮어쓰지 않는다. [civitai.mjs:221](C:/GitHub/AWIW-WEB/backend/civitai.mjs:221), [civitai.mjs:244](C:/GitHub/AWIW-WEB/backend/civitai.mjs:244) |
| 완료 후 | 검증·publish 뒤 source scan을 시도하고, scan 실패는 다운로드 파일을 보존하며 warning으로 남긴다. Desktop의 exact index 완료 조건과 의미가 다르다. [civitai.mjs:246](C:/GitHub/AWIW-WEB/backend/civitai.mjs:246) |
| 온라인 미디어 | mediaEnabled가 remote preview 노출 및 미디어 요청을 막고, false 저장 시 진행 중 미디어 요청도 취소한다. Desktop SETTINGS에서는 동일한 toggle을 확인하지 못했다. [civitai.mjs:60](C:/GitHub/AWIW-WEB/backend/civitai.mjs:60), [civitai.mjs:130](C:/GitHub/AWIW-WEB/backend/civitai.mjs:130), [civitai.mjs:178](C:/GitHub/AWIW-WEB/backend/civitai.mjs:178) |

## 6. 테스트 근거와 이번 조사 한계

다음은 **테스트가 작성되어 있다는 근거**이며 이번 실행에서 pass를 확인했다는 의미가 아니다.

- Desktop 일반 기본값·정확한 enum 검증·즉시 sync/reload: [test_preferences.py:55](C:/GitHub/AWIW-Desktop/tests/test_preferences.py:55), [test_preferences.py:106](C:/GitHub/AWIW-Desktop/tests/test_preferences.py:106).
- 배율 재시작 및 별도 프로세스 INI 재읽기: [test_preferences.py:350](C:/GitHub/AWIW-Desktop/tests/test_preferences.py:350), [test_preferences.py:469](C:/GitHub/AWIW-Desktop/tests/test_preferences.py:469).
- 저장된 엔진 모드가 Core 요청에 반영됨: [test_preferences.py:1393](C:/GitHub/AWIW-Desktop/tests/test_preferences.py:1393). 2 GiB 경계·aria2 부재 fallback: [test_civitai_download_store.py:27](C:/GitHub/AWIW-Desktop/tests/test_civitai_download_store.py:27), [test_civitai_download_store.py:54](C:/GitHub/AWIW-Desktop/tests/test_civitai_download_store.py:54).
- 토큰 암호문 저장 및 Windows DPAPI: [test_civitai_credentials.py:37](C:/GitHub/AWIW-Desktop/tests/test_civitai_credentials.py:37), [test_civitai_credentials.py:74](C:/GitHub/AWIW-Desktop/tests/test_civitai_credentials.py:74).
- Desktop 실제 파일 publish/index, 같은 SHA 채택, 다른 파일 충돌: [test_civitai_download_service.py:1194](C:/GitHub/AWIW-Desktop/tests/test_civitai_download_service.py:1194), [test_civitai_download_service.py:2145](C:/GitHub/AWIW-Desktop/tests/test_civitai_download_service.py:2145), [test_civitai_download_service.py:2173](C:/GitHub/AWIW-Desktop/tests/test_civitai_download_service.py:2173).
- 웹 다운로드 부분 쓰기·검증·충돌·취소·재시작 복구: [civitai-download.test.mjs:39](C:/GitHub/AWIW-WEB/tests/civitai-download.test.mjs:39), [civitai-download.test.mjs:47](C:/GitHub/AWIW-WEB/tests/civitai-download.test.mjs:47), [civitai-download.test.mjs:74](C:/GitHub/AWIW-WEB/tests/civitai-download.test.mjs:74), [civitai-download.test.mjs:99](C:/GitHub/AWIW-WEB/tests/civitai-download.test.mjs:99).

이번 코드 감사에서 확정할 수 있는 것은 설정의 저장 계약과 소비 지점이다. 현재 실행 중 앱의 선택값, 설치된 aria2 상태, 사용자 모델 경로, 실제 Civitai 인증 상태, 저장 장치의 쓰기 성공은 확인하지 않았다. 다운로드 기능 확장 시 먼저 결정할 부분은 자동 목적지 규칙, 하위 폴더 생성 여부, 파일명 규칙, 기존 파일 처리이며 이 항목을 이미 존재하는 Desktop SETTINGS 기능으로 전제하면 안 된다.
