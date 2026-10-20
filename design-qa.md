# AWIW 선택 로고 적용 확인

검증일: 2026-09-24  
final result: passed

## 적용 범위

선택한 `EASY FLOW` 원안을 사용했다. 짙은 보라색의 이어지는 `awiw` 글자와 살구색 네모 점이 있는 시안이다. 기존 임시 `a↗` 로고를 교체하고, 펼친 메뉴에는 가로형, 접힌 메뉴에는 원안에 포함된 두 줄형을 배치했다. 브라우저 탭 아이콘도 두 줄형에서 추출했다.

원본은 `docs/brand/easy-flow-selected.png`에 보관했다. 재생성한 그림을 사용하지 않고 원본의 글자 영역에서 배경을 제거해 투명 PNG로 내보냈다. 추출 과정은 `scripts/export-brand-assets.mjs`로 재현할 수 있다.

## 원안과 실제 화면 비교

![선택 원안과 펼친 메뉴, 접힌 메뉴, 모바일 메뉴 비교](docs/screenshots/logo-reference-comparison-2026-09-24.png)

왼쪽은 선택 원안, 오른쪽 위는 실제 펼친 메뉴와 접힌 메뉴, 오른쪽 아래는 모바일 메뉴다. 원안의 소개용 보드 전체를 웹 화면으로 옮기는 작업이 아니라 로고만 실제 메뉴에 적용한 결과를 비교했다.

| 확인 항목 | 결과 |
| --- | --- |
| 글자 형태 | 별도 폰트로 대체하지 않고 원본의 이어지는 곡선과 내부 여백을 유지했다. |
| 색상과 투명 배경 | 짙은 보라색과 살구색 점을 유지하고, 밝은 메뉴 배경에 네모 배경이나 체크무늬가 남지 않는 것을 확인했다. |
| 크기와 정렬 | 가로형 160px, 접힌 메뉴의 두 줄형 44px로 표시했다. 메뉴 아이콘과 겹치거나 잘리지 않는다. |
| 작은 로고 | 점 위치의 추출 영역을 수정한 뒤 다시 확인했다. 최종 두 줄형에도 살구색 점이 보인다. |
| 접근성과 동작 | 로고의 `AWIW home` 접근성 이름과 홈 이동 동작을 유지했다. 장식 이미지에는 중복 대체텍스트를 넣지 않았다. |
| 반응형 화면 | 데스크톱 2393×1990과 모바일 390×844에서 확인했다. 모바일 메뉴에서는 가로형을 표시하며 홈 이동 시 메뉴가 닫힌다. |
| 메뉴 상태 | 접기·펼치기와 새로고침 후 접힌 상태 유지가 동작한다. 검증 후 화면 크기를 복원하고 메뉴를 펼쳐 두었다. |
| 오류 | 브라우저에 수집된 오류 로그는 없었다. 추출 스크립트의 구문 검사도 통과했다. |

## 수정한 파일

- `index.html`: 두 형태의 로고 이미지와 탭 아이콘 연결.
- `src/sidebar.css`: 로고 크기, 배치, 접힌 상태 전환.
- `src/styles.css`: 이전 임시 로고에만 쓰이던 스타일 제거.
- `public/brand/`: 가로형·두 줄형·탭 아이콘 및 밝은색 버전.
- `scripts/export-brand-assets.mjs`: 원본에서 투명 자산을 추출하는 스크립트.

밝은색 로고 파일도 준비했다. 앱 전체의 다크 테마 전환은 이번 적용 범위에 포함하지 않았다. 이번에 확인한 로고 표시와 메뉴 동작에서 남은 결함은 발견하지 못했다.

## 공통 작업 공간 레이아웃 검증 — 2026-10-03

카테고리와 서브 메뉴를 56px 상단 탐색 줄로 합쳤다. 반복되던 큰 제목과 설명은 화면에서 줄이고, 의미상 제목과 오른쪽 작업 안내 창으로 유지했다. 각 카테고리의 작업 방식은 유지하며, 공통 레이아웃은 `shell-layout.css`, 작업 도구 줄은 `workspace-layout.css`가 담당한다.

펼친 사이드바는 176px, 접힌 사이드바는 68px다. 4K에서도 메뉴와 입력 조작은 같은 크기를 유지하고 목록과 미리보기 영역이 여유 공간을 사용한다. 스크롤바는 해당 영역의 마우스 접근, 키보드 포커스, 스크롤 중에 드러난다. 움직임 줄이기와 터치·강제 색상 모드도 유지했다.

1920×1080에서 실제 화면의 상단 좌표를 비교했다. 데이터 준비가 끝난 뒤의 값이며, 별도 경고가 나타나면 작업 영역은 아래로 이동할 수 있다.

| 기준 영역 | 변경 전 | 변경 후 |
| --- | ---: | ---: |
| 상단 탐색 전체 높이 | 116px | 56px |
| 모델 목록 첫 카드 | 약 465px | 약 182px |
| 영상 설정·미리보기 패널 | 약 321px | 175px |
| Comfy 런처 패널 | 약 392px | 162px |

![1080p 영상 작업 공간](docs/screenshots/compact-video-1080-2026-10-03.png)

1920×1080, 3840×2160, 1366×768, 390×844에서 배치를 확인했다. 접힌 메뉴의 리소스 팝업, 자산 검색과 포커스 유지, 모바일 메뉴 닫힘, 현재 서브 메뉴의 자동 수평 노출, 안내 창과 About의 Escape·포커스 복원을 확인했다. 검증 탭에 수집된 브라우저 오류는 없었다.

기존 자산·Composer·Comfy·Civitai·리소스 관련 UI 테스트와 변경 JavaScript 구문 검사가 통과했다. 이번 검증에서 새로운 생성 작업, 모델 다운로드, 서버 재시작은 실행하지 않았다. 진행 막대는 기존 작업이 제공하는 수치를 표시하며, 진행률이 없는 경우에만 미확정 애니메이션을 사용한다. 실행 중인 생성 애니메이션의 실제 화면 확인은 별도 생성 테스트 범위다.

## 자산 탐색 레이아웃 후속 검증 — 2026-10-03

사용자 피드백에 따라 1920×1080을 우선 기준으로 자산 6개 화면을 정리했다. Local models/images와 폴더 수를 표시하던 별도 상단 행을 없앴고, 폴더 관리와 라이브러리별 작업을 왼쪽 탐색 하단으로 옮겼다. 공통 탐색 폭은 펼침 184px, 접힘 36px이며 화면별 접힘 상태를 기억한다. 결과 영역을 다시 그리지 않고 접기 때문에 검색, 선택, 필터와 연결된 영상 요소가 유지된다.

Models·Images·Videos는 검색 → Select → 보기 전환 → 필터 순서다. Music과 Prompts, Components는 실제 지원하는 조작만 같은 순서에 배치했다. Images의 Select 옆 장식 사각형을 제거했다. 메인 메뉴는 저장된 펼침 선택이 없는 새 환경에서 68px 아이콘 상태로 시작하며, 마우스·키보드 이름 안내와 펼치기를 유지한다. 앞선 시안의 Local App·물음표·안내 대화상자는 이번 피드백에 따라 제거했다.

실제 1080 화면에서 검색 도구의 시작은 y=68px, 모델 첫 카드는 y=138px였다. 자산 6개 화면의 목록 또는 빈 상태를 확인했고, 폴더 관리 대화상자, 탐색 접기·펼치기, 메인 메뉴 이름 안내가 작동했다. 수평 화면 넘침과 검증 탭의 경고·오류는 없었다. 관련 Models·Gallery·Components·Prompts·탐색·테마 테스트가 통과했다. 기존 사용자 라디오 작업 탭은 조작하지 않았고, 검증용 화면 크기는 확인 후 복원했다. 이번 후속 작업은 4K 디자인 평가를 별도로 확장하지 않았다.

![1080 이미지 자산](docs/screenshots/assets-images-1080-2026-10-03.png)

![1080 접힌 탐색 패널](docs/screenshots/assets-images-collapsed-1080-2026-10-03.png)

## 컴포저 작업 공간 후속 검증 — 2026-10-03

1920×1080을 우선 기준으로 Prompt, Image Create, Image Edit, Video Create/Arrange, Music, Radio Drama를 정리했다. 반복되던 ComfyUI 환경 선택과 실행 도구의 상단 행을 제거했다. 기존 환경 해석과 저장된 생성 설정은 유지하며, 연결되지 않았을 때는 하단의 Open Launcher 한 버튼으로 이동한다. 프롬프트 작성은 계속 ComfyUI 없이 사용할 수 있다.

하단 실행바는 `composer-execution.js`와 `composer-execution.css`로 공유한다. 각 컴포저가 준비 상태, 실제 작업 ID, 현재 노드나 AI 단계의 진행값, 경과 시간과 취소 동작을 제공한다. 수치가 없는 로딩은 미확정 애니메이션을 사용하며, 연결이 불확실하면 측정값과 회전을 멈춘다. 갱신할 때 입력, 취소 버튼, progress 요소를 교체하지 않는다. 시스템과 앱의 움직임 줄이기 설정을 반영했다.

| 화면과 확인 단계 | 최종 상태 및 기능 확인 |
| --- | --- |
| Prompt: 기존 초안 열기, 재료 패널 펼치기, Draft/Final 확인 | 보조 도구 420px와 편집 영역을 나란히 배치했다. 초안·선택 재료와 저장 상태를 유지하고, 복사·저장·최종본 작업을 하단에 모았다. 새 AI 요청에 이전 완료 작업의 100%와 시간을 표시하던 오류, 상태 조회 실패 후 계속 측정값이 표시되던 오류를 mock API로 재현하고 수정했다. 재조회 회복과 정확한 취소 ID를 확인했다. |
| Image Create: 기존 설정과 결과 열기 | 모델·LoRA, 프롬프트, 생성·저장을 설정 영역에서 묶었다. 왼쪽 설정 약 947px, 오른쪽 결과 약 850px이며 기본 조작과 실행바가 한 화면에 보인다. 기존 프롬프트와 결과 이미지가 유지된다. 미리보기 높이는 이전 약 626px에서 432px로 줄었다. |
| Image Edit: 기존 768×512 결과에서 편집 열기 | 선택 도구, Modify/Add/Remove, 편집 방식, 지시문, 참조 이미지, 메모리 확인과 하단 Create edit가 함께 보인다. 캔버스는 원본 비율을 유지한다. 선택하지 않은 상태의 비활성 이유를 실행바에서 확인할 수 있다. 독립 Edit 진입의 이미지 선택도 유지했다. |
| Video Create: 저장된 종이배 프로젝트 열기, All settings 열기·닫기 | 설정 52.5%, 결과 47.5%로 재배치했다. 고정 640px 프레임과 내부 패딩을 없애 실제 이미지 비율을 사용한다. 3:2 시작 이미지의 표시 영역은 약 567×378px, 내부 이미지 약 565×376px다. 메모리 모드·수동/자동 해제·샘플링·LoRA·저장을 640px 설정 서랍에서 확인하고 Escape로 닫으면 열기 버튼에 포커스가 돌아온다. |
| Video Arrange: 모드 전환과 기존 클립 목록 확인 | 클립 목록·타임라인·사운드트랙을 유지하고 Export sequence와 AI upscale을 하단 바로 이동했다. 생성 준비라는 안내 대신 현재 클립 수와 편집 안내를 표시한다. 타임라인이 비어 있으면 내보내기가 비활성이다. ComfyUI가 꺼져 있어도 기존 클립의 내보내기가 가능한 조건은 회귀 테스트로 확인했다. |
| Music: 기존 가사·엔진과 저장된 녹음 열기, 고급 설정 확인 | 핵심 설정 420px, 가사 약 1022px, 재생 330px의 세 영역으로 배치했다. YuE2/ACE 선택과 수동 모델·음색·길이·샘플링·저장 설정을 유지한다. 한국어+영어 선택 글자가 잘리지 않도록 언어 선택 폭을 보정했다. 입력·AI 후보·기존 오디오가 상태 갱신 중 유지된다. |
| Radio: 기존 대본 열기, 저장된 AI 후보 펼치기·접기 | Story/Cast 설정 420px, Dialogue 약 1022px, 재생 330px로 배치했다. 저장된 후보는 기본 접힘이며 펼친 경우 최대 340px 내부 스크롤을 사용한다. 첫 대사는 y≈304px에 보이고, 후보를 펼쳐도 y≈654px에서 이어서 볼 수 있다. 배역·지시문·오디오·배경음·저장 설정을 유지한다. |

완료된 화면의 실행바 높이는 68px이며 y≈990–1000px에서 항상 보인다. 검증한 화면에 수평 넘침은 없었다. 상단의 환경 선택, 직접 Start ComfyUI 버튼과 큰 준비 경고 카드가 다시 나타나지 않는 것을 확인했다. 사용자 원래 자산 탭은 새로고침하지 않고 별도 검증 탭을 사용했다.

화면 변경 전후 기록:

| 화면 | 변경 전 | 변경 후 |
| --- | --- | --- |
| Prompt | [기존 화면](docs/screenshots/composer-prompt-before-1080-2026-10-03.png) | [정리한 화면](docs/screenshots/composer-prompt-after-1080-2026-10-03.png) |
| Image Create | [기존 화면](docs/screenshots/composer-image-before-1080-2026-10-03.png) | [정리한 화면](docs/screenshots/composer-image-after-1080-2026-10-03.png) |
| Image Edit | [기존 진입 화면](docs/screenshots/composer-edit-before-1080-2026-10-03.png) | [편집 화면](docs/screenshots/composer-edit-after-1080-2026-10-03.png) |
| Video Create | [기존 화면](docs/screenshots/composer-video-before-1080-2026-10-03.png) | [정리한 화면](docs/screenshots/composer-video-after-1080-2026-10-03.png) |
| Video Arrange / settings | — | [클립 편집](docs/screenshots/composer-video-arrange-1080-2026-10-03.png) · [설정 서랍](docs/screenshots/composer-video-settings-1080-2026-10-03.png) |
| Music | [기존 화면](docs/screenshots/composer-music-before-1080-2026-10-03.png) | [정리한 화면](docs/screenshots/composer-music-after-1080-2026-10-03.png) |
| Radio | [기존 화면](docs/screenshots/composer-radio-before-1080-2026-10-03.png) | [정리한 화면](docs/screenshots/composer-radio-after-1080-2026-10-03.png) |

관련 Prompt/AI/shared dock, Video/project/audio/upscale, Image/editor/LoRA, Music/Radio UI 회귀 테스트와 변경 JavaScript 구문·diff 검사가 통과했다. 검증 탭에 수집된 브라우저 경고·오류는 없었다. 새 생성, 다운로드, 모델 해제와 서버 재시작은 실행하지 않았다. 진행 표시·취소·연결 실패·포커스·미디어 요소 유지 등 실행 중 동작은 mock API 및 JSDOM 검사로 검증했으며, GPU로 생성하는 중의 시각 확인은 이번 검증에 포함하지 않았다. 4K 디자인 평가는 별도 단계로 남겼다.

## 컴포저 내용 증가와 세로 결과 레이아웃 검증 — 2026-10-04

사용자가 제공한 화면을 기준으로 앞선 배치를 다시 평가했다. Prompt는 닫힌 재료 영역에도 공간을 남겼고, 펼친 재료가 편집기 아래에서 시작했다. Image는 모델과 긴 LoRA 목록을 같은 행에 넣어 빈 공간을 만들었으며, 결과의 텍스트 도구가 두 줄로 줄바꿈됐다. Video는 세로 시작 이미지를 낮고 넓은 틀에 넣었고, 스크롤 영역 아래의 밝은 내부 그림자가 거슬렸다. 이번 수정은 내용을 추가한 상태와 세로 결과를 우선으로 검증했다.

검증 기준은 1920×1080과 브라우저 내부 영역 1862×946이다. 기존 디자인 토큰과 Lucide 0.468.0 아이콘을 사용했다. 보조 도구는 36px 버튼과 18px 아이콘으로 정리하고 마우스·키보드 접근 시 이름을 표시한다. 생성, 적용, 후보 추천 등 주요 행동은 텍스트를 유지했다. 툴팁은 내부 스크롤 밖에 표시하며 Escape·클릭·스크롤·화면 이동 시 닫힌다. 비동기 갱신으로 대상이 제거·숨김·비활성화되면 닫고, 이름 변경도 반영한다.

### 검증한 사용자 단계

1. Prompt의 기존 초안을 열고 재료를 펼침·접음, AI 보조 펼침, 초안 도구의 키보드 이름 안내를 확인했다. 재료와 편집기는 모두 y=166px에서 시작한다. 재료를 접으면 해당 열 자체가 사라진다. 초안 탭·도구·편집기의 폭과 시작점을 맞췄으며, 접기 때문에 입력 요소를 다시 만들지 않는다.
2. Image에서 LoRA 0개·1개·4개를 추가하고 각 열을 접었다가 펼쳤다. 설정, LoRA, 결과는 y=116px에서 시작하며 독립적으로 스크롤된다. LoRA가 없으면 두 열이고 추가하면 가운데 열이 생긴다. 목록만 갱신하므로 추가·삭제 시 프롬프트와 미디어 요소를 유지한다. 외부에 배치된 LoRA 가중치는 생성 폼과 연결해 유효성 검사를 유지했다.
3. 기존 세로·가로 결과를 전환했다. 세로 결과에 맞춰 작업 공간과 결과 열을 함께 좁힌다. 1862×946에서 LoRA 4개와 세로 결과의 전체 작업 폭은 1555px, 각 열은 760/360/411px, 실제 이미지는 약 389×585px였다. 결과 도구 7개는 한 줄이며 y≈790–826px에 보인다. LoRA 없는 가로 결과는 결과 열 840px, 이미지 약 823×548px로 표시됐다.
4. Video의 기존 종이배 프로젝트와 세로 결과를 열고 입력 접기·펼치기, Create/Arrange 전환, 설정 서랍을 확인했다. 세로 미리보기는 약 415×623px까지 보이며 시작 이미지는 약 108×162px다. 가로 시작 이미지는 약 244×162px다. 결과 비율에 맞춰 전체 작업 폭도 조정하며, 입력 아래의 밝은 내부 그림자를 제거했다.
5. Music과 Radio의 기존 입력·결과를 열어 공통 보조 아이콘, 결과 다운로드·설정 재사용·워크스페이스 열기 연결을 확인했다. Radio의 AI 모델 선택·후보 선택·새로고침은 같은 줄에 놓았다. Image Edit에도 같은 보조 도구 규칙을 적용했다.

### 최종 상태

| 확인 항목 | 상태 | 근거와 남은 범위 |
| --- | --- | --- |
| Prompt 재료 위치와 닫힌 상태 | 통과 | 빈 왼쪽 열을 제거하고 재료·편집기 시작 높이를 일치시켰다. AI 보조 펼침은 재료 위치를 밀지 않는다. |
| Image 추가 콘텐츠와 접기 | 통과 | 실제 UI에서 0/1/4개, 회귀 테스트에서 24개 LoRA까지 확인했다. 접힌 열은 44px이며 초안·포커스·미디어를 유지한다. |
| Image 결과 폭과 도구 | 통과 | 실제 세로·가로 비율을 사용하고 결과 열의 불필요한 여백을 줄였다. 1080 기준 도구가 한 줄에 들어간다. |
| Video 이미지 크기와 스크롤 음영 | 통과 | 원본 비율을 유지하고 세로 결과의 높이 제한을 늘렸다. 확인한 입력·결과 영역의 box-shadow는 none이다. |
| 공통 보조 도구와 접근성 | 통과 | 번역된 접근성 이름, 포커스 윤곽, 기존 클릭 연결, 다운로드 URL 검사, 툴팁 종료·이름 갱신을 유지했다. |
| 화면 넘침과 브라우저 오류 | 통과 | 확인한 1080 화면에서 수평 넘침과 수집된 오류가 없었다. |
| 실제 생성 중 화면과 4K 디자인 | 별도 확인 | 이번 작업은 기존 결과와 mock API를 사용했다. 새 GPU 생성 및 4K 디자인 평가는 실행하지 않았다. |

관련 UI 테스트 18개 파일에서 **454개 모두 통과**, 실패·건너뜀 0개다. 변경 JavaScript의 구문 검사와 대상 파일의 diff 검사도 통과했다. 별도 검증 탭을 사용했으며 사용자 원래 탭은 새로고침하지 않았다. 검증용 LoRA 참조와 결과 선택은 원래 상태로 복원했고, 화면 크기 override와 임시 탭을 정리했다. 서버 재시작은 필요하지 않다.

실제 화면 기록:

- Prompt: [재료 접힘](docs/screenshots/composer-layout-revision-2026-10-04/prompt-closed-usable-1080.png) · [재료 펼침](docs/screenshots/composer-layout-revision-2026-10-04/prompt-materials-usable-1080.png)
- Image: [두 열과 세로 결과](docs/screenshots/composer-layout-revision-2026-10-04/image-portrait-usable-1080.png) · [LoRA 4개와 세로 결과](docs/screenshots/composer-layout-revision-2026-10-04/image-four-loras-portrait-usable-1080.png) · [LoRA 열 접힘](docs/screenshots/composer-layout-revision-2026-10-04/image-loras-collapsed-usable-1080.png) · [가로 결과](docs/screenshots/composer-layout-revision-2026-10-04/image-landscape-usable-1080.png)
- Video: [시작 이미지와 가로 결과](docs/screenshots/composer-layout-revision-2026-10-04/video-landscape-source-usable-1080.png)
- Radio: [AI 선택 줄과 보조 도구](docs/screenshots/composer-layout-revision-2026-10-04/radio-controls-usable-1080.png)

## 컴포저 통합 상단바와 화면 폭 재검증 — 2026-10-04

이 절은 바로 앞 레이아웃 검증의 후속 수정이다. 이전에는 결과 비율에 맞춰 작업 공간 전체까지 좁혔고, Prompt 도구와 초안 탭을 다른 줄에 놓았다. 테스트 통과는 그 배치에 대한 사용자 수용을 의미하지 않는다. 사용자가 지적한 불필요한 좌우 여백, 분리된 탭 줄, 익명 Add LoRA 아이콘과 떠 있는 접기 버튼을 실제 화면에서 다시 확인하고 수정했다.

검증 기준은 1080 디스플레이에서 제공된 브라우저 내부 영역 **1862×946**이다. 기존 디자인 토큰과 아이콘을 유지하고, 작업 공간 전체의 최대 폭 제한을 제거했다. 상단 도구줄·본문·실행바가 같은 좌우 경계를 사용한다.

1. **Prompt — 초안 도구와 탭, 재료 펼침·접기.** 왼쪽 도구 4개 → 가운데 수평 스크롤 초안 탭 → 오른쪽 보조 도구를 48px 한 줄에 넣었다. 아래 재료 420px와 편집기 1330px는 모두 y=116–854px에 놓인다. 재료를 접으면 편집기가 전체 폭을 사용하며, 기존 초안 텍스트·재료 7개·열린 후보를 유지한다. 실제 UI의 접기·펼치기를 확인했고, 여러 초안의 스크롤과 포커스 유지는 회귀 테스트로 확인했다. 재료 펼침 상태는 별도 화면 설정으로 기억한다.
2. **Image — Create/Edit 상단바, 이름이 보이는 Add LoRA, 연결된 패널 헤더.** Add LoRA는 상단바 오른쪽 텍스트 버튼으로 복원했다. 설정·LoRA·결과의 접기 버튼은 각 40px 헤더의 끝 셀에 붙였다. LoRA 0개와 4개, 세로·가로 결과를 실제로 확인했다. 세로 결과와 LoRA 4개에서 설정 967px / LoRA 360px / 결과 411px로 전체 폭을 채웠으며, 추가 목록은 독립적으로 스크롤된다. 결과 비율은 유지하되 남는 폭은 설정에 배분한다. 검증용 LoRA 참조 4개는 모두 제거하고 기존 결과 선택을 복원했다.
3. **Video — Create/Arrange와 프로젝트 도구 한 줄.** 동일한 48px 상단바에 모드·프로젝트를 놓고 All settings를 오른쪽 끝에 배치했다. Create에서 설정 서랍을 열고 Escape로 닫았을 때 버튼 포커스 복원을 확인했다. Arrange에서는 생성용 All settings가 숨겨진다. 입력 접기·펼치기에서 시작 이미지와 동작 프롬프트가 유지되고, 접기 도구는 패널 헤더에 붙는다.
4. **공통 실행바 — 위치·크기.** Prompt, Image Create, Video, Music, Radio에서 실행바가 모두 x=84, y=866, 폭 1762px, 높이 68px였다. 기본 실행 버튼은 154×38px다. Image Edit의 이미지 선택 화면에서도 같은 경계를 사용하도록 실행바 밖의 본문에만 스크롤을 둔다. 실제 오류처럼 추가 설명이 필요한 경우에는 내용을 가리지 않도록 실행바 높이가 늘어날 수 있다.

확인한 화면에 수평 넘침과 검증 탭의 브라우저 경고·오류가 없었다. 관련 UI 테스트 19개 파일의 **459개가 통과**했으며 실패·건너뜀은 없다. 변경 JavaScript 구문 검사와 대상 파일 diff 검사도 통과했다. 실제 GPU 생성, 모델 다운로드·해제, 서버 재시작 및 4K 디자인 평가는 이번 확인에 포함하지 않았다. 실행 중 진행·취소·오류 동작은 기존 mock API 검사 범위이며, 사용자 최종 디자인 평가는 별도로 받는다.

현재 화면 기록:

- Prompt: [수정 전](docs/screenshots/composer-integrated-bars-2026-10-04/01-prompt-before.png) · [통합 상단바와 재료 펼침](docs/screenshots/composer-integrated-bars-2026-10-04/10-prompt-integrated-expanded-final.png) · [재료 접힘](docs/screenshots/composer-integrated-bars-2026-10-04/11-prompt-integrated-collapsed-final.png)
- Image: [전체 폭과 Add LoRA](docs/screenshots/composer-integrated-bars-2026-10-04/12-image-integrated-final.png) · [LoRA 4개와 세로 결과](docs/screenshots/composer-integrated-bars-2026-10-04/07-image-loras-portrait-after.png) · [이미지 선택 화면의 실행바](docs/screenshots/composer-integrated-bars-2026-10-04/13-image-edit-landing-final.png)
- Video: [통합 상단바와 입력·결과 패널](docs/screenshots/composer-integrated-bars-2026-10-04/09-video-integrated-final.png)

사용자 원래 탭은 새로고침하거나 조작하지 않았다. 검증용 화면 크기 override와 임시 탭은 정리했다. 서버 재시작 없이 새로고침으로 적용할 수 있다.

## 컴포저 평면 구획과 경계 조작 검증 — 2026-10-04

앞선 화면은 큰 둥근 카드가 설정·재료·결과를 각각 감싸고 있었다. 이번 사용자 요청은 참고 앱을 복제하는 것이 아니라 화면 자체를 작업 구획으로 나누는 것이다. 기존 기능 배치·색상·아이콘을 유지하면서 바깥 카드의 테두리·둥근 모서리·구획 사이 빈 간격을 제거했다. 입력 필드와 개별 결과 항목은 여전히 개별 조작 요소로 구별한다.

1080 디스플레이의 실제 브라우저 내부 영역 **1862×946**을 기준으로 별도 검증 탭을 사용했다. 화면 좌우 경계는 x=68–1862이며, 공통 실행바는 Prompt / Image Create / Image Edit / Video / Music / Radio 모두 y=878–946, 높이68px였다. 필요한 상단 도구줄은48px이며, 별도 상단 도구가 없는 Music·Radio는 서브카테고리 바로 아래부터 내용을 표시한다.

### 검증한 사용자 단계

1. **Prompt — 재료와 초안.** 재료420px, 경계8px, 초안1366px로 본문 전체를 채운다. 실제 마우스 드래그로 재료를500px로 넓히고 더블클릭으로420px로 돌렸다. 키보드 방향키, 경계에서 접기·복원, 초안655자와 선택 재료7개 유지도 확인했다. 도구와 열린 초안 탭은 같은 상단 한 줄에 남는다.
2. **Image Create — 설정, 선택적 LoRA, 결과.** LoRA0개면 두 열, 추가하면 세 열이다. 실제 UI에서0/1/4개를 확인했으며, 세로 결과와4개를 넣었을 때 설정1007 / LoRA360 / 결과411px로 전체 폭을 채웠다. 순차적으로 두 경계에서 End를 눌러 최대 폭으로 늘려도 설정320 / LoRA618 / 결과840px와 경계16px가1794px 안에 들어갔다. 각 열 접기·복원과 실제 드래그를 확인했다.
3. **Image Create — 마지막 LoRA 제거.** 실제 검증 중 숨긴 LoRA의 폭 복원과 화면 배치가 서로 값을 덮어쓰는 충돌을 발견했다. 숨긴 경계·열은 조절 대상에서 제외하고, 레이아웃이 적용한 실제 폭을 공유 값에 반영하며 갱신 재진입을 막았다. 수정 후 LoRA를 추가하고 마지막 하나까지 제거해 두 열 복귀가 정상 완료되는 것을 확인했다. 검증용 참조4개는 모두 제거했으며 기존 생성 프롬프트1081자, 크기1024×1536와 기존 주전자 결과로 복원했다.
4. **Image Edit — 캔버스와 설정.** 큰 외곽 카드와 메모리 안내의 외곽 카드를 제거했다. 원본 파일 안내는45px 한 줄에 모았다. 경계를 실제로100px 끌어 설정을500→600px로 바꾸고, 설정 접기·복원과 더블클릭 초기화를 확인했다. 원본 이미지와 편집 설정을 유지했다. 마스크를 그리거나 편집 생성을 시작하지 않았다.
5. **Video — 입력과 결과, 클립 배치.** 입력·결과 외곽을 평면 구획으로 만들고 입력 경계에서 실제 드래그, 접기·복원, 기본 폭 초기화를 확인했다. 기존 종이배 시작 이미지, 동작 프롬프트, 프로젝트를 유지했다. Create/Arrange 전환에서 클립 bin·클립 편집·결과와 타임라인의 큰 외곽도 평면으로 표시한다. 개별 클립 카드는 유지한다.
6. **Music·Radio — 준비, 작성, 감상.** 기본420 / 1028 / 330px와 경계 두 개를 사용한다. Music 양쪽 경계의 키보드 조절과 접기·복원에서 기존 가사612자와 오디오를 유지했다. Radio 준비 구획 조절·접기에서 기존 대본8줄과 오디오를 유지했다. 900×800에서 접힌 Radio 준비 입력도 다시 보이고, 경계는 숨겨지며 수평 넘침이 없다. Image Edit도 같은 좁은 화면에서 원본과 설정을 세로로 표시하고 수평 넘침이 없었다.

경계는 마우스 드래그, 방향키(16px / Shift48px), Home·End와 더블클릭 초기화를 지원한다. 폭은 초안·생성 레시피와 분리된 UI 설정으로 저장한다. 같은 열을 조절하는 여러 경계가 최신 값을 공유하며, 좁은 화면이나 숨겨진 상태에서 시작해도 저장 폭을 잃지 않는다. 키보드 접근성 이름·포커스 표시·실측 ARIA 값도 유지했다.

관련 UI **20개 테스트 파일, 478개 통과**, 실패·건너뜀0개다. 변경 JavaScript 구문 검사와 대상 diff 검사도 통과했다. 회귀 검사에는 초안·caret·스크롤·미디어 DOM·재생 시간 유지, 폭 상한, 저장·초기화·unmount, hidden/compact 복원과 갱신 충돌을 포함한다. 최종 검증 탭의 브라우저 경고·오류 수집 결과는 비어 있었다. 이번 작업은 기존 미디어와 mock API를 사용했으며 GPU 생성·다운로드·모델 해제·서버 재시작·4K 평가는 실행하지 않았다. 테스트 통과와 별개로 최종 디자인 수용은 사용자의 실제 확인이 필요하다.

화면 기록:

| 화면 | 기록 |
| --- | --- |
| Image 이전 | [기존 외곽 카드](docs/screenshots/composer-regions-2026-10-04/01-image-before.png) |
| Prompt | [재료와 초안 구획](docs/screenshots/composer-regions-2026-10-04/02-prompt-regions.png) |
| Image Create | [LoRA4개와 세로 결과](docs/screenshots/composer-regions-2026-10-04/03-image-four-loras.png) · [원래 두 열로 복원](docs/screenshots/composer-regions-2026-10-04/08-image-regions-final.png) |
| Image Edit | [원본과 설정 구획](docs/screenshots/composer-regions-2026-10-04/09-image-edit-regions.png) |
| Video | [생성 구획](docs/screenshots/composer-regions-2026-10-04/04-video-regions.png) · [클립 편집 구획](docs/screenshots/composer-regions-2026-10-04/05-video-arrange-regions.png) |
| Music | [준비·가사·감상](docs/screenshots/composer-regions-2026-10-04/06-music-regions.png) |
| Radio | [준비·대본·감상](docs/screenshots/composer-regions-2026-10-04/07-radio-regions.png) |

## 컴포저 공통 디자인 마무리 — 2026-10-04

사용자가 지적한 이번 문제는 평면 구획 자체가 아니라, 같은 기능을 페이지마다 다르게 표현한 것이었다. 접힌 패널의 이름·버튼, 구획 배경, 모드 선택, 프로젝트 저장 위치를 공통 규칙으로 정리했다. 이전 절의 통과 기록은 사용자 디자인 수용을 의미하지 않으며 이 절은 그 후속 수정이다.

검증은 1080 디스플레이의 브라우저 내부 영역 **1862×946**과 좁은 화면 **900×800**에서 진행했다. 공통 CSS를 통해 Prompt / Image Create / Image Edit / Video / Music / Radio의 작업 구획 배경을 같은 surface 토큰으로 맞췄다. 확인한 테마의 배경 실측은 모두 `rgb(25, 27, 29)`였다. 패널 제목은 40px, 경계 트랙은 24px, 접힌 이름 레일은 40px, 하단 실행바는 68px다. 접기 버튼은 경계 안에 들어가며 본문을 가리지 않는다.

1. **Prompt.** 상단 Show/Hide 재료 버튼을 제거하고 경계와 이름 레일에서 조작한다. 상단 보조 아이콘의 사각 프레임을 없애고 hover·focus·활성 상태에 색을 적용했다. 실제 재료 접기·펼치기에서 초안 655자, 재료 7개와 열린 후보를 유지했다. 900px에서는 수평 Materials 레일과 재료 헤더의 작은 접기 버튼으로 왕복한다. 닫힌 재료 입력은 숨기며, 다시 열면 보이는 헤더로 포커스를 옮긴다.
2. **Image Create / Edit.** 상단 Add LoRA 버튼을 제거하고 설정과 결과 사이에 이름이 보이는 Add LoRA 레일을 항상 둔다. 레일을 누르면 가운데 목록이 펼쳐지고 안쪽 Add LoRA에서 선택한다. 실제로 한 개를 추가·제거해 빈 레일로 돌아오는 것을 확인했다. 프롬프트 1081자, 크기 1024×1536와 주전자 결과를 유지했고 검증용 LoRA 참조는 제거했다. 편집의 Image / Edit settings도 같은 이름 레일과 경계를 사용하며 원본을 유지한다.
3. **Video.** Create/Arrange와 Image의 Create/Edit를 같은 모드 선택 스타일로 표시한다. New project / Save / 저장 상태는 하단 생성 도구와 함께 놓고 위쪽에는 프로젝트 선택·이름을 남긴다. 입력 접기·이름 레일 복원·실제 경계 드래그·더블클릭 초기화를 확인했다. 프로젝트·시작 이미지·동작 프롬프트 270자는 유지했고 검증 중 조절한 입력 폭은 기존 371px로 복원했다.
4. **Music / Radio.** 단계 숫자를 제거하고 다른 컴포저와 같은 구획 제목·배경을 사용한다. 양쪽을 접으면 Setup / Listen 이름이 표시된다. 두 페이지의 레일 폭은 실제로 40px였다. 펼침·접힘 중 가사 612자, 라디오 대본 8줄·배역 3개와 기존 오디오를 유지했다.

실제 검증 과정에서 helper 버튼의 후행 CSS가 펼친 이름 레일까지 표시하는 문제와 36px flex 폭이 남는 문제를 발견해 공통 규칙에서 수정했다. 모바일 Prompt의 재열기 경로·헤더 접기·보이는 포커스도 보완했다. 확인한 화면은 수평 넘침이 없었고 검증 탭의 브라우저 경고·오류 수집은 비어 있었다.

| 화면 | 확인한 실제 기록 |
| --- | --- |
| Prompt | [프레임 없는 상단 도구와 재료](docs/screenshots/composer-consistency-2026-10-04/06-prompt-expanded.png) · [접힌 이름 레일](docs/screenshots/composer-consistency-2026-10-04/07-prompt-collapsed.png) · [좁은 화면 재료 레일](docs/screenshots/composer-consistency-2026-10-04/16-prompt-mobile-collapsed.png) |
| Image Create | [Add LoRA 레일](docs/screenshots/composer-consistency-2026-10-04/05-image-rail-final.png) · [LoRA 목록 펼침](docs/screenshots/composer-consistency-2026-10-04/04-image-lora-expanded.png) |
| Image Edit | [같은 배경·제목·경계](docs/screenshots/composer-consistency-2026-10-04/15-image-edit-final.png) |
| Video | [기본 폭과 하단 프로젝트 저장](docs/screenshots/composer-consistency-2026-10-04/10-video-default-width.png) |
| Music | [구획 제목](docs/screenshots/composer-consistency-2026-10-04/11-music-final.png) · [Setup / Listen 접힘](docs/screenshots/composer-consistency-2026-10-04/12-music-collapsed.png) |
| Radio | [구획 제목](docs/screenshots/composer-consistency-2026-10-04/13-radio-final.png) · [Setup / Listen 접힘](docs/screenshots/composer-consistency-2026-10-04/14-radio-collapsed.png) |

관련 UI 20개 테스트 파일에서 **480개 모두 통과**, 실패·건너뜀 0개다. 검사에는 초안·포커스·미디어 DOM 유지, 모바일 재료 왕복, 폭 상한과 LoRA 마지막 제거를 포함한다. 변경 JavaScript의 구문 검사와 대상 파일 diff 검사도 통과했다.

과도기 렌더링이나 재로딩 중 캡처는 위 표의 최종 증거에서 제외했다. 기존 미디어와 mock API로 검사했으며 새 GPU 생성·다운로드·모델 해제·서버 재시작·4K 디자인 평가는 실행하지 않았다. 사용자 원래 탭은 조작하지 않았으며 새로고침으로 적용할 수 있다. 최종 디자인 평가는 사용자의 실제 사용으로 이어간다.

## 컴포저 내부 배치와 입력 밀도 재검증 — 2026-10-04

앞선 작업은 구획의 외곽과 공통 경계에 집중했고, 구획 안의 정보 배치와 입력 폭은 충분히 정리하지 못했다. 이 절은 사용자가 다시 지적한 탭 높이, 재료 선택 표시, 과도한 숫자 입력 폭, 숨겨진 출력 옵션, 흩어진 프로젝트 관리와 음악 설정의 불필요한 간격을 수정한 기록이다. 이전 테스트 통과를 디자인 수용으로 판단하지 않는다.

기준 화면은 1080 디스플레이의 브라우저 내부 영역 **1862×946**이다. 상단 도구줄 48px, 패널 제목 40px, 내부 기본 컨트롤 32px, 경계 24px, 접힌 이름 레일 40px, 하단 실행바 68px를 공통 규칙으로 유지했다. 폼을 담은 큰 외곽 카드는 다시 추가하지 않았다.

1. **Prompt — 재료를 고르는 곳과 사용 중인 재료를 구분했다.** 왼쪽은 재료 목록에 집중하고, 오른쪽 초안 옆에는 체크·고정·제거·색상 영향 조작이 가능한 선택 재료 영역을 뒀다. Random과 Combinations는 같은 크기의 프레임 없는 아이콘으로 표시하며, 독립된 안내 문구 줄은 도움말로 옮겼다. 초안 제목과 Draft/Final/AI edit를 한 줄로 묶고, 초안 입력의 기본 높이는 260px로 제한했다. 열린 초안 탭과 닫기 슬롯은 32px 높이로 맞췄다. 선택 재료는 기본 56px, 색상 영향 선택이 있는 항목은 80px로 표시한다. 실제 재료 체크 해제 → Undo와 재료 구획 접기 → 복원에서 초안 655자와 선택 재료 7개를 유지했다.
2. **Image — 작성과 생성 옵션이 서로의 높이를 밀어내지 않는다.** 충분한 설정 폭에서는 Model/Prompt와 Generation/Save & finish를 독립된 두 열로 배치한다. 실제 설정 안쪽 열은 약 496px/355px다. 작성 영역의 Prompt는 196px, Negative는 80px이며, 숫자 입력은 Width/Height 120px, Seed 160px, Steps/CFG 96px를 사용한다. Sampler/Scheduler는 최대 180px 안에서 열에 맞게 줄어든다. Generation 제목과 비율 버튼, 저장 폴더와 보조 버튼을 각각 두 행으로 배치해 좁은 열에서도 잘리지 않는다. 출력 Format과 AI upscale 및 모델·목표 크기는 항상 보이고, 세부 인코딩·VAE·리파이너 설정만 Advanced finishing에 남긴다. Result 본문에는 12px 안쪽 여백을 뒀다. 최종 DOM 검사에서 옵션 열 clientWidth/scrollWidth가 모두 355px이며, 경계 밖으로 나가는 입력·선택란·버튼은 없었다. 기존 프롬프트 1081자, 1024×1536 설정과 주전자 결과를 유지했다.
3. **Video — 프로젝트 관리를 한 구획에 모았다.** 왼쪽 Projects 열에 현재 이름, New project/Save, 저장 상태와 저장 목록을 함께 표시한다. 위쪽은 Create/Arrange와 All settings, 아래쪽은 실행 정보와 Generate만 표시한다. 입력 열의 최소 폭을 460px로 두고, 과거에 저장된 371px도 이 범위로 복원한다. 실제 1080 화면에서 프로젝트 220px, 입력 약 670px를 사용하고 Duration은 120px였다. Projects 접기·복원과 Create/Arrange 왕복에서 기존 종이배 프로젝트, 시작 이미지와 동작 프롬프트 270자를 유지했다. 900px 화면에서는 Projects를 위쪽에 배치하고 수평 넘침이 없다.
4. **Music — 기본 아이디어와 소리 선택을 짧은 입력 묶음으로 정리했다.** Theme는 두 줄 입력, 언어와 Hook은 기본 입력으로 표시한다. Keep은 해당 필드 제목 옆에 모으고 Shuffle은 공통 32px 아이콘으로 표시한다. 스타일과 보컬, 엔진과 길이를 연속된 구획으로 배치하고 중복 엔진 배지를 제거했다. Custom style의 직접 작성란은 독립적으로 펼치며, 기타 음색·악기 설정은 접힌 영역을 유지한다. 실제 화면에서 기존 가사 612자, 언어·보컬 고정과 기존 오디오를 유지했다. Comfy 관리 CSS의 같은 `.cm-check` 이름이 음악 체크박스 줄에 15px 여백을 적용하는 충돌을 발견해 음악 스타일의 범위를 좁혔다. 수정 후 Song length 제목 줄은 약 19px이며 기본 설정과 Advanced settings가 1080 본문 안에 보인다.
5. **Radio — 같은 밀도 규칙을 적용했다.** 제목과 언어를 같은 행에 놓고 Cast/Dialogue/Listen 제목과 버튼을 공통 크기로 맞췄다. 빈 AI 결과 영역이 만드는 줄 간격은 제거했다. 기존 대본 8줄, 배역 3개와 오디오를 유지했다. 900px에서도 본문 수평 넘침이 없었다.

전체 확인 화면에서 하단 실행바는 y=878–946, 높이 68px다. Image Edit의 이미지 선택 화면도 같은 실행바 경계를 유지한다. 좁은 화면 900×800에서는 Prompt, Image Create/Edit, Video, Music, Radio의 진입과 본문 넘침을 추가 확인했다. 검증 탭의 최종 브라우저 경고·오류 수집 결과는 비어 있었다.

관련 UI 테스트 **20개 파일, 461개 통과**, 실패·건너뜀 0개다. 로그는 `.codex-temp/composer-density-tests.log`에 저장했다. 이후 Image 내부 clipping을 수정한 뒤 해당 Create/Edit/source picker/경계 관련 **139개 테스트를 다시 통과**했다. 두 실행은 중복 범위가 있으므로 합산하지 않는다. 변경 JavaScript 구문 검사와 대상 파일 diff 검사도 통과했다. 기존 결과와 mock API로 확인했으며 실제 GPU 생성과 4K 디자인 평가는 이번 검증에 포함하지 않았다.

| 화면 | 최종 실제 기록 |
| --- | --- |
| Prompt | [초안과 사용 중인 재료](docs/screenshots/composer-density-2026-10-04/11-prompt-final.png) |
| Image Create | [작성·생성 옵션과 보이는 출력 설정](docs/screenshots/composer-density-2026-10-04/12-image-final.png) |
| Image Edit | [이미지 선택 진입](docs/screenshots/composer-density-2026-10-04/16-image-edit-1080.png) |
| Video | [프로젝트·입력·결과 구획](docs/screenshots/composer-density-2026-10-04/10-video-final.png) · [900px 배치](docs/screenshots/composer-density-2026-10-04/15-video-900.png) |
| Music | [기본 설정과 가사·감상](docs/screenshots/composer-density-2026-10-04/13-music-final.png) |
| Radio | [아이디어·대본·감상](docs/screenshots/composer-density-2026-10-04/14-radio-final.png) |

사용자 원래 탭은 조작하지 않았다. 임시 검증 탭과 화면 크기 override는 정리하며, 서버 재시작 없이 새로고침으로 변경을 적용할 수 있다. 최종 디자인 수용은 사용자의 실제 화면 확인으로 이어간다.

## Prompt·Image 마무리 수정과 실제 조작 확인 — 2026-10-04

이번 수정은 직전 화면에서 사용자가 지적한 도움말 위치, 떠 있는 초안 도구, 밑줄 탭, 끊긴 내부 경계, 드래그 불가, 출력 옵션 분산과 LoRA 헤더에 한정했다. 앞 절의 Image 출력 옵션 설명은 이 절로 대체한다.

- **Prompt:** 도움말을 Materials 제목 바로 옆으로 옮겼다. 열린 초안과 Draft/Final 탭은 밑줄 없이 둥근 선택 배경으로 표현한다. Advanced editing / Replace subject / Review는 입력 바로 아래 하나의 평면 도구 구획으로 묶었다. 실제 화면에서 도구 묶음은 98px이며, 선택된 Draft의 글자색은 테마 강조색으로 표시된다. 기존 초안 655자와 선택 재료 7개를 유지했다.
- **Image 경계:** Model/Prompt의 세로 경계가 폼 전체 높이를 따라가도록 수정했다. 켠 출력 옵션 상태에서 작성 구획과 폼 높이는 모두 약 933px로 일치했다. LoRA가 접히면 첫 경계가 숨겨진 LoRA를 대상으로 조절해 비활성화되던 연결을 고쳤다. 이 상태에서는 Result 폭을, LoRA가 펼쳐지면 LoRA 폭을 조절한다. 실제 마우스 드래그로 닫힌 LoRA 상태의 Result 760→840px, 열린 LoRA 360→310px를 확인했고, 경계의 빈 부분 더블클릭으로 LoRA 360px를 복원했다. 경계 중앙의 접기 버튼은 접기 동작을 수행하므로 더블클릭 초기화는 버튼 밖에서 확인했다.
- **Image 출력:** Save output에 Format과 해당 PNG compression 또는 JPEG/WebP Quality를 함께 표시한다. 저장 폴더 도움말은 필드 제목 옆에 둔다. AI upscale은 제목·SeedVR2·목표 크기·On/Off를 하나의 헤더로, 켜면 목표 선택과 Advanced upscale settings를 그 아래로 표시한다. Image polish는 별도 이름과 On/Off를 표시하고 켜면 Strength가 같은 구획에 나온다. PNG→JPEG 전환 시 Quality 95가 고급 영역 밖에 나타나는 것을 확인한 뒤 PNG compression 4로 복원했다. 업스케일과 폴리싱 켜기, VAE 고급 영역 열기·닫기를 확인한 뒤 둘 다 Off로 복원했다.
- **LoRA:** 열린 패널 제목 오른쪽에 같은 32px 고급 설정 아이콘과 + 아이콘을 나란히 배치했다. +가 실제 Add LoRAs 선택 창을 열고 Done으로 닫히며, 고급 설정 아이콘의 상태가 왕복하는 것을 확인했다. 접힌 이름 레일의 Add LoRA는 유지한다. 추가 파일 선택이나 생성은 하지 않았다.

1080 디스플레이의 브라우저 내부 영역 **1862×946**에서 꺼진 출력 옵션과 켠 출력 옵션, 열린 LoRA, Prompt를 각각 촬영했다. 켠 출력 옵션은 스크롤 후 관련 설정 전체를 확인했으며 숫자 입력·선택란·버튼의 수평 잘림은 없었다. 좁은 **900×800**에서도 Prompt와 Image의 수평 넘침은 0px이고, 1080 복귀 후 Result 840px와 초안을 유지했다. 기존 이미지 프롬프트 1081자, 1024×1536와 결과를 유지했다. 검증 탭의 브라우저 경고·오류는 없었다.

Prompt·공통 경계 관련 테스트 **51/51**, Image Create/Edit/source picker/경계 관련 **150/150**을 통과했다. 마지막 출력 배치 조정 후 Image UI **55/55**를 다시 통과했다. 실행 범위가 겹치므로 합산하지 않는다. 변경 JavaScript 구문 검사와 대상 diff 검사도 통과했다. 실제 GPU 생성과 4K 디자인 평가는 실행하지 않았다.

| 확인 화면 | 실제 기록 |
| --- | --- |
| Prompt 최종 | [제목 옆 도움말·선택 탭·편집 도구](docs/screenshots/composer-finish-2026-10-04/02-prompt-final.png) |
| Image 기본 | [포맷·압축률·출력 처리 헤더](docs/screenshots/composer-finish-2026-10-04/06-image-final-off.png) |
| Image 출력 처리 켬 | [업스케일 목표와 폴리싱 강도](docs/screenshots/composer-finish-2026-10-04/07-image-final-enabled.png) |
| 열린 LoRA | [같은 헤더의 고급 설정과 추가 아이콘](docs/screenshots/composer-finish-2026-10-04/05-lora-header.png) |
| 좁은 화면 | [Prompt](docs/screenshots/composer-finish-2026-10-04/08-prompt-900.png) · [Image](docs/screenshots/composer-finish-2026-10-04/09-image-900.png) |

최종 증거는 로딩이 끝난 화면이며 중간 캡처는 제외했다. 원래 사용자 탭은 조작하지 않았고 테스트 중 바꾼 생성 옵션과 패널 폭은 복원했다. 임시 검증 탭과 화면 크기 override는 정리한다. 새로고침으로 적용할 수 있으며 최종 디자인 수용은 사용자가 실제로 확인한다.

## Music·Radio 접기 버튼 돌출 수정 — 2026-10-04

Music/Radio 일반 아이콘을 32px로 맞춘 규칙이 전용 접기 버튼과 이름 레일까지 덮고 있었다. 실제 1862×946 화면에서 24px 경계의 접기 버튼은 폭 32px로 오른쪽 9px가 돌출했고, 접힌 40px 이름 레일의 클릭 영역 높이는 32px에 그쳤다. 일반 아이콘 크기 규칙에서 두 전용 컨트롤을 제외하고 접기 버튼의 키보드 포커스 테두리를 안쪽에 표시하도록 수정했다.

수정 후 두 화면 모두 접기 버튼은 경계 내부 폭 22px, 높이 36px이며 돌출은 0개다. 접힌 Setup/Listen 레일은 폭 40px, 전체 높이 822px로 부모 영역을 채운다. 양쪽 접기·펼치기, Music 마우스 드래그 420→444→420px, Radio 키보드 폭 조절·복원과 안쪽 포커스 표시를 실제 브라우저에서 확인했다. Music 가사 612자, Radio 대본 8줄·배역 3개와 양쪽 기존 오디오·모든 입력값은 유지했다. 원래 펼친 상태와 420/330px 폭으로 복원했다. 900px Music에서는 수평 넘침 0px이며 좁은 화면의 기존 세로 배치를 유지한다.

Video 레일은 일반 아이콘 클래스가 없어 이 크기 규칙에 매칭되지 않는 것을 소스에서 확인했다. 임의로 다른 화면을 수정하지 않았다. 공통 경계·아이콘·Music·Radio 관련 124개 테스트가 모두 통과했고 브라우저 경고·오류는 없었다. 생성·서버 재시작·다운로드는 실행하지 않았다. 기존 기능 테스트는 CSS를 적용하지 않으므로 이번 크기 수정의 확인 근거는 실제 브라우저 실측과 아래 화면이다.

| 화면 | 실제 기록 |
| --- | --- |
| Music 수정 전 | [버튼 돌출](docs/screenshots/composer-divider-2026-10-04/01-music-before.png) |
| Music 수정 후 | [펼친 상태](docs/screenshots/composer-divider-2026-10-04/07-music-final.png) · [접힌 이름 레일](docs/screenshots/composer-divider-2026-10-04/06-music-collapsed-final.png) |
| Radio 수정 후 | [펼친 상태](docs/screenshots/composer-divider-2026-10-04/05-radio-final.png) · [접힌 이름 레일](docs/screenshots/composer-divider-2026-10-04/04-radio-collapsed-final.png) |

## Video 크기·길이와 실제 경계 조절 수정 — 2026-10-04

영상 경계의 문제는 포인터 이벤트가 아니라 CSS 변수의 범위였다. `--cv-projects-track` / `--cv-input-track`가 부모에서 먼저 계산되어, 자식 `.cv-editing-grid`에 드래그로 기록한 너비를 읽지 못했다. 수정 전 열린 브라우저에서 실제 입력 열은 약 670px인 반면 grid의 inline 너비는 460px였다. 두 track과 접힌 track의 선언을 너비를 받는 grid로 옮겼다. 저장 키와 기존 너비 데이터는 유지한다.

Size & duration은 제목 오른쪽의 떨어진 아이콘을 제거하고, 명시적인 Orientation 가로/세로 선택과 Width/Height, Duration/FPS 두 행으로 구성했다. 기본 숫자 설정은 접힌 영역 밖에 표시하며 입력 폭은 최대 120px다. 직접 너비·높이를 바꿔도 방향 선택 상태가 갱신되고, 정사각형이면 두 방향 모두 선택되지 않는다. 길이·FPS에 따른 모델 프레임 정렬과 기존 고급 설정은 유지한다.

실제 1862×946 브라우저에서 다음을 확인했다.

- 입력 마우스 드래그: 460→560→700px. 표시되는 열 너비와 splitter 값이 함께 변경된다.
- 프로젝트 마우스 드래그: 220→264px, 키보드로 248px. Arrange에서도 248→220px로 움직이며 Create 복귀 후 너비가 유지된다.
- 양쪽 접기: 두 열은 40px 이름 레일로 바뀌며 splitter는 비활성·기본 커서다. 다시 펼치면 248/560px가 복원된다.
- 다른 화면의 활성 경계도 실제 키보드 조절 후 복원했다. Prompt 587→603→587px, Image의 두 Result 경계 840→824→840px, Music/Radio Setup 420→436→420px 및 Listen 330→314→330px. 이 값에 맞춰 화면 경계의 x좌표도 16px 움직인다. Image Edit은 원본 미선택 상태이므로 조절 경계가 숨겨지고 비활성인 것만 확인했다.
- 영상의 기존 모든 필드 값과 체크 상태, 종이배 시작 이미지, 프로젝트, 기존 미디어의 정지 상태·재생 위치를 유지했다. 검증용 너비는 Projects 220px, Input 460px로 복원했으며 새로고침 후에도 유지된다.
- 900×800에서는 본문 수평 넘침이 0px이고 조절 경계는 숨김·비활성이다. 기본 크기·길이 입력은 각각 120px이며 내부 스크롤로 접근한다. 1080 복귀 후 입력값은 동일하다. 브라우저 경고·오류는 없었다.

Video UI·경계·CSS 범위 관련 **114/114 테스트 통과**. CSS 테스트는 JSDOM이 실제 pixel layout을 하지 않는 한계를 명시하며, CSS 선언 범위의 회귀를 검사한다. 실제 너비 동작은 위 브라우저 실측으로 확인했다. 변경 JavaScript 구문 검사와 대상 diff 검사도 통과했다. 로그는 `.codex-temp/video-divider-timing-tests.log`다. GPU 생성, 다운로드, 서버 재시작은 실행하지 않았다.

최종 기록: [1080 영상 구성](docs/screenshots/composer-video-finish-2026-10-04/01-video-1080.png) · [900px 배치](docs/screenshots/composer-video-finish-2026-10-04/02-video-900.png). 1080 기록은 Input을 700px로 펼쳐 구성과 결과를 함께 확인한 화면이며, 저장된 검증 시작 너비 460px는 이후 복원했다. 원래 사용자 탭은 조작하지 않고 임시 탭·화면 크기 override를 정리한다.

별도 발견 사항: Image Edit에서 Canvas만 접거나 Image Create에서 Settings·LoRA를 모두 접은 상태는 남은 고정 폭 구획이 전체 공간을 채우지 않는 기존 배치가 있다. 정상 상태의 Video 드래그 불가와는 원인이 다르며 이번 수정에서 배치를 변경하지 않았다.

## 영역 색상과 접기 레일 — 2026-10-04 (이후 사용자 요청으로 색상 복원)

**현재 적용 상태:** 아래 색상 시안은 사용자 요청으로 철회했다. `workspace-surfaces.css`와 해당 로딩을 제거해 기존 Light/Dark 테마로 복원했다. 영역 구조, 접기·크기 조절, 아이콘, 실행바는 유지한다. Light는 밝은 계열, Dark는 어두운 계열의 바탕을 유지하고 이후 구획 색상도 선택한 테마의 밝기 범위 안에서 조정한다. 다른 카테고리의 큰 외곽 패널을 영역 구조로 정리하기 전에 역할색을 일괄 적용하지 않는다.

복원 후 실제 Dark 화면에서 Prompt의 재료·작성·경계·실행바는 모두 기존 `rgb(25,27,29)`로 돌아왔다. 복원 전후 영역 위치·크기는 동일하고 초안 655자와 선택 재료 7개를 유지했다. Components 목록과 Inspector도 기존 surface로 복원됐다. 테마·영역 관련 기존 테스트 21/21 통과. [복원 Prompt](docs/screenshots/color-restore-2026-10-04/01-prompt-restored.png) · [복원 Components](docs/screenshots/color-restore-2026-10-04/02-components-restored.png).

수정 전 Prompt는 도구줄·재료·작성·선택 재료·접기 레일·실행바가 모두 같은 `#191b1d` 배경이었다. 첫 녹회색 시안은 사용자가 녹색 편중을 지적해 제외했다. 최종 색상은 넓은 면의 역할을 구분하는 중성색, 청회색, 따뜻한 회색으로 구성한다. 기존 선택·실행 및 성공/오류 상태 색은 유지한다.

`src/workspace-surfaces.css`에 색상 역할을 모으고 마지막에 로드한다. 재료/설정/프로젝트/라이브러리 탐색은 청회색, 작성·상세는 따뜻한 회색, 결과는 짙은 중성색, 제목줄·실행바는 공통 중성색이다. 24px 조절 경계와 40px 접힌 레일은 같은 청회색이고, 포인터/키보드 활성 상태는 조금 밝아진다. 레일 글자·손잡이 대비는 실제 브라우저 색상으로 계산해 Dark 6.02:1, Light 5.43:1이다. 테마의 기본 surface/background/ink에서 색을 파생하므로 Light/Dark/System 동작을 유지한다.

1080 디스플레이에 해당하는 실제 1862×946 브라우저에서 Prompt/Image/Video/Music/Radio, 자산 Models, Comfy Model Hub, Civitai Curate를 확인했다. Prompt 접기 후 이름 레일 40px, 다시 펼친 뒤 키보드 조절 587→603→587px, 본문 가로 넘침 0px을 확인했다. 초안과 선택 재료의 모든 필드·체크 상태는 검증 전후 동일하다. 자산 탐색 접기 36px와 복원, 펼친 LoRA의 배경 상속도 확인했다. Image Edit은 원본 미선택 진입 화면을 확인했으며 활성 캔버스는 이번에 열지 않았다. 이미지/영상 픽셀, Comfy iframe/canvas, 콘솔 transcript는 재색상하지 않는다.

Light 테마에서 Prompt를 확인하고 원래 Dark 설정으로 복원했다. 브라우저 warning/error는 없었다. 테마·경계 관련 21/21 기존 테스트 통과. 레이아웃 크기·설정·생성 기능은 이번 색상 수정 범위에 포함하지 않았다. 사용자 탭은 조작하지 않고 검증용 임시 탭과 화면 크기 override를 정리했다.

실제 화면: [수정 전](docs/screenshots/region-colors-2026-10-04/01-prompt-before.png) · [최종 Prompt](docs/screenshots/region-colors-2026-10-04/02-prompt-after.png) · [접힌 레일](docs/screenshots/region-colors-2026-10-04/03-prompt-collapsed.png) · [Image](docs/screenshots/region-colors-2026-10-04/04-image-after.png) · [Video](docs/screenshots/region-colors-2026-10-04/05-video-after.png) · [Music](docs/screenshots/region-colors-2026-10-04/06-music-after.png) · [Radio](docs/screenshots/region-colors-2026-10-04/07-radio-after.png) · [Light](docs/screenshots/region-colors-2026-10-04/11-prompt-light.png).

## 승인한 Studio 디자인을 실제 앱에 적용 — 2026-10-06

별도 디자인 실험 화면에서 다듬은 Image·Video 컴포저, Models·Images 자산 화면을 실제 `4173` 앱에 적용했다. 공통 탐색·작업 탭·실행바에는 짙은 중성색 표면과 선택 그라데이션을 적용하고, AI·LoRA·생성 버튼은 역할에 맞는 배경색을 사용한다. 다른 카테고리는 공통 색상과 탐색 스타일을 이어받으며 이번에 해당 페이지의 전체 구성을 다시 설계하지는 않았다.

레이아웃과 제목은 제품 렌더러에서 직접 만든다. 실험용 샘플 데이터·도구줄·DOM 변경 감시 어댑터를 제품에 넣지 않았다. 기존 모델 목록, 자산 검색·폴더 트리·상세정보, 작업 저장, AI 요청, LoRA 선택과 생성 요청 경로를 그대로 연결한다. 새 문구는 영어·한국어로 제공하고 사용자 언어·테마를 강제로 바꾸지 않는다. 라이트 테마의 보조 표면·경계 토큰도 따로 정의했다.

실제 브라우저 확인:

- 등록된 모델 **597개**, 이미지 **41,639개**가 실제 목록에 표시됐다. 모델 검색, C/D 드라이브 폴더 트리, 이미지 검색과 실제 파일 상세정보·메타데이터가 열렸다. 검사에 사용한 검색어와 탐색 모드는 복원했다.
- Image의 기존 Krea2 작업은 현재 내장 ComfyUI에서 준비됨 상태와 실제 설치 파일 목록을 표시했다. 1920×1080과 3840×2160 모두 작업 영역 최대 1560px, 결과 열 400px, 기본 프롬프트 110px이며 본문 가로 넘침은 없다.
- Video의 기존 저장 작업과 실제 시작 이미지·결과 영상을 유지했다. 두 해상도 모두 작업 영역 1560px, 입력 영역 1092px, 재료 열 460px·작성 열 605px, 프롬프트 130px다. 기존 세로 영상은 원본 512×768 비율로 표시된다. 키보드 입력 폭 조절 1092→1076→1092px와 접기·펼치기 후 모든 폼 값이 동일했다.
- 실제 영상 복원 과정에서 숨겨진 영역 또는 클립 보관함의 열을 먼저 측정해 입력 폭이 460px로 굳는 문제를 발견했다. 화면의 표시 상태를 먼저 적용하고 보이는 입력 영역만 측정하게 수정했다. 새 Studio 폭 설정은 별도 키에 저장하고 이전 구성의 폭 설정은 읽지 않는다. 지연된 작업 복원 회귀검사와 실제 브라우저 재검증을 통과했다.
- 자산 목록은 4K에서 최대 2400px로 제한된다. 라이트 화면과 한국어 제목·입력 문구를 확인한 뒤 원래 영문·다크 설정으로 복원했다. 브라우저 warning/error는 없다.

검증: Image 관련 105개, Models/Gallery 관련 219개, Video UI/배치 183개, 공통 테마·탐색·번역 14개 검사가 통과했다. 마지막 영상 초기 복원 수정은 관련 회귀검사 4개로 추가 확인했다. 변경한 UI JavaScript 구문과 새 CSS 5개 파싱도 통과했다. 이번에는 새 GPU 생성을 실행하지 않았다.

실제 1080 화면 기록은 `.development/runs/studio-application-2026-10-06/`에 보관한다. 대표 기록: [Image 실제 화면](.development/runs/studio-application-2026-10-06/image-live-1080.jpg) · [Models 실제 목록](.development/runs/studio-application-2026-10-06/models-live-1080.jpg). 최종 디자인 평가는 이 실제 앱에서 사용자가 이어서 확인한다.

## 실제 자산 패널과 스크롤·연결 안내 수정 — 2026-10-07

사용자가 발견한 좁은 탐색 패널, 상세 탭·예제 목록, 관련 자산 스크롤, 이미지 컴포저 오프라인 안내 문제를 수정했다. 모델 탐색 폭이 184px일 때 Classification/Folders는 패널 안에서 줄바꿈되고, Library tools의 별도 배경·구분선이 접기 레일 앞에서 끊기는 표현을 제거했다. Details 탭은 34px 높이와 좌우 여백을 갖고, 모델 미리보기의 중복 예제 문구는 제거했다.

상세 패널은 헤더와 스크롤 본문을 분리했다. 데스크톱에서 헤더는 카드 전체 폭으로 이어지고, 미리보기·상세·관련 자산 본문만 스크롤한다. 본문 배경은 투명해서 숨겨진 스크롤바 자리가 별도 띠로 보이지 않는다. 바깥 카드는 `overflow:clip`을 사용한다. `overflow:hidden` 상태에서 작은 창으로 전환했다 돌아온 뒤 키보드 포커스가 바깥 카드를 28px 스크롤해 헤더를 잘라버리는 문제도 실제 화면에서 재현하고 해결했다. 999px 이하에서는 기존 세로 배치의 전체 스크롤을 유지한다.

같은 자산의 메타데이터·관련 목록을 갱신할 때 기존 본문, 썸네일과 미디어 DOM을 유지한다. 다른 자산은 새 위치에서 시작한다. 이미지 오류 대체 표시, 영상 재생 상태, 펼친 메타데이터 항목과 이미지 전환 애니메이션의 상태도 유지한다. 실제 스크롤 본문에는 키보드 포커스와 접근성 이름을 적용했다. 공통 스크롤바는 사용 중인 영역의 마우스·포커스·스크롤 상태에서만 보이고, 숨길 때 폭을 바꾸지 않는다.

이미지 컴포저의 연결 재확인에서 오류를 먼저 지웠다가 다시 넣던 동작을 제거했다. ComfyUI가 꺼진 상태의 안내는 왼쪽 상태 설명에 한 번 표시하고, Generate 아래의 별도 빨간 줄은 제거했다. 실제 작업 오류와 재연결 관련 경고는 유지한다.

실제 브라우저 검증:

- 사용자 스크린샷과 같은 1790×946 크기에서 모델·이미지 상세를 확인했다. 모델 헤더 높이 55px, 이미지 헤더 48px이며, 각 헤더의 너비가 본문 너비와 일치한다. 바깥 패널 스크롤은 0px다.
- 모델 미리보기는 72px 아래로 내려 예제 썸네일을 볼 수 있다. 관련 이미지 본문은 946px 내린 뒤 Details 탭을 변경해도 위치를 유지한다. 예제 제목은 한 개다.
- 이미지 상세의 네 모델 카드는 각각 107px 높이, 외부 여백 0px, 간격 10px로 표시된다. 1790×720의 짧은 창에서 관련 모델 본문 180px, 상세 본문 439px 스크롤을 확인했다. 옆 상세 패널을 접어도 관련 모델 위치가 유지된다.
- 포인터와 포커스를 옮긴 뒤 본문의 스크롤바 색이 투명으로 돌아오는 것을 확인했다. PageDown은 실제 Details 본문을 378px 내린다. 900×800에서 전체 상세 스크롤과 가로 넘침 0px을 확인했고, 1790×946 복귀와 PageDown/Home 후에도 헤더의 시작 위치 212px와 전체 높이가 유지된다.
- 실제 ComfyUI 오프라인 상태에서 여러 연결 재확인 주기가 지나도 동일한 안내와 버튼 배치를 유지한다. 브라우저 경고·오류는 없었다. GPU 생성이나 엔진 시작·종료는 실행하지 않았다.

검증: 자산 상세 갱신·모델·이미지·전환·영역 관련 189개, 이미지 UI·실행바·반응형 91개 검사가 통과했다. 이미지의 마지막 추가 회귀는 관련 세 경우로 다시 확인했다. 자산 배치 관련 57개와 독립 검토의 최종 전환·갱신·포커스 36개도 통과했으며, 이 수치는 서로 겹치는 검사 집합이다. 변경한 네 Studio CSS 파싱 경고는 0개다.

기록: [모델 예제·상세 탭](.development/runs/studio-ui-fixes-2026-10-07/model-preview-examples.jpg) · [이미지 상세 패널·모델 간격](.development/runs/studio-ui-fixes-2026-10-07/image-detail-panels.jpg) · [오프라인 안내](.development/runs/studio-ui-fixes-2026-10-07/image-offline-status.jpg).

추가 피드백의 접힌 Related assets 이름 정렬도 수정했다. 펼친 헤더의 18px 좌우 여백이 접힌 요약에도 적용되어 글자가 오른쪽으로 치우친 것이 원인이었다. 접힌 상태의 여백을 제거하고 Preview·Details·Related의 내부 너비를 실제 레일 안쪽 너비에 맞췄다. 1790×946에서 Preview와 Related 레일은 모두 28px이며 아이콘·이름의 중심 오차는 0px, 이름 시작 높이는 261px로 일치한다. 900×800에서는 두 접기 레일 모두 높이 40px의 가로 배치를 유지하며 가로 넘침은 없다. [접힌 레일 비교](.development/runs/studio-ui-fixes-2026-10-07/collapsed-rails.jpg).

## 모델 상세정보 접기 버튼 시범 적용 — 2026-10-07

사용자 요청에 따라 모델 상세정보 한 화면에만 적용했다. 펼친 Preview·Details의 접기 버튼을 각각 제목줄 오른쪽으로 옮겼다. 버튼은 배경 없는 26px 영역과 14px 아이콘이며, Related assets의 기존 제목줄 화살표도 같은 크기로 맞췄다. 접힌 28px 이름 레일은 유지하고 상단 복원 버튼은 추가하지 않았다. 패널 사이의 떠 있는 접기 버튼을 없애고, 12px 간격 전체를 너비 조절 영역으로 사용한다. 평소에는 조절선이 없으며 마우스·키보드 포커스·드래그 시에만 얇게 나타난다.

실제 1790×946 화면에서 Preview를 드래그해 569→609px, 방향키로 593px를 확인했다. Related assets는 방향키로 385→401px를 확인했고, 두 경계의 더블클릭으로 처음 너비를 복원했다. Details 본문을 574px 내린 뒤 제목줄 버튼으로 접고 기존 띠로 펼쳐 같은 위치로 복귀했다. Preview·Details를 접을 때 포커스가 보이는 복원 띠로 옮겨진다. 메타데이터 갱신 후에도 조절 경계의 접근성 역할을 유지한다.

900×800에서는 경계를 숨기는 세로 배치와 높이 40px 접힌 제목줄을 유지했다. 3780×2024에서는 상세 영역 너비 2352px, 버튼 26px, 접힌 레일 28px이며 가로 넘침은 0px다. 모델 영역·상세 갱신·미디어 전환·실제 모델 동작 관련 82개 테스트가 통과했고, 독립 검토의 25개 검사도 통과했다. 두 집합은 중복된다. 갤러리·다른 컴포저·모델 탐색 트리는 이번 시범 적용에 포함하지 않았다.

기록: [펼친 상태](.development/runs/model-header-controls-2026-10-07/01-expanded.png) · [기존 띠를 유지한 접힌 상태](.development/runs/model-header-controls-2026-10-07/02-related-collapsed.png) · [검사 결과](.development/runs/model-header-controls-2026-10-07/tests.log).

## 접기 버튼 공통 적용 — 2026-10-07

모델 상세 시범 화면을 확인한 사용자의 승인에 따라 기존 접기 패널들로 확장했다. 자산 탐색·모든 자산 상세·컴포넌트 파일 정보, Tasks/Activity의 카테고리, Prompt·Image 생성/편집·Video·Music·Radio, ComfyUI·Civitai 관리 화면에 같은 방식을 적용했다. 펼친 패널의 헤더는 26px 버튼과 14px SVG 화살표를 사용하며, 경계의 떠 있는 접기 버튼은 없앴다. 기존 조절 경계는 투명한 12px 간격으로 유지하고 포인터·키보드 포커스·드래그 때만 1px 선이 나타난다. 접힌 이름 띠와 각 화면의 저장된 너비는 유지한다.

공통 버튼·조절 핸들 스타일은 `src/panel-controls.css`에서 관리한다. 기존 hover 배경이 조절 영역을 색으로 채우지 않게 했으며, 각 화면의 좁은 배치에서는 숨긴 핸들이 공통 display 규칙으로 되살아나지 않도록 정리했다. 설정처럼 접기 기능이 없는 곳에는 새 기능을 추가하지 않았다. Studio Image의 Materials/Direction 열 구조도 그대로 두고 Preview에만 접기 버튼을 제공한다.

Models의 주기적 목록 갱신은 탐색 본문만 교체하도록 조정해 새 헤더 버튼과 조절 경계를 연결된 상태로 유지한다. Gallery/Prompt의 탐색 포커스 복원은 보이는 버튼을 선택한다. Comfy Terminal의 기존 닫기 선택자는 유지하면서 중복 접기를 막고, Civitai Updates의 목록 헤더를 다시 그릴 때도 포커스를 복원한다. 마지막 상세 패널 보호, 입력·마스크·미디어 노드, 스크롤 위치와 저장된 폭에 대한 회귀 검사를 유지했다.

실제 1790×946 브라우저에서 자산 상세·모델 탐색·컴포넌트 정보·Tasks, 이미지 Preview, Comfy Launcher/Custom Nodes, Civitai Curate/Updates를 확인했다. 이미지 상세 버튼 26px·아이콘 14px·경계 12px, Related 이름 띠 28px를 확인했다. Details 본문을 190px 내린 뒤 접었다 펼쳐 같은 위치로 복원했고 Preview 방향키 조절 636→652→636px도 확인했다. 이미지 Composer Preview는 400→20→400px로 복원되며 포커스가 이름 띠와 헤더 사이를 이동한다. Comfy Launcher 방향키 조절 480→496→480px, Curate 마우스 드래그 270→294→270px를 확인했다.

900×800 이미지 상세에서는 조절 간격이 사라지고 접힌 Preview는 높이 40px의 가로 띠가 된다. 680×800 Curate도 펼친 조절 간격을 숨기고 접힌 이름 띠는 높이 32px로 표시한다. 3780×2024 자산 상세는 전체 너비 2352px·버튼 26px·경계 12px를 유지한다. 이 검사들에서 수평 넘침은 0px다. 생성 실행이나 실행환경 변경은 검사하지 않았다. Video/Music/Radio/Prompt의 실제 작업 상태는 이번 브라우저 세션에서 열지 않았고 회귀 테스트로 검증했다.

검사 결과: 자산·탐색·갱신 관련 279/279, Comfy/Civitai 관련 121/121, Composer 관련 543/543, Prompt 작성·폭 저장 관련 46/46, 마지막 접기·포커스·미디어 보존 관련 14/14 통과. 집합 간 중복이 있으므로 합산하지 않는다. 공통 스타일 포함 17개 CSS의 파싱 경고는 0개이며 diff whitespace 검사도 통과했다.

기록: [이미지 상세의 펼친 패널](.development/runs/shared-panel-controls-2026-10-07/01-image-detail.png) · [기존 이름 띠를 유지한 상태](.development/runs/shared-panel-controls-2026-10-07/02-image-detail-collapsed.png) · [Civitai 공통 조절 경계](.development/runs/shared-panel-controls-2026-10-07/03-civitai-controls.png).

## 자산 탐색의 조절 영역을 열 사이 여백으로 이동 — 2026-10-07

자산 목록의 왼쪽 트리 카드 안에 있던 12px 조절 레일을 제거하고 두 열 사이의 기존 간격을 조절 영역으로 사용한다. 제목줄의 접기 버튼과 접힌 이름 띠는 유지한다. Models·Images·Videos·Music·Components·Prompts 자산에 적용했고, Activity의 기존 구조는 유지한다. Gallery의 탐색 본문만 갱신할 때도 바깥 조절 영역이 중복되지 않도록 별도로 렌더링한다.

실제 1790×946 브라우저에서 Models 패널의 외부 너비 184px와 오른쪽 목록 시작점 296px는 그대로이며, 내부 너비는 170→182px로 늘었다. 조절 영역은 패널 밖의 20px 간격에 놓인다. 키보드 184→200→184px, 마우스 184→216→184px 조절과 접힌 28px 띠 복원을 확인했다. Images는 카드 280px·내부 278px·외부 간격 20px이며, Components·Prompts는 카드 밖 12px 간격에 조절 영역이 한 개씩 표시된다. 열 전환·검색·접기 후에도 내부 조절 레일은 없다.

3780×2024 Models에서는 조절 간격 26px, 목록 전체 너비 2352px를 유지한다. 740px 창에서는 조절 간격이 사라지고 한 열로 표시되며, 가로 넘침은 없다. 검사 중 변경한 탐색 모드·검색·저장된 너비는 원래 값으로 복원했다.

검증: 공통 탐색의 접기·포커스·폭 저장·외부 조절 8개, Models/Gallery/Components/Prompts 호출부의 갱신·선택·재마운트 회귀 55개 통과. 변경한 CSS 3개의 파싱 경고는 0개이며 diff whitespace 검사도 통과했다.

기록: [모델 폴더 트리](.development/runs/asset-navigation-gap-2026-10-07/01-model-folder-gap.png) · [이미지 폴더 트리](.development/runs/asset-navigation-gap-2026-10-07/02-image-folder-gap.png).

## 스크롤바가 추가로 차지하던 오른쪽 여백 정리 — 2026-10-07

상세정보·자산 탐색과 목록·컴포저·설정·ComfyUI/Civitai의 알려진 스크롤 본문에 공통 보정을 적용했다. 브라우저에서 실제 native scrollbar 폭을 측정해 기존 오른쪽 패딩 안에 포함한다. 왼쪽 패딩을 기준으로 계산하므로 화면 크기에 따라 바뀌는 패딩도 반영하고, 반복 측정으로 오른쪽 여백이 계속 줄어들지 않는다. 입력창·미디어 플레이어·가로 썸네일 스트립과 임베드 화면에는 적용하지 않는다.

패딩 없는 Image 작성 열의 스크롤바는 기존 20px 열 간격 중 10px에 배치해 카드 너비를 유지한다. LoRA 목록도 카드 안의 기존 여백을 활용한다. Video 생성 입력 열은 기존 간격 안에서 스크롤바와 12px 조절 경계가 겹치지 않게 위치를 정리했다. 바깥 배치는 지정된 호출부와 원래 margin 0 조건에서만 허용하며, flush 목록 등에는 임의의 음수 여백을 추가하지 않는다. 스크롤바를 숨겼다 나타낼 때 본문을 교체하지 않으며, 상세 갱신도 계산된 여백·스크롤·포커스·미디어 노드를 유지한다.

Components의 파일 상세 안에 남아 있던 12px 조절 레일은 라이브러리와 상세 카드 사이로 이동했다. 상세의 기본 본문 폭 300px와 접힌 20px 이름 띠를 유지한다. 외부 핸들의 방향키 조절 300→316→300px, 접기 시 간격 12→0px와 상세 띠 20px, 펼치기 시 본문 300px 복원을 실제 화면에서 확인했다.

실제 1790×946 브라우저의 native scrollbar는 10px였다. Models 상세 Preview는 기존 패딩 17/17px에 오른쪽 scrollbar 10px가 더해지던 상태에서 실제 여백 17/17px가 되었다. Details는 20/20px, Related assets는 18/18px다. Details 스크롤 378px와 Related 574px는 Details를 접었다 펼친 후에도 유지했다. Images 탐색은 13/13px, 목록은 16/16px, 상세 Preview·Related는 18/18px, 본문은 20/20px다. Image 작성 열은 스크롤 194px에서도 여백 값을 유지했다.

900×800 이미지 상세의 세로 배치에서는 본문 overflow가 visible로 바뀌며 보정 클래스와 변수도 제거되어 원래 패딩을 사용한다. 조절 경계는 숨겨지고 가로 넘침은 0px다. 3780×2024에서는 상세 전체 너비 2352px와 같은 여백을 유지하며 가로 넘침은 0px다. 검사 중 변경한 검색·상세 접힘·너비·탭을 복원하고 임시 브라우저 크기도 해제했다. Video는 열린 작업이 없어 기본 시작 화면만 확인했으며 실제 생성 입력 화면의 동작은 기존 레이아웃/폭 저장 회귀 검사로 검증했다. 생성 실행과 실행환경 변경은 하지 않았다.

검증: 공통 측정·중첩 예산·숨김/반응형·observer 정리·스크롤/미디어 보존 13개를 포함해 상세 갱신·Components·Composer 경계·Video 레이아웃 관련 72/72 통과. 독립 검토에서도 핵심 결함을 발견하지 않았고 관련 38/38이 통과했다. 집합은 중복되므로 합산하지 않는다. 변경한 CSS 4개 파싱 경고 0개, diff whitespace 검사 통과.

기록: [모델 상세](.development/runs/balanced-scroll-insets-2026-10-07/02-model-balanced.png) · [컴포넌트 상세](.development/runs/balanced-scroll-insets-2026-10-07/03-components-balanced.png) · [이미지 컴포저](.development/runs/balanced-scroll-insets-2026-10-07/04-image-balanced.png) · [이미지 상세](.development/runs/balanced-scroll-insets-2026-10-07/05-image-detail-balanced.png).

## 접힌 이름 띠의 모양과 배경 페이드 통일 — 2026-10-07

접힌 패널은 공통 스타일에서 테두리 없이 8px 모서리와 세로 그라데이션을 사용한다. 위쪽의 테마 표면색이 아래쪽으로 갈수록 투명해져 실제 주변 배경과 연결된다. 접힌 바깥 카드에 남아 있던 배경·테두리·그림자도 접힌 상태에서만 제거한다. 마우스를 올릴 때도 같은 페이드를 유지하고, 내부 펼치기 버튼에는 별도의 사각 배경을 그리지 않는다.

자산 탐색·상세 Preview/Details/Related assets·Components 상세·Composer 이름 띠·ComfyUI/Civitai 공통 패널에 적용했다. 펼친 카드와 열 사이 너비 조절 영역은 변경하지 않는다. 기존 20px/28px 이름 띠, 작은 창의 가로 배치와 포커스 표시를 유지한다.

실제 1790×946 화면에서 Images 상세의 Details/Related assets는 테두리 0px·너비 28px·높이 709px이며 그라데이션 끝점은 완전 투명이다. 펼친 뒤 Details 628.98px, Related 385.02px로 복원됐다. 이미지 탐색의 접힌 띠도 28px, Components 상세·Image Composer 결과·ComfyUI 실행 옵션·Civitai 필터는 20px로 공통 페이드를 사용한다. Composer 결과는 400→20→400px로 복원됐다.

라이트 테마의 이미지 상세도 같은 투명 끝점을 확인했다. 900×800 상세의 가로 띠는 높이 40px, 680×800 Civitai 띠는 32px이고 테두리와 가로 넘침은 없다. 3780×2024 상세는 전체 너비 2352px·접힌 띠 28px를 유지한다. 검사 중 변경한 접힘·검색·테마와 임시 창 크기는 복원했다. 열린 Video 작업은 새로 만들지 않았으며 기존 공통 Composer 구조와 스타일 검토로 적용 범위를 확인했다.

검증: 접기·펼치기·포커스·폭 저장·스크롤/미디어 보존·반응형 회귀 46/46 통과. 독립 검토에서 공통 패널 누락이나 펼친 조절 영역에 대한 영향은 발견하지 못했다. 공통 CSS 파싱 경고 0개.

기록: [다크 테마 이미지 상세](.development/runs/collapsed-rail-fade-2026-10-07/01-image-detail-collapsed.png) · [접힌 자산 탐색](.development/runs/collapsed-rail-fade-2026-10-07/02-library-collapsed.png) · [접힌 Composer 결과](.development/runs/collapsed-rail-fade-2026-10-07/03-composer-collapsed.png) · [라이트 테마 이미지 상세](.development/runs/collapsed-rail-fade-2026-10-07/04-light-detail-collapsed.png).

## 설정에서 모든 패널 너비 기본값 복원 — 2026-10-07

일반 설정의 화면 설정에 Panel sizes / 패널 너비 섹션과 Reset panel sizes / 패널 너비 초기화 버튼을 추가했다. 이 브라우저에서 조절한 자산 탐색·상세·Components·Composer·ComfyUI·Civitai 패널 너비를 한 번에 기본값으로 복원한다. 패널 접힘 상태, 작업 초안, 생성 해상도, 테마·언어·폴더 정렬은 초기화 대상에 포함하지 않는다.

크기 저장 키만 제한적으로 삭제하며, 활성 패널의 캐시와 inline 너비도 공통 reset 구독으로 비운다. 자산 상세의 다른 종류별 캐시도 함께 비운다. 다른 열린 탭에는 저장소 신호로 전달하여 입력이나 미디어 DOM을 다시 만들지 않는다. 진행 중인 너비 조절은 추가 저장 없이 끝내므로 이후 pointerup으로 이전 너비가 되살아나지 않는다. 브라우저 저장 실패 시 이번 실행의 복원과 영구 저장 실패를 구분해 안내한다.

1790×946 실제 브라우저에서 localhost 테스트 탭 두 개를 사용했다. Components 탐색 220→252px, 상세정보 300→332px로 조절한 후 설정 탭의 버튼을 누르자 다른 탭에서 탐색이 즉시 220px로 돌아왔다. 접어 둔 상세정보는 접힌 상태를 유지했고 펼치면 300px가 되었다. 파일 선택과 테마를 유지하며 새로고침 후에도 기본 너비가 유지됐다. 영어·한국어 버튼과 완료 안내, 680×800 창의 가로 넘침 0px를 확인했다. 사용 중인 127.0.0.1 브라우저의 크기 설정과 실행환경은 변경하지 않았다. 임시 탭과 창 크기는 정리했다.

검증: 새 크기 초기화·설정 UI·상세 캐시 회귀 12개를 포함한 관련 검사 111/111 통과. 초안·포커스·스크롤·미디어 보존, 다른 탭 신호, 숨긴 패널의 보류 크기, 조절 중 초기화, 구독 해제, 저장소 실패를 검증했다. 변경한 소스/CSS 5개 파싱 경고 0개.

기록: [패널 너비 초기화 설정](.development/runs/panel-size-reset-2026-10-07/01-settings-reset.png).

## 나머지 자산 화면에 공통 디자인 확장 — 2026-10-07

Assets의 Components·Videos·Music·Prompts에 모델·이미지 라이브러리와 같은 어두운 중립 배경, 탐색 카드, 검색·필터 선반과 제목 체계를 적용했다. 컴포저 페이지와 분리된 studio 페이지 범위를 사용하며, 공통 접힌 띠·외부 너비 조절 공간·스크롤 여백 보정 스타일은 기존처럼 마지막에 적용한다.

Components는 기술 파일을 비교하는 표와 300px 상세정보를 유지한다. 종류와 해시·파일 상태는 역할별 배경 배지로 표현하고 경로·지문은 읽기 영역으로 나눈다. Videos는 2:3 썸네일과 재생 시간·해상도·FPS 정보로 구성하며 상세 플레이어는 원본 비율을 유지한다. Music은 재생 컨트롤 중심의 카드와 가사·생성 설정 상세정보를 제공한다. Prompts는 Draft/Final·작성 형식·태그를 구분하고, 전체 프롬프트와 부정 프롬프트를 카드 안에서 펼쳐 읽을 수 있다. 주요 실행과 보조 도구는 시각적으로 구분했다.

실제 브라우저 1790×946에서 컴포넌트 98개, 종류 필터의 텍스트 인코더 38개, 음악 11개, 영상 목록 1,642개와 검색·상세정보를 확인했다. 컴포넌트의 두 패널을 접으면 너비 28px·테두리 없는 투명 끝점 그라데이션이 유지되며 펼친 뒤 카드와 파일 선택이 복원된다. 영상 상세 플레이어는 object-fit:contain, 높이 약 492px로 원본을 보여준다. 음악 상세에서 기존 생성 설정·가사·워크플로 연결을 확인했다. 프롬프트 자산은 저장 항목이 없어 실제 빈 상태만 브라우저로 확인했고, 항목 읽기·펼침·스크롤 유지·초안 보존은 회귀 테스트로 검증했다.

3780×2024에서 네 라이브러리 모두 가로 넘침 0px이며 최대 너비 2400px로 가운데 정렬된다. 음악 카드 5열과 영상 카드 7열로 확장되며, 파일 상세정보는 고정 읽기 폭을 유지한다. 900×800 및 680×800에서 컴포넌트·프롬프트의 가로 넘침 0px를 확인했다. 한국어 제목·필터와 라이트 테마의 컴포넌트, 음악·프롬프트를 확인했고, 오디오 플레이어는 라이트 테마에서 color-scheme:light를 사용한다. 검증용 localhost 탭의 언어·테마를 영문·다크로 복원했으며 사용자 127.0.0.1의 설정은 변경하지 않았다.

검증: Gallery·Components·Prompts·공통 상세정보·스크롤·번역 검사 211/211 통과. 11개 변경 JS/CSS 파싱 경고 0개. 기존 크기 초기화 구독이 가벼운 테스트 호스트에서 ownerDocument를 직접 참조하던 문제는 안전한 참조로 수정했으며 실제 DOM 동작은 동일하다. 독립 코드 검토에서 페이지 범위 누수나 접힌 띠·스크롤 보정 충돌은 발견하지 못했다.

기록: [컴포넌트 라이브러리](.development/runs/assets-design-extension-2026-10-07/01-components.png) · [음악 라이브러리](.development/runs/assets-design-extension-2026-10-07/02-music.png).

## Prompt·Music·Radio Drama 컴포저 디자인 확장 — 2026-10-07

나머지 세 컴포저에 기존 Image·Video와 같은 어두운 중립 배경, 제목 체계, 역할별 선택 배경을 적용했다. 페이지별 studio 범위를 사용해 자산 화면과 스타일을 분리하며 공통 접기·너비 조절·스크롤 보정은 마지막에 적용한다. 영문을 기본으로 새 제목과 안내 문구의 한국어 번역도 제공한다.

Prompt는 재료 목록·작성 공간·현재 조합을 구분했다. 재료 검색을 한 줄로 넓히고 그룹·즐겨찾기 필터를 다음 줄에 배치했다. 빈 조합 카드는 내용 높이만 차지하며 긴 선택 목록은 기존 스크롤을 유지한다. Draft/Final과 기존 AI 편집·작업 보존 흐름을 유지한다. Music은 아이디어·음악 스타일·생성 설정, 가사 작성, 듣기 영역으로 구성했다. Verse·Chorus·Bridge·Outro 삽입 버튼을 가사 위에 표시하고 AI 도구를 별도 카드로 정리했다. Radio Drama는 이야기·배역, 대사, 듣기 영역을 구분하고 배역에 따라 대사 카드의 작은 배경·측면 표시를 연결했다. 오디오와 생성 기록은 기존 노드를 유지한다.

실제 1790×946 브라우저에서 세 화면을 확인했다. Music과 Radio의 작업 프레임은 최대 1560px이며 듣기 열은 각각 기본 300px·320px다. Prompt 재료는 기본 360px이고 빈 조합 카드는 약 137px다. Radio의 기존 배역 3명·대사 8줄과 57초 오디오를 확인했다. 접기와 방향키 너비 조절 이후에도 입력과 오디오 소스가 유지됐다. 각 열의 10px 기본 여백 안에 실제 10px 스크롤바를 포함해 좌우 여백을 맞췄다.

3780×2024에서 Music·Radio는 1560px 프레임을 유지하고 Prompt 작성 그리드는 최대 1752px로 제한된다. 900×800 및 680×800에서 세 화면의 가로 넘침은 0px다. Music·Radio의 작은 창 접기가 상태만 바꾸던 문제를 수정해 실제 높이 40px의 가로 복원 띠가 나타난다. 접힌 내용의 노드는 보존하고 포커스는 보이는 복원 버튼으로 이동한다. Music의 세로 배치에서 열이 축소되어 오른쪽 빈 공간이 생기던 문제도 정리했다. 한국어·라이트 테마를 확인한 뒤 검증용 localhost의 언어·테마·접힘 상태를 영문·다크·펼침으로 복원했다. 사용자 127.0.0.1 환경은 변경하지 않았다.

검증: Prompt·Music·Radio·공통 작업/접기/실행 UI·패널 너비·스크롤·번역 관련 235/235 통과. 마지막 작은 창 포커스 수정은 추가 접기 회귀 검사와 실제 브라우저로 확인했다. 변경 소스와 CSS 12개 파싱 경고 0개, diff whitespace 검사 통과. 독립 검토에서 발견된 작은 창 접기 문제를 수정했다. 실제 생성 실행은 이번 디자인 검증에 포함하지 않았으며 연결되지 않은 ComfyUI 상태와 기존 오디오 출력만 확인했다.

기록: [프롬프트 컴포저](.development/runs/composer-design-2026-10-07/01-prompt.png) · [음악 컴포저](.development/runs/composer-design-2026-10-07/02-music.png) · [라디오 드라마 컴포저](.development/runs/composer-design-2026-10-07/03-radio.png).

## ComfyUI 관리 화면 디자인 확장 — 2026-10-07

Launcher·Workspace·Model Hub·Updates·Custom Nodes·Console에 같은 어두운 중립 배경과 제목 체계를 적용했다. 런처는 실행 환경·실행 설정·로그를 분리하고, 모델 허브는 목록·배포 출처·필수 파일과 검토 영역을 구분한다. 커스텀 노드는 설치 목록과 상세 정보, 업데이트는 현재 버전과 변경 후보를 나눈다. 워크플로 도구 모음과 콘솔의 세션·출력·명령 입력도 같은 버튼과 상태 배경을 사용한다. 새 문구는 영문을 기본으로 한국어 번역을 제공한다.

실제 1790×946 브라우저에서 내장 ComfyUI 0.39.0의 설치 정보, 기존 실행 로그, 설치된 노드 2개와 모델 묶음 18개를 확인했다. 모델 허브에서는 검색 대상 폴더 34개와 Krea 2의 모델·인코더·VAE 파일 상태를 확인했다. 실행 옵션 480px, 설치 노드 목록 420px, 모델 목록 280px의 기본 너비와 공통 외부 조절 영역을 유지한다. 노드 목록은 방향키로 420→436→420px 조절되며 선택이 보존된다. 설치 편집의 돌아가기 버튼과 본문은 같은 1100px 폭으로 정렬한다. 노드 지원 확인은 다시 누르면 닫힌다.

3780×2024에서는 여섯 화면의 공통 프레임이 최대 1800px로 가운데 정렬되며 가로 넘침은 0px다. 900×800에서도 로드된 여섯 화면의 가로 넘침은 0px다. 680×800에서 런처·노드·모델 허브는 위아래 배치되며 접으면 높이 40px의 복원 띠가 나타나고 보이는 펼치기 버튼으로 포커스가 옮겨진다. 한국어·라이트 테마의 여섯 화면도 확인했다. 검증용 localhost의 언어·테마·접힘을 영문·다크·기존 상태로 복원했으며 사용자 127.0.0.1의 설정은 변경하지 않았다.

검증: 실행 환경·설치 화면·노드·모델 허브·워크플로·콘솔·공통 패널·너비 저장·스크롤·번역 관련 305/305 통과. 변경 JS/CSS 18개 파싱 경고 0개, diff whitespace 검사 통과. 독립 검토에서 스타일 범위 누수나 기존 실행 선택자·접기·스크롤 동작에 대한 주요 문제는 발견하지 못했다. 현재 ComfyUI가 연결되지 않아 브라우저에서는 오프라인 캔버스 상태와 콘솔의 빈 세션을 확인했으며, 캔버스 복원과 명령 흐름은 회귀 검사로 검증했다. 설치·업데이트·다운로드·환경 실행·명령 실행은 하지 않았다.

기록: [런처](.development/runs/comfy-design-2026-10-07/01-launcher.png) · [노드 관리](.development/runs/comfy-design-2026-10-07/02-nodes.png) · [모델 허브](.development/runs/comfy-design-2026-10-07/03-model-hub.png).

## Civitai 네 화면 디자인 확장 — 2026-10-07

Curate·Search·Studio·Updates에 공통 제목 체계, 짙은 중립 배경, 역할별 버튼·상태 배경과 그라데이션 선택 표시를 적용했다. 큐레이션은 피드 라이브러리·필터·세로형 이미지 카드와 프롬프트·생성 설정·사용 모델 상세정보를 나눈다. 검색은 검색 옵션·모델 목록·모델 정보·예제·파일을 구분한다. 게시 준비는 로컬 초안, 이미지별 프롬프트·메타데이터·모델 리소스, 아티클 본문·도구·검토 영역을 정리했다. 업데이트는 출처·타임라인·본문을 구분하고 기존 읽기 집중 모드를 유지한다. 새 제품 문구는 영문을 기본으로 한국어도 제공한다.

실제 1790×946 브라우저에서 저장된 피드의 이미지 24개, 공식 Krea 2 검색 결과 2개와 상세 파일 목록, 기존 이미지 초안과 아티클 초안, 저장된 소식 151개와 본문을 확인했다. 원래 패널 너비와 접힌 20px 띠를 유지한다. 큐레이션 필터와 게시 이미지 정보·아티클 본문도 실제 스크롤 영역의 여백 안에 스크롤바를 포함하도록 보정했다. 아티클 본문과 소식 본문을 946px 스크롤한 뒤 패널을 접었다 펼쳐도 위치가 유지됐다. 게시 초안은 내용을 변경하지 않고 Saved locally 상태를 유지했다.

3780×2024에서는 탐색 프레임 최대 2400px, 검색 상세·게시 준비·업데이트 최대 1800px를 유지하며 가로 넘침은 0px다. 소식 본문은 최대 820px, 아티클 편집 본문은 최대 860px로 제한된다. 900×946 및 680×946에서 네 화면의 가로 넘침은 0px였다. 1100px 이하 검색 상세는 파일을 아래로 배치하며 저장 너비를 바꾸지 않는다. 소식의 작은 화면 읽기는 출처를 숨겨 본문 폭을 확보하고 목록으로 돌아가면 다시 보여준다. 900px 전환 후 FHD로 돌아오면 출처 패널은 기본 224px를 유지한다. 한국어·라이트 테마의 소식 화면도 확인한 뒤 검증용 localhost의 언어·테마를 영문·다크로 복원했다. 사용자 127.0.0.1의 화면 설정·등급 선택은 변경하지 않았다.

검증: 검색·다운로드 확인 UI·큐레이션·게시 초안·리치 에디터·업데이트·공통 접기/스크롤/번역 관련 202/202 통과. 실제로 다운로드·업로드·제출·초안 수정·피드 저장은 실행하지 않았다. 좁은 화면 전환에서 검색 파일 및 소식 출처 너비가 바뀌지 않고 본문·포커스가 유지되는 회귀 검사를 포함한다. 변경 JS/CSS 13개 파싱 경고 0개, diff whitespace 검사 통과. 독립 검토에서 발견한 공통 버튼 스타일 우선순위를 수정했으며 마지막 브라우저 경고·오류 기록은 없었다. 임시 탭과 창 크기는 정리했다.

기록: [큐레이션 상세](.development/runs/civitai-design-2026-10-07/04-curate.png) · [모델 검색 상세](.development/runs/civitai-design-2026-10-07/02-search.png) · [이미지 게시 초안](.development/runs/civitai-design-2026-10-07/03-studio.png) · [업데이트 읽기](.development/runs/civitai-design-2026-10-07/01-updates.png).

## 사이드바·Tasks·Activity·Settings 디자인 확장 — 2026-10-07

왼쪽 사이드바의 작업 공간·유틸리티·Comfy 연결·리소스 아이콘을 같은 46px 높이와 아이콘 중심축으로 맞췄다. 기본·호버 배경은 짙은 중립색 그라데이션, 선택 영역은 테두리 없는 선택 그라데이션을 사용한다. 펼친 연결 상태는 작은 배경 배지로 표시하며 CPU·GPU·RAM·VRAM 경고와 기존 리소스 팝오버 동작을 유지한다.

Tasks·Activity는 공통 제목, 카테고리 카드, 요약·필터, 날짜별 목록과 펼친 상세 정보로 정리했다. 실제 진행·확인 필요·최근 완료 카운트가 기존 필터 버튼으로 동작하며, 원래 조회·부분 갱신·상세 로그·재시도 등 실행 계약을 유지한다. 최대 프레임은 1800px, 카테고리 기본 너비는 220px다. Settings의 General·Civitai·Downloads는 최대 1512px 프레임에 제목·카드·도움말·역할별 버튼을 적용했다. 일반 설정의 화면/서버 열을 균형 있게 배치하고 서버 카드는 내용 높이를 사용한다. API 키·다운로드 설정의 실제 입력과 저장 계약을 유지한다.

1790×946에서 Tasks 62개와 Activity 1,021개 기록 및 실제 상세 정보를 확인했다. Tasks 목록을 532px 스크롤한 뒤 새로고침해도 위치와 상세 펼침이 유지됐다. 카테고리를 접으면 20px 띠가 생기며 포커스는 펼치기 버튼으로 이동한다. 방향키 너비 조절은 220→236→220px로 복원됐고 스크롤도 유지됐다. 상태 필터의 빈 결과와 Sessions 카테고리 전환도 확인했다. 펼친 사이드바의 모든 아이콘 중심은 x=32.5px로 같다.

900×800, 680×800, 3780×2024에서 다섯 화면의 가로 넘침은 0px였다. 작은 Tasks의 접힌 카테고리는 40px 높이의 가로 띠다. 작은 Settings는 바깥 카드 목록이 스크롤하므로 공통 스크롤 여백 보정에 등록하고 패딩을 해당 영역으로 옮겼다. 900px에서는 카드 좌우 18px, 680px 다운로드에서는 카드와 저장 영역 모두 좌우 12px로 같다. 한국어·라이트 테마의 새 제목과 화면을 확인하고 검증용 localhost는 영문·다크·원래 사이드바/카테고리 너비와 펼침 상태로 복원했다. 사용자 127.0.0.1의 설정은 변경하지 않았다.

검증: 작업·활동·설정·서버 제어 UI·사이드바·리소스·공통 접기·스크롤·번역 관련 205/205 통과. 변경 JS/CSS 11개 파싱 경고 0개, diff whitespace 검사 통과. 브라우저 경고·오류 기록은 없었다. 실제 작업 취소·재시도·다운로드·API 키 저장·서버 재시작/중지는 실행하지 않았다. 임시 브라우저 탭과 크기 오버라이드는 정리했다.

기록: [작업 목록](.development/runs/utilities-design-2026-10-07/01-tasks.png) · [활동 상세](.development/runs/utilities-design-2026-10-07/02-activity.png) · [일반 설정](.development/runs/utilities-design-2026-10-07/03-general.png) · [Civitai 연결](.development/runs/utilities-design-2026-10-07/04-connections.png) · [다운로드 설정](.development/runs/utilities-design-2026-10-07/05-downloads.png).

## 공통 제목·영역 번호·패널 간격·탭 안정성 정리 — 2026-10-07

페이지 제목을 큰 제목 다음 작은 카테고리 표기로 통일했다. 공통 크기는 제목 22px, 카테고리 9px이며 680px 이하에서는 20px 제목 아래에 카테고리를 배치한다. Image·Video·Music·Radio Drama의 실제 작업 영역은 01 · MATERIALS / 02 · WRITING / 03 · OUTPUT으로 맞췄고, 숫자 배경 배지 없이 같은 10px 표기를 사용한다. 두 영역으로 구성된 Prompt는 01·02만 표시한다. 번호는 필수 진행 순서가 아니라 화면의 작업 영역을 구분한다. 한국어 표기도 재료·작성·결과로 제공한다.

Curate의 펼친 패널 간격을 기준으로 공통 열 간격을 12px로 맞췄다. 내부 조절 공간과 바깥 여백이 중복되던 곳을 정리하고, 접힌 띠에도 다음 열과 12px 간격을 둔다. 조절선은 전체 간격의 중앙에 표시한다. 기존 저장 너비·기본 너비·접힌 띠의 그라데이션은 유지한다. Music·Radio의 바깥 열도 기존 스크롤 여백 보정에 연결했다. 실제 네이티브 스크롤바 너비를 측정하여 스크롤 조작과 최소 6px 너비 조절 영역을 나누므로 두 동작이 서로 가로채지 않는다.

Image의 자동 조회가 작업 탭을 반복해서 다시 만들고 조회 상태를 작업 잠금으로 처리하던 부분을 수정했다. 공통 작업 탭 갱신은 기존 DOM·포커스·가로 스크롤을 유지하며 변경된 내용만 반영한다. 같은 설정의 백그라운드 조회는 입력 폼을 다시 만들지 않는다. 작업이나 환경을 바꾼 뒤 이전 조회 응답이 새 작업을 덮어쓰지 않도록 조회 식별자를 확인한다. 숨긴 편집 영역의 불필요한 조회도 줄였고 Video 작업 탭에도 공통 갱신을 적용했다.

실제 1790×946 브라우저에서 21개 페이지 제목과 로딩 후 ComfyUI·Civitai 패널을 확인했다. Curate·Studio·자산 상세의 접힌 띠와 다음 열 사이 모두 12px 간격을 유지한다. Music의 실제 스크롤바를 드래그하면 스크롤 0→307→0px, 아이디어 열은 420px 그대로이며, 조절 영역을 드래그하면 열 너비 420→436→420px, 스크롤은 0px 그대로였다. Image의 자동 조회 중 열린 작업 선택·닫기 버튼 포커스·프롬프트·오프라인 안내가 유지됐다.

680×800의 11개 화면과 3780×2024의 8개 화면에서 가로 넘침 0px를 확인했다. 영어·한국어 제목과 영역 번호를 확인한 뒤 검증용 localhost의 언어를 영어로 복원했다. 검사 중 바꾼 너비·접힘·스크롤을 복원했고 사용자 127.0.0.1의 설정은 변경하지 않았다. 현재 ComfyUI가 오프라인이고 Video의 열린 작업이 없어 영상 생성·조립 화면의 세 영역은 UI 회귀 검사로 확인했다. 실제 생성은 실행하지 않았다.

검증: 작업 탭·조회 경합·복구·패널 조절·스크롤·번역의 최종 공통 검사 68/68 통과. 앞선 관련 UI 검사도 모두 통과했으며 중복된 검사 수는 합산하지 않는다. 변경 JS/CSS 19개 파싱 경고 0개. 독립 검토에서 발견한 탭 순서 변경 시 포커스 손실과 네이티브 스크롤바/조절 영역 충돌을 수정한 뒤 다시 검증했다. 마지막 브라우저 경고·오류 기록은 없었다.

기록: [모델 라이브러리](.development/runs/consistency-fixes-2026-10-07/01-models.png) · [게시 준비의 접힌 패널](.development/runs/consistency-fixes-2026-10-07/02-studio-collapsed.png) · [이미지 컴포저](.development/runs/consistency-fixes-2026-10-07/03-image.png) · [음악 컴포저](.development/runs/consistency-fixes-2026-10-07/04-music.png).

## 프레임·카드 번호·내부 도구·양쪽 테마 일관성 보완 — 2026-10-07

모델 제목의 중복 안쪽 패딩을 제거하고 자산·컴포저·ComfyUI·Civitai·Tasks·Activity·Settings의 바깥 프레임을 같은 기준으로 맞췄다. FHD에서는 사용 가능한 폭에 좌우 24px만 두며, 큰 화면에서는 최대 1800px 프레임을 가운데 정렬한다. 제목은 동일한 58px 헤더 안에 22px로 표시하고 680px 이하에서는 좌우 12px·제목 20px를 사용한다. 실제 1790×946의 25개 경로에서 큰 제목의 시작점 x=92px와 크기를 확인했다. 680×800 및 3780×2024의 대표 9개 경로에서도 제목 시작점이 각각 x=12px·1048px로 같고 가로 넘침은 0px였다.

영역 번호는 모든 컴포저의 첫 작업 카드 내부 16px 지점에 배치한다. Prompt는 실제 두 작업 영역에 01·02를 표시하며 작성 제목·Draft/Final·AI 도구를 작성 카드 안으로 옮겼다. Image·Video·Music·Radio는 재료·작성·출력의 세 영역으로 구성한다. 기존 입력·탭·ARIA 연결·저장 너비를 보존했다. 독립 검토 중 발견한 Music 접힘 트랙의 우선순위 회귀를 수정했으며 실제 브라우저에서 양쪽 접힘 너비가 20px이고 펼쳤을 때 원래 설정·가사·듣기 영역이 돌아오는 것을 확인했다.

Draft/Final·Classification/Folders 등 모드 선택은 중복 테두리를 없애고 얕은 바탕과 선택된 항목의 채움으로 표현한다. AI edit도 별도 채움 버튼을 사용한다. 실제 라이트 테마에서 Prompt 모드 컨테이너와 AI edit의 테두리가 0px임을 확인했다. 페이지 내부와 body에 붙는 팝업 모두 공통 표면·제목·입력·버튼을 사용하며 각 도구의 폭·스크롤·미디어 배치는 유지한다. Prompt AI 설정·이미지 분석·저장 작업·모델 폴더 관리·자산 삭제 팝업을 열어 확인했다. 삭제 팝업은 공통 중립 버튼이 기존 경고색을 덮지 않도록 보완했고 영구 삭제는 별도의 진한 빨강 채움을 유지한다. 삭제 실행은 하지 않았다.

Node Manager의 Git repository·Local folder는 빈 공간을 채우던 큰 박스 대신 내용 높이의 1100px 이하 설치 카드로 정리했다. 입력·고급 옵션·설치 대상·검토 동작을 같은 구조로 배치하고 좁은 창에서는 세로로 쌓는다. Registry의 빈 안내 중복도 제거했다. 실제 1000px·680px에서 세 설치 모드의 가로 넘침은 0px였다. Launcher의 설치 상세·등록·고급 옵션과 Model Hub의 내부 접기 영역에도 동일한 간격과 표면을 적용했다. 한국어 실행 로그 시간은 고정 66px 대신 내용 너비와 줄바꿈 금지를 사용한다. 실제 `15시 56분 34초`가 약 75.3px 한 줄로 표시됐다.

Curate는 Feed와 Collection 모두 Library·Filters 두 헤더를 같은 위치·너비에 유지한다. Collection에서 적용되지 않는 Filters는 설명을 가진 비활성 상태로 표시한다. 실제 피드와 저장된 컬렉션을 오가며 93.5px씩 동일한 헤더 폭을 확인했다. body에 별도로 붙는 creator feed 팝업도 중립 스킨을 적용했다. 모델 상세의 관련 로컬 갤러리는 파일명 캡션을 제거해 썸네일만 보여주며 버튼의 접근성 이름과 마우스 도움말은 유지한다. 실제 관련 카드 24개의 보이는 텍스트가 비어 있고 파일명은 버튼의 aria-label/title에 남아 있는 것을 확인했다.

검증: Composer 관련 UI 450/450, ComfyUI 관련 326/326, Curate·모델 상세 관련 109/109, 최종 공통 패널·스크롤·언어 검사 53/53 통과. 검사 묶음의 중복 수는 합산하지 않는다. 변경 CSS/JS 110개 구문 파싱 오류·경고 0개와 diff 공백 검사 통과. 다크·라이트·한국어 화면을 확인했다. ComfyUI는 오프라인이고 Video에 열린 작업이 없어서 Video 생성·조립의 카드 배치는 DOM 및 실제 CSS 계층 회귀 검사로 확인했다. 실제 생성·설치·업데이트·삭제·초안 수정은 실행하지 않았다. 검증은 별도 localhost 탭에서 진행했고 사용자 127.0.0.1의 언어·테마·너비는 변경하지 않았다.

기록: [Prompt 라이트](.development/runs/layout-details-2026-10-07/01-prompt-light.png) · [로컬 노드 설치](.development/runs/layout-details-2026-10-07/02-node-local-light.png) · [한글 실행 로그](.development/runs/layout-details-2026-10-07/03-launcher-ko.png) · [Image 다크](.development/runs/layout-details-2026-10-07/04-image-dark.png) · [제목 위치 측정](.development/runs/layout-details-2026-10-07/page-geometry.json).

## 라이트 팔레트와 전체 선택 그룹 정리 — 2026-10-07

기존 라이트의 연한 초록 배경·초록 기운이 있는 글자·구분선과 옅은 파랑 선택 배경을 함께 정리했다. 기본 배경은 #f5f5f7, 카드는 흰색, 입력과 일반 버튼은 중립적인 흰색·회색으로 맞췄다. 일반 선택은 회색 그라데이션을 사용하고, AI 도구의 옅은 보라·실행/검토의 따뜻한 금색·준비/저장의 초록·경고/오류 색은 각 역할에 유지한다. 브라우저 테마색과 설정의 라이트 미리보기도 같은 팔레트로 맞췄다. 승인된 다크 배경과 선택 팔레트는 유지한다.

Classification/Folders와 Draft/Final 두 곳에 한정하지 않고 Models/Gallery 보기 모드·상세 탭, Prompt 재료 종류·Text/Units·AI 편집 선택, Image 크기 프리셋·모델 파일·Remix Keep/Change·편집 방식, Video 작업 모드, 공통 LoRA Assets/Files 탭까지 조사했다. Node Manager의 작업/설치 출처, Launcher 등록 환경, Model Hub/Workspace의 선택 카드, Console 저장 명령, Curate Library/Filters와 보기 모드, Publishing Images/Articles 및 내부 리소스 팝업을 공통 선택 표면에 연결했다. 그룹 바깥의 중복 테두리·그림자는 제거하고 비선택과 선택의 채움을 구분한다. 선택된 버튼은 hover에서도 선택 배경을 유지한다. Publishing의 Add images·Find a model·Insert image·Add version과 Open/Cover 표시, Search Copy triggers, Updates Search/Clear도 일반 액션의 중립색으로 정리했다.

실제 1790×946 라이트 브라우저에서 Models, Prompt, Image Remix, Node Manager의 Git 설치 화면, Curate Library/Filters, Publishing Studio와 모델 리소스 팝업을 확인했다. 각 모드 그룹은 바깥 테두리 0px, 비선택 #eeeef2, 선택은 회색 그라데이션으로 표시된다. Studio의 리소스 선택 버튼과 Open 배지도 실제 computed color가 #eeeef2임을 확인했다. Prompt는 본문 opacity 1, 대기 상태 없음, 보이는 첫 네 재료 이미지 complete=true/naturalWidth=192를 확인한 뒤 캡처했다. Studio는 Saved locally와 실제 이미지 로드 완료를 확인한 뒤 캡처했다. 이전 로딩 중 캡처를 이번 검증의 증거로 재사용하지 않았다.

대표 Prompt 화면은 680×800 및 3780×2024에서도 가로 넘침 0px이며 같은 라이트 팔레트를 유지한다. 검증용 localhost를 다크로 되돌린 뒤 #080808 배경·#101010 표면과 기존 파란 선택 그라데이션을 확인했다. 임시 크기 오버라이드와 탭을 정리했으며 사용자 127.0.0.1의 테마·언어·작업 내용은 변경하지 않았다. ComfyUI 오프라인으로 실제 LoRA 팝업은 열 수 없어 해당 탭은 CSS 계층 검토로 확인했고, 기존 Video 작업이 없어 관련 선택은 DOM/CSS 회귀 검사로 확인했다. 실제 생성·노드 설치·초안 수정·외부 게시·모델/이미지 선택 변경은 실행하지 않았다.

검증: 공통 테마/컨트롤/영문·한글 내비게이션 16/16, Assets/Composer frontend 240/240, ComfyUI frontend 256/256, Civitai frontend 133/133 통과. 중복 검사 수는 합산하지 않는다. 실제 index 스타일 순서의 선택/비선택/hover 및 다크 제외 계층 검사도 통과했고 변경 CSS/JS 파싱 경고 0개, diff 공백 검사 통과. 독립 검토에서 공통 LoRA 소스 탭의 누락을 보완했다.

기록: [로딩 완료된 Prompt 라이트](.development/runs/light-palette-2026-10-07/01-prompt.png) · [내부 버튼까지 정리한 Publishing Studio](.development/runs/light-palette-2026-10-07/03-studio.png).

## 라이트 버튼의 선택 대비와 동작 역할 보완 — 2026-10-07

일반 선택·AI·실행의 역할은 구분되어 있었으나 라이트의 Draft/Final은 비선택과 밝기가 비슷한 회색 그라데이션으로 표시됐고, 같은 AI 동작인 AI edit와 Create 3 candidates도 테두리 유무가 달랐다. 라이트 버튼에만 단색 역할 팔레트를 적용했다. 선택된 모드는 #465772 청회색에 흰 글자, 비선택은 기존 옅은 중립색이며 AI 동작은 #e5d8f0 연보라, 주요 실행은 기존 런처 Start와 가까운 #e2ba90 살구색이다. 카드·사이드바·페이지 배경의 그라데이션은 별도로 유지하며 다크에는 새 버튼 매핑을 적용하지 않는다.

전용 버튼 토큰을 각 명시적인 선택 컨트롤 자체에 연결해 공통 선택 카드나 라이브러리 목록의 색이 함께 바뀌지 않게 했다. Classification/Folders는 상위에서 계산되는 자산 전용 별칭도 버튼에서 연결했다. Video Create/Arrange의 aria-pressed와 Image의 aria-selected를 모두 활성 상태로 표시한다. Prompt의 AI edit·Create 3 candidates·편집 실행 팝업은 같은 AI 버튼 기준을 사용한다. 기존 LoRA를 추가하는 수동 선택 버튼은 일반 중립색으로, Node Manager Check updates/Registry Search도 일반 동작색으로 정리했다. 기능·입력·패널 크기·저장 계약은 변경하지 않았다.

1790×946 실제 라이트 브라우저에서 Draft→Final→Draft를 전환해 선택이 바뀔 때 단색 #465772와 흰 글자가 함께 이동함을 확인했다. AI edit/Create 3 candidates는 모두 background-image:none, 같은 채움, 테두리 0px다. Models Classification/Folders, Node Manager 설치/출처 모드, Launcher Start도 실제 computed style로 확인했다. 최종 Prompt 캡처는 opacity 1, 대기 상태 없음, 보이는 재료 이미지 로드 완료 이후 기록했다. 비어 있는 현재 Draft에서는 AI edit 팝업이 기존 안내로 열리지 않아 내용을 임의로 채우지 않고 팝업 스타일은 CSS 계층 검사로 확인한다. AI 실행·모델 생성·노드 설치·초안 수정은 하지 않았다.

기존 컨트롤·테마·노드 관리·Prompt UI 검사 33/33 통과, 변경 CSS 3개 파싱 경고 0개, diff 공백 검사 통과. 독립 검토는 실제 index CSS 로드 순서의 여섯 경로×라이트/다크 12조합에서 100개 선택·hover·AI·실행·범위 유지 검사를 통과했다. 검증용 localhost의 테마를 원래 다크로 복원했고 실제 루트 #080808을 확인했다. 임시 탭과 화면 크기를 정리했으며 사용자 127.0.0.1의 설정과 작업 내용은 변경하지 않았다.

기록: [단색 역할 버튼을 적용한 Prompt 라이트](.development/runs/light-controls-2026-10-07/01-prompt.png).

## 라이트 버튼 그라데이션 복원 — 2026-10-07

라이트에 적용했던 단색 버튼이 다크와 다른 인상을 준다는 피드백에 따라 버튼 전용 채움을 다시 그라데이션으로 맞췄다. 선택은 기존 #465772와 흰 글자 대비를 유지하며 #52647e→#465772(54%)→#394760으로 이어진다. AI는 연보라, 실행은 살구색 계열을 유지하며 다크와 같은 110도·135도 방향을 사용한다. AI·실행 hover도 같은 색 계열의 그라데이션으로 이어지며 수동 LoRA 선택의 중립색은 유지한다. 비선택·선택의 구분, 테두리 없는 버튼, 레이아웃, 동작과 다크 팔레트는 변경하지 않았다.

수정은 src/studio.css의 버튼 전용 채움/hover 토큰과 src/studio-controls.css의 라이트 hover 연결 및 주석으로 한정했다. 페이지·카드·사이드바의 공통 선택 토큰은 변경하지 않았다. 실제 1790×946 라이트 Prompt에서 Draft의 짙은 그라데이션과 흰 글자, Final의 비선택 바탕, 동일한 AI edit/Create 3 candidates 그라데이션 및 테두리 0px를 확인했다. 선택 그라데이션의 각 색과 흰 글자의 대비는 6.03/7.33/9.36:1이다. 변경 CSS 2개 파싱 경고 0개다.

검증: 실제 스타일 로드 순서의 라이트/다크·선택·hover 역할 검사 40개 통과. 그라데이션 구간별 대비 검사에서 선택/흰 글자는 최소 6.03:1, AI/실행은 최소 5.95:1 이상이다. 실제 Draft→Final→Draft 선택 전환, Start/Start once의 살구색 그라데이션, 다크 Draft/AI edit의 기존 그라데이션 보존을 확인했다. 최종 캡처는 대기 상태 없음·opacity 1·재료 이미지 로드 완료 후 기록했으며 1790×946 가로 넘침은 0px다. 검증용 localhost를 다크로 복원하고 임시 탭과 크기 오버라이드를 정리했다. 사용자 127.0.0.1의 설정이나 초안 내용, 실행 환경은 변경하지 않았다.

기록: [짙은 선택색을 유지한 Prompt 라이트 그라데이션](.development/runs/light-gradients-2026-10-07/01-prompt.png).

## 라이트 버튼의 진한 그라데이션 재적용 — 2026-10-07

앞선 수정은 선택 버튼의 색 변화가 너무 약했고 AI 버튼은 여전히 연한색이어서 요청한 다크 방식의 진한 그라데이션을 충족하지 못했다. 사용자 Chrome의 실제 computed style에서도 해당 색이 확인됐으므로 캐시 문제가 아닌 구현 문제로 수정했다.

선택 버튼은 #4b6480→#31475e→#1d2b3b, AI 버튼은 #715786→#514064와 흰 글자, 주요 실행 버튼은 #ecc094→#c58d58과 짙은 갈색 글자로 적용했다. 다크와 같은 그라데이션 방향과 선택 상태 구조를 사용한다. AI hover와 실행 hover도 그라데이션이며, 공통 버튼에만 색을 연결해 카드·사이드바·다크 팔레트는 유지한다.

실제 사용자 화면 1794×893에서 Draft·Styles·AI edit·Create 3 candidates, Models Classification·Large의 새 그라데이션 및 흰 글자를 확인했다. 비선택 상태는 중립색이며 가로 넘침은 0px다. 최종 캡처는 화면 opacity 1, 재료 이미지 로드 완료 후 저장했다. 사용자 테마·초안·실행 환경은 변경하지 않았고 검증 후 Prompt 화면으로 복원했다.

독립 검토에서 실제 스타일 순서의 8개 경로/테마 조합·64개 검사 통과, CSS 2개 파싱 경고 0개. 그라데이션 보간 구간과 hover를 포함한 글자 대비는 최소 5.08:1이다. 활성 선택 버튼의 단색 잔여, AI 흰 글자 연결, 수동 LoRA 선택 예외, 다크 팔레트 보존을 확인했다.

기록: [진한 선택·AI 버튼을 적용한 실제 Prompt 화면](.development/runs/light-deep-gradients-2026-10-07/01-prompt.png).

## 라이트와 다크의 공통 버튼 디자인 복원 — 2026-10-07

앞선 색상 변경만으로는 공통 디자인이 복원되지 않았다. 라이트는 모드 그룹의 배경을 투명하게 하고 비선택 버튼마다 배경을 넣는 별도 구조를 사용하고 있었다. 이번에는 그룹 배경·비선택 배경을 다크와 같은 공통 토큰으로 연결하고, Models/Gallery/Image/Video/Prompt/LoRA/Node Manager/Civitai의 라이트 전용 테두리·배경 예외를 제거했다. 선택·AI·실행의 진한 라이트 그라데이션은 버튼 전용 토큰으로 유지한다. Node Manager의 Check/Search는 hover에서도 진한 채움과 흰 글자가 유지되도록 연결했다.

앱 내 브라우저의 실제 Prompt 화면을 1920×1080에서 확인했다. Draft→Final→Draft와 Advanced editing의 Text/Blocks를 직접 전환했고, 선택 그라데이션이 해당 버튼으로 이동함을 확인했다. 15개 컨트롤의 높이·간격·반경·테두리는 다크와 같으며, 수정 전후 실제 다크 컨트롤의 계산된 스타일도 동일했다. 최종 캡처는 본문 opacity 1, 대기 상태 없음, 보이는 첫 네 재료 이미지 로드 완료, 가로 넘침 0px일 때 저장했다. Models/Gallery는 실제 CSS 로드 순서의 80개 계층 검사로 선택·비선택과 다크 유지 범위를 확인했다. Prompt 독립 검토에서는 255개 구조 비교와 19개 라이트 hover 검사가 통과했다.

기존 테마·Composer 컨트롤·서버 컨트롤 UI 검사 36/36 통과, 변경 CSS 9개 파싱 경고 0개다. Chrome 사용에 대한 사용자 지적 이후 검증은 앱 내 브라우저에서 진행했다. 검증용 localhost 테마를 원래 다크로 복원하고 임시 탭과 화면 크기 오버라이드를 정리했다. 사용자 127.0.0.1의 모델 페이지는 최신 CSS로 새로고침했으며 기존 다크·작업 내용·실행 환경은 유지했다.

기록: [공통 버튼 구조와 진한 그라데이션을 복원한 Prompt 라이트](.development/runs/light-shared-design-2026-10-07/01-prompt-light.png).
