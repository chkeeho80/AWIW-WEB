# Anythingwhatiwant 노드 전용 구성 — 2026-09-25

## 목적과 경로

기존 노드팩에서 런처·독립 웹사이트·관리 서비스를 제외하고, ComfyUI 노드와 캔버스 도구만 사용할 수 있는 새 폴더를 구성한다. 새 AWIW-WEB 연동 및 기본 워크플로 생성기는 이후 작업이다.

- 원본 개발 소스: `C:\GitHub\Anythingwhatiwant` (기준 HEAD `1854e7a`, 수정하지 않음)
- 사용자가 옮긴 기존 설치본: `D:\Anythingwhatiwant` (수정하지 않음)
- 검증용 소스: `C:\GitHub\AWIW-WEB\.development\legacy\tmp\awiw-nodes-clean`
- 배포 준비본: `C:\GitHub\AWIW-WEB\.development\legacy\tmp\awiw-nodes-package`
- 설치 대상: `C:\ComfyUI\custom_nodes\Anythingwhatiwant`

설치 완료. 대상 폴더가 없는 것을 확인한 후 새로 생성했고, 복사 후 전체 150개 파일과 manifest를 검증했다. 기존 폴더를 덮어쓰거나 삭제하지 않았다. 백업과 원본 개발 소스는 그대로 보존했다.

## 유지 / 제외

공개 V3 노드 20개와 내부 finalizer 2개의 ID·입출력·워크플로 저장 계약을 유지한다. Model/LoRA, 프롬프트, latent/해상도, sampler/decode, refiner/upscale, preview/archive 기능을 포함한다.

무선 연결, 워크플로 마이그레이션, 서브그래프 컨트롤, Node Pocket, Group Bypass, Workflow Timer/HUD, Execution Progress도 유지한다. 노드의 프리셋·카드·시스템 프롬프트 API는 독립적으로 제공한다.

다음은 배포에 포함하지 않는다.

- Launcher, Control Center, Asset Studio 웹페이지와 관련 서비스
- Download Hub, Update Hub, Resource Pulse, 브라우저 확장프로그램
- 관리 페이지로 이동하던 Multiline Text의 PROMPTS/SAVE 및 기존 서비스 전송 폴링
- 개발 테스트, Git 정보, 캐시, 관리 사이트용 글꼴·리소스

LoRA 트리거·모델군 정보는 노드 소유의 로컬 카탈로그 API로 읽는다. Prompt Generator의 Ollama 상태 조회는 `/anythingwhatiwant/prompt-generator/ai/status`로 분리했다. 이후 추가한 WEB 자산 → LoRA Studio 전송의 구현·검증·배포 내역은 [LoRA 전송 기록](comfy-lora-transfer-2026-09-25.md)에 정리했다.

## 사용자 데이터

백업본 `features/SystemPromptLibrary/prompts`의 파일 13개를 그대로 복사하고 바이트 단위로 검증했다. 빈 프롬프트 파일과 숨김 선택 상태 파일도 포함한다.

ComfyUI 사용자 디렉터리의 기존 Model Studio·Sampler Studio 프리셋, Prompt Card Library, Generation Archive 해시 캐시는 기존 경로를 사용한다. 이 파일들을 새 폴더의 기본값으로 덮어쓰지 않았다. 해당 사용자 파일 4개의 설치 전후 SHA-256이 일치한다. 해상도 기본 프리셋은 백업·소스가 일치함을 확인했다.

## 함께 수정한 두 가지 문제

1. Model Studio: diffusion 실행 시 비활성 checkpoint 입력에 남은 이름이 모델 context/family 판정에 섞이지 않도록 현재 source_kind를 사용한다.
2. LoRA Studio: 활성 파일의 크기·시간·파일 식별자가 바뀌면 Comfy 출력 캐시와 노드 가중치 캐시를 갱신한다. 빈/비활성 스택에서는 불필요한 마지막 가중치 참조를 해제한다. 파일을 읽는 도중 바뀐 경우 재실행을 요청한다.

## 검증

| 대상 | 결과 |
|---|---|
| 계약·배포 경계 | 12 + 5 검사 통과 |
| Python 워크플로 마이그레이션·정책 | 13 + 6 검사 통과 |
| 변경 백엔드 집중 검사 | 78개 중 71 통과, 일반 Python의 Comfy API 부재로 7 건너뜀 |
| 실제 Comfy venv의 LoRA/Model/Prompt Generator | 59개 통과, 건너뜀 없음 |
| 최종 패키지의 공식 Comfy V3 등록 | 22개 직접 V3 노드·스키마·워크플로 계약 통과, API 경로 27개, 중복 등록 없음 |
| 변경 프런트 동작 | Node harness 7개 통과 |
| 무선·서브그래프·워크플로 복원 | Node harness 8개 통과 |
| 패키징 | 기존 출력 보존, 입력 오류 시 출력 미생성, 빈 프롬프트·선택 상태 보존 확인 |
| 설치본 무결성 | 150개 파일 + manifest, SHA-256·Python 구문·사용자 파일 13개 일치 |

테스트 수에는 서로 다른 실행환경에서 반복 확인한 항목이 있으므로 합계로 독립 기능 수를 의미하지 않는다. 관련 로그는 `.development/legacy/tmp/node-only-*.log`에 있다.

등록 검증에서는 설치된 공식 Comfy V3 API를 사용하되, 호스트 저장소·카탈로그·서버는 임시 대역으로 격리했다. 네트워크·모델 파일 접근·CUDA 초기화·임시 폴더 밖 쓰기를 차단한 상태에서 통과했다.

실제 브라우저 캔버스에서 모든 노드를 조작하거나 모델을 로드해 GPU로 이미지를 생성하는 테스트는 실행하지 않았다. 이 결과는 전체 추론 성능·메모리 최적화 완료를 뜻하지 않는다. 이제 ComfyUI를 실행하고 브라우저 화면을 새로고침한 후, 기존 워크플로를 열어 생성 동작을 확인하면 된다. 테스트나 백업 디렉터리는 custom_nodes에 넣지 않았다.

## 재현 자료

- `tools/build-node-only-pack.py`: 계약과 명시적 파일 목록만 복사하는 빌더. 원본·백업에 쓰지 않으며 기존 출력 폴더는 거부한다.
- `tools/verify-node-only-pack.py`: 코드 import 없이 manifest·파일 해시·사용자 프롬프트 보존을 확인한다. 최초 배포 시점의 무결성 검사이므로 이후 프롬프트를 수정하면 해당 해시는 달라지는 것이 정상이다.
- `docs/node-only-pack-2026-09-25.patch`: 원본과 달라진 노드 코드·문서·집중 테스트의 검토용 diff. 제외 파일 목록은 빌더가 결정한다. 사용자 프롬프트 내용은 이 diff에 포함하지 않는다.
- 설치 폴더의 `README.md`, `contracts/awiw_contracts.json`, `node-only-manifest.json`: 설치본 범위·호환성·파일 내역.

새 설치본은 Git checkout이 아니므로 기존 원격 저장소를 자동 pull하여 제거한 관리 서비스가 되살아나는 경로가 없다. 다음 노드 변경은 이 노드 전용 구성을 기준으로 반영해야 한다.
