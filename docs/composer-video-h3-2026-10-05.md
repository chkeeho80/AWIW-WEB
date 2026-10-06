# MiniMax H3 영상 컴포저 연결

2026-10-05. 기존 영상 컴포저에 `minimax-h3` / `h3` 프로필을 추가했다. 사용자 설치 모델을 연결하는 로컬 ComfyUI 방식이며, 모델 파일을 앱에 묶거나 이번 작업에서 다운로드하지 않았다.

## 지원 범위

- 텍스트에서 영상, 시작 이미지에서 영상, 시작·마지막 이미지 사이의 영상.
- 시작·마지막 이미지 모두 기존 자산 선택/파일 업로드를 사용한다. 서로 다른 source ID를 저장하고, 같은 이미지는 업로드를 재사용한다.
- 오디오 켜기/끄기. H3는 항상 joint video/audio latent를 샘플링하며, 음소거일 때는 오디오 VAE 로딩·디코딩·출력 연결을 생략한다.
- 기존 초안, 복제, 프로젝트/씬 저장, 생성 결과, 내보내기 및 네이티브 LoRA 연결을 사용한다. 생성 당시 시작·마지막 이미지 ID는 결과 설정에 남고 이후 초안 편집으로 바뀌지 않는다.
- AI 세 가지 제안/후보 수정은 선택 모델과 현재 이미지 컨텍스트를 사용한다. 마지막 이미지를 선택하면 두 이미지를 역할별로 전달하며, 마지막 이미지 변경은 이전 후보 적용/수정 컨텍스트를 무효화한다.

Reference-to-video, FastH3 및 자동 Turbo 구성은 이번 프로필에 포함하지 않는다. 커뮤니티 H3 기본 모델 후보는 직접 선택할 수 있지만 파일명만으로 호환성을 보장하지 않는다. 공식 기본 파일만 자동 선택한다.

## 기본값과 실제 그래프

Base 프로필은 20 steps, `res_multistep` sampler, `simple` scheduler, `BasicGuider`를 사용한다. CFG는 1로 고정하고 별도의 negative prompt는 노출하지 않는다. 기본 캔버스는 1344 × 768, 24fps, 124프레임(약 5.17초)이다.

프레임은 `17k + 5`, 캔버스는 32픽셀 격자와 최대 1344 × 768 면적을 따른다. 초기 AWIW 프로필은 native 노드가 설명하는 훈련 구간 124–362프레임(약 5.17–15.08초)을 사용한다. 이것이 H3 엔진 자체의 절대 최소·최대 길이라는 뜻은 아니다.

`MiniMaxH3ImageToVideo`가 텍스트 및 선택 keyframe conditioning과 joint latent를 만든다. `SamplerCustomAdvanced` 출력은 `VAEDecode`와 선택적인 `VAEDecodeAudio`에 직접 연결한다. 별도의 존재하지 않는 AV 분리 노드를 만들지 않는다. 영상과 선택 오디오는 `CreateVideo` → `SaveVideo` 및 기존 출력 처리로 이어진다.

H3 lower-memory 모드는 텍스트 인코더를 CPU로 이동하되 표준 영상 디코딩을 유지한다. 이전 Wan/LTX의 짧은 시간 타일 설정을 H3에 강제로 적용하지 않는다. 이 모드나 파일 크기만으로 메모리 수용을 보장하지 않는다.

## 준비 파일

Model Hub에 공식 Comfy-Org 변환 파일 네 개를 pinned revision/크기/SHA256으로 등록했다. 영상 컴포저의 준비 안내에도 파일·가이드·라이선스·개별 신청 링크를 제공한다. 기존 명시적인 review/download 흐름을 유지한다.

H3를 선택하거나 저장된 H3 작업을 열 때는 생성 본문을 표시하기 전에 [사용 전 라이선스 안내](h3-license-notice-2026-10-05.md)를 확인해야 한다. 이 로컬 확인 기록은 안내를 읽었다는 표시이며, 모델 제공사의 허가를 대신하지 않는다.

| 역할 | 파일 | ComfyUI 폴더 |
| --- | --- | --- |
| Diffusion model | `minimax_h3_fl2va_pruned_int8_convrot.safetensors` | `models/diffusion_models` |
| Text encoder | `qwen3vl_32b_minimax_h3_nvfp4_awq.safetensors` | `models/text_encoders` |
| Video VAE | `minimax_h3_video_vae_int8_convrot.safetensors` | `models/vae` |
| Audio VAE | `minimax_h3_audio_vae_fp32.safetensors` | `models/vae` |

Audio VAE는 오디오 출력을 켤 때 필요하다. 자산 분류는 명시적인 모델 메타데이터/폴더와 native H3의 실제 video/audio projection tensor 쌍을 근거로 하며, 파일명만으로 H3를 확정하지 않는다.

## 검증과 한계

실제 연결된 ComfyUI 0.38.0의 `object_info`를 읽어 H3 native 노드와 소켓을 확인했다. 실제 schema에서 모델 파일 열거값만 테스트 값으로 바꿔 텍스트/이미지 × 오디오 켜기/끄기 × 메모리 모드 총 8개 그래프의 컴파일과 편집 그래프 왕복을 검증했다. GPU 작업을 제출하지 않았다.

관련 회귀 검사는 첫/마지막 이미지 소유권, 출력 사전검사, 업로드 후 정확한 파일 연결, silent 오디오 생략, 초안 저장/복제/재시작, 불변 결과 설정, AI 두 이미지 전달 및 stale context, native schema/프레임·캔버스 제한, H3 자산 분류/카탈로그와 기존 Wan/LTX 흐름을 포함한다. 모든 프로필에서 UI의 빈 `lastSourceId`가 미선택으로 정규화되는 실제 서비스 경로도 검사한다.

전체 관련 검사 530개가 통과했다. 마지막 저장 호환성 수정 후 영상 컴포저 UI 검사 129개, 준비 안내 수정 후 workflow 검사 46개도 다시 통과했다. 새 필드가 없던 기존 프로젝트를 열거나 polling할 때 빈 `lastSourceId`만 추가하기 위해 저장하지 않는 회귀를 포함한다.

관리형 앱 재시작 후 연결된 H3 카탈로그와 기존 프로젝트 10개의 revision/hash 유지도 확인했다. 실제 HTTP 준비 요청은 모델 누락을 설명하며 거절하고 ComfyUI queue를 변경하지 않았다. 초기 화면 검증 중 빈 기존 초안 하나에 새 빈 필드가 저장되어 revision이 증가한 현상을 발견했고, 이후 열람 시 저장하지 않게 수정했다. 기존 생성 결과는 영향을 받지 않았다.

실제 브라우저에서 모델 선택, 텍스트/이미지 모드, 마지막 프레임 선택 영역, 24fps 읽기 전용 입력, CFG/negative prompt 입력 제외, 새로고침 후 초안 복원을 확인했다. 1920 × 1080과 3840 × 2160에서 가로 overflow가 없었고, 검증 후 임시 viewport 설정은 원복했다.

![H3 영상 컴포저 화면](screenshots/composer-video-h3-2026-10-05.jpg)

초기 검증 때는 H3 가중치가 없어 실제 생성 품질, 생성 시간 및 peak RAM/VRAM을 검증하지 않았다. 이후 사용자가 기본 파일과 커뮤니티 모델을 설치한 상태의 후보 목록 및 탭 종료 동작은 [영상 모델 시작 화면 후속 수정](composer-video-model-start-2026-10-05.md)에서 확인했다. 실제 GPU 생성 검증은 여전히 수행하지 않았다. native 노드 지원과 모델 준비 상태를 분리해서 표시하며, Wan/LTX 파일만으로 H3 준비 완료를 표시하지 않는다.

- [공식 ComfyUI native 가이드](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native)
- [공식 Comfy-Org 모델 파일](https://huggingface.co/Comfy-Org/MiniMax-H3)
- [MiniMax H3 라이선스](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE)
