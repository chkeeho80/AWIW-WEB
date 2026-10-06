# Launcher 프리셋: AWIW 자체 API/MCP

2026-10-02. Launcher의 기존 Runtime owner에 프리셋 상세·검증·저장·선택·기본값·삭제 작업을 연결했다. 화면과 MCP는 같은 환경 잠금, 설정 검증, 원자적 저장 및 종료 처리를 사용한다. 별도의 프리셋 저장소나 프로세스 관리 엔진을 만들지 않는다.

이 문서의 버전·도구 수·검증 결과는 이 단계의 `0.17.0` 기록이다. 이후 환경/Setup 단계는 `0.18.0`이며 [현재 제공 범위와 검증](local-mcp-environments-setup-2026-10-02.md)에 따로 기록했다.

## 제공 범위

MCP 서버 버전은 `0.17.0`이다. 기본 도구는 66개이고, `--allow-launcher-presets`만 켜면 70개다. 기존 `--allow-runtime-control`만 켜면 69개이며, 15개 범위를 모두 켜면 120개다. 프리셋 변경 권한과 ComfyUI 프로세스 제어 권한은 각각 독립적이다.

실행 중인 AWIW 서버를 대상으로 조회만 제공하려면 `node mcp/stdio.mjs --url http://127.0.0.1:4173`를 사용한다. 프리셋 변경을 허용할 때만 `--allow-launcher-presets`를 추가한다. 이 옵션은 AWIW 앱이나 ComfyUI를 시작하지 않는다. 실제 외부 클라이언트의 연결 설정은 자동으로 수정하지 않았다.

| AWIW MCP 도구 | 동작 | 권한 |
| --- | --- | --- |
| `awiw_runtime_preset_get` | 정확한 프리셋 ID의 이름·설정·revision·설치된 CLI 옵션 지원 여부 조회 | 기본 조회 |
| `awiw_runtime_preset_preview` | revision을 확인하고 다섯 가지 설정의 변경안을 기존 Launcher 검증기로 검사 | 기본 조회, 저장·실행 없음 |
| `awiw_runtime_preset_save` | 기존 사용자 프리셋 수정 또는 정확한 기본 프리셋으로부터 새 프리셋 생성 | `--allow-launcher-presets` |
| `awiw_runtime_preset_select` | 현재 선택 변경 | `--allow-launcher-presets` |
| `awiw_runtime_preset_default` | 기본 프리셋 및 현재 선택 변경 | `--allow-launcher-presets` |
| `awiw_runtime_preset_delete` | 사용자 프리셋 하나 삭제 및 선택·기본값 복구 | `--allow-launcher-presets` |

기존 `awiw_runtime_presets_list`로 환경별 정확한 프리셋 ID를 찾는다. 내장 `default` 프리셋은 복사의 기준으로 쓸 수 있고 선택·기본값으로 지정할 수 있지만 덮어쓰거나 삭제할 수 없다. 성공한 저장은 화면과 같이 저장된 프리셋을 선택한다. 환경당 사용자 프리셋은 최대 40개이고 이름은 대소문자 구분 없이 중복을 막는다.

HTTP 경로의 공통 접두사는 `/api/comfy/environments/:environmentId/launch-options/mcp/presets`다. 상세는 `GET /:presetId`, 나머지는 각각 `POST /preview`, `/save`, `/select`, `/default`, `/delete`다. POST 본문에는 `environmentId`를 넣지 않으며, 환경은 경로로만 지정한다. 쿼리와 알 수 없는 본문 필드는 거부한다. 기존 브라우저 Launcher API도 계속 같은 Runtime owner를 사용한다.

## 설정과 검증 의미

편집 가능한 `settings`는 아래 다섯 가지다. 생략한 설정과 기존 비공개 필드는 원본 값을 보존한다. 이름만 바꾸거나 복사할 때는 빈 `settings`를 사용할 수 있다.

| 필드 | 허용 값 |
| --- | --- |
| `memory` | `automatic`, `normal_vram`, `high_vram`, `conserve_vram`, `no_vram`, `cpu`, `gpu_only` |
| `manager` | `disabled`, `enabled`, `background`, `legacy` |
| `attention` | `automatic`, `sage`, `flash`, `pytorch`, `split`, `quad`, `ck` |
| `previewMethod` | `default`, `auto`, `taesd`, `latent2rgb`, `none` |
| `disableSmartMemory` | boolean |

`previewMethod`는 ComfyUI 0.38 적용 단계에서 추가했다. 기존 프리셋에 없는 값은 `default`로 읽으며 CLI 인자를 추가하지 않는다. 기존 고급 인수의 `--preview-method`도 유지한다. 전용 설정을 명시하면서 같은 고급 인수를 남기면 실행 전에 충돌을 안내한다. `auto`는 가벼운 Latent RGB 미리보기이며, `taesd`는 설치된 계열별 Tiny VAE decoder를 사용한다. 이 옵션은 최종 저장 이미지의 VAE를 바꾸지 않는다.

출력 폴더·모델 폴더·추가 모델 경로 YAML·고급 인수와 기존 알 수 없는 설정은 보존한다. 응답에는 그 값 대신 설정 존재 여부 및 YAML 개수만 나온다. MCP 입력으로 경로·명령·실행 파일·스크립트·임의 인수를 받지 않는다. 이름은 최대 100자이며 공백만 있는 값, 제어 문자, 형식 제어 문자, 잘못된 Unicode를 거부한다. 저장된 값도 동일한 응답 경계에서 검사한다.

상세 조회는 설치된 `comfy/cli_args.py`를 텍스트로 읽어 옵션 지원 여부를 확인한다. Python이나 패키지 코드를 실행하지 않는다. `capabilities.dependencyCheck`는 `not-performed`이며 옵션 지원이 Python 의존성 설치·VRAM 적합성·실제 생성 성공을 보장하지 않는다. 미리보기는 기존 Launcher 검증기를 통과한 변경안과 제한된 경고만 반환하며 원래 revision을 유지한다.

## 저장 경합과 불확실한 응답 복구

변경과 미리보기는 상세 조회가 반환한 64자리 SHA-256 `expectedRevision`을 사용한다. revision은 해당 환경의 전체 프리셋 상태·선택·기본값·비공개 설정과 환경 연결 및 설치 식별 정보를 포함한다. 다른 화면에서 설정하거나 환경을 교체하면 오래된 revision은 409로 거부한다.

새 프리셋 생성은 `mode: create`, `basePresetId`, `expectedRevision`, 호출자가 만든 소문자 UUID `requestId`, `name`, `settings`를 받는다. 저장 후 `requestId`가 지속적인 새 `presetId`가 된다. 기존 수정은 `mode: update`, `presetId`, `expectedRevision`, `name`, `settings`를 받는다. 두 형태를 섞으면 거부한다.

클라이언트 대기가 취소되거나 응답을 잃어도 받아들인 저장은 마무리될 수 있다. 새 생성은 원래 `requestId`를 `presetId`로 조회해서 확인한다. 확인 없이 생성 요청을 반복하거나 새 UUID로 다시 만들지 않는다. 같은 UUID를 다시 생성하면 409이며 자동 재실행 계약은 아니다. 수정·선택·기본값은 해당 ID를, 삭제는 해당 ID와 프리셋 목록을 함께 다시 조회한다. 저장 후 응답 생성이 실패한 경우에도 먼저 조회로 확인한다.

변경안은 기존 환경 잠금 안에서 검증·저장한다. 검증 대기, 저장 대기, 원자적 파일 교체 전후에 환경 식별 정보를 확인한다. 저장 실패 전에 메모리를 먼저 갱신하지 않는다. 환경 교체가 파일 저장과 경합하면 직전 성공적으로 저장된 정확한 바이트를 복구하고 오래된 변경안을 공개하지 않는다. 종료는 이미 받아들인 작업이 끝난 뒤 저장소를 닫는다.

프리셋 편집은 현재 실행 중인 세션의 설정·명령·실행 ID를 바꾸거나 프로세스를 시작·종료하지 않는다. 실행 중인 세션이 사용한 프리셋을 삭제하면 그 세션의 재시작은 프리셋 부재로 거부될 수 있다. 시작·정지·재시작은 기존 Runtime 도구의 범위다.

## 모듈과 검사

- `backend/comfy-launcher-preset-operations.mjs`: 입력·revision·변경 작업. 기존 Runtime 소유 상태와 환경 잠금을 사용한다.
- `backend/comfy-launcher-preset-projections.mjs`: 제한된 상세·검증·삭제 결과.
- `backend/comfy-launcher-preset-mcp-http.mjs`: HTTP 경로·메서드·본문 경계.
- `mcp/launcher-preset-tools.mjs`, `mcp/launcher-preset-projections.mjs`: MCP 계약과 결과 재검사.
- `mcp/scopes.mjs`: CLI·stdio·서버의 변경 권한 목록을 한 곳에서 관리한다.

권한 검사는 15개 범위의 단독·모든 범위·하나씩 제외·모든 두 범위 조합을 포함한 137개 구성을 사용한다. 기존 지수적으로 커지던 전체 조합 검사를 줄이면서 모든 도구의 기본 제공·권한 분리·중복 등록, 모든 권한의 독립성과 전체 활성화 구성을 확인한다. 32,768개의 모든 조합을 검사한다는 의미는 아니다.

독립된 임시 저장소에서 두 공식 SDK 프로토콜의 저장·조회·삭제, 원본 비공개 설정 보존, 응답을 잃은 생성의 재시작 후 복구, 저장·환경 교체 경합, 종료 대기와 실패 복구를 검사한다. 가짜 소유 프로세스를 실행한 검사에서는 프리셋 변경 전후 현재 세션의 실행 설정·명령·provenance·spawn/stop 수가 유지됨을 확인한다. 사용자 설치와 프리셋은 이 변경 검사에 사용하지 않는다.

최종 검증 결과:

- Launcher 프리셋·Runtime·서비스 소유권·권한·기존 Settings/Execution 프로토콜 관련 검사 **101개 통과, 실패·skip 0개**. 기록: `.development/legacy/tmp/launcher-preset-related-tests-final.log`.
- 전체 회귀 검사는 **4,141개 중 4,137개 통과·1개 실패·3개 skip**. 새 계약과 기존 MCP 검사는 통과했다. 실패는 기존 Radio 노드의 malformed stdout 오류 이후 임시 `stderr.log` 삭제에서 발생한 Windows 파일 잠금 `WinError 32`이며 단독 재검사에서도 재현했다. 해당 Radio 코드는 이번 단계에서 변경하지 않았고, 잠금 주체는 로그만으로 특정하지 못했다. 전체 검사 통과로 간주하지 않으며 별도 정리 안정화가 남는다. 기록: `.development/legacy/tmp/launcher-preset-mcp-all-tests-final.log`, `.development/legacy/tmp/launcher-preset-existing-tests-rerun.log`.
- skip 3개는 Windows에서 사용할 수 없는 Unix venv symlink 검사와 현재 계정의 파일 symlink 생성 제한 두 건이다.
- 실제 AWIW 서버를 정상 종료 후 일반 사용자로 다시 실행했다. 공식 SDK legacy 및 `2026-07-28` 연결에서 `0.17.0`, 기본 66개를 확인했다. 기존 `MyComfyUI` 상세 및 변경 없는 미리보기는 성공했고, 없는 프리셋 404·오래된 revision 409·임의 인수 입력 거부를 확인했다. 프리셋/실행/전체 범위 도구 수는 각각 70/69/120개다. 실제 사용자 프리셋 저장과 ComfyUI 실행은 0회다. 기록: `.development/legacy/tmp/launcher-preset-mcp-live-check.json`.
- 적용 전후 설정 파일 6개 및 DB 테이블 7개의 해시가 일치했고 Comfy 설치 소스·노드 상태도 유지됐다. ComfyUI는 정지 상태를 유지했고 브라우저·캔버스를 새로고침하지 않았다. 기록: `.development/legacy/tmp/launcher-preset-preservation-before.json`, `.development/legacy/tmp/launcher-preset-preservation-after.json`.
- 관련 JavaScript 문법과 diff 공백 검사는 통과했다. 실제 GPU 생성이나 새 환경 설치는 이 단계의 검증 범위가 아니다.

## 이번 단계에 포함하지 않은 작업

환경 등록·수정·삭제와 Setup 검사·등록은 다음 단계다. 현재 감사에서 동일 설치 경로의 동시 등록, 부분 수정 시 기존 설치 정보 누락, 오래된 연결 확인 결과 공개, 저장 실패·종료 경합의 보완 필요를 확인했다. 그 owner를 먼저 정리한 뒤 API/MCP 계약을 연결한다. Setup은 설치 프로그램이 아니며 검사·등록 기능이다.

AWIW 노드 팩 준비·설치 검토·적용은 별도 후속 단계다. 스크립트 가져오기, 임의 고급 인수 편집과 모델 경로 YAML 변경도 이번 계약에 포함하지 않는다. 이 문서는 Comfy 자체 MCP 연결이 아니라 AWIW 서비스의 **AWIW 자체 MCP 제공 범위**를 기록한다.

관련 목록: [API/MCP 고정 완료 범위와 남은 작업](mcp-coverage-checklist-2026-10-02.md), [기존 Launcher 실행·로그 도구](local-mcp-launcher-2026-10-01.md).
