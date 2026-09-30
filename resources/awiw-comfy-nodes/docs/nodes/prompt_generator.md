# Prompt Generator

ComfyUI의 내장 `Load CLIP`과 `Generate Text`를 하나의 컴팩트한 프롬프트 생성기로 묶습니다.

`System Prompt Library`와 `Prompt Cleanup` 같은 문자열 노드를 그대로 연결하면서, 별도의 Concatenate·Regex·Switch·Preview 노드 없이 최종 프롬프트 하나를 출력하는 용도입니다.

## 입력과 출력

- `system_prompt` (선택): 모델에 전달할 시스템 지시문입니다.
- `user_prompt` (선택): 번역하거나 확장할 사용자 프롬프트입니다.
- `seed` (선택): 외부 시드 노드가 연결되면 로컬 시드를 대신합니다.
- `prompt`: 선택한 모드에 따른 최종 문자열입니다.

캔버스 입력 소켓은 읽는 순서대로 `system_prompt`, `user_prompt`, `seed`가
표시됩니다. 예전 순서로 저장된 workflow도 소켓 이름과 기존 링크를 보존한 채
자동으로 이 순서로 정리합니다.

`GENERATE`에서 `system_prompt`가 연결되지 않았거나 공백뿐이면 내장된 전문 Prompt Enhancer 지시문을 자동으로 사용합니다. 이 지시문은 입력의 주제·행동·색상·수량·관계·매체를 우선 보존하고, 필요한 시각적 디테일만 통제해서 확장하며, 한 문단의 영문 이미지 생성 프롬프트만 반환하도록 모델에 요구합니다. 전문은 마지막 `User's Input:`에서 끝나며, 실제 `user_prompt`는 빈 줄 두 개 뒤에 붙습니다.

비어 있지 않은 커스텀 시스템 프롬프트는 교체하지 않습니다. `user_prompt`가 연결되지 않았거나 공백뿐이면 기본 전문은 `User's Input:`에서 끝난 상태로 전달되며, 별도의 오리지널 프롬프트 생성을 보장하지 않습니다.

두 문자열 소켓은 모두 선택 입력입니다. `user_prompt`에 명시적인 선이 없으면
가까운 범위의 활성 `Multiline Text`, `Prompt Cleanup`, `Prompt Combiner`,
`Prompt Card Library` 가운데 연결된 작성 체인의 말단 결과만 후보로 봅니다.
유효한 후보가 정확히 하나면 그 문자열을 무선으로 사용하고, 둘 이상이면 임의로
고르지 않습니다. 저장된 수동 선택보다 명시적인 선이 우선하며, 후보가 없으면 빈
문자열로 처리됩니다.

## 모드

- `GENERATE`: 선택한 텍스트 인코더로 ComfyUI의 내장 `Generate Text`를 실행합니다.
- `DIRECT`: 텍스트 인코더를 불러오거나 생성하지 않고 `user_prompt`를 정확히 그대로 출력합니다.

`DIRECT`는 `system_prompt`를 완전히 무시하고, 기본값인 `Final Cleanup` OFF
상태에서는 연결된 `user_prompt` 문자열을 공백과 줄바꿈까지 정확히 그대로
반환합니다. Cleanup을 명시적으로 켜면 이 통과값에도 선택한 최종 정리 규칙을
적용합니다. 인코더 파일이 이동되거나 삭제된 오래된 워크플로에서도 모델 선택
검증과 그래프 생성을 우회합니다. `user_prompt`도 연결되지 않았다면 빈 문자열을
출력합니다.

## 생성 제공자

`GENERATE`의 기본 제공자는 기존과 동일한 `COMFYUI BUILT-IN`입니다. 설정에서
`LOCAL OLLAMA`로 바꾸면 ComfyUI 서버가 고정된 로컬 주소
`127.0.0.1:11434`의 Ollama를 확인하고, 실제로 설치된 모델 목록에서 하나를
선택해 같은 시스템·사용자 프롬프트를 생성합니다. 브라우저가 Ollama에 직접
접속하지 않으며 외부 주소를 입력하는 기능도 없습니다.

- Ollama 선택 시 텍스트 인코더 파일·타입·장치 설정은 보존하지만 사용하지 않습니다.
- Sampling, seed, Thinking, Reasoning 제거, 출력 Trim과 Final Cleanup은 두
  제공자가 같은 최종 처리 경로를 사용합니다.
- 저장된 Ollama 모델이 제거되면 다른 모델로 조용히 대체하지 않고 다시 선택하라는
  오류를 표시합니다.
- `DIRECT`는 저장된 제공자나 모델이 오래된 값이어도 모델 목록 조회와 네트워크
  요청까지 완전히 건너뜁니다.

Ollama는 선택 기능이므로 설치하지 않아도 기본 제공자의 동작에는 영향이 없습니다.

## 설정

닫힌 패널에서는 다음 항목을 바로 사용할 수 있습니다.

- `GENERATE / DIRECT` 모드 전환
- 텍스트 인코더 선택
- 크기를 직접 늘이거나 줄일 수 있는 최근 출력 미리보기와 실행 상태
- `NEXT/LAST SEED`, 시드 복사, `FIX/RND`, 직접 입력

`configure`를 펼치면 다음을 설정할 수 있습니다.

- 인코더 타입과 실행 장치
- 최대 출력 길이
- Sampling 사용 여부
- Temperature, Top K, Top P, Min P
- Repetition penalty, Presence penalty
- Thinking과 기본 템플릿 사용 여부
- Reasoning 블록 제거와 출력 가장자리 정리
- 최종 `Prompt Cleanup` 사용 여부와 교체 규칙·공백·쉼표·Unicode 옵션

Sampling을 끄면 관련 설정을 사용하지 않는 결정적 생성 모드로 실행합니다.

`Final Cleanup`은 기본적으로 꺼져 있으므로 기존 워크플로의 출력은 바뀌지
않습니다. 켜면 별도 `Prompt Cleanup` 노드와 동일한 정리기를 `DIRECT`,
`GENERATE`, fallback의 최종 문자열에 공통 적용합니다. 한 줄마다
`찾을 문자열 => 바꿀 문자열` 규칙을 적을 수 있고, 대소문자·단어 경계·긴
규칙 우선순위·줄바꿈 변환·공백/쉼표 정리·보이지 않는 문자 제거·Unicode
정규화·가장자리 정리를 각각 선택할 수 있습니다.

출력 미리보기는 축약문이 아니라 마지막 실행의 완전한 최종 문자열을
스크롤 가능한 영역에 표시합니다. 노드 크기와 마지막 실행 결과는 workflow
복사·붙여넣기와 저장/불러오기에 함께 보존됩니다. 이미지에 workflow가
포함되는 실행에서는 확인된 최종 결과도 workflow snapshot에 기록되므로,
이미지를 다시 불러온 뒤에도 직전 출력이 복원됩니다. 비정상적으로 큰 결과는
workflow 용량을 제한하기 위해 최대 262,144자까지만 snapshot에 보존합니다.

로컬 시드는 닫힌 DOM 패널의 작은 시드 카드에서 편집합니다. `FIX`는 값을 고정하고 `RND`는 큐마다 새 값을 준비하며, 실행 결과가 돌아오면 `LAST SEED`에 실제 사용값을 표시합니다. 숫자 옆 복사 버튼으로 그 값을 바로 복사할 수 있습니다.

실제 `seed` 입력 소켓에 외부 노드가 연결되면 로컬 입력과 `FIX/RND`는 잠기고 연결값이 우선합니다. 같은 그래프에 활성 `Seed Memory`가 정확히 하나이면 패널도 무선 후보를 감지해 잠금 상태와 출처를 표시합니다. 후보가 둘 이상이면 임의로 고르지 않고 선택이 필요하다고 표시하며, 실제 무선 연결과 후보 선택은 공용 AWIW Wireless AutoLink가 담당합니다.

인코더 선택줄의 `SYS LINK/AUTO/DEFAULT/N?` 표시는 시스템 프롬프트 출처를
요약합니다. 물리 연결, 유일한 System Prompt Library 무선 후보, 내장 enhancer
fallback, 다중 후보 상태를 각각 구분합니다. 옆의
`USER LINK/AUTO/SELECTED/N?/EMPTY`는 사용자 프롬프트가 명시적인 선, 유일한
작성 노드 자동 후보, 저장된 수동 선택, 다중 후보, 빈 입력 중 어디에서 오는지를
표시합니다.

워크플로에는 숨은 로컬 값인 `seed_value`와 ComfyUI의 `control_after_generate`가 직렬화되므로, 새로고침·탭 이동·저장 워크플로 복원 뒤에도 로컬 시드 모드가 유지됩니다. 예전 워크플로의 중복 위젯 소켓은 로드시 정리하고 실제 `seed` 입력 하나만 보존합니다.

## Reasoning 정리

기본적으로 대소문자와 여러 줄을 포함한 완전한 `<think>...</think>` 또는 `<thinking>...</thinking>` 블록만 제거합니다. 닫히지 않았거나 형태가 다른 태그를 광범위하게 삭제하지 않으므로 정상 출력이 실수로 잘리는 일을 줄입니다.

정리 후 출력이 비어 있으면 `user_prompt`로 되돌리고 패널에 `FALLBACK`을 표시합니다. 실행 상태에는 기본 시스템 프롬프트 사용 여부도 함께 전달됩니다. 모델 파일 누락, 타입 불일치, VRAM 부족 같은 실제 실행 오류는 숨기지 않습니다.

## 실행 구조와 캐시

캔버스에는 노드 하나만 보이지만 실행 시 내부적으로 안정된 ID의 다음 그래프를 구성합니다.

```text
CLIPLoader -> TextGenerate -> Finalizer
```

따라서 프롬프트만 변경되면 ComfyUI가 동일한 내부 `CLIPLoader` 결과를 재사용하고 생성 단계만 다시 실행할 수 있습니다. 모델, 인코더 타입 또는 장치를 변경하면 로더 캐시가 정상적으로 무효화됩니다.

## 요구 사항

- ComfyUI에 코어 `Generate Text` 노드가 포함된 버전이 필요합니다.
- 사용할 모델 파일은 ComfyUI의 `models/text_encoders` 검색 경로에 있어야 합니다.
- Ollama 제공자를 사용할 때만 로컬 Ollama와 하나 이상의 설치된 모델이 필요합니다.
- 이미지·비디오·오디오 입력은 현재 버전에 포함하지 않습니다.
- `use_default_template`은 모델 자체의 내장 토크나이저/채팅 템플릿을 제어하며, 빈 `system_prompt`에 주입하는 이 노드의 기본 이미지 프롬프트 지시문과는 별개입니다.
