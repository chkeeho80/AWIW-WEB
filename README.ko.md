<h1 align="center">
  <img src="public/brand/awiw-wordmark.png#gh-light-mode-only" alt="AWIW" width="300">
  <img src="public/brand/awiw-wordmark-light.png#gh-dark-mode-only" alt="AWIW" width="300">
</h1>

<div align="center">

[![Version 0.2.0](https://img.shields.io/badge/version-0.2.0-D4F25A)](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.2.0)
![Managed setup: Windows x64](https://img.shields.io/badge/managed_setup-Windows_x64-0078D6)
[![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933)](docs/first-run.md)
[![ComfyUI integrated](https://img.shields.io/badge/ComfyUI-integrated-7C3AED)](#comfyui)
![Status: in development](https://img.shields.io/badge/status-in_development-orange)
[![License: GPL v3 only](https://img.shields.io/badge/license-GPL--3.0--only-blue)](LICENSE)

[English](README.md) · **한국어**

</div>

**이미 가진 것에서 시작하세요.** AWIW는 내 Windows PC에서 실행하고 브라우저로 쓰는 창작 앱이에요. 이미 가진 모델·그림·영상·소리를 한 라이브러리에 모아 두고, ComfyUI로 로컬 모델을 돌려 새로 만들고, 이미 구독 중인 AI(Claude, Codex, Grok, Gemini)가 만드는 일을 돕게 할 수 있어요.

파일은 원래 자리에 그대로 있어요. AWIW는 어디에 있는지 기억하고, 어떻게 만들어졌는지 읽어서, 다음 작업으로 이어 가게 해 줘요.

[주요 화면](#main-areas) · [필요한 것](#requirements) · [설치와 첫 실행](#install-and-first-run) · [데이터가 있는 곳](#where-your-data-lives) · [안내 문서](#guides)

<a name="main-areas"></a>

## 주요 화면

왼쪽 메뉴는 **보관**(라이브러리), **제작**(만들기, 편집, 디렉터), **연결**(Civitai, ComfyUI, 시나비크, 레미니크)로 묶여 있어요. 아래쪽에는 **작업**, **활동 기록**, **설정**이 있어요.

### 홈

<!-- screenshot: home -->

처음 열면 짧은 환영 대화가 나와요. 이미 가진 폴더를 데려오고, 그림 그릴 엔진을 준비하고, Civitai 키를 저장하고, 도와줄 AI를 확인한 뒤 첫 그림을 만들어요. 그다음부터 홈은 조용한 밤하늘에 질문 하나만 떠 있는 화면이에요. **무엇을 만들어 볼까요?** 아래에 한 문장을 쓰고 종류(그림, 영상, 음악, 효과음, 목소리)를 고르거나 **AI가 정하기**로 두면, 결과가 만들어져 하늘의 별이 돼요. 스크롤하면 예전 결과로 거슬러 올라가요.

### 만들기

<!-- screenshot: create -->

**만들기**에는 **이미지**, **영상**, **동작 따라하기**, **음악**, **음성**, **캐릭터** 여섯 탭이 있어요. 탭마다 결과가 가운데 무대를 차지하고, 아래에 떠 있는 입력 상자에 요청을 쓰고, 설정은 한 서랍에서 모두 열려요. 이미지는 모델·LoRA·프롬프트로 그림을 만들고, **AI 리믹스**로 참고 그림에서 시작할 수도 있어요. 영상은 한 줄을 시간이 정해진 세 동작으로 풀어서 그림이나 글에서 시작해요. 동작 따라하기는 그림 속 사람이 참조 영상의 움직임을 따라 하게 해요. 음악은 노래를 쓰고 부르게 하고, 음성은 대본을 읽거나 녹음을 받아써요. 설정은 다시 열 수 있는 **작업**으로 저장돼요.

### 편집

**편집 › 이미지**에서는 자르기·회전·색보정·LUT·서명을 하고, AI(FLUX.3, Qwen, MOSS)로 그림을 바꿀 수 있어요. **편집 › 영상**에서는 영상 하나를 잘라 화면 비율·자막·소리·색·서명·업스케일을 정하고, 새 파일로 내보내 라이브러리에 넣어요. 원본은 덮어쓰지 않아요.

### 라이브러리

<!-- screenshot: library -->

**라이브러리**는 종류마다 다르게 보여 줘요. **이미지**는 걸어 다니며 보는 큰 테이블, **영상**은 입체로 휘어진 한 줄의 필름, **음악·음성**은 눌러서 듣는 물결, **모델**은 가운데 기본 모델과 둘레를 도는 LoRA 다이얼, **캐릭터**는 사람이 어둠 속에서 걸어 나오는 무대, **필름**은 캔버스가 만든 영화예요. 폴더를 여기서 등록해요. 파일은 복사하지 않고 목록만 만들어요.

### 캐릭터

<!-- screenshot: characters -->

**만들기 › 캐릭터**에서는 여러 번 쓸 사람을 만들어요. 한 문장으로 사람을 정하고, 후보 중에서 얼굴을 고르고(**이 얼굴로**), 얼굴·상반신·전신을 앞과 뒤에서 본 참조 사진을 만들어요. 캐릭터마다 전용 목소리, 걷는 영상, 저장한 장소도 둘 수 있어요. **라이브러리 › 캐릭터**에서는 모두를 한 무대에서 봐요.

### 디렉터

<!-- screenshot: canvas -->

**디렉터**에는 탭이 세 개 있어요. **캔버스**는 끝없는 판 위에 카드(글, 그림, 영상, 소리, 목소리, 음악, 캐릭터)를 놓고 서로 이어서 하나씩 만드는 곳이에요. 잇기 카드는 영상들을 한 편으로 이어 붙여요. 캔버스 AI에게 말로 맡기거나 **쇼츠 만들기**, **드라마 만들기**, **뮤직비디오 만들기** 같은 프리셋에서 시작할 수 있어요. **필름**은 캔버스를 만들어지는 영화로 틀어 줘서, 이상한 곳을 눌러 말하면 그 컷만 다시 만들어요. **스토리**는 인물·장소·규칙·회차·장면을 담은 스토리 바이블이고, 장면마다 자기 캔버스와 이어져요.

### 시나비크와 레미니크

**시나비크**는 AI 하나와 계속 이야기하면서 AWIW의 기능으로 그림과 영상을 만들어 가는 화면이에요. 연결된 AI마다 로그인 상태와 남은 사용량을 보여 주고, 결과를 캔버스로 보낼 수 있어요. **레미니크**는 내가 작업하는 방식을 기억하고(기억 지도, 창작 흐름) 짧은 요약을 AI에게 건네서 평소 스타일을 따르게 해요.

<a name="comfyui"></a>

### ComfyUI

<!-- screenshot: comfy -->

**ComfyUI** 메뉴는 이미지·영상·음악 생성을 맡는 엔진을 다뤄요. **실행 환경**(내장 ComfyUI나 내 ComfyUI), **작업 공간**(AWIW 안에서 여는 실제 ComfyUI 캔버스), **모델 허브**(모델에 필요한 파일 내려받기), **업데이트**, **커스텀 노드**, **콘솔**이 있어요.

### Civitai

**큐레이션**에서 추천 이미지·내가 저장한 피드·공개 컬렉션을 둘러보고, **검색**에서 모델을 찾아 알맞은 폴더로 내려받아요. **스튜디오**에서는 이미지 게시물과 글을 공개 전 초안으로 준비하고, **업데이트**에서 Civitai 소식을 읽어요.

### 설정

<!-- screenshot: settings -->

**설정**은 영화의 엔딩 크레딧처럼 한 화면에 서 있어요. 왼쪽에 이름, 오른쪽에 지금 값이 있어요. 언어, 글자 크기, 움직임, 모델 받는 방식은 그 줄에서 바로 바꾸고, 나머지(서버, 버전, 저장 공간, ChatGPT·Claude·Grok·Gemini 연결, 이 PC의 AI 앱, Civitai, YouTube)는 이름을 누르면 옆에 열려요.

### AI 파트너와 MCP

MCP를 쓰는 AI 앱은 AWIW의 도구를 쓸 수 있어요. 자산 찾기, 그림·영상·음악 만들기, 캔버스 작업, ComfyUI 관리 등을 내가 고른 권한 안에서 해요. 내 PC의 데스크톱 앱은 바로 연결하고, 웹의 ChatGPT·Claude·Grok·Gemini는 AWIW가 관리하는 터널로 연결해요. **설정**에서 준비해요.

<a name="requirements"></a>

## 필요한 것

- 자동 설치는 **Windows x64**에서만 돼요. 다른 운영체제는 자동으로 준비하지 않아요.
- 첫 실행에는 인터넷, 넉넉한 저장 공간, 시간이 필요해요. 내장 ComfyUI만 해도 몇 GB가 들고, 모델은 따로 내려받으며 크기가 커요.
- 그림·영상·음악을 실제로 만들려면 **NVIDIA GPU**가 있어야 해요. CPU용으로도 설치할 수 있지만 큰 모델은 아주 느려요. AMD·Intel GPU는 시험하지 않았어요.
- Node.js, npm, Python, Git을 미리 설치하지 **않아도** 돼요. `start.cmd`가 앱 전용으로 준비해요.
- 선택: Civitai API 키, YouTube용 Google 클라이언트, 시나비크와 AI 도우미를 위한 유료 AI 구독과 공식 CLI(Claude, Codex, Grok, Gemini).

모델과 하드웨어 제한은 [현재 지원 범위](docs/current-support.md)를 보세요.

<a name="install-and-first-run"></a>

## 설치와 첫 실행

1. [최신 릴리스](https://github.com/chkeeho80/AWIW-WEB/releases/latest)에서 소스 ZIP을 내려받아요.
2. ZIP 전체를 쓰기 가능한 새 폴더에 풀고 **`start.cmd`**를 실행해요.
3. 작은 준비 창이 Node.js, 앱, 내장 ComfyUI를 준비해요. 준비가 끝나면 **AWIW 열기**를 눌러요. 앱은 [http://127.0.0.1:4173](http://127.0.0.1:4173)에서 열려요.
4. 홈에서 환영 질문에 답해요. 어느 질문이든 건너뛰고 나중에 할 수 있어요.

다음부터는 같은 폴더의 `AWIW.lnk` 바로 가기로 시작해요. 브라우저로 쓰는 동안 AWIW는 계속 켜 두세요. 단계별 설명과 준비가 멈췄을 때 할 일은 [설치와 첫 실행](docs/first-run.md)에 있어요.

저장소가 비공개라면 접근 권한이 있는 GitHub 계정으로 릴리스를 내려받아야 해요. 앱 안의 업데이트는 공개 릴리스만 읽어요.

<a name="where-your-data-lives"></a>

## 데이터가 있는 곳

| 무엇 | 어디 |
| --- | --- |
| 앱 기록: 라이브러리 목록, 작업, 캔버스, 스토리, 대화, 설정 | 앱 폴더의 `.awiw-data` (또는 `AWIW_DATA_DIR`로 정한 폴더) |
| 내장 ComfyUI가 만든 결과 | 앱 폴더의 `output/comfy` (예: `Images/Generated`, `Videos/Generated`, `Canvas`, `Characters`) |
| 엔진과 실행 환경 | 앱 폴더의 `runtimes` |
| 내가 가진 모델·그림·영상 | 원래 있던 자리. AWIW는 폴더 위치만 기억해요 |

폴더를 등록해도 복사나 백업이 되지 않아요. `.awiw-data`, `output`, 내 폴더는 직접 백업하세요. 자세한 내용은 [데이터와 백업](docs/user-data-backup.md)에 있어요.

<a name="guides"></a>

## 안내 문서

- [전체 안내](docs/README.md)
- [설치와 첫 실행](docs/first-run.md)
- [라이브러리](docs/assets.md) · [만들기](docs/composers.md) · [편집](docs/editing.md) · [디렉터](docs/director.md)
- [ComfyUI](docs/comfy.md) · [Civitai](docs/civitai.md) · [시나비크와 레미니크](docs/synavique.md)
- [AI 파트너와 MCP](docs/local-mcp.md) · [API 참고](docs/api.md)
- [현재 지원 범위](docs/current-support.md) · [앱 업데이트](docs/app-updates.md) · [데이터와 백업](docs/user-data-backup.md)
- [릴리스 노트](docs/releases.md)

## 만든 이유

AWIW는 저를 위한 도구로 시작했어요. 이미 가진 모델과 창작 파일에서 출발해 잘 정리하고, 매번 처음부터 다시 하지 않고 새로운 것을 만들고 싶었어요. 계속 다듬는 동안 다른 분들도 써 볼 수 있게 공유해요. 도움이 됐다면 알려 주세요. 불편한 점이 있었다면 그것도 큰 도움이 돼요.

[의견 보내기·문제 알리기](https://github.com/chkeeho80/AWIW-WEB/issues) · [Ko-fi로 개발 응원하기](https://ko-fi.com/Z8Z41U9HEB)

## 라이선스

Copyright (C) 2026 chkeeho80 and AWIW contributors. AWIW의 원 애플리케이션 코드와 문서는 **GPL-3.0-only**로 배포해요. [LICENSE](LICENSE)를 보세요.

외부 코드·모델·실행 환경·미디어는 각자의 조건을 따라요. [인터페이스 자산 출처](public/ASSET-CREDITS.md)와 [기본 Voice 녹음 출처](resources/voice-presets/README.md)를 보세요. AWIW를 쓴다고 해서 내가 넣은 파일이나 만든 미디어에 앱의 GPL 라이선스가 적용되지는 않아요.
