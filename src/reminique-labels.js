import { getLocale } from './i18n.js';

const L=(ko,en)=>getLocale()==='ko'?ko:en;
export const topicName=key=>({
  direction:L('영상 방향','Video orientation'),duration:L('영상 길이','Clip length'),
  sound:L('영상 소리 생성','Video audio generation'),medium:L('결과물 종류','Output type'),
  tempo:L('음악 빠르기','Music tempo'),imageShape:L('이미지 방향','Image orientation'),
  hair:L('캐릭터 머리색 변경','Character hair changes'),
  pickedImage:L('직접 고른 이미지 방향','Chosen image orientation'),
  pickedVideo:L('직접 고른 영상 방향','Chosen video orientation'),
})[key];
export const valueName=value=>({
  landscape:L('가로','Landscape'),portrait:L('세로','Portrait'),square:L('정사각형','Square'),
  withAudio:L('소리 켜짐','Audio on'),silent:L('소리 꺼짐','Audio off'),
  short:L('6초 이하','Up to 6s'),mediumLength:L('7~10초','7–10s'),long:L('11초 이상','11s or more'),
  slow:'< 90 BPM',moderate:'90–129 BPM',fast:'≥ 130 BPM',
  black:L('검은색','Black'),darkBrown:L('짙은 갈색','Dark brown'),brown:L('갈색','Brown'),
  blonde:L('금색','Blonde'),red:L('붉은색','Red'),gray:L('회색','Gray'),silver:L('은색','Silver'),
  null:L('혼합','Mixed'),
  image:L('이미지','Image'),video:L('영상','Video'),audio:L('오디오','Audio'),voice:L('음성','Voice'),
})[value]||'';
