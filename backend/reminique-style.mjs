import { photoAdjustmentAttribute, photoAdjustmentKeys } from '../shared/image-postprocessing-photo.js';
import { styleFields, styleValues } from '../shared/reminique-style-fields.js';

// Read only the final export receipt. Small nudges and neutral controls
// should not cause the agent to keep pushing an image in one direction.
function change(n,min,zero,max,step,up,down) {
  if (!Number.isFinite(n) || n<min || n>max) return;
  if (n>=zero+step) return up;
  if (n<=zero-step) return down;
}
export const correctionAttribute='reminiqueCorrection';
const correctionKeys=photoAdjustmentKeys.filter(key=>['temperature','contrast','saturation'].includes(key));
const factorKeys=['brightness','contrast','saturation'];

// A fresh slider export wins over retained editor state. Never add an
// earlier correction twice, even when the current sliders are neutral.
function sliders(state) {
  return state?.[photoAdjustmentAttribute] ?? state?.finetunesProps?.[photoAdjustmentAttribute];
}
export function isReminiqueCorrection(info) {
  return info?.operation==='basic-image-edit' && sliders(info.designState)==null &&
    !!info.designState?.[correctionAttribute];
}

// Only record control movement. The correction's luminance contrast and
// the editor's contrast slider do not imply identical pixel transforms.
// 'adjust' uses multipliers around 1, 'photo' uses signed slider positions.
export function imageAdjustments(info) {
  const basic=info?.operation==='basic-image-edit';
  const state=info?.designState,correction=isReminiqueCorrection(info);
  const operations=basic ? [correction ? state[correctionAttribute] : sliders(state)] :
    info?.operation==='image-transform' ? state?.operations : null;
  const changes=[];
  if (!Array.isArray(operations) || operations.length>16) return changes;
  for (const op of operations) {
    if (!op || typeof op!=='object' || Array.isArray(op) || (!basic && !['photo','adjust'].includes(op.type))) continue;
    const factor=!basic && op.type==='adjust';
    const keys=correction ? correctionKeys : factor ? factorKeys : photoAdjustmentKeys;
    for (const key of keys) {
      const n=op[key];
      if (!Number.isFinite(n) || (factor?(n<0||n>2):Math.abs(n)>100)) continue;
      const delta=factor?Math.round((n-1)*100000)/1000:n;
      if (delta) changes.push({key,delta});
    }
  }
  return changes;
}

export const photoEdits=Object.keys(styleFields).filter(key=>styleFields[key].domain==='image'&&styleFields[key].source==='edit');

export function adjustmentGrade(changes) {
  if (!changes.length) return;
  function direction(topic) {
    const {control,values:[up,down]}=styleFields[topic];
    // Exposure gain and brightness offset share a direction, not a scale.
    const values=changes.filter(c=>c.key===control||(control==='brightness'&&c.key==='exposure')).map(c=>c.delta);
    if (values.some(v=>v>0) && values.some(v=>v<0)) return;
    return change(values.find(v=>Math.abs(v)>=10),-100,0,100,10,up,down);
  }
  return Object.fromEntries(photoEdits.flatMap(topic=>{
    const value=direction(topic);
    return value?[[topic,value]]:[];
  }));
}

export function savedGrade(type,info) {
  if (type==='image') return adjustmentGrade(imageAdjustments(info));
  if (type==='video' && info.kind==='video-edit') {
    const a=info.settings?.color;
    if (!a) return;
    return {
      videoBrightness:change(a.brightness,-.5,0,.5,.05,'brighter','dimmer'),
      videoContrast:change(a.contrast,.5,1,2,.1,'strongerContrast','softerContrast'),
      videoSaturation:change(a.saturation,0,1,2,.1,'richerColor','mutedColor'),
    };
  }
}

// A frame average suggests a palette only if the red/blue difference is
// pronounced and green does not dominate. Leave mixed clips unclassified.
function palette(frames) {
  if (!Array.isArray(frames) || !frames.length) return;
  let warm=0,cool=0;
  for (const frame of frames) {
    if (typeof frame?.color!=='string'||!/^#[\da-f]{6}$/i.test(frame.color)) continue;
    const [r,g,b]=frame.color.slice(1).match(/../g).map(c=>parseInt(c,16));
    if (r-b>=32 && r>=g && g>=b) warm++;
    if (b-r>=32 && b>=g && g>=r) cool++;
  }
  if (warm*2>frames.length) return 'warmPalette';
  if (cool*2>frames.length) return 'coolPalette';
}

export const styleCues={
  fullBody:/전신\s*(?:구도|샷|숏|촬영)|\bfull[- ](?:body|length) (?:shot|view|framing|portrait)\b/i,
  closeUp:/클로즈\s*업|얼굴\s*근접\s*촬영|\bclose[- ]?up\b/i,
  wideShot:/와이드\s*(?:샷|숏)|원경\s*(?:촬영|구도)|\bwide shot\b/i,
  backlight:/역광|\b(?:backlit|back[- ]?lighting)\b/i,
  diffuse:/부드러운\s*(?:빛|조명)|확산광|\b(?:soft|diffused) (?:light|lighting)\b/i,
  hardLight:/강한\s*직사광|하드\s*라이팅|\bhard (?:light|lighting)\b/i,
  staticCamera:/고정\s*카메라|카메라\s*고정|\b(?:static|locked[- ]off|fixed) camera\b/i,
  slowCamera:/느린\s*(?:카메라\s*이동|패닝|트래킹)|카메라[가를]?\s*천천히\s*(?:이동|다가|회전)|\b(?:slow (?:camera (?:move(?:ment)?|pan)|pan|dolly|push[- ]in|tracking shot)|camera slowly (?:moves|pans|tracks|pushes))\b/i,
  fastCamera:/빠른\s*(?:카메라\s*이동|패닝|트래킹)|카메라[가를]?\s*빠르게\s*이동|\b(?:fast (?:camera (?:move(?:ment)?|pan)|pan|dolly|tracking shot)|whip pan)\b/i,
  build:/점차\s*(?:고조|강해)|갈수록\s*고조|(?<!디)크레셴도|\b(?:crescendo|gradual build(?:[- ]?up)?|builds? (?:gradually|to (?:a )?climax))\b/i,
  fade:/점차\s*(?:잦아|약해)|디크레셴도|\b(?:decrescendo|diminuendo|gradual fade)\b/i,
  even:/일정한\s*(?:강도|강약)|\b(?:steady|constant) (?:dynamics|intensity)\b/i,
};
const negative=/아니|아닌|말고|제외|피하|피해|금지|없[는다어이]|빼|싫|제거|말아|하지\s*마|않|대신|안\s*(?:쓰|하|되)|\b(?:no|not|never|without|avoid|except|exclude|remove|reject|instead|negative|don't|do not)\b/i;

// Only inspect a verified pick's positive production field in memory. Never
// use negatives, lyrics, filenames, AI descriptions or unselected options.
export function pickedStyle(kind,receipt,frames) {
  const result={};
  if (kind==='image'||kind==='video') {
    const tone=palette(frames);
    if (tone) result[kind==='image'?'pickedImagePalette':'pickedVideoPalette']=tone;
  }
  const video=kind==='video' && receipt?.type==='video' && !receipt.info.kind;
  const music=kind==='audio' && receipt?.type==='sound' && !receipt.info.kind;
  if (!video && !music) return result;
  const text=video?receipt.info.settings?.prompt:receipt.info.settings?.style;
  if (typeof text!=='string'||!text||text.length>6000||negative.test(text.replaceAll('’',"'"))) return result;
  for (const topic of video?['pickedMotion','pickedShot','pickedLighting']:['pickedMusicArc']) {
    const found=styleFields[topic].values.filter(value=>styleCues[value].test(text));
    if (found.length===1) result[topic]=found[0];
  }
  return result;
}

// A request to keep the original grade or change only a named control
// leaves no other grade choices open to history, including sampled colors.
// A requested adjustment is still read from the current turn by the writer.
const gradeControls=['temperature','contrast','brightness','saturation'];
const fixedGrade=[
  /무\s*보정|무필터|노필터|(?:보정|필터|리터칭|그레이딩|후처리|색(?:상|감)?\s*(?:조정|조절|변경))[은는을를도가이]?\s*(?:없[이는게어]|빼|제외|금지|생략|안\s*(?:하|해|했|쓰|넣)|(?:하|쓰|넣|적용하)지\s*(?:마|말|않))/,
  /원본[은을]?\s*그대로|(?:(?:원본|원래|본래|본연)의?\s*|(?<![가-힣]))(?:색(?:감|상)?|컬러|톤)[은는을를]?\s*(?:그대로|원래대로|유지|보존|살려|(?:바꾸|건드리|손대|조절하|변경하)지\s*(?:마|말|않))/,
  /\b(?:unretouched|unedited|unfiltered|(?:no|without|skip|avoid|do not apply|don't apply)(?: any)? (?:colou?r[- ](?:grading|correction|adjustments?)|filters?|retouching|post[- ]?processing|edits?))\b/i,
  /\b(?:(?:keep|preserve|retain|leave) (?:the )?(?:original|natural) colou?rs?|(?:colou?rs?|palette) (?:unchanged|intact|as is)|(?:don't|do not) (?:change|alter|adjust) (?:the )?colou?rs?)\b/i,
  /(?:채도|대비|색온도|명암|밝기|명도|노출|색감)\s*만(?!큼|들|족|화)/,
  /\b(?:only (?:(?:increase|reduce|raise|lower|adjust|change|boost) )?(?:the )?(?:contrast|saturation|colou?r temperature|brightness|exposure)|(?:contrast|saturation|colou?r temperature|brightness|exposure) only)\b/i,
];
export const reservesGrade=text=>fixedGrade.some(pattern=>pattern.test(text));

// A positive direction has to name colors or the image. A bright sun
// (쨍한 햇살) is not an instruction to raise the whole picture's saturation.
export const vividColors=/높은\s*채도|채도[를는만]?\s*(?:더\s*)?(?:높|올려|올리)|(?<![가-힣])(?:색(?:감|상)?|컬러)[이을가를은는]?\s*쨍(?:하게|하|한)|쨍한\s*(?:색|컬러|사진|이미지|영상)|고채도|\b(?:(?:high|more|increase(?:d| the)?)[- ]saturation|(?:highly saturated|vivid) colou?rs?)\b/i;

const explicit={
  temperature:/색감|색조|색온도|따뜻|차갑|차가운|웜톤|쿨톤|한색|난색|푸른|붉은|파란|파랑|주황|빨간|청색|노란|황금색|흑백|모노톤|\b(?:palette|colou?r|cool(?:er)?|warm(?:er)?|cold|blue|orange|red|monochrome|grayscale|black and white)\b/i,
  contrast:/대비|명암|흑백|\bcontrast\b/i,
  brightness:/밝[기은게아고]|어둡|어두운|노출|명도|하이키|로우키|\b(?:bright(?:er|est)?|dark(?:er|est)?|brightness|(?:under|over)?expos(?:ure|ed)|high[- ]key|low[- ]key)\b/i,
  saturation:/채도|색감|저채|고채|선명|쨍하게|파스텔|흑백|무채색|모노톤|\b(?:saturat\w*|desaturat\w*|vivid|muted|pastel|monochrome|grayscale|black and white)\b/i,
  lighting:/조명|역광|순광|측광|정면광|직사광|광원|빛|라이팅|\b(?:light|lighting|backlit|frontlit|back[- ]?lighting|lit)\b/i,
  shot:/구도|전신|상반신|얼굴|클로즈|근접|원경|샷|숏(?!폼)|화각|앵글|\b(?:framing|composition|shot|close[- ]?up|full[- ]body|angle|portrait|waist[- ]up)\b/i,
  motion:/카메라|움직임|핸드헬드|정적인|정지된|고요한 화면|스틸컷|패닝|줌|고정|흔들|트래킹|달리\s*인|\b(?:camera|pan|zoom|motion|dolly|tracking|static|handheld)\b/i,
  arc:/강약|고조|고요|잔잔|클라이맥스|크레셴도|절정|점차|점점|일정한|잔잔히|\b(?:build\w*|crescendo|decrescendo|diminuendo|steady|constant|quiet|gradual\w*|climax|dynamics)\b/i,
};
function specified(control,text) {
  return explicit[control].test(text)||(control==='saturation' && vividColors.test(text));
}

// A group of visual features is scored together. If the user has constrained
// even one of them, leave the order to the scene search.
export function specifiesPictureLook(text) {
  return reservesGrade(text)||[...gradeControls,'lighting','shot'].some(key=>specified(key,text))||
    /(?:색상|[가-힣]색|\b(?:green|yellow|purple|violet|pink|cyan|magenta|teal|brown|black|white|grey|gray|gold|silver)\b|#[a-f\d]{6}\b|\d+\s*[x:×]\s*\d+)/i.test(text);
}

export function openStyleTopics(topics,words) {
  const domains=new Set();
  if (topics.includes('imageShape')) domains.add('image');
  if (topics.includes('direction')) domains.add('video');
  if (topics.includes('tempo')) domains.add('music');
  // Asking the writer to propose lighting or contrast leaves that field
  // open. Keep any adjectives or explicit choices elsewhere in the turn.
  const settings=words
    .replace(/(?:^|[.!?。]\s*|(?:포함해|정해\s*줘|추천해\s*줘|제안해\s*줘)\s+)(?:\s*(?:색감|채도|대비|조명|구도|카메라(?:\s*(?:연출|움직임))?|강약|밝기)(?:,|과|와|을|를|도|\s)+)+(?=\s*(?:포함|정해|제안|추천|알아서|맡길))/g,' ')
    .replace(/\b(?:choose|suggest|recommend|include) (?:the )?(?:(?:contrast|lighting|composition|framing|camera movement|saturation|colors?|colours?|palette|dynamics)(?:, | and |, and )?)+(?=\s*[.!?]|$)/gi,' ');
  const fixed=reservesGrade(settings);
  return Object.keys(styleFields).filter(key=>{
    const {domain,control}=styleFields[key];
    return domains.has(domain) && !(fixed && gradeControls.includes(control)) && !specified(control,settings);
  });
}

export const styleLabels=Object.fromEntries(Object.entries(styleFields).map(([topic,field])=>[
  topic,[field.ko,Object.fromEntries(field.values.map(value=>[value,styleValues[value][0]]))],
]));
