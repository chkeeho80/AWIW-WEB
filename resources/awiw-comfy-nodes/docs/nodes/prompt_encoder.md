# Prompt Encoder

한 개의 CLIP/text encoder로 Positive와 Negative 프롬프트를 함께 인코딩합니다.
두 CONDITIONING과 실제로 사용된 두 STRING을 동시에 출력하므로 샘플러와 이미지
메타데이터 저장 경로를 같은 노드에서 이어 갈 수 있습니다.

노드 안에서 직접 작성하거나 다른 노드의 STRING을 선으로 연결할 수 있습니다. LoRA Studio의
트리거 단어는 AWIW 무선 연결로 받습니다.

## 입력 우선순위

노드 안의 편집기는 항상 로컬 fallback을 저장합니다. `positive_in` 또는
`negative_in`에 외부 STRING을 연결하면 해당 방향만 외부 입력을 우선 사용하며,
연결을 끊으면 저장해 둔 로컬 문장으로 돌아옵니다. 연결된 빈 문자열도 명시적인
외부 입력으로 취급합니다.

`generator_enabled`는 예전 워크플로와 입력 순서를 지키려고 남겨 둔 값이며 화면에는 보이지 않습니다.
이 값과 관계없이 `positive_in`에 선이 있으면 그 글을 씁니다.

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

Positive와 Negative는 노드 본문에 위아래로 항상 표시됩니다. 외부 STRING을 연결한 쪽은
글상자 대신 실행한 글이 보입니다. 사용자가 정한 크기는 복사·저장·탭 이동 뒤에도 유지됩니다.
