# Workspace structure audit — 2026-10-04

후속 상태: 진단 이후 사용자가 최근 영역 색상의 복원을 요청했다. `workspace-surfaces.css`와 로딩을 제거해 이전 테마 색상으로 복원했다. 아래 원인과 화면 증거는 복원 전 검토 당시의 기록이다. 레이아웃 전환은 별도 다음 작업이다.

## 결론

컴포저는 서로 맞붙은 전체 높이 영역으로 전환됐지만, 다른 카테고리는 기존 카드·바깥 여백·패널 간 간격을 유지하고 있다. 그 상태에서 일부 패널에만 공통 역할색을 적용한 것이 이번 시각적 불일치의 직접적인 원인이다. 색상 교체만으로 해결할 문제가 아니다.

이번 검토에서는 앱 소스나 설정을 변경하지 않았다. 화면 캡처와 이 진단 문서만 저장했다.

## 확인 범위와 화면 증거

실제 화면을 연 순서는 다음과 같다. 원래 사용자의 Components 탭은 그대로 유지했고 별도 임시 탭에서 탐색했다.

| 순서 | 화면 | 증거 | 확인한 내용 |
|---|---|---|---|
| 1 | Assets / Components | [전체 화면](screenshots/workspace-structure-audit-2026-10-04/01-components.png), [상단 구획](screenshots/workspace-structure-audit-2026-10-04/11-components-overview.png) | 탐색은 전체 높이, 표와 Inspector는 서로 높이가 다른 둥근 큰 카드 |
| 2 | Composer / Prompt | [기준 화면](screenshots/workspace-structure-audit-2026-10-04/03-prompt-reference.png) | 바깥 패딩 0, 영역 간 간격 0, 경계 24px, 전체 높이 영역 |
| 3 | Comfy / Launcher | [화면](screenshots/workspace-structure-audit-2026-10-04/04-launcher.png) | 상단 환경 줄 아래 설정·로그의 둥근 외곽 패널 |
| 4 | Comfy / Model Hub | [화면](screenshots/workspace-structure-audit-2026-10-04/05-model-hub.png) | 색칠된 목록·상세 카드 사이 16px 바탕색, 상세 바깥에 큰 미사용 배경 |
| 5 | Civitai / Curate | [화면](screenshots/workspace-structure-audit-2026-10-04/06-curate.png) | Library 큰 카드만 새 색, 결과는 페이지 배경, 사이 18px 틈 |
| 6 | Civitai / Studio | [화면](screenshots/workspace-structure-audit-2026-10-04/07-studio.png) | 전체 높이는 사용하지만 목록·편집 외곽은 기존 큰 카드 |
| 7 | Tasks | [화면](screenshots/workspace-structure-audit-2026-10-04/08-tasks.png) | 요약 카드·검색·상태 줄·목록. 좌우 분할을 새로 강제할 이유 없음 |
| 8 | Activity | [화면](screenshots/workspace-structure-audit-2026-10-04/09-activity.png) | 검색·기간 필터와 단일 기록 목록 |
| 9 | Settings / General | [화면](screenshots/workspace-structure-audit-2026-10-04/10-settings.png) | 최대 폭 820px의 설정 카드가 페이지 배경 위에 세로로 쌓임 |
| 10 | Assets / Models | [화면](screenshots/workspace-structure-audit-2026-10-04/12-models.png) | 탐색·목록 역할색은 있지만 바깥 여백과 16px 틈이 남음 |
| 11 | Assets / Images | [화면](screenshots/workspace-structure-audit-2026-10-04/13-images.png) | 같은 탐색·목록 틈, 목록 배경·썸네일 카드·페이지 배경이 중첩 |
| 12 | Assets / Prompts | [화면](screenshots/workspace-structure-audit-2026-10-04/14-prompt-assets.png) | 탐색만 새 색, 빈 목록 영역은 페이지 배경. 저장 항목 0개 상태 |

캡처 당시 브라우저 viewport는 실제 DOM 기준 2366×1964였다. 전체 화면 캡처 외에 상단 구획 캡처는 원본 화면의 2366×1000 부분이다. 임시 viewport 크기 지정이 실제 DOM 크기에 반영되지 않아 해제했다. 이번 증거는 1080 레이아웃 검증으로 간주하지 않는다.

추가로 관련 소스를 확인해 Assets의 Video/Music/상세, Comfy의 Nodes/Updates/Console, Civitai의 Search/Updates와 각 화면의 높이·스크롤 규칙을 비교했다. 이 추가 범위는 소스 진단이며, 해당 화면의 모든 상태를 실제로 시험한 것은 아니다. 생성·다운로드·동기화·삭제·서버 제어는 실행하지 않았다.

## 원인

### 1. 큰 영역을 나누는 방식이 두 종류로 공존한다

- 컴포저: `workspace-primary` 패딩 0, 영역 간 간격 0, 평평한 전체 높이 영역과 공통 경계.
- 나머지: 페이지 바깥 패딩 12px/16px, 패널 사이 빈 공간, 큰 패널 자체의 둥근 테두리와 내부 패딩.
- 목록의 썸네일이나 자료 항목 카드와, 화면 전체를 감싸는 큰 외곽 카드가 구별되지 않은 상태에서 색을 추가했다.

근거: [composer-workbench.css](../src/composer-workbench.css#L14), [shell-layout.css](../src/shell-layout.css#L30), [asset-library-controls.css](../src/asset-library-controls.css#L3), [components.css](../src/components.css#L25).

### 2. 역할색 적용이 구조 전환보다 먼저 확장됐다

`workspace-surfaces.css` 68–88행은 Composer 밖의 일부 선택자에 배경색만 적용한다. 기존 여백, 패널 높이, 스크롤, 큰 카드 테두리는 전환하지 않는다. 따라서 새 역할색과 기존 카드색, 페이지 바탕색이 동시에 드러난다.

Components의 `.components-library`는 보조 탐색이 아니라 검색·파일표·페이지 이동을 담은 주 목록이다. 그런데 보조 영역 색을 적용했다. 실제 탐색은 별도의 `.asset-navigation-panel`이다. Inspector에 작성 영역 색을 배정한 것도 기능 의미와 어긋난다.

당시 근거: `src/workspace-surfaces.css` 68행. 이후 위에 기록한 색상 복원 때 이 파일을 제거했으므로 현재 소스로 연결하지 않습니다.

### 3. 높이와 스크롤 규칙도 통일되지 않았다

- Launcher·Console·Curate·Studio·Civitai Search/Updates·Tasks에는 화면의 남은 높이를 쓰는 내부 스크롤 구조가 이미 있다.
- Model Hub는 목록 카드가 sticky이고 목록 일부만 높이 제한을 받는다. 상세는 내용 높이이며 넓은 화면에서는 최대 폭도 제한된다.
- Nodes는 목록·상세의 최대 높이가 고정되고, Comfy Updates는 여러 블록이 문서 흐름으로 쌓인다.
- Settings는 문서 스크롤과 좁은 설정 카드 열이다.

따라서 `border-radius:0`과 `padding:0`을 전역으로 덮는 방식도 충분하지 않다.

## 카테고리별 필요한 구조

| 대상 | 유지할 기능별 구성 | 먼저 정리할 외곽 구조 |
|---|---|---|
| Assets Models / Image / Video / Music / Prompts | 탐색 + 주 목록 | 연결된 영역, 정렬된 도구줄, 공통 경계·접기, 목록 내부 스크롤 |
| Assets Components | 탐색 + 파일표 + Inspector | 높이 공유, 큰 카드 외곽 제거, Inspector 독립 스크롤 |
| Assets 상세 | 미디어 + 메타데이터 + 관련 항목 | 목록 화면과 구별되는 상세 프레임, 공통 제목·경계 |
| Comfy Launcher | 설정 + 실행 로그 | 외곽 패널과 틈을 영역으로 전환, 기존 높이 계산 유지 |
| Comfy Console | 출력 + 저장 명령 + 하단 입력 | 기존 스크롤·입력 구조를 보존하면서 외곽 정리 |
| Comfy Model Hub / Nodes | 목록 + 선택 항목 상세 | 남은 높이를 공유하도록 높이·스크롤 소유권부터 정리 |
| Comfy Updates | 검사·상태 도구줄 + 업데이트 목록 | 세로 블록의 밀도와 목록 영역 정리 |
| Civitai Curate | Library + 탐색 결과 + 선택적 규칙 | 큰 카드 외곽, 사이 빈 공간, 영역 제목 정렬 |
| Civitai Search | 검색 도구줄 + 결과; 상세는 미디어·정보·파일 | 검색 결과 항목 카드는 유지, 상세 외곽 영역 연결 |
| Civitai Studio | 이미지 목록 + 게시 편집; 아티클 본문 + 보조 설정 | 외곽 영역과 하단 제출줄의 공통 기준 |
| Civitai Updates | 소식 목록 + 읽기 영역 | 읽기 폭과 외곽 배경의 폭을 분리 |
| Tasks / Activity | 고정 도구줄 + 단일 목록 | 요약·필터 밀도, 목록 영역 배경과 공통 프레임 |
| Settings | 한 콘텐츠 영역 안의 읽기 좋은 설정 열 | 외곽 카드틀 정리. 입력칸을 화면 전체 폭으로 늘릴 필요 없음 |

## 다음 작업의 기준과 순서

1. 공통으로 맞출 대상은 화면 바깥틀, 도구줄, 영역 제목, 경계·접기·크기 조절, 스크롤 규칙이다. 모든 화면의 열 개수나 내용 폭까지 똑같이 만들지 않는다.
2. Assets 목록 프레임부터 정리한다. Components의 세 영역을 포함하고, Models/Gallery/Prompts의 같은 동작은 같은 경계·헤더를 사용한다.
3. Assets 상세 프레임을 별도로 정리한다. 목록의 항목 카드와 큰 외곽 영역을 구별한다.
4. Comfy와 Civitai는 위 표의 기능별 구성을 유지하며 같은 외곽 규칙에 연결한다. 임베드 Comfy 캔버스 내부를 AWIW 프레임으로 덮지 않는다.
5. Tasks·Activity·Settings는 단일 영역에 맞게 적용한다.
6. 1920×1080 기준으로 펼침·접힘·크기 변경·빈 목록·선택 상세·긴 목록을 실제 화면에서 확인한 뒤 색상 강도를 조정한다. 배경색이 모든 열에서 무조건 달라야 하는 것은 아니다.

공통 CSS에서 모든 `.panel`을 일괄 평면화하면 자료 항목·알림·대화상자까지 바뀔 수 있으므로 큰 외곽 영역에만 적용해야 한다. Comfy Manager와 Music의 `.cm-*` 접두사가 겹치므로 페이지 범위를 명확하게 제한해야 한다.
