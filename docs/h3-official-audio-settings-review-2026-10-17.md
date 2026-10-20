# H3 오디오: 제작자 설정과 공개 사례 재검토

확인일: 2026-10-17. 이 문서는 공개 자료와 워크플로 JSON의 읽기 전용 조사다. 이번 조사에서 모델 다운로드, GPU 생성, 원격 영상 다운로드·재생, 제품 코드 변경은 하지 않았다. 공개 데모의 음질을 직접 청취했다고 주장하지 않는다.

## 확인된 차이

**H3의 네이티브 오디오가 전반적으로 사용 불가능하다는 근거는 없다.** 오디오를 포함한 제작자 데모와 사용자 성공·실패 제보가 함께 있다. 우리가 설치하고 비교했던 구형 544p FL2VA v1.0 및 Ref2VA v0.1의 결과를 다른 버전·구성 전체로 일반화하면 안 된다.

가장 구체적인 신규 근거는 제작자의 **FL2V 4-step v1.2 768p** 발표다. 제작자는 v1.1과 같은 입력·프롬프트·시드·추론 설정으로 비교한 두 영상을 게시하며, v1.2가 오디오의 안정성과 잡음을 개선했다고 설명한다. 이는 개선 목적과 공개 비교의 근거이며, 우리 로컬 환경에서의 성공 검증은 아니다. 일부 댓글은 시각 세부 묘사의 저하도 지적한다. [공식 발표 #52](https://huggingface.co/lightx2v/Minimax-h3-Turbo/discussions/52)

## 서로 구분해야 하는 설정

모든 행은 별도 파일 조합이다. 768p FL 파일의 영상 shift 6을 기존 544p 파일에 그대로 적용하거나 FL LoRA를 Ref LoRA 대신 사용하면 같은 제작자 설정 재현이 아니다.

| 구분 | 정확한 LoRA 파일 | 스텝 | 샘플러 / 스케줄러 | 영상 / 오디오 shift | 공개된 범위 |
|---|---|---:|---|---|---|
| 현재 설치 FL2VA v1.0 | `minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors` | 4 또는 8 | Euler / simple | 12 / 3 | 훈련 544p, 혼합 화면비 |
| 현재 설치 Ref2VA v0.1 | `minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors` | 4 | Euler / simple | 12 / 3 | Ref2VA, 훈련 544p, 혼합 화면비 |
| 신규 FL2VA v1.0 768p | `minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors` | 8 | Euler / simple | 6 / 3 | 제작자 권장 출력은 최대 768p; 훈련표는 1344×768 |
| 신규 FL2VA v1.2 768p | `minimax_h3_fl2v_turbo_4step_v1.2_768p_comfyui_bf16.safetensors` | 4 | Euler / simple 기반 | 6 / 3 | 제작자 발표가 최대 768p와 오디오 개선을 명시 |

근거: [ModelTC 설정표](https://github.com/ModelTC/Minimax-H3-Turbo), [ComfyUI 추론 가이드](https://github.com/ModelTC/Minimax-H3-Turbo/blob/main/COMFYUI_SETUP_AND_INFERENCE.md), [768p 8스텝 공식 발표 #48](https://huggingface.co/lightx2v/Minimax-h3-Turbo/discussions/48), [v1.2 공식 발표 #52](https://huggingface.co/lightx2v/Minimax-h3-Turbo/discussions/52).

v1.2 발표 자체는 scheduler와 LoRA 강도를 열거하지 않는다. 위의 simple은 같은 제작자의 ComfyUI 예제·가이드에 근거한 기본 경로이며, 발표만으로 v1.2 데모의 모든 내부 설정을 확인했다는 뜻은 아니다. ComfyUI 예제의 LoRA 강도는 1이다. v1.2 발표에는 별도의 BF16 비양자화 기반 모델이나 unpruned 기반 모델을 필수로 요구하는 문구가 없다. 그렇다고 모든 양자화 파일에서 동일한 품질을 보장한다는 뜻도 아니다.

**해상도 해석 수정:** 훈련표의 1344×768만 보고 768p LoRA가 낮은 해상도를 권장하지 않는다고 단정하면 부정확하다. 공식 발표 #48과 #52에는 최대 768p라고 쓰여 있다. 512×768이나 약 0.4 MP를 기술적으로 시험할 근거는 있지만, 특정 저해상도·화면비·하드웨어의 품질 및 속도 보장은 별도다. #52의 0.4 MP 성공 댓글도 사용자 제보이지 통제된 하드웨어 검증이 아니다.

## 신규 후보의 고정 파일 정보

Hugging Face의 파일 업로드 커밋 및 LFS 포인터를 확인했다. v1.2는 고정 revision의 HF API 메타데이터도 대조했다. 가중치 본문은 내려받지 않았다.

| 항목 | 768p 8-step v1.0 | 768p 4-step v1.2 |
|---|---|---|
| 저장소 | `lightx2v/Minimax-h3-Turbo` | `lightx2v/Minimax-h3-Turbo` |
| revision | `f3d9da6dac47dcb985684ca150f02893f619a171` | `2f015e66b37c585cea9dc4ae6f1850ea8788e742` |
| 크기 | 1,956,193,000 bytes | 1,956,193,000 bytes |
| SHA-256 | `08cfe946033af7d27719b964b6e0a0e50c32138daabbd6ce4137e23df6bf9980` | `c8168ebc17bbacc4296103dda2fec1ba85b24392fa08cf2bfbcef0cff0dc3cc8` |
| 배포 표기 | Apache-2.0 | Apache-2.0, gated=false 확인 |

[8-step 파일 업로드 커밋](https://huggingface.co/lightx2v/Minimax-h3-Turbo/commit/f3d9da6dac47dcb985684ca150f02893f619a171), [8-step 고정 LFS 포인터](https://huggingface.co/lightx2v/Minimax-h3-Turbo/raw/f3d9da6dac47dcb985684ca150f02893f619a171/minimax_h3_fl2v_turbo_8step_v1.0_768p_comfyui_bf16.safetensors), [v1.2 파일 업로드 커밋](https://huggingface.co/lightx2v/Minimax-h3-Turbo/commit/2f015e66b37c585cea9dc4ae6f1850ea8788e742), [v1.2 고정 파일 정보](https://huggingface.co/api/models/lightx2v/Minimax-h3-Turbo/revision/2f015e66b37c585cea9dc4ae6f1850ea8788e742?blobs=true). LoRA 라이선스는 기반 모델 라이선스를 대체하지 않는다.

현재 설치된 FL 544p 파일의 기존 고정 정보는 revision `62487ee643501626a71502d679f735a23ee6af45`, SHA-256 `2339acdf19bfe123f46b971ea35d367a84adb85de43627e1eceafa5a5b2b111e`다. 현재 설치·실측 기록은 [기존 프로필 문서](h3-sampling-profiles-2026-10-17.md)에 있다.

## 제작자 ComfyUI 예제를 실제 값으로 읽은 결과

[I2V 예제 JSON](https://github.com/ModelTC/Minimax-H3-Turbo/blob/main/example_workflows/video_minimax_h3_i2v_lightx2v_turbo.json)은 현재 설치된 구형 FL 544p LoRA를 사용한다. 최상위 subgraph의 widget override와 연결을 반영한 값은 다음과 같다.

- 기반 모델: `minimax_h3_fl2va_pruned_int8_convrot.safetensors`.
- 텍스트 인코더: `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors`.
- 영상 VAE: `minimax_h3_video_vae_fp16.safetensors`; 오디오 VAE: `minimax_h3_audio_vae_fp32.safetensors`.
- LoRA: FL 544p 8-step v1.0, `LoraLoaderModelOnly`, 강도 1.
- 8스텝, Euler, simple, denoise 1, `BasicGuider`, shift 12/3. Shift 이후 모델이 guider와 scheduler로 연결된다.
- 5초 입력, 24 FPS, 124프레임. 실제 너비·높이는 연결된 ResolutionSelector의 16:9, 0.4 MP가 정한다. 제작자 README의 표기는 864×480이다. Subgraph에 남은 1344×768 widget 표시를 실제 해상도로 읽으면 안 된다.
- 프롬프트는 첫 이미지의 요리사가 오이를 썰고 조각을 모으는 행동, 칼과 도마·냄비·주방 환경음을 지정하며 BGM은 N/A다. 원본 입력과 프롬프트는 [공식 테스트 JSON](https://github.com/ModelTC/Minimax-H3-Turbo/blob/main/examples/prompts_i2va_test.json)의 첫 항목과 [참조 이미지](https://github.com/ModelTC/Minimax-H3-Turbo/blob/main/examples/i2va_testset/i2va_test_1_chef.jpg)에 있다.
- `VAEDecodeAudio`에서 `CreateVideo.audio`로 직접 연결하고, `SaveVideo`는 format/codec을 auto/auto로 저장한다. 이 JSON에 별도 오디오 정리 필터·정규화·Sage 패치 노드는 없다.

우리의 FL 544p 프로필은 LoRA·스텝·샘플러·shift 계약이 이 예제와 같다. 현재 512×768 세로 영상, 다른 입력·프롬프트, INT8 영상 VAE와 제작자 예제의 FP16 영상 VAE 등은 차이다. 이 차이만으로 오디오 문제 원인을 확인했다고 말할 수 없다. 오디오 VAE는 양쪽 모두 FP32다.

[T2V 예제](https://github.com/ModelTC/Minimax-H3-Turbo/blob/main/example_workflows/video_minimax_h3_t2v_lightx2v_turbo.json)도 최상위 subgraph에서는 FL 544p v1.0/8/Euler/12/3을 지정한다. 내부 child widget에는 덮어써지는 오래된 값이 있으므로 내부 표시만 복사해 원본 설정이라고 하면 잘못된 재현이 된다. [Ref 예제](https://github.com/ModelTC/Minimax-H3-Turbo/blob/main/example_workflows/video_minimax_h3_ref2v_lightx2v_turbo.json)는 별도 Ref 기반 모델·Ref4 v0.1/4/Euler/simple/12/3을 사용한다.

## 공개 오디오 데모와 증거 수준

공식 발표 #52의 두 MP4는 HTTP HEAD에서 각각 200 및 video/mp4로 응답했다. 가중치·미디어 다운로드나 재생은 하지 않았다.

- [제작자 v1.1 비교 영상](https://cdn-uploads.huggingface.co/production/uploads/680de13385293771bc57400b/7h3fwbzgHZpMuTh9qKlIz.mp4): 6,117,000 bytes.
- [제작자 v1.2 비교 영상](https://cdn-uploads.huggingface.co/production/uploads/680de13385293771bc57400b/J2T1kEMsfmx9ai56vtfgm.mp4): 7,550,439 bytes.

제작자는 같은 입력·프롬프트·시드·설정으로 비교했다고 명시하지만, 게시글에 실제 프롬프트·시드 값, 기반 모델의 양자화 종류, 전체 실행 그래프, 영상·오디오 codec이 공개되어 있지는 않다. 따라서 게시글과 ModelTC 일반 예제를 합쳐서 데모의 정확한 모든 조건을 알아냈다고 표현하지 않는다.

공식 발표 #48에는 T2V 5개와 I2V 5개의 데모가 있다. 첫 두 T2V URL의 HEAD 응답도 200/video/mp4였다. 제작자는 이전 4스텝 대비 영상 세부와 오디오가 나아졌다고 설명한다. 이 공개 근거는 신규 버전을 평가할 이유가 되지만 로컬 재현 성공이나 독립 청취 평가를 대신하지 않는다.

성공과 실패가 공존하는 사용자 사례로는 [Kijai discussion #24](https://huggingface.co/Kijai/MiniMax-H3-experimental/discussions/24)가 있다. 작성자는 RTX 2080 Ti 11 GB에서 21 GB pruned INT8로 5초·0.4 MP 오디오가 깨끗했고, W4A8 모델에서는 깨졌다고 보고한다. 이는 고사양 GPU만 오디오가 가능하다는 주장에 대한 반례 제보지만, 완전한 통제 그래프가 없어 우리 결과의 원인을 확정하지는 못한다.

H3의 공식 오디오 출력은 32 kHz stereo다. [MiniMax 시스템 설명](https://github.com/MiniMax-AI/MiniMax-H3). 저장 파일의 32 kHz 자체는 오류 근거가 아니며, 외부 후처리·재인코딩된 공개 데모와 비교할 때는 샘플레이트 변환 및 codec 차이를 따로 확인해야 한다.

## 이번 자료가 지지하는 다음 선택

오디오 개선을 명시한 v1.2와 균형을 강조한 768p 8-step v1.0을 **각자의 정확한 파일·shift 계약으로** 평가하는 쪽이 구형 파일의 shift를 무작위로 바꾸는 것보다 근거가 분명하다. 신규 후보를 설치·채택했다거나 현재 오디오가 개선됐다는 의미는 아니다. 먼저 공개 비교에서 실제로 무엇이 개선되었는지 청취하고, 재현 가능한 입력·프롬프트를 확보한 뒤 기존 환경과 달라진 부분을 구분해야 한다.

## 설치된 Comfy 공식 템플릿과 기존 조사 정정

MiniMax 제작자, 가속 LoRA 제작자 ModelTC/LightX2V, Comfy의 native 템플릿은 구분한다. 설치된 Comfy 템플릿의 스위치를 실제 연결까지 추적하면 기본은 **Lightning LoRA OFF + 20스텝 + res_multistep/simple**, FL 가속을 켜면 구형 FL 8-step v1.0 + **8스텝 + res_multistep/simple**이다. 내부 BasicScheduler widget의 오래된 4는 연결된 Steps 스위치에 덮어써진다. 이전에 이 표시값을 공식 활성 기본값으로 설명한 부분은 오독이었으며 [기존 프로필 문서](h3-sampling-profiles-2026-10-17.md)에 정정한다.

우리 Base20은 이 native 기본 조합과 일치하며, 구형 FL 가속의 Euler/simple은 가속 제작자 가이드와 일치한다. 따라서 전부 잘못 연결한 조합이었다는 결론도 아니다. 다만 두 공개 실행 경로를 같은 것으로 취급하거나 native 가속 res_multistep/8을 직접 시험했다고 말할 수 없다. 설치 패키지 버전, 템플릿 해시, override 및 스위치 근거는 [`template-audit.json`](../.development/h3-audio-official-audit-2026-10-17/template-audit.json)에 있다.

## 프롬프트와 시험 소재의 차이

MiniMax의 [Base 프롬프트 가이드](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md)는 영상·대사/화면 내 소리, 전체 환경음, 배경음악을 세 구역으로 구분한다. 대사는 화자 ID와 언어를 포함한 `<d>` 구문을 사용한다. [Ref 가이드](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/docs/VIDEO_PROMPT_WRITING_GUIDE_ref_en.md)는 별도의 여섯 구역과 참조 역할을 정의한다. Base의 세 구역과 Ref의 여섯 구역을 섞거나 H3 입력에 자동으로 이 구조가 붙는다고 가정하면 안 된다.

기존 문제의 Ref4 입력은 시냇물·잎사귀·새소리를 한 문단으로 요구했고, 후속 비교도 같은 지속 환경음을 썼다. 이 입력만으로 의도한 광대역 자연음과 생성 왜곡을 수치에서 분리하기 어렵다. 공식 형식 준수도 무잡음 보장은 아니지만, 다음 재현은 칼질 등 식별 가능한 동작음이나 정확한 짧은 대사가 있는 공개 입력·프롬프트로 시작할 근거가 있다. 자동 ASR 정답이나 주파수 지표도 자연스러운 음질의 통과 판정과는 별개다.

## 영상 전체를 다시 생성하지 않는 H3 오디오 보완 사례

[ComfyUI-H3-AudioRefine](https://github.com/Adudeguyman/ComfyUI-H3-AudioRefine)은 완성된 영상 latent를 고정하고 오디오만 추가 denoise하는 실험용 노드와 예제를 공개한다. 권장 예제는 가속 LoRA 이전의 base 모델에서 별도 분기를 만들고 4–6회 오디오 보완을 수행한다. 단순 음량·저장 codec 변경과 다른 접근이며, 화면과 소리의 관계를 유지하려는 방법이다.

낮은 사양에 공짜인 해법은 아니다. 캐시를 끄면 추가 전방 연산 시간이 들고, frozen cache는 메모리를 추가로 사용한다. README의 약 10GB 캐시·시간 수치는 특정 5090 환경의 측정이다. 우리 앱의 일반 사양 최소 요구로 사용하지 않는다. 문서 일부에는 LoRA 재사용과 관련한 상충 문장이 있어, 적용한다면 현재 실행 예제와 코드를 기준으로 별도 확인해야 한다. 이번에는 설치하거나 실행하지 않았다.

## YuE2·ACE와 기존 영상 기능 연결 가능성

현재 앱에는 `yue2`와 `ace-step-1.5`의 실제 음악 compiler가 있고, 영상 시퀀스에 오디오 자산/업로드를 붙이는 `audioTrack` 및 CPU FFmpeg 혼합 경로도 있다. [YuE2 compiler](../backend/comfy-music-workflow.mjs), [ACE compiler](../backend/comfy-ace-music-workflow.mjs), [오디오 track 계약](../backend/comfy-video-audio-track.mjs), [영상 혼합 구현](../backend/comfy-video-project-media.mjs).

단일 영상의 결과 저장에는 아직 이 track이 연결되지 않는다. UI의 `resultAudioView`는 `workspaceView === 'assemble'`일 때만 soundtrack 결과로 표시하며, 일반 clip 다운로드는 원래 소리를 유지한다고 안내한다. [현재 UI](../src/composer-video.js), [안내 문구](../src/locales/composer-video-audio.js).

따라서 최소 연결은 **음악 생성 또는 기존 음악 자산 선택 → 단일 영상에 구간·음량 적용 → 음악 포함 사본 저장·영상 자산 등록**이다. 원본 보존, source/revision 및 생성 설정 관계를 유지하며 기존 resolver/filter/mux를 재사용할 수 있다. 영상과 음악 모델을 순차로 사용하고 최종 합성은 CPU로 처리할 수 있으므로 두 대형 모델의 GPU 동시 상주가 필요하지 않다. 새 Director나 타임라인 구조를 개발할 필요도 없다.

현재 `originalVolumeDb`는 -60dB까지 낮출 뿐 완전 음소거/교체가 아니다. H3 잡음을 완전히 빼고 음악만 넣으려면 명시적인 원음 교체 처리가 필요하다. 이 점을 구현 전부터 지원한다고 표시하면 안 된다. 음악 생성은 BGM·노래를 담당하며, 화면과 맞는 물소리·발소리·정확한 대사 및 입 모양을 자동으로 대체하는 기능은 아니다.

두 모델 파일은 현재 등록 경로에 존재한다(YuE2 INT8 약 3.96GB, ACE Turbo AIO 약 10.03GB). 파일 크기는 최소 VRAM 요구가 아니며, 이번에는 실행 catalog 준비 상태나 사양별 생성 성공을 검증하지 않았다.

추가로 [음악 자산 metadata 파서](../backend/gallery-audio.mjs)는 현재 ACE의 `recipeId`, BPM·조성·박자·언어를 보존하지 않는다. [draft 복원](../src/music-engine-drafts.js)은 recipeId가 없으면 YuE2로 해석하므로 ACE 자산의 설정 재사용에서 엔진이 잘못 복원될 가능성이 있다. 음악 연결 시 함께 확인할 결함으로 기록하며, 이번 조사에서 제품 코드는 바꾸지 않았다.

## 판단

우선순위는 오디오 개선이 명시된 제작자 조합과 재현 가능한 분명한 소리의 예제를 확보하는 것이다. 기존 프리셋을 조용히 교체하거나 새 대형 기반 모델을 요구하지 않는다. H3 오디오의 결과가 여전히 부적합하면, BGM은 기존 Music 경로를 연결하고 동기화된 효과음·대사는 AudioRefine 등의 별도 후보로 검토한다. 사용자가 이미 거부한 기계적인 소리끼리 미세한 우열을 계속 선택하도록 요청하는 방식은 반복하지 않는다.
