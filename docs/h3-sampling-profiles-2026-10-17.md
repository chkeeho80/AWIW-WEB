# H3 원본·가속 설정 조사와 실제 비교

2026-10-17. 일반 영상 컴포저의 FL2VA 설정을 먼저 분리해 적용하고, 이전 Ref2VA 가속 오디오 문제는 별도 대조 대상으로 남긴다. 자동 Director 개발과 Arrange clips는 이번 변경 대상이 아니다.

## 제작자 자료에서 확인한 조합

| 경로 | 기반 파일 / 전용 LoRA | 스텝·샘플러 | 영상 / 오디오 shift | 이번 적용 |
|---|---|---|---|---|
| 원본 FL2VA | 공식 FL2VA, 가속 LoRA 없음 | 20, res_multistep / simple | 기반 모델 기본값 12 / 3 | 기존 Base 유지 |
| FL2VA v1.0 544p 가속 | `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors` | **4 또는 8**, Euler / simple | **12 / 3** | 일반 컴포저에 두 명시적 프로필 추가 |
| FL2VA v1.0 768p 전용 가속 | 별도 `fl2v_turbo_4step_v1.0_768p` 파일 | 4, Euler / simple | **6 / 3** | 이번 설치·검증 대상 아님 |
| Ref2VA v0.1 가속 | 공식 Ref2VA + `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors` | 4, Euler / simple | **12 / 3** | 기존 실험 경로 유지, 일반 FL 프로필과 분리 |
| 설치된 DaSiWa Hybrid Turbo v3 | 이미 가속된 별도 체크포인트 | 제작자 해당 버전 예제: 8, Euler / simple | 12 / 3 | FL 가속 LoRA를 중복 적용하지 않음, 이번 직접 비교 아님 |

전용 가속 LoRA는 model 1 / text 0 / both phases로 적용한다. CFG는 1이며 H3 BasicGuider는 추가 CFG 증폭을 하지 않는다. 같은 “4스텝”이라도 모델 작업 종류와 LoRA 버전이 다르면 같은 조합이 아니다. 544p 혼합 비율 어댑터의 명칭은 모든 해상도의 품질 보장이 아니다. 이번 테스트는 기존 512 × 768 설정을 유지한다.

자료: [ModelTC 설정표](https://github.com/ModelTC/Minimax-H3-Turbo), [ModelTC ComfyUI 안내](https://github.com/ModelTC/Minimax-H3-Turbo/blob/main/COMFYUI_SETUP_AND_INFERENCE.md), [공식 Comfy native 안내](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native), [가속 파일 저장소](https://huggingface.co/lightx2v/Minimax-h3-Turbo), [DaSiWa Hybrid v3 해당 버전 메타데이터](https://civitai.com/api/v1/model-versions/3374439).

**공식 JSON을 읽었던 이전 설명을 정정한다.** 처음에는 내부 `BasicScheduler`의 남아 있는 4스텝 위젯 값과 LoRA 노드의 존재만 보고 “FL8 LoRA + 4스텝”이라고 설명했다. 실제 연결을 추적하면 이 값은 Steps Switch 입력에 덮인다. 설치된 공식 t2v/i2v 템플릿은 `Enable Lightning LoRA=false`가 기본이어서 **LoRA OFF + 20스텝 res_multistep/simple**이 활성 경로다. 가속을 켜면 같은 FL8 v1.0 LoRA, model 1, **8스텝 res_multistep/simple**, 기본 shift 12/3을 사용한다. 공식 Ref 템플릿도 기본은 LoRA OFF/20이며, 가속을 켜면 Ref4 v0.1 + 4스텝 res_multistep/simple이다. 내부에 저장된 위젯 값을 연결 입력보다 우선해 해석한 것이 잘못이었다.

이번 AWIW 가속 프로필은 별도 제작자인 ModelTC가 안내한 **Euler/simple 4/8스텝** 조합을 적용했다. 이는 설치된 Comfy 공식 가속 템플릿의 res_multistep 조합과 서로 다른 작성자 설정이며, 어느 한쪽을 이름만으로 더 정확하다고 선택하지 않는다. Base20 경로는 공식 기본과 맞지만, 이번 실행에는 공식 가속 res_multistep 조합의 비교가 포함되지 않았다. 실제 활성 값·노드 연결·설치 템플릿 SHA-256은 [`template-audit.json`](../.development/h3-audio-official-audit-2026-10-17/template-audit.json)에 기록했다. 대상 패키지는 `comfyui-workflow-templates 0.11.82` / `comfyui-workflow-templates-json 0.1.108`이다.

## 적용과 파일

기존 공식 pruned INT8 FL2VA, Qwen3-VL NVFP4 인코더와 전용 VAEs를 사용한다. 거대한 BF16 기반 모델을 새로 받지 않았다. 추가 다운로드는 선택적 FL 가속 LoRA **1,956,193,000 bytes (약 1.82 GiB)** 한 개다.

- 저장소: `lightx2v/Minimax-h3-Turbo`
- 고정 리비전: `62487ee643501626a71502d679f735a23ee6af45`
- SHA-256: `2339acdf19bfe123f46b971ea35d367a84adb85de43627e1eceafa5a5b2b111e`
- 설치 경로: `.awiw-data/downloads/LoRA/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors`
- 모델 허브의 `minimax-h3-fl2va-turbo` 번들로 원본 메타데이터 확인 → 다운로드 → 검증 → 등록 경로에 공개하는 기존 설치 경로를 사용했다. LoRA의 Apache-2.0 표기는 기반 모델 라이선스를 대체하지 않는다.

일반 컴포저의 Sampling profile에서 Base / FL2VA 4 / FL2VA 8을 명시적으로 선택한다. 전용 LoRA·가중치·스텝·샘플러·shift를 함께 적용한다. 기존 스타일 LoRA와 사용자 모델 선택은 보존한다. 이미 가속된 Hybrid나 Ref2VA 모델에 FL LoRA를 자동 중첩하지 않는다. 저장 작업과 자산의 생성 설정에 `samplingProfileId`를 유지해 재사용해도 같은 조합을 복원한다. 파일이나 필수 노드가 없으면 Base가 계속 남으며 다른 모델로 자동 교체하지 않는다.

## 비교 설계와 증거

같은 이미지, 프롬프트, seed 171027, 512 × 768, 24 FPS, 124프레임, 오디오 ON, Balanced로 FL2VA Base20 / FL4 / FL8을 각각 한 번 실행했다. Base와 Turbo는 샘플러까지 포함한 **프로필 전체 비교**이며 LoRA 하나의 인과 효과를 분리한 실험은 아니다. 프롬프트는 제작자 형식의 `integrated_multimodal_description`, `overall_soundscape`, `non_diegetic_music` 세 구획을 사용한다.

실행은 일반 컴포저의 prepare → 새 프로젝트 → generate → 자동 저장 → 자산 연결 API를 거쳤다. 제출 전 실제 그래프의 모델·전용 LoRA·스텝·샘플러·shift를 확인했다. ffprobe로 프레임·길이·해상도·FPS·오디오 32kHz를 확인하고, 자산에 저장된 프로필과 LoRA 설정을 원본과 대조했다. 현재 하드웨어와 같은 조건의 완료 기록에 해당 promptId가 포함되는지도 확인했다. 기존 프로젝트 파일은 해시로 보존 여부를 검사한다.

실측 장비는 RTX 5090 31.8 GiB / RAM 61.6 GiB다. 낮은 GPU에서의 완료·권장 최대 길이·모든 모델 변형의 품질을 증명하지 않는다. 프로필을 추가하며 H3의 124–362프레임 정책을 임의로 늘리지 않았다.

원본 기록과 실행 스크립트는 `.development/h3-profiles-2026-10-17/`에 있다. 실제 파일 저장 성공, 화면 재생 성공과 청취 품질은 별도 항목으로 기록한다.

| 실제 실행 | 출력 | Comfy 실행 시작→원본 저장 완료 | 자산 |
|---|---|---|---|
| FL2VA Base20 | 124프레임, 5.166667초, H.264 + 32kHz AAC | 111.646초 | `image_33ed2dc7-3613-4aae-9949-1427d50fb65c` |
| FL2VA Turbo4 | 같은 124프레임, 5.166667초 | 42.847초 | `image_b16fbf9c-f617-4dd4-86bb-81ce2c7d6b95` |
| FL2VA Turbo8 | 같은 124프레임, 5.166667초 | 115.460초 | `image_e8e41a5a-e479-4780-936f-d252ee73df91` |
| FL2VA Turbo4, 긴 단일 영상 | 362프레임, **15.083333초**, H.264 + 32kHz AAC | 114.097초 | `image_0d26de73-af07-4d32-8e7b-7748edbfb497` |

각각 한 번의 관찰값이다. 8스텝은 초반 모델 초기화 약 40초와 느린 첫 두 스텝이 기록돼 20스텝보다 총 시간이 짧지 않았다. 뒷부분 스텝은 약 2.5–3.4초였다. 따라서 “항상 8스텝이 몇 배 빠르다”는 벤치마크로 쓰지 않는다. 표는 모델 로딩·인코딩·샘플링·디코딩·저장을 포함하고 큐 대기와 자산 검증 시간은 제외한다. API 접수→검증 완료까지는 각각 117.020 / 54.371 / 124.596 / 118.889초였다.

네 실행에서 각각 기존 프로젝트 67 / 68 / 69 / 70개 파일 해시가 보존됐다. 인앱 브라우저에서도 Base/FL4 저장 작업의 프로필 복원을 확인했다. 별도 복사 작업에서 4→8→Base→4 전환 시 실제 고정 스텝과 전용 LoRA 추가/제거를 확인했다. 15초 자산의 **Create with these settings**로 새 프로젝트를 만든 결과 `samplingProfileId=lightx2v-fl2va-v1-4step`, 4스텝, 362프레임, model 1 / text 0 / both와 시작 이미지가 복원됐다. 이 재사용 동작은 추가 생성을 시작하지 않았다. Base20/FL4의 5초 결과와 FL4의 15초 결과는 인앱 플레이어에서 음소거 상태로 끝까지 재생했고, 마지막 결과의 `ended=true`, `readyState=4`, `currentTime=15.083333`을 확인했다. FL8은 프레임과 파일 검증까지 했으며 실제 청취·끝까지 브라우저 재생을 확인한 결과로 표현하지 않는다.

집중 backend/ModelHub/H3 검사 65건과 UI·프로필·길이 안내 관련 검사 246건 묶음이 모두 통과했다. 두 묶음에는 중복 검사가 있으므로 합계를 고유 검사 수로 표현하지 않는다.

## 오디오 문제 해석

이전 Ref4 15초 결과는 사용자가 날카로운 소음을 지적했으므로 오디오 품질 실패 결과다. 디지털 클리핑이 없고 AAC 스트림이 존재한다는 이유로 정상이라고 판정하지 않는다. [제작자 이슈의 금속성 오디오 보고](https://github.com/ModelTC/Minimax-H3-Turbo/issues/10)는 유사 현상의 참고 자료이며 원인 확정이나 해결책은 아니다.

현재 Comfy 0.40.0의 기본 H3 audio shift, ModelSamplingAV와 MiniMaxH3SigmaShift 연결은 제작자 그래프와 대조했다. 과거 버전의 버그를 가정해 custom sampler나 오디오 보정 필터를 추가하지 않았다. FFT·RMS·고주파 에너지·지속 협대역 성분은 파일 간 진단 지표로만 사용한다. 수치가 낮아졌다고 자연스러운 소리라고 단정할 수 없다. 소리를 켠 자동 재생은 하지 않는다.

오디오를 필터·리샘플링·볼륨 보정하지 않고 원본 32kHz 스테레오 AAC에서 PCM을 추출했다. 채널별 파워 평균을 사용해 스테레오 상쇄를 피했다. 짧은 FL 세 조건의 프롬프트·이미지·seed는 같지만 길이가 다른 결과나 Ref2VA와 직접 순위를 매기지 않는다.

| 결과 | RMS dBFS | Peak dBFS | 4kHz 이상 파워 비중 | 지속 협대역 후보 |
|---|---:|---:|---:|---|
| FL Base20, 5.17초 | -31.93 | -14.88 | 4.71% | 없음 |
| FL Turbo4, 5.17초 | -33.25 | -18.05 | 4.00% | 약 398 / 801Hz |
| FL Turbo8, 5.17초 | -33.39 | -18.70 | 4.33% | 없음 |
| FL Turbo4, 15.08초 | -31.19 | -17.61 | 10.04% | 없음 |
| Ref Base20, 15.08초, 이전 Ref4와 같은 입력 | -30.96 | -14.62 | 17.49% | 없음 |
| 이전 Ref Turbo4, 15.08초, 사용자 청취 실패 | -26.97 | -11.46 | 27.83% | 약 2000Hz |

모두 디코딩한 PCM에 full-scale 근접 샘플은 없었다. 협대역 후보는 0.256초 FFT / 0.128초 hop에서 명시된 주파수·점유율 기준으로 추출한 진단값이며, 새소리나 다른 정상적인 유음도 포함할 수 있다. 잡음 판정 점수나 안전성 보증이 아니다. FL4의 짧은 결과에도 지속 성분이 있으므로 “전용 LoRA로 바꾸어 오디오가 완전히 고쳐졌다”고 결론내리지 않는다.

Ref Base20 대조는 기존 Ref4의 **참조 ID·모델·prompt·seed·해상도·길이·오디오 설정을 유지**하고 Base 프로필/20스텝/가속 LoRA 제거/출력 폴더만 바꿨다. 실제 실행은 약 365.017초, 362프레임 15.083333초 파일 저장이 완료됐다. promptId `eeff17ca-115f-433c-8005-fc318f20a87e`, 파일 `output/comfy/H3-Profiles-2026-10-17/refbase20/AWIW_Video_00001_.mp4`. 앞선 Ref4보다 고주파 비중과 지속 협대역 성분은 낮았으나 샘플러를 포함한 프로필 전체 비교이며 LoRA 단독 원인을 증명하지 않는다. 실제 청취 정상 여부는 확인되지 않았다. 일반 FL2VA 자산 경로에 Ref2VA를 억지로 등록하는 가드는 해제하지 않았다.

최종 Ref 대조에서도 이전 프로젝트 71개 파일 해시가 보존됐다. 모든 생성 작업 완료·메모리 해제 기록·앱 활성 작업 0·Comfy 실행/대기 큐 0을 확인했다. 새 LoRA의 실제 로컬 SHA-256도 카탈로그 값과 일치했다. 최종 상태는 `completion.json`, 실측 엔진/장비는 `runtime-stats.json`, 무음 재생 완료 화면은 `profile-15s-proof.png`에 보관한다.

완료 후 검증 스크립트가 MP4 메타데이터에 Comfy가 덧붙인 `LoadImage.is_changed` 캐시 해시 때문에 한 번 멈췄다. 생성 실패가 아니며 같은 파일을 재검사했다. 이 해시가 원래 참조 이미지의 내용 해시와 일치하는지 확인한 뒤 생성 입력 그래프를 대조했고 통과했다. 이 과정에서 영상을 재생성하지 않았다.

## 현재 사용 기준

- 일반 T2V/I2V: **FL2VA 전용 4/8 프로필**을 사용한다. 빠른 시도는 4, 음성·움직임을 더 신중히 비교할 후보는 8/원본이다. 8이 이번 모든 장면에서 더 좋거나 항상 빠르다고 검증한 것은 아니다.
- 원본 비교: Base를 선택하고 원하는 스텝을 지정한다. Base는 가속 LoRA를 제거하며 기본값은 20이다.
- Ref2VA: 실험 경로로 유지한다. 기존 Ref4의 오디오 문제가 해결됐다는 표시나 기본 추천은 하지 않는다.
- DaSiWa Hybrid/FastH3 등 별도 가속 체크포인트: 해당 제작자의 조합이 필요하다. 이번 FL LoRA를 중첩하지 않는다. 이번 실행 결과를 그 모델들의 검증 기록으로 사용하지 않는다.
