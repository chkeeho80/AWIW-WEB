# Prompt 기능 2차 대조 및 수정 기록

작성일: 2026-09-22

이번 대조는 기존 문서의 기능 목록을 다시 읽는 데서 끝내지 않고, Desktop의 실제 Compose 명령 처리·QML 액션·Gallery 전달 코드를 WEB의 동작과 비교했다. 초기 Anythingwhatiwant 구현도 확인했지만, 세대가 다른 기능을 하나의 확정된 요구사항으로 섞지는 않았다. 제품 기본 언어는 영어, 첫 추가 언어는 한국어로 유지한다.

## 실제로 다시 읽은 코드

| 참조 | 확인한 기능 의도 |
| --- | --- |
| Desktop `core/prompt_compose.py`, `_reconcile_tags_source`, `_edit_unit` | 원문 편집에는 활성 텍스트가 보인다. 꺼 둔 단위는 삭제 요청으로 해석하지 않고 별도로 보존한다. 유지된 단위의 식별자와 재료 출처도 보존한다. |
| 같은 파일의 `_insert_material_fragments`, `_insert_library_item`, `_replace_with_library_item` | 스타일·Color Weather는 현재 형식의 작성된 조각을 삽입한다. Library의 형식이 다르면 거절한다. 교체는 현재 variant를 대상으로 하며 다른 작성 형식을 없애는 동작이 아니다. |
| 같은 파일의 `_create_variant`, `parse_natural`, `parse_tags`, `_render_selected_units` | Natural과 Tags는 독립적이다. 처음 복사할 때는 원문을 억지로 해석하지 않는다. 선택한 단위 복사와 활성 출력은 다르며, 명시적으로 선택한 비활성 텍스트도 복사할 수 있다. |
| Desktop `qml/PromptComposePage.qml`, `PromptLibraryPopup.qml` | 형식 호환 여부, Beginning/End 삽입, 선택 재료 미리보기, 교체 확인, 원문 편집과 개별 블록 편집이 실제 동작으로 연결되어 있다. |
| Desktop `prompt_handoff.py`, `qml/PromptHandoffBar.qml` | Gallery에서 가져온 텍스트는 기존 Compose 작업과 독립된 초안이다. 동일한 원문을 다시 열어도 그 초안에서 한 편집을 덮어쓰지 않는다. 가져올 당시 원문을 별도로 보관하고 출처로 돌아갈 수 있다. |
| Anythingwhatiwant `web/AssetStudio/prompt_workspace_v03.js`, `applyStylePack`, `appendPromptMaterial`, `insertPromptMaterial`, `createMaterialUse`, `promptMaterialSourceState`, 저장 관련 코드 | 이전 버전의 활성 스타일과 Preview/Reroll, Scratch 카드 출처 추적, 저장한 프롬프트 갱신 의도를 확인했다. 이 중 일부는 최신 Desktop Compose와 다른 설계다. |
| WEB `src/prompts.js`, `src/prompts-core.js`, `backend/prompts.mjs` | 사용자 액션에서 어떤 텍스트와 상태가 실제로 바뀌고 저장되는지 대조했다. |

## 1. 원문 편집이 꺼 둔 내용을 없애거나 다시 켜는 문제

수정 전에는 Compose 원문에 비활성 단위까지 표시했다. 반면 Saved 편집기는 활성 출력만 보여주면서 전체 단위를 기준으로 재조립했다. 그래서 Saved의 보이는 문장 하나를 고쳤을 때 화면에 없던 비활성 단위가 삭제될 수 있었다. `Parse tags from source` 역시 모든 단위를 다시 파싱하므로 꺼 둔 텍스트를 활성화할 수 있었다.

현재 원문 편집은 활성 출력만 표시한다. 편집 후에도 꺼 둔 블록·태그는 `Blocks & tags` 끝에 보관하며, 텍스트·식별자·활성 상태·삽입 당시 출처를 그대로 유지한다. 동일한 태그가 여러 개여도 활성 항목끼리 순서대로 대응시켜 비활성 원본을 잘못 가져다 쓰지 않는다. 원문을 모두 지워도 꺼 둔 항목까지 삭제하지 않는다.

예를 들어 활성 `portrait`와 꺼 둔 `red light`가 있을 때 원문을 `portrait, blue light`로 바꾸면 출력은 새 문장이 되고 `red light`는 꺼진 채 남는다. 사용자가 `red light`를 직접 다시 입력하면 새 활성 텍스트로 처리하며 기존 비활성 사본과 혼동하지 않는다.

이 처리는 Compose, Saved 편집, Tags 명시적 분리에 함께 적용했다. Natural의 기존 한 블록 안에서 문장을 수정할 때도 블록 식별자와 원래 삽입 텍스트를 유지한다. 크기 제한은 보관된 비활성 텍스트까지 포함한다.

구현: [재조립 로직](../src/prompts-core.js), [화면 액션](../src/prompts.js).

## 2. Library 교체가 다른 채널과 작성 형식까지 지우는 문제

수정 전 `Replace draft`는 선택한 문구로 새 draft 전체를 만들었다. Negative를 대상으로 선택해도 Positive에 문구가 들어갔고, 기존 Negative와 다른 Natural/Tags variant가 사라졌다. 교체에 들어간 문구의 재료 출처도 남지 않았다. 추가 삽입에서 검사하던 형식 호환성도 교체에서는 지켜지지 않았다.

현재 `Replace selected channel`은 지정한 Positive 또는 Negative만 교체한다. 다른 채널, 독립된 작성 형식, 초안 제목, 가져온 원문 참조는 유지한다. 문구의 출처와 삽입 당시 텍스트도 보관하며 한 번의 Undo로 되돌릴 수 있다. Library/Scratch 문구 형식이 현재 Compose와 다르면 미리보기에서 추가·교체를 비활성화하고 형식을 먼저 바꾸도록 안내한다.

이는 Desktop의 단일 활성 variant 교체 의도를 WEB의 두 채널 구조에 맞춰 적용한 것이다. 완성된 Saved 초안 전체를 여는 액션과 재료 문구 하나를 교체하는 액션을 구분한다.

구현: [채널 교체 로직](../src/prompts-core.js), [미리보기·확인 동작](../src/prompts.js).

## 3. 다른 작업 공간에서 가져온 초안과 원문 보존

수정 전에는 Gallery 등에서 프롬프트를 가져오면 현재 draft를 교체했다. 교체 확인은 있었지만, 승인 후에는 기존 작업을 별도 초안으로 유지하거나 가져올 당시 원문을 다시 볼 수 없었다. 출처 파일명만 남기는 것은 Desktop의 독립된 전달 초안과 다르다.

현재 가져오기는 기존 작업을 `Open drafts`에 따로 보관하고 새 초안을 연다. 활성 초안 외에 최대 7개를 유지하며, 용량에 도달하면 기존 작업을 버리지 않고 저장·닫기 후 다시 가져오도록 안내한다. 보관 목록은 사용자의 `Saved` 라이브러리와 구분한다. 다른 작업 공간에서 가져오는 것만으로 Saved 항목이 생기지 않는다.

- 초안 사이를 이동해도 각자의 두 채널, Natural/Tags 상태, 비활성 단위와 재료 출처가 남는다.
- 같은 출처·같은 원문을 다시 가져오면 이미 편집하던 초안을 다시 열며 편집을 덮어쓰지 않는다.
- `Original source text`에서 가져올 당시 Positive/Negative를 확인할 수 있다. 현재 편집이나 이후 원본 변경으로 이 참조가 바뀌지 않는다.
- 구조화된 출처가 있으면 `Return to source`로 Gallery, 모델 또는 Civitai 출처로 돌아간다. 원본 파일이나 외부 게시물에는 쓰지 않는다.
- 보관 초안과 원문 참조는 SQLite, 복구 사본, 내보내기에 포함된다. 재시작 후에도 유지된다.
- 보관 초안을 닫는 동작은 확인 후 수행한다. 필요한 작업은 먼저 Saved에 저장하거나 내보낼 수 있다.

Desktop은 전달 초안을 앱 세션 동안 유지하지만 WEB은 로컬 데이터베이스에도 보관한다. 사용자의 작업을 보존하려는 의도를 웹 실행 방식에 맞춰 확장한 부분이다. 각 초안의 Undo/Redo 이력은 여전히 세션 단위이며 초안 전환 시 초기화한다.

통합 계약은 기존 `openFromAsset({positive, negative, source, ...})`를 유지한다. 선택적으로 `sourceReference: {type: 'gallery' | 'model' | 'civitai', id}`를 받으며, `createPrompts`의 `openSource(reference)` 콜백으로 복귀한다. 구조화된 출처가 없는 기존 호출도 원문과 작업 보존 기능을 사용할 수 있다.

저장 데이터에는 선택 필드 `sourceSnapshot`과 `retainedDrafts`를 추가했다. 이전 데이터에 필드가 없어도 읽을 수 있다. 가져오기에서 기존 보관 목록이 가득 찬 경우 초과분은 `imported` 태그의 Saved 항목으로 보존하며 버리지 않는다. 이 동작은 사용자가 실행한 가져오기에서만 발생한다. 비활성 텍스트만 가진 현재 초안도 빈 초안으로 판정하지 않는다.

구현: [초안 보존 로직](../src/prompts-core.js), [저장 검증·병합](../backend/prompts.mjs), [초안 목록·원문 표시](../src/prompts.js).

## 확인했지만 이번에 임의로 통합하지 않은 의도

| 항목 | 대조 결과와 남은 경계 |
| --- | --- |
| 스타일·Color Weather | 최신 Desktop은 현재 형식의 작성된 조각을 명시적으로 삽입한다. WEB의 286개 스타일, 12개 Color Weather와 강도 선택은 이 흐름을 따른다. 이전 Anythingwhatiwant의 활성 스타일 고정·Preview/Reroll 방식과 동일한 기능이라고 설명하지 않는다. |
| Scratch | 이전 Anythingwhatiwant에는 카드 출처 revision을 비교해 변경·삭제를 표시하는 동작이 있다. WEB은 삽입 텍스트 사본을 보존하지만 카드 원본 변경을 추적하는 배지·재연결 기능까지 구현한 것은 아니다. |
| Saved | 이전 구현의 저장 항목 갱신/새 항목 저장과 WEB의 완성된 프롬프트 사본 저장은 동일하지 않다. 이번에는 Saved 편집이 비활성 상태를 손실시키는 문제를 수정했다. 저장 버튼의 전체 갱신 정책을 임의로 바꾸지는 않았다. |
| 작성 형식 | Desktop에는 새 variant를 빈 상태로 만들거나 원문을 한 블록으로 복사하는 선택이 있다. WEB은 최초 전환 시 원문을 복사하고 두 형식을 독립적으로 유지한다. 빈 variant 선택 UI는 아직 없다. |
| Natural 전체 편집 | 여러 활성 블록의 경계를 가로질러 원문 전체를 바꾸면 블록이 다시 구성될 수 있다. 기존 한 블록 안의 수정과 비활성 블록은 보존한다. 엄밀한 블록 단위 편집은 각 블록의 Edit를 사용한다. |
| 전달 초안 식별 | 현재 출처 ID와 복사한 두 채널 텍스트를 사용한다. Desktop의 Gallery contentRevision 기반 세션 식별이나 다중 창 편집기 위치 복원까지 동일하게 옮기지는 않았다. |

## 검증

`node --test tests/prompts*.test.mjs` 결과: **16개 통과, 실패 없음**.

- [핵심 로직 테스트](../tests/prompts-core.test.mjs): 비활성/중복 단위 보존, 원문 전체 삭제 후 다시 켜기, Natural 출처 유지, 명시적 Tags 분리, 채널 교체 범위, 다른 variant 보존, 전달 초안 재개와 보관 한도에서 무손실 거절.
- [저장 테스트](../tests/prompts-storage.test.mjs): 재시작·내보내기/가져오기 후 보관 초안과 원문 복원, 잘못된 출처 거절, 비활성 전용 초안 보호, 보관 한도 초과 병합 시 사본 보존, 기존 migration/revision 검사.
- [실제 프런트엔드 액션 테스트](../tests/prompts-interactions.test.mjs): `createPrompts`의 이벤트 핸들러·미리보기·교체 확인·Saved 편집·다른 작업 공간 전달·출처 복귀·자동 저장을 임시 SQLite 서비스에 연결해 검증했다. DOM 테스트 대역을 사용했으므로 실제 브라우저 시각 검증과 구분한다.

실제 브라우저 통합 확인과 전체 테스트 결과는 [2차 전체 검토 기록](second-pass-review.md)에서 별도로 정리한다. 이 작업에서는 사용자 실데이터베이스나 원본 모델·이미지를 수정하지 않았고 외부 게시·업로드를 하지 않았다.
