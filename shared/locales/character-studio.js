import { registerMessages } from '../i18n.js';
const en={reviewSettings:'View settings',loraWeight:'Strength',loraAdvanced:'Separate model and text weights',addCandidate:'Use as a face candidate',chooseImageHelp:'Add an existing image to your candidates, then choose your reference face.',
  title:'Character Studio',description:'Shape a character. Choose the face you want to keep.',untitled:'New character',name:'Character name',
  startTitle:'Who will you create next?',startHelp:'Start a new character, or pick up where you left off.',createCharacter:'Create a character',
  identitySelected:'Reference face selected',generationSettings:'Model & generation',model:'Image model',environment:'Execution environment',noEnvironment:'No environment available',
  refresh:'Refresh connection',prompt:'View generation prompt',copied:'Prompt copied',candidateHelp:'Generate a candidate, then choose the face that feels right.',generate:'Generate a face candidate',loading:'Connecting…',fromAssets:'Choose an existing image',assetError:'This image could not be opened.',candidate:'Face candidate',candidateNumber:'Candidate {number}',
  canonical:'Reference',openAsset:'Open in Assets',candidates:'Candidates',references:'Reference set',view:'Character preview',
  referenceGuide:'Reference guide',
  role_front:'Front',role_left:'Left three-quarter',role_right:'Right three-quarter',role_fullbody:'Full body',
  approved:'In use',approve:'Use as a reference',regenerate:'Try again',
  referenceUnavailable:'Reference creation needs FLUX.3 reference editing in the selected environment. Existing images stay available.',reviewHelp:'Check the face, hair and body before approving. A generated view is not automatically accepted.',
  importCharacter:'Import character',library:'My characters',close:'Close',draft:'Draft',
  localSaved:'Saved in this browser · Export to keep a backup',saveError:'Could not save in this browser.',job_pending:'Preparing request…',job_running:'Creating image…',job_saving:'Saving image to Assets…',job_uncertain:'Check the existing request before continuing.',
  checkRequest:'Check request',generationCanceled:'Generation was canceled.',requestPaused:'The view was closed before submission. Your existing images are preserved.',generationFailed:'Generation failed. Your existing images are preserved.',outputPending:'The finished image is not ready to save. Check this request again.',unavailable:'Unavailable',limit:'This browser can hold up to 64 characters. Export a backup before starting another collection.',importTooLarge:'Choose a character JSON file smaller than 4 MiB.',imported:'imported',
  'model_z-image-turbo':'Z-Image Turbo','model_moss-image-sft':'MOSS-Image SFT','model_krea2-turbo':'Krea2 Turbo','model_flux3-image-klein':'FLUX.3 Image Klein',
  'group.identity':'Identity','group.body':'Body & skin','group.face':'Face','group.hair':'Hair','group.presentation':'Style'
};
const ko={reviewSettings:'생성 설정',loraWeight:'강도',loraAdvanced:'모델·텍스트 강도 개별 설정',addCandidate:'얼굴 후보로 불러오기',chooseImageHelp:'기존 이미지를 후보에 추가하고 기준 얼굴을 선택하세요.',
  title:'캐릭터 스튜디오',description:'외형을 고르고, 계속 함께할 얼굴을 찾아보세요.',untitled:'새 캐릭터',name:'캐릭터 이름',
  startTitle:'어떤 캐릭터를 만들까요?',startHelp:'새 캐릭터를 만들거나, 저장한 캐릭터를 이어서 작업하세요.',createCharacter:'새 캐릭터 만들기',
  identitySelected:'기준 얼굴을 선택했어요',generationSettings:'모델과 생성 설정',model:'이미지 모델',environment:'실행 환경',noEnvironment:'사용할 실행 환경이 없어요',
  refresh:'연결 새로고침',prompt:'생성 프롬프트 보기',copied:'프롬프트를 복사했어요',candidateHelp:'후보를 생성하고, 마음에 드는 얼굴을 선택하세요.',generate:'대표 이미지 후보 생성',loading:'연결 확인 중…',fromAssets:'기존 이미지에서 선택',assetError:'이미지를 열지 못했어요.',candidate:'얼굴 후보',candidateNumber:'후보 {number}',
  canonical:'기준 얼굴',openAsset:'자산에서 보기',candidates:'얼굴 후보',references:'참조 세트',view:'캐릭터 미리보기',
  referenceGuide:'참조 이미지 안내',
  role_front:'정면',role_left:'왼쪽 사선',role_right:'오른쪽 사선',role_fullbody:'전신',
  approved:'사용 중',approve:'레퍼런스로 사용',regenerate:'다시 만들기',
  referenceUnavailable:'선택한 환경에 FLUX.3 참조 편집 기능이 있어야 시점을 생성할 수 있어요. 기존 이미지는 계속 확인할 수 있습니다.',reviewHelp:'얼굴·머리·체형을 비교하고 승인하세요. 생성된 이미지는 자동으로 승인되지 않습니다.',
  importCharacter:'캐릭터 가져오기',library:'내 캐릭터',close:'닫기',draft:'작성 중',
  localSaved:'이 브라우저에 저장됨 · 내보내기로 백업하세요',saveError:'이 브라우저에 저장하지 못했어요.',job_pending:'요청 준비 중…',job_running:'이미지 생성 중…',job_saving:'이미지를 자산에 저장 중…',job_uncertain:'계속하기 전에 기존 요청을 확인하세요.',
  checkRequest:'실행 요청 확인',generationCanceled:'생성이 취소됐어요.',requestPaused:'제출 전에 화면을 닫았어요. 기존 이미지는 그대로 보관됩니다.',generationFailed:'생성하지 못했어요. 기존 이미지는 그대로 보관됩니다.',outputPending:'완료된 이미지의 저장 준비를 확인하고 있어요. 같은 요청을 다시 확인해 주세요.',unavailable:'사용 불가',limit:'이 브라우저에는 캐릭터를 최대 64개 보관할 수 있어요. 새 모음을 시작하기 전에 백업을 내보내세요.',importTooLarge:'4 MiB보다 작은 캐릭터 JSON 파일을 선택하세요.',imported:'가져온 사본',
  'model_z-image-turbo':'Z-Image Turbo','model_moss-image-sft':'MOSS-Image SFT','model_krea2-turbo':'Krea2 Turbo','model_flux3-image-klein':'FLUX.3 Image Klein',
  'group.identity':'기본 정보','group.body':'체형·피부','group.face':'얼굴','group.hair':'머리','group.presentation':'스타일'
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
  style:{photoreal:['Photoreal','실사'],cinematic:['Cinematic','시네마틱'],illustration:['Illustration','일러스트'],anime:['Anime','애니메이션'],threeD:['3D render','3D 렌더']}
};
for(const [key,pair] of Object.entries(fields)){en['appearance.'+key]=pair[0];ko['appearance.'+key]=pair[1];}
for(const [key,pair] of Object.entries({eyeColor:['Eye color','눈동자 색'],brows:['Eyebrows','눈썹'],nose:['Nose','코'],lips:['Lips','입술'],facialHair:['Facial hair','수염'],skinDetails:['Skin details','피부 특징']})){en['appearance.'+key]=pair[0];ko['appearance.'+key]=pair[1];}
for(const [field,entries] of Object.entries(choices))for(const [value,pair] of Object.entries(entries)){en[`option.${field}.${value}`]=pair[0];ko[`option.${field}.${value}`]=pair[1];}
for(let age=18;age<=80;age+=1){en['option.age.'+age]=age+' years';ko['option.age.'+age]=age+'세';}
for(let height=140;height<=210;height+=1){en['option.height.'+height]=height+' cm';ko['option.height.'+height]=height+' cm';}
Object.assign(en,{
  role_portrait:'Face close-up',role_smile:'Smile',role_talking:'Talking face',role_seated:'Seated',role_hands:'Hands',role_cover:'Display picture',role_front:'Upper body · front',role_back:'Upper body · back',role_fullbody:'Full body · front',role_fullbodyBack:'Full body · back',role_profileLeft:'Left profile · 90°',role_profileRight:'Right profile · 90°',role_shirtlessFront:'Shirtless · front',role_shirtlessBack:'Shirtless · back',role_swimFront:'Swimwear full body · front',role_swimBack:'Swimwear full body · back',role_bodyFront:'Full-body nude · front',role_bodyBack:'Full-body nude · back',
  useReferenceAsset:'Use for this reference view',chooseReferenceHelp:'Choose an existing image for {view}. Your reference face stays unchanged; review and approve the new image.',unapprove:'Stop using',
  previousImages:'Previous images ({count})',historyLimit:'This view has 12 previous images. Export the character to preserve its history before reorganizing this reference set.'
});
Object.assign(ko,{
  role_portrait:'얼굴 정면 클로즈업',role_smile:'웃는 얼굴',role_talking:'말하는 얼굴',role_seated:'앉은 자세',role_hands:'손',role_cover:'대표 이미지',role_front:'상반신 정면',role_back:'상반신 후면',role_fullbody:'전신 정면',role_fullbodyBack:'전신 후면',role_profileLeft:'왼쪽 측면 · 90°',role_profileRight:'오른쪽 측면 · 90°',role_shirtlessFront:'상반신 탈의 정면',role_shirtlessBack:'상반신 탈의 후면',role_swimFront:'수영복 전신 정면',role_swimBack:'수영복 전신 후면',role_bodyFront:'전신 누드 정면',role_bodyBack:'전신 누드 후면',
  useReferenceAsset:'이 시점의 참조로 사용',chooseReferenceHelp:'{view}에 사용할 기존 이미지를 선택하세요. 기준 얼굴은 유지되며 새 이미지는 확인 후 승인해야 합니다.',unapprove:'사용 안 함',
  previousImages:'이전 이미지 ({count})',historyLimit:'이 시점에 이전 이미지가 12개 있습니다. 캐릭터를 내보내 이력을 보관한 뒤 참조 세트를 정리하세요.'
});
Object.assign(en,{
  generationSettings:'Face candidate · model & generation',model:'Face candidate model',
  prompt:'View & edit candidate prompt',
  width:'Width',height:'Height',
  addLora:'Add LoRA',removeLora:'Remove LoRA',loraModelWeight:'Model',loraClipWeight:'Text encoder',referenceLoraUnavailable:'This environment does not currently support LoRAs for FLUX.3 reference views.',
  saveCharacter:'Save character',sharedSaveError:'The character could not be saved in AWIW.',saveError:'AWIW save failed.',cacheWarning:'Browser recovery cache unavailable',
  limit:'AWIW can keep up to 64 characters in this collection. Export a backup before reorganizing.'
});
Object.assign(ko,{
  generationSettings:'대표 얼굴 후보 · 모델과 생성 설정',model:'대표 얼굴 후보 모델',
  prompt:'후보 생성 프롬프트 확인·수정',
  width:'가로',height:'세로',
  addLora:'LoRA 추가',removeLora:'LoRA 제거',loraModelWeight:'모델 강도',loraClipWeight:'텍스트 인코더 강도',referenceLoraUnavailable:'현재 환경에서 FLUX.3 참조 뷰의 LoRA 적용을 지원하지 않습니다.',
  saveCharacter:'캐릭터 저장',sharedSaveError:'캐릭터를 AWIW에 저장하지 못했어요.',saveError:'AWIW에 저장하지 못했어요.',cacheWarning:'브라우저 복구 캐시 사용 불가',
  limit:'이 AWIW 모음에는 캐릭터를 최대 64개 보관할 수 있습니다. 정리 전에는 백업을 내보내세요.'
});
Object.assign(en,{
});
Object.assign(ko,{
});
Object.assign(en,{previewError:'The image could not be loaded. The original record is preserved.'});
Object.assign(ko,{previewError:'이미지를 불러오지 못했어요. 원본 기록은 그대로 보존됩니다.'});
Object.assign(en,{imageModel:'Image model',setupNeeded:'Setup needed',resolution:'Resolution',done:'Done'});
Object.assign(ko,{imageModel:'이미지 모델',setupNeeded:'준비 필요',resolution:'해상도',done:'완료'});
Object.assign(en,{});
Object.assign(ko,{});
Object.assign(en,{openCharacterAssets:'Open Character assets'});
Object.assign(ko,{openCharacterAssets:'캐릭터 자산에서 보기'});
Object.assign(en,{});
Object.assign(ko,{});
Object.assign(en,{
  faceWay:'Faces from',faceWayNone:'Turn on at least one model that is ready.',autoReferences:'Make the views not approved yet',autoRunning:'Making {view} · try {attempt} ({done} / {total} views done)',autoJudging:'AI is checking the {view} tries against the front ({done} / {total} views done)',autoNothing:'Every view is approved already.',autoReview:'Choose these yourself: {views}',reviewWithBody:'With body (9)',optional:'optional',voiceRemoveAsk:'Remove this character\'s own voice? Their videos will no longer take it.',wearTitle:'What they usually wear',wearPlaceholder:'e.g. a white linen shirt, slim black trousers, white sneakers',wearHelp:'A scene that says nothing about clothes dresses them in this. Their reference pictures show swimwear only to keep the body; it does not follow them into scenes.',useCanvas:'Open the Director canvas',usedTitle:'Used in',usedCards:'{count} cards',usedNone:'Not on any canvas yet.',open:'Open',rgAddedPlaceholder:'Words to add to this view for every character (optional)',rgAddedPlaceholderBody:'e.g. how the genitals and body hair look — written by you',rgAddedNudeNote:'The words above describe an unclothed body in general only: they do not describe the genitals or other intimate details. Write what you want shown here, in your own words.',rgLoraNudeNote:'Some base models were not trained on nudity and cannot draw genitals. To make this view with such a model, download a LoRA that can draw them and add it here.',faceSimilarity:'Face similarity',
  faceBack:'No visible face',faceBackHelp:'Back views are kept separate and receive no face score.',
  faceRepresentative:'Representative',faceRepresentativeHelp:'This is the representative image used for comparison.',
  faceScoreHelp:'Cosine similarity, not an identity probability. Compare the images before approving.',
  faceProfileHelp:'The side-view angle affects this score. Compare side views separately from frontal views.',
  faceNoImage:'Add an image to compare',faceNoFace:'No face detected',faceMultiple:'Multiple faces · compare visually',
  faceMissing:'Image unavailable',faceTooLarge:'Image exceeds comparison limit',faceAnchorNoFace:'No face found in representative',
  faceAnchorMultiple:'Multiple faces in representative',faceAnchorMissing:'Representative unavailable',faceFailed:'Comparison unavailable · retry',
  faceNeedsRepresentative:'Choose a representative first',facePreparing:'Preparing…',faceComparing:'Comparing…',facePending:'Not compared yet',
  faceSetup:'Face comparison needs setup',
  faceBasePython:'Prepare the local ComfyUI environment first'
});
Object.assign(ko,{
  faceWay:'후보 만드는 방법',faceWayNone:'준비된 모델을 하나 이상 켜 주세요.',autoReferences:'빈 시점 자동으로 만들기',autoRunning:'{view} 만드는 중 · 시도 {attempt} ({done} / {total} 시점 끝)',autoJudging:'AI가 {view} 시도들을 앞모습과 비교하는 중 ({done} / {total} 시점 끝)',autoNothing:'모든 시점이 이미 승인돼 있어요.',autoReview:'직접 골라 주세요: {views}',reviewWithBody:'몸 포함 9장',optional:'선택',voiceRemoveAsk:'이 캐릭터의 전용 목소리를 지울까요? 앞으로 영상에 자동으로 쓰이지 않아요.',wearTitle:'평소 옷차림',wearPlaceholder:'예: 흰 린넨 셔츠, 검은 슬림 바지, 흰 운동화',wearHelp:'장면에 옷 얘기가 없으면 이 옷을 입혀요. 레퍼런스의 수영복은 몸을 맞추기 위한 것이라 장면에 따라가지 않아요.',useCanvas:'디렉터 캔버스 열기',usedTitle:'쓰이고 있는 곳',usedCards:'카드 {count}장',usedNone:'아직 어느 캔버스에도 없어요.',open:'열기',rgAddedPlaceholder:'이 시점에 모든 캐릭터 공통으로 덧붙일 문구 (선택)',rgAddedPlaceholderBody:'예: 성기, 체모 등 원하는 묘사를 직접 적어 주세요',rgAddedNudeNote:'위 기본 문구는 옷을 입지 않은 몸 전체만 말하고, 성기 같은 은밀한 부위는 묘사하지 않아요. 보이길 원하는 부분은 여기에 직접 적어 주세요.',rgLoraNudeNote:'기본 모델 중에는 누드를 학습하지 않아 성기를 표현하지 못하는 모델이 있어요. 그런 모델로 만들려면 성기를 표현할 수 있는 LoRA를 받아서 여기에 추가하세요.',faceSimilarity:'얼굴 유사도',
  faceBack:'얼굴 비교 제외',faceBackHelp:'얼굴이 보이지 않는 뒷모습에는 점수를 매기지 않습니다.',
  faceRepresentative:'대표 이미지',faceRepresentativeHelp:'얼굴 비교의 기준으로 사용하는 대표 이미지입니다.',
  faceScoreHelp:'동일인 확률이 아닌 특징 유사도입니다. 이미지를 비교한 뒤 직접 승인하세요.',
  faceProfileHelp:'옆얼굴은 각도 때문에 점수가 낮아질 수 있어 정면과 구분해서 비교하세요.',
  faceNoImage:'이미지를 넣으면 비교할 수 있어요',faceNoFace:'얼굴 미검출',faceMultiple:'여러 얼굴 · 직접 비교 필요',
  faceMissing:'이미지를 불러올 수 없어요',faceTooLarge:'비교 가능한 이미지 크기를 초과했어요',faceAnchorNoFace:'대표 이미지에서 얼굴 미검출',
  faceAnchorMultiple:'대표 이미지에 여러 얼굴이 있어요',faceAnchorMissing:'대표 이미지를 불러올 수 없어요',faceFailed:'비교하지 못했어요 · 다시 확인',
  faceNeedsRepresentative:'대표 이미지를 먼저 선택하세요',facePreparing:'준비 중…',faceComparing:'비교 중…',facePending:'비교 전',
  faceSetup:'얼굴 비교 준비 필요',
  faceBasePython:'로컬 ComfyUI 실행 환경을 먼저 준비하세요'
});
registerMessages('characterStudio',{en,ko});