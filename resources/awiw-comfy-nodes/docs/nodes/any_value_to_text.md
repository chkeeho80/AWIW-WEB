# Any Value to Text

연결된 ComfyUI 값을 읽기 쉬운 plain text로 보여주고 `STRING`으로 내보내는
지속형 값 뷰어입니다. 다른 노드 팩의 구현을 복사하지 않은 독립 노드입니다.

- `*` wildcard 입력: 문자열, 수치, 배열, 객체 및 기타 값 지원
- 입력을 연결하지 않아도 실행 오류 없이 최근 표시값을 유지한 채 대기
- 객체와 배열은 들여쓴 JSON에 가까운 형태로 표시
- tensor/image/latent 계열은 거대한 원소 목록 대신 shape/dtype 요약
- 실행 결과를 숨은 `last_value` 위젯과 DOM에 함께 저장
- 탭 이동, 브라우저 새로고침, 노드 복사/붙여넣기, workflow 복원에서 최근 값 유지
- 실행 중 `extra_pnginfo.workflow` snapshot도 갱신하여 PNG/WebP workflow 복원 지원

저장 안전장치로 최대 262,144자, 컬렉션 4,096개 항목, 8단계 중첩까지만
직렬화합니다. 화면은 내용을 자르지 않고 내부 스크롤로 표시하며, 한도를 넘긴
입력은 생략된 문자 수를 끝에 명시합니다.

## Generation Archive 통합 계약

실행 시 `extra_pnginfo["anythingwhatiwant_runtime_v1"]["nodes"][node_id]`에
다음 항목도 게시합니다.

```json
{
  "kind": "any_value_to_text",
  "class_type": "Anythingwhatiwant_AnyValueToText",
  "value": "the persisted plain text"
}
```

여기서 `Anythingwhatiwant_AnyValueToText`는 저장 이미지와 워크플로에 사용하는
canonical 노드 ID입니다. 이전 버전에서 저장된 노드 타입은 워크플로를 불러올 때
전용 마이그레이션 계층에서 자동 변환됩니다.

Generation Archive가 실행 순서와 무관하게 snapshot을 보정하려면 이 sidecar의
`value`를 Any Value to Text workflow 노드의 첫 `widgets_values` 항목과
`awiw_any_value_to_text_state.values.last_value`에 적용하면 됩니다. 이전 persisted key는
workflow migration에서 읽고 canonical key로 다시 저장합니다.
