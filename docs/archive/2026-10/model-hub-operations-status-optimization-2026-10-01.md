# Model Hub 공통 작업과 파일 상태 정리

2026-10-01. 기존 Comfy·Civitai를 먼저 정리한다는 사용자 우선순위에 따른 Model Hub 후속 작업이다.

## 실제 문제와 수정

Qwen Image 2.1은 BF16 diffusion 모델, Qwen3-VL BF16 인코더와 VAE가 모두 검증된 상태였다. 그러나 화면은 카탈로그 기본값인 INT8 두 파일만 선택하고 이를 모델 구성 전체의 상태로 집계해 `Some files missing`을 표시했다.

- 구성 전체는 필수 컴포넌트마다 배포 파일 **한 종류**를 보유했는지 집계한다. 모든 정밀도 파일을 설치할 필요는 없다.
- 처음 선택할 때는 검증된 호환 파일을 우선한다. 자동으로 선택한 파일이 계속 검증된 상태라면 목록 새로고침에서도 유지한다.
- 사용자가 직접 다른 파일을 고르면 그 선택은 그대로 유지한다. Qwen의 INT8을 직접 선택하면 개별 항목은 `Selected file not found`이지만, BF16이 있는 구성 전체는 `Published files verified`다.
- 검증된 다른 파일은 `Use BF16` 같은 버튼으로 선택할 수 있다. 자동 프리셋이 지원하지 않는 파일을 자동으로 대입하지 않는다.
- 이름만 일치한 파일, 이름이 다른 미검증 후보, 경로 밖의 동일 파일, 실제 해시·용량 불일치와 조회 불가 상태를 구분한다.
- 원격 배포 출처 조회 오류는 별도 상세 설명으로 표시한다. 로컬 파일의 상태나 원인 설명을 덮어쓰지 않는다.

이 상태는 **목록에 등록한 배포 파일의 보유 상태**다. 다른 구성의 파일이나 커스텀 모델을 같은 모델 계열이라는 이유만으로 정확히 일치한다고 판단하지 않는다. ComfyUI의 노드·로더·워크플로 실행 가능 여부를 보장하는 표시도 아니다.

### FLUX 분류 오류

통합 checkpoint 구성의 `Original` 항목이 분리형 FLUX diffusion 파일과 같은 SHA256·용량을 가지고 있었다. 이미 설치된 분리형 파일을 checkpoint 경로 밖의 파일로 표시하면서 잘못된 연결 안내가 나오는 원인이었다.

설치 파일의 safetensors 헤더 115,904바이트를 읽어 780개 tensor가 diffusion 모델의 `double_blocks`, `single_blocks` 등의 키로 구성되고 별도 인코더·VAE가 포함되지 않음을 확인했다. 파일 내용을 변경하거나 큰 모델 전체를 다시 해시하지 않았다.

[ComfyUI 공식 안내](https://docs.comfy.org/tutorials/flux/flux-1-text-to-image)는 원본 diffusion 파일을 `diffusion_models`에 두고 별도 CLIP·T5·VAE를 로드하는 구성과, `checkpoints`에 두는 FP8 통합 checkpoint를 구분한다. 잘못된 `Original` 항목을 checkpoint 구성에서 제거했고, 실제 FP8 checkpoint에는 Checkpoint 모드 안내를 적용했다. 사용자 파일·경로는 이동하지 않았다.

## 작업과 HTTP 경계

`createComfyModelHub()`가 반환하는 `operations`는 URL이나 HTTP 응답 포장 없이 공통 작업을 호출할 수 있는 내부 경계다. 기존 HTTP 경로·응답 포장·202 작업 생성 응답은 그대로 유지한다.

| 작업 | 입력 | 결과 |
| --- | --- | --- |
| `getCatalog` | `{environmentId, signal?}` | 환경·구성·인벤토리·작업 목록 |
| `getBundle` | `{environmentId, bundleId, signal?}` | 개별 구성과 파일 상태 |
| `listJobs` | `{environmentId?, signal?}` | 공개 가능한 작업 목록 |
| `checkInventory` | 기존 선택 요청, `{signal?}` | 해시 확인 후 구성·인벤토리 |
| `reviewDownload` | 기존 선택 요청, `{signal?}` | 만료 시간·파일·저장 위치를 포함한 검토 |
| `startDownload` | `{reviewId}`, `{signal?}` | 생성한 작업 |
| `cancelDownload` | 작업 ID, `{signal?}` | 취소 상태의 작업 |
| `retryDownload` | 작업 ID, `{signal?}` | 재검토·재검증 후 새 작업 |

`backend/comfy-model-hub-http.mjs`는 URL·query·취소 신호 전달·응답 포장만 담당한다. 상태 판단은 `backend/comfy-model-hub-status.mjs`에 모았다. UI의 `src/comfy-model-hub-status.js`는 선택 유지와 상태 enum 전달만 담당하며 구성 상태를 별도로 재집계하지 않는다.

API/MCP가 이후 이 공통 작업을 재사용할 수 있다. 이번에는 새 외부 API, MCP 서버나 새 권한 체계를 추가하지 않았다.

기존 검토 만료, 파일·경로·카탈로그 변경 재검증, 원자적 파일 공개, 덮어쓰기 방지와 SHA256 검증은 유지한다. 요청 취소와 시작된 다운로드의 취소를 구분하고, 서비스 종료는 진행 중인 작업의 정리가 끝나기 전 SQLite를 닫지 않는다.

## 조회 비용

카탈로그 전체 조회는 원래부터 자산 모델 조회를 한 번만 호출하고 있었다. 데이터베이스 조회를 파일마다 반복하는 구조로 오해해 별도 캐시를 추가하지 않았다.

공유 인코더·VAE의 동일 경로를 동시에 검사하는 동안에만 디스크 확인을 합쳤다. 같은 인벤토리·경로·취소 신호의 진행 중인 검사만 공유하며 완료 즉시 폐기한다. 검증 후 새 해시나 파일 교체를 다음 검사에서 다시 읽는다. 다운로드 검토·공개 직전 파일 재검증에는 완료된 검사 결과를 재사용하지 않는다.

- 현재 카탈로그: 15개 구성, 41개 컴포넌트, 59개 파일 변형 표시, 53개 고유 역할·파일 식별 조합.
- 작은 로컬 파일을 사용한 계측: 후보 조회 `lstat` 795회, `realpath` 53회. 후보 결과 전체 캐시를 추가해도 디스크 확인 횟수는 더 줄지 않았다.
- 실제 서버의 적용 전 카탈로그 한 번 조회는 약 39ms였다. 이는 단일 관측이며 지속적인 성능이나 HDD 모델 로딩 속도에 대한 벤치마크가 아니다.
- 계측 스크립트: `.development/legacy/tmp/hub-read-cost-proof.mjs` (Git 제외). 큰 사용자 모델을 읽거나 생성 작업을 실행하지 않는다.

## 검증·적용

- Model Hub 집중 검사: 112개 통과. 파일 탐색·상태·카탈로그·UI·HTTP 연결·다운로드·종료 및 공통 작업 직접 호출을 포함한다.
- 전체 회귀 검사: 3,216개 중 3,214개 통과, skip 2개, 실패 0개. 실행은 `node --test --test-concurrency=8 tests/*.test.mjs`다.
- 새 브라우저 문서에서 실제 Qwen BF16 기본 선택과 검증 상태를 확인했다. INT8 수동 선택 → 목록 새로고침 → 선택 유지 → `Use BF16` 전환도 확인했다.
- AWIW와 MyComfyUI를 정상 종료·재시작했다. 대기열은 비어 있었다. ComfyUI는 같은 저장된 프리셋으로 실행 중이다.
- `state.json`·`management.json` 파일 SHA256, 워크플로 응답·실행 옵션, 환경 설정과 생성 작업 31개가 적용 전후 동일했다. Model Hub 기존 작업 1개도 유지했고 새 다운로드 작업은 만들지 않았다.
- 기존 사용자 탭의 reload는 오래된 화면을 유지했고 직접 문서 이동도 브라우저에서 중단되어, 새 탭에서 검증하고 결과 탭을 표시 요청했다. UI 검증과 서버 적용을 구분한다.
- 로그·전후 API·화면: `.development/legacy/tmp/model-hub-full-test.log`, `.development/legacy/tmp/model-hub-operations-proof/`, `.development/legacy/tmp/model-hub-status-before.json`, `.development/legacy/tmp/model-hub-status-after.json`, `.development/legacy/tmp/model-hub-after-2026-10-01.png` (모두 Git 제외).

이 작업은 실제 모델 생성 품질이나 모든 커스텀 모델의 자동 식별을 검증한 것은 아니다. 다음 범위는 기존 Comfy Management·Updates의 공통 작업 경계와 실패·복구 흐름 점검이다.
