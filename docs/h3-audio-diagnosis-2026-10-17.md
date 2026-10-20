# H3 오디오 진단 — 원본·가속, 생성·저장 경로 분리

2026-10-17. **오디오 문제가 해결됐다는 결론은 아직 없다.** 사용자는 기존 비교 음원 모두에서 잡음을 들었고, Ref2VA와 FL2VA 각각의 4스텝 결과를 더 나쁘게 평가했다. 이번 기록은 생성 모델, attention 구현, AAC 저장의 영향을 분리하기 위한 근거다. Director와 Arrange clips 및 기존 사용자 작업은 변경하지 않았다.

## 실제 청취 결과

사용자가 프로필 이름 대신 A–E 라벨로 제시된 기존 음원을 직접 듣고 답했다. 개발 에이전트가 직접 들었다는 의미가 아니다. 플레이어의 초기 볼륨은 같지만 원본 음원의 RMS를 일치시키는 보정은 하지 않았다.

| 라벨 | 실제 파일 | 사용자 반응 |
|---|---|---|
| A | Ref2VA Base20, 15.08초 | 잡음 있음 |
| B | Ref2VA Turbo4, 같은 입력·길이 | A보다 잡음 심함 |
| C | FL2VA Base20, 5.17초 | 잡음 있음 |
| D | FL2VA Turbo8, 같은 입력·길이 | 잡음 있음 |
| E | FL2VA Turbo4, 같은 입력·길이 | 작은 볼륨에서는 C/D와 차이가 적었지만 볼륨을 높이면 셋 중 잡음이 가장 심함 |

따라서 “원본은 정상이고 가속만 문제”나 “FL 전용 LoRA로 모두 해결”이라고 말할 수 없다. 의도한 소리 자체에 시냇물·나뭇잎·새소리가 포함되므로 광대역 성분만으로 불쾌한 잡음을 구분할 수도 없다. A/B와 C/D/E는 각각 비교하며, 서로 다른 모드·길이·프롬프트의 Ref와 FL을 한 품질 순위로 묶지 않는다.

원본 피드백, 파일 대응 및 해시: [`human-listening.json`](../.development/h3-audio-cause-2026-10-17/human-listening.json), [`perception-manifest.json`](../.development/h3-audio-cause-2026-10-17/perception-manifest.json). 기존 설정·생성 기록은 [H3 sampling profiles](h3-sampling-profiles-2026-10-17.md)에 있다.

## 로컬 오디오 분석 모델은 검증 실패

설치된 `gemma4:e4b`에 영상 정보·프롬프트·프로필·주파수 분석값을 주지 않고 실제 오디오와 대조 음원을 전달했다. 그러나 완전한 무음 X를 지속적인 저주파 웅웅거림으로 묘사했고, 간헐적인 순음 Y도 일정한 웅웅거림으로 설명했다. **이 모델의 묘사는 오디오 품질 평가나 청취 대체 근거에서 제외한다.**

또한 이 실험의 모델 입력은 mono 16kHz로 변환되어 8kHz 이상을 포함하지 않는다. 원본 32kHz 스테레오 WAV는 별도로 보존했다. 이는 오디오 진단을 위한 별도 입력 변환이며 제품 출력에 필터를 적용한 것이 아니다.

근거: [`perception-assessment.json`](../.development/h3-audio-cause-2026-10-17/perception-assessment.json), [`perception-responses.json`](../.development/h3-audio-cause-2026-10-17/perception-responses.json). 모델이 그럴듯하게 설명했다고 정상 판정을 내리지 않는다.

## 현재 파이프라인 확인

Comfy 0.40.0의 실제 설치 코드와 제출 그래프를 확인했다.

- H3는 영상·오디오 latent를 함께 생성한다. `VAEDecodeAudio`는 packed NestedTensor의 마지막 오디오 스트림을 선택한다.
- H3 audio VAE는 float32, 32kHz, 스테레오다. decoder는 BigVGAN이며, 이번 디코딩에 전역 Sage attention을 직접 사용하는 경로는 없다.
- `VAEDecodeAudio`는 `std * 5 > 1`일 때만 감쇠한다. 조용한 소리를 증폭하는 정규화는 하지 않는다.
- `CreateVideo → SaveVideo`는 원래 32kHz를 유지해 PyAV AAC로 저장한다. 이 MP4 경로에서 AWIW가 추가 ffmpeg 변환·필터·리샘플링을 수행하지 않는다.
- native `VideoFromComponents`는 AAC bitrate를 명시하지 않아 이번 출력이 약 128kbps로 저장됐다. 샘플레이트를 잘못 붙이거나 중복 리샘플링한 결함은 발견하지 않았다.
- H3의 기본 video/audio shift 12/3과 Turbo의 `MiniMaxH3SigmaShift`가 sampler 및 DiT 양쪽에 연결되는 것을 확인했다. Ref4는 Ref 전용 LoRA model 1 / text 0, Euler/simple 4스텝이다.

근거 코드: [`backend/comfy-video-workflow.mjs`](../backend/comfy-video-workflow.mjs), native [`nodes_audio.py`](../runtimes/native/ComfyUI/comfy_extras/nodes_audio.py), [`sd.py`](../runtimes/native/ComfyUI/comfy/sd.py), [`audio_vae.py`](../runtimes/native/ComfyUI/comfy/ldm/minimax/audio_vae.py), [`video_types.py`](../runtimes/native/ComfyUI/comfy_api/latest/_input_impl/video_types.py), [`nodes_minimax_h3.py`](../runtimes/native/ComfyUI/comfy_extras/nodes_minimax_h3.py).

설정 기준은 [ModelTC 설정표](https://github.com/ModelTC/Minimax-H3-Turbo), [ComfyUI 안내](https://github.com/ModelTC/Minimax-H3-Turbo/blob/main/COMFYUI_SETUP_AND_INFERENCE.md), [공식 native 설명](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native)이다. 유사한 [금속성 오디오 보고](https://github.com/ModelTC/Minimax-H3-Turbo/issues/10)는 원인 확정이나 해결책으로 취급하지 않는다.

## 공식 템플릿의 실제 연결 재감사 — 이전 설명 정정

설치된 `comfyui-workflow-templates 0.11.82` / `comfyui-workflow-templates-json 0.1.108`의 T2V/I2V/Ref JSON을 노드 링크와 상위 subgraph 입력까지 추적했다. 이전에는 내부 `BasicScheduler`의 저장 위젯 값 4와 LoRA 노드의 존재를 보고 공식 FL 경로를 “LoRA + 4스텝”이라고 설명했는데, 이는 잘못된 읽기였다. **연결된 Steps/Model Switch가 내부 위젯을 덮으며, 기본 `Enable Lightning LoRA=false`는 LoRA를 사용하지 않고 20스텝을 선택한다.**

| 작성자 경로 | 실제 기본 / 가속 활성 경로 | 우리 비교와의 관계 |
|---|---|---|
| 설치된 Comfy 공식 FL 템플릿 | 기본: LoRA OFF, 20 res_multistep/simple. 가속 ON: FL8 v1.0, model 1, 8 res_multistep/simple, shift 12/3 | Base는 일치. 공식 가속 res_multistep 실행은 이번 비교에 없음 |
| 설치된 Comfy 공식 Ref 템플릿 | 기본: LoRA OFF, 20 res_multistep/simple. 가속 ON: Ref4 v0.1, model 1, 4 res_multistep/simple, shift 12/3 | Base는 일치. 우리 Ref4는 ModelTC의 Euler 조합 |
| ModelTC FL8 v1.0 안내 | 4 또는 8 Euler/simple, model 1, shift 12/3 | 이번 FL4/FL8에 적용한 별도 작성자 계약 |

따라서 “공식 그대로 가속을 검증했다”거나 “Euler이므로 무조건 잘못”이라고 둘 중 하나로 단정하지 않는다. 동일 파일에 대해 두 작성자가 제공하는 sampling 조합이 다르며, 앞선 테스트는 ModelTC 조합이었다. 더구나 지금까지 청취 비교한 내용은 모두 물·나뭇잎·새소리를 요구하는 같은 소재이므로, 명확한 대사·음악 등 다른 오디오 내용의 품질까지 확인한 결과가 아니다.

실파일 header도 확인했다. FL8 v1.0과 Ref4 v0.1의 LoRA A/B 208쌍은 각각의 pruned INT8 base에 target 누락·모양 불일치가 없으며, AdaLN/time/audio output head를 직접 patch하지 않는다. 따라서 이번 문제를 AdaLN curve 차원의 불일치로 설명할 근거는 찾지 못했다. 공식 base의 audio input/output head는 F32이고 Hybrid V3에서는 BF16이지만, 이번 비교에 Hybrid는 사용하지 않았다.

설치 Ref4의 전체 SHA-256은 `5b9ab5ade15d0775676d01a907268a69a1468dc6033b3b0d3ded5502f3ebb84c`, 1,956,193,000바이트로 공식 HF 메타데이터와 일치한다. LoRA header의 `base_model` 문자열은 Ref 파일에서도 FL2VA로 남아 있으므로 그 문자열만 보고 잘못된 FL 파일을 설치했다고 판정하지 않는다. 연결·파일 checksum·shape 일치는 청취 품질 보증이 아니다.

정확한 템플릿 경로, 세 JSON의 SHA-256, Switch와 연결 입력, 활성 기본/가속 값, header·Ref checksum 근거는 [`template-audit.json`](../.development/h3-audio-official-audit-2026-10-17/template-audit.json)에 있다. [이전 설정 문서](h3-sampling-profiles-2026-10-17.md)의 잘못된 문장도 정정했다. 이 감사에서는 추가 GPU 실행이나 제품 변경을 하지 않았다.

## 같은 입력의 raw FLAC·AAC 및 attention 대조

기존 문제의 Ref4 입력을 복제했다. 모델, LoRA, prompt, reference PNG 내용 해시, seed 171027, 512×768, 362프레임/24fps, 4스텝, Euler/simple, shift 12/3은 모두 유지했다. 각 생성에서 **같은 `VAEDecodeAudio` 출력**을 MP4/AAC와 FLAC 두 갈래로 저장했다.

두 번째 실행에만 native `ModelAttentionBackend(attention='pytorch attention')`를 LoRA+shift 뒤에 추가하고 Guider/Scheduler 양쪽이 그 모델을 사용하도록 연결했다. 전역 Sage 실행 옵션과 사용자 런처 설정은 유지했다. 따라서 이 대조는 attention 구현의 영향이며 기반 모델 INT8 양자화 여부를 바꾼 실험은 아니다.

| 생성 | prompt ID | 확인 |
|---|---|---|
| Ref4 / Sage | `5522a9b0-8f5e-412d-8a3d-f44d604a1495` | MP4 362프레임 및 FLAC 저장 완료 |
| Ref4 / PyTorch override | `9e807f31-7973-4f54-8524-093110b88359` | 같은 설정의 MP4 및 FLAC 저장 완료 |

원본과 비교한 전체 그래프 입력, 두 파일에 들어간 prompt metadata 및 runtime cache hash, 32kHz/2ch, 출력 경로·파일 해시를 검증했다. 두 실행 각각 기존 프로젝트 74개 해시가 보존됐다. native 실험으로 수행했으며 일반 자산의 Ref2VA 등록 가드를 변경하지 않았다.

비교는 32kHz 스테레오를 유지한 float32 PCM으로 디코딩하고 채널을 합쳐 상쇄하지 않고 처리했다. ±1024샘플 범위의 FFT 상관으로 지연을 확인한 결과 두 경우 모두 0샘플이었다. AAC 끝 패딩 928샘플을 제외하고 공통 482,400샘플, 15.075초를 비교했다. 필터·게인·시간 보정은 하지 않았다. 저장 FLAC 자체는 **16비트 PCM**이므로 디코더의 원래 float32 tensor와 비트 단위 동일한 원본은 아니다.

| 생성 | AAC 대 FLAC correlation | 오차 SNR | FLAC 4kHz 이상 파워 | AAC 4kHz 이상 파워 |
|---|---:|---:|---:|---:|
| Sage | 0.9320 | 8.73dB | 28.30% | 27.83% |
| PyTorch override | 0.9236 | 8.24dB | 28.51% | 27.36% |

**주의할 해석:** 자동 “지속 톤” 불리언만 보면 Sage FLAC에는 없고 AAC에 2kHz가 있는 것처럼 보인다. 세부값을 보면 FLAC에도 이미 정확히 2kHz 후보가 존재한다. FLAC 점유율은 53.85%·최장 연속 0.896초·협대역 에너지 2.12%, AAC는 52.99%·1.024초·2.21%다. AAC에서만 선언한 1초 기준을 간신히 넘었다. 이것을 AAC가 없던 톤을 만들었다고 해석하면 안 된다. PyTorch FLAC에도 2kHz 후보가 있고 점유율 47.01%, 최장 연속 0.768초로 선언한 지속 기준에 미달한다.

Sage와 PyTorch FLAC끼리의 correlation은 0.9071로 파형은 달라졌지만, 양쪽의 광대역 성분 및 2kHz 후보가 남는다. 수치만으로 어느 쪽이 덜 거슬린다고 판정하거나 Sage를 원인에서 완전히 배제할 수 없다. 후속 K/L/M/N 청취에서 raw/AAC 및 PyTorch 결과 모두 사용하기 어려운 기계적인 소리로 평가됐다. 따라서 PyTorch나 높은 AAC bitrate를 적용하면 해결된다고 판정할 수 없다.

근거: [`diagnostic.mjs`](../.development/h3-audio-cause-2026-10-17/diagnostic.mjs), [`result-ref4-sage.json`](../.development/h3-audio-cause-2026-10-17/result-ref4-sage.json), [`result-ref4-pytorch.json`](../.development/h3-audio-cause-2026-10-17/result-ref4-pytorch.json), [`compare-codecs.py`](../.development/h3-audio-cause-2026-10-17/compare-codecs.py), [`codec-comparison.json`](../.development/h3-audio-cause-2026-10-17/codec-comparison.json).

## 같은 생성 오디오의 AAC bitrate만 바꾼 CPU 대조

GPU 재생성 없이 Sage 결과의 동일한 16비트 FLAC 하나를 Comfy venv PyAV로 인코딩했다. native와 같이 32kHz 스테레오 planar float32 전체 프레임, PTS 0, AAC/MP4, flush 순서를 사용하고 `stream.bit_rate`만 128000/256000으로 바꿨다. 각 조건을 한 번씩 수행했다. 두 결과는 진단용 `.m4a`이며 실제 저장 영상은 수정하지 않았다.

| 설정 | 실제 stream bitrate | FLAC 대비 correlation | 오차 SNR |
|---|---:|---:|---:|
| AAC 128k | 128,239bps | 0.9360 | 9.00dB |
| AAC 256k | 256,105bps | 0.9974 | 22.69dB |

이번 소리에서 256k의 파형 오차가 작아졌고 SNR이 13.69dB 높아졌다. **이는 저장 충실도의 개선이며 생성 잡음이나 불쾌한 소리가 없어졌다는 결과가 아니다.** 원래 디코더 float32 대신 저장 FLAC를 입력으로 쓴 양자화 차이도 있다. bitrate 변경을 제품에 적용하거나 256k를 청취 품질 통과로 표시하지 않았다.

근거: [`bitrate-control.py`](../.development/h3-audio-cause-2026-10-17/bitrate-control.py), [`bitrate-control/ref4-sage/report.json`](../.development/h3-audio-cause-2026-10-17/bitrate-control/ref4-sage/report.json).

## 후속 청취 비교 — 네 조건 모두 사용 불가

[로컬 K/L/M/N 비교 페이지](http://127.0.0.1:4197/)는 같은 15.075초, 32kHz 스테레오 WAV를 수동 재생한다. 자동 재생은 없고 초기 플레이어 볼륨은 모두 15%다. 신호의 게인·리샘플링·잡음 제거는 적용하지 않았다. WAV는 16비트이며 AAC 끝 여분만 공통 구간에서 제외했다.

| 라벨 | 의미 | 분리하는 차이 |
|---|---|---|
| K | Sage 결과의 압축 전 FLAC를 PCM으로 재생 | 기준 |
| L | 같은 생성의 native MP4/AAC 약 128k를 PCM으로 재생 | K/L: 저장 과정 |
| M | 같은 입력의 PyTorch override FLAC를 PCM으로 재생 | K/M: 생성 attention 구현 |
| N | K의 저장 FLAC를 AAC 256k로 인코딩한 뒤 PCM으로 재생 | K/N 및 L/N: 압축 충실도와 청취 차이 |

사용자는 K/L/M/N 네 조건 모두 거슬리는 기계적인 소리이며 사용할 수 없다고 평가했다. 따라서 raw FLAC, PyTorch attention, AAC 256k 어느 것도 이번 입력에서 청취 통과하지 못했다. 이 기록은 사용자의 피드백 요약이며 에이전트가 직접 들었다는 의미가 아니다. 더 세밀한 우열을 듣기 위해 같은 음원의 청취를 다시 요구하지 않는다. 피드백은 [`human-listening.json`의 phase2](../.development/h3-audio-cause-2026-10-17/human-listening.json), 파일 출처·해시·변환 명령은 [`paired-audition-manifest.json`](../.development/h3-audio-cause-2026-10-17/paired-audition-manifest.json), 페이지 코드는 [`paired-audition.mjs`](../.development/h3-audio-cause-2026-10-17/paired-audition.mjs)에 있다. 페이지 링크는 로컬 비교 서버가 실행 중일 때 사용할 수 있다.

## 현재 노드에서 높은 AAC bitrate를 지정할 수 있는가

현재 설치된 `SaveVideo`에는 오디오 bitrate 입력이 없다. `format.codec.encoding`에서 전달하는 값도 영상 CRF뿐이다. `CreateVideo`와 `VIDEO.save_to` API 역시 오디오 bitrate·codec options를 노출하지 않는다. `SaveAudioAdvanced`의 선택지는 FLAC/MP3/Opus이며 AAC는 없다. 따라서 기존 UI나 그래프에 bitrate 숫자 하나를 붙이는 것으로 native MP4 저장 품질을 바꿀 수 없다.

설치된 실험용 `H3RelayAssembleRaw`는 audio_bitrate 입력이 있지만 Relay sequence 전용이어서 일반 `VIDEO`의 교체 노드가 아니다. 기존 AWIW 클립 조립 경로는 AAC 192k/48k 재인코딩을 사용하므로 이미 저장된 128k의 손실을 복구할 수도 없다. 이번에는 native/vendor 또는 제품 코드를 수정하지 않았으며, 이 제한을 피하려고 보류된 Relay나 별도 저장 파이프라인을 연결하지 않았다. 제품에서 지원하려면 native 저장 API가 원래 디코딩 오디오의 목표 bitrate를 받을 수 있어야 한다.

## 현재 결론과 남은 구분

1. 사용자의 청취 피드백으로 4스텝의 잡음 열화가 두 생성 모드에서 관찰됐다. 다만 원본과 8스텝도 무잡음으로 통과한 것은 아니다.
2. 현재 앱 연결에서 샘플레이트·dtype·오디오 latent 선택의 확정적 결함은 발견하지 않았다.
3. 2kHz 성분은 AAC 이전의 생성·디코딩 결과에도 존재한다. attention을 PyTorch로 바꾸기만 하면 없어지는 현상도 아니다. 한 샘플로 모델·LoRA·양자화 각각의 책임을 확정할 수 없다.
4. native 기본 AAC 약 128k가 이번 광대역 오디오의 파형을 상당히 바꾼다. 256k CPU 대조는 저장 오차를 줄였지만 사용자 청취에서는 여전히 사용 불가였다. **저장 충실도 상승을 생성 오디오 문제의 해결로 취급하지 않는다.**
5. 같은 음원의 반복 청취 대신 공식 예제의 실제 활성 경로·LoRA 버전·작성자 설정과 우리 경로의 차이를 먼저 정리한다. 새 모델 다운로드·무작위 재시도·잡음 제거 필터를 먼저 추가하지 않는다. 별도 Yue2/ACE 등으로 음악을 생성해 조합하는 방향은 native 오디오 문제와 구분해 검토한다.

개발 에이전트의 청취를 가장하거나 다른 로컬 모델의 설명·FFT 수치를 인간 청취 통과로 바꾸지 않는다. 이번 수치 보고서의 `listenVerdict=unverified`는 해당 스크립트가 청취하지 않았다는 뜻이며, 위에 별도로 기록한 사용자의 실제 피드백을 취소하는 표기가 아니다.

## 실행 종료

모든 생성 완료 뒤 앱 실행 작업 0개, Comfy 실행·대기 큐 0개, Ollama 로드 모델 0개를 확인하고 Comfy 모델 캐시를 해제했다. 기존 영상 프로젝트 74개는 최종 해시 대조에서도 변경·추가가 없었다. 근거: [`post-diagnostic-resource-status.json`](../.development/h3-audio-cause-2026-10-17/post-diagnostic-resource-status.json), [`project-preservation-final.json`](../.development/h3-audio-cause-2026-10-17/project-preservation-final.json).
