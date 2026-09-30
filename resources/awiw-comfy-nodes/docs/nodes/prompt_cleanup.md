# Prompt Cleanup

복사해 온 메타데이터나 여러 노드에서 합쳐진 프롬프트를 최종 프롬프트 노드로 보내기 전에 한 번에 정리하는 `Anythingwhatiwant` 노드입니다.

- 노드 위치: `Add Node > Anythingwhatiwant > Text > Prompt Cleanup`
- 입력: 연결 전용 `text`
- 출력: 정리가 끝난 `cleaned_text`
- 패널은 세로로 크기를 조절할 수 있으며, `Configure`를 닫으면 사용자가 정한 접힌 높이로 돌아갑니다.

## 기본 정리

기본 설정은 여러 줄을 쉼표로 합치고, 중복 공백과 빈 쉼표를 정리하며, 텍스트 가장자리의 공백을 제거합니다. CRLF와 Unicode 줄 구분 문자도 같은 줄바꿈으로 취급합니다. 숫자 안에서 공백 없이 사용된 쉼표(`1,000`, `1024,1024`)는 보존합니다.

읽을 수 없는 대체 문자, C0/C1 제어 문자, surrogate, Unicode noncharacter, BOM, zero-width space, word joiner, bidi 제어 문자 등 명확히 식별되는 잡음은 `Remove invisible`이 켜져 있을 때 제거합니다. 한글·CJK·일반 이모지는 유지하며, 문자 결합과 이모지 표기에 쓰이는 ZWNJ, ZWJ, variation selector와 combining mark도 보존합니다. 미래 Unicode 문자가 오래된 Python에서 미지정 문자로 보이는 경우와 의도적으로 사용된 private-use 문자 역시 보존합니다.

Unicode 형식은 호환 문자를 임의로 바꾸지 않는 `NFC`가 기본입니다. 전각 문자처럼 호환 표기까지 일반 형태로 바꾸고 싶을 때만 `NFKC`를 선택하세요. `off`는 Unicode 정규화를 하지 않습니다. 잘못 디코딩된 문자열을 추측해서 복구하는 mojibake 보정은 수행하지 않습니다.

## 여러 단어 치환

`Replacement rules`에는 한 줄에 한 규칙을 입력합니다. 두 구분 형식을 모두 사용할 수 있으며 오른쪽을 비워 두면 해당 문자열을 삭제합니다.

```text
minor => adult
unwanted phrase ::
old tag => new tag
```

빈 줄은 무시합니다. 구분자가 없거나 검색 문자열이 비어 있으면 실행 오류로 알려 줍니다. 최대 256개 규칙과 규칙당 1,024자의 검색 문자열을 지원합니다.

- `Match case`: 대소문자를 구분합니다.
- `Whole words`: `minor`는 `minority` 안에서는 바꾸지 않지만 `minor_tag`와 `minor-tag`에서는 독립 토큰으로 바꿉니다.
- `Sort longest`: 같은 위치에서 여러 규칙이 겹칠 때 긴 검색어를 우선합니다. 끄면 입력 순서를 우선합니다.

치환은 정리된 원문을 대상으로 한 번만 수행합니다. 예를 들어 `minor => adult`와 `adult => senior`가 함께 있어도 원문의 `minor`는 같은 실행에서 연쇄적으로 `senior`까지 바뀌지 않고 `adult`에서 멈춥니다. 치환 결과에는 공백·쉼표·보이지 않는 문자 정리를 한 번 더 적용합니다.

## 줄바꿈 모드

- `comma`: 줄을 프롬프트 항목처럼 `, `로 연결합니다.
- `space`: 줄을 한 칸으로 연결합니다.
- `keep`: 줄바꿈은 유지하고 여러 빈 줄만 한 개의 빈 줄로 줄입니다.

이 모듈만 따로 설치하지 않습니다. 상위 `Anythingwhatiwant` 폴더 전체를 `ComfyUI/custom_nodes/`에 설치하면 다른 미니 노드와 함께 불러와집니다.
