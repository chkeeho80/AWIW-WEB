# 이미지 편집: 한글 요청과 메모리 안내

2026-10-03. [일반 이미지 편집 개선](general-image-edit-2026-10-03.md)의 후속 작업이다.

## 한글 요청을 사용하는 방법

1. 수정 요청과 필요한 장면 설명을 한글로 입력한다.
2. **Prepare English instructions**로 영어 설명을 만든다.
3. 원문과 영어 미리보기를 확인하고 **Use these instructions**를 누른다.
4. 수정 영역을 선택한 뒤 편집을 생성한다.

기존에 설치하고 선택한 로컬 AI 중 가장 작은 모델을 사용한다. 새로운 모델을 다운로드하거나 외부 서비스에 요청을 보내지 않는다. 영어로 직접 입력하면 이 과정이 필요 없다. 로컬 AI를 사용할 수 없을 때는 **Enter English yourself**에서 원문을 유지한 채 영어 설명을 직접 입력하고 확인할 수 있다.

변환은 색, 재질, 수량, 관계와 보존 지시를 유지하며 새로운 장면 요소를 만들지 않도록 요청한다. Fun Union에는 완성될 내용에 대한 설명을, Reference edit에는 편집 지시를 준비한다. Remove의 장면 설명도 변환한다. `"안녕하세요"`처럼 따옴표 안의 글자나 이름은 그대로 보존하고, 변환기가 바꾸거나 누락하면 요청을 실패로 처리한다. AI의 의미 해석에는 한계가 있으므로 미리보기를 명시적으로 확인한다.

원문·영어·방법·AI 모델·작성 시각이 생성 설정과 PNG 워크플로에 기록된다. 서버의 미리보기 ID는 환경·편집 방식·작업 종류·원문에 묶이며 30분 뒤 만료된다. 입력이나 방식 변경 후에는 다시 확인해야 한다. 미리보기 없이 한글을 모델로 보내거나, 실패한 변환을 그대로 생성에 사용하는 경로는 없다.

## Union의 공식 메모리 안내

[Alibaba-PAI 공식 모델 카드](https://huggingface.co/alibaba-pai/Qwen-Image-2.1-Fun-Controlnet-Union)는 약 7GB의 추가 ControlNet branch와 별도의 Qwen 베이스 모델·Qwen3-VL 인코더를 설명하며, 단일 소비자 GPU에서 모두 상주시키기 어렵기 때문에 offloading을 권한다. 고정된 최소 VRAM/RAM 수치는 제시하지 않는다. 파일 용량을 최대 VRAM 사용량으로 표시하지 않는다.

공식 예제의 VideoX-Fun offloading과 ComfyUI의 구현은 별개다. AWIW는 설치된 ComfyUI의 메모리 관리 기능을 이용한다. [공식 ComfyUI 실행 옵션](https://github.com/Comfy-Org/ComfyUI/blob/master/comfy/cli_args.py)의 `--highvram`/`--gpu-only`는 CPU offloading을 끈다. Automatic·Normal VRAM·Conserve VRAM은 모델 데이터를 RAM으로 이동할 수 있다. 저장된 프리셋보다 실제 실행 중인 `system_stats.system.argv`를 우선 확인한다.

두 편집 방식 모두 Qwen 베이스와 인코더를 쓰며 Union은 추가 branch를 쓴다. 작은 선택 영역도 약 1024 해상도의 내부 샘플링을 거치므로 작은 마스크만으로 모델 메모리 부담이 작아지지는 않는다.

## 실행 전 확인과 해제

편집 화면에 GPU 이름, 남은 VRAM/RAM, 현재 ComfyUI 메모리 모드와 공식 출처를 표시한다. **Check memory again**으로 갱신할 수 있고, 생성 요청에도 별도의 최신 통계 확인을 수행한다. 원격 환경에는 해당 ComfyUI의 통계를 사용한다. 확인되지 않은 통계는 호환이 검증된 상태로 표시하지 않는다.

다음은 공식 최소 사양이 아니라 AWIW의 예방 기준이다.

| 조건 | 처리 |
| --- | --- |
| RAM 사용률 95% 이상 또는 남은 RAM 2GiB 미만 | 생성 차단 |
| RAM 사용률 85% 이상 | 주의 안내 |
| VRAM 사용률 85% 이상 | 캐시·모델 재사용 가능성을 안내하고 허용 |
| Union, VRAM 32GiB 이하, 실행 중 CPU offloading 비활성 | 메모리 모드 변경·재시작 전 생성 차단 |
| 오래되거나 알 수 없는 통계 | 미확인 안내. 충분하다고 단정하지 않음 |

빨간 VRAM 수치에는 이미 로드된 모델이나 재사용 가능한 캐시가 포함될 수 있으므로 그것만으로 OOM 또는 사양 부족을 판단하지 않는다. 이 확인은 실행 순간의 예방 검사이며 최대 사용량이나 PC 응답성을 보장하지 않는다.

**Release loaded models**는 대기열이 빈 상태에서 ComfyUI의 기존 `/free` 기능을 사용한다. 다음 생성에는 모델 재로딩 시간이 들며 GPU 드라이버 초기화나 재부팅과 같은 기능이 아니다. 자동 해제는 추가하지 않았다.

한글 변환은 기존 로컬 AI를 CPU에서 실행한다. 직렬 실행 큐 안에서 로딩 직전에 RAM과 ComfyUI 대기열을 다시 확인한다. 변환 중에는 AWIW의 해당 환경 생성 요청을 일시적으로 거절하고, 변환 모델 해제를 마친 뒤 예약을 푼다. 외부에서 직접 제출하는 ComfyUI 작업은 AWIW의 예약을 따르지 않으므로 검사만으로 모든 동시 실행을 막을 수는 없다.

## 실제 검증

관련 백엔드 검사 **130개**, Image Editor와 Image Composer UI 검사 **84개**가 통과했다. 변환 미확인·만료·변조, 최신 메모리 부족, CPU 로딩 전 재검사, 생성 예약 경합과 종료 처리도 확인했다. 모델 해제 요청 후 1초 기다린 뒤 한 번만 통계를 갱신하며, 화면을 나가면 이 대기를 취소하는 동작도 검사했다.

RTX 5090 31.8GiB VRAM / 61.6GiB RAM, MyComfyUI Automatic 모드에서 다음 한글 요청으로 실제 편집을 생성했다.

- 원문: `주전자를 광택 있는 청록색 도자기로 바꿔줘. 모양은 유지해줘.`
- 영어: `A glossy turquoise ceramic teapot with the original shape.`
- 장면: `창가의 나무 탁자, 따뜻한 자연광.` → `Wooden table by a window, warm natural light.`
- 변환 모델: 기존 Gemma 4 E4B Q4_0, CPU. 변환 후 로컬 AI 활성 모델은 `null`이었다.
- Union, 40 steps, seed 691962340. 실제 생성과 PNG 저장 완료.
- 2.5초 간격으로 관측한 생성 중 최대 사용량: **VRAM 30.18GiB, RAM 24.30GiB**. PC 전체 사용량을 포함하며 순간적인 최대치를 보장하는 측정은 아니다.
- 별도의 실제 변환 요청에서 `간판을 빨간색으로 바꾸고 글자는 "안녕하세요"로 유지해줘.`는 `Change the sign to red and keep the text as "안녕하세요".`로 준비됐다. 이 검사는 변환 결과를 확인한 것이며 간판 이미지를 생성한 검사는 아니다.
- 화면 검증은 실제 Image Editor와 서버 API를 사용하는 별도 검증 페이지에서 진행했다. 사용자의 기존 Composer 초안과 ComfyUI 캔버스는 변경하지 않았다.

[검증 기록](verification/image-edit-language-memory-2026-10-03/evidence.json), [결과 PNG](verification/image-edit-language-memory-2026-10-03/result.png), [화면 확인](screenshots/image-edit-language-memory-2026-10-03.png).

## API

환경 경로 `/api/comfy/environments/:id/image/edit` 아래에서 제공한다.

| 경로 | 기능 |
| --- | --- |
| `GET /prompt-assist/status` | 기존 로컬 AI와 CPU 변환 가능 여부 |
| `POST /prompt-assist/prepare` | 원문으로 영어 미리보기 또는 수동 영어 미리보기 생성 |
| `POST /resources` | 선택한 `engine`의 최신 메모리 상태 확인 |
| `POST /generate` | 원문과 확인한 `preparedId`로 생성. 영어 원문은 ID 생략 가능 |

기존 생성 옵션은 유지한다. `preparedId`가 있으면 그 ID와 정확히 같은 원문·engine·operation을 보내야 한다. 변환 실패를 다른 편집 방식이나 원문 생성으로 자동 우회하지 않는다.
