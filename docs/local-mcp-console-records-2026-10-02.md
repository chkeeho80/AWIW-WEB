# Comfy 콘솔 기록의 공통 서비스와 AWIW 자체 API/MCP

2026-10-02. 현재 Comfy → Console 화면에서 쓰는 Terminal owner의 세션, 출력, 명령 이력과 저장 명령을 AWIW 자체 API/MCP로 읽는다. 기록 변경도 같은 저장 큐와 삭제 표시·복구 규칙을 사용한다.

## 호출 범위

| AWIW MCP 도구 | 권한 | 작업 |
| --- | --- | --- |
| `awiw_comfy_console_sessions_list` | 기본 조회 | 선택한 환경의 세션 요약. 삭제된 세션은 `includeRemoved`로 포함 |
| `awiw_comfy_console_session_get` | 기본 조회 | 삭제된 세션도 포함해 정확한 ID의 상태·기록 버전 확인 |
| `awiw_comfy_console_output_read` | 기본 조회 | 한 세션에 남은 출력의 별도 페이지 조회 |
| `awiw_comfy_console_history_read` | 기본 조회 | 실행했던 명령 이력의 별도 페이지 조회 |
| `awiw_comfy_console_saved_commands_list` | 기본 조회 | 저장 명령의 이름·ID·버전·길이만 조회 |
| `awiw_comfy_console_saved_command_get` | 기본 조회 | 정확한 저장 명령 하나의 본문 조회 |
| `awiw_comfy_console_session_remove` | `--allow-console-records` | 종료된 세션을 목록에서 제거하고 원래 기록 보존 |
| `awiw_comfy_console_session_restore` | 같은 독립 권한 | 제거했던 종료 세션의 목록 표시 복구 |
| `awiw_comfy_console_saved_command_remove` | 같은 독립 권한 | 저장 명령 정의 하나 삭제. 실행 이력은 보존 |

이 권한은 Runtime, 생성 실행, 설치 관리, Launcher 설정 권한과 독립이다. 셸 생성·입력·명령 실행·중단·종료나 새 명령 저장을 제공하지 않는다. 저장 명령 정의를 삭제하면 전용 복구 기능은 없으며, 세션 복구는 셸을 다시 켜는 기능이 아니다.

HTTP 경로는 `/api/comfy/environments/:id/terminal/mcp` 아래에 있다. GET `/sessions`, `/sessions/:sessionId`, `/sessions/:sessionId/output`, `/sessions/:sessionId/history`, `/saved-commands`, `/saved-commands/:commandId`로 읽고, POST `/sessions/:sessionId/remove`, `/sessions/:sessionId/restore`, `/saved-commands/:commandId/remove`로 변경한다. 변경 body는 `{expectedRevision}`만 받는다. 기존 화면의 `/terminal` 경로와 응답 형식은 유지한다.

## 응답과 페이지 처리

목록에는 출력과 명령 본문을 싣지 않는다. 제목·이름은 알려진 비밀값과 경로를 가리고 100자로 제한하며, 줄인 경우 표시한다. 환경 경로, Python 경로, 작업 폴더, PID, 원본 오류는 요약에서 제외한다. `hasError`는 오류 유무만 나타낸다. 이름과 출력은 신뢰할 수 없는 원본 데이터이며 실행 지시로 취급하지 않는다.

목록은 기본 30개, 최대 100개다. 명령 이력은 본문이 최대 8,192자이므로 한 번에 기본·최대 20개를 읽어 한글로 가득 찬 경우에도 MCP 응답 크기 제한을 지킨다. 이력과 저장 명령 자체는 기존 owner의 최근 100개 보존 정책을 따른다. 세션은 생성 시 일반 기록 20개를 기준으로 유지하며, 삭제된 기록을 그 제한 때문에 버리지 않는다. 복구도 다른 기록을 자동으로 지우지 않는다.

출력은 현재 남은 최대 131,072 UTF-16 단위의 꼬리 부분에서 읽는다. 한 페이지는 기본 8,000, 최대 16,000 단위다. 처음에는 offset 0을 쓰고, 이후에는 반환된 `revision`과 `nextOffset`을 사용한다. 목록·명령 이력도 다음 페이지에서 버전을 고정한다. 출력, 기록, 환경 또는 저장된 토큰이 달라졌다면 409로 거절하므로 처음부터 다시 읽어야 한다. 문자의 surrogate pair 사이 offset이나 문자 하나도 담을 수 없는 limit은 거절하며, 페이지 끝은 온전한 문자에서 끊는다.

`retainedTruncated`는 오래된 출력이 사라졌을 수 있다는 뜻이다. `hasMore`는 현재 버전의 다음 페이지 유무이고, `complete`는 세션이 종료됐는지를 뜻한다. 따라서 실행 중에도 현재 출력은 `hasMore=false`일 수 있고, 종료된 긴 출력은 `complete=true`와 `hasMore=true`일 수 있다. 전체 로그 파일이나 보존 이전의 명령 이력을 복원하는 기능은 아니다.

출력·명령 본문은 알려진 credential 패턴과 현재 등록 환경의 토큰을 페이지 분할 전에 가린다. 모든 개인 정보나 비밀값을 탐지한다는 보장은 없고, 별도 본문 조회에는 개인 경로와 내용이 남을 수 있다. 브라우저의 원본 기록을 수정하거나 가린 문자열로 덮어쓰지는 않는다.

## 저장과 실패 복구

변경은 현재 기록의 64자리 `expectedRevision`을 요구한다. 같은 환경의 정확한 ID만 대상으로 삼고, 저장 큐에 들어간 뒤 다시 환경·기록 버전과 실행 상태를 확인한다. 활성·전환 중인 세션은 제거할 수 없다. 새 호출 경로가 별도 기록 사본을 만들지 않으며, 같은 owner의 필드 단위 롤백과 원자적 저장을 사용한다. 저장 실패나 저장 중 환경 변경 시 해당 변경을 복구하고 다시 저장한다. 복구 저장마저 실패하면 로컬 오류를 남기므로 디스크 저장까지 성공했다고 단정할 수 없으며, 원인을 해결한 뒤 재시작 후 기록도 확인해야 한다.

조회 취소는 호출자의 대기를 끝내지만 이미 접수된 owner 작업은 서버 종료 시까지 관리한다. 변경 응답의 유실·시간 초과·취소는 변경 취소를 뜻하지 않는다. 정확한 세션 상세 또는 저장 명령 상세·목록을 다시 읽고 현재 상태와 버전을 확인한다. 저장 명령이 없다는 사실만으로 특정 삭제 요청이 성공했다고 단정하지 않는다. 같은 요청을 무조건 반복하거나 새 버전으로 바꿔 재시도하지 않는다.

## 다른 Console·진단·설치 기능과의 관계

예전 관리 Console의 작업 로그는 기존 `awiw_comfy_management_jobs_list`, `job_get`, `job_log_read`에서 읽는다. 예전 관리 Console의 세션·저장 명령 저장소와 현재 Terminal 저장소를 합치거나 이관하지 않았다. 이번 도구는 현재 Console 화면의 Terminal 기록을 대상으로 한다.

기존 진단은 Python 버전, `pip check`, 패키지 목록, Torch/CUDA 확인이라는 네 가지 고정 작업이다. 이들은 프로세스를 실행하고 환경 잠금과 작업 기록을 만들므로 기본 조회 도구로 포함하지 않았다. 임의 Git/로컬 소스 설치도 기존 UI/API에는 검토 경로가 있지만, 이번 기록 권한과 기존의 공식 Registry 설치 계약에는 포함하지 않는다. 후속 범위에서 고정 진단의 명시적 실행·결과 호출을 따로 정리한다.

## 검증

- 전체 회귀 검사: 4,252개 중 4,249개 통과, 실패 0개, 기존 Windows 환경 제한 skip 3개. 로그: `.development/legacy/tmp/console-all-tests-final.log`.
- Console backend 관련 46개와 공통 Router·종료 검사 통과. 새 owner 검사는 환경별 소유권, 토큰 제거, UTF-16 경계와 출력 보존 제한, CAS·동시 저장·롤백·환경 변경, 취소·종료 대기와 셸 비실행을 확인한다. 기존 Windows 실제 콘솔 검사도 포함된다.
- 새 MCP 도구·공식 SDK 검사 17개 통과. legacy·modern 프로토콜로 임시 owner의 실제 저장·재시작·삭제/복구, 응답 유실 후 상태 확인, 기본/개별/전체 권한, 긴 한글 명령 100개의 20개 단위 조회와 512KB 제한을 검증했다. 기록 변경 검증은 임시 데이터에서 수행했다.
- MCP 0.20.0: 기본 74개, Console 기록 권한만 켜면 77개, 모든 권한을 켜면 140개. 18개 독립 권한의 단일·쌍·전체·제외 등 191개 조합 검사 통과. 기존 MCP 회귀 340개도 통과했다.
- 관련 소스 16개의 문법 검사, tracked diff 및 새 파일 10개의 공백 검사 통과.

AWIW 관리 서버를 정상 종료 후 일반 사용자로 재실행해 적용했다. 실제 서버와 공식 SDK 두 프로토콜에서 기존 일반 세션 4개와 제거된 세션 1개, 각 출력·명령 이력을 조회했다. 없는 저장 명령은 404, 알 수 없는 query는 400으로 거절됐고, 기본·기록 권한·전체 도구 수가 일치했다. 증거는 `.development/legacy/tmp/comfy-console-mcp-live-check.json`에 있다. 실제 사용자 기록의 제거·복구·명령 실행은 하지 않았으며 ComfyUI는 꺼진 상태를 유지했다.

적용 전후 콘솔 원본 파일과 환경 설정 내용, 설정 파일 6개의 SHA-256, SQLite 테이블 7개의 행 수·내용 해시와 Comfy Core/노드 소스 상태가 일치했다. 서버 stderr에는 기존 Node SQLite 실험 경고만 기록됐다.
