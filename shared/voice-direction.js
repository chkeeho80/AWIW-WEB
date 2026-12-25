import {getLocale} from './i18n.js';

// What a voice direction is made of. Each choice: the words a Korean reader turns, the English that is sent to the speech
// model, and the shorter English an English reader turns.
const DIALS={
  age:[['열 살쯤 된','about ten years old','ten-year-old'],['스무 살의','of twenty','young'],['서른 살의','around thirty','thirty-year-old'],
    ['마흔 살의','in the forties','forty-year-old'],['쉰 살의','in the fifties','fifty-year-old'],['일흔 살의','in the seventies, elderly','elderly']],
  who:[['남자가','man','man'],['여자가','woman','woman']],
  voice:[['아주 낮고 허스키한','a very deep, low, husky voice','very deep, husky'],['낮고 거친','a low, rough, gravelly voice','low, gravelly'],
    ['깊고 울리는','a deep, resonant, powerful cinematic voice','deep, resonant'],['차갑고 팽팽한','a low, cold, tense voice','cold, tense'],
    ['매끄럽고 나른한','a smooth, relaxed, low velvety voice','smooth, velvety'],['따뜻한 중저음','a soft, warm mid-low voice','warm mid-low'],
    ['살짝 쉰','a warm, slightly hoarse, aged voice','slightly hoarse'],['허스키하고 서늘한','a low, husky, smoky voice','cool, smoky'],
    ['작고 여린','a small, soft, fragile voice','small, fragile'],['고요하고 맑은','a clear, calm, airy soft voice','calm, airy'],
    ['맑고 밝은','a clear, bright, slightly high voice','clear, bright'],['높고 통통 튀는','a bright, high, bubbly voice','high, bubbly']],
  heart:[['담담하게','calm and matter-of-fact','calmly'],['다정하게','tender and reassuring','tenderly'],['지쳐서','tired and blunt, with a sigh','wearily'],
    ['무심하게','cool and indifferent, confident','coolly'],['미소 지으며','with a gentle smile','with a smile'],['장난스럽게','teasing, holding back laughter, mischievous','teasingly'],
    ['들떠서','excited, almost laughing','excitedly'],['부끄러워서','shy, nervous and embarrassed','shyly'],['화를 꾹 누르며','suppressing anger, threatening and quiet','holding back anger'],
    ['울먹이며','crying, voice cracking and trembling, desperate','in tears'],['원망하듯','voice choked with tears and resentment','with resentment'],
    ['겁에 질려','terrified, short of breath, voice shaking with fear','in terror']],
  scene:[['귓가에 속삭이듯','whispering close to the ear, breathy and intimate','whispering in an ear'],['툭툭 내뱉듯','speaking in short careless phrases','in short, careless phrases'],
    ['소중한 사람을 달래듯','as if comforting someone dearly loved','comforting a loved one'],['이를 악물고','through clenched teeth','through clenched teeth'],
    ['흐느끼면서','sobbing between words','sobbing'],['숨죽여','in a hushed panicked whisper','in a hushed whisper'],['심야 라디오처럼','as a late night radio host','as on late-night radio'],
    ['영화 예고편처럼','dramatic movie trailer narration','as in a movie trailer'],['옛이야기 들려주듯','telling an old story to a grandchild','telling an old tale'],
    ['아이를 재우듯','reading a picture book quietly at bedtime','as a bedtime story'],['여행 영상을 찍듯','greeting viewers at the start of a travel video','as in a travel video'],
    ['마주 보고','talking face to face in an ordinary conversation','face to face']],
  pace:[['아주 천천히','very slow, with long pauses','very slowly'],['천천히','slow and unhurried','slowly'],['편안한 빠르기로','at a natural, easy pace','at an easy pace'],
    ['또박또박','clear and well articulated','clearly'],['머뭇거리며','hesitant, pausing often','hesitantly'],['빠르게','talking fast','fast']],
};
export const DIAL_KEYS=Object.keys(DIALS);
const korean=()=>getLocale()==='ko';
/** @returns {string[]} */
export const dialWords=key=>DIALS[key].map(([ko,,en])=>korean()?ko:en);
const sent=(dial,key)=>DIALS[key][dial[key]][1];
const manner=dial=>['heart','scene','pace'].map(key=>sent(dial,key)).join(', ');
/** The English for a new voice, or only the way of speaking for a voice that is already chosen. */
export function directionEnglish(dial,chosen=false){
  if(chosen)return manner(dial);
  const {age,who}=dial,person=age===0?`A ${who?'girl':'boy'} ${sent(dial,'age')}`:`A ${age===1?'young ':''}${sent(dial,'who')} ${sent(dial,'age').replace('the ',who?'her ':'his ')}`;
  return `${person} with ${sent(dial,'voice')}, ${manner(dial)}`;
}
/** The same direction in the reader's own language, as one sentence. */
export function directionWords(dial,chosen=false){
  const word=key=>dialWords(key)[dial[key]],how=['heart','scene','pace'].map(word).join(korean()?' ':', ');
  if(chosen)return how;
  return korean()?`${word('age')} ${word('who')} ${word('voice')} 목소리로 ${how}`:`${dial.age===5?'An':'A'} ${word('age')} ${word('who')} with a ${word('voice')} voice, ${how}`;
}
const validDial=value=>DIAL_KEYS.every(key=>Number.isInteger(value?.[key])&&DIALS[key][value[key]]);
// Append to the dial tables without reordering saved positions.
export const dialCode=dial=>validDial(dial)?'vox1-'+DIAL_KEYS.map(k=>dial[k]).join('-'):undefined;
export function rememberedDial(code){
  if(typeof code!=='string'||!code.startsWith('vox1-'))return;
  const parts=code.split('-').slice(1);
  const dial=Object.fromEntries(DIAL_KEYS.map((k,i)=>[k,Number(parts[i])]));
  if(dialCode(dial)===code)return dial;
}
export function readerCode(s){
  const d=s?.draft;
  if(s?.mode==='tts'&&d?.way==='reader'&&d.model==='voxcpm2'&&!d.lora&&!s.reference&&!d.referenceSourceId&&(d.direction==null||typeof d.direction==='string'&&!d.direction.trim()))return dialCode(d.dial);
}
export function rememberedDirection(value){
  const dial=rememberedDial(value);
  return dial?directionWords(dial):undefined;
}
export function restoreDial(value){
  const valid=validDial(value);
  return Object.fromEntries(DIAL_KEYS.map(key=>[key,valid?value[key]:VOICE_STARTS[10].dial[key]]));
}
export const mixedDial=()=>Object.fromEntries(DIAL_KEYS.map(key=>[key,Math.floor(Math.random()*DIALS[key].length)]));

const start=(ko,en,textKo,textEn,...turns)=>({ko,en,textKo,textEn,dial:Object.fromEntries(DIAL_KEYS.map((key,i)=>[key,turns[i]]))});
/** People to begin with: a name, a line they would say and how they say it. Without an English line they are offered in Korean only. */
export const VOICE_STARTS=[
  start('귓속말','A whisper','가까이 와 봐. 너한테만 할 말이 있어.','Come closer. This is only for you.',2,0,0,1,0,1),
  start('퇴근한 아저씨','Home from work','하아... 됐어. 밥이나 먹자. 배고프다.',"Ugh... forget it. Let's just eat. I'm starving.",3,0,1,2,1,1),
  start('합격한 친구','Good news','야, 대박! 진짜 됐어! 나 지금 손 떨려, 어떡해!','',1,0,10,6,11,5),
  start('놀리는 남자','A tease','에이, 설마 지금 삐진 거야? 귀엽네, 진짜.','',1,0,10,5,11,2),
  start('달래는 연인','A comforting lover','괜찮아, 천천히 해. 내가 옆에 있을게.','',2,0,5,1,2,1),
  start('취조실','Interrogation','마지막으로 묻는다. 그날 밤, 어디에 있었어.',"I'm asking you one last time. Where were you that night?",2,0,3,8,3,0),
  start('붙잡는 사람',"Don't go",'가지 마... 나 혼자 두고 가지 말라고, 제발...',"Don't go... please, don't leave me here alone.",1,0,10,9,4,4),
  start('첫 데이트 신청','First date','저기... 혹시, 이번 주말에... 시간 있으세요?','',1,0,8,7,11,4),
  start('영화 예고편','Movie trailer','모두가 잠든 밤, 도시는 비로소 눈을 뜬다.','While the whole world sleeps, the city finally opens its eyes.',4,0,2,0,7,0),
  start('할아버지 옛날얘기',"Grandfather's tale",'옛날에 말이다, 이 산골에 호랑이가 한 마리 살았단다.','',5,0,6,4,8,1),
  start('심야 라디오','Late-night radio','오늘 하루도 고생 많으셨어요. 이제 좀, 쉬어 갈까요.',"You made it through another long day. Now, let's take it slow.",2,0,4,4,6,1),
  start('여행 브이로그','Travel vlog','안녕하세요! 오늘은 제가 제일 좋아하는 곳에 왔어요!',"Hi everyone! Today I'm taking you to my favorite place!",1,1,11,6,10,5),
  start('시크한 언니','Cool and distant','글쎄, 그건 네가 하는 거 봐서.','Well, that depends on how you behave.',2,1,7,3,11,1),
  start('늦게 온 사람에게','You are late','왜 이제 와... 내가 얼마나 기다렸는데...','',2,1,9,10,4,4),
  start('잠자리 동화','Bedtime story','달님이 창문을 톡톡 두드렸어요. 아직 안 자니, 하고요.','The moon tapped gently on the window. Are you still awake?, it asked.',2,1,9,4,9,1),
  start('숨은 사람','In hiding','쉿, 움직이지 마. 밖에... 누가 있어.','',1,1,8,11,5,4),
];
// Real voices of these starts, listened to before any is made (public/media/voice-starts). The first has none in English.
export const startSound=(index,language)=>language==='en'&&(!index||!VOICE_STARTS[index]?.textEn)?'':`/public/media/voice-starts/${index}-${language}.wav`;
export const startName=index=>VOICE_STARTS[index]?.[korean()?'ko':'en']||'';

/** The dial a sent direction came from, or nothing when it was written by hand. */
export function dialOf(direction,chosen=false){
  let rest=direction,dial={...VOICE_STARTS[10].dial};
  if(!chosen){
    const people=DIALS.age.flatMap((_,age)=>DIALS.who.flatMap((__,who)=>DIALS.voice.map((___,voice)=>({...dial,age,who,voice}))));
    const found=people.find(one=>direction.startsWith(directionEnglish(one).slice(0,-manner(one).length)));
    if(!found)return null;
    dial=found;rest=direction.slice(directionEnglish(found).length-manner(found).length);
  }
  for(let heart=0;heart<DIALS.heart.length;heart++)for(let scene=0;scene<DIALS.scene.length;scene++)for(let pace=0;pace<DIALS.pace.length;pace++){
    const one={...dial,heart,scene,pace};
    if(manner(one)===rest)return one;
  }
  return null;
}

// Speech longer than a couple of lines is shown a part at a time: whole sentences, up to about two lines each.
const PART=62;
export function voiceParts(text){
  const parts=[],pieces=[];
  for(const sentence of String(text||'').replace(/\s+/g,' ').trim().match(/[.!?…。！？]*[^.!?。！？…]+[.!?。！？…,"”’]*\s*/g)||[]){
    let piece='';
    for(const word of sentence.length>PART*1.5?sentence.match(/\S+\s*/g):[sentence]){
      if(piece&&(piece+word).trim().length>PART){pieces.push(piece);piece=''}
      piece+=word;
    }
    pieces.push(piece);
  }
  for(const piece of pieces)if(parts.length&&(parts.at(-1)+piece).trim().length<=PART)parts[parts.length-1]+=piece;else parts.push(piece);
  return parts.map(part=>part.trim());
}
