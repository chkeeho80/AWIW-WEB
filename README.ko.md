<h1 align="center">
  <img src="public/brand/awiw-wordmark.png#gh-light-mode-only" alt="AWIW" width="300">
  <img src="public/brand/awiw-wordmark-light.png#gh-dark-mode-only" alt="AWIW" width="300">
</h1>

<div align="center">

**Anything What I Want: 그림, 영상, 음악, 목소리를 내 PC에서 만들어요**

[![Version 0.3.1](https://img.shields.io/badge/version-0.3.1-D4F25A)](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.3.1)
![Windows x64](https://img.shields.io/badge/Windows-x64-0078D6)
![ComfyUI built in](https://img.shields.io/badge/ComfyUI-built_in-7C3AED)
![Status: in development](https://img.shields.io/badge/status-in_development-orange)
[![License: GPL v3 only](https://img.shields.io/badge/license-GPL--3.0--only-blue)](LICENSE)

[English](README.md) · **한국어**

</div>

https://github.com/user-attachments/assets/10867a35-50f0-4ed3-97cb-519016e8243b

AWIW는 내 Windows PC에서 돌아가고 브라우저로 여는 창작 앱이에요. 내장된 ComfyUI와 내 PC의 모델로 만들고, 가진 것을 한 라이브러리에 모아 두고, 이미 쓰는 AI(Claude, Codex, Gemini, Grok)의 도움도 받을 수 있어요.

[둘러보기](#see-it) · [모델](#models) · [필요한 것](#requirements) · [설치](#install-and-first-run) · [데이터가 있는 곳](#where-your-data-lives) · [안내 문서](#guides) · [만든 이유](#why-i-built-it)

<a name="see-it"></a>

## 둘러보기

### 한 문장으로 시작해요

<img src="docs/media/home.webp" alt="홈: 문장이 별이 되고, 별이 그림이 되는 모습" width="100%">

홈은 한 가지만 물어요. **무엇을 만들어 볼까요?** 한 문장을 쓰면 그림, 영상, 노래, 효과음, 목소리가 돼요.

### 만들기

<img src="docs/media/create.webp" alt="만들기: 캐릭터를 빚고, 노래를 고르고, 목소리를 바꿔 보고, 움직임을 따라 하는 모습" width="100%">

**이미지**, **영상**, **동작 따라하기**, **음악**, **음성**, **캐릭터**마다 무대가 하나씩 있어요. 그림의 머리나 재킷, 배경을 짚고 어떻게 바꿀지 말하면 Ideogram 4.6이 거기만 바꾸고 나머지는 그대로 둬요. 새 파일을 만들지 않고 모델 두세 개를 섞어 그릴 수도 있어요. [만들기 자세히](docs/composers.md)

### 캔버스에서 연출하기

<img src="docs/media/canvas.webp" alt="캔버스: AI가 카드를 놓고 컷을 만들어 영상 하나로 잇는 모습" width="100%">

카드를 직접 놓고 선으로 이어도 되고, AI에게 말해도 돼요. AI가 컷을 놓고, 만들고, 영상 하나로 이어 줘요. [캔버스 자세히](docs/director.md)

### 편집

<img src="docs/media/edit.webp" alt="편집: 영상에 손글씨 자막을 넣고 4K로 키우는 모습" width="100%">

영상을 자르고, 화면 비율과 색을 바꾸고, 자막을 넣고, 4K로 키워요. 그림은 빛, 필터, 자르기, 크기, 서명을 손으로 다듬어요. 원본은 덮어쓰지 않아요. [편집 자세히](docs/editing.md)

### 라이브러리

<img src="docs/media/library.webp" alt="라이브러리: 둥글게 놓인 모델, 필름에 담긴 영상, 넓은 탁자에 펼친 그림" width="100%">

그림, 영상, 음악, 모델, 캐릭터를 저마다 어울리는 모습으로 보여 줘요. 파일은 원래 폴더에 그대로 두고, 어떻게 만들었는지도 읽어 와요. [라이브러리 자세히](docs/assets.md)

### Civitai와 ComfyUI

<img src="docs/media/connect.webp" alt="둥글게 도는 리믹스, 게시물로 모이는 그림, 커스텀 노드 목록" width="100%">

마음에 든 그림을 **리믹스**해서 새 그림을 만들고, [Civitai](docs/civitai.md)에 올릴 게시물을 준비해요. [ComfyUI](docs/comfy.md)를 켜고, 필요한 모델을 받고, 커스텀 노드를 관리하는 일도 앱 안에서 해요.

<sub>장면은 짧게 줄였고, 미리 준비한 예시를 썼어요. 만드는 데 걸리는 시간은 그래픽카드와 모델에 따라 달라요.</sub>

**그리고:** 만든 것을 기억하고 작업 중에 말을 걸어 주는 [레미니크](docs/synavique.md) · 한 AI와 계속 이야기하며 만드는 [시나비크](docs/synavique.md) · 바깥 AI 앱이 허락한 만큼 AWIW를 쓰게 하는 [MCP](docs/local-mcp.md). 앱은 영어와 한국어로 쓸 수 있어요.

<a name="models"></a>

## 프리셋이 준비된 모델

| | |
| --- | --- |
| **그림** | Krea2 Turbo · Ideogram 4와 4.6 · Qwen Image와 2.1 · FLUX.1 Dev · FLUX.2 Klein 9B · FLUX.3 Image Klein · SDXL, Pony, Illustrious · SD 1.5 · Z-Image와 Turbo · Anima · Chroma · MOSS-Image |
| **말로 고치기** | Ideogram 4.6 · Qwen Image 2.1 · FLUX.3 |
| **영상** | FastH3 Omni · MiniMax H3 · Wan 2.2 · LTX 2.3 |
| **동작 따라하기** | SCAIL-2 · MiniMax H3 캐릭터 교체 |
| **음악과 효과음** | YuE2 · [ACE Music](https://acemusic.ai) V1 Flash · Stable Audio 3 |
| **음성** | VoxCPM2, 받아쓰기는 Qwen3-ASR과 Whisper large-v3-turbo |
| **그림 업스케일** | SeedVR2 · 설치한 업스케일 모델 |
| **영상 업스케일** | RelayVSR · RTX VSR · SeedVR2 |

앱에 프리셋이 있어서 골라서 바로 만들 수 있는 모델이에요. 모델 파일은 앱에 들어 있지 않고, 대부분은 모델 허브의 다운로드 링크로 받아요. 여기 없는 모델은 ComfyUI에서 직접 워크플로로 써요. 자세한 내용은 [지원 범위](docs/current-support.md)에 있어요. 라이선스는 모델마다 달라요.

<a name="requirements"></a>

## 필요한 것

- **Windows x64**, 인터넷, 넉넉한 저장 공간. 내장 ComfyUI만 몇 GB가 필요하고, 모델은 따로 더 필요해요.
- 그림, 영상, 음악을 무리 없이 만들려면 **NVIDIA 그래픽카드**가 필요해요. AMD와 Intel은 시험하지 않았어요.
- Node.js, Python, Git 도구는 AWIW가 알아서 준비해요. `git clone`으로 받을 때만 [Git for Windows](https://git-scm.com/download/win)가 PC에 먼저 있어야 해요.
- 선택: Civitai API 키, AI 도움을 받으려면 Claude, Codex, Gemini, Grok 중 하나의 구독.

쓸 수 있는 모델과 하드웨어 한계는 [지원 범위](docs/current-support.md)에 있어요.

<a name="install-and-first-run"></a>

## 설치와 첫 실행

### Git으로 받기 (항상 최신)

AWIW를 둘 폴더에서 PowerShell을 열고 실행해요.

```powershell
git clone https://github.com/chkeeho80/AWIW-WEB.git
cd AWIW-WEB
.\start.cmd
```

나중에 새로 바뀐 것을 받을 때는 AWIW를 끄고 `AWIW-WEB` 폴더에서 실행해요.

```powershell
git pull
.\start.cmd
```

### 릴리스 ZIP으로 받기 (Git이 없어도 돼요)

[최신 릴리스](https://github.com/chkeeho80/AWIW-WEB/releases/latest)에서 **Source code (zip)** 을 받아 전체를 새 폴더에 풀고 **`start.cmd`** 를 실행해요. 릴리스는 그 버전에서 멈춘 파일이라, 그 뒤에 바뀐 것은 들어 있지 않아요.

### 처음 켜면

1. 작은 창이 필요한 것을 준비해요. 다 되면 **AWIW 열기**를 눌러요.
2. 홈의 환영 질문에 답해요. 건너뛰어도 돼요.

처음 켜면 같은 폴더에 **AWIW** 바로 가기가 생겨요. 다음부터는 그걸로 켜면 돼요. 내 PC의 폴더 주소가 들어가서 PC마다 새로 만들고, 그래서 이 저장소의 파일 목록에는 없어요. 폴더를 옮겼다면 바로 가기를 지우고 `start.cmd`를 다시 실행하세요. 단계별 설명과 설치가 멈췄을 때 할 일은 [첫 실행 안내](docs/first-run.md)에 있어요.

<a name="where-your-data-lives"></a>

## 데이터가 있는 곳

| 무엇 | 어디에 |
| --- | --- |
| 라이브러리 기록, 작업, 캔버스, 대화, 설정 | 앱 폴더의 `.awiw-data` |
| 새로 만든 결과 | 앱 폴더의 `output/comfy` |
| 엔진 | 앱 폴더의 `runtimes` |
| 원래 갖고 있던 파일 | 원래 자리. AWIW는 폴더 위치만 기억해요 |

백업은 자동으로 되지 않아요. [데이터와 백업](docs/user-data-backup.md)을 봐 주세요. 연결한 AI에게 묻거나 Civitai 같은 온라인 서비스를 쓰면, 그 요청에 필요한 내용이 해당 서비스로 전송돼요.

<a name="guides"></a>

## 안내 문서

[전체 안내](docs/README.md) · [첫 실행](docs/first-run.md) · [라이브러리](docs/assets.md) · [만들기](docs/composers.md) · [편집](docs/editing.md) · [캔버스](docs/director.md) · [ComfyUI](docs/comfy.md) · [Civitai](docs/civitai.md) · [AI 파트너와 MCP](docs/local-mcp.md) · [앱 업데이트](docs/app-updates.md) · [API](docs/api.md) · [릴리스 노트](docs/releases.md)

<a name="why-i-built-it"></a>

## 만든 이유

AWIW는 제가 그림과 영상을 만들면서 필요했던 것을 하나씩 더해 온 앱이에요. 개발자는 아니지만, AI와 함께 수없이 고치고 다시 지으며 정성껏 만들었어요.

이미 가진 모델과 창작 파일에서 출발해 잘 정리하고, 매번 처음부터 다시 하지 않고 새로운 것을 만들고 싶었어요. 계속 다듬는 동안 다른 분들도 써 볼 수 있게 공유해요. 도움이 됐다면 알려 주세요. 불편한 점이 있었다면 그것도 큰 도움이 돼요. 제가 쓰려고 만드는 앱이라 질문에 답이 늦거나 없을 수 있어요.

[의견 보내기·문제 알리기](https://github.com/chkeeho80/AWIW-WEB/issues) · [Ko-fi로 개발 응원하기](https://ko-fi.com/Z8Z41U9HEB)

## 라이선스

AWIW의 자체 코드와 문서: Copyright (C) 2026 chkeeho80 and AWIW contributors, **GPL-3.0-only** ([LICENSE](LICENSE)). 다른 곳에서 온 코드, 모델, 런타임, 미디어는 각자의 조건을 따라요. [화면 자산 출처](public/ASSET-CREDITS.md)와 [기본 보이스 녹음 출처](resources/voice-presets/README.md)를 봐 주세요. AWIW를 썼다고 해서 내 파일이나 만든 결과에 GPL이 적용되지는 않아요. AWIW 이름과 로고는 이 라이선스에 포함되지 않아요.
