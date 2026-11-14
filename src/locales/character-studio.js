import { registerMessages } from '../i18n.js';

const en={selectView:'Select {view}',emptyViewHelp:'Create this view from the representative image, or choose an image from Assets.',originalGenerationSettings:'Original generation settings',reviewEdit:'Edit image',reviewSettings:'View settings',loraWeight:'Strength',loraAdvanced:'Separate model and text weights',loraMixedWeights:'Model and text weights differ.',storageConflict:'This collection changed in another tab. Export your current draft, then reload before continuing.',viewZoom:'View zoom',zoomFor:'View zoom for {view}',zoomHelp:'Adjust each view and scroll to compare faces. Original and saved images stay unchanged.',inspectTitle:'Compare with the reference face',inspectView:'Inspect {view}',addCandidate:'Use as a face candidate',chooseImageHelp:'Add an existing image to your candidates, then choose your reference face.',
  previewReadOnly:'Screen preview · generation stays with the existing app',title:'Character Studio',description:'Shape a character. Choose the face you want to keep.',untitled:'New character',name:'Character name',namePlaceholder:'Give your character a name',
  startTitle:'Who will you create next?',startHelp:'Start a new character, or pick up where you left off.',createCharacter:'Create a character',createCharacterHelp:'Choose an appearance or start with an image from Assets.',openCharacter:'Open {name}',
  appearanceTitle:'Make it your own',appearanceGroups:'Appearance groups',localLabel:'Browser saved',identitySelected:'Reference face selected',identityHelp:'This image is the identity anchor. Keep its references together.',newVersion:'Edit as a new version',version:'new version',
  generationSettings:'Model & generation',model:'Image model',environment:'Execution environment',noEnvironment:'No environment available',formatHelp:'Portraits are generated at 576 × 1024 · 9:16. Choices guide the result; compare the generated face before selecting it.',
  refresh:'Refresh connection',prompt:'View generation prompt',copyPrompt:'Copy prompt',copied:'Prompt copied',candidateHelp:'Generate a candidate, then choose the face that feels right.',lockedHelp:'Create a new version to change appearance while keeping this character.',
  generate:'Generate a face candidate',loading:'Connecting…',fromAssets:'Choose an existing image',assetError:'This image could not be opened.',candidateImage:'Character face candidate',candidate:'Face candidate',candidateList:'Face candidates',candidateNumber:'Candidate {number}',
  emptyTitle:'Your character starts with a face',emptyHelp:'Choose an appearance on the left, then generate your first candidate. You can also begin with an image from Assets.',
  canonical:'Reference',canonicalSelected:'Reference face selected',confirmFace:'Use this face',openAsset:'Open in Assets',candidates:'Candidates',references:'Reference set',faceCandidates:'Find your character',referenceSet:'Keep the same character',view:'Character preview',
  workbenchTitle:'Character workspace',referencePortrait:'Representative image',referenceNeedsFace:'Choose the representative image on the left before creating reference views. Review each result for character consistency.',candidateReviewHelp:'Viewing another candidate. New reference views still use the chosen representative until you explicitly change it.',referenceGuide:'Reference guide',
  referenceTitle:'One face, more viewpoints',referenceHelp:'Create each view from the selected face. Approve only images that still look like the same person.',role_front:'Front',role_left:'Left three-quarter',role_right:'Right three-quarter',role_fullbody:'Full body',
  approved:'Approved',needsReview:'Review needed',notCreated:'Not created',canonicalHelp:'The selected original is your face reference.',approve:'Same character',regenerate:'Try again',createView:'Create view',
  referenceUnavailable:'Reference creation needs FLUX.3 reference editing in the selected environment. Existing images stay available.',reviewHelp:'Check the face, hair and body before approving. A generated view is not automatically accepted.',
  startVideo:'Start video from this face',exportCharacter:'Export character',importCharacter:'Import character',library:'My characters',close:'Close',draft:'Draft',
  storageHelp:'Character settings and image links are saved in this browser. Export a JSON backup to move them to another browser. Images remain in Assets.',
  localSaved:'Saved in this browser · Export to keep a backup',saveError:'Could not save in this browser.',job_pending:'Preparing request…',job_running:'Creating image…',job_saving:'Saving image to Assets…',job_uncertain:'Check the existing request before continuing.',
  checkRequest:'Check request',generationCanceled:'Generation was canceled.',requestPaused:'The view was closed before submission. Your existing images are preserved.',generationFailed:'Generation failed. Your existing images are preserved.',outputPending:'The finished image is not ready to save. Check this request again.',unavailable:'Unavailable',limit:'This browser can hold up to 64 characters. Export a backup before starting another collection.',importTooLarge:'Choose a character JSON file smaller than 4 MiB.',imported:'imported',
  'model_z-image-turbo':'Z-Image Turbo','model_moss-image-sft':'MOSS-Image SFT','model_krea2-turbo':'Krea2 Turbo','model_flux3-image-klein':'FLUX.3 Image Klein',
  'group.identity':'Identity','group.body':'Body & skin','group.face':'Face','group.hair':'Hair','group.presentation':'Style',
};
const ko={selectView:'{view} 선택',emptyViewHelp:'대표 이미지를 참조해 생성하거나 자산에서 이미지를 선택하세요.',originalGenerationSettings:'원래 생성 설정',reviewEdit:'이미지 편집',reviewSettings:'생성 설정',loraWeight:'강도',loraAdvanced:'모델·텍스트 강도 개별 설정',loraMixedWeights:'모델·텍스트 강도가 달라요.',storageConflict:'다른 창에서 캐릭터가 변경됐어요. 현재 초안을 내보낸 뒤 새로고침해 주세요.',viewZoom:'보기 배율',zoomFor:'{view} 보기 배율',zoomHelp:'배율을 맞추고 이미지를 스크롤해 얼굴을 비교하세요. 원본과 저장 이미지는 바뀌지 않습니다.',inspectTitle:'기준 얼굴과 크게 비교',inspectView:'{view} 크게 보기',addCandidate:'얼굴 후보로 불러오기',chooseImageHelp:'기존 이미지를 후보에 추가하고 기준 얼굴을 선택하세요.',
  previewReadOnly:'화면 미리보기 · 생성 실행은 기존 앱에서 연결합니다',title:'캐릭터 스튜디오',description:'외형을 고르고, 계속 함께할 얼굴을 찾아보세요.',untitled:'새 캐릭터',name:'캐릭터 이름',namePlaceholder:'캐릭터에게 이름을 지어주세요',
  startTitle:'어떤 캐릭터를 만들까요?',startHelp:'새 캐릭터를 만들거나, 저장한 캐릭터를 이어서 작업하세요.',createCharacter:'새 캐릭터 만들기',createCharacterHelp:'외형을 고르거나 자산의 이미지에서 시작하세요.',openCharacter:'{name} 열기',
  appearanceTitle:'나만의 캐릭터 만들기',appearanceGroups:'외형 항목',localLabel:'브라우저 저장',identitySelected:'기준 얼굴을 선택했어요',identityHelp:'선택한 원본이 이 캐릭터의 기준입니다. 참조 이미지를 함께 보관하세요.',newVersion:'새 버전으로 외형 수정',version:'새 버전',
  generationSettings:'모델과 생성 설정',model:'이미지 모델',environment:'실행 환경',noEnvironment:'사용할 실행 환경이 없어요',formatHelp:'정면 후보는 576 × 1024 · 9:16으로 생성합니다. 선택한 외형과 실제 결과를 비교한 뒤 얼굴을 확정하세요.',
  refresh:'연결 새로고침',prompt:'생성 프롬프트 보기',copyPrompt:'프롬프트 복사',copied:'프롬프트를 복사했어요',candidateHelp:'후보를 생성하고, 마음에 드는 얼굴을 선택하세요.',lockedHelp:'외형을 바꾸려면 새 버전을 만들어 기존 캐릭터를 보존하세요.',
  generate:'대표 이미지 후보 생성',loading:'연결 확인 중…',fromAssets:'기존 이미지에서 선택',assetError:'이미지를 열지 못했어요.',candidateImage:'캐릭터 얼굴 후보',candidate:'얼굴 후보',candidateList:'얼굴 후보 목록',candidateNumber:'후보 {number}',
  emptyTitle:'하나의 얼굴에서 시작해요',emptyHelp:'왼쪽에서 외형을 고르고 첫 후보를 만들어보세요. 자산에 있는 이미지로 시작할 수도 있어요.',
  canonical:'기준 얼굴',canonicalSelected:'기준 얼굴로 선택됨',confirmFace:'이 얼굴로 결정',openAsset:'자산에서 보기',candidates:'얼굴 후보',references:'참조 세트',faceCandidates:'원하는 얼굴 찾기',referenceSet:'같은 캐릭터 이어가기',view:'캐릭터 미리보기',
  workbenchTitle:'캐릭터 작업 화면',referencePortrait:'대표 기준 이미지',referenceNeedsFace:'왼쪽에서 대표 기준 이미지를 선택한 뒤 참조를 만드세요. 각 결과의 캐릭터 일관성을 확인하세요.',candidateReviewHelp:'다른 후보를 보고 있어요. 직접 대표로 선택하기 전까지 새 참조의 기준 이미지는 바뀌지 않습니다.',referenceGuide:'참조 이미지 안내',
  referenceTitle:'하나의 얼굴, 여러 시점',referenceHelp:'확정한 얼굴에서 각 시점을 만듭니다. 같은 사람으로 보이는 이미지만 승인하세요.',role_front:'정면',role_left:'왼쪽 사선',role_right:'오른쪽 사선',role_fullbody:'전신',
  approved:'승인됨',needsReview:'확인 필요',notCreated:'생성 전',canonicalHelp:'선택한 정면 원본을 기준으로 사용합니다.',approve:'같은 캐릭터로 승인',regenerate:'다시 만들기',createView:'이 시점 생성',
  referenceUnavailable:'선택한 환경에 FLUX.3 참조 편집 기능이 있어야 시점을 생성할 수 있어요. 기존 이미지는 계속 확인할 수 있습니다.',reviewHelp:'얼굴·머리·체형을 비교하고 승인하세요. 생성된 이미지는 자동으로 승인되지 않습니다.',
  startVideo:'이 기준 이미지로 영상 시작',exportCharacter:'캐릭터 내보내기',importCharacter:'캐릭터 가져오기',library:'내 캐릭터',close:'닫기',draft:'작성 중',
  storageHelp:'외형 설정과 이미지 연결은 이 브라우저에 저장됩니다. 다른 브라우저로 옮기려면 JSON으로 내보내세요. 이미지는 자산에 보관됩니다.',
  localSaved:'이 브라우저에 저장됨 · 내보내기로 백업하세요',saveError:'이 브라우저에 저장하지 못했어요.',job_pending:'요청 준비 중…',job_running:'이미지 생성 중…',job_saving:'이미지를 자산에 저장 중…',job_uncertain:'계속하기 전에 기존 요청을 확인하세요.',
  checkRequest:'실행 요청 확인',generationCanceled:'생성이 취소됐어요.',requestPaused:'제출 전에 화면을 닫았어요. 기존 이미지는 그대로 보관됩니다.',generationFailed:'생성하지 못했어요. 기존 이미지는 그대로 보관됩니다.',outputPending:'완료된 이미지의 저장 준비를 확인하고 있어요. 같은 요청을 다시 확인해 주세요.',unavailable:'사용 불가',limit:'이 브라우저에는 캐릭터를 최대 64개 보관할 수 있어요. 새 모음을 시작하기 전에 백업을 내보내세요.',importTooLarge:'4 MiB보다 작은 캐릭터 JSON 파일을 선택하세요.',imported:'가져온 사본',
  'model_z-image-turbo':'Z-Image Turbo','model_moss-image-sft':'MOSS-Image SFT','model_krea2-turbo':'Krea2 Turbo','model_flux3-image-klein':'FLUX.3 Image Klein',
  'group.identity':'기본 정보','group.body':'체형·피부','group.face':'얼굴','group.hair':'머리','group.presentation':'스타일',
};
const fields={gender:['Gender presentation','성별 표현'],age:['Age','나이'],heritage:['Appearance background','외모 배경'],height:['Approximate height','대략적인 키'],bodyType:['Build','체형'],skinTone:['Skin tone','피부톤'],faceShape:['Face shape','얼굴형'],eyes:['Eye shape','눈매'],hairStyle:['Hair style','머리 모양'],hairColor:['Hair color','머리 색'],outfit:['Reference outfit','기본 의상'],style:['Visual style','표현 방식']};
const choices={
  eyeColor:{brown:['Brown','갈색'],darkBrown:['Dark brown','짙은 갈색'],black:['Near black','검정에 가까운 색'],blue:['Blue','파란색'],green:['Green','초록색'],hazel:['Hazel','헤이즐']},
  brows:{straight:['Straight','일자 눈썹'],soft:['Soft','부드러운 눈썹'],arched:['Arched','아치형 눈썹'],thick:['Thick','짙은 눈썹']},
  nose:{balanced:['Balanced','균형 잡힌 코'],straight:['Straight','곧은 코'],rounded:['Rounded','둥근 코끝'],defined:['Defined','뚜렷한 코']},
  lips:{natural:['Natural','자연스러운 입술'],thin:['Thin','얇은 입술'],full:['Full','도톰한 입술']},
  facialHair:{cleanShaven:['Clean-shaven','수염 없음'],stubble:['Stubble','짧게 자란 수염'],shortBeard:['Short beard','짧은 턱수염']},
  skinDetails:{natural:['Natural texture','자연스러운 피부'],freckles:['Freckles','주근깨'],beautyMark:['Beauty mark','작은 점'],lightScars:['Faint scars','옅은 흉터']},
  gender:{male:['Man','남성'],female:['Woman','여성'],nonbinary:['Androgynous','중성적인 인상']},
  heritage:{korean:['Korean','한국계'],eastAsian:['East Asian','동아시아계'],southAsian:['South Asian','남아시아계'],black:['Black','흑인계'],white:['White','백인계'],latino:['Latino','라틴계'],middleEastern:['Middle Eastern','중동계'],mixed:['Mixed heritage','혼합된 배경']},
  bodyType:{slim:['Slim','슬림'],average:['Average','보통'],athletic:['Athletic','운동선수형'],muscular:['Muscular','근육형'],curvy:['Curvy','곡선형'],stocky:['Stocky','다부진 체형']},
  skinTone:{fair:['Fair','밝은 톤'],light:['Light','밝은 중간 톤'],medium:['Medium','중간 톤'],tan:['Tan','햇볕에 그을린 톤'],brown:['Brown','갈색 톤'],deep:['Deep','깊은 톤']},
  faceShape:{oval:['Oval','타원형'],round:['Round','둥근형'],angular:['Angular','각진형'],heart:['Heart','하트형'],long:['Long','긴 얼굴형']},
  eyes:{almond:['Almond','아몬드형'],round:['Round','둥근 눈매'],monolid:['Monolid','무쌍 눈매'],hooded:['Hooded','덮인 눈꺼풀']},
  hairStyle:{shortTextured:['Textured short','자연스러운 짧은 머리'],shortNeat:['Neat short','단정한 짧은 머리'],buzz:['Buzz cut','버즈컷'],medium:['Medium length','중간 길이'],bob:['Bob','단발'],longStraight:['Long straight','긴 생머리'],longWavy:['Long wavy','긴 웨이브'],curly:['Curly','곱슬머리'],bald:['Bald','삭발·머리 없음']},
  hairColor:{black:['Black','검정'],darkBrown:['Dark brown','짙은 갈색'],brown:['Brown','갈색'],blonde:['Blonde','금발'],red:['Red','붉은색'],gray:['Gray','회색'],silver:['Silver','은색']},
  outfit:{swimwear:['Swimwear (speedo)','수영복(스피도)'],tankShorts:['Tank top & shorts','나시·반바지'],charcoalSports:['Charcoal sportswear','차콜 운동복'],whiteCasual:['White shirt','흰 셔츠'],blackCasual:['Black casual','검정 캐주얼'],smartCasual:['Smart casual','스마트 캐주얼'],streetwear:['Streetwear','스트리트웨어']},
  style:{photoreal:['Photoreal','실사'],cinematic:['Cinematic','시네마틱'],illustration:['Illustration','일러스트'],anime:['Anime','애니메이션'],threeD:['3D render','3D 렌더']},
};
for(const [key,pair] of Object.entries(fields)){en['appearance.'+key]=pair[0];ko['appearance.'+key]=pair[1];}
for(const [key,pair] of Object.entries({eyeColor:['Eye color','눈동자 색'],brows:['Eyebrows','눈썹'],nose:['Nose','코'],lips:['Lips','입술'],facialHair:['Facial hair','수염'],skinDetails:['Skin details','피부 특징']})){en['appearance.'+key]=pair[0];ko['appearance.'+key]=pair[1];}
for(const [field,entries] of Object.entries(choices))for(const [value,pair] of Object.entries(entries)){en[`option.${field}.${value}`]=pair[0];ko[`option.${field}.${value}`]=pair[1];}
for(let age=18;age<=80;age+=1){en['option.age.'+age]=age+' years';ko['option.age.'+age]=age+'세';}
for(let height=140;height<=210;height+=1){en['option.height.'+height]=height+' cm';ko['option.height.'+height]=height+' cm';}
en.startInfluencer='Make a video in AI Influencer';
ko.startInfluencer='AI 인플루언서에서 영상 만들기';
Object.assign(en,{
  role_portrait:'Face close-up',role_cover:'Display picture',role_front:'Upper body · front',role_back:'Upper body · back',role_fullbody:'Full body · front',role_fullbodyBack:'Full body · back',role_profileLeft:'Left profile · 90°',role_profileRight:'Right profile · 90°',role_shirtlessFront:'Shirtless · front',role_shirtlessBack:'Shirtless · back',role_swimFront:'Swimwear full body · front',role_swimBack:'Swimwear full body · back',role_bodyFront:'Full-body nude · front',role_bodyBack:'Full-body nude · back',
  referencePackHelp:'Keep the same character in seven core views. Choose existing images or create a view, compare it, then approve it.',baseReferenceCount:'Core views approved: {count} / 7',
  bodyReferencesTitle:'Optional body references · full-body nude front & back',bodyReferencesHelp:'Optional adult-character references for body proportions, muscles and skin details. AI Influencer includes these two images only when you turn on body references.',
  legacyReferencesTitle:'Previously saved three-quarter views',legacyReferencesHelp:'Your existing left and right three-quarter images are preserved here. They are not automatically sent with the new core reference pack.',
  chooseReferenceAsset:'Choose from Assets',replaceImage:'Replace image',useReferenceAsset:'Use for this reference view',chooseReferenceHelp:'Choose an existing image for {view}. Your reference face stays unchanged; review and approve the new image.',unapprove:'Undo approval',
  previousImages:'Previous images ({count})',previousImage:'Previous image {number}',referenceHistoryTitle:'Previous images · {view}',referenceHistoryHelp:'Replacing an image keeps the previous version here. Restoring an image requires approval again.',restoreReference:'Restore this image',historyLimit:'This view has 12 previous images. Export the character to preserve its history before reorganizing this reference set.',
});
Object.assign(ko,{
  role_portrait:'얼굴 정면 클로즈업',role_cover:'대표 이미지',role_front:'상반신 정면',role_back:'상반신 후면',role_fullbody:'전신 정면',role_fullbodyBack:'전신 후면',role_profileLeft:'왼쪽 측면 · 90°',role_profileRight:'오른쪽 측면 · 90°',role_shirtlessFront:'상반신 탈의 정면',role_shirtlessBack:'상반신 탈의 후면',role_swimFront:'수영복 전신 정면',role_swimBack:'수영복 전신 후면',role_bodyFront:'전신 누드 정면',role_bodyBack:'전신 누드 후면',
  referencePackHelp:'같은 캐릭터의 기본 7개 시점을 보관합니다. 기존 이미지를 선택하거나 새로 생성한 뒤 비교하고 승인하세요.',baseReferenceCount:'기본 참조 승인: {count} / 7',
  bodyReferencesTitle:'선택 체형 참조 · 전신 누드 앞·뒤',bodyReferencesHelp:'성인 캐릭터의 체형·근육·피부 특징을 위한 선택 참조입니다. AI 인플루언서에서 체형 참조 포함을 켠 경우에만 이 두 이미지를 함께 전달합니다.',
  legacyReferencesTitle:'기존 사선 참조 보관',legacyReferencesHelp:'이전에 만든 좌우 사선 이미지는 그대로 보관됩니다. 새 기본 참조 세트에 자동으로 포함되지는 않습니다.',
  chooseReferenceAsset:'자산에서 선택',replaceImage:'이미지 교체',useReferenceAsset:'이 시점의 참조로 사용',chooseReferenceHelp:'{view}에 사용할 기존 이미지를 선택하세요. 기준 얼굴은 유지되며 새 이미지는 확인 후 승인해야 합니다.',unapprove:'승인 해제',
  previousImages:'이전 이미지 ({count})',previousImage:'이전 이미지 {number}',referenceHistoryTitle:'{view} · 이전 이미지',referenceHistoryHelp:'교체한 이전 이미지를 보관합니다. 복원한 이미지는 다시 확인하고 승인하세요.',restoreReference:'이 이미지로 복원',historyLimit:'이 시점에 이전 이미지가 12개 있습니다. 캐릭터를 내보내 이력을 보관한 뒤 참조 세트를 정리하세요.',
});
Object.assign(en,{
  generationSettings:'Face candidate · model & generation',model:'Face candidate model',localLabel:'AWIW shared storage',
  prompt:'View & edit candidate prompt',candidateEditablePrompt:'Prompt for face candidates',candidatePromptHelp:'Add style instructions or LoRA trigger words here. Restore the suggested prompt to use the current appearance selections.',
  formatHelp:'These settings create the first face candidates. Reference views use their own FLUX.3 settings on the right.',
  outputResolution:'Image output resolution',width:'Width',height:'Height',customSize:'Custom',resolutionHelp:'512–2048 pixels per side, in steps of 64. This image size is independent of the video output size.',
  referenceEngine:'Reference-view model · FLUX.3',referenceEngineHelp:'The selected face guides a new view. The face candidate model does not control this step.',
  viewSettings:'Prompt & generation settings',referenceOptionalTitle:'Optional body views',referenceDefaultLabel:'Added for every character (this view)',referenceDefaultHelp:'Words added to the end of this view\'s prompt for every character, here and on the Director canvas. A character\'s own edited prompt above is used as it is.',referenceSettingsTitle:'Create reference · {view}',editablePrompt:'Prompt sent for this view',resetViewPrompt:'Restore suggested prompt',promptEditHelp:'Your edited prompt is sent exactly as shown. Keep identity, framing and viewpoint instructions that you want to preserve.',generateViewNow:'Generate this view',
  addLora:'Add LoRA',removeLora:'Remove LoRA',loraModelWeight:'Model',loraClipWeight:'Text encoder',candidateLoraHelp:'Choose LoRAs compatible with the selected face candidate model.',referenceLoraHelp:'Choose FLUX.3-compatible LoRAs. These settings belong only to this reference view.',referenceLoraUnavailable:'This environment does not currently support LoRAs for FLUX.3 reference views.',
  saveCharacter:'Save character',transientDraft:'Start editing to save automatically',sharedLoading:'Reading characters from AWIW…',sharedSaving:'Saving to AWIW…',sharedSaved:'Saved in AWIW · shared across browsers',sharedSaveError:'The character could not be saved in AWIW.',saveError:'AWIW save failed.',retrySharedSave:'Preserve both versions & retry',cacheWarning:'Browser recovery cache unavailable',
  storageHelp:'Characters are saved automatically in this AWIW app and appear in other browsers connected to the same app. Export keeps a separate backup.',limit:'AWIW can keep up to 64 characters in this collection. Export a backup before reorganizing.',
});
Object.assign(ko,{
  generationSettings:'대표 얼굴 후보 · 모델과 생성 설정',model:'대표 얼굴 후보 모델',localLabel:'AWIW 공통 저장',
  prompt:'후보 생성 프롬프트 확인·수정',candidateEditablePrompt:'얼굴 후보 생성에 사용할 프롬프트',candidatePromptHelp:'원하는 스타일이나 LoRA 트리거 단어를 직접 넣을 수 있습니다. 추천 프롬프트로 되돌리면 현재 외형 항목을 사용합니다.',
  formatHelp:'이 설정은 첫 얼굴 후보 생성에 사용합니다. 참조 뷰는 오른쪽의 별도 FLUX.3 설정으로 생성합니다.',
  outputResolution:'이미지 출력 해상도',width:'가로',height:'세로',customSize:'직접 입력',resolutionHelp:'각 변 512~2048픽셀, 64단위로 지정합니다. 영상 출력 크기와 별개인 이미지 해상도입니다.',
  referenceEngine:'참조 뷰 생성 모델 · FLUX.3',referenceEngineHelp:'선택한 기준 얼굴을 참조해 새 시점을 만듭니다. 얼굴 후보에서 선택한 모델과 별도 단계입니다.',
  viewSettings:'프롬프트·생성 설정',referenceOptionalTitle:'선택 레퍼런스 (몸)',referenceDefaultLabel:'모든 캐릭터에 덧붙일 문구 (이 레퍼런스)',referenceDefaultHelp:'이 레퍼런스를 만들 때 모든 캐릭터의 프롬프트 끝에 붙는 문구입니다. 캐릭터 메뉴와 디렉터 캔버스 모두에 쓰입니다. 위에서 캐릭터별로 직접 고친 프롬프트는 그대로 쓰입니다.',referenceSettingsTitle:'참조 뷰 만들기 · {view}',editablePrompt:'이 시점 생성에 사용할 프롬프트',resetViewPrompt:'추천 프롬프트로 되돌리기',promptEditHelp:'화면에서 수정한 프롬프트를 그대로 사용합니다. 유지할 얼굴·구도·시점 지시는 남겨두세요.',generateViewNow:'이 설정으로 시점 생성',
  addLora:'LoRA 추가',removeLora:'LoRA 제거',loraModelWeight:'모델 강도',loraClipWeight:'텍스트 인코더 강도',candidateLoraHelp:'선택한 얼굴 후보 모델에 맞는 LoRA를 선택하세요.',referenceLoraHelp:'FLUX.3에 맞는 LoRA를 선택하세요. 이 참조 뷰에만 적용되는 설정입니다.',referenceLoraUnavailable:'현재 환경에서 FLUX.3 참조 뷰의 LoRA 적용을 지원하지 않습니다.',
  saveCharacter:'캐릭터 저장',transientDraft:'편집을 시작하면 자동 저장됩니다',sharedLoading:'AWIW에서 캐릭터를 읽는 중…',sharedSaving:'AWIW에 저장 중…',sharedSaved:'AWIW에 저장됨 · 다른 브라우저에서도 사용 가능',sharedSaveError:'캐릭터를 AWIW에 저장하지 못했어요.',saveError:'AWIW에 저장하지 못했어요.',retrySharedSave:'양쪽 버전을 보존하고 다시 저장',cacheWarning:'브라우저 복구 캐시 사용 불가',
  storageHelp:'캐릭터는 이 AWIW 앱에 자동저장됩니다. 같은 앱에 연결한 다른 브라우저에서도 볼 수 있습니다. 내보내기는 별도 백업입니다.',limit:'이 AWIW 모음에는 캐릭터를 최대 64개 보관할 수 있습니다. 정리 전에는 백업을 내보내세요.',
});
Object.assign(en,{
  noOpenCharacter:'No character is open',closedCharacterHelp:'Create a new character or open a saved one. Closing a tab keeps the character in saved works.',closeDeleteHelp:'Closing a tab keeps its saved work. Deleting a work removes it from this list; images remain in Assets.',savedCharacterSummary:'{candidates} face candidates · {references} approved references',
});
Object.assign(ko,{
  noOpenCharacter:'열린 캐릭터가 없어요',closedCharacterHelp:'새 캐릭터를 만들거나 저장한 작업을 여세요. 탭을 닫아도 저장한 캐릭터는 남아 있어요.',closeDeleteHelp:'탭 닫기는 저장 기록을 유지합니다. 작업을 삭제하면 이 목록에서 제외되며 이미지는 자산에 남아 있어요.',savedCharacterSummary:'얼굴 후보 {candidates}개 · 승인한 참조 {references}개',
});
Object.assign(en,{viewLarger:'View larger',closePreview:'Close preview',previewError:'The image could not be loaded. The original record is preserved.'});
Object.assign(ko,{viewLarger:'크게 보기',closePreview:'미리보기 닫기',previewError:'이미지를 불러오지 못했어요. 원본 기록은 그대로 보존됩니다.'});
Object.assign(en,{generationPanel:'Generation settings',promptHelp:'About this prompt',imageModel:'Image model',modelSettings:'Model settings',setupNeeded:'Setup needed',resolution:'Resolution',candidatePromptLabel:'Prompt',done:'Done'});
Object.assign(ko,{generationPanel:'생성 설정',promptHelp:'프롬프트 안내',imageModel:'이미지 모델',modelSettings:'모델 설정',setupNeeded:'준비 필요',resolution:'해상도',candidatePromptLabel:'프롬프트',done:'완료'});
Object.assign(en,{referenceNeedsFace:'Choose a representative image in Candidates before creating reference views. Review each result for character consistency.'});
Object.assign(ko,{referenceNeedsFace:'얼굴 후보에서 대표 기준 이미지를 선택한 뒤 참조를 만드세요. 각 결과의 캐릭터 일관성을 확인하세요.'});
Object.assign(en,{openCharacterAssets:'Open Character assets',candidateArchive:'Other candidates · {count}'});
Object.assign(ko,{openCharacterAssets:'캐릭터 자산에서 보기',candidateArchive:'다른 후보 이력 · {count}개'});
Object.assign(en,{reviewReference:'Review reference',reviewReferenceHelp:'Choose a generated view to compare it with the representative image. Approve only the same character.',productionSteps:'Character production steps',stepAppearance:'Appearance',stepIdentity:'Reference face',stepReferences:'Reference views',stepReview:'Review',stepVideo:'Use in video'});
Object.assign(ko,{reviewReference:'참조 확인',reviewReferenceHelp:'생성된 시점을 선택해 대표 이미지와 비교하세요. 같은 캐릭터로 보이는 이미지만 승인하세요.',productionSteps:'캐릭터 제작 단계',stepAppearance:'외형 설정',stepIdentity:'기준 얼굴 확정',stepReferences:'시점 생성',stepReview:'비교 · 승인',stepVideo:'영상에 사용'});
Object.assign(en,{
  tryCurrent:'In use',tryLooking:'Try #{number} · looking',useTry:'Use this one (approves it)',useTryHelp:'The one in use now goes back to the earlier tries; it can be chosen again any time.',triesTitle:'Tries ({count})',triesNewest:'Newest first',manageView:'This view',displayFace:'Display face',stepFaceChosen:'{model}',stepFaceCount:'{count} faces',stepRefsCount:'{count} / 7 approved',stepBodyCount:'body {count}',stepReviewWaiting:'{count} to check',stepReviewDone:'All approved',appearanceLocked:'Locked: the look the face was made from',faceWay:'Faces from',faceWayOne:'One model, 3 faces (quick)',faceWayMany:'Several models, 1 face each (minutes)',faceWayNone:'Turn on at least one model that is ready.',faceRunning:'Making faces… {done} / {total}',faceStop:'Stop after this one',generateFaces:'Make {count} faces',lookPrev:'Previous face',lookNext:'Next face',lookChooseNote:'Choosing makes this the character\'s face and body; the reference views are made from it.',lookChosenNote:'The face of this character.',lookLarger:'See it large',autoReferences:'Make the views not approved yet',autoReferencesHelp:'Each view up to three times; a try whose face is alike enough is approved. Views left unsure wait for you to choose.',autoRunning:'Making {view} · try {attempt} ({done} / {total} views done)',autoNothing:'Every view is approved already.',autoReview:'Choose these yourself: {views}',reviewLineupHelp:'One person, one body: all views side by side at one size.',reviewBase:'7 views',reviewWithBody:'With body (9)',reviewOpenHelp:'Click a picture to open that view and change its try.',checksTitle:'Checks',checkFrontal:'Front faces alike enough',checkProfiles:'Profiles alike enough (side views score lower)',checkBacks:'Back views made from the front body',checkBody:'Body views approved: {count}',checkWaiting:'{view} waits for you',optional:'optional',reviewToUse:'Done: use this character',reviewToUseHelp:'Each view can still be changed later.',faceSimilarity:'Face similarity',faceShort:'Face',faceSideShort:'Side view',faceFrontal:'Frontal',faceProfile:'Side view',faceBackLabel:'Back view',
  faceBack:'No visible face',faceBackHelp:'Back views are kept separate and receive no face score.',
  faceRepresentative:'Representative',faceRepresentativeHelp:'This is the representative image used for comparison.',
  faceAgainstRepresentative:'vs. representative',faceScoreHelp:'Cosine similarity, not an identity probability. Compare the images before approving.',
  faceProfileHelp:'The side-view angle affects this score. Compare side views separately from frontal views.',
  faceNoImage:'Add an image to compare',faceNoFace:'No face detected',faceMultiple:'Multiple faces · compare visually',
  faceMissing:'Image unavailable',faceTooLarge:'Image exceeds comparison limit',faceAnchorNoFace:'No face found in representative',
  faceAnchorMultiple:'Multiple faces in representative',faceAnchorMissing:'Representative unavailable',faceFailed:'Comparison unavailable · retry',
  faceNeedsRepresentative:'Choose a representative first',facePreparing:'Preparing…',faceComparing:'Comparing…',facePending:'Not compared yet',
  faceSetup:'Face comparison needs setup',facePrepare:'Prepare comparison',faceRefresh:'Refresh face comparison',
  faceNotCurrent:'No current comparison',faceNotCurrentHelp:'Scores are available for current reference views and the retained face candidates. This historical image has no current score.',
  faceBasePython:'Prepare the local ComfyUI environment first',
});
Object.assign(ko,{
  tryCurrent:'현재',tryLooking:'시도 #{number} · 보고 있음',useTry:'이걸로 바꾸기 (승인까지)',useTryHelp:'지금 쓰는 사진은 이전 시도로 돌아가고, 언제든 다시 고를 수 있어요.',triesTitle:'시도 {count}장',triesNewest:'최신 순',manageView:'이 시점 다루기',displayFace:'대표 얼굴',stepFaceChosen:'{model}로 고름',stepFaceCount:'후보 {count}장',stepRefsCount:'{count} / 7 승인',stepBodyCount:'몸 {count}',stepReviewWaiting:'{count}장 확인 필요',stepReviewDone:'모두 승인',appearanceLocked:'잠김 · 얼굴을 만들 때 쓴 값',faceWay:'후보 만드는 방법',faceWayOne:'한 모델로 3장 (빠름)',faceWayMany:'여러 모델로 1장씩 (몇 분)',faceWayNone:'준비된 모델을 하나 이상 켜 주세요.',faceRunning:'얼굴 후보 만드는 중… {done} / {total}',faceStop:'이것까지만 만들기',generateFaces:'얼굴 후보 {count}장 만들기',lookPrev:'이전 얼굴',lookNext:'다음 얼굴',lookChooseNote:'고르면 이 얼굴과 몸으로 캐릭터가 정해지고, 레퍼런스는 이 얼굴로 만들어져요.',lookChosenNote:'이 캐릭터의 얼굴이에요.',lookLarger:'크게 보기',autoReferences:'빈 시점 자동으로 만들기',autoReferencesHelp:'시점마다 최대 3번 만들어서 얼굴 점수가 기준을 넘으면 승인해요. 애매한 시점은 직접 고르도록 남겨요.',autoRunning:'{view} 만드는 중 · 시도 {attempt} ({done} / {total} 시점 끝)',autoNothing:'모든 시점이 이미 승인돼 있어요.',autoReview:'직접 골라 주세요: {views}',reviewLineupHelp:'같은 사람인지, 몸이 이어지는지 같은 크기로 나란히 봐요.',reviewBase:'기본 7장',reviewWithBody:'몸 포함 9장',reviewOpenHelp:'사진을 누르면 그 시점으로 가서 시도를 바꿀 수 있어요.',checksTitle:'점검 결과',checkFrontal:'정면 얼굴이 기준 이상',checkProfiles:'측면 얼굴이 기준 이상 (측면은 점수가 낮게 나와요)',checkBacks:'후면은 정면 몸에서 이어 만듦',checkBody:'몸 레퍼런스 승인 {count}장',checkWaiting:'{view} 확인 필요',optional:'선택',reviewToUse:'확정하고 영상에 쓰기로',reviewToUseHelp:'확정해도 나중에 시점별로 다시 바꿀 수 있어요.',faceSimilarity:'얼굴 유사도',faceShort:'얼굴',faceSideShort:'옆얼굴',faceFrontal:'정면',faceProfile:'옆얼굴',faceBackLabel:'뒷모습',
  faceBack:'얼굴 비교 제외',faceBackHelp:'얼굴이 보이지 않는 뒷모습에는 점수를 매기지 않습니다.',
  faceRepresentative:'대표 이미지',faceRepresentativeHelp:'얼굴 비교의 기준으로 사용하는 대표 이미지입니다.',
  faceAgainstRepresentative:'대표 이미지 기준',faceScoreHelp:'동일인 확률이 아닌 특징 유사도입니다. 이미지를 비교한 뒤 직접 승인하세요.',
  faceProfileHelp:'옆얼굴은 각도 때문에 점수가 낮아질 수 있어 정면과 구분해서 비교하세요.',
  faceNoImage:'이미지를 넣으면 비교할 수 있어요',faceNoFace:'얼굴 미검출',faceMultiple:'여러 얼굴 · 직접 비교 필요',
  faceMissing:'이미지를 불러올 수 없어요',faceTooLarge:'비교 가능한 이미지 크기를 초과했어요',faceAnchorNoFace:'대표 이미지에서 얼굴 미검출',
  faceAnchorMultiple:'대표 이미지에 여러 얼굴이 있어요',faceAnchorMissing:'대표 이미지를 불러올 수 없어요',faceFailed:'비교하지 못했어요 · 다시 확인',
  faceNeedsRepresentative:'대표 이미지를 먼저 선택하세요',facePreparing:'준비 중…',faceComparing:'비교 중…',facePending:'비교 전',
  faceSetup:'얼굴 비교 준비 필요',facePrepare:'얼굴 비교 준비',faceRefresh:'얼굴 유사도 새로 확인',
  faceNotCurrent:'현재 비교 대상이 아니에요',faceNotCurrentHelp:'현재 참조와 남아 있는 얼굴 후보의 점수를 보여줍니다. 이 과거 이미지에는 현재 점수가 없습니다.',
  faceBasePython:'로컬 ComfyUI 실행 환경을 먼저 준비하세요',
});
registerMessages('characterStudio',{en,ko});
