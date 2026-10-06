# Model Studio · LoRA Studio · 무선 연결 점검

기존 워크플로와 자산 → LoRA Studio 전송 동작을 유지하면서, 재현된 반복 작업과 캐시 문제를 수정했다. 전체 노드 재작성이나 추론 엔진 변경은 하지 않았다.

## 확인한 문제와 수정

| 영역 | 문제 | 수정 / 재현 결과 |
|---|---|---|
| Model Studio 목록 | 프리셋마다 같은 native loader schema와 파일 목록을 다시 조회 | 작업 범위 안에서만 조회 결과 공유. 프리셋 30개에서 schema 조회 90회 → 3회. 다음 요청과 다른 스레드는 별도 범위 |
| LoRA V3 실행 | 실제 V3는 식별자를 `cls.hidden.unique_id`로 전달하지만 실행 코드가 kwargs만 읽어 모든 노드가 익명 캐시를 공유 | 공식 `PREPARE_CLASS_CLONE` 경로로 노드별 식별. 서로 다른 두 노드 교대 실행에서 가중치 로더 호출 4회 → 2회 |
| LoRA 가중치 보관 | 노드 수 제한만 있어 보관하는 가중치 용량을 제한하지 못함 | 추가 재사용용 원본 가중치 캐시에 총 1 GiB 상한. 오래 사용하지 않은 상태부터 참조 해제, 실패 경로에도 적용. 크기는 삽입 시 측정하고 tensor storage 중복은 한 파일 안에서 제외 |
| LoRA 메타데이터 | 최대 2,000개 목록에 캐시는 256개여서 순차 갱신이 캐시를 계속 밀어냄 | 작은 정규화 메타데이터 캐시를 목록 한도와 동일하게 조정. 300개 목록 2회 갱신 시 본문 읽기 600회 → 300회 |
| Model 패널 | lifecycle 재호출마다 같은 sync hook 추가 | 기존 패널 재사용. 20회 재조정 뒤 한 sync의 동일 콜백 22회 → 1회. 기존 지연 크기 측정 유지 |
| LoRA 패널 | 변화 없는 파일 선택 목록을 sync마다 재생성 | 선택지 동일하면 DOM 유지. 552개 목록 × 20회에서 option 생성 11,040개 → 0개. 검색·파일 목록 변경 시에는 갱신 |
| 늦은 응답 | 제거·복원된 패널에 이전 요청 결과가 적용되거나, 다른 파일의 트리거가 붙을 수 있음 | 패널 세대·현재 파일·스택 직렬화 상태를 검증한 뒤 적용 |
| 무선 연결 | 입력마다 전체 API 노드 및 워크플로 노드 반복 검색 | 큐 1회에 한정한 종류·경로 색인. 의존성/순환 검사는 연결을 추가한 최신 그래프를 계속 사용 |
| 실시간 무선 선택 | 대상 찾기와 제공자 수집이 그래프를 각각 탐색 | 한 호출의 탐색 결과 공유. 다음 조회 때 다시 탐색하므로 제거·BYPASS·서브그래프 변경 즉시 반영 |

무선 큐 래퍼, 선택 메뉴, 삭제 훅의 중복 등록/해제 누락은 발견하지 않았다. 그 부분은 구현을 바꾸지 않고 반복 설치·삭제/복원 검증을 추가했다.

## 측정 범위

합성 그래프의 연결 계산 중앙값이며, GPU 이미지 생성 시간은 아니다.

| 소비 노드 / 연결 | 변경 전 | 변경 후 |
|---|---:|---:|
| 100 / 300 | 7.7ms | 2.8ms |
| 500 / 1,500 | 127.7ms | 9.7ms |
| 1,000 / 3,000 | 481.8ms | 17.6ms |

1,000개 테스트에서 직렬화 노드 ID 읽기는 2,502,500 → 1,000회, 종류 확인은 10,022,007 → 29,008회였다. 모델/LoRA의 횟수 비교는 실제 V3 API와 격리된 파일/가중치 대역을 사용했다.

실제 설치본 HTTP 확인에서 LoRA 목록은 변경 전 최초 약 14.3초, 이후 같은 snapshot 조회 약 5ms였다. 수정 후 확인 시 목록 조회는 약 305ms, snapshot 만료 뒤에는 약 1.15초였다. OS 파일 캐시와 브라우저 선행 요청의 영향을 분리하지 않았으므로 이 수치를 공정한 전후 속도 개선율로 해석하지 않는다. 최초 파일 탐색 및 변경 감지를 위한 파일 상태 조회 비용은 남는다.

1 GiB는 AWIW가 따로 보관하는 원본 가중치 재사용 참조의 예산이다. ComfyUI의 실제 모델/출력 참조나 전체 RAM·VRAM의 상한은 아니다. 예산보다 큰 스택도 실행되지만 이후 재실행 시 원본 파일을 다시 읽을 수 있다. GPU 추론 시간과 VRAM 감소량은 이번 점검에서 측정하지 않았다.

## 검증

- Python Model/LoRA 관련 86개 통과. 구형 고정 경로 subprocess 등록 테스트 1개는 아래 격리 등록 검사로 대체.
- 팩 계약 12개, native V3 migration/policy 19개 통과.
- 실제 Comfy V3 API로 최종 패키지의 노드 22개·워크플로 계약 22개·라우트 28개 등록 통과. 모델 파일·CUDA·네트워크 사용 없이 검사.
- 무선/실시간 그래프/서브그래프/컨텍스트 frontend 16개 스크립트, Model/LoRA frontend 8개 스크립트 통과. 두 묶음에는 중복 실행이 포함됨.
- 기존 LoRA 전송의 직렬화, 중복 처리, undo, rollback, 브리지 검사 통과.
- 제거된 AssetStudio UI 파일을 요구하는 구형 앱용 테스트는 노드 전용팩 범위에서 제외.
- 실제 ComfyUI 재시작에서 `22 native, 0 failed` 확인. 별도 QA 워크플로로 Krea2 프리셋의 diffusion/CLIP/VAE 자동 선택, 로컬 LoRA 추가, 가중치 0.65 저장·새로고침·다른 탭 왕복 후 복원을 확인.
- C 기본 모델 폴더와 D 추가 모델 폴더의 실제 LoRA 전송 준비 API가 각각 `verified: true`를 반환함을 재확인.

## 반영 경로와 복구 자료

- 수정 소스: `C:\GitHub\AWIW-WEB\.development\legacy\tmp\awiw-nodes-clean`
- 검증 패키지: `C:\GitHub\AWIW-WEB\.development\legacy\tmp\awiw-nodes-optimized`
- 설치본: `C:\ComfyUI\custom_nodes\Anythingwhatiwant`
- 변경 파일 8개 및 이전 manifest 백업: `C:\GitHub\AWIW-WEB\.development\legacy\tmp\node-optimize-install-before`
- 원본 `C:\GitHub\Anythingwhatiwant`와 사용자 백업 `D:\Anythingwhatiwant`는 수정하지 않음.
- 설치 후 manifest에 포함된 151개 파일의 해시 확인. 사용자 시스템 프롬프트 13개 보존. 테스트·백업 파일은 custom_nodes에 넣지 않음.
- AWIW 서버는 유지하고, 큐가 비어 있음을 확인한 뒤 ComfyUI만 같은 프리셋·실행 옵션으로 재시작.
- QA 탭을 닫고 이번에 만든 QA 워크플로 파일만 `.development/legacy/tmp/node-optimize-qa-workflow.json`으로 이동해 ComfyUI에 테스트 파일을 남기지 않음. 사용자 워크플로는 저장·덮어쓰기하지 않음.

재현 자료는 `.development/legacy/tmp/node-python-before-after.py`, `.development/legacy/tmp/node-python-before-after.json`, `.development/legacy/tmp/benchmark-wireless.mjs`, `.development/legacy/tmp/node-wireless-before.json`, `.development/legacy/tmp/node-wireless-after.json`과 `.development/legacy/tmp/node-optimize-*.log`에 있다. Python 비교 기준은 수정 전 패키지 `.development/legacy/tmp/awiw-nodes-lora-final`이다.
