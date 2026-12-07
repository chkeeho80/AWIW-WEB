import { registerMessages } from '../i18n.js';

registerMessages('createStage', {
  en: {settings:'Settings',allSettings:'All settings',closeSettings:'Close settings',randomSeed:'Random seed',seed:'Seed {seed}',sampling:'{steps} steps · CFG {cfg} · {sampler}',lora:'LoRA',avoid:'Avoid',finish:'Upscale {target}',polish:'Polish',noModel:'Choose a model',takes:'Takes',resultActions:'Result actions',listen:'Listen',lyricsFace:'Lyrics',faces:'Stage view',upTo:'Up to {time}',fromLyrics:'from lyrics',lyricsLanguage:'{language} lyrics',planning:'{value} planning',format:'{format}'},
  ko: {settings:'설정',allSettings:'모든 설정',closeSettings:'설정 닫기',randomSeed:'랜덤 시드',seed:'시드 {seed}',sampling:'{steps} 스텝 · CFG {cfg} · {sampler}',lora:'LoRA',avoid:'피할 것',finish:'업스케일 {target}',polish:'다듬기',noModel:'모델 선택',takes:'만든 결과',resultActions:'결과 작업',listen:'듣기',lyricsFace:'가사',faces:'무대 보기',upTo:'최대 {time}',fromLyrics:'가사 기준',lyricsLanguage:'{language} 가사',planning:'구성 {value}',format:'{format}'}
});

registerMessages('createStage', {
  en:{now:'Now',yesterday:'Yesterday',otherRecent:'Recent',otherRecentHelp:'From your other works',startTitle:'What shall we make?',startReady:'{model} is ready',startNotReady:'{model} needs setup',startNoModel:'Choose a model in Settings',startRecent:'Recent results',startIdeas:'Start from an idea',openedWork:'Opened the work that made it',tookSettings:'Took the settings from that result',ideaPortrait:'Portrait',ideaPlace:'Place',ideaStill:'Still life',ideaCharacter:'Character sheet',otherWorks:'From other works',railMore:'See all · {count} →',railLess:'Show less'},
  ko:{now:'지금',yesterday:'어제',otherRecent:'최근',otherRecentHelp:'다른 작업에서 만든 결과',startTitle:'무엇을 만들까요?',startReady:'{model} 준비됨',startNotReady:'{model} 준비 필요',startNoModel:'설정에서 모델을 고르세요',startRecent:'최근 결과',startIdeas:'아이디어로 시작',openedWork:'이 결과를 만든 작업을 열었어요',tookSettings:'그 결과의 설정을 가져왔어요',ideaPortrait:'인물',ideaPlace:'장소',ideaStill:'정물',ideaCharacter:'캐릭터 시트',otherWorks:'다른 작업에서',railMore:'모두 보기 · {count}개 →',railLess:'접기'}
});

registerMessages('createStage', {
  en:{peekFrom:'Made in another work',peekTake:'Use these settings',peekClose:'Back'},
  ko:{peekFrom:'다른 작업에서 만든 결과예요',peekTake:'이 설정 가져오기',peekClose:'돌아가기'}
});

registerMessages('createStage', {
  en:{takesEmpty:'Nothing yet. What you make lands here.'},
  ko:{takesEmpty:'아직 없어요. 만들면 여기에 쌓여요.'}
});
