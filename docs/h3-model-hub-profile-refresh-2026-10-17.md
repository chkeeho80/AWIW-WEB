# H3 모델 허브 제공 항목 정리

## 변경 범위

영상 컴포저는 하나의 영상을 생성한다. 참조 이미지 입력도 이 단일 생성 흐름에 속하며, Director의 샷 연결이나 이어붙이기를 뜻하지 않는다.

- `minimax-h3-fl2va-turbo` 묶음 ID는 유지한다. 활성 LoRA는 구형 FL2VA v1.0 한 항목에서 검증된 FL2VA v1.2 4스텝 한 항목으로 교체한다.
- 새 기본 variant ID는 `minimax_h3_fl2v_turbo_4step_v1_2_768p`다. 구형 variant ID `minimax_h3_fl2v_turbo_8step_v1_0`은 제공 목록에 남기지 않는다.
- 기존 기반 모델, 텍스트 인코더, 영상·오디오 VAE와 사용자 보유 구형 LoRA 파일은 변경하거나 삭제하지 않는다. 파일 크기가 같은 구형 LoRA를 v1.2 설치 증거로 취급하지 않는다.
- `minimax-h3-ref2va` 묶음과 전용 Ref2VA 4스텝 v0.1 LoRA는 유지한다. 카드와 설명에서 Director 전용 표현을 제거하고 영상 컴포저의 참조 이미지 단일 생성으로 정리한다.
- Ref2VA 기반 모델은 FL2VA 기반 모델과 다르다. H3 텍스트 인코더와 VAE는 공유한다. FL2VA v1.2 LoRA를 Ref2VA용으로 제공하지 않는다.

## FL2VA v1.2 파일과 설정

| 항목 | 고정 값 |
| --- | --- |
| 저장소 | `lightx2v/Minimax-h3-Turbo` |
| revision | `2f015e66b37c585cea9dc4ae6f1850ea8788e742` |
| 파일 | `minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors` |
| 크기 | 1,956,193,000 bytes |
| SHA-256 | `c8168ebc17bbacc4296103dda2fec1ba85b24392fa08cf2bfbcef0cff0dc3cc8` |
| 실행 설정 | 4스텝, Euler/simple, model weight 1, text weight 0, 영상·오디오 shift 6/3 |

메타데이터는 이미 다운로드·해시 검증된 `.development/h3-v12-public-example-2026-10-17/download-v12.json`과 일치한다. 제작자의 최대 768p 안내는 모든 GPU에서의 실제 검증 범위나 최소 사양을 뜻하지 않는다. [제작자 v1.2 발표](https://huggingface.co/lightx2v/Minimax-h3-Turbo/discussions/52), [파일 고정 revision](https://huggingface.co/lightx2v/Minimax-h3-Turbo/commit/2f015e66b37c585cea9dc4ae6f1850ea8788e742)

## 검증

다음 범위는 모델 다운로드나 GPU 생성 없이 실제 Hub review와 inventory 경로로 확인했다.

```text
node --test tests/comfy-model-hub-h3.test.mjs tests/comfy-model-hub-catalog.test.mjs tests/comfy-model-hub-inventory.test.mjs
30 passed, 0 failed
```

- 카탈로그의 파일명·revision·크기·SHA-256과 단일 새 기본 variant를 확인했다.
- Hub review가 새 LoRA만 `loras` 경로에 제안하고 기반 모델을 중복 다운로드 대상으로 추가하지 않는 것을 확인했다.
- 실제 inventory 해시 경로의 작은 fixture로, 같은 크기의 구형 파일만 있을 때 v1.2로 오인하지 않고 새 파일이 있으면 기존 설치로 인식하여 다운로드를 생략하는 것을 확인했다. 이 fixture는 2 GB 실파일 해시 검증을 대신하는 주장이 아니다.
- Ref2VA의 기반 모델·공유 구성요소·전용 선택 LoRA가 기존 파일 identity를 유지하고, FL2VA LoRA와 구분되는 것을 확인했다.

초기 샌드박스 실행의 기존 inventory rename 테스트 2개는 Windows `EPERM`으로 실패했다. 같은 3개 테스트 파일을 정상 로컬 권한으로 재실행해 30개 모두 통과했다.

이 문서는 모델 허브 제공 항목과 재고 인식 변경의 기록이다. 컴포저 UI, 생성 경로, 저장·재사용 및 실제 영상 품질 검증은 별도 통합 확인 항목이다.

변경 전 파일 사본은 `.development/h3-composer-reference-2026-10-17/before/resources/model-hub/catalog.json`과 `before/tests/comfy-model-hub-h3.test.mjs`에 있다.
