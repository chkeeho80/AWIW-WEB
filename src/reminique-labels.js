import { getLocale } from '../shared/i18n.js';
import { styleFields, styleValues } from '../shared/reminique-style-fields.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
export function reasonLabel({topic,value,action,cause}) {
  const what=topic?topicName(topic)+' · '+valueName(value):action==='delete'?L('삭제','Deletion'):L('다시 만들기','Retry');
  const why=({
    space:L('공간 확보','Free up space'),duplicate:L('중복 정리','Remove duplicates'),
    finished:L('작업 종료','Project finished'),defect:L('재생 품질 문제','Playback issue'),
    shorts:L('쇼츠·릴스용','Shorts or Reels'),brief:L('의뢰 조건','Client request'),
    trial:L('실험용','Experiment'),personal:L('평소에도 선호','Personal preference'),
    avoid:L('선호하지 않음','Not preferred'),mismatch:L('지난 영상에서 아쉬웠던 길이','Length did not work for a previous clip'),
    corrected:L('정정된 이전 판단','Earlier feedback corrected'),
  })[cause];
  return {what,why};
}
export const topicName=key=>Object.hasOwn(styleFields,key)?L(styleFields[key].ko,styleFields[key].en):({
  direction:L('영상 방향','Video orientation'),duration:L('영상 길이','Clip length'),
  sound:L('영상 소리 생성','Video audio generation'),medium:L('결과물 종류','Output type'),
  tempo:L('음악 빠르기','Music tempo'),imageShape:L('이미지 방향','Image orientation'),
  hair:L('캐릭터 머리색 변경','Character hair changes'),
  pickedImage:L('직접 고른 이미지 방향','Chosen image orientation'),
  pickedVideo:L('직접 고른 영상 방향','Chosen video orientation'),
})[key];
export const valueName=value=>Object.hasOwn(styleValues,value)?L(...styleValues[value]):({
  landscape:L('가로','Landscape'),portrait:L('세로','Portrait'),square:L('정사각형','Square'),
  withAudio:L('소리 켜짐','Audio on'),silent:L('소리 꺼짐','Audio off'),
  short:L('6초 이하','Up to 6s'),mediumLength:L('7~10초','7–10s'),long:L('11초 이상','11s or more'),
  slow:'< 90 BPM',moderate:'90–129 BPM',fast:'≥ 130 BPM',
  black:L('검은색','Black'),darkBrown:L('짙은 갈색','Dark brown'),brown:L('갈색','Brown'),
  blonde:L('금색','Blonde'),red:L('붉은색','Red'),gray:L('회색','Gray'),silver:L('은색','Silver'),
  null:L('혼합','Mixed'),
  image:L('이미지','Image'),video:L('영상','Video'),audio:L('오디오','Audio'),voice:L('음성','Voice'),
})[value]||'';
