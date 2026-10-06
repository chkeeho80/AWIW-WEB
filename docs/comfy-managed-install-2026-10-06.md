# ComfyUI 자동 설치

작성일: 2026-10-06

Comfy → Launcher의 환경 추가 화면에서 **Install with AWIW / AWIW로 자동 설치**를 선택하면 ComfyUI 소스, 독립된 Python 실행 환경과 AWIW 노드를 함께 설치하고 연결 환경을 등록합니다. 기존 ComfyUI 폴더를 연결하는 방식과 수동 설치 안내도 유지합니다.

## 사용 흐름

1. 아직 존재하지 않는 설치 폴더와 표시 이름, 실행 환경, 로컬 포트를 고릅니다. 기본 위치는 앱 폴더의 `runtimes/native`이며, 실제 ComfyUI 소스는 `runtimes/native/ComfyUI`에 설치됩니다. 찾아보기에서 상위 폴더를 선택하면 `native` 하위 폴더를 추가합니다.
2. **Review installation / 설치 내용 확인**에서 실제 ComfyUI·Python 경로, 버전과 설치 범위를 확인합니다. 이 단계에서는 다운로드를 시작하지 않습니다. 설정이 바뀌거나 확인 시간이 만료되면 다시 검토해야 합니다.
3. **Install ComfyUI / ComfyUI 설치**를 한 번 누릅니다. 설치 환경 검사, AWIW 등록, 로컬 시작과 API 확인까지 이어지므로 별도로 폴더를 다시 등록할 필요가 없습니다.

실행 환경은 `nvidia-cu130`, `nvidia-cu128`, `cpu`입니다. NVIDIA 옵션에는 해당 CUDA 계열의 PyTorch가 설치되며 GPU와 드라이버가 이를 지원해야 합니다. 감지된 장치로 기본값을 제안하지만 모든 장치의 호환성을 보장하지는 않습니다. CPU는 가속기를 사용하지 않는 대안이며 생성 성능을 권장하는 설정이 아닙니다.

## 설치 범위와 자산 연결

- [공식 ComfyUI Git 저장소](https://github.com/Comfy-Org/ComfyUI)의 고정 태그와 커밋을 가져옵니다. 현재 기준은 `v0.38.0`, 커밋 `6b747c0428c343e1417219641db93a4fb7cb69ae`입니다.
- 설치 폴더 안에 Git 도구와 Python 3.13.16을 준비하고, `ComfyUI/venv`에 PyTorch 2.11.0 및 필수 패키지를 설치합니다. 전역 Python이나 시스템 환경 변수를 바꾸지 않습니다.
- 앱에 포함된 AWIW 노드 묶음을 `custom_nodes/Anythingwhatiwant`에 설치하고 필수 노드가 API에 실제로 등록됐는지 확인합니다.
- **생성 모델은 다운로드하지 않습니다.** 자산에 등록된 모델·컴포넌트 폴더 중 역할을 확인할 수 있는 경로는 새 환경의 `extra_model_paths.yaml`로 연결합니다. 기존 가중치 파일을 복사하거나 이동하지 않습니다. 역할이 모호하거나 사용할 수 없는 폴더는 임의로 모델 유형을 추측하지 않습니다.

새 설치는 기존 폴더를 덮어쓰지 않습니다. 재개 시에도 해당 작업의 소유권과 등록 정보를 확인하며, 사용자가 수정한 관리형 모델 경로 파일은 그대로 보존하고 충돌을 알립니다.

관리형 ComfyUI의 기본 생성 결과는 앱 폴더의 `output/comfy`에 저장하고 갤러리에 자동 연결합니다. `runtimes/native`는 실행 환경 묶음으로서 `ComfyUI` 소스와 `tools`, `downloads`, 설치·복구 기록을 분리해 담습니다. `.awiw-data`에는 데이터베이스, 작업 기록과 내부 캐시를 둡니다. 개발 중 경로를 변경한 자료는 한 번 이관하고, 제품 코드에는 과거 개발 경로용 자동 감지나 출력 대체 분기를 두지 않습니다. 사용자가 지정한 출력 프리셋은 일반 설정으로서 적용합니다.

## 진행, 취소와 재개

화면에는 도구 준비 → 소스 → Python → 실행 패키지 → AWIW 노드 → 검사 → 등록 → 시작의 단계와 완료 수를 표시합니다. 세부 출력은 펼칠 수 있는 설치 로그에서 확인합니다. 다른 화면으로 이동해도 서버의 설치 작업은 계속되며, 자동 설치 화면을 다시 열면 저장된 작업을 불러옵니다.

설치 중 **Cancel installation / 설치 취소**를 요청할 수 있습니다. 환경 등록과 시작을 마무리하는 단계에서는 취소를 막습니다. 취소·실패·중단된 작업은 **Review and resume / 확인 후 이어서 진행**으로 원래 폴더와 실행 환경을 다시 검토합니다. 부분 다운로드와 설치 파일은 재개를 위해 남기며, 임의의 기존 폴더를 재개 대상으로 받아들이지 않습니다.

AWIW가 종료되거나 설치 명령의 부모 연결이 끊기면 Windows Job Object가 해당 git·pip 및 자식 프로세스 트리를 종료합니다. 취소 시에는 소유한 실행 트리에 대한 종료 요청도 사용합니다. 완료 후 정상 실행하는 ComfyUI는 기존 AWIW 런타임 관리 흐름으로 전환합니다.

## 실제 검증 범위

Windows x64에서 사용자 데이터와 분리한 검증 폴더에 **CPU 프로필 설치·재개·등록·시작**을 수행했습니다. 최종 작업의 모든 설치 단계가 `complete`이며, 등록된 환경의 연결 검사 결과는 `connected`, 오류는 `null`입니다. 최종 검토 기록에는 기존 작업을 이어서 진행한 `resumeJobId`가 포함되어 있습니다.

| 확인 항목 | 실제 결과 |
| --- | --- |
| 설치 위치 | `.development/fixtures/managed-comfy-smoke/ComfyUI` |
| ComfyUI / Python / PyTorch | `0.38.0` / `3.13.16` / `2.11.0+cpu` |
| AWIW 노드 묶음 | `0.1.7`, 로딩 로그와 필수 노드 API 확인 성공 |
| 로컬 실행 | `127.0.0.1:8196`, `--cpu`, 등록 후 연결 검사 성공 |

검증 스크립트는 `.development/legacy/codex-temp/run-managed-comfy-smoke.mjs`이며, 이 머신의 원본 증빙은 `.development/legacy/codex-temp/managed-install-proof/review.json`, `job.json`, `registered.json`에 있습니다. 추가로 `.development/legacy/codex-temp/check-managed-model-reuse.mjs`에서 실제 등록 폴더 28개를 새 검증 환경에 연결하고 다시 시작했습니다. ComfyUI API에서 체크포인트 14개, LoRA 546개, 디퓨전 모델 37개, 텍스트 인코더 34개를 확인했습니다. 모델 파일 복사·이동·다운로드 없이 경로를 참조했습니다.

공유 가능한 검증 결과와 1920×1080 화면은 `docs/verification/comfy-managed-install-2026-10-06/`에 있습니다. UI에서는 기존 환경 연결과 자동 설치 선택, 설치 범위 확인과 버튼 위치를 확인했으며, 사용자용 추가 설치를 실행하지 않았습니다.

설치·복구·Windows 프로세스 소유권·폴더 연결·런타임·노드·런처 UI 관련 검증 **334개가 모두 통과**했습니다. 노드 묶음은 파일 153개와 canonical 노드 22개를 검증했습니다. 앱을 재시작한 뒤 기존 ComfyUI가 이전 `MyComfyUI` 프리셋으로 다시 `running` 상태가 되는 것도 확인했습니다. TAP 결과는 `focused-tests.tap`, 실제 설치 요약은 `installation.json`, 모델 참조 결과는 `model-reuse.json`, 앱 재시작 결과는 `app-refresh.json`에서 확인할 수 있습니다.

이는 설치와 연결 준비 상태의 검증입니다. 이 설치 환경에서 이미지·영상 생성 성능을 측정하지 않았으며, **NVIDIA 두 프로필의 실제 설치와 GPU 실행은 아직 수행하지 않았습니다.** 자동 설치는 현재 **Windows x64**에 한정됩니다. 다른 플랫폼은 기존 환경 연결 또는 수동 설치 안내를 사용합니다.

## 소스 배포에 필요한 파일

핵심 구현은 `backend/comfy-managed-install.mjs`, `backend/comfy-managed-provision.mjs`, `backend/comfy-managed-model-paths.mjs`, `src/comfy-setup.js`에 있습니다. **`resources/comfy-managed-process.ps1`과 `resources/awiw-comfy-nodes`도 소스 배포에 포함해야 합니다.** 설치기는 감시 스크립트를 대상의 `tools/run-owned.ps1`로 복사하고 앱에 포함된 노드 묶음을 설치하므로 백엔드 JavaScript만 배포하면 충분하지 않습니다. 로컬 검증 런타임과 임시 증빙 폴더는 이 필수 배포 리소스와 별개입니다.
