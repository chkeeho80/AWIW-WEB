# 이미지 편집을 일반 편집 흐름으로 확장 — 2026-10-03

`Edit image`는 이제 **Modify / Add / Remove**를 제공한다. 기본 작업은 Modify이며, 색·재질·내용 변경과 부분 교체를 같은 입력에서 설명한다. Add는 선택한 공간에 새 내용을 생성하고, Remove는 빈 배경을 복원한다. 기존 `replace` API 작업은 계속 지원한다.

## Union 연결 수정과 판단 정정

이전 주전자 지우기 비교에서 Union이 주전자를 다시 그렸지만, 그 결과로 Union의 일반 편집 능력을 판단할 수는 없었다. 당시 우리 그래프는 원본을 텍스트 인코더의 참고 이미지로도 전달했고, 표준 고정 shift/simple 스케줄을 사용했다. [공식 구현](https://github.com/aigc-apps/VideoX-Fun/blob/main/videox_fun/pipeline/pipeline_qwenimage21_control.py)의 pure inpaint 연결과 [Qwen 스케줄 설정](https://huggingface.co/Qwen/Qwen-Image-2.1/blob/main/scheduler/scheduler_config.json)은 다르다.

현재 연결은 원본을 마스크 제어 분기에만 전달하고, 텍스트는 완성할 장면을 설명한다. 공간 토큰 수에 따른 동적 shift와 마지막 양수 sigma `.02`를 `ManualSigmas → Euler → SamplerCustom`으로 적용한다. 마스크 방향, 129채널 구성, Qwen의 16px VAE 잠재 크기도 확인했다. 이 연결은 공식 구조와 스케줄에 맞춘 Comfy 구현이며, VideoX-Fun과 픽셀 단위로 동일한 실행을 주장하지 않는다.

같은 512px 창가 탁자 사진에서 다음 결과를 직접 확인했다.

| 실제 실행 | 관측한 결과 |
|---|---|
| Union Modify | 청록색 주전자와 광택 재질 생성 |
| Union Replace | 주전자 대신 파란 꽃병과 흰 꽃 생성 |
| Union Add | 빈 탁자에 파란 꽃병과 흰 꽃 추가 |
| Union Remove | 물체 제거, 나뭇결 복원. 옅은 흔적은 남음 |
| Union branch strength 0 | 같은 대체 요청에서 부자연스러운 물체·배경 조각 발생 |
| 실제 편집 API Modify/Add | 제품의 자동 crop과 짧은 내용 설명만으로도 각각 생성 완료 |
| 기존 참조 편집 Add / 사진 참고 Add | 원하는 내용은 생성했지만 마스크 모양이 결과에 섞이는 사례 발생 |
| 수정한 실제 API 사진 참고 Add | 원본과 참고 사진만 이미지 조건으로 전달하여 파란 꽃병과 흰 꽃 생성. 검은 마스크 모양 흔적이 사라짐 |

첫 비교는 같은 원본·마스크·시드 `691962340`, 40단계의 한 장면이다. branch 비활성 비교는 모델 패치가 결과에 영향을 준다는 근거이고, 모든 개선을 단일 원인에 귀속하는 실험은 아니다. 지우기·얼굴·손·복잡한 조명 등에 대한 범용 품질 보장은 아니다. [원본, 마스크, 그래프, promptId 및 픽셀 검증 기록](verification/general-image-edit-2026-10-03.json)을 보관했다. 모든 완료 결과는 선택 밖 203,153픽셀의 RGB와 원본 알파를 유지했다.

![실제 선택 영역 수정·대체·추가 결과](screenshots/general-image-edit-results-2026-10-03.png)

## 화면과 입력

- 새 원본에서는 준비된 Union을 먼저 선택한다. 선택한 방식은 작업 전환·준비 상태 확인·Retry·Apply 중 유지한다.
- Union의 주 입력은 명령형만 안내하지 않고, **완성될 영역의 모습**을 설명하도록 안내한다. 선택적 장면/배경 설명도 제공한다.
- 전체 이미지 선택은 Undo할 수 있다. Union에서는 전체를 가리면 원본 구도를 전달하는 조건도 사라지므로 생성 이유를 설명하고 **Use Reference edit**를 직접 선택하게 한다.
- Modify/Add는 선택적 참고 사진을 받을 수 있다. 사진은 별도 불변 source로 저장하고, 원본과 분리해서 사용한다. Union의 pure-inpaint 경로에는 이 시각 참조를 섞지 않는다. 참고 사진을 넣으면 명시적인 참조 편집 전환이 필요하다.
- 사진 참고 편집은 원본 crop을 image1, 원하는 내용의 사진을 image2로 전달한다. 선택 위치는 텍스트로 안내하고 실제 마스크는 최종 합성에만 쓴다. 마스크를 일반 참고 이미지로 전달해 생기던 검은 물체 흔적을 피한다.
- 참고 사진은 모델이 해석하는 입력이며 정확한 복사·붙여넣기 기능은 아니다. 조명 변경도 3D 광원 재계산을 보장하는 기능으로 안내하지 않는다.
- 영역이나 내용 입력이 없거나 결과 검토가 필요한 경우 Create edit 아래에 필요한 동작을 표시한다.

## API와 저장

기존 `/api/comfy/environments/:id/image/edit` 서비스 경계를 사용한다. 새 공개 MCP 서버나 별도 실행 환경을 추가하지 않았다.

| 입력/필드 | 동작 |
|---|---|
| `POST sources`의 `imageDataUrl`, optional `name` | PNG/JPEG/WebP/AVIF 최대 원본 10 MiB. Sharp로 읽을 수 있는 정지 이미지만 불변 PNG로 정규화 |
| `operation` | `modify`, `add`, `remove`, 이전 `replace` |
| `replacementPrompt` | Remove 외에는 필수, 최대 8000자 |
| `scenePrompt` | 선택 사항, 완성 장면/배경 설명, 최대 4000자 |
| `referenceSourceId` | 같은 환경의 저장된 source만 허용. Remove/Union 요청에서는 409 `reference_unsupported` |
| `engine` | `reference-edit` 또는 `native-inpaint`. 기존 API 호출의 생략 기본값은 참조 편집으로 유지 |
| `catalog.editing.preferredEngine` | 새 화면에서 권장하는 준비된 엔진. `engine`은 기존 API 기본값 |

화면은 항상 선택한 engine을 명시적으로 제출한다. 준비되지 않은 명시적 Union 요청은 업로드·제출 전에 거부하며, 다른 엔진으로 자동 재실행하지 않는다. source/mask/reference는 환경 범위와 문자열 ID 검증을 거친다. 원본 해상도·알파, 편집 crop·참조 ID·지시문·Union patch·sigma 정보는 작업과 PNG 워크플로에 남는다.

Gallery는 Qwen 텍스트 인코더의 프롬프트, 실제 Euler/단계 수와 수동 sigma 스케줄, 보조 model patch도 읽는다. 기존 캐시는 해당 Qwen 그래프의 누락 정보를 저장된 메타데이터에서만 보완하며, 전체 파일 재스캔이나 전역 revision 변경을 하지 않는다.

## 검증과 적용

관련 회귀 테스트 **223개 모두 통과**했다. 실제 ComfyUI 생성 10건의 출력·promptId·입력·픽셀 검증을 기록했다. 1920×1080 브라우저에서는 Modify/Add/Remove, 마스크 브러시, 생성 활성화 조건, 전체 선택의 명시적인 방식 전환, 참고 사진 업로드·제거를 확인했다. 기존 캐시의 실제 Gallery 화면에서도 프롬프트와 40단계/Euler/Manual sigmas를 확인했다.

![1080p 실제 이미지 편집 화면](screenshots/general-image-editor-2026-10-03.png)

[Gallery 생성 정보 화면](screenshots/general-image-edit-metadata-2026-10-03.png)도 보관했다. 현재 AWIW 서버와 저장된 MyComfyUI 프리셋 실행에 적용됐다. 검증 후 대기열이 비었는지 확인하고 테스트에 사용한 모델을 `/free`로 해제했다. 이는 GPU 드라이버 초기화나 재부팅과 같은 의미가 아니다. [실행·대기열·해제 확인 기록](verification/general-image-edit-runtime-2026-10-03.json).

이번 검증은 한 탁자 사진을 이용한 회귀 비교다. 지우기의 옅은 흔적, 복잡한 그림자와 경계, 얼굴·손 보정, 전체 이미지 편집 품질은 별도 평가 대상이다. 참고 사진이 정확히 복사되거나 모든 구도가 보존된다고 보장하지 않는다.


## 한글 입력과 메모리 안내 후속 적용

한글 요청의 영어 미리보기·확인, 실제 ComfyUI 메모리 모드와 RAM/VRAM 사전 검사를 추가했다. 구현과 검증은 [한글 요청과 메모리 안내](image-edit-language-memory-2026-10-03.md)를 참고한다.
