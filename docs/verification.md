# 현재 자동 검사와 검증 범위

## 기능 검증과 원격 CI 사용량

일상적인 기능 변경은 영향을 받는 로컬 검사 파일과 필요한 품질 검사부터 실행한다. 예를 들어 `node --test --test-concurrency=2 tests/director-audio-measurement.test.mjs tests/comfy-video-audio-cues.test.mjs`처럼 관련 계약을 지정한다. 검사를 실행한 파일·범위와 아직 검증하지 않은 범위를 구분해 기록한다.

전체 Windows CI는 `.github/workflows/windows-checks.yml`의 **수동 workflow_dispatch만** 사용한다. push/PR 양쪽에서 같은 전체 검사를 자동 실행하지 않는다. 전체 JavaScript·Python CPU·린트/타입·배포본 검증 내용은 줄이지 않았으며, 통합 마무리나 배포 전 필요할 때 해당 커밋을 명시해 실행한다. 작업 브랜치의 이 설정은 main 병합 뒤 기본 브랜치에도 적용된다.

원격 실행 전 Actions 잔여량·예산을 확인한다. 소진되면 로컬 개발·검사·커밋은 계속할 수 있지만 새 원격 실행과 유료 증액은 하지 않는다. 원격 CI는 BLOCKED/NOT-RUN으로 남기고 이전 커밋의 성공을 새 커밋의 성공으로 바꾸지 않는다. 원격 CI만 생략하기 위해 저장소 공개 전환이나 self-hosted runner 설치를 임의로 하지 않는다.

2026-10-22 사용자가 확인한 Actions2000분 소진으로 후속 원격 검증은 보류했다. 기존 성공/실패 기록과 아티팩트는 보존한다.

기본 검사는 Node 24 이상에서 `npm test`로 실행합니다. JavaScript 테스트와 그 안에서 호출하는 Python 계약 검사가 포함됩니다. 테스트 통과는 실제 모델의 속도·메모리 적합성이나 결과물의 품질을 확인했다는 뜻이 아닙니다. 모델 생성·청취·이미지 확인과 외부 서비스의 실제 연결은 별도 검증으로 남깁니다.

## 실행 환경과 데이터 분리

전체 검사는 설치된 엔진·사용자 자료가 없는 별도 checkout에서 실행하는 것을 권장합니다. 일부 통합 검사는 임시 데이터 폴더를 사용해도 앱 루트의 기본 실행 환경 경로를 확인하기 때문입니다. 운영 중인 앱의 `.awiw-data`, `output`, 설치된 `runtimes`, 연결 키를 시험 폴더로 복사하지 않습니다. 로컬에서 `npm ci`를 다시 실행할 때도 운영 checkout의 `node_modules`를 교체하지 말고 이 별도 checkout에서 준비합니다.

다음은 Windows PowerShell의 예입니다. `tools/development-paths.mjs`로 안전한 작업 경로를 먼저 만들며, 생성한 자료는 `.development/runs` 아래에 모읍니다.

```powershell
node --input-type=module -e 'import {ensureDevelopmentDirectory} from "./tools/development-paths.mjs"; for (const name of ["verification", "verification/temp", "verification/data", "verification/node-data"]) await ensureDevelopmentDirectory(undefined,"runs",...name.split("/"));'
$checkRoot = Join-Path (Get-Location) '.development/runs/verification'
$env:AWIW_PREPARE_BUILTIN = '0'
$env:AWIW_DATA_DIR = Join-Path $checkRoot 'data'
$env:AWIW_NODE_DATA_DIR = Join-Path $checkRoot 'node-data'
$env:TEMP = Join-Path $checkRoot 'temp'
$env:TMP = $env:TEMP
Set-Content -LiteralPath (Join-Path $env:TEMP 'package.json') -Encoding utf8 -Value '{"private":true,"type":"commonjs"}'
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:PYTHONUTF8 = '1'
$env:AWIW_TEST_PYTHON = (Get-Command python).Source
$env:AWIW_TEST_COMFY_PYTHON = $env:AWIW_TEST_PYTHON
npm run test:ci
```

`test:ci`는 파일별 동시 실행을 2개로 제한하고 개별 검사에 120초 제한을 적용합니다. 기본 `npm test`의 검사 파일을 줄이거나 Director의 공유 기능 검사를 제외하지 않습니다. 샌드박스의 프로세스·소켓·임시 파일 권한 실패는 제품 결함과 구분해 기록하고, 해당 실패를 제외한 전체 통과라고 보고하지 않습니다.

위처럼 임시 폴더를 ESM 저장소 안에 만들 때는 그 폴더에 별도의 `type: commonjs` 경계를 둡니다. 일부 Comfy 프로세스 검사는 실제 Python 대신 CommonJS Node 코드를 `main.py`로 실행합니다. 운영체제 임시 폴더에서는 동작하지만 저장소의 `type: module`을 상속하면 `.py` 확장자 오류로 종료됩니다. 이 경우 제품 준비 시간이나 검사 대기 시간을 늘리지 않고 시험 폴더의 모듈 범위를 바로잡습니다.

## Python 전체 목록과 별도 명령

`tools/python-contracts.mjs`에 현재 `tests/*.py` 15개의 실행 경로와 의존성을 등록했습니다. 파일이 새로 생겼는데 목록에 없거나 JS 래퍼의 참조가 사라지면 목록 검사가 실패합니다.

```powershell
npm run test:python:inventory
npm run test:python:cpu
npm run test:python:native
# 기계 판독 보고서: stdout을 작업별 .development 폴더에 보관
node tools/python-contracts.mjs cpu --json
```

| 그룹 | 파일 | 의존성·실행 범위 |
| --- | --- | --- |
| CPU | 노드 저장 위치, Prompt Encoder 보존, Qwen Image 2.1, Sampler preview | 표준 Python. 이번에 기본 JS 검사와 연결한 4개 파일 |
| CPU | FLUX.3, Model Studio 로더, Prompt Generator, Sampler 정수 정밀도, Upscale core·migration, node-only verifier | 표준 Python. 기존 JS 래퍼 유지 |
| CPU | Generation Archive provenance·model-files | NumPy·Pillow. 기존 JS 래퍼 유지 |
| Native | Radio speech node | NumPy·Torch·torchaudio의 CPU 배열·가짜 음성 worker 계약. 기본 JS 래퍼는 준비되지 않은 오디오 하위 검사의 건너뜀 수를 표시 |
| Native | ACE Repaint | 기존 Comfy ACE 1.5 소스·Torch·loguru 및 번들 보정 자료를 사용하는 CPU 계약. 기본 JS 검사에 자동으로 포함하지 않음 |

CPU 13개 파일은 `tools/requirements-python-contracts.txt`의 작은 시험 의존성만 필요합니다. 별도 시험 Python에 `python -m pip install -r tools/requirements-python-contracts.txt`로 준비할 수 있습니다. 이 목록에는 Comfy·Torch·음성 엔진이나 모델이 없습니다. 기본 검사와 CPU 전용 명령을 모두 실행하면 일부 계약은 두 번 실행됩니다. 이는 목록 전체를 별도로 검증하기 위한 의도적인 중복입니다.

Native 명령은 `AWIW_TEST_COMFY_PYTHON`을 명시하지 않으면 **미준비**로 종료합니다. ACE의 Comfy 소스는 `AWIW_TEST_COMFY_ROOT`로 지정하며, 생략 시 이 checkout의 `runtimes/native/ComfyUI`를 확인합니다. 실제 엔진을 설치하거나 운영 Comfy에 HTTP 요청을 보내지 않고, 모델 가중치·GPU 추론도 실행하지 않습니다. 이미 준비된 시험 실행 환경만 사용합니다.

```powershell
$env:AWIW_TEST_COMFY_PYTHON = 'D:\TestRuntimes\Comfy\venv\Scripts\python.exe'
$env:AWIW_TEST_COMFY_ROOT = 'D:\TestRuntimes\Comfy'
npm run test:python:native
```

Python 전용 실행기는 각 파일을 별도 프로세스에서 실행하고 `unittest`의 실제 검사 수·실패·오류·건너뜀을 집계합니다. 종료 코드 **0은 선택한 모든 검사 통과**, **1은 검사 실패·목록 오류**, **2는 의존성 미준비 또는 내부 건너뜀으로 검증 미완료**입니다. `OK (skipped=...)`나 Python 실행 파일 부재를 전체 통과로 기록하지 않습니다. 아무 검사도 실행되지 않은 파일 역시 실패입니다. 일부 기존 JS 래퍼의 선택적 건너뜀은 남아 있으므로 `npm test`만으로 Native 검사를 완료했다고 판단하지 않습니다.

## Windows CI

[Windows checks](../.github/workflows/windows-checks.yml)는 push·pull request·수동 실행 시 Windows, Node 24, Python 3.12에서 다음을 수행합니다.

1. 새 runner에서 lockfile 기준 JS 의존성과 NumPy·Pillow 시험 의존성 설치
2. 공유 JavaScript 11개 파일의 lint·백엔드 두 파일과 프런트엔드 세 파일의 strict 타입 검사
3. Python 목록 및 CPU 13개 파일 실행. 미준비·건너뜀이 있으면 실패
4. 모든 기본 JS 검사와 연결된 Python 검사를 동시 실행 수 2로 실행
5. 제품 배포본 생성·manifest 검증과 별도 데이터·실행 환경 경로의 오프라인 기동 확인
6. 정적 검사 텍스트·JS TAP·Python JSON·배포 확인 보고서를 14일 보관

공식 GitHub Actions는 확인한 커밋으로 고정하고 권한은 `contents: read`만 사용합니다. 사용자 모델·연결 키·운영 자산을 업로드하지 않으며 실제 제품 배포나 외부 서비스 실행도 하지 않습니다. 별도 설치가 필요한 Native 그룹은 이 가벼운 CI에 포함하지 않습니다. Radio의 일부 표준 계약은 JS에서 실행되지만, 오디오 하위 검사 건너뜀은 로그에 명시합니다.

워크플로 파일을 추가한 것과 GitHub에서 실제 실행이 성공한 것은 다릅니다. 실제 원격 결과와 로컬 검사 결과는 실행 환경·실패·건너뜀을 함께 기록합니다. `npm run check:quality`는 기존 백엔드 검사와 2026-10-21에 분리한 프런트엔드 모듈의 검사를 함께 실행합니다. 정확한 대상과 한계는 [정적 검사 안내](javascript-checks.md)를 확인하세요.

## 2026-10-21 프런트엔드 구조 정리

필름·뮤직비디오·라디오의 UI와 전용 CSS를 처음 사용하는 시점에 읽도록 바꿨습니다. 원래 CSS 우선순위와 자산 전달·저장 작업 열기 계약, 보류 상태를 유지합니다. 영상 컴포저는 저장 데이터·설정·타임라인·화면 틀·오디오 참조를 다섯 모듈로 분리하고, 비동기 저장·서버 갱신·재생 취소의 소유권은 기존 중앙 생명주기에 남겼습니다. 상세한 역할과 유지 계약은 [프런트엔드 구조](frontend-structure.md)에 정리했습니다.

자산 CSS는 기본 구조와 Studio 표현을 나눈 두 레이어를 유지하고, 이미 뒤 규칙에 완전히 덮이는 앞 선언 7개만 제거했습니다. 밝은·어두운 테마, 목록·상세, 여섯 화면 너비를 조합한 24개 정적 브라우저 조건에서 비교한 스타일·위치·크기는 동일했습니다. 실제 자산 화면의 변경 전후 계산 스타일도 일치했습니다. 이는 모든 자산·브라우저의 시각 품질을 보장하는 주장은 아닙니다.

기존 앱에서 세 실험실 화면 진입과 영상 컴포저의 저장 목록·설정 복원을 확인했습니다. 사용자 작업을 새로 만들거나 저장하지 않았고, 서버 재시작·모델 추론·MCP 설정 변경도 하지 않았습니다. 같은 설치 커넥터의 실제 `awiw_settings_read` 호출은 변경 전후 모두 성공했습니다. 키와 OAuth 승인은 변경하지 않았습니다.

현재 안내와 과거 실행 기록을 나누면서 이동한 본문·기존 제목 앵커를 보존했습니다. 문서 링크는 `node tools/check-doc-links.mjs`로 별도 확인할 수 있습니다. 새 문서 검사 5개는 기본 JS 검사에 포함되지만, 모든 문서를 읽는 링크 명령 자체가 CI 단계에 추가된 것은 아닙니다. 외부 저장소의 로컬 조사 근거와 Git에서 제외한 증빙은 공개 checkout의 휴대 가능한 링크와 구분합니다.

전체 링크 명령은 로컬 조사 근거도 실제 파일과 대조합니다. 따라서 그 외부 저장소나 로컬 증빙이 없는 다른 checkout에서는 누락으로 종료할 수 있습니다. 이 PC의 링크 확인 결과를 새 checkout의 전체 통과로 해석하지 않습니다.

전체 로그와 브라우저·보존 증빙은 `.development/runs/structural-cleanup-2026-10-21/`에 있습니다. 이번 작업은 로컬 검증이며 GitHub에 새 커밋을 올리거나 원격 CI를 실행하지 않았습니다.

최종 전체 검사는 Node 24.19.0·파일 동시 실행 4개·개별 제한 120초로 11,377개 중 통과 11,369개·실패 0개·취소 0개·건너뜀 8개였습니다. 건너뜀은 이 Windows 계정의 심볼릭 링크 제약·Unix 전용 검사 3개와 선택적 실제 aria2 실행 파일 부재 5개입니다. 첫 전체 실행의 실패 2개는 기본 Python에 NumPy가 없어 발생했고, 기존 준비된 Python을 시험 프로세스의 `AWIW_TEST_PYTHON`으로 지정한 뒤 같은 검사를 포함한 전체 실행을 다시 통과했습니다. 패키지를 새로 설치하거나 실패 검사를 제거하지 않았습니다. 새 문서 검사 5개도 최종 전체 실행에 포함됩니다. Node 24의 최소 린트·엄격한 타입 검사도 통과했습니다. 별도 Native Python·모델 생성·배포본 재검증을 새로 완료했다는 뜻은 아닙니다.

## 2026-10-20 안정화 시점의 기준선

수정 전 체크포인트 `ce893a7`의 격리 사본을 Node 25.2.1·파일 동시 실행 2개로 검사했다. 러너 집계는 11,228개 중 통과 11,037개·실패 182개·건너뜀 9개, 약 22분 9초였다. 실패에는 부모 subtest 집계 4개가 포함된다. Director 모의 응답이 무기한 대기해 해당 자식 프로세스 하나만 종료했으므로 그 파일의 뒤 5개 검사는 집계에 없고, 완전히 무개입인 전체 기준선으로 취급하지 않는다. 당시 기본 Python에는 NumPy가 준비되지 않았다.

실패 다수는 보류된 Director의 모의 런타임·현재 계약 불일치에 있지만, 전부 낡은 검사라고 단정하지 않는다. 일부는 개시 영수증·대사 검증·프레임 그리드 등 동작을 다시 대조해야 한다. 그 밖에 자산 초기 스캔 경합과 영상 작업 복원 시 자동 저장도 별도 확인 대상으로 남았다. 현재 동작이 명확한 Saved Work 보존, 게이트웨이 도구 목록, UI 문구·HTTP 준비 상태의 낡은 검사는 제품 동작을 바꾸지 않고 갱신했다.

따라서 이 기준선 시점의 CI는 **구성됐으나 전체 통과가 확보되지 않은 상태**였다. Director 검사를 제거하거나 실패를 허용해 초록색으로 만들지 않았다. 당시 실행 기록·OAuth 주체 전달·UI·도구 분류의 집중 검사, Python CPU·Native 계약, 배포본 독립 기동 결과는 전체 통과 주장과 구분해 기록한다. 전체 TAP·실패 분류·집중 검사 증빙은 저장소의 `.development/runs/external-review-stabilization-2026-10-20/`에 보존한다.

## 2026-10-20 2차 안정화

영상 작업 복원의 기본값·모델 목록 갱신을 사용자 편집으로 오인해 자동 저장하던 결함과, 자산 초기 스캔 중 들어온 갱신 요청을 유실하던 경합을 수정했다. 공개 `/scan`·`/resume` 경로의 동시 갱신도 한 번의 후속 스캔으로 합친다. 오프라인 영상 프레임 한도가 `null`일 때의 오류도 수정했으며, 작성 정책과 실제 확인된 native 한도는 구분한다. Director를 활성화하거나 native 사전 검사를 완화하지 않았다.

823개 파일의 별도 Git 사본을 동시 실행 2개·개별 제한 120초로 끝까지 실행했다. Node 25.2.1에서 11,309개 중 통과 11,155개·실패 146개·건너뜀 8개, 약 17분 10초였다. 이번 실행에는 자식 프로세스 강제 종료가 없었다. 건너뜀은 Windows 계정의 심볼릭 링크 제약·다른 운영체제 전용 검사 3개와 선택적 실제 aria2 실행 파일 부재 5개다. 이전 기준선은 일부 검사가 미집계였으므로 두 숫자를 단순 비교한 개선율을 제시하지 않는다.

이 전체 실행은 후속 Git 바이트 보존 수정과 검증 환경 정정 **이전 사본의 진단 결과**다. 실패 146개에는 부모 집계 1개가 포함된다. 그중 보류된 Director 계약 119건(실제 하위 실패 118개)은 당시 개별 검토가 남아 있었다. 나머지 27건은 고정 패키지·Filerobot의 Git 줄바꿈 변환 11건, 저장소 ESM 범위를 상속한 시험 TEMP 10건, 새 MCP 감사 이벤트를 처리하지 않는 구형 모의 서버 6건이었다. 이 세 그룹은 각각 원인을 확인하고 후속 집중 검사에서 재검증했다. manifest 해시 재생성이나 제품 준비 시간 연장은 해결책으로 사용하지 않았다.

후속 증빙은 `.development/runs/stabilization-round2-2026-10-20/`에 있다. 수정된 Git 사본의 설치·런타임·자산 검사 208개, 영상 UI 두 파일 247개, Director 실행 계약 128개와 H3 프롬프트 75개, 실제 SDK를 사용하는 MCP 프로파일 검사 23개, 배포 계약 8개가 통과했다. Filerobot 크롭 확대 9개는 `core.autocrlf=true/false`의 새 archive 각각에서 통과했다. 승인 리소스 174개와 vendor 4개는 Git 설정과 무관하게 원문 바이트를 보존했다. 최종 배포본의 독립 기동도 통과했다. 운영 서버 재시작 후 저장된 연결 설정·OAuth 승인 9건을 보존하고, 기존 설치 커넥터의 실제 `awiw_settings_read` 호출을 확인했다.

현재 전체 검사와 GitHub CI를 통과했다고 주장하지 않는다. 남은 Director 실패에는 단계가 달라진 모의 AI 응답, 호출 횟수와 문맥 예산, 시간·대사·관찰 증거 계약이 섞여 있다. 전부 구형 fixture라고 단정하거나 보류 기능의 검증기를 약화하지 않는다. 대형 파일 분리·실험 기능 격리·점진적 타입/린트와 원격 CI 실제 실행은 다음 구조 정리 범위다. 기존 원격 연결의 도구 권한이나 실행 확인 정책은 이번 안정화에서 바꾸지 않았다.

## 2026-10-20 Director 검사 정리와 공유 경계 분리

후속 기준점 `6264f5a`에서 남은 하위 실패 118개를 개별 분류했다. 115개는 현재 생성 단계·모의 응답·메타데이터·문구 계약의 불일치였고, 3개는 현재 완전한 입력이 문맥 예산에 들어간다는 낡은 가정이었다. 제품의 예산 검사를 완화하거나 원문을 잘라 통과시키지 않았다. 기존 8K 과대 입력의 거부·저장 자료 보존을 유지하고, 같은 완전한 원문을 명시적 16K 모의 모델에서 확인하거나 별도의 완전한 작은 입력으로 성공 정책을 검사했다. Director의 생성 능력이나 8K 지원을 개선했다고 주장하지 않는다.

해당 16개 파일의 검사 773개가 통과한 뒤 일반 영상의 저장·트림·해시 공유 함수를 중립 모듈로 옮기고, 필요한 Director 검증기의 로드 경계를 분리했다. 분리 후 집중 검사 171개가 통과했다. Director는 보류 상태이고 기존 QA·저장 형식·API·MCP 연결 정책은 유지한다. 전체 격리 사본 검증은 별도 결과로 기록한다. [분류와 검증 범위](director-stabilization-2026-10-20.md)

중간 사본의 전체 검증에서 임시 파일 교체 `EPERM`을 관찰했고, 동일 소스의 해당 23개 검사는 한 번의 분리 재실행에서 통과했다. 일시 잠금 주체를 추측해 확정하지 않았다. 실제 공통 저장기의 제한적 잠금 재시도 누락을 보완한 검사 55개가 통과했다. 이 과정에서 최초 공유 분리의 동시 등록·저장 순서 회귀도 기존 검사로 발견해 수정했으며, 최초·캐시 로드와 복구를 포함한 영상 검사 147개가 통과했다. 원래 전체 사본·실패 증빙은 보존하며 후속 전체 결과는 아래에 기록한다.

후속 사본 `05e6a3c`는 전체 11,336개 중 11,327개 통과·1개 실패·8개 건너뜀이었다. 실패는 첫 모의 런타임 폴더 게시의 `EPERM`이며, 같은 사례의 분리 재실행 성공을 전체 통과로 바꾸지 않았다. 검증된 staging 폴더의 마지막 게시에만 유한 재시도·매 시도 취소/소유권 확인을 적용한 뒤 로컬 AI·공통 저장 집중 검사 105개가 통과했다.

최종 앱 코드 `d751a98`의 825개 파일을 새 격리 사본에서 끝까지 실행한 결과는 **11,341개 중 11,333개 통과·실패 0개·건너뜀 8개**다. 취소·TODO·강제 종료는 없고 약 19분 24초였다. 건너뜀은 기존 Windows 심볼릭 링크 제약·Unix 전용 3개와 선택적 실제 aria2 통합 5개다. 집중 검사 수와 이 전체 수치를 합산하지 않는다. 실제 모델 품질·별도 Native Python 검사 전체나 GitHub 원격 CI 통과는 이 결과에 포함하지 않는다.

마감 검토에서 빠진 CI TEMP의 CommonJS 경계도 추가했다. 실제 Prepare PowerShell 블록과 같은 모의 파일의 양·음성 대조를 로컬에서 확인했으며 원격 CI 실행을 대신했다고 주장하지 않는다. 운영 서버는 작업이 없는 상태에서 정상 재시작했다. 연결 설정·권한과 승인 수 9건을 보존하고 자동 연결 복원 및 기존 설치 MCP 커넥터의 실제 `awiw_settings_read` 성공을 확인했다. 새 등록·재승인·키 교체는 없었고 Director는 계속 보류다. 최종 전체·연결·CI 설정 증빙은 `.development/runs/director-stabilization-2026-10-20/completion-report.json`과 연결된 원본 자료에 보존한다.

## 실제 GitHub CI의 첫 실행과 환경 정정

첫 [Windows 실행 #39441556687](https://github.com/chkeeho80/AWIW-WEB/actions/runs/39441556687)은 커밋 `8307ddb`에서 의존성 설치·Python CPU 검사를 마쳤으나 전체 JS 검사 중 45분 작업 제한으로 취소됐다. 배포 검증은 실행되지 않았다. 취소 직후의 파일명별 실패 목록을 각 제품 기능의 실패로 분류하지 않는다. 같은 실행의 실제 aria2 통합 5개는 통과했다.

원격 로그와 공식 Node 24.21.0의 최소 재현에서, CI가 Windows 경로에 `/temp`를 붙여 만든 `TEMP`와 정상화된 fixture 경로의 문자열 비교가 불일치함을 확인했다. 같은 소스·입력에서 혼합 경로는 teardown 실패, `Join-Path` 경로는 통과했다. CI의 데이터·node-data·TEMP/TMP를 모두 `Join-Path`로 만들고, 중단 전에도 오류 상세가 남도록 JS reporter를 TAP으로 명시했다. 관련 격리 검사 142개는 같은 Node 24에서 통과했다. 대형 사례들의 원격 실행 시간이 로컬의 약 3배인 점을 확인해 전체 작업 제한을 90분으로 조정했고, 기존 검사별 120초 제한과 모든 검사 파일은 유지했다.

이 정정의 GitHub 재실행 성공 전에는 전체 CI 통과로 간주하지 않는다. 최소 lint·타입 검사 적용은 실제 기준선 성공 뒤에 진행한다. 최초 실행·경로 양/음성 재현·집중 검사 증빙은 `.development/runs/github-ci-quality-2026-10-20/`에 보존한다. 운영 설정·연결·승인은 변경하지 않았다.

정정 후 실행 `39450063862`는 Node 24의 실제 복구 복사 결함을 별도 재현한 시점에 중지했다. 이미 예약한 staging 디렉터리 자체로 `cp(..., errorOnExist: true)`를 호출하면 `ERR_FS_CP_EEXIST`가 발생했다. 예약한 root는 유지하고 미존재 자식으로 복사하도록 수정했으며, 덮어쓰기 금지·전후 해시·guard·원본 삭제 조건은 유지했다. 기존 실패 증빙을 보존한 뒤 Node 24의 관련 5파일 90개와 Node 25의 복구 7개 검사가 통과했다. 실제 운영 파일 이동은 실행하지 않았다.

중지한 실행의 TAP에서는 무작위 시험 포트에 대한 Windows `listen EACCES`도 확인했다. 시험용 listener가 이 경우에만 다른 포트를 유한 횟수 안에서 고르도록 했고, 다른 오류·다른 플랫폼의 권한 오류·재시도 소진은 계속 실패한다. 모델 저장장치 fixture는 실제 TEMP의 드라이브 문자 대신 시험용 replacement SSD mount를 명시한다. 포트나 저장장치 제품 정책은 바꾸지 않았다. 대형 Director 검사는 서로 다른 두 프로젝트의 독립 사례를 분리해 각 120초 제한과 모든 기존 assertion을 유지했다. Node 24에서 분리한 두 사례가 통과했으며 Director는 활성화하지 않았다.

실행 [#39452055414](https://github.com/chkeeho80/AWIW-WEB/actions/runs/39452055414)은 전체 JS 검사를 강제 종료 없이 마쳤다. 11,351개 중 11,346개 통과·3개 실패·2개 건너뜀, 약 33분 42초였다. Python CPU는 13파일·144개 모두 통과했다. JS 건너뜀은 CPU PyTorch가 필요한 실제 tensor 경계 검사와 Unix 전용 venv symlink 검사이며, 설치하지 않은 Native 범위를 검증한 것으로 취급하지 않는다. JS 실패로 배포 단계는 실행되지 않았다.

남은 세 실패는 모의 writer 진입을 정해진 `setImmediate` 횟수로 추측한 검사, 음악 요청 오류 문구와 미확정 요청 재조회 완료를 같은 시점으로 취급한 검사, 준비 deadline이 끝난 뒤에야 모의 터널의 stuck 동작을 지정한 검사였다. 실제 단계 진입 deferred, 재조회 응답 gate와 공개 busy 상태, spawn 시점의 모의 동작 설정과 제어 시계로 동기화했다. 기존 assertion·제한 시간·제품의 취소/보존/중복 요청 방지 정책은 유지하며 제품 코드는 바꾸지 않았다. 이 수정도 후속 전체 GitHub 결과와 구분한다.

다음 실행 [#39458201874](https://github.com/chkeeho80/AWIW-WEB/actions/runs/39458201874)은 앞선 세 사례를 통과했지만 전체 11,351개 중 11,347개 통과·2개 실패·2개 건너뜀으로 종료했다. 취소·TODO는 없고 약 55분 5초였으며, Python CPU 13파일·144개는 통과했다. JS 실패로 배포 단계는 실행되지 않았다. 두 실패의 원문을 보존하고 전체 CI 성공으로 보고하지 않는다.

새 실패 중 하나는 관리 검사에서 아직 시작하지 않은 환경의 주소가 TCP 접속에 응답해 기존 실행 방지 가드가 작동한 경우다. 로그에는 상대 포트·PID가 없어 간섭 주체를 확정하지 않는다. 해당 fixture의 반환된 포트만 다른 동시 listener와 Windows 표준 동적 포트 대역에서 분리하며, 제품의 실제 접속 검사·실행 가드는 유지한다. 다른 하나는 Windows 내장 명령의 입력 대기를 명령 echo만으로도 참이 되는 조건으로 확인하던 검사다. 별도 출력 줄의 실제 prompt와 running 상태를 기다리도록 수정하며, shell 재시작 금지·현재 경로·변수 보존 assertion과 제품 interrupt 정책은 유지한다. 이 두 원격 실패는 로컬 격리에서 동일하게 재현되지 않았으므로, 시험 전제의 보완과 후속 전체 실행 결과를 구분한다.

같은 관리 사례의 고정 800ms 명령도 검증 종료 시 해제하는 파일 gate로 바꿔, 느린 runner에서 busy 검증 중 명령이 먼저 끝나지 않게 했다. 기존 거부·파일 보존·해제 후 실행 assertion은 그대로다. 수정한 세 파일의 Node 24 검사 29개가 정상 종료까지 통과했으며, 별도의 읽기 검토도 마쳤다. 로컬 harness의 CommonJS 경계 누락과 샌드박스의 loopback 접근 제한은 실패 원문을 따로 보존하고, 준비된 허용 문맥의 결과와 구분했다.

실행 [#39467572194](https://github.com/chkeeho80/AWIW-WEB/actions/runs/39467572194)은 수정한 관리·터미널 사례를 통과했으나, 전체 11,352개 중 11,348개 통과·2개 실패·2개 건너뜀으로 종료했다. 취소·TODO는 없고 약 39분 23초였다. Python CPU는 통과했으며 JS 실패로 원격 배포 단계는 실행되지 않았다. 별도 Node 24 배포 사전점검은 실제 원격 CI 성공을 대신하지 않는다. 새 실패는 영상 등록 영수증의 메모리 반영과 디스크 commit을 같은 시점으로 취급한 검사, MCP 클라이언트의 로컬 취소 완료와 서버의 취소 수신을 같은 시점으로 취급한 검사로 구분해 후속 확인한다.

영상 검사는 이미 존재하는 post-commit 활동 이벤트에서 같은 환경·작업·자산 영수증을 확인한 뒤 기존 디스크 저장 assertion을 수행한다. MCP 검사는 해당 요청의 HTTP 연결이 실제로 취소됐음을 확인한 뒤 held response를 해제한다. 공식 SDK의 로컬 abort Promise 종료는 서버 수신 확인이 아니므로, 두 완료 시점을 구분한다. 엄격한 SDK 오류 목록·배경 작업 유지·명시적 취소·원래 파일 보존과 비차단 응답 assertion은 유지한다. 제품 코드·전송 정책·기존 연결·승인은 바꾸지 않았으며, Node 24의 두 파일 26개 검사가 정상 종료까지 통과했다. 원본 사례는 로컬 격리에서 통과했으므로 실제 CI 실패의 동일 스케줄을 재현했다고 주장하지 않는다.

실행 [#39474171324](https://github.com/chkeeho80/AWIW-WEB/actions/runs/39474171324)은 앞선 두 사례를 통과했지만, 전체 11,352개 중 11,347개 통과·3개 실패·2개 건너뜀으로 종료했다. 약 55분 11초였고 취소·TODO는 없다. CPU Python은 통과했으며 JS 실패로 원격 배포 단계는 실행되지 않았다. 실패는 관리 설치 fixture의 완료·취소 관측 2개와 Studio 최근 모델 시드 순서 1개였다.

Studio는 실제 제품 결함이었다. 호출자가 최신 초안 순서로 전달한 각 항목에서 `Date.now() - seen.size`를 다시 계산해, 행 사이 1ms 또는 25ms 전진만으로 순서를 뒤집었다. 트랜잭션 시작 시 기준 시각을 한 번 캡처하도록 최소 수정했다. 기존 원자적 시드·marker·롤백·재시도 assertion은 유지했으며, 비정렬 ID `[1,3,2]`와 진행하는 제어 시계의 새 회귀 2개가 원본에서 실패하고 수정 후 관련 세 파일 34개가 통과했다. 기존 시드 기록·DB 형식·일반 최근 선택·즐겨찾기 정렬은 변경하지 않는다.

관리 설치 fixture는 제품 상태가 아직 `running/verify`인 동안 자체 5초 poll이 먼저 실패하는 경우와, 파일 쓰기 뒤에 등록한 abort listener가 이미 발생한 취소를 놓치는 경우를 제어 gate로 재현했다. 실제 원격 실행의 I/O 지연 원인까지 확인한 것은 아니다. 해당 실패·취소 사례는 기존 post-commit 이벤트와 실제 admission을 기다리며, 각 사례에 CI와 같은 120초 테스트 상한을 명시했다. abort 구독은 파일 쓰기 전에 설치하고 guard 재확인·finally 해제를 유지한다. 기존 파일 보존·실패 단계·등록 및 실행 금지 assertion은 그대로이며, held verify·쓰기 중 취소 회귀를 포함해 Node 24 전체 파일 50개가 정상 종료까지 통과했다. 다른 기존 poll까지 모두 제거한 것은 아니며, 제품 설치 코드·실제 환경·연결·승인은 변경하지 않았다.

커밋 `4bc0395`의 실제 Windows CI [#39483886780](https://github.com/chkeeho80/AWIW-WEB/actions/runs/39483886780)이 최종 성공했다. JavaScript는 11,356개 중 11,354개 통과·실패 0·기존 건너뜀 2개이며 취소·TODO는 없고 약 38분 47초였다. CPU Python 144개도 건너뜀 없이 통과했다. 배포본 4,393개 파일을 생성하고 Node 24.21.0에서 네이티브 이미지·미디어 도구·격리된 실행 경로의 오프라인 시작까지 확인했다. 실제 엔진 설치는 없었다. 플랫폼에 불필요한 선택 의존성 세 개는 배포 보고서에 명시돼 있으며, Native 모델 검사 전체나 창작물 품질 검증을 대신하지 않는다. 후속 정적 검사 도입은 이 통과한 기준선에서 진행하며, 해당 커밋의 CI 결과는 별도로 확인한다.

정적 검사 도입 후 Node 24의 실제 npm 명령은 정상 종료했다. 미정의·미사용·도달 불가 코드 3개와 잘못된 trim·callback 계약 5개를 격리 입력으로 각각 넣어 의도한 진단과 비정상 종료를 확인했다. 허용된 unknown 메타데이터·duration·nullable 파일 항목은 그대로 통과하며 검사 그래프의 앱 JS는 정확히 두 파일이다. 주석을 추가한 두 파일은 통과한 기준선의 Git 원본과 런타임 AST가 같다. 운영 의존성 137개의 버전·무결성과 네이티브 파일 27개의 해시도 보존했다. 관련 기존 검사는 140개 통과·실패 0·샌드박스 디렉터리 링크 제약으로 1개 건너뜀이며, 해당 링크 검사는 위 GitHub 기준선에서 통과했다. 기존 설치된 MCP의 설정 조회도 성공했고 등록·키·승인은 변경하지 않았다.

정적 검사를 포함한 커밋 `88b7245`의 실제 CI [#39490396034](https://github.com/chkeeho80/AWIW-WEB/actions/runs/39490396034)에서는 lint·타입 검사와 CPU Python이 통과했다. 전체 JavaScript는 11,356개 중 11,353개 통과·실패 1개·기존 건너뜀 2개로 약 56분 9초 후 종료했고 취소·TODO는 없다. 실패한 원격 연결 deadline 검사는 `dns` 대신 `tunnel` 단계를 관측했다. 배포 단계는 이 실패로 실행되지 않았으므로 이 실행 전체를 통과로 기록하지 않는다.

해당 검사는 파일·소켓 준비까지 포함한 35ms 전체 예산 안에 DNS에 도착한다고 가정했다. 제어 시각으로 DNS 전 예산을 소진시키자 제품이 정확히 전체 만료·`tunnel` 단계·DNS 호출 0회로 종료했다. DNS 단계의 전체 만료를 검사하는 하위 사례에만 주입 시계를 쓰고, 실제 DNS 진입 뒤 36ms 전진시켜 원래의 35ms 한도·오류·단계·사유 assertion을 유지했다. 합성 배너는 microtask로 전달해 실제 35ms timer와 fixture의 `setImmediate`가 경쟁하지 않게 했다. DNS 1회·경과 36ms도 검증하며, Node 24 전체 파일 28개가 건너뜀 없이 정상 종료했다. 제품의 연결·deadline·승인 정책과 다른 하위 사례는 변경하지 않았다.
