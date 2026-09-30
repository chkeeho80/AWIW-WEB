# Comfy Registry 검색 결과와 상세정보 불일치 수정

## 확인한 원인

새 검색은 정상적으로 API에 전달됐지만, 이전에 선택한 패키지의 상세정보는 초기화하지 않았다. 결과가 0개인 경우 왼쪽 결과 목록만 비고 오른쪽의 기존 상세정보와 설치 버튼이 그대로 남았다. 검색 결과 없음 안내도 없어, 이전 패키지가 새 검색 결과인 것처럼 보였다.

실제 브라우저에서도 검색어는 `promptdeckcomposer`인데 `omervaner/ComfyUI-PromptDeck` 상세정보가 남아 있는 상태를 확인했다.

2026-09-24 Comfy Registry 공개 API를 직접 조회한 결과:

| 검색어 | 결과 |
| --- | --- |
| `chkeeho80` | 0개 |
| `promptdeckcomposer` | 0개 |
| `Prompt Deck` | 1개: `comfyui-promptdeck`, 게시자 `Omer Vaner (vaner)`, 저장소 `omervaner/ComfyUI-PromptDeck` |

사용자가 알려준 `chkeeho80/PromptDeckComposer` GitHub 저장소는 별도로 존재한다. Registry 검색에서 결과가 없다는 사실이 GitHub 저장소가 없거나 다른 사람의 프로젝트라는 뜻은 아니다. Registry는 GitHub 전체 검색이 아니다.

## 수정 내용

- 새 검색을 시작할 때 이전 결과, 패키지 상세정보, 버전 선택과 설치 선택을 초기화한다.
- 검색 중, 검색 결과 없음, 검색 오류를 구분해 안내한다.
- 결과 목록과 상세정보에 게시자 및 저장소 정보를 표시한다.
- 새 검색 실패나 늦게 도착한 응답 때문에 이전 패키지가 검색 결과로 남지 않도록 검증한다.

## 레이아웃 정리

- 설치 화면의 출처 선택과 검색을 하나의 조작 영역으로 묶었다.
- 탭 이름이 임의로 두 줄로 접히지 않도록 버튼 폭을 조정했다.
- 검색창·버전 선택창과 버튼의 아래쪽 기준선을 맞췄다.
- 검색 결과 목록은 적당한 폭으로 제한하고 상세정보에 더 많은 공간을 배정했다.
- 상세정보의 제목과 설치 검토 버튼은 패널 위아래에 고정하고 내용만 스크롤한다.
- 결과에는 게시자와 저장소를 표시하고 긴 설명은 두 줄까지 보여준다. 전체 설명은 상세정보에서 확인한다.
- 좁은 화면에서는 결과와 상세정보를 위아래로 배치한다. Git 저장소·로컬 폴더 설치 폼도 같은 입력 정렬과 반응형 규칙을 적용했다.

## 검증

- 프런트엔드 회귀 테스트 27개, Registry 검색 API 테스트 3개 통과.
- 실제 화면에서 Prompt Deck 상세를 연 뒤 `chkeeho80`으로 검색하면 이전 상세와 설치 버튼이 즉시 사라지고 결과 없음 안내가 표시되는 것을 확인했다.
- `promptdeckcomposer`도 실제 검색 결과 없음 안내를 확인했다.
- 1440×1000에서 결과·상세 패널, 입력창·버튼 정렬, 상세 하단 설치 버튼을 확인했다.
- 800×900에서 한 열 배치 및 가로 넘침이 없는 것을 확인했고 Git·로컬 설치 폼도 점검했다.

## 근거

- [Comfy Registry 공식 API 명세](https://github.com/Comfy-Org/registry-backend/blob/main/openapi.yml): `GET /nodes/search`의 `search` 파라미터 확인.
- [사용자 저장소](https://github.com/chkeeho80/PromptDeckComposer)
- [기존 화면에 남아 있던 다른 저장소](https://github.com/omervaner/ComfyUI-PromptDeck)

노드 설치나 업데이트는 실행하지 않았다.
