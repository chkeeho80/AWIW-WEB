# Tasks·Activity·Settings 공통 호출 경계와 실패 복구

2026-10-01. 기존 Tasks·활동 기록·설정의 저장소와 화면을 유지하면서 HTTP와 향후 MCP 어댑터가 같은 함수를 호출할 수 있도록 정리했다. 외부 MCP 서버를 설치하거나 인증·접근 범위를 새로 공개한 작업은 아니다.

## 공통 작업

`createApp()`의 `app.operations.activity`, `app.operations.settings`는 고정된 작업 집합이다. 입력은 일반 객체, 선택 사항은 별도 `{ signal: AbortSignal }` 객체이며 결과는 호출자가 수정해도 저장소가 바뀌지 않는 복사본이다. 작업은 Promise를 반환한다.

| 작업 집합 | 함수 | HTTP |
| --- | --- | --- |
| Activity | `listActivity(filters)`, `listTasks(filters)` | GET/HEAD `/api/activity`, `/api/activity/tasks` |
| Activity | `getActivity({activityId})` | GET/HEAD `/api/activity/:id` |
| Activity | `readActivityLog({activityId,after?,limit?})` | GET/HEAD `/api/activity/:id/log` |
| Activity | `controlTask({activityId,action})` | POST `/api/activity/:id/control` |
| Activity | `dismissTask({activityId})`, `dismissCompletedTasks()` | POST `/api/activity/:id/dismiss`, `/api/activity/dismiss-completed` |
| Settings | `readSettings()` | GET/HEAD `/api/settings` |
| Settings | `readCivitaiSettings()`, `saveCivitaiSettings({apiKey?,mediaEnabled?})` | GET/HEAD/POST `/api/settings/civitai` |
| Settings | `readDownloadSettings()`, `saveDownloadSettings({downloadRouting?,downloadSourceId?,showDownloadLocationNotice?})` | GET/HEAD/POST `/api/settings/downloads` |
| Settings | `checkCivitaiConnection()` | POST `/api/settings/civitai/check` |
| Settings | `readContentRatings()`, `saveContentRatings({levels})` | GET/HEAD/POST `/api/settings/content-ratings` |
| Settings | `readAssetNavigationSettings()`, `saveAssetNavigationSettings({visibility})` | GET/HEAD/POST `/api/settings/asset-navigation` |

기존 `/api/civitai/settings`, `/api/civitai/check`, `/api/civitai/content-ratings`도 동일한 Civitai 소유 작업으로 연결된다. 서버 설정 집합은 별도 DB를 만들지 않고 기존 설정의 필요한 부분만 반환한다. API 키는 반환하지 않는다. Settings 화면은 새 `/api/settings/*` 경로를 사용한다.

테마·언어·모션 설정은 각 브라우저에 속한다. `src/browser-preferences.js`의 `readBrowserSettings()`·`saveBrowserSettings(patch)`가 기존 저장 함수를 공통으로 호출한다. 서버 `/api/settings`는 이 범위만 설명하며 실제 브라우저 값을 임의로 반환하거나 PC 전체 설정으로 복제하지 않는다. 저장 공간이 막힌 경우 적용은 됐지만 재접속 후 유지되지 않을 수 있음을 `persisted`·필드별 `persistence`로 구분한다.

General의 ‘보조 모델 표시’는 PC 공통 설정이다. `assetNavigation`은 별도 PC 범위로 반환하며 기존 `components.sqlite3` 소유 작업을 호출한다. 기존 `/api/components/settings` GET/HEAD·PUT도 같은 `components.operations.readSettings`·`saveSettings`를 쓴다. 저장 실패 시 화면과 DB의 설정이 어긋나지 않도록 DB 성공 후에만 메모리를 반영하고, 설정 변경이 스캔이나 모델 해시 작업을 새로 시작하지 않는다.

## Tasks·로그

`backend/activity.mjs`는 이벤트 연결·관찰을, `activity-comfy-detail.mjs`는 Comfy 상세 표시를, `activity-store.mjs`는 SQLite 저장·조회·트랜잭션을 담당한다. 입력·복사·취소·종료 대기는 `activity-operations.mjs`, HTTP 경로는 `activity-http.mjs`, 실제 제어 대상 연결은 `task-control.mjs`로 분리했다. 화면 렌더는 `src/activity-view.js`로 분리했다.

제어 호출은 `activityId`와 `pause`·`resume`·`cancel`·`retry`만 받는다. 호출 직전에 최신 저장 상태의 지원 동작을 확인하고, 허용된 작업 소유자에게 대상 ID와 필요한 필드만 다시 구성해 전달한다. 임의 URL이나 요청 본문은 받지 않으며 실행 중인 다른 Comfy 작업을 전역 중단하는 기능도 추가하지 않는다. 아직 별도 공통 작업으로 분리하지 않은 Composer·AI 소유자는 한정된 기존 동작 어댑터를 사용한다.

로그는 기본 8,000자, 요청당 최대 60,000자로 나눠 읽는다. 커서는 기록 ID와 이미 읽은 접두 내용에 묶인다. 이어 붙은 출력은 계속 읽고, 이전 내용이 교체·잘림됐으면 409로 처음부터 다시 읽도록 안내한다. `complete`는 작업의 완료 여부, `hasMore`는 남은 저장 출력, `storedTruncated`는 저장 제한 때문에 유실된 과거 출력 여부다. 기존 기록당 최대 60,000자 제한을 늘리지 않는다. 저장된 로그의 비밀값 가림 정책을 유지한다.

Tasks에서 숨기는 동작은 활동 이력 자체를 지우지 않는다. 완료 작업의 기존 표시 시간과 실패·중단 기록을 직접 숨기는 정책을 유지한다. 화면은 숨긴 탭의 조회를 멈추고, 조회 실패 시 간격을 늘리며, 명시적인 재시도 또는 기록 변경 전에는 상세 실패를 매번 다시 요청하지 않는다. 기록별 로그 펼침·스크롤과 제어 실패 안내를 보존한다.

기록 SQL 저장 실패 전에 fingerprint를 성공 상태로 남겨 동일 이벤트의 재시도를 무시하는 문제를 수정했다. 시작 시 중단 복구, 체크포인트와 여러 이전 알림의 정리도 트랜잭션으로 묶어 부분 저장을 방지한다.

## 설정 저장·연결 확인

`backend/civitai-settings.mjs`가 암호화된 키·다운로드 경로·등급 정책을 소유하고 `civitai-settings-http.mjs`가 기존 HTTP 경로를 연결한다. `backend/settings.mjs`는 사용자 설정 영역의 공통 진입점이다. 프런트엔드 연결 설정은 `src/connection-settings.js`로 분리했다.

- 전체 입력을 검증하고 기존 SQLite 트랜잭션과 AES-GCM 암호화를 유지한다. 환경 변수 키의 우선순위도 같다.
- 접수한 로컬 저장은 순서대로 끝내고, 브라우저 연결이 끊겨도 커밋과 필요한 화면 캐시 갱신을 완료한다. 종료 시 저장을 먼저 대기한 뒤 관련 서비스와 DB를 닫는다.
- 키·등급 변경의 캐시 갱신은 HTTP 전용 후처리에서 공통 작업으로 이동했다. 직접 함수 호출도 같은 후처리를 수행한다.
- 연결 확인 시작 후 키가 바뀌거나 더 최신 확인이 시작됐다면 늦은 결과가 현재 설정의 `lastCheck`를 덮어쓰지 않는다. 취소된 확인도 실패 결과로 저장하지 않는다.
- 공개 카탈로그 응답은 연결 도달 확인이며 개별 모델에 대한 키 권한 검증은 아니다. 화면 안내와 반환 note에서 이 차이를 유지한다.
- 설정 저장 후 관련 화면 갱신만 실패하면 503 `error.committed:true`를 반환한다. 화면은 저장 상태를 다시 읽고 경고를 보존해 중복 키 입력이나 잘못된 미저장 상태를 피한다.
- 초기 설정 조회 실패 시 저장을 비활성화하고 재시도를 제공한다. 다운로드 설정의 부가 폴더 조회가 늦어져도 이미 읽은 설정을 막지 않으며 화면 이동 후의 낡은 응답을 적용하지 않는다.

## 검증·후속 순서

새 검사는 격리된 DB·가짜 공급자를 사용하며 HTTP와 직접 호출의 동일 동작, 허용 동작 제어, 키 비노출, 저장 실패 원자성, 로그 이어 읽기, 취소·종료 대기, 화면 실패 복구를 검증한다. 실제 자산·설정을 바꾸거나 외부에 게시하지 않는다.

- 전체 `node --test --test-concurrency=8 tests/*.test.mjs`: **3,523개 중 3,521개 통과, 실패 0개, 기존 조건부 건너뛰기 2개**, 58.9초. 로그: `.development/legacy/tmp/tasks-settings-all-tests-final.log`.
- 마지막 ‘이미 접수된 Comfy 등록의 활성화 완료’ 보강 후 관련 설정·제어·종료·화면 검사를 다시 실행해 **104개 모두 통과**했다. 이 중 Components 설정 검사 6개는 신뢰된 등록 콜백과 신규 공개 설정 접수 중단을 구분한다. 로그: `.development/legacy/tmp/tasks-settings-final-focused.log`.
- 최초 기본 동시 실행량의 전체 검사에서는 기존 Windows 콘솔 builtin 중단 테스트 하나가 shell 재시작 횟수에서 실패했다. 단독 Console 14개는 통과했고, 이전 검증과 같은 동시 실행 8개로 전체 검사 두 번 모두 통과했다. 명령 echo와 builtin 대기 진입의 경합·부하 민감성이 의심되지만 원인을 확정하지 않았으며, 이번 작업에서 콘솔 코드나 검사를 변경·제외하지 않았다. 초기 기록: `.development/legacy/tmp/tasks-settings-all-tests.log`, 단독 기록: `.development/legacy/tmp/tasks-settings-console-recheck.log`.
- 실제 서버에서 Tasks 목록과 공통 조회의 동일 결과, GET/HEAD, 브라우저·PC 설정 범위, 보조 모델 표시 기존/신규 주소 동일 값을 확인했다. 기존 6,365자 작업 로그를 새 API로 100자씩 이어 읽었다. 기록: `.development/legacy/tmp/tasks-settings-live-verified.json`.
- 별도 검증 탭에서 Tasks 상세, General·Civitai·Downloads 저장 상태, 과거 작업 상세의 `View log` 펼침을 확인했다. 연결 설정 화면: `.development/legacy/tmp/tasks-settings-connection-verified.png`. 실제 사용자 키·다운로드 경로·등급·표시 설정을 변경하지 않았다.
- 정상 재시작 전후 Civitai 설정·매칭·버전·동기화 큐·동의·제어 상태, Updates 146개·미디어 72개의 내용 해시와 모델 폴더 23개·모델 664개의 ID·해시·파일 signature를 대조해 동일함을 확인했다. 보조 모델 표시 `auto / activated:true / visible:true`도 같다. 기록: `.development/legacy/tmp/tasks-settings-before.json`, `.development/legacy/tmp/tasks-settings-after.json`, `.development/legacy/tmp/tasks-settings-navigation-before.json`.
- 실행 중이던 **MyComfyUI**를 동일 저장 프리셋·메모리·출력·실행 옵션으로 복구했고 AWIW 소유 프로세스가 실행 중이며 생성 대기열은 비어 있다. 기록: `.development/legacy/tmp/tasks-settings-comfy-restored.json`. GPU 생성·다운로드·외부 게시를 수행한 검증은 아니다.
- 변경 파일 구문 검사와 `git diff --check` 통과. 전체 생성 속도나 앱 로딩 시간의 성능 개선을 주장하는 벤치마크는 아니다.

다음은 **AWIW 공통 작업과 Comfy 자체 API·사용 가능한 MCP 구현의 관계를 확인**하는 단계다. 공식 내장 기능인지 별도 서버·확장인지, 워크플로 생성·실행·대기열·로그의 소유권과 호출 범위를 실제 구현에 맞춰 구분한 후 연결 방향을 정한다. 이후에 최근 Composer·Assets의 방향과 기능 개선을 평가한다.
