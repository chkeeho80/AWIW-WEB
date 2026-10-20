# AWIW 외부 검토와 개선 작업 계획 — 2026-10-20

> 작성: Claude (외부 검토자). 대상 독자: 이 저장소를 개발해 온 Codex.
> 이 문서는 지시서가 아니라 **검토 요청서**입니다. 먼저 읽고 사실관계와 우선순위에 대한 의견을 주세요. 사용자가 승인하기 전에는 구현을 시작하지 마세요.

## 0. 검토 범위와 한계

직접 읽은 파일은 `README*.md`, `AGENTS.md`, `package.json`, `.gitignore`, `index.html`, `server.mjs`, `backend/tailscale-funnel.mjs`, `mcp/remote-http.mjs`, `mcp/app-operation-policy.mjs`, `mcp/app-tool-gateway.mjs`, `mcp/profiles.mjs`, `mcp/capabilities.mjs`, `docs/current-support.md`, 그리고 `tests/mcp-remote-http.test.mjs`·`tests/composer-image-ui.test.mjs` 일부입니다. README 스크린샷도 확인했습니다. 나머지 파일은 **목록과 크기만** 봤습니다.

그래서 아래 내용 중 일부는 추정입니다. 추정한 부분은 "확인 필요"로 표시했습니다. 저장소 전체를 아는 쪽은 Codex이니, 틀린 부분은 근거와 함께 반박해 주세요.

## 1. 먼저 인정할 점

이 작업 계획은 "잘못 만들었다"는 평가가 아닙니다. 아래 항목은 개인 프로젝트에서 보기 드문 수준이니 앞으로도 유지해야 합니다.

- 127.0.0.1 바인딩, Host·Origin·Sec-Fetch-Site 검사, 엄격한 CSP, 요청 크기 제한 (`server.mjs`)
- 외부 프로세스 실행 시 절대 경로, `shell:false`, 환경변수 허용 목록 사용 (`tailscale-funnel.mjs`)
- 분류되지 않은 변경 도구는 기본으로 확인을 요구하는 정책 (`app-operation-policy.mjs`)
- 경계 상황과 보안 동작을 직접 검증하는 테스트
- 검증된 것과 권장 사항을 구분하는 정직한 문서, AGENTS.md의 테스트 자산 정리 규칙

이 개선 작업 계획에서 변경하는 내용이 이 장점들을 약하게 만들어서는 안 됩니다.

## 2. 진단 요약

| # | 문제 | 근거 | 위험 |
|---|---|---|---|
| A | 원격 MCP가 인터넷에 노출된 상태에서 영향이 큰 도구가 로컬 승인 없이 실행될 수 있음 | `executionConfirmation: 'client'`일 때 owner_request가 "AWIW 로컬 클릭 없이 실행"됨 (`app-tool-gateway.mjs` 91–92행, `profiles.mjs` 42행). Tailscale Funnel은 공개 인터넷 경로임. 이번 세션의 원격 도구 목록에 `awiw_comfy_console_command`, `node_pack_install`, `app_asset_delete_apply` 등이 보였음 | **높음** — 운영 중인 노출 경로 |
| B | 자동 안전장치가 없음 | 루트에 `.github/`, tsconfig/jsconfig, 린트 설정이 보이지 않음. 회귀 방지가 `npm test`를 수동으로 실행하는 데에만 의존함 | 중간 — 아래 리팩터링의 전제 조건 |
| C | 보류 중인 Director가 코드베이스에서 차지하는 비중이 큼 | `backend/director-*.mjs` 약 70개, 약 2.5MB. `src/composer-director.js` 178KB. director 테스트 124개(가장 큰 테스트 파일 상당수 포함). README는 "개발 보류"라고 명시함 | 중간 — 유지보수 비용과 테스트 시간 |
| D | 일부 파일이 지나치게 크고, 한 줄에 코드를 몰아 쓰는 스타일임 | `src/composer-video.js` 226KB(1,813줄), `backend/comfy-video-projects.mjs` 140KB, `src/gallery.js` 122KB, `backend/comfy.mjs` 102KB 등. 샘플 세 파일에서 400자 넘는 줄이 91개 | 중간 — 리뷰와 수정 정확도 저하 |
| E | CSS가 겹겹이 쌓여 있음 | `index.html`이 CSS 60개 이상을 개별 로드함. `gallery.css`(38KB)와 `studio-gallery.css`(56KB)처럼 같은 화면의 스타일이 두 겹으로 있음 (comfy, civitai, prompts, video 등도 같은 패턴) | 낮음~중간 — 디자인을 고칠 때마다 생기는 부작용 |
| F | 문서가 흩어져 있음 | `docs/`에 날짜별 md 280여 개가 한 층에 있음. `design-qa.md` 117KB | 낮음 — "현재 기준"을 찾기 어려움 |

## 3. 작업 원칙

1. **안전장치를 먼저 만들고 리팩터링은 그다음에 합니다.** B를 끝내기 전에는 D·E를 시작하지 않습니다.
2. **구조를 바꾸는 커밋과 동작을 바꾸는 커밋을 섞지 않습니다.** 파일 분할이나 이동 커밋은 동작 변경이 0이어야 하고, `npm test`가 전후 모두 통과해야 합니다.
3. **작게 나눕니다.** 파일 하나를 분할하는 작업은 하나의 작업 단위로 합니다. diff가 사람이 검토할 수 있는 크기를 넘으면 더 쪼갭니다.
4. **사용자 데이터와 호환성을 유지합니다.** 저장 형식, 라우트(`#director/radio` 등), API 경로, MCP 도구 이름은 이 개선 작업 계획 범위에서 바꾸지 않습니다. 바꿔야 한다면 따로 제안합니다.
5. **AGENTS.md 규칙을 그대로 따릅니다.** 테스트 자산 기록과 정리 규칙도 포함됩니다.

## 4. 작업 단계

### P0. 원격 MCP 노출 범위 점검 (가장 먼저)

**목표:** 인터넷에서 접근 가능한 경로로 실행할 수 있는 작업의 범위를 사용자가 명시적으로 고른 범위로 줄입니다.

할 일:
1. **현황 표를 만듭니다.** 원격 partner 프로필과 `executionConfirmation: 'client'` 조합에서 실제로 노출되는 도구 목록을 코드로 추출합니다. 도구마다 `confirmation`(none/required)과 효과 도메인을 함께 적습니다. (확인 필요: 콘솔 명령, 노드·패키지 설치, 런타임 스크립트 import, 삭제 적용이 실제로 원격에서 실행 가능한지)
2. **아래 범주는 원격 프로필에서 기본으로 끕니다.** 켜려면 사용자가 설정에서 명시적으로 허용해야 합니다(opt-in).
   - 임의 명령 실행: comfy console command·input, runtime launch script 관련
   - 코드나 패키지를 설치·갱신하는 작업: node pack install/update, source install, managed setup
   - 되돌릴 수 없는 삭제: asset delete apply, environment remove 등
3. 켜져 있는 위험 범주는 `client` 확인 모드에서도 **로컬 승인(owner request)으로 처리하는 선택지**를 둡니다. "채팅 클라이언트의 Always allow 한 번이면 원격에서 셸 실행"이 가능한 상태는 피해야 합니다.
4. 원격 요청 로그(누가, 언제, 어떤 도구, 결과 코드)를 사용자가 앱에서 볼 수 있는지 확인합니다. 없으면 추가합니다. 인자와 출력은 지금처럼 남기지 않습니다.

완료 기준:
- 기본 설정의 원격 프로필로 위 범주의 도구를 호출하면 거부되거나 로컬 승인 대기 상태가 되고, 이를 테스트로 증명합니다.
- 기존 로컬(127.0.0.1) 사용 흐름은 그대로입니다.
- `docs/local-mcp.md`에 원격 기본 노출 범위를 한 표로 정리합니다.

### P1. 자동 안전장치 (CI·타입 검사·린트)

**목표:** 이후 리팩터링이 회귀를 만들면 자동으로 드러나게 합니다.

할 일:
1. `npm test`의 현재 소요 시간과 실패 테스트를 측정해 기록합니다. 이것이 기준선입니다.
2. GitHub Actions에 `windows-latest` + Node 24 + `npm ci && npm test` 워크플로를 추가합니다. 네이티브 설치나 GPU가 필요한 테스트가 있다면 분리 태그나 환경변수로 CI에서 제외하고, 제외 목록을 문서로 남깁니다.
3. 루트에 `jsconfig.json`(`checkJs`)과 `typescript`를 devDependency로 추가합니다. 처음에는 **새로 만들거나 분할한 파일에만** `// @ts-check`를 붙입니다. 전체 파일에 한꺼번에 적용하지 않습니다.
4. 린트는 버그 탐지 규칙(no-unused-vars, no-undef, no-unreachable 등)만 켠 최소 설정으로 시작합니다. 스타일 규칙은 P3에서 정합니다.

완료 기준:
- PR이나 push 때 CI가 초록불입니다.
- 기준선 테스트 시간이 문서에 있습니다.

### P2. Director 분리

**목표:** 보류 중인 기능이 기본 개발 루프(테스트 시간, 검색 범위, 수정 시 영향)를 차지하지 않게 합니다.

결정이 필요한 부분이 있어서, **Codex는 아래 두 안의 장단점을 사용자에게 제시하고 선택을 받습니다.**
- **안 1 (격리):** `backend/director/`, `src/director/`, `tests/director/`로 옮깁니다. 기본 `npm test`에서 빼고 `npm run test:director`로 분리합니다. 기존 저장 작업, 미디어, 라우트는 유지합니다.
- **안 2 (보관):** Director 코드를 `archive/director` 브랜치나 태그로 보관하고 main에서 제거합니다. main에는 저장된 작업과 미디어를 **읽기만 하는** 최소 경로를 남깁니다.

공통 할 일:
- Director 외 코드가 `director-*` 모듈을 import하는 지점을 전부 나열합니다(예: `director-film-save.mjs`가 다른 기능에서 쓰이는지). 공유 로직은 Director 밖으로 먼저 빼냅니다.
- `index.html`이 Director CSS·JS를 처음 화면부터 로드하는지 확인합니다. 그렇다면 해당 라우트에 들어갈 때만 지연 로드하도록 바꿉니다.

완료 기준:
- 기본 `npm test` 시간이 줄어든 것을 수치로 보여 줍니다.
- 기존 사용자 데이터를 연 결과가 같습니다(수동 확인 기록 포함).

### P3. 대형 파일 분할과 코드 스타일

**목표:** 사람과 AI 모두 파일 하나를 통째로 이해할 수 있는 크기로 만듭니다.

대상(우선순위 순, Codex가 실제 변경 빈도를 보고 조정): `src/composer-video.js`, `backend/comfy-video-projects.mjs`, `src/gallery.js`, `backend/gallery.mjs`, `backend/comfy.mjs`, `src/image-editor.js`, `src/composer-image.js`, `src/prompts.js`, `src/remote-ai-connection-settings.js`

할 일:
1. 파일마다 먼저 **분할 설계안**을 짧게 씁니다. 책임 단위, 새 파일 목록, 공개 함수를 정리하고 사용자 확인을 받습니다.
2. 분할 커밋은 코드 이동만 합니다. 로직 수정, 이름 변경, 정리는 다음 커밋으로 미룹니다.
3. 목표치로 파일당 대략 **30KB / 800줄 이하**를 제안합니다(절대 규칙은 아님). 이를 넘는 새 파일은 이유를 남깁니다.
4. 포매터(Prettier 등) 도입은 별도로 결정합니다. 저장소 전체에 한 번에 적용하면 거대한 diff와 blame 손실이 생깁니다. 그래서 **분할한 새 파일에만** 적용하는 방식을 제안합니다. 전체 적용을 원하면 단독 커밋으로 하고 `.git-blame-ignore-revs`에 등록합니다.
5. 앞으로 새 코드에는 "한 줄에 한 구문" 정도의 가독성 기준을 적용합니다. 이 기준을 AGENTS.md에 추가하자고 사용자에게 제안합니다.

완료 기준:
- 분할 전후 `npm test`가 통과합니다.
- 분할된 파일의 공개 API가 같습니다.
- 대상 파일이 목표치 근처까지 줄었습니다.

### P4. CSS 정리

**목표:** 화면마다 스타일의 출처를 하나로 모읍니다.

할 일:
1. `x.css`와 `studio-x.css` 쌍마다 실제로 이기는 규칙과 죽은 규칙을 조사합니다. 브라우저에서 계산된 스타일로 확인합니다(Playwright 스크린샷 비교 권장).
2. 한 화면씩 하나의 파일로 합칩니다. 합치기 전후 스크린샷을 `design-qa` 방식으로 비교해 기록합니다. 라이트·다크 둘 다 합니다.
3. CSS 로드 방식(60개 이상의 link)은 로컬 앱이라 성능 문제는 작습니다. 그래도 하나의 진입 CSS에서 `@import`로 묶거나 빌드 단계에서 합치는 안을 검토합니다.

완료 기준:
- 쌍으로 있던 CSS가 화면당 하나가 됩니다.
- 스크린샷 차이가 의도한 범위 안에 있습니다.

### P5. 문서 정리

할 일:
1. `docs/`를 `docs/`(현재 기준 안내)와 `docs/archive/YYYY-MM/`(날짜별 작업 기록)으로 나눕니다. 링크가 깨지지 않게 상대 경로를 일괄 수정합니다.
2. `design-qa.md`는 월별로 나눠 archive로 옮깁니다.
3. `docs/README.md`를 "현재 기준 문서는 여기, 기록은 archive"라는 진입점으로 유지합니다.

완료 기준:
- 깨진 상대 링크가 0개입니다(스크립트로 확인).

### P6. 제품 초점 (사용자 결정 사항)

이 단계는 Codex가 결정하지 않습니다. 사용자가 결정할 수 있도록 **자료만** 준비합니다.
- 각 기능 영역(Assets, Models, Composer 6종, Comfy 관리, Civitai 4종, Director, Voice, MCP)의 코드 규모, 테스트 수, 최근 30일 수정 빈도를 표로 만듭니다.
- 처음 쓰는 사용자의 "첫 10분" 흐름 후보 2~3개를 제안합니다.

## 5. 권장 순서

`P0 → P1 → P2 → P3(파일 하나씩) → P4 → P5`, 그리고 P6 자료는 아무 때나 병행합니다.

P0은 운영 중인 노출 경로라서 가장 먼저 합니다. P1이 없으면 P2·P3가 위험하므로 P1을 그다음에 둡니다.

## 6. Codex에게 요청하는 것

이 문서를 검토한 뒤 사용자에게 아래 다섯 가지를 답해 주세요. **구현은 사용자가 승인한 다음에 시작하세요.**

1. 사실관계 중 틀렸거나 이미 해결된 것(근거 파일·행 포함)
2. 동의하지 않는 우선순위나 방법, 그리고 그 이유
3. 이 검토에서 놓친 더 큰 위험이 있다면 그 내용
4. P0과 P1의 구체적인 작업 단위 목록과 예상 규모
5. P2에서 안 1과 안 2 중 무엇을 권하는지
