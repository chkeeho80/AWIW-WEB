# Multiline Text

여러 줄 STRING을 Anythingwhatiwant 스타일의 컴팩트한 DOM 편집기로 제공하는
`Multiline Text` 문자열 소스입니다.

- 여러 줄 텍스트 편집과 `STRING` 출력
- `text_in`에 다른 `STRING`을 연결하면 그 값을 우선 출력하고 실행 결과를 편집기에 표시
- 외부 연결 중에는 로컬 원문을 보존한 채 편집/붙여넣기를 잠그고 복사는 계속 지원
- 문자 수와 줄 수 표시
- 전체 텍스트 복사 및 클립보드 붙여넣기
- `PASTE`도 브라우저 편집 기록에 들어가므로 붙여넣기 직후 `Ctrl+Z`로 이전
  텍스트를 복원할 수 있음
- workflow 저장/복원, 노드 복사/붙여넣기, subgraph, 탭 이동에서도 값 보존
- 숨겨진 backend 위젯은 `socketless`로 유지하여 가짜 입력 소켓을 만들지 않음
- 가장 가까운 범위에 활성 Multiline Text가 하나뿐이면 Prompt Generator의
  `user_prompt`로 자동 연결
- Prompt Generator가 없는 경우 Prompt Encoder의 Positive 입력으로 직접
  자동 연결

노드 UI는 편집 경험만 담당하며 로컬 원문은 ComfyUI 기본 문자열 위젯에도 함께
저장됩니다. 외부 입력값은 로컬 원문을 덮어쓰지 않으므로 연결을 해제하면 작성하던
텍스트가 즉시 돌아옵니다. 실행 후 확인된 외부 값과 노드 크기도 workflow에 함께
저장되어 reload 및 workflow 탭 이동 후에도 같은 미리보기와 배치를 복원합니다.

노드 전용 배포본은 기존 Asset Studio 웹페이지와 PROMPTS/SAVE 버튼을 포함하지 않습니다.
노드 내부 작성·복사·붙여넣기와 workflow 저장은 그대로 사용할 수 있습니다.
AWIW-WEB의 완성 프롬프트를 Comfy Workspace의 이 노드로 보낼 수 있습니다.
Multiline Text와 Prompt Encoder를 함께 전송 대상으로 보여줍니다. 둘 다 있거나
대상 노드가 여럿이면 선택하고, 기존 텍스트가 있으면 교체 또는 뒤에 추가합니다.
Prompt Encoder를 선택하면 Positive 로컬 입력에 쓰고 `LOCAL ONLY`로 전환하므로,
같은 workflow의 Multiline Text가 그 내용을 무선으로 덮어쓰지 않습니다. 저장된
무선 소스 선택은 보존하며, 이 입력 전환도 텍스트와 함께 한 번에 실행 취소됩니다.
`text_in`이 연결된 노드는 외부 입력을 우선하므로 전송 대상으로 사용할 수 없습니다.
Prompt Encoder의 `positive_in`에 실제 선이 연결된 경우에도 전송을 막고 선을 보존합니다.
새 노드 생성과 텍스트 변경은 한 번의 ComfyUI 실행 취소로 되돌릴 수 있습니다.
전송은 이미지를 생성하거나 실행 대기열에 작업을 넣지 않습니다.

전송은 내장 Workspace의 정확한 부모 창과 로컬 Origin을 검증하는
`awiw-comfy-prompt` v1 메시지로만 받습니다. 프레임 세션, workflow 및 노드의
텍스트 revision이 달라졌으면 재선택을 요구하며, 동일 요청의 재전달은 중복
수정하지 않습니다. 문자는 262144자까지 그대로 저장하고, 뒤에 추가할 때에는
두 줄바꿈으로 구분합니다. 기존 `text`, `positive_prompt`, `generator_enabled`
위젯만 사용하므로 Python 노드 스키마와 workflow 형식은 바뀌지 않습니다.

명시적인 선과 저장된 무선 소스 선택은 자동 후보보다 우선합니다. 같은 범위에
Multiline Text가 둘 이상이면 임의로 하나를 고르지 않으며, 하나를 선택하거나
직접 선으로 연결해야 합니다. Prompt Encoder를 `LOCAL ONLY`로 바꾸면 Generator와
Multiline의 Positive 자동 연결이 모두 꺼집니다.
