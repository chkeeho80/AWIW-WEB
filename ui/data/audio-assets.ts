import {koEn as k} from '../../shared/i18n.js';
import {selectedAsset,type ChooseAsset} from './creation-context.ts';
import {soundLabel} from './library-tracks.ts';

// Create and Edit use the app's library picker. A result belongs only to the work that opened it.
export async function chooseAudio(session:{ctx:{chooseAsset:ChooseAsset};work:object;signal:AbortSignal;busy:boolean},labels:Record<string,string>){
  const {work,signal}=session;
  if(signal.aborted||session.busy)return;
  const words:Record<string,string>={
    useThis:labels.choose,assetsDescription:k('음악이나 음성을 골라 주세요.','Choose a music or voice recording.'),
    choosing:k('음원 여는 중…','Opening audio…'),
    noMatches:k('조건에 맞는 음원이 없어요.','No matching audio.'),
    pageEmpty:k('이 페이지에는 사용할 수 있는 음원이 없어요.','No available audio on this page.'),
    ...labels,loadFailed:k('음원을 불러오지 못했어요.','Could not load audio.'),openFailed:k('음원을 열지 못했어요.','Could not open audio.'),
  };
  const choice=await session.ctx.chooseAsset({mediaType:'audio',words:key=>words[key]});
  if(!choice||signal.aborted||session.work!==work||session.busy)return;
  const sound=selectedAsset(choice,'audio');
  return sound&&{id:sound.id,name:soundLabel(sound)};
}
