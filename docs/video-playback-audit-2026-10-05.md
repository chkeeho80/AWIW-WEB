# 영상 끊김·밝기 변화 및 Wan 진행률 확인

2026-10-05 실제 완료된 Composer 작업을 읽고, 저장된 MP4를 CPU로 분석했다. 앱 코드·생성 설정·ComfyUI 실행 상태는 변경하지 않았고 새 영상 생성도 실행하지 않았다.

## 실제 비교 조건

| 항목 | LTX | Wan |
| --- | --- | --- |
| 작업 | `157612e9-6f77-4820-a1e5-2002f72b1e25` | `3349a651-6808-4c07-8573-8303d8629c61` |
| 모델 | DasiwaLTX23 DragonLeap V4 | DasiwaWAN22 I2V14B Lightspeed SnatchKiss High/Low V11 full_fp8 |
| 크기·프레임·FPS | 512×768, 241프레임, 24FPS | 동일 |
| 시작 이미지·프롬프트 | 동일 | 동일 |
| Steps / CFG | 20 / 3 | 20 / 3.5 |
| 오디오 | 켜짐 | 꺼짐 |
| Seed | 3551360081 | 2759457352 |
| 실행 시간 | 94.26초 | 950.14초 |

이미지·프롬프트와 출력 조건은 같지만 모델, 시드, CFG, 오디오와 내부 샘플링 구조가 다르다. 이 결과를 각 모델 계열 전체의 품질·속도 비교로 일반화할 수 없다.

## 확인된 사실

1. Wan 워크플로는 하나의 샘플링 스케줄을 두 전문가로 나눈다. 저장된 실제 그래프는 첫 KSamplerAdvanced가 0→10, 두 번째가 10→20을 실행한다. 두 번째는 `add_noise: disable`로 첫 결과를 이어받는다. 총 20스텝이며 두 번의 완전한 20스텝 생성이 아니다. Comfy 로그는 전반부 7분 21초, 후반부 7분 23초를 기록했다. 현재 UI는 두 노드를 같은 sampling 단계 및 해당 노드의 진행률로 표현한다.
2. ffprobe로 두 파일 모두 H.264, yuv420p, 512×768, 평균/표기 24FPS, 실제 읽힌 241프레임, 10.041667초임을 확인했다. FPS 설정이 저장 단계에서 바뀌거나 프레임 수가 빠진 흔적은 없다. 이 확인만으로 브라우저에서 프레임을 떨어뜨리는 별도 가능성까지 배제하지는 않는다.
3. 저장된 실제 그래프는 두 모델 모두 `VAEDecodeTiled`, `tile_size:512`, `overlap:64`, `temporal_size:32`, `temporal_overlap:8`을 사용했다. ComfyUI의 시간 압축 및 타일 위치 계산에서는 24프레임 간격의 디코딩 구간 경계가 생긴다.
4. 같은 날 직전 LTX 고개 회전 영상 `b0af9e83-bd9d-417d-b62b-36bab0f7cd48`의 25·49·73·97·121·145·169·193·217번째 프레임은 전 프레임 대비 차이가 큰 상위 10프레임 중 9개다. 경계 부근을 제외한 프레임과 비교하면 해당 경계의 평균 픽셀 차이는 약 2.53배이고, 최신 LTX는 약 2.50배, Wan은 약 2.01배다. 128픽셀 너비로 축소한 회색조 프레임의 signalstats를 분석한 값이며 실제 동작과 밝기 변화를 함께 포함한다.
5. 사용자가 저장한 `LTX 2.3 Smooth Workflow.json`와 `Wan22_I2V_14B_Create_default.json`에는 전체 `VAEDecode` 경로가 있다. 이들은 모델과 샘플링 설정도 현재 Composer와 달라 완전히 같은 비교 대상은 아니다.
6. 선택한 Wan SnatchKiss V11의 해시와 연결된 저장된 제작자 메타데이터는 증류 모델임을 명시한다. [제작자 모델 설명](https://huggingface.co/darksidewalker/DaSiWa-WAN2.2-I2V)은 증류형 4스텝과 비증류형 20–30스텝을 구분한다. [제작자 FastFidelity 85 워크플로](https://raw.githubusercontent.com/darksidewalker/dasiwa-comfyui-workflows/main/C-AiO/DaSiWa%20WAN%202.2%20i2v%20FastFidelity%20C-AiO-85.json)의 같은 Lightspeed 제품군 안내는 총 4스텝, 전환 2, CFG 1을 기본으로 제시한다. 현재 Composer는 원본 Wan 기준 20스텝·CFG 3.5를 해당 변형에도 사용한다. 정확한 V11에 대한 수정 후 품질은 아직 재검증하지 않았다.
7. Wan 파일은 각각 약 17.9GiB이며 두 개를 사용한다. Comfy 로그도 전문가 각각 약 18330MB의 모델 스테이징과 CPU 오프로딩 구성을 기록한다. RAM·VRAM 압력이 커지는 것은 이 작업 구성과 부합한다. 로그만으로 전체 지연 중 메모리 전송이 차지한 비율은 계산할 수 없다.

## 판단과 다음 확인

**가장 강한 재생 불연속 원인 후보는 지나치게 짧은 시간 타일로 디코딩하는 설정이다.** 1초 간격의 불연속 패턴과 구현상 경계가 일치하지만, 같은 잠재 영상에서 디코딩만 바꾸는 A/B는 실행하지 않았으므로 유일한 원인으로 확정하지 않는다.

먼저 같은 시드·모델·프롬프트를 유지해 디코딩 정책만 비교한다. 정상 메모리 모드에서는 시간 문맥을 넓게 유지하고 낮은 메모리 모드는 명시적으로 구분할 필요가 있다. 이어서 검증된 모델별 샘플링 프리셋을 적용하고, Wan 진행률은 고노이즈/저노이즈 단계와 전체 진행 상황을 구분한다. 프레임 보간으로 현재 증상을 덮기 전에 원본 프레임의 불연속을 해결한다.

구현 근거: [컴파일러](../backend/comfy-video-workflow.mjs), [단계 판별](../backend/comfy-video-stage.mjs), [UI 진행률](../src/composer-video-execution.js). 로컬 분석 데이터는 `.development/legacy/tmp/video-playback-audit-2026-10-05.json`와 `.development/legacy/tmp/video-frame-inspect-2026-10-05.json`에 보관했다.
