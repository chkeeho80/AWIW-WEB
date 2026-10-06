# Generation Archive 모델·프롬프트 추적 정합성

ComfyUI 0.38 대응으로 변경한 실행 경로를 저장 정보까지 점검했다. 별도 양자화 처리나 모델 로더를 추가할 필요는 없었으며, 기존 Generation Archive의 모델 계보 추적 오류를 수정했다.

## 수정한 동작

- Model Studio의 MODEL 링크에서 출력 번호를 보존한다. 출력 0은 주 모델, 출력 3은 별도 보조 diffusion 모델을 기록한다. 보조 모델을 지정하지 않았다면 실제 로더와 같은 주 모델 fallback을 사용한다. checkpoint 모드의 비활성 diffusion 이름은 기록하지 않는다.
- Model Studio의 이동 복구 규칙을 공유한다. 현재 파일 목록에서 유일하게 복구된 이름으로 기록하고, 이름이 모호하면 `AMBIGUOUS` 경고를 남긴다. 원본 `prompt`/`workflow`는 수정하지 않는다.
- 알려진 checkpoint와 diffusion 입력의 해시는 해당 모델 종류의 폴더에서만 찾는다. 다른 종류의 동명 파일로 대체하지 않는다. native loader의 파일명은 임의 이동 복구하지 않는다.
- `SamplerCustomAdvanced`에서 직접 입력이 없으면 연결된 guider의 모델과 conditioning을 추적한다. `BasicGuider`, `CFGGuider`, `DualModelGuider`를 확인했다. negative conditioning을 사용하지 않는 native guider는 빈 negative 문자열로 기록한다. 잘못된 링크·순환·미지원 경로는 추측하지 않는다.

대표 모델 필드는 conditional 모델 하나를 나타낸다. 여러 모델을 쓰는 workflow의 나머지 연결은 원본 그래프에 보존된다. 실행 중 동적으로 생성한 문자열은 기존처럼 별도의 prompt 입력 또는 지원되는 런타임 기록이 필요하다. 모델 폴더가 로딩 후 저장 전에 다시 바뀌는 상황의 완전한 실행 파일 증명까지 새로 구현한 것은 아니다.

## 검증

- 새 canonical Python 회귀 검사 31개: 주/보조 출력, LoRA 경유, 실제 fallback, 빈 목록 토큰, 이동·정규화·모호한 파일명, 파일 교체 및 재이동, 모델 종류별 해시, guider, uint64 seed, prompt override.
- 이전 설치본 0.1.6에서 초기 검사 두 세트의 실패를 각각 5개와 8개 재현했다. 현재 코드에서는 통과한다.
- 기존 Archive·Image Preview 동작 fixture 79개를 현재 canonical 코드에 연결해 통과했다. 예전 snapshot의 production 코드를 사용하지 않았다.
- 관련 Node 검사 146개를 중복 없이 실행해 통과했다. node-pack 적용·MCP·메타데이터 읽기와 새 Python 검사 실행을 포함한다. bundle verifier의 Python 검사 7개도 통과했다.
- 실제 ComfyUI에서 Model Studio checkpoint 출력 3 → CFGGuider → SamplerCustomAdvanced → VAEDecode → Generation Archive를 실행했다. 기존 `XL\\animazingxl_v10.safetensors`를 사용한 128×128, 2-step 저장 검사다. 화질·생성 성능 벤치마크는 아니다.
- 생성된 PNG의 아카이브 JSON, Civitai parameters, 원본 PROMPT를 직접 읽어 모델명·전체 SHA-256·positive/negative·seed·guider 연결을 대조했다. 기록 상태는 `complete`, 경고는 0개였다.

```text
D:\Output_Backup\AWIW\Verification\Archive_Provenance_20261003.png
```

실행 및 적용 증거는 `.development/legacy/tmp/archive-provenance-017-smoke-history.json`, `.development/legacy/tmp/archive-provenance-017-png-proof.json`, `.development/legacy/tmp/archive-provenance-017-live-proof.json`에 있다. 회귀 검사는 `tests/generation-archive-provenance.test.mjs`와 두 Python fixture로 저장했다. Python에 NumPy·Pillow가 필요하며 `AWIW_TEST_PYTHON`으로 ComfyUI 환경의 인터프리터를 지정할 수 있다.

## 적용 상태

노드팩 0.1.7, contract 15로 적용했다. 변경한 런타임 파일은 Archive 코드·문서와 버전 선언 5개뿐이다. 기존 설치본은 managed updater의 `C:\ComfyUI\.awiw-node-backups` 아래에 보관했다. 배포 파일 152개의 해시와 설치본 일치를 확인했다.

MyComfyUI 프리셋 그대로 ComfyUI를 재시작했고 22개 native 노드가 로드됐다. 기존 Model Studio 프리셋과 개인 프롬프트 파일 13개의 내용은 유지됐다. AWIW 서버도 다시 실행 중이며, 검증 후 대기열이 비어 있음을 확인하고 검증용 모델에 메모리 해제를 요청했다.

Union 편집 품질 비교와 Refiner/detailer 재설계는 이번 작업에서 다루지 않았다.
