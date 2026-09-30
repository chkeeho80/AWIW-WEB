// Composition recipes stay independent of the UI and inference provider.
export const MATERIAL_CATEGORIES = ['styles','colors','composition','lighting','mood','action','camera','environment'];
export const RANDOM_HISTORY_LIMIT = 2000;
const rows = {
  composition: [
    ['close-up','Close-up','클로즈업','Close-up framing, the face fills the frame.'],
    ['upper-body','Upper body','상반신','Upper-body framing, visible from the waist up.'],
    ['full-body','Full body','전신','Full-body framing, the entire subject visible with space around the feet.'],
    ['wide','Wide scene','넓은 장면','Wide framing, the subject small within the surrounding scene.'],
    ['thirds','Rule of thirds','삼분할','Place the subject on a rule-of-thirds intersection, with balanced negative space.'],
    ['symmetry','Symmetry','대칭','Centered, symmetrical composition with balanced left and right sides.'],
    ['negative-space','Negative space','여백 중심','Isolate the subject beside a large area of uncluttered negative space.'],
    ['diagonal','Diagonal flow','대각선 흐름','Arrange the principal visual elements along a clear diagonal through the frame.'],
    ['frame-within-frame','Frame within frame','프레임 속 프레임','Frame the subject through an opening or surrounding foreground shapes.'],
    ['leading-lines','Leading lines','유도선','Use converging lines in the composition to guide attention toward the subject.'],
    ['layered-depth','Layered depth','층이 있는 깊이','Build a clearly separated foreground, middle ground and background around the subject.'],
    ['detail-crop','Detail crop','부분 확대','Crop tightly around one distinctive detail of the subject, letting the rest extend beyond the frame.'],
    ['portrait-frame','Vertical arrangement','세로 구도','Use a tall vertical composition, arranging the subject and surrounding space along the height of the frame.'],
    ['panoramic','Panoramic arrangement','파노라마 구도','Arrange the scene across a broad horizontal composition with a clear visual rhythm from side to side.'],
  ],
  lighting: [
    ['front','Soft front light','부드러운 정면광','Soft frontal light, gentle facial shadows.'],
    ['side','Side light','측면광','A single light from the left side, sculpting the subject with directional shadows.'],
    ['rim','Rim light','윤곽광','Backlighting creates a bright rim around the subject, with a darker front.'],
    ['top','Top light','상단광','Light directly above the subject, casting shadows downward.'],
    ['diffuse','Overcast light','흐린 날의 확산광','Broad diffuse daylight, very soft shadows and even illumination.'],
    ['neon','Neon light','네온광','Cyan and magenta neon light from opposite sides.'],
    ['golden-hour','Golden hour','골든 아워','Warm low-angle sunlight, with long soft shadows and a golden glow.'],
    ['blue-hour','Blue hour','블루 아워','Cool blue twilight illumination, with subdued highlights and gentle shadows.'],
    ['hard-sun','Hard sunlight','강한 직사광','Strong direct sunlight with crisp, sharply defined shadows.'],
    ['window','Window light','창문광','Directional daylight enters through a window, with a visible falloff into shade.'],
    ['silhouette','Silhouette','실루엣','A bright background places the subject in a dark silhouette with a clearly readable outline.'],
    ['low-key','Low-key light','로우 키 조명','Restrained lighting reveals a small part of the subject while most of the scene stays in deep shadow.'],
    ['high-key','High-key light','하이 키 조명','Bright, high-key illumination with pale tonal values and minimal shadows.'],
    ['dappled','Dappled light','나뭇잎 사이 빛','Small irregular patches of sunlight and leaf-shaped shadows fall across the subject.'],
  ],
  mood: [
    ['serene','Serene','평온','A calm, peaceful and unhurried atmosphere.'],
    ['joyful','Joyful','즐거움','A joyful, playful and optimistic atmosphere.'],
    ['melancholy','Melancholy','쓸쓸함','A wistful, melancholy atmosphere with quiet emotional restraint.'],
    ['mysterious','Mysterious','신비로움','An enigmatic, mysterious atmosphere that leaves details to the imagination.'],
    ['tense','Tense','긴장감','An intense, suspenseful atmosphere with a sense of anticipation.'],
    ['nostalgic','Nostalgic','그리움','A nostalgic atmosphere with the tender feeling of a distant memory.'],
    ['hopeful','Hopeful','희망','A hopeful atmosphere with a quiet sense of possibility and renewal.'],
    ['ominous','Ominous','불길함','An ominous atmosphere with the suggestion that something unsettling is about to happen.'],
    ['dreamy','Dreamy','몽환','A dreamy, contemplative atmosphere with a gently unreal feeling.'],
    ['solemn','Solemn','엄숙함','A solemn, dignified atmosphere with emotional weight and restraint.'],
    ['energetic','Energetic','활기','An energetic atmosphere with momentum, vitality and restless excitement.'],
    ['intimate','Intimate','친밀함','An intimate, personal atmosphere with a sense of closeness and warmth.'],
    ['awe','Awe-inspiring','경이로움','An awe-inspiring atmosphere that emphasizes wonder and a sense of vast possibility.'],
    ['detached','Detached','담담함','A detached, observational atmosphere with cool emotional restraint.'],
  ],
  action: [
    ['standing','Standing','서 있기','The subject stands naturally in a relaxed upright pose.'],
    ['walking','Walking','걷기','The subject is walking, captured mid-stride.'],
    ['running','Running','달리기','The subject is running, with a dynamic forward motion.'],
    ['sitting','Sitting','앉기','The subject is seated in a comfortable, natural pose.'],
    ['reaching','Reaching','손 뻗기','The subject reaches outward, with an extended arm leading the gesture.'],
    ['turning','Turning','돌아서기','The subject turns toward one side, with a clear sense of rotational movement.'],
    ['jumping','Jumping','뛰어오르기','The subject is captured at the peak of a jump, visibly separated from the ground.'],
    ['crouching','Crouching','웅크리기','The subject holds a low crouching pose, with its weight close to the ground.'],
    ['leaning','Leaning','기울이기','The subject leans noticeably to one side, shifting its balance away from the vertical.'],
    ['floating','Floating','떠 있기','The subject floats gently in place, with a clear gap beneath it and no visible support.'],
    ['falling','Falling','떨어지기','The subject is caught in downward motion, with a clear sense of descent.'],
    ['spinning','Spinning','회전하기','The subject spins around its own center, with curved motion cues that emphasize rotation.'],
    ['gliding','Gliding','미끄러지듯 이동','The subject glides smoothly across the scene in a sustained horizontal movement.'],
    ['resting','Resting','쉬기','The subject rests quietly in a stable, unstrained position without active movement.'],
  ],
  camera: [
    ['eye-level','Eye level','눈높이','Eye-level viewpoint with a natural perspective.'],
    ['low-angle','Low angle','로우 앵글','Low-angle viewpoint looking upward at the subject.'],
    ['high-angle','High angle','하이 앵글','High-angle viewpoint looking down toward the subject.'],
    ['overhead','Overhead','탑뷰','Directly overhead viewpoint, looking straight down.'],
    ['telephoto','Telephoto','망원','Telephoto perspective with compressed depth and a softly blurred background.'],
    ['wide-angle','Wide angle','광각','Wide-angle lens perspective with pronounced foreground depth.'],
    ['dutch-angle','Dutch angle','더치 앵글','Tilt the camera so the horizon and major verticals run at a deliberate diagonal.'],
    ['macro','Macro','매크로','Use a macro lens viewpoint that reveals fine surface textures at very close range.'],
    ['shallow-focus','Shallow focus','얕은 심도','Use shallow depth of field, keeping the subject sharp while the foreground and background fall out of focus.'],
    ['deep-focus','Deep focus','깊은 심도','Use deep focus so near and distant details remain clearly readable throughout the scene.'],
    ['isometric','Isometric view','등각 투영','Use an isometric viewpoint with parallel edges and consistent scale instead of converging perspective.'],
    ['ground-level','Ground level','지면 높이','Place the camera very close to the ground, emphasizing nearby surface detail and a low horizon.'],
    ['rear-view','Rear view','후면 시점','View the subject from behind, making its rear silhouette and the space ahead visible.'],
    ['three-quarter','Three-quarter view','사선 시점','View the subject from a three-quarter angle so its front and one side are both visible.'],
  ],
  environment: [
    ['studio','Studio','스튜디오','A clean studio with a simple seamless background.'],
    ['forest','Forest','숲','A woodland setting with layered trees and natural foliage.'],
    ['beach','Beach','해변','An open beach beside the sea, with sand and a distant horizon.'],
    ['city','City street','도심 거리','A city street with buildings, pavement and urban detail.'],
    ['interior','Cozy room','아늑한 실내','A cozy furnished room with a lived-in atmosphere.'],
    ['mountain','Mountains','산악 지형','An expansive mountain landscape with layered distant peaks.'],
    ['desert','Desert','사막','A desert setting with wind-shaped sand dunes and a broad open horizon.'],
    ['meadow','Meadow','초원','An open meadow with low grasses, scattered wildflowers and gently rolling ground.'],
    ['snow','Snowfield','설원','An open snow-covered landscape with soft drifts and sparse winter vegetation.'],
    ['industrial','Industrial space','산업 공간','An industrial setting with structural beams, pipes and utilitarian machinery.'],
    ['library','Library','도서관','A library interior with orderly bookshelves, reading tables and quiet aisles.'],
    ['subway','Subway platform','지하철 승강장','An underground railway platform with rails, a platform edge and station structures.'],
    ['underwater','Underwater','물속','An underwater setting with suspended particles, aquatic plants and a visible seabed.'],
    ['space','Outer space','우주','An outer-space setting with distant planets and scattered stars against a vast dark backdrop.'],
  ],
};
export const MATERIAL_CATALOG = Object.fromEntries(Object.entries(rows).map(([category, entries]) => [category, entries.map(([key,name,nameKo,text]) => ({id:`${category}_${key}`,category,key,name,nameKo,text,natural:[text],tags:[text.replace(/\.$/,'')]}))]));

// Known attribute clauses can be removed for the immediate, offline composition.
// The complete untouched style is still passed to AI for semantic reconciliation.
const attributeWords = {
  colors: /\b(palette|color(?:s|ed|ful)?|colour|monochrom|saturat|pastel|hue|chromatic)\w*/i,
  composition: /\b(composition|framing|close[- ]?up|full[- ]body|waist|centered|centred|symmetr|negative space)\w*/i,
  lighting: /\b(light(?:ing|s)?|backlit|rim[- ]?lit|illuminat|sunlit|shadow|glow)\w*/i,
  mood: /\b(mood|atmospher|melanchol|joyful|serene|peaceful|tension|suspense|emotional|nostalgi|quiet|playful|hush|wondrous)\w*/i,
  action: /\b(pose|sitting|seated|standing|walking|running|reaching|mid[- ]stride)\w*/i,
  camera: /\b(camera|viewpoint|perspective|lens|telephoto|wide[- ]angle|low[- ]angle|high[- ]angle|overhead|depth of field|bokeh)\w*/i,
  environment: /\b(background|setting|forest|woodland|beach|city|urban|room|interior|indoors|outdoors|landscape|mountain)\w*/i,
};
export function refineStyleText(text, categories = [], format = 'natural') {
  if (!categories.length) return text;
  const tests = categories.map(key=>attributeWords[key]).filter(Boolean);
  const clauses = text.split(/(?<=[,.;])\s+/);
  return clauses.filter(clause=>!tests.some(test=>test.test(clause))).join(format==='tags'?' ':' ').replace(/[,;]\s*$/,'').trim();
}
export function materialRecipe(draft, subject = '') {
  const active=(draft.materials||[]).filter(item=>item.enabled && item.text.trim());
  const style=active.find(item=>item.sourceType==='styles');
  return {subject, style:style?{id:style.sourceId,name:style.name,text:style.text}:null,
    overrides:active.filter(item=>item.sourceType!=='styles').map(item=>({category:item.sourceType,id:item.sourceId,name:item.name,text:item.text})),
    priority:['explicit subject','selected category overrides','unchanged style defaults']};
}
export function materialIdentity(materials) {
  return JSON.stringify(MATERIAL_CATEGORIES.map(category=>(materials||[]).filter(item=>item.sourceType===category && item.enabled).map(item=>[item.sourceId,item.strength||'']).sort((a,b)=>a[0].localeCompare(b[0]))));
}
export function normalizeRandomizer(value = {}, normalizeMaterials = items => items) {
  if (!value || typeof value!=='object' || Array.isArray(value)) throw new Error('Invalid random composition settings.');
  if (!Array.isArray(value.history??[]) || (value.history??[]).length>RANDOM_HISTORY_LIMIT) throw new Error('Random composition history is full. Export or clear it before continuing.');
  const ids=new Set();
  const history=(value.history||[]).map(item=>{
    if (!item || typeof item.id!=='string' || !item.id || item.id.length>160 || ids.has(item.id) || typeof item.createdAt!=='string' || !Number.isFinite(Date.parse(item.createdAt))) throw new Error('Invalid random composition history.');
    ids.add(item.id);
    const materials=normalizeMaterials(item.materials);
    return {id:item.id,createdAt:item.createdAt,materials,key:materialIdentity(materials),favorite:item.favorite===true};
  });
  return {locks:MATERIAL_CATEGORIES.filter(category=>Array.isArray(value.locks)&&value.locks.includes(category)),excludePrevious:value.excludePrevious!==false,history};
}
export function randomMaterials({catalog,current=[],locks=[],history=[],excludePrevious=true,random=Math.random,format='natural',strength='blend',makeId=()=>globalThis.crypto.randomUUID()}) {
  const options=MATERIAL_CATEGORIES.map(category=>{
    if(locks.includes(category)) return [(current||[]).filter(item=>item.sourceType===category)];
    return (catalog[category]||[]).map(item=>[{id:makeId(),sourceType:category,sourceId:item.id,name:item.name,text:(category==='colors'?item.strengths[strength][format]:item[format]||[item.text]).join(format==='tags'?', ':'\n'),authoring_format:format,enabled:true,...(category==='colors'?{strength}:{})}]);
  });
  if(options.some(values=>!values.length)) throw new Error('Material choices are not loaded yet.');
  const size=options.reduce((total,values)=>total*BigInt(values.length),1n);
  const used=new Set(excludePrevious?history.map(item=>item.key||materialIdentity(item.materials)):[]);
  // A consecutive run of used.size + 1 ranks must include an unseen option;
  // no retry limit can incorrectly report exhaustion on a large product space.
  const start=BigInt(Math.floor(Math.max(0,Math.min(0.9999999999999999,random()))*Number(size)));
  const attempts=size<BigInt(used.size+1)?Number(size):used.size+1;
  for(let offset=0;offset<attempts;offset++){
    let rank=(start+BigInt(offset))%size;
    const materials=options.flatMap(values=>{const selected=values[Number(rank%BigInt(values.length))];rank/=BigInt(values.length);return structuredClone(selected);});
    if(!used.has(materialIdentity(materials))) return materials;
  }
  throw Object.assign(new Error('Every combination for the unlocked categories is already in history. Unlock a category or turn off exclusion.'),{code:'random_exhausted'});
}

export { materialIllustration } from './prompts-material-illustrations.js';
