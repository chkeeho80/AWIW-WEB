# 소스에서 빌드하기

[AWIW](../README.ko.md) · [사용 안내](README.md) · [English](building.en.md)

AWIW를 쓰기만 한다면 이 문서는 필요 없어요. [설치와 첫 실행](first-run.md)대로 하면 돼요. 여기는 코드를 고쳐 쓰거나 고친 앱을 나눠 주는 사람을 위한 안내예요.

## 코드가 있는 곳

| 폴더 | 들어 있는 것 |
| --- | --- |
| `server.mjs`, `backend` | 이 PC에서 도는 서버 |
| `ui`, `shared`, `src`, `index.html` | 화면 |
| `public/app` | 화면 코드를 묶은 결과. 브라우저가 읽는 것은 이쪽이에요 |
| `mcp` | 바깥 AI가 쓰는 도구 |
| `resources` | ComfyUI 노드, 글꼴, 워크플로 |
| `scripts` | 설치, 실행, 빌드 |

## 화면을 다시 묶기

`start.cmd`는 실행에 필요한 부품만 설치해요. 화면 코드를 고치려면 AWIW를 끄고 개발용 부품까지 설치해요. `node_modules` 폴더가 새것으로 바뀌어요.

```powershell
npm ci --include=prod --include=optional --include=dev --no-audit --no-fund
npm run build:app
npm run check:app
```

`ui`, `shared`, `src`, `index.html`을 고칠 때마다 `npm run build:app`을 돌리고 브라우저를 새로고침해요. `npm run check:app`은 묶은 결과가 지금 코드와 맞는지 확인만 해요. 고친 코드와 새로 묶은 `public/app`은 함께 커밋해요. 서버 쪽 코드를 고쳤다면 AWIW를 다시 켜야 해요.

`resources/awiw-comfy-nodes`와 `resources/awiw-ace-edit-nodes`는 파일마다 크기와 SHA-256이 목록에 적혀 있어요. 줄바꿈만 달라져도 맞지 않는다고 나오니, `.gitattributes`를 그대로 두세요.

## 배포하기

릴리스에 올리는 것은 GitHub의 **Source code (zip)** 하나예요. 앱 안의 업데이트가 이 파일을 받아요.

1. `package.json`의 버전과 릴리스 태그를 맞춰요.
2. `resources/app-update-contract.json`의 protocol, data epoch, Node 주 버전(26)을 확인해요.
3. 바뀐 파일을 모두 스테이징한 뒤 `node scripts/build-update-source.mjs`를 돌리고, 생긴 `resources/app-update-source-files.json`도 스테이징해요. **이 일은 맨 마지막에 해요.** 그 뒤에 파일이 하나라도 바뀌면 목록이 틀려져서, 그 릴리스를 설치한 사람이 앱 안에서 업데이트할 수 없어요.
4. `node scripts/build-update-source.mjs --check`로 목록이 맞는지 확인해요.

업데이트는 정해진 커밋의 소스 ZIP을 HTTPS로 받고, 별도의 배포자 서명은 없어요. 설치하는 사람에게 업데이트가 어떻게 적용되는지는 [앱 업데이트](app-updates.md)에 있어요.

## 라이선스

AWIW 자체 코드와 문서는 `GPL-3.0-only`예요([LICENSE](../LICENSE)). 고친 앱을 나눠 줄 때는 그 버전의 소스도 함께 제공하고, 외부 코드·글꼴·미디어의 라이선스와 출처 파일을 남겨 두세요. 묶은 화면에 든 오픈소스의 고지는 빌드할 때 `public/app/NOTICE`에 모여요. 모델과 NVIDIA RTX VSR 런타임은 저마다 다른 약관이 있고 AWIW에 넣어 나눠 주지 않아요.
