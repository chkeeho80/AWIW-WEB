# Comfy 업데이트 확인·설치 변경을 제공하는 AWIW 자체 MCP

2026-10-02. AWIW MCP 0.16.0에 도구 5개를 추가한다. 기존 UI/API의 관리 owner, 검토 계획, 실행 잠금, 복구, 관리 작업 저장소를 공유한다. Comfy 자체 MCP를 연결하거나 별도 설치 엔진을 만드는 기능이 아니다.

## 권한과 호출

기본 카탈로그는 64개다. 새 원격 확인과 설치 변경 권한을 각각 켜야 변경 도구가 나타난다. 기존 12개 권한도 유지하며, 총 14개 권한을 모두 켜면 114개다.

| 도구 | 권한 | 입력과 결과 |
| --- | --- | --- |
| `awiw_comfy_management_review_get` | 기본 조회 | `environmentId`, `planId`. 정확한 대기 검토 또는 접수된 작업의 보관 영수증 조회 |
| `awiw_comfy_management_update_check` | `--allow-comfy-update-check` | `environmentId`. 공식 공급자·고정 Git fetch로 새 비교를 수행하고 확인 시각, 상태별 개수, 오류·상한 여부 반환 |
| `awiw_comfy_management_review` | `--allow-comfy-maintenance` | 환경과 아래의 명명된 작업. 대상·변경 의도·복구 비용·주의사항을 담은 `planId`/`reviewDigest` 반환 |
| `awiw_comfy_management_apply` | `--allow-comfy-maintenance` | 환경, 정확한 `planId`, `reviewDigest`. 실행 보호·검토 증거를 다시 확인한 후 기존 owner가 작업을 접수 |
| `awiw_comfy_management_job_cancel` | `--allow-comfy-maintenance` | 환경, 정확한 `jobId`. MCP 검토에 묶인 취소 가능한 관리 작업만 협력 취소 요청 |

캐시된 비교 조회는 기존 `awiw_comfy_management_read`를 사용한다. 새 확인은 원격 요청과 Git 객체/FETCH_HEAD 갱신을 수행하므로 조회 권한에 포함하지 않는다. 결과의 `stateCounts`는 available/current/ahead/diverged/unknown/excluded/failed를 구분한다. `hasErrors`와 확인 시각을 확인한 뒤 개별 노드 정보는 기존 페이지 조회로 읽는다. 총 513개(Core 1개+노드 512개)에 도달하면 `rowsTruncated:true`를 보수적으로 표시한다. 전체 공급자 이력을 나타내는 카운트가 아니다.

검토·접수만 필요하면 다음처럼 새 확인 권한 없이 시작할 수 있다.

```powershell
node mcp/stdio.mjs --url http://127.0.0.1:4173 --allow-comfy-maintenance
```

## 허용된 검토 작업

| `kind` | 추가 입력 |
| --- | --- |
| `core-update` | 선택적 `runInstallScript` |
| `nodes-update` | 정확한 설치 ID `nodeIds` 1~32개, 선택적 `runInstallScript` |
| `node-enable`, `node-disable`, `node-remove` | 정확한 설치 ID `nodeId` |
| `node-restore` | 보관된 성공 삭제 작업의 `jobId` |
| `node-dependencies` | 선택적 `nodeId`; 생략하면 Core |
| `node-registry-install` | 공식 Registry의 `packageId`, 정확한 숫자 `major.minor.patch` 버전, 선택적 `runInstallScript` |

`runInstallScript` 기본값은 false다. true를 골라 검토한 경우에도 실제 install.py가 있을 때만 실행한다. Git URL, 로컬 경로, 실행 파일, 명령, 임의 대상 이름, launch/diagnostic/raw git-update는 입력에 없다. Python 의존성 설치와 빌드 코드는 선택한 변경 작업의 일부이며 일반 셸 명령 기능으로 제공하지 않는다.

검토는 원격 Git/Registry 아카이브를 읽거나 기존 Python 패키지 정보를 확인할 수 있다. 의존성 설치·패키지 실행은 apply에서 한다. 설치 노드 ID는 최신 재고에서 정확히 찾으며 UI/API가 발급한 일반 계획에는 MCP 적용 권한을 소급해 붙이지 않는다.

## 검토 증거와 복구

서버는 기존 계획의 환경·경로·revision·요구 파일·아카이브 등 전체 증거와 요청을 SHA-256 digest로 묶는다. 결과에는 최대 32개 정확한 대상과 설치/예정 버전·revision, source/dependency/install.py 변경 의도, 재시작 필요 여부, 소스 복구 개수, Python 복구 파일·바이트 수와 유지할 런타임 패키지 개수를 제공한다. Registry 검토에는 아카이브 SHA-256, 압축/해제 바이트, Registry 선언 의존성·검토한 requirements 파일·manifest 개수도 포함한다. 이 값은 pip가 설치할 전체 패키지 개수와 다르다. 경로·명령·원격 URL·요구 파일 원문은 이 요약에 없다.

주의사항은 알려진 비밀 패턴·경로·URL을 제거하며 최대 32개, 각 JSON 문자열 768바이트로 제한한다. 검토 설명이 이 상한 때문에 잘리면 `reviewComplete:false`이고 apply를 거절한다. 응답은 MCP 측에서도 환경·계획·digest·대상·kind와 허용 필드를 다시 확인한다. 공급자 문구는 지시가 아닌 원자료다.

Comfy가 실행 중이거나 콘솔/관리 작업이 진행 중이면 기존 보호를 따른다. 업데이트 검토는 실행 중에도 가능하지만 적용은 중지 상태에서만 가능하다. Registry 설치와 업데이트는 검토한 root/패키지/`custom_nodes`의 실제 위치·디렉터리 정체성을 재검사한다. 같은 revision의 폴더로 바꾸거나 junction으로 다른 위치를 가리켜도 적용·복구를 차단한다. 노드 활성화·비활성화·삭제·복구도 검토한 설치/백업 경계와 목적지 부재를 접수와 최종 이동 시 다시 확인한다. Registry는 활성·비활성 이름과 Windows 대소문자 충돌을 검토·접수·최종 게시 시 모두 확인한다.

Python 변경은 기존 전용 가상환경 복구 사본과 런타임 버전 보존 규칙을 사용한다. 백업·pip·복구 전에도 가상환경과 상위 폴더가 검토한 설치 안에 있는지 재검사한다. Linux 가상환경의 정상적인 Python 실행 파일 심볼릭 링크는 허용한다. 소스는 기존 복구 참조/백업을 사용한다. install.py가 외부 파일·서비스에 일으킨 효과까지 되돌린다는 보장은 없다. 취소는 요청이며 긴 fetch/복사/패키지 작업이 즉시 멈춘다는 뜻이 아니다. 최종 job status/recovery와 필요할 경우 명시적 기존 로그 조회로 확인한다.

## 응답 유실과 보관 범위

대기 검토는 10분 후 또는 AWIW 재시작 시 만료된다. 최대 100개를 기존 plans Map에서 관리한다. 적용 접수 때 `planId`/digest/검토 요약을 기존 관리 jobs에 함께 저장한 후 실행한다. 영수증은 기존 **전체 환경 합계 최근 100개 작업** 안에서 유지한다. 일반 관리 작업 목록의 환경별 40개 창과 다르다.

같은 환경의 접수된 `planId`/digest로 apply를 다시 호출하면 기존 작업 상태만 반환하고 설치를 반복하지 않는다. 동일한 동시 요청도 같은 작업으로 합친다. 서버 재시작 뒤 interrupted/failed/complete 작업도 새 실행을 만들지 않는다. 응답을 놓쳤으면 먼저 같은 `planId`로 `review_get`을 읽는다. 재시도하려고 새 검토를 만드는 행동은 새로운 변경 요청이므로 기록과 설치 상태를 확인한 뒤 별도로 결정해야 한다. 보관 창 밖의 영수증이 없다고 이전 작업 실패가 증명되지는 않는다.

HTTP 대기 취소는 접수한 작업을 취소하지 않는다. 작업을 멈추려면 허용된 `job_cancel`을 명시적으로 요청하고 최종 결과를 확인한다. 종료 시 기존 서비스가 접수한 검토·확인·접수·실행을 정리하고 저장한다.

전용 경로는 `/api/comfy/environments/:id/management/mcp/update-check`, `/review`, `/reviews/:planId`, `/apply`, `/jobs/:jobId/cancel`이다. review 조회만 GET, 나머지는 POST다. 알 수 없는 body/query 필드는 거절한다. 기존 UI 경로·응답은 유지한다.

## 검증과 완료 범위

이번 범위는 새 원격 확인과 위 8종 변경 검토·접수·영수증·취소다. 환경/Setup/프리셋 편집, 노드 팩, 진단·콘솔 전용 도구, 임의 Git/로컬 소스 설치는 포함하지 않는다. [고정 범위 목록](mcp-coverage-checklist-2026-10-02.md)을 따른다.

전체 회귀 검사는 4,110개 중 **4,107 통과, 실패 0, 건너뜀 3**이다. 건너뛴 검사는 Windows 계정의 파일 심볼릭 링크 생성 권한이 필요한 2개와 Unix 전용 가상환경 검사 1개다. 마지막 digest 증거 변경 후 관련 backend/MCP/공식 SDK 검사는 36/36 통과했다. 관리 경계·기존 복구를 묶은 추가 검사는 101 통과, 실패 0, 같은 파일 심볼릭 링크 검사 1개 건너뜀이다.

임시 설치에서는 노드 비활성화·활성화·삭제·복구, 이전 UI 계획/잘못된 digest/환경 거절, 동시·응답 유실·서버 재시작 후 동일 작업 회수, 저장 실패, 취소와 종료 처리를 확인했다. 실제 파일·Git fixture는 검토 후 root/custom_nodes/가상환경/백업 상위 폴더를 junction으로 바꾸거나 목적지를 먼저 만드는 상황에서 변경을 막는지 검사했다. 원격 Git/Registry/패키지 명령은 테스트 공급자를 사용했다.

실제 AWIW 서버를 재시작한 뒤 공식 SDK의 legacy/modern 프로토콜에서 MCP 0.16.0, 기본 64개·전체 권한 114개 등록과 조회를 확인했다. 새 업데이트 확인은 실제 Core 1개·노드 7개를 비교하고 오류 없이 끝났으며, 기존 캐시 조회에도 같은 확인 시각이 반영됐다. 설치 소스의 HEAD/branch/변경 상태와 기존 설정 파일 6개·DB 테이블 7개의 내용은 보존됐다. 사용자 Comfy 설치 업데이트·의존성 설치는 검증 목적으로 실행하지 않았고 ComfyUI는 기존 중지 상태를 유지했다.

로컬 검증 기록은 `.development/legacy/tmp/comfy-maintenance-mcp-all-final-tests.log`, `.development/legacy/tmp/comfy-maintenance-backend-final-freeze.log`, `.development/legacy/tmp/comfy-maintenance-mcp-live-check.json`, `.development/legacy/tmp/comfy-maintenance-preservation-after.json`에 있다. `git diff --check`와 새 모듈·테스트 파일의 공백/충돌 표식 검사도 통과했다.
