import {getLocale,koEn,registerMessages,t} from '../../../shared/i18n.js';
import type {HomeModel} from '../../data/home.ts';

registerMessages('homeCosmos',{
  en:{
    adjust:'Adjust draft',ask:'What shall we make?',field:'One sentence of what comes to mind',auto:'AI decides',image:'Picture',video:'Video',music:'Music',sfx:'Sound effect',voice:'Voice',
    thinking:'Thinking it through',thinkingWith:'{name} is thinking it through',shape_square:'square',shape_portrait:'portrait',shape_landscape:'landscape',
    needs:'{model} is not on this PC yet. It needs about {gb} GB first.',needsNoSize:'{model} is not on this PC yet. Its files need to be downloaded first.',
    downloadMake:'Download and make',useOwned:'Make with {model} instead',cancel:'Cancel',
    downloading:'Downloading the model',preparing:'Preparing the voice engine',loading:'Loading the model. The first time takes a minute or two.',generating:'Making it',engineSoon:'The drawing engine is still being prepared. This goes on by itself when it is ready.',
    pickModel:'There is no picture model for this on this PC yet. Get one and it is there for good.',makeNow:'Make it',here:'On this PC',
    about_z:'Fast, photoreal people and scenes',about_krea:'Mood and cinematic light',about_moss:'Lettering, posters and layouts',free:'Commercial use OK · Apache 2.0',krea:'Commercial use under $1M yearly revenue',
    idea1:'A lit bus stop on a snowy night',idea2:'A coffee by a sunny window',idea3:'An old movie poster that reads "AWIW"',saving:'Saving',reading:'The picture is made. Checking its model file once',aligning:'Placing the lyrics on the song',
    failed:'It could not be made: {message}',noEngine:'The drawing engine is not ready yet.',stop:'Stop',again:'Make another like it',openAsset:'Open in assets',close:'Close',
    today:'Today',yesterday:'Yesterday',fromAssets:'from assets',memory:'A forgotten memory',seconds:'{n} s',play:'Play',pause:'Pause',audio:'Sound',
    writerAsk:'Who should write this draft?',writerNone:'No AI for drafts is ready. Use your exact text?',writerSends:'A subscription AI is sent your sentence once.',writerHere:'The AI on this PC',
    writerAsIs_image:'Draw from my text',writerAsIs_video:'Make video from my text',writerAsIs_music:'Make music from my text',writerAsIs_sfx:'Make the sound from my text',writerAsIs_voice:'Read my text',
    asWritten:'As you wrote it',draftHere:'Draft by the AI on this PC',draftBy:'Draft by {name}',drop:'Take it off',
    sizeDiffers:'You asked for {asked}; this one is {made}.',lengthDiffers:'You asked for {asked} s; this one is {made} s.',
  },
  ko:{
    adjust:'초안 조정',ask:'무엇을 만들어 볼까요?',field:'떠오르는 걸 한 문장으로',auto:'AI가 정하기',image:'그림',video:'영상',music:'음악',sfx:'효과음',voice:'목소리',
    thinking:'생각하는 중',thinkingWith:'{name}가 생각하는 중',shape_square:'정사각',shape_portrait:'세로',shape_landscape:'가로',
    needs:'{model}은 아직 이 PC에 없어요. 먼저 약 {gb} GB를 내려받아야 해요.',needsNoSize:'{model}은 아직 이 PC에 없어요. 먼저 파일을 내려받아야 해요.',
    downloadMake:'내려받고 만들기',useOwned:'{model}로 만들기',cancel:'그만두기',
    downloading:'모델 내려받는 중',preparing:'목소리 엔진 준비 중',loading:'모델을 불러오는 중이에요. 처음에는 1~2분쯤 걸려요.',generating:'만드는 중',engineSoon:'그림 그릴 엔진을 아직 준비하고 있어요. 준비되면 저절로 이어서 만들어요.',
    pickModel:'이 그림을 그릴 모델이 아직 이 PC에 없어요. 한 번만 받으면 돼요.',makeNow:'만들기',here:'이 PC에 있음',
    about_z:'빠르고 사실적인 인물과 장면',about_krea:'분위기와 영화 같은 빛',about_moss:'글자, 포스터, 짜임새 있는 구성',free:'상업 이용 가능 · Apache 2.0',krea:'상업 이용은 연 매출 100만 달러 미만',
    idea1:'눈 내리는 밤, 불 켜진 정류장',idea2:'아침 햇살이 드는 창가의 커피 한 잔',idea3:'"AWIW"라고 적힌 오래된 영화 포스터',saving:'저장하는 중',reading:'그림은 다 됐어요. 모델 파일을 한 번 확인하는 중',aligning:'가사를 노래에 맞추는 중',
    failed:'만들지 못했어요: {message}',noEngine:'그림 엔진이 아직 준비되지 않았어요.',stop:'멈추기',again:'비슷하게 하나 더',openAsset:'자산에서 보기',close:'닫기',
    today:'오늘',yesterday:'어제',fromAssets:'자산에서',memory:'잊고 있던 기억',seconds:'{n}초',play:'재생',pause:'멈춤',audio:'소리',
    writerAsk:'이번 초안은 누가 쓸까요?',writerNone:'초안을 쓸 AI가 없어요. 쓰신 문장 그대로 만들까요?',writerSends:'구독 AI를 고르면 쓰신 문장을 한 번 보내요.',writerHere:'이 PC의 AI',
    writerAsIs_image:'문장 그대로 그리기',writerAsIs_video:'문장 그대로 영상 만들기',writerAsIs_music:'문장 그대로 음악 만들기',writerAsIs_sfx:'문장 그대로 효과음 만들기',writerAsIs_voice:'문장 그대로 읽기',
    asWritten:'쓰신 문장 그대로',draftHere:'이 PC의 AI가 쓴 초안',draftBy:'{name}의 초안',drop:'빼기',
    sizeDiffers:'{asked}로 부탁했는데 {made}로 나왔어요.',lengthDiffers:'{asked}초를 부탁했는데 {made}초로 나왔어요.',
  },
});
export const tr=(key:string,values?:Record<string,string|number>):string=>t('homeCosmos.'+key,values);
export const L=koEn as (ko:string,en:string)=>string;

const MODEL_NAMES:Record<string,string>={'z-image-turbo':'Z-Image Turbo',krea2:'Krea 2','moss-image':'MOSS-Image','minimax-h3':'MiniMax H3',ltx23:'LTX 2.3',yue2:'YuE2',
  'ace-step-1.5':'ACE-Step 1.5','stable-audio-3-sfx':'Stable Audio 3','voxcpm2':'VoxCPM2','cosyvoice3-0.5b':'CosyVoice 3','qwen3-tts-custom-voice':'Qwen3 TTS',
  'qwen3-tts-0.6b-custom-voice':'Qwen3 TTS 0.6B','Qwen3-TTS-12Hz-1.7B-CustomVoice':'Qwen3 TTS'};
export const modelName=(id:HomeModel['id'])=>MODEL_NAMES[id]||id;

const midnight=(date:Date)=>new Date(date).setHours(0,0,0,0);
/** Today, yesterday, or the date. */
export function dayLabel(at:string){
  const date=new Date(at),days=Math.round((midnight(new Date())-midnight(date))/864e5);
  if(Number.isNaN(days))return '';
  return days<=0?tr('today'):days===1?tr('yesterday'):date.toLocaleDateString(getLocale(),{...date.getFullYear()!==new Date().getFullYear()&&{year:'numeric'},month:'long',day:'numeric'});
}
/** The month of a day written as 2026-04-08. */
export const monthOf=(day?:string)=>day?new Date(day+'T00:00').toLocaleDateString(getLocale(),{year:'numeric',month:'long'}):'';
export function fullDate(at:string){
  const date=new Date(at);
  return Number.isNaN(date.getTime())?'':date.toLocaleDateString(getLocale(),{year:'numeric',month:'long',day:'numeric'});
}
