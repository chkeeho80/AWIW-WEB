# API·MCP 연결 계약

[사용 안내](README.md) · **한국어** · [English](api.en.md)

외부 AI에서 AWIW를 사용하려면 [MCP 연결 안내](local-mcp.md)부터 확인하세요. 클라이언트에 실제로 제공되는 도구와 입력 형식은 현재 연결의 discovery·describe 응답을 기준으로 합니다. 문서의 예시나 예전 호출을 그대로 재사용하기 전에 현재 버전과 소유권·자료 참조를 확인하세요.

## 전체 앱 연결과 기록

- [전체 기능 MCP 계약](local-mcp-partner-2026-10-19.md): 기능별 도구, 권한과 실행 조건.
- [MCP 실행 기록](mcp-execution-history.md): 작업 주체, 실행 결과와 복구.
- [이벤트 전달](mcp-events.md): 구독, 연결 종료와 중복 전달 처리.
- [음성 전사의 시간 정보](voice-transcription-timing.md): 관찰할 수 있는 범위와 정확한 시간 정보의 한계.

- [미디어 결과 읽기와 표시](mcp-media-results.md): 실제 자료 전달, 선택적 표시와 클라이언트 한계.

## 실험용 Director Film

Director의 새 작품은 연결된 감독 AI를 통해 제작합니다. 앱의 전용 대화에서도 같은 제작 계약을 사용하며, 앱은 제작 상태·캔버스·결과·피드백을 보여줍니다. 현재 지원 범위와 한계는 [지원 안내](current-support.md)를 확인하세요.

- [초안 작성](director-mcp-authoring.md): 요청·이야기·장면·소재 계획의 저장.
- [장면 생성과 복구](director-mcp-shot-execution.md): 생성 접수, 상태 확인과 중단 후 회수.
- [편집·검수·결과 전달](director-mcp-film.md): 사용 구간, 연결 판단, 수정과 결과 버전.
- [소리 계획과 자료](director-film-audio.md): 오디오 참조·편집·측정과 확인 범위.

성공한 도구 호출이나 자료 참조만으로 실제 화면·소리의 품질이 검증된 것은 아닙니다. 관찰한 자료, 수정한 버전과 확인하지 못한 항목을 구분해야 합니다.
