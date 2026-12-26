# Prompt Encoder

한 개의 CLIP/text encoder로 Positive와 Negative 프롬프트를 함께 인코딩합니다.
두 CONDITIONING과 실제로 사용된 두 STRING을 동시에 출력하므로 샘플러와 이미지
메타데이터 저장 경로를 같은 노드에서 이어 갈 수 있습니다.

노드 안에서 직접 작성하거나 다른 노드의 STRING을 연결할 수 있으며, AWIW 무선
연결을 통해 Prompt Generator·Multiline Text·LoRA Studio의 출력을 사용할 수도
있습니다. 프롬프트 작성과 인코딩에 별도 웹 애플리케이션은 필요하지 않습니다.

## 입력 우선순위

노드 안의 편집기는 항상 로컬 fallback을 저장합니다. `positive_in` 또는
`negative_in`에 외부 STRING을 연결하면 해당 방향만 외부 입력을 우선 사용하며,
연결을 끊으면 저장해 둔 로컬 문장으로 돌아옵니다. 연결된 빈 문자열도 명시적인
외부 입력으로 취급합니다.

고급 설정의 `take a prompt from nodes`는 기본적으로 켜져 있습니다. `positive_in`에
명시적인 선이 없으면 가장 가까운 범위에서 Prompt Generator를 먼저 찾고, 없을
때만 Multiline Text를 직접 사용합니다. 각 단계의 후보가 정확히 하나일 때만
자동으로 연결하며, 후보가 둘 이상이면 임의로 고르지 않고 입력 이름 옆에
몇 개를 찾았는지 표시합니다. 저장된 수동 선택은 자동 우선순위보다 앞서고,
명시적인 선은 모든 무선 연결보다 우선합니다. 끄면 Generator와
Multiline 후보를 모두 무시하고 로컬 Positive 편집기를 사용합니다.

AWIW-WEB에서 완성 프롬프트를 보낼 때에는 Multiline Text와 이 노드를 함께
전송 대상으로 선택할 수 있습니다. Prompt Encoder를 선택하면 Positive 로컬
편집기에 교체하거나 추가하고, 동시에 `LOCAL ONLY`로 전환합니다. 같은 workflow에
Multiline Text가 있어도 선택한 Encoder의 내용을 실제 인코딩에 사용하기 위한
동작입니다. 전송 전에 이 전환을 안내하며, 텍스트와 입력 모드 변경은 한 번의
ComfyUI 실행 취소로 함께 복원됩니다. Negative, CLIP, LoRA 및 저장된 무선 소스
선택은 보존하고, `positive_in`에 실제 선이 연결되어 있으면 전송을 막습니다.
Multiline Text 없이 Prompt Encoder만 있는 workflow에서도 바로 전송할 수 있습니다.

`lora_prompt`에는 LoRA Studio의 `lora_prompt` 출력을 연결할 수 있습니다.
명시적인 연결이 없고 LoRA Studio가 하나뿐이면 AWIW 무선 연결이 같은 입력을
채웁니다. 선택된 Positive 본문 뒤에 LoRA trigger/tag 문자열을 안정적으로 합친 뒤,
그 완성된 한 문장을 Positive conditioning과 `positive_text` 양쪽에 동일하게 씁니다.
따라서 이미지 저장 메타데이터와 실제 인코딩 문장이 어긋나지 않습니다.

글상자 사이의 줄에는 LoRA Studio가 더하는 단어가 보입니다. 다른 노드가 프롬프트를 쓰면 글상자 대신 그 글이 보입니다.

## 출력

- `positive`: Positive CONDITIONING
- `negative`: Negative CONDITIONING
- `positive_text`: 실제 인코딩에 사용된 Positive STRING
- `negative_text`: 실제 인코딩에 사용된 Negative STRING

## Negative 모드

`NORMAL`은 입력 문장을 일반적으로 인코딩합니다. `ZERO OUT`은 문장을 먼저
인코딩한 뒤 ComfyUI 기본 Conditioning Zero Out과 같은 방식으로 conditioning,
pooled output과 lyrics conditioning을 0으로 만듭니다. 이때 `negative_text`는
메타데이터와 재사용을 위해 원문을 그대로 출력합니다.

Positive와 Negative는 노드 본문에 위아래로 항상 표시됩니다. 두 영역에서 로컬
fallback을 바로 입력·수정하고 Copy/Clear를 사용할 수 있으며, 외부 STRING,
Prompt Generator 또는 Multiline Text가 선택되면 해당 영역은 읽기 전용
미리보기로 바뀝니다. 두 텍스트
영역은 노드 높이에 맞춰 같은 비율로 함께 늘고 줄며, 최소 높이에서도 각각 2~3줄은
확인할 수 있습니다. 사용자가 정한 크기는 복사·저장·탭 이동 뒤에도 유지됩니다.

`configure`에는 본문 편집기를 중복해서 넣지 않고 `PROMPT AUTO / LOCAL ONLY`와
`NORMAL / ZERO OUT` 설정만 둡니다. 실제 Positive 출처는 `GEN AUTO`,
`TEXT AUTO`, `WIRED`, `MULTI`, `LOCAL`로 구분되어 표시되며, 설정과 로컬
fallback도 함께 저장됩니다.
설정을 펼칠 때는 두 본문 편집기의 현재 높이를 줄이지 않고 설정 영역의 높이만
노드 아래쪽으로 추가하며, 접으면 사용자가 정한 원래 크기로 정확히 돌아옵니다.
