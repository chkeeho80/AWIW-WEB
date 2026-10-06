# ComfyUI 0.38: 기존 Upscale Studio의 내장 VAE 경로 개선

이번 범위는 기존 `Anythingwhatiwant_UpscaleStudio` 노드다. ComfyUI 0.38의
[SeedVR2 최적화 PR](https://github.com/Comfy-Org/ComfyUI/pull/16530)와 현재 설치된
`comfy/sd.py`, `comfy/ldm/seedvr/vae.py`, `comfy_extras/nodes_seedvr.py`를 대조했다.
영상 컴포저의 새 업스케일 기능이나 리파이너 개편은 포함하지 않는다.

## 확인한 문제와 변경

- 기존 노드는 내장 SeedVR2를 호출하므로 모델 내부와 후처리 개선은 이미 사용한다.
  그러나 VAE를 항상 고정 타일로 실행해 일반 Decode의 메모리 추정·타일 크기 판단을
  사용하는 경로는 선택할 수 없었다.
- `VAE tile size = 0`을 Auto로 추가하고 신규 노드의 기본값으로 지정했다.
  `VAEEncode / VAEDecode`에 실행을 맡긴다. Decode는 메모리 추정에 따른 선제 타일 전환과
  내장 타일 크기 판단을 사용한다. Encode는 먼저 일반 실행을 시도하고 OOM이면 내장 타일로
  재시도한다. 별도의 AWIW 메모리 추정기나 외부 추론 엔진은 추가하지 않았다.
- 기존 양수 타일 값은 `VAEEncodeTiled / VAEDecodeTiled` 경로와 입력을 유지한다.
  Overlap은 Auto에서 비활성화하며 값은 보존한다. 내장 SeedVR2가 무시하는 temporal
  인수도 기존 수동 그래프와의 호환을 위해 보존하고, 공개 설정으로 추가하지 않는다.
- Python과 웹앱의 기존 생성 사전 검사는 선택된 VAE 모드에 필요한 내장 노드를 확인한다.
  공개 노드 ID, 13개 위젯 순서, 이미지·시드 연결과 외부 워크플로의 재선택 차단은 유지한다.
  노드팩은 0.1.3, 계약 버전은 11이다.
- 결과 크기는 SeedVR2가 마지막에 짝수로 자르는 실제 크기로 표시한다. 결과가 0픽셀이
  될 수 있는 작은 크기는 모델 로딩 전에 거부한다.
- 확장 그래프의 준비 UI가 실제 처리 전에 전달되는 점을 반영해 `prepared` 상태로
  보관한다. 해당 `prompt_id`의 성공 신호에서만 DONE·마지막 시드를 표시한다.
  내부 실패·중단은 FAILED/CANCELLED로 표시하고 늦은 다른 실행의 종료 신호는 무시한다.

## 검증

- 관련 Node 테스트 **124개 통과, 실패·skip 0**. 내부 Python CPU 검사 16개와
  프런트엔드 회귀 13개, 마이그레이션, 생성 사전 검사, 노드팩 검증·적용과 가이드를 포함한다.
  로그: `.development/legacy/tmp/seedvr-038-related-tests.log`.
- 현재 설치된 native Encode의 OOM 분기를 mock 예외로 실행해 SeedVR2 전용 타일 경로로
  재시도하는 것을 확인했다. 실제 GPU OOM을 발생시킨 검사는 아니다. native Decode의 타일
  크기가 메모리 예산에 따라 지원 범위 안에서 늘어나는 것도 CPU에서 확인했다.
  설치 없이 실행한 기록: `.development/legacy/tmp/seedvr-038-native-memory-check.py`, 같은 이름의 `.log`.
- RTX 5090, 저장된 MyComfyUI 프리셋, 기존 SeedVR2 7B FP8 모델과 FP16 VAE로
  Auto와 수동 1024 타일의 실제 생성·저장을 확인했다. 테스트 입력은 341×513이며
  최대 긴 변 1024의 결과가 **680×1024**다. 이전 정보의 681×1024 오표시도 재현했다.
- 이 단일 테스트 이미지에서는 최종 수동 결과와 변경 전 결과, Auto 결과의 PNG 픽셀이
  동일했다. 이는 다른 해상도·타일·환경의 픽셀 동일성이나 일반적인 복원 품질을 보장하지 않는다.
- 기록된 실행 시간은 모델 로딩·캐시·디스크 캐시 조건이 달라 성능 비교 지표로 사용하지 않는다.
  큰 이미지나 실제 메모리 압박 환경의 성능·OOM 한계를 측정한 벤치마크도 아니다.
- native WebSocket 기록에서 부모의 `executed`가 자식 처리보다 먼저 전달되는 순서를 확인했다.
  UI 회귀는 이 순서, 성공·오류·중단, 다른 실행의 늦은 신호와 캐시 실행을 검증한다.
  기존 사용자 캔버스를 강제로 새로고침하거나 테스트 워크플로로 교체하지 않았다.

실제 생성 증거와 픽셀 비교는 `.development/legacy/tmp/seedvr-038-proof/`의 source·baseline·auto·manual PNG,
각 `*-summary.json`, `*-history.json`, `pixel-comparison.json`에 있다.

## 적용과 보존

- 관리된 노드팩 review/apply로 기존 관련 파일 6개를 갱신했다. 새 모델 다운로드나 추가 라이브러리
  설치는 하지 않았다. 마지막 manifest의 runtime 파일 **152개** 크기·SHA256을 확인했다.
- 적용 전 0.1.2 복구본:
  `C:/ComfyUI/.awiw-node-backups/2026-10-02T08-17-54-401Z-48409d99-abb0-405d-a4c2-181314e02076/Anythingwhatiwant`.
  수동 temporal 인수 보존을 확정한 마지막 적용도 별도 복구본을 남겼다.
- 환경·워크플로·AWIW 작업 ID, 실행 프리셋과 옵션을 보존했다. 사용자 프롬프트 파일 13개의
  해시도 적용 전 복구본과 일치한다. AWIW와 ComfyUI는 정상 실행 중이며 테스트 후 모델은 해제했다.
- ComfyUI 캔버스에 새 프런트엔드를 읽으려면 사용자가 그 화면을 새로고침해야 한다.
  기존 노드의 수동 값은 유지되므로 Auto를 사용하려면 VAE tile size를 0으로 변경한다.

## 후속 점검

공유 Seed UI helper의 2^50 표시/편집 제한은 이번 VAE 변경에서 수정하지 않았다.
백엔드 uint64 실행 범위와 프런트엔드의 정밀도·직렬화를 함께 다루는 별도 점검이 필요하다.
다음 최신 버전 적용 대상은 기존 모델 로더·샘플러·VAE·프롬프트 노드이며, Union 품질 재검증은
사용자 지시에 따라 뒤로 유지한다.
