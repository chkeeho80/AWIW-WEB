# Workflow Timer

`Anythingwhatiwant`에 포함된 독립형 ComfyUI 실행 타이머입니다. 입력이나 출력 연결 없이 캔버스에 놓아 두면 워크플로의 전체 실행 시간을 보여줍니다.

## 설치

이 모듈은 별도로 설치하지 않습니다. 상위 `Anythingwhatiwant` 폴더 전체를 `ComfyUI/custom_nodes/`에 설치하면 함께 불러와집니다. 자세한 설치 방법은 [상위 README](../../README.md)를 참고하세요.

## 사용

- 노드 위치: `Add Node > Anythingwhatiwant > Utility > Workflow Timer`
- 입력과 출력 연결은 필요하지 않습니다.
- 실행 전에는 `READY`, 실행 중에는 `RUNNING` 상태를 표시합니다.
- 워크플로 전체가 정상 완료되어 `execution_success` 이벤트가 왔을 때만 `COMPLETE`로 멈춥니다. 노드 사이에서 전달되는 빈 `executing` 이벤트에는 멈추지 않습니다.
- 오류 시 `ERROR`, 사용자가 중단하면 `STOPPED`로 즉시 멈춥니다.
- 시간은 `분:초:밀리초` 형식으로 표시됩니다.
- 마지막으로 끝난 실행 시간은 워크플로에 저장되며, 다시 열면 `LAST RUN`으로 복원됩니다.
- 같은 워크플로에 타이머를 여러 개 놓아도 모두 동일한 시작 시각을 사용합니다.
- 메뉴 바의 `Workflow Timer HUD`도 같은 공용 시계와 종료 상태를 사용하므로 캔버스 타이머와 시간이 어긋나지 않습니다.
- 타이머는 실행 그래프에 전송되지 않는 프런트엔드 전용 노드입니다.

실행 중 화면은 약 33ms 간격으로 갱신합니다. 마지막 시간은 실행이 끝났을 때만 확정하므로, 진행 중인 임시 값이 기존 저장 기록을 덮어쓰지 않습니다.

## 디자인과 구현

- 타이머 UI는 다른 V3 노드와 같은 공통 패널·테마·타이머 아이콘을 사용하며, 실행 상태는 `Workflow Timer HUD`와 공유하는 작은 공용 엔진에서 한 번만 계산합니다.
- 외부 JavaScript 라이브러리, 웹 폰트, 이미지 에셋이 필요하지 않습니다.
- ComfyUI가 제공하는 프런트엔드 실행 이벤트만 사용합니다.
- 내용에 맞는 기본 크기로 열리고, 사용자가 바꾼 가로·세로 크기는 공통 content-fit 레이아웃이 탭 이동과 워크플로 복원 뒤에도 유지합니다.
- 별도 설정이 없는 compact 전용 노드이므로 빈 `Configure` 영역은 표시하지 않습니다.
- 화면 이름과 canonical frontend 노드 ID는 각각 `Workflow Timer`,
  `Anythingwhatiwant_WorkflowTimer`입니다. 이전 workflow의 노드 타입은 load 전에
  전용 마이그레이션 계층에서 변환하며, 마지막 실행값은 `elapsed_time_str`에
  저장합니다.

## 참고

- 별도의 Python 패키지를 설치할 필요가 없습니다.
- 다른 커스텀 노드가 canonical ID `Anythingwhatiwant_WorkflowTimer`를 등록하면
  충돌할 수 있으므로 함께 활성화하지 마세요.
