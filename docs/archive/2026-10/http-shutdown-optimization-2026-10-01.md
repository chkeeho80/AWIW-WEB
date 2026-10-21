# HTTP 종료·요청 취소 정리

이전 적용 중 AWIW가 HTTP listener를 닫고도 활성 연결 하나를 기다리며 종료되지 않았다.
당시 URL 기록은 없으므로 특정 요청이 원인이었다고 단정하지 않는다. 확인한 구조적 문제는
HTTP drain이 요청을 끝낼 서비스의 취소 처리보다 먼저 기다리는 순서였다.

## 종료 순서와 책임

- `backend/http-lifecycle.mjs`가 HTTP 연결, 요청별 취소 신호, 실제 handler 완료를 관리한다.
  서버 본문에는 API 라우팅과 서비스 구성만 유지한다.
- 새 요청 수락 중지 → native picker 및 요청 생산자 중지 → HTTP drain → 기존 consumer/store
  종료 순서다. Gallery·Model Hub의 `stop()`은 DB를 닫지 않고 취소만 시작한다.
- 정상 응답에는 기본 2초의 전송 유예를 준다. 이후 미완성 업로드·미완성 헤더·읽지 않는
  미디어 스트림의 연결을 닫고 요청 취소를 전달한다.
- 소켓 close를 handler 완료로 간주하지 않는다. 열린 파일 handle 정리와 이미 승인된
  파일 변경의 적용/롤백·저장·활동 기록이 끝난 뒤에만 저장소를 닫는다.
- 취소를 무시하는 실제 파일 작업은 임의로 버리지 않는다. 10초마다 남은 요청의 method,
  query를 제외한 path, 경과 시간과 handler/response 상태를 로그로 남긴다.
  요청 본문·헤더·인증 정보는 기록하지 않는다.
- 반복 종료는 같은 완료 Promise를 공유한다. 일부 취소/정리에 오류가 있어도 가능한
  다른 정리를 수행한 뒤 오류 원인을 모아 보고한다.

## 요청 생산자

- Model Hub catalog/bundle 조회의 신호가 경로 확인·재귀 폴더 탐색·후보 검사까지 전달된다.
  취소를 파일 없음 경고나 공급자 실패 캐시로 저장하지 않는다. 병렬 후보 검사는 모든
  분기가 끝난 뒤 요청 추적에서 해제한다.
- Model Hub 다운로드는 등록 후 독립된 job 신호를 사용한다. 브라우저 연결 해제가 이미
  시작된 다운로드를 취소하지 않는다. 앱 종료는 미완료 단계만 정리하고 완료 파일·해시를 유지한다.
- Gallery는 metadata worker/FFmpeg와 썸네일 대기열을 먼저 취소한다. 준비 작업뿐 아니라
  file/cache 확인 중인 foreground 요청까지 기다리고 SQLite를 닫는다.
- 새 파일 작업 lease는 stop부터 거절한다. 기존 lease의 이동·삭제 commit과 rollback,
  receipt 조회는 실제 catalog 폐기까지 허용한다. 직접 Gallery close를 호출해도 lease
  해제가 끝날 때까지 기다린다. 파일을 먼저 바꾸고 index 기록을 실패시키지 않는다.
- Comfy는 HTTP 요청·WebSocket·관찰 연결을 먼저 중지하고 상태 저장과 소유 프로세스 종료는
  기존 lifecycle에서 마무리한다. 실행 엔진이나 공개 API/MCP를 새로 추가하지 않는다.

## 검증 범위

실제 loopback HTTP 테스트에서 idle keep-alive, 열린 응답, 미완성 업로드/헤더, client disconnect
후에도 진행되는 mutation을 검사한다. 앱 통합 테스트는 Model Hub 취소 전달과 Activity·Library
저장소의 종료 순서를 확인한다. 실제 파일 이동·삭제 직후 HTTP 연결을 끊어도 저장된
index와 작업 journal이 completed 상태가 되는지 다시 연 SQLite로 확인한다.
Gallery는 막힌 metadata worker, decoder/thumbnail 대기열,
worker 이전 파일/cache 확인과 cleanup 오류를 재현한다. Model Hub는 해시·완료 다운로드
보존과 부분 다운로드 복구를 임시 데이터로 검증한다.

Windows 파일시스템의 진행 중인 단일 kernel I/O나 Sharp native 연산 자체를 강제로 중단하지
않는다. 반환 후 취소 체크 또는 실제 작업 완료를 기다리며 DB를 먼저 닫지 않는다.

## 적용 결과

- 전체 Node 회귀: 3,185개 중 3,183개 통과, 기존 skip 2개, 실패 0개
  (`node --test --test-concurrency=8 tests/*.test.mjs`). 종료 집중 회귀 23개도 통과했다.
- 기본 동시성 전체 실행에서는 이미지 편집 취소 테스트의 localhost 연결 검사가 한 번
  실패했다. 해당 파일의 15개 단독 실행과 동시 실행 수 8의 전체 회귀는 통과했다.
  원인 확정 없이 프로덕션 편집 동작이나 테스트 기대값을 바꾸지 않았다.
- 실행 서버에 미완성 HTTP 헤더 연결을 유지하고 정상 종료를 요청했다. helper의 1초
  요청 감지 주기를 포함해 연결은 2,600ms 안에 닫혔고, 이후 프로세스 종료도 확인했다.
  이 검증에서 프로세스를 강제 종료하지 않았다.
- 수정 서버를 다시 올리고 MyComfyUI 프리셋으로 ComfyUI를 복구했다. 두 서버의 준비
  상태와 비어 있는 생성 대기열을 확인했으며, 테스트 생성은 실행하지 않았다.
  적용 전후 `state.json`·`management.json` SHA256, workflow/launch-options API 결과,
  저장된 환경 정보 및 생성 기록 31개가 동일했다. runtime 로그에는 정상 종료·재실행
  기록만 추가됐다.
