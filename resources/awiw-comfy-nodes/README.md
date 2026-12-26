# Anythingwhatiwant — 노드 전용 배포본

ComfyUI의 이미지 생성·프롬프트·이미지/영상 업스케일·저장 노드와 캔버스 확장만 포함하는 AWIW 노드팩입니다.

## 포함 범위

- 공개 실행 노드 12개와 내부 실행 노드 1개. 기존 canonical node ID·입출력·워크플로 복원 형식을 유지합니다.
- 모델/LoRA, 해상도/latent, 프롬프트, 샘플링/디코딩, 이미지·영상 업스케일, Preview/Archive.
- 무선 연결, 이전 워크플로 마이그레이션, 서브그래프 컨트롤, Execution Progress.
- 노드의 프리셋·해상도·LoRA 정보 API.

런처, Control Center, Asset Studio 자산관리 사이트, Download Hub, Update Hub, Resource Pulse 및 브라우저 확장프로그램은 포함하지 않습니다. 예전 자산관리 사이트로 연결하던 PROMPTS/SAVE 버튼과 서버 전송 폴링도 제외합니다. AWIW-WEB의 LoRA 전송은 실행 중인 ComfyUI가 같은 파일을 인식하는지 확인하는 노드 전용 조회 API를 사용합니다. 자세한 계약은 [LoRA Studio](docs/nodes/lora_studio.md#awiw-web-lora-전송-api)에 있습니다.

## 설치

1. ComfyUI를 종료합니다.
2. 기존 Anythingwhatiwant 폴더를 `custom_nodes` 바깥으로 백업합니다. 이름만 바꿔 같은 폴더 안에 두면 Comfy가 중복 로드할 수 있습니다.
3. 이 폴더를 선택한 ComfyUI의 `custom_nodes/Anythingwhatiwant`에 놓습니다.
4. ComfyUI를 시작하고 이미 열려 있던 Comfy 브라우저 화면을 새로고침합니다.

ComfyUI의 V3 노드 API와 Nodes 2.0 대응 프런트엔드를 사용합니다. Comfy 환경의 기존 torch/numpy/Pillow/aiohttp를 사용하며, 제거한 관리 서비스용 `nvidia-ml-py`·aria2 관련 의존성을 추가로 설치할 필요는 없습니다. SeedVR2, NVIDIA RTX VSR 등은 선택한 노드 기능에 따라 별도 런타임·모델이 필요합니다. 이 팩은 모델이나 다른 노드를 자동 설치하지 않습니다.

## 사용자 데이터

- 0.1.16까지의 System Prompt Library가 `features/SystemPromptLibrary/prompts/`에 두던 사용자 프롬프트 파일은 이 버전에서 쓰지 않지만, AWIW에서 업데이트하면 지우지 않고 남겨 둡니다.
- Model Studio, Sampler Studio, Generation Archive 등의 데이터는 Comfy의 사용자 저장소를 사용합니다. 모델 폴더나 Comfy 사용자 디렉터리를 초기화할 필요가 없습니다.
- 오래된 데이터 경로를 읽기 위한 호환 코드가 일부 남아 있습니다. 이는 런처나 기존 사이트를 실행하는 기능이 아닙니다.

## 이번 분리에서 수정한 사항

- 불필요한 서비스·웹 확장을 로드하지 않는 노드 전용 진입점.
- 제거한 자산관리 서비스로 반복 요청하던 동작 정리.
- Prompt Generator의 Ollama 상태 조회를 노드 소유 API로 분리.
- Model Studio의 비활성 checkpoint 이름이 diffusion 실행 정보에 섞이던 문제 수정.
- LoRA 파일 교체 시 캐시 갱신과 빈 스택의 불필요한 가중치 참조 해제.
- 0.1.18: 업스케일을 그림과 영상으로 나눴습니다. Upscale Image는 SeedVR2·업스케일 모델·RTX, Upscale Video는 RelayVSR·RTX·SeedVR2로 키우며 소리와 프레임 속도를 지킵니다. 이전 RTX Video Upscale은 Upscale Video로, 이미지 워크플로는 Upscale Image로 그대로 열립니다. Upscale Studio에 연결했던 영상은 Upscale Video로 옮겨 연결해야 합니다.
- 0.1.17: 쓰지 않는 노드를 뺐습니다. Multiline Text, Prompt Generator, Prompt Cleanup, Prompt Combiner, Prompt Card Library, System Prompt Library, Number Slider, Any Value to Text, Image Refiner와 캔버스 도구 Node Pocket, Group Bypass, Workflow Timer입니다. 이 노드가 들어 있는 예전 워크플로는 없는 노드로 표시됩니다.
- 0.1.2: Upscale Studio를 ComfyUI 내장 SeedVR2 실행으로 정리하고, 이전 설정의 안전한 변환과 외부 방식의 모델 재선택 안내를 추가했습니다.
- 0.1.11: 긴 영상을 프레임별로 처리하는 VIDEO 전용 RTX Video Upscale 노드를 추가했습니다. 2X 및 4K 캔버스 맞춤을 지원하며 기존 IMAGE·SeedVR2 기능은 유지합니다. SDK는 별도 설치 상태만 사용하고 오디오는 앱의 최종 조립에서 보존합니다.
- 0.1.10: Upscale Studio에 선택형 NVIDIA RTX VSR 엔진을 추가했습니다. 공식 확장에 위임하며 SDK를 포함하거나 자동 설치하지 않습니다. 기본 SeedVR2·기존 설정 순서·IMAGE/VIDEO 출력은 유지합니다.
- 0.1.9: 영상 업스케일의 기본값을 시간축 분할 없는 전체 영상 처리로 바꿨습니다. Video chunk frames 0은 전체 영상, 5·9·13 등은 선택적인 수동 구간입니다. 기존에 저장된 수동 값과 이미지 설정은 보존하며, 영상의 VAE 타일·색상 보정 기준 설정을 안내합니다.
- 0.1.8: Upscale Studio에 VIDEO 입력·출력을 추가했습니다. 내장 SeedVR2로 연속 프레임을 확대하고 원래 FPS·오디오를 유지합니다. Video chunk frames로 시간축 샘플링 구간 크기를 조절할 수 있으며 기존 이미지·IMAGE 배치 처리와 저장된 설정은 유지합니다.
- 0.1.7: Generation Archive가 Model Studio의 실제 연결 출력과 이동 복구된 모델명을 추적합니다. 모델 종류에 맞는 폴더에서만 해시를 찾고, 기본 custom sampler의 guider 연결에서 모델과 프롬프트를 읽습니다.
- 0.1.6: Prompt Generator는 지원이 확인된 Qwen·Gemma 조합에서 ComfyUI 0.38의 시스템 지시문 입력을 사용합니다. 별도 생각 과정 출력은 최종 프롬프트에서 제외하고 실행 상태에 기록합니다. 구버전·수동 템플릿·미확인 모델 조합은 기존 입력 결합을 유지합니다.
- 0.1.5: Sampler Studio의 정수 Seed 검증에서 실수 변환을 제거했습니다. 공유 Seed 표시·저장은 브라우저에서 정확히 표현할 수 있는 정수를 유지하고, 알 수 없는 실행 Seed를 0이나 이전 값으로 표시하지 않습니다. 이미지 생성 레시피는 업스케일 VAE의 Auto·수동 타일 설정을 전달합니다.
- 0.1.4: Model Studio에서 외부 CLIP·VAE로 교체할 때 사용하지 않을 내장 구성요소의 생성을 생략하고, 모드에 맞는 정밀도 설정만 표시합니다. 실제 로딩과 양자화 처리는 ComfyUI 내장 정책을 사용합니다.

공개 노드의 상세 설명은 `docs/nodes/`, 캔버스 도구 설명은 `docs/extensions/`에 있습니다. 전체 성능 최적화나 새 웹 연동이 완료된 배포본이라는 뜻은 아닙니다.
