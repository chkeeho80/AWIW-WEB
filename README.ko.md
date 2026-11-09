<h1 align="center">
  <img src="public/brand/awiw-wordmark.png#gh-light-mode-only" alt="AWIW" width="300">
  <img src="public/brand/awiw-wordmark-light.png#gh-dark-mode-only" alt="AWIW" width="300">
</h1>

<div align="center">

![Managed setup: Windows x64](https://img.shields.io/badge/managed_setup-Windows_x64-0078D6)
![Node.js 24+](https://img.shields.io/badge/Node.js-24%2B-339933)
![ComfyUI integrated](https://img.shields.io/badge/ComfyUI-integrated-6D28D9)
![In development](https://img.shields.io/badge/status-in_development-F59E0B)
[![Preview 0.2.0-preview.2](https://img.shields.io/badge/preview-0.2.0--preview.2-D4F25A)](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.2.0-preview.2)
[![License: GPL v3 only](https://img.shields.io/badge/license-GPL--3.0--only-blue)](LICENSE)

[English](README.md) · **한국어**

</div>

**프리뷰 배포:** [0.2.0-preview.2 다운로드](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.2.0-preview.2) · [릴리스 노트](docs/releases.md). 소스 ZIP을 완전히 푼 뒤 Windows x64에서 `start.cmd`를 실행하세요. 첫 준비에는 인터넷 연결이 필요하며 생성 모델은 별도로 받습니다. 기존 설치에서는 **설정 → 업데이트**에서 확인할 수 있습니다.

> 이 문서는 영어 [README.md](README.md)를 번역한 것입니다. 내용이 다르면 영어 문서가 기준입니다.

**이미 가지고 있는 것에서 시작하세요.** AWIW는 내 PC에서 실행하고 브라우저로 사용하는 로컬 중심의 창작 작업 공간입니다. 여러 폴더에 흩어진 모델·이미지·영상·오디오를 등록해 한곳에서 살펴보고, 정리하고, 다시 활용할 수 있습니다.

<a name="awiw-실제로-보기"></a>

### 🎬 AWIW 실제로 보기

https://github.com/user-attachments/assets/830fdfdf-36f4-4864-b442-16a33c8988ad

*2분 1초 · 실제 라이트·다크 AWIW의 자산관리·로컬 이미지·영상·음악·음성 생성과 ComfyUI·Civitai·SYNAVIQUE. 생성 대기는 편집했습니다.*

처음부터 무언가를 생성할 필요는 없습니다. 기존 자산을 먼저 둘러보고 정리한 뒤, 원할 때 이미지·영상·음악·음성 컴포저로 새로운 창작을 이어가세요. 지원되는 자산을 작업 간에 재사용하고, 저장한 초안과 설정도 다시 열 수 있습니다.

이미지·영상·음악 생성은 ComfyUI와 연동하고, Voice는 별도의 실행 환경을 사용합니다. SYNAVIQUE와 MCP 연결은 AI 공동 작업이나 외부 AI 채팅을 통한 AWIW 제어가 필요할 때 선택해 사용할 수 있습니다.

AWIW는 이미 많은 창작 파일을 모아 둔 사람에게도, 로컬 AI 창작을 처음 시작하는 사람에게도 열려 있습니다.

[자산부터 시작하기](#assets) ·
[할 수 있는 일](#할-수-있는-일) ·
[시작하기](#시작하기) ·
[AI를 가져오는 두 가지 방법](#ai를-가져오는-두-가지-방법)

> [!NOTE]
> **개발 중입니다.** 관리형 실행 환경 설치는 Windows x64를 기준으로 합니다.
> 생성에는 호환되는 모델과 실행 환경이 필요하며, 모델 파일은 따로 내려받습니다.

<a name="할-수-있는-일"></a>

## 🧩 할 수 있는 일

| 영역 | 하는 일 |
| --- | --- |
| **[Assets](#assets)** | 폴더를 등록하고 기존 창작 파일을 탐색·정리하며 다른 작업에서 재활용 |
| **[Prompt](#프롬프트)** | 프롬프트 작성과 다듬기 |
| **[Image](#이미지)** | 생성, 리믹스, 편집 |
| **[Video](#영상)** | 단일 영상 생성 |
| **[Music](#음악)** | 스타일과 가사로 노래 만들기 |
| **[Voice](#음성)** | 음성 생성과 받아쓰기 |
| **[Comfy](#comfyui)** | ComfyUI 관리 |
| **[Civitai](#civitai)** | 둘러보고 게시물 준비 |
| **[작업·활동](#작업활동)** | 진행 중인 작업과 기록된 활동 확인 |
| **[SYNAVIQUE](#synavique)** | Codex·Claude와 함께 대화 |
| **[MCP](#mcp)** | 외부 AI 채팅에서 AWIW 사용 |

### 모아 둔 자산에서 새로운 창작으로

이미 모델·이미지·영상·오디오가 여러 폴더에 흩어져 있다면, 먼저 Assets에 해당 폴더를 등록하세요. 그동안 모은 파일을 한곳에서 찾아보고 필터로 살펴보며, 상세 정보를 확인할 수 있습니다. 새 작업을 시작할 때는 등록된 모델을 생성에 사용하거나, 기존 이미지를 편집·영상 제작에 활용하고, 지원되는 생성 설정을 다른 작업으로 가져올 수도 있습니다. 새로운 결과물도 다시 살펴보고 활용할 자산이 됩니다.

로컬 AI를 처음 사용해 아직 모델이 없다면 ComfyUI의 Model Hub에서 필요한 모델을 준비할 수 있습니다. 이는 처음 시작하는 사용자를 위한 선택 경로이며, 기존 파일을 정리하기 위한 필수 단계는 아닙니다.

```mermaid
flowchart TB
    F["기존 폴더 · 모델, 이미지, 영상, 오디오"] --> A["Assets · 등록, 탐색, 정리, 확인"]
    H["처음 시작하나요? · Model Hub"] -.-> A
    A --> M["등록한 모델 · 생성에 활용"]
    A --> X["기존 이미지 · 재사용 또는 편집"]
    M --> I["Image Composer"]
    X --> I
    X --> V["Video Composer"]
    I --> R["새 결과물 · 다시 Assets로"]
    V --> R
    R --> A
    classDef library fill:#dbeafe,stroke:#2563eb,color:#172554
    classDef create fill:#ede9fe,stroke:#7c3aed,color:#2e1065
    classDef optional fill:#f3f4f6,stroke:#6b7280,color:#374151
    class F,A,M,X,R library
    class I,V create
    class H optional
```

## Assets

이미 가지고 있는 파일이 출발점입니다. 평소 사용하는 폴더를 등록해 생성 모델을 실행하지 않고도 창작 자산을 한눈에 살펴보고, 정보를 확인하고, 다시 활용할 수 있습니다.

- **정리.** 폴더를 등록해 색인하고 검색·필터·즐겨찾기·컬렉션으로 탐색합니다.
- **확인.** 상세 정보와 생성 정보를 열어 보거나 이미지를 비교합니다.
- **이어 쓰기.** 지원되는 자산을 이미지 편집·생성이나 영상 제작으로 보내거나, 생성 설정을 Comfy 워크플로로 가져옵니다.

저장된 **결과**는 라이브러리의 파일이고, 저장된 **작업**은 다시 열어 이어갈 수 있는 설정과 초안입니다.

AWIW의 **라이트·다크 화면**을 살펴보세요. 스크린샷을 누르면 원래 크기로 볼 수 있습니다.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/images/showcase-assets-models-light.webp"><img src="docs/images/showcase-assets-models-light.webp" alt="등록된 생성 모델과 LoRA가 보이는 라이트 모델 라이브러리"></a><br><strong>모델 라이브러리 · Light</strong><br>등록한 모델의 이름·미리보기·Civitai 정보를 함께 살펴봅니다.</td>
    <td width="50%" valign="top"><a href="docs/images/showcase-assets-model-detail-dark.webp"><img src="docs/images/showcase-assets-model-detail-dark.webp" alt="일치하는 Civitai 정보와 예제 및 관련 로컬 생성 이미지가 보이는 다크 모델 상세"></a><br><strong>모델에서 이미지로 · Dark</strong><br>동기화된 Civitai 정보·예제와 이 모델을 사용한 로컬 결과를 확인합니다.</td>
  </tr>
  <tr>
    <td colspan="2" valign="top"><a href="docs/images/showcase-assets-image-detail-dark.webp"><img src="docs/images/showcase-assets-image-detail-dark.webp" alt="초록 담요 아래 골든리트리버 이미지와 저장된 생성 정보 및 사용 모델 카드 네 개가 보이는 다크 이미지 상세"></a><br><strong>이미지에서 재료로 · Dark</strong><br>등록된 이미지의 프롬프트·생성 설정과 메타데이터에 연결된 모델 카드 네 개를 살펴봅니다.</td>
  </tr>
</table>

## 이미지

새 이미지를 생성하거나, 참조 이미지에서 방향을 찾거나, 기존 결과를 편집합니다.

- **생성.** 준비된 환경과 모델을 고르고 필요하면 LoRA를 추가합니다. 프롬프트·크기·옵션을 정해 생성한 뒤 결과를 확인하고, 설정을 재사용하거나 이미지를 영상 컴포저로 보냅니다.
- **AI Remix.** 참조 이미지를 분석하고 주제·구도·배경·조명·색·스타일·분위기 중 유지하거나 바꿀 것을 고릅니다. 제안된 프롬프트 세 가지를 비교하고 하나를 적용해 다듬은 뒤 생성합니다.
- **편집.** 지원 엔진의 지시문 편집·영역(마스크) 편집·구조 가이드를 사용합니다. 지원 범위는 엔진마다 다릅니다. 이후 크롭·리사이즈·색보정·LUT 적용이나 지원되는 업스케일을 할 수 있습니다.

AI Remix는 새 생성 프롬프트를 제안합니다. 원본 픽셀을 바꾸려면 이미지 편집을 사용하세요.

<p><a href="docs/images/showcase-image-loras-dark.webp"><img src="docs/images/showcase-image-loras-dark.webp" alt="선택한 LoRA 두 개와 가중치 및 트리거 문구가 보이는 다크 이미지 컴포저 초안"></a><br><strong>LoRA로 구성하기 · Dark</strong><br>생성 전 초안에 설치된 LoRA 두 개를 추가하고 가중치와 제공된 트리거 문구를 설정합니다.</p>

## 영상

선택한 모델이 지원하는 입력으로 영상을 생성합니다.

- **준비.** 영상 모델을 고르고 시작 이미지·참조 이미지 등 지원되는 입력을 넣습니다. Assets나 이미지 컴포저의 이미지를 보낼 수도 있습니다. 끝 이미지 입력과 생성 오디오는 모델마다 다릅니다.
- **생성.** 움직임을 설명해 생성합니다. 시작점이 필요하면 AI가 돕는 영상 구상 세 가지를 비교해 보세요.
- **마무리.** 결과를 미리 보고 자르기 구간과 사운드트랙을 조정한 뒤 내보냅니다. 같은 설정으로 다시 시도할 수 있습니다.

현재는 단일 영상을 다루며, 여러 클립을 잇는 편집은 이 작업 흐름에 포함되지 않습니다.

<a href="docs/images/showcase-video-result-light.webp"><img src="docs/images/showcase-video-result-light.webp" alt="관측소 시작 이미지와 실제 LTX 2.3 생성 결과가 보이는 라이트 영상 컴포저"></a>

*이미지를 영상 컴포저로 보내고 생성된 움직임을 확인합니다.*

## 프롬프트

아이디어를 다듬고 다음 생성에 쓸 초안을 보관합니다.

- **작성.** 자연어·태그·재사용 가능한 창작 재료를 조합합니다. 텍스트와 블록 편집을 오가며 여러 초안을 보관합니다.
- **다듬기.** 선택 사항인 로컬 AI가 후보 세 개를 제안하고, 두 번째 모델이 검토하고, 의견에 따라 초안을 다듬습니다. 검토는 참고용이며 적용할 내용은 사용자가 고릅니다.
- **활용.** 프롬프트를 이미지 컴포저나 Comfy로 보냅니다. 작성·저장·복사는 생성 엔진 없이도 됩니다.

<p><a href="docs/images/showcase-prompt-materials-light.webp"><img src="docs/images/showcase-prompt-materials-light.webp" alt="직접 작성한 초안과 선택한 스타일·조명·구도 재료가 보이는 라이트 프롬프트 컴포저"></a><br><strong>창작 재료 고르기 · Light</strong><br>직접 쓴 초안과 스타일·조명·구도 재료를 준비해 다음 다듬기에 활용합니다.</p>

## 음악

스타일과 가사로 곡을 만들고, 바꾸고 싶은 부분을 다시 작업합니다.

- **작곡.** 스타일과 가사를 쓰고 지원되는 음악 모델로 생성합니다. 원하면 로컬 AI의 도움을 받을 수 있습니다.
- **Repaint.** 호환되는 ACE-Step Repaint 환경에서 기존 곡의 한 구간을 다시 만들거나 끝부분을 이어 씁니다. 결과는 새 파일로 저장되어 원본이 보존됩니다.

<p><a href="docs/images/showcase-music-lyrics-light.webp"><img src="docs/images/showcase-music-lyrics-light.webp" alt="이야기와 음악 스타일 및 절·후렴 가사를 입력한 라이트 음악 컴포저의 새 초안"></a><br><strong>곡 작성하기 · Light</strong><br>새 노래 초안에 이야기·스타일과 구간별 가사를 준비합니다.</p>

## 음성

텍스트로 음성을 생성하거나 녹음된 오디오를 편집 가능한 글로 바꿉니다.

- **준비.** ComfyUI와 별도인 Voice 실행 환경을 설치합니다. 음성 모델과 언어를 고르고 모델에 따라 지원 목소리를 선택하거나 참조 오디오를 제공합니다.
- **음성 생성.** 텍스트를 입력해 생성하고, 미리 듣고, 오디오 자산으로 저장합니다.
- **받아쓰기.** 오디오 파일·라이브러리 자산·마이크 녹음을 사용합니다. 받아쓴 글을 수정하고 다시 열 수 있는 Voice 작업으로 저장합니다.

<p><a href="docs/images/showcase-voice-result-dark.webp"><img src="docs/images/showcase-voice-result-dark.webp" alt="실제로 생성하고 자산으로 저장한 11.52초 CosyVoice3 결과가 보이는 다크 음성 컴포저"></a><br><strong>음성을 자산으로 · Dark</strong><br>실제로 생성한 11.52초 CosyVoice3 예제를 시연 라이브러리에 저장했습니다.</p>

## ComfyUI

AWIW를 떠나지 않고 ComfyUI를 실행하고 실제 캔버스에서 작업합니다.

- **Launcher.** 내장 ComfyUI를 준비하거나 기존 설치를 분석해 등록합니다. 환경을 선택해 시작하고 상태·로그를 확인한 뒤 사용을 마치면 중지합니다.
- **Workspace.** AWIW 안에서 실제 ComfyUI 캔버스를 엽니다. 지원 모델의 AWIW 노드 워크플로를 만들고 그래프를 확인·조정한 뒤 ComfyUI에서 실행합니다.
- **관리.** 업데이트 확인·커스텀 노드 관리·콘솔 출력을 같은 앱에서 사용합니다. 업데이트 적용 전 변경 내용을 검토합니다.
- **Model Hub.** 모델 묶음을 고르고 필요한 구성 요소·다운로드 출처·저장 위치를 검토합니다. AWIW는 설정된 모델 폴더의 검증된 일치 파일을 재사용하고 남은 다운로드를 보여 줍니다. 준비되면 다운로드를 시작하세요.

파일 이름의 일치만으로 모든 작업에서 모델이 동작한다고 보장되지는 않습니다.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/images/showcase-comfy-workspace-dark.webp"><img src="docs/images/showcase-comfy-workspace-dark.webp" alt="실제 임베디드 ComfyUI 캔버스와 준비한 노드 그래프가 보이는 다크 AWIW 워크스페이스"></a><br><strong>직접 다루는 워크플로 · Dark</strong><br>AWIW 안에 실제 ComfyUI 그래프를 열어 확인하고 편집합니다.</td>
    <td width="50%" valign="top"><a href="docs/images/showcase-comfy-launcher-light.webp"><img src="docs/images/showcase-comfy-launcher-light.webp" alt="실행 중인 시연 환경과 실행 제어가 보이는 라이트 ComfyUI 런처"></a><br><strong>실행과 상태 확인 · Light</strong><br>등록한 환경을 실행하고 연결 상태·실행 옵션·로그를 확인합니다.</td>
  </tr>
</table>

[업데이트 확인 화면 보기](docs/images/showcase-comfy-updates-light.webp)

## Civitai

모델을 탐색하고 공유할 자료를 준비합니다.

- **탐색.** 모델과 큐레이션 피드를 검색하고 다운로드를 검토하며 업데이트를 확인합니다.
- **준비.** Studio에서 이미지 게시물이나 아티클을 작성합니다. 원격 제출은 미공개 초안입니다.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/images/showcase-civitai-search-light.webp"><img src="docs/images/showcase-civitai-search-light.webp" alt="실제 풍경 LoRA 검색 결과가 보이는 라이트 Civitai 검색 화면"></a><br><strong>모델 찾기 · Light</strong><br>실제 Civitai 목록을 검색하고 AWIW에서 모델 결과를 살펴봅니다.</td>
    <td width="50%" valign="top"><a href="docs/images/showcase-civitai-collection-real-dark.webp"><img src="docs/images/showcase-civitai-collection-real-dark.webp" alt="기존 Highly creative 공개 Civitai 컬렉션의 실제 이미지가 보이는 다크 Curate 화면"></a><br><strong>영감을 모아두기 · Dark</strong><br>등록한 공개 컬렉션으로 돌아와 AWIW 안에서 이미지를 탐색합니다.</td>
  </tr>
</table>

<details>
<summary>AWIW 안에서 공식 공지 읽기 · Dark</summary>

<p><a href="docs/images/showcase-civitai-news-dark.webp"><img src="docs/images/showcase-civitai-news-dark.webp" alt="뉴스 목록 옆에서 실제 공지 본문을 읽는 다크 Civitai 업데이트 화면"></a><br><strong>목록 옆에서 읽기 · Dark</strong><br>공지를 열면 목록과 본문을 AWIW 안에서 함께 확인할 수 있습니다.</p>

</details>

[이미지 게시물 초안](docs/images/showcase-civitai-image-studio-light.webp) · [아티클 작성 화면](docs/images/showcase-civitai-article-dark.webp)

## 작업·활동

진행 중인 작업과 기록된 활동을 확인합니다.

진행 상황과 완료·오류를 확인하고, 프로젝트로 돌아왔을 때 지난 활동을 살펴봅니다.

<table>
  <tr>
    <td width="50%" valign="top"><a href="docs/images/showcase-tasks-light.webp"><img src="docs/images/showcase-tasks-light.webp" alt="실제 시연 작업 기록과 상태를 보여주는 라이트 Tasks 화면"></a><br><strong>작업 따라가기 · Light</strong><br>기록된 작업을 찾고 상태와 결과를 확인합니다.</td>
    <td width="50%" valign="top"><a href="docs/images/showcase-activity-light.webp"><img src="docs/images/showcase-activity-light.webp" alt="시연 환경의 실제 앱 활동 기록이 보이는 라이트 Activity 화면"></a><br><strong>기록으로 돌아가기 · Light</strong><br>어떤 일이 있었는지 기록된 활동을 다시 살펴봅니다.</td>
  </tr>
</table>

## AI를 가져오는 두 가지 방법

SYNAVIQUE로 AWIW 안에서 논의하거나, MCP로 외부 AI 채팅에서 AWIW 도구를 사용합니다.

### SYNAVIQUE

Codex와 Claude를 하나의 공동 대화에 불러옵니다.

- **시작.** PC에 설치하고 본인의 구독 계정으로 로그인한 공식 Codex·Claude CLI를 사용합니다. 방을 만들고 모델을 고릅니다.
- **논의와 작업.** 한쪽에 묻거나 둘을 불러 논의하고 서로의 제안을 점검하게 합니다. 이미지와 파일을 첨부해 창작 결정·프로젝트 조사·파일 검토와 요청한 작업을 허용한 권한 안에서 진행합니다.
- **확인과 보관.** 보고된 사용 한도를 확인하고 답변을 중단하며 대화를 Markdown으로 내보냅니다. 요청은 해당 제공자에게 전달되고 그쪽 한도를 사용합니다.

**최종 결정은 사용자가 합니다.** AI의 답변은 검토할 자료이며 행동해도 된다는 허락이 아닙니다. 첨부 전달은 구현되어 있으나 실제 모델의 이미지 해석과 첨부 이해는 폭넓게 검증하지 않았습니다.

<p><a href="docs/images/showcase-synavique-conversation-dark.webp"><img src="docs/images/showcase-synavique-conversation-dark.webp" alt="SYNAVIQUE에서 README 소개문을 논의하는 Codex와 Claude의 실제 영어 답변"></a><br><strong>한 대화에서 만나는 Codex와 Claude</strong><br>README 소개문을 주제로 새롭게 진행한 실제 영어 대화입니다.</p>

[SYNAVIQUE 안내](docs/synavique.md)

이 프로젝트의 README도 Codex와 Claude가 SYNAVIQUE에서 협업해 작성했습니다.

### MCP

호환되는 외부 AI 클라이언트에서 AWIW 도구를 사용합니다.

- **연결.** **Settings → AI connections**에서 클라이언트를 연결하고 부여할 권한을 선택합니다.
- **요청.** 예를 들어 라이브러리에서 이미지를 찾아 메타데이터를 확인한 뒤 다음 제작 단계를 준비하도록 요청합니다. 자산·컴포저·저장된 작업·관리 도구를 다루며, 가능한 동작은 클라이언트와 부여한 권한에 따라 달라집니다.
- **준비.** AWIW를 실행해 두세요. 생성에는 해당 실행 환경과 모델도 필요합니다.

<p><a href="docs/images/showcase-mcp-settings-light.webp"><img src="docs/images/showcase-mcp-settings-light.webp" alt="실제 MCP 연결과 도구 권한 설정 인터페이스가 보이는 라이트 AI 연결 설정 화면"></a><br><strong>연결 선택 · Light</strong><br>설정에서 외부 AI 연결을 준비하고 도구 권한을 확인합니다.</p>

[MCP 연결 안내](docs/local-mcp.md)

## 지원 모델

- 이미지: Krea2 Turbo, Qwen Image, SD/SDXL, FLUX.1 Dev, FLUX.3 Image Klein, Anima, Z-Image, MOSS-Image
- 영상: Wan 2.2, LTX 2.3, MiniMax H3
- 음악: YuE2, ACE-Step 1.5 Turbo
- 음성: Qwen3-TTS, CosyVoice3, Qwen3-ASR, Whisper

속도와 품질은 모델·설정·하드웨어에 따라 다릅니다. 각 모델은 제공처의 이용 조건을 따릅니다.

<a name="시작하기"></a>

## 🚀 시작하기

### 실행용 Windows 배포본을 받은 경우

완전한 배포본을 쓰기 가능한 폴더에 풀고 **`start.cmd`**를 실행하세요. 다음부터 쓸 **`AWIW.lnk`** 바로가기도 만듭니다. 실행용 배포본에는 Node.js가 포함되어 있고 이 실행 파일을 사용하므로, 시스템 Node.js나 npm을 따로 설치할 필요가 없습니다. 내장 파일이 없거나 손상됐다면 다른 Node.js로 대체하지 말고 완전한 배포본을 새 폴더에 다시 풀어야 합니다.

[0.2.0-preview.2 릴리스 다운로드](https://github.com/chkeeho80/AWIW-WEB/releases/tag/v0.2.0-preview.2)와 GitHub의 **Code → Download ZIP**은 소스 묶음입니다. 아래 소스 실행 방법대로 시작하면 첫 실행에 전용 실행 환경을 준비합니다. 이번 프리뷰에는 미리 준비된 바이너리 배포본을 포함하지 않습니다.

### Windows x64에서 GitHub 소스로 시작하기

**Code → Download ZIP**을 받아 쓰기 가능한 폴더에 완전히 푼 뒤 **`start.cmd`**를 실행하세요. Node.js나 npm을 미리 설치할 필요가 없습니다. 복제를 원한다면 **[Git](https://git-scm.com/install/windows)**을 준비한 뒤 다음처럼 실행합니다.

```powershell
git clone https://github.com/chkeeho80/AWIW-WEB.git
cd AWIW-WEB
.\start.cmd
```

소스의 첫 실행에서는 고정한 **Node.js 24.22.1 LTS** 배포 파일을 내려받아 크기 제한·전송 길이·고정 SHA-256을 검증하고 **`runtimes/node`** 아래에 준비합니다. 시스템 Node 설치 여부와 관계없이 이 앱 전용 Node로 앱 의존성을 준비하고 서버를 시작합니다. 운영체제의 PATH·기존 설정은 바꾸지 않고, 앱의 자식 프로세스에서 사용할 실행 경로만 지정합니다. 소스 ZIP에 Node와 설치된 의존성이 이미 들어 있는 것은 아니므로 첫 준비에는 인터넷·디스크 공간·시간이 필요합니다. 생성 엔진과 모델 가중치는 이 Node 준비에 포함되지 않습니다.

**첫 실행에서는 Node.js 준비 전부터 작은 Windows 설치창이 나타납니다.** 기존 자동 설치를 따라 앱 부품과 필수 내장 ComfyUI를 준비합니다. 전체 용량을 아는 다운로드는 실제 받은 용량으로, 그 외 단계는 움직이는 게이지로 표시하며 해당 검사를 마친 항목에 완료 체크가 붙습니다. 준비가 끝나면 **AWIW 열기** 버튼으로 브라우저를 엽니다. 이후 실행은 준비한 환경을 재사용하고 같은 버튼이 있는 작은 준비 완료 창을 표시하며, 브라우저를 자동으로 열지 않습니다. 복구가 필요할 때는 별도의 **환경 복구** 화면이 나타납니다. 창을 닫아도 서버가 종료되거나 이미 진행 중인 설치가 취소되지는 않습니다.

<details>
<summary><strong>개발자 선택 경로: npm 명령 직접 실행</strong></summary>

개발자는 별도로 설치한 **[Node.js 24 이상](https://nodejs.org/en/download)**으로 `npm ci`, `npm start`를 직접 실행한 뒤 출력된 로컬 주소를 열 수도 있습니다. 이 선택 경로는 개발자가 준비한 Node.js·npm이 필요하며, `start.cmd`의 앱 전용 실행 환경 준비·열기 버튼과 구분합니다.

</details>

앱에 들어가고 싶을 때 시작 창의 **AWIW 열기** 버튼을 누르세요. 앱의 기본 주소는 [http://127.0.0.1:4173](http://127.0.0.1:4173)입니다. 웹 화면은 영어가 기본이며 **Settings → General**에서 한국어로 바꿀 수 있습니다.

[첫 실행 준비와 복구 안내](docs/first-run.md)에서 앱 실행, 생성 환경, 모델 다운로드를 구분해 설명합니다.

> [!TIP]
> **이미 가진 것부터 시작하세요.** Assets에 기존 폴더를 등록하면 생성 모델을 준비하기 전에도 파일을 둘러보고 정리할 수 있습니다. 아이디어부터 시작하고 싶다면 Prompt Composer를 열어도 됩니다.
> 자산 탐색과 프롬프트 작성에는 생성 엔진이 필요하지 않습니다.

### 로컬 생성 준비

Windows x64에서 처음 일반 실행하면 서버 기동 후 **필수 내장 ComfyUI를 Git 설치 경로로 자동 준비**합니다. Python 실행 환경과 번들 노드도 함께 준비하며, 브라우저 페이지를 여는 것이 설치의 시작 조건은 아닙니다. 첫 실행 준비창에서 Visual C++ 실행 라이브러리 확인과 필요한 설치까지 진행 상태를 보여줍니다. Windows 관리자 확인창은 그대로 유지하며 AWIW가 자동으로 재부팅하지 않습니다. 앱에 들어간 뒤에도 진행과 복구는 **Comfy → Launcher**에서 확인할 수 있습니다. 기존 외부 ComfyUI는 별도로 추가 연결할 수 있습니다.

**모델은 별도로 받습니다.** **Model Hub**에서 선택한 모델의 필수 파일을 준비하고, 원래 컴포저로 돌아가 준비 상태를 새로고침하세요. ComfyUI 준비 완료가 모든 모델과 생성 기능의 준비 완료를 뜻하지는 않습니다.

### 선택 기능 추가

로컬 글쓰기·이미지 분석 모델은 컴포저의 AI 설정에서 준비합니다. Voice는 실행 환경과 모델 파일을 나눠 확인합니다. 처음 실행 환경을 준비할 때는 설치된 로컬 ComfyUI의 Python을 사용하고, 모델 파일은 Model Hub에서 받습니다. Voice를 사용할 때 ComfyUI를 계속 켜 둘 필요는 없습니다. SYNAVIQUE는 별도로 설치하고 로그인한 CLI가 필요합니다. 자산 탐색과 글쓰기를 시작하기 위해 선택 기능까지 전부 준비할 필요는 없습니다.

<details>
<summary><strong>하드웨어와 실행 환경 참고</strong></summary>

- 관리형 ComfyUI 설치는 Windows x64에서 NVIDIA CUDA와 CPU 프로필을 제공합니다.
- AMD·Intel GPU 전용 설치 프로필은 없습니다.
- 로컬 AI 보조는 별도의 Vulkan/CPU 실행 환경을 쓰고, Voice도 자체 실행 환경이 있습니다.
- 필요한 메모리와 속도는 모델·해상도·길이·설정에 따라 달라집니다.
- 기존 ComfyUI에는 워크플로에 필요한 노드와 모델이 있어야 합니다.
- 파일 목록에 모델이 보인다고 모든 작업에서 동작한다는 뜻은 아닙니다.

</details>

<details>
<summary><strong>로컬 저장과 온라인 서비스</strong></summary>

자산 목록, 저장된 작업, 설정은 로컬에 저장됩니다. 원본 파일과 출력 폴더는 PC의 다른 곳에 있을 수 있습니다. 모델 다운로드, Civitai, SYNAVIQUE의 제공자 요청, 연결한 AI 서비스는 네트워크를 사용합니다. 앱 데이터와 사용하는 폴더를 모두 백업하세요.

</details>

## 아직 만드는 중입니다

AWIW는 활발히 개발 중인 취미 프로젝트입니다. Director의 외부 AI Film 워크플로는 실험 단계이고, 기존 로컬 Film·Music Video·Radio Drama 경로에는 개발을 보류한 부분이 있어 완성된 제작 기능으로 보시면 안 됩니다.

엔진마다 편집 능력, 하드웨어 요구, 결과 품질이 다릅니다. 공유하기 전에 결과를 꼭 확인하세요.

## 왜 만들었나

AWIW는 제가 쓰려고 시작한 도구입니다. 이미 가지고 있던 모델과 창작 파일에서 출발해, 흩어진 자산을 정리하고 매번 처음부터 다시 시작하지 않으면서 새로운 것을 만들고 싶었습니다. 개발을 이어가는 동안 다른 분들도 사용해 보실 수 있도록 공유합니다. 도움이 되었다면 알려 주시면 정말 기쁘겠고, 불편했다면 그 이야기도 큰 도움이 됩니다.

[의견 남기기·문제 알리기](https://github.com/chkeeho80/AWIW-WEB/issues)

더 보기: [사용 안내](docs/README.md) · [지원 안내](docs/current-support.md) · [데이터와 백업](docs/user-data-backup.md)

## 라이선스

Copyright (C) 2026 chkeeho80 and AWIW contributors.

AWIW의 자체 애플리케이션 코드와 함께 제공하는 프로젝트 문서는 **GNU General Public License 버전 3만 허용하는 `GPL-3.0-only`**로 배포합니다. 해당 조건에 따라 재배포·수정할 수 있으며, AWIW는 보증 없이 제공됩니다. 전체 조건은 [LICENSE](LICENSE)를 확인하세요.

외부 코드·라이브러리·실행 환경·모델 가중치·출처가 표기된 미디어는 각각의 라이선스와 고지를 유지합니다. [인터페이스 자산 출처](public/ASSET-CREDITS.md), [스크린샷 출처](docs/images/README.md), [기본 Voice 음성 출처](resources/voice-presets/README.md)를 함께 확인하세요. AWIW를 사용했다는 이유만으로 입력 파일이나 생성한 미디어에 앱의 GPL이 적용되지는 않으며, 해당 모델과 원본 자료의 이용 조건은 별도로 적용됩니다.

## ☕ AWIW 후원하기

AWIW는 개인적인 취미로 시작해, 필요한 분들과 함께 나누고 있는 프로젝트입니다. AWIW가 마음에 드셨고 앞으로의 개발을 응원하고 싶으시다면 커피 한 잔으로 힘을 보태주셔도 좋습니다. 감사합니다!

<a href="https://ko-fi.com/Z8Z41U9HEB"><img src="https://storage.ko-fi.com/cdn/kofi3.png?v=6" height="36" alt="Ko-fi에서 AWIW 후원하기"></a>
