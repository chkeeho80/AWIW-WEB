import { registerMessages } from '../i18n.js';

registerMessages('aiInfluencer', {
  en: {
    environmentHelp:'Shows the currently selected environment. Review execution settings in Video Composer.',sourceDimensions:'The starting image dimensions could not be verified. Choose another approved image.',sourceAspect:'This starting image is not 9:16. Prepare a 9:16 image in Image Composer and select it in Character Studio before continuing. The image will not be stretched or cropped automatically.',
    error_RECIPE_UNAVAILABLE:'Choose an available image-to-video model.',error_IMAGE_MODE_UNSUPPORTED:'Choose a model that supports a starting image.',error_AUDIO_MODEL_REQUIRED:'Choose a video model with its required audio components available.',error_INPUT_INVALID:'Check the scene text and video settings.',error_SOURCE_REQUIRED:'Choose a character reference image.',
    title:'AI Influencer',description:'Cast your character. Give them something to do.',untitled:'New short video',name:'Video name',namePlaceholder:'Name this short video',
    cast:'Choose a character',castHelp:'Characters with a selected reference face appear here.',studio:'Character Studio',refresh:'Refresh characters',empty:'Choose your first character',emptyHelp:'Create a character in Character Studio and select its reference face. It will be available here without importing it again.',
    scene:'What will they do?',sceneHelp:'Start with an idea, then add your scene and words.',preset_talkWalk:'Walk & talk',preset_pianoSong:'Piano & singing',preset_dance:'Dance',preset_challenge:'Challenge',
    location:'Location & atmosphere',locationPlaceholder:'A sunny city street, natural daylight…',action:'Action details',actionPlaceholder:'Describe movement, expression and camera framing…',dialogue:'Spoken words or lyrics',dialoguePlaceholder:'Write what the character should say or sing…',audioHelp:'Speech and singing need a model with audio support. Exact delivery still needs review.',
    reference:'Starting image',referenceHelp:'The chosen image becomes the video’s first frame. Only approved views can be selected.',role_front:'Front',role_left:'Left three-quarter',role_right:'Right three-quarter',role_fullbody:'Full body',
    preview:'Character reference',previewHelp:'Reference preview · a video has not been generated yet',portrait:'Vertical short video',format:'9:16 · 576 × 1024',duration:'Requested length',seconds:'{count} seconds',
    production:'Video setup',environment:'Execution environment',model:'Video model',noEnvironment:'No environment available',noModel:'No image-to-video model available',unavailable:'Unavailable',
    continue:'Create in Video Composer',continueHelp:'Your character image, scene prompt and 9:16 settings open as a new video work. Generation starts when you run it there.',
    prompt:'Scene prompt',copy:'Copy prompt',copied:'Scene prompt copied',reset:'Reset scene',saved:'Draft saved in this browser',readOnly:'Screen preview · video submission is disabled',loading:'Reading available models…',busy:'Preparing your video work…',
    storageError:'The draft could not be saved.',conflict:'This draft changed in another tab. Reload before continuing.',characterError:'The character collection could not be read.',missingCharacter:'Choose a character with a selected reference face.',missingReference:'Choose an approved reference image.',sourceError:'The character image could not be prepared.',handoffDeclined:'Video Composer could not accept this work. Check its current work before continuing.',
    error_MODEL_UNAVAILABLE:'Choose an available image-to-video model.',error_PORTRAIT_UNSUPPORTED:'This model does not support the requested 9:16 size. Choose another model; the aspect ratio will stay 9:16.',error_DURATION_UNSUPPORTED:'The selected model does not support this length. Choose another length or model.',error_AUDIO_UNAVAILABLE:'This model cannot generate the requested speech or song. Choose an audio-capable model.',
  },
  ko: {
    environmentHelp:'현재 선택된 환경을 표시합니다. 최종 실행 설정은 영상 컴포저에서 확인하세요.',sourceDimensions:'시작 이미지의 크기를 확인하지 못했습니다. 다른 승인 이미지를 선택하세요.',sourceAspect:'시작 이미지가 9:16이 아닙니다. 이미지 컴포저에서 9:16 이미지를 준비한 뒤 캐릭터 스튜디오에서 선택하세요. 자동으로 늘이거나 자르지 않습니다.',
    error_RECIPE_UNAVAILABLE:'사용 가능한 이미지→영상 모델을 선택하세요.',error_IMAGE_MODE_UNSUPPORTED:'시작 이미지를 지원하는 영상 모델을 선택하세요.',error_AUDIO_MODEL_REQUIRED:'필요한 소리 구성요소가 준비된 영상 모델을 선택하세요.',error_INPUT_INVALID:'장면 내용과 영상 설정을 확인하세요.',error_SOURCE_REQUIRED:'캐릭터 참조 이미지를 선택하세요.',
    title:'AI 인플루언서',description:'만든 캐릭터가 주인공이 되는 짧은 영상.',untitled:'새 숏폼 영상',name:'영상 이름',namePlaceholder:'이번 영상의 이름을 지어주세요',
    cast:'출연할 캐릭터',castHelp:'캐릭터 스튜디오에서 기준 얼굴을 정한 캐릭터가 표시됩니다.',studio:'캐릭터 스튜디오',refresh:'캐릭터 새로고침',empty:'첫 주인공을 골라보세요',emptyHelp:'캐릭터 스튜디오에서 캐릭터를 만들고 기준 얼굴을 정하세요. 다시 가져올 필요 없이 이곳에서 선택할 수 있습니다.',
    scene:'어떤 모습을 담을까요?',sceneHelp:'하고 싶은 활동을 고르고 장면과 이야기를 더해보세요.',preset_talkWalk:'걸으며 이야기',preset_pianoSong:'피아노와 노래',preset_dance:'댄스',preset_challenge:'챌린지',
    location:'장소와 분위기',locationPlaceholder:'햇살 좋은 도심 거리, 자연스러운 낮의 분위기…',action:'행동과 연출',actionPlaceholder:'동작, 표정, 카메라 구도 등을 구체적으로 적어주세요…',dialogue:'대사 또는 노랫말',dialoguePlaceholder:'캐릭터가 말하거나 노래할 내용을 적어주세요…',audioHelp:'말과 노래는 소리를 지원하는 모델이 필요합니다. 실제 발화와 립싱크는 결과에서 확인하세요.',
    reference:'시작 이미지',referenceHelp:'고른 이미지를 영상의 첫 프레임으로 사용합니다. 승인한 시점만 선택할 수 있습니다.',role_front:'정면',role_left:'왼쪽 사선',role_right:'오른쪽 사선',role_fullbody:'전신',
    preview:'캐릭터 참조',previewHelp:'참조 이미지 미리보기 · 아직 생성된 영상이 아닙니다',portrait:'세로 숏폼',format:'9:16 · 576 × 1024',duration:'희망 길이',seconds:'{count}초',
    production:'영상 제작 설정',environment:'실행 환경',model:'영상 모델',noEnvironment:'실행 환경이 없습니다',noModel:'이미지로 영상을 만드는 모델이 없습니다',unavailable:'사용 불가',
    continue:'영상 컴포저에서 만들기',continueHelp:'캐릭터 이미지와 장면 프롬프트, 9:16 설정으로 새 영상 작업을 엽니다. 생성은 영상 컴포저에서 실행합니다.',
    prompt:'장면 프롬프트',copy:'프롬프트 복사',copied:'장면 프롬프트를 복사했습니다',reset:'장면 초기화',saved:'이 브라우저에 초안 저장됨',readOnly:'화면 미리보기 · 영상 작업 전달은 비활성화되어 있습니다',loading:'사용 가능한 모델을 읽는 중…',busy:'영상 작업을 준비하는 중…',
    storageError:'초안을 저장하지 못했습니다.',conflict:'다른 탭에서 이 초안을 수정했습니다. 새로고침한 뒤 이어가세요.',characterError:'캐릭터 목록을 읽지 못했습니다.',missingCharacter:'기준 얼굴을 정한 캐릭터를 선택하세요.',missingReference:'승인된 참조 이미지를 선택하세요.',sourceError:'캐릭터 이미지를 준비하지 못했습니다.',handoffDeclined:'영상 컴포저가 작업을 받지 못했습니다. 진행 중인 작업을 확인한 뒤 이어가세요.',
    error_MODEL_UNAVAILABLE:'사용 가능한 이미지→영상 모델을 선택하세요.',error_PORTRAIT_UNSUPPORTED:'이 모델은 지정한 9:16 크기를 지원하지 않습니다. 다른 모델을 선택하세요. 영상 비율은 9:16으로 유지됩니다.',error_DURATION_UNSUPPORTED:'선택한 모델이 이 길이를 지원하지 않습니다. 길이나 모델을 바꿔주세요.',error_AUDIO_UNAVAILABLE:'이 모델은 요청한 말이나 노래를 생성할 수 없습니다. 소리를 지원하는 모델을 선택하세요.',
  },
});
