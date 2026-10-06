# 로컬 MCP: 기존 설정 조회·저장 연결

2026-10-03 추가: 다운로드 설정 조회·저장은 `downloadTransfer`의 엔진·임계 크기·aria2 경로·연결 수를 함께 지원한다. 모델 허브와 Civitai는 같은 설정을 사용한다. [이어받기 구현·검증 기록](download-transfer-resume-2026-10-03.md)을 참고한다.

2026-10-01. 기존 Settings 공통 작업과 Civitai·Components 저장소를 외부 로컬 MCP에 연결했다. 설정 전용 저장소나 별도의 기본값을 만들지 않으며 화면과 같은 검증·암호화·저장·캐시 갱신 처리를 사용한다.

이 문서는 Settings 단계의 범위와 검증 기록이다. 이후 Model Hub·Civitai·Curate·Studio·Updates AWIW MCP 도구가 추가돼 현재 버전 `0.14.0`, 기본 57개·열두 범위 전체 103개다. 최신 옵션은 [Updates·폴더 자동 동기화 AWIW MCP 도구](local-mcp-updates-source-sync-2026-10-02.md)를 따른다.

## 연결과 범위

기본 조회는 19개다. 전체 다운로드 규칙과 콘텐츠 등급을 읽는 두 도구가 추가됐다. `--allow-settings-write`를 명시한 MCP 프로세스에만 설정 저장 네 개와 연결 확인 한 개가 등록된다.

```json
{
  "command": "node",
  "args": [
    "C:/GitHub/AWIW-WEB/mcp/stdio.mjs",
    "--url", "http://127.0.0.1:4173",
    "--allow-settings-write"
  ]
}
```

| 시작 옵션 | 전체 도구 개수 |
| --- | --- |
| 없음 | 19 |
| `--allow-settings-write` | 24 |
| `--allow-runtime-control` 또는 `--allow-task-control` | 22 |
| 워크플로 저장·실행 두 옵션 | 22 |
| 기존 네 옵션: 워크플로 저장·실행, Tasks, Launcher | 28 |
| 다섯 옵션 모두 | 33 |

각 범위는 독립적이다. 설정 저장을 허용해도 ComfyUI 시작·생성·Tasks 제어는 허용하지 않는다. MCP 연결 설정은 사용자가 쓰는 클라이언트에 등록하며 이 작업에서 실제 ChatGPT/Codex 등록 설정을 바꾸지 않았다. Node.js 24 이상과 실행 중인 AWIW 서버가 필요하다. MCP 프로세스 자체는 DB를 열거나 앱·ComfyUI를 시작하지 않는다.

## 도구와 입력

| 도구 | 입력 | 기존 HTTP 경로 |
| --- | --- | --- |
| `awiw_settings_read` | 빈 객체 | GET `/api/settings?view=summary` |
| `awiw_settings_downloads_read` | 빈 객체 | GET `/api/settings/downloads?view=summary` |
| `awiw_settings_content_ratings_read` | 빈 객체 | GET `/api/settings/content-ratings?view=summary` |
| `awiw_settings_civitai_update` | `apiKey?`, `mediaEnabled?` 중 하나 이상 | POST `/api/settings/civitai?view=summary` |
| `awiw_settings_downloads_update` | `downloadRouting?`, `showDownloadLocationNotice?` 중 하나 이상 | POST `/api/settings/downloads?view=summary` |
| `awiw_settings_content_ratings_update` | `levels: PG/PG13/R/X/XXX` 중 1–5개 | POST `/api/settings/content-ratings?view=summary` |
| `awiw_settings_asset_navigation_update` | `visibility: auto/show/hide` | POST `/api/settings/asset-navigation?view=summary` |
| `awiw_settings_civitai_check` | 빈 객체 | POST `/api/settings/civitai/check?view=summary` |

모든 객체는 엄격한 허용 필드를 사용한다. 임의 API 경로·요청 본문·브라우저 테마·활성화 상태·등급 revision을 추가할 수 없다. 기본 조회와 변경 응답에는 키, 저장된 연결 오류, 공급자 note를 포함하지 않는다. 변경은 기존 `x-awiw-request: 1` 표식을 유지한다.

전체 설정 조회는 다운로드 경로를 숨기고 설정 유무·규칙 개수만 반환한다. 새 다운로드 전용 조회는 설정을 검토·보존하기 위해 실제 `downloadRouting`, 유효 기본 경로·대체 경로·알림 선호를 반환한다. 이 명시적 조회의 경로는 로컬 사적 데이터다.

테마·언어·모션은 각 브라우저 설정이며 서버가 읽거나 PC 전체에 저장하는 대상이 아니다. 보조 모델 메뉴의 표시 선호는 PC 공통 설정이다. `activated`는 기존 소유자가 관리하고 `visibility`만 변경할 수 있다. 표시 설정 저장은 스캔·해시·폴더 등록을 시작하지 않는다.

## 키와 연결 확인

API 키는 최대 4,096자, 줄바꿈 없는 문자열이다. 생략하면 기존 키를 보존한다. 빈 문자열은 로컬 저장 키만 삭제한다. `CIVITAI_API_KEY` 환경 변수는 계속 우선하며, 로컬 키를 지워도 `configured:true, source:environment`일 수 있다. 저장은 기존 AES-256-GCM 암호화와 로컬 키 파일을 사용한다.

키는 읽기·저장 응답에 반환하지 않는다. MCP 입력은 클라이언트 대화나 도구 기록에 보일 수 있으므로 대화 밖에서 입력하려면 앱의 Settings 화면을 사용한다. 키 삭제가 가능한 Civitai 저장 도구는 `destructiveHint:true`, 체크 상태를 초기화하는 이 저장과 연결 확인은 `idempotentHint:false`다.

연결 확인은 명시적으로 실행했을 때만 공개 카탈로그를 호출하고 `lastCheck`를 기록한다. `reachable`은 카탈로그 응답 확인이며 키의 모든 모델 접근 권한을 뜻하지 않는다. 확인 중 키가 바뀌거나 새 확인이 시작됐다면 이전 결과가 최신 상태를 덮어쓰지 않는 기존 동작을 유지한다.

## 다운로드 규칙 보존

입력에서 생략한 설정 필드는 유지한다. 다만 `downloadRouting`을 공급하면 **전체 규칙 지도를 대체**한다. 먼저 `settings_downloads_read`를 읽고 유지할 `kinds`와 `categories` 규칙을 포함해 저장한다. 빈 기본 경로는 앱 대체 경로를 사용한다. 그룹·모델군 키는 화면과 같은 `DOWNLOAD_GROUPS`·`FAMILY_ORDER`를 사용한다.

기존 소유자가 절대 경로, 제어 문자·경로 이탈·장치 이름·심볼릭 링크와 junction을 검증한다. 설정 저장은 없는 폴더를 생성하지 않고 파일을 이동하거나 다운로드하지 않는다. 경로 생성은 실제 다운로드의 별도 처리다.

과거 `downloadSourceId`는 명시적 routing이 저장되면 유효 경로를 바꾸지 않는 이전 방식이다. 기존 화면/API 계약과 전체 조회의 읽기 필드는 유지하되, 새 MCP 저장 입력에서는 제외해 동작하지 않는 설정 선택을 추가하지 않았다.

## 저장 실패·입력 경계

접수한 로컬 저장은 MCP 대기가 취소돼도 커밋과 필수 갱신을 완료한다. 저장 뒤 관련 화면 갱신이 실패하면 소유자는 `503, committed:true`를 반환한다. MCP는 원문 오류를 노출하지 않고 저장이 이미 됐을 수 있음을 안내한다. 해당 설정 영역을 다시 읽고 재시도 여부를 판단하며 자동으로 저장을 반복하지 않는다.

Settings summary는 HTTP와 직접 공통 작업 양쪽에서 같은 응답 필드 선택을 적용한다. 중복·알 수 없는 summary query와 다른 섹션 입력은 저장 전에 거부한다. 위조 AbortSignal·접근자·Proxy가 검증 중 임의 오류나 값을 전달하는 문제도 고정된 400으로 처리하도록 보강했다. 기존 쿼리 없는 UI 응답은 유지한다.

기존 공통 다운로드 규칙 제한은 직렬화한 값 60×1,024 UTF-16 문자다. 새 Settings 주소의 기존 8 KiB HTTP 제한은 유효한 한글 규칙도 거부할 수 있어 다운로드 설정만 256 KiB, Civitai 설정만 32 KiB로 맞췄다. 나머지 주소의 제한은 유지한다. 필드·경로 검증은 그대로 적용된다.

## 구현·검증

- `mcp/settings-tools.mjs`: 독립 범위·엄격한 입력·고정 경로·선택한 응답 필드.
- `backend/settings.mjs`, `backend/settings-projections.mjs`: 공유 입력 검증과 작은 영역별 응답. 기존 Civitai·Components 소유 작업을 호출한다.
- 기존 `settings_read`의 응답은 안전한 서버 summary를 다시 선택한다. raw 설정과 이미 요약한 응답 양쪽에서 다운로드 규칙 개수를 유지하도록 맞췄다.
- 새 검사 28개: 도구 10개, 실제 HTTP 7개, 공식 SDK stdio 11개. 32가지 범위 조합, 키 암호화·환경 변수 우선, 전체 routing 보존, 원문 오류 차단, 저장 후 503·응답 손실·취소 복구를 확인했다. 공급자 요청은 격리된 가짜 구현을 사용한다.
- 관련 검사 140개 통과. 최종 전체 검사 3,727개 중 **3,725개 통과, 실패 0, 기존 조건부 생략 2**, 약 74.1초. 기록: `.development/legacy/tmp/mcp-settings-focused-final.log`, `.development/legacy/tmp/mcp-settings-all-tests.log`.

실제 서버 적용 확인은 아래에 기록한다. 기존 Tasks·Launcher·워크플로 범위는 계속 유지되며 모든 앱 기능이 MCP 도구로 공개됐다는 뜻은 아니다.

## 실제 서버 적용 확인

2026-10-01 16:07 KST에 실행 중인 서버와 공식 SDK의 legacy·modern stdio 연결을 확인했다. 각 연결에서 설정 범위 도구 24개, 기본 읽기 범위 19개, 모든 선택 범위 33개를 확인했다. 전체 설정·다운로드 규칙·콘텐츠 등급 조회와 현재 `visibility`·`levels` 값 그대로 저장하는 작업을 완료했다.

저장 전후 공개 설정과 암호화된 Civitai 설정 행의 해시가 같았다. 실제 API 키와 다운로드 규칙은 수정하지 않았고 공급자 연결 확인·다운로드·생성을 실행하지 않았다. 키 저장과 연결 확인의 오류 처리는 위의 격리된 검사에서 검증했다.

기존 작업 33개·워크플로 0개, 실행 설정과 저장된 MyComfyUI 프리셋을 보존했다. AWIW를 적용한 뒤 ComfyUI도 같은 프리셋으로 다시 실행해 준비 상태와 빈 대기열을 확인했다. 확인 당시 AWIW PID는 9124, AWIW가 실행한 ComfyUI PID는 12548이었다. 열린 브라우저와 캔버스는 새로고침하지 않았다.

실제 확인 기록: `.development/legacy/tmp/local-mcp-settings-live-check.json`.
