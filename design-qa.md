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
