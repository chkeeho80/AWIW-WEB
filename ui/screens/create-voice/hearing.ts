// One sound is heard at a time, wherever on the screen it was pressed: a voice on the stage, a kept voice in the list,
// the sound to take down. The player itself is drawn once by the screen (audio[data-voice-audio]).
export class Hearing{
  /** What is heard now, by the name it was pressed under, and the words it says. */
  playing='';
  text='';
  private find:()=>ShadowRoot;
  private repaint:()=>void;
  private failed:()=>void;
  constructor(find:()=>ShadowRoot,repaint:()=>void,failed:()=>void){this.find=find;this.repaint=repaint;this.failed=failed}
  get audio(){return this.find().querySelector<HTMLAudioElement>('audio[data-voice-audio]')}
  /** How far it is, from 0 to 1. */
  get at(){const audio=this.audio;return this.playing&&audio?.duration?audio.currentTime/audio.duration:0}
  play(id:string,url:string,text=''){
    const audio=this.audio;if(!audio||!url)return;
    this.playing=id;this.text=text;audio.src=url;
    audio.play().catch(e=>{if((e as Error).name!=='AbortError')this.broke()});this.repaint();
  }
  toggle(id:string,url:string,text=''){if(this.playing===id)this.stop();else this.play(id,url,text)}
  /** On the sound itself a press goes to that moment (0 to 1); beside it, or from the keyboard, it stops. */
  press(id:string,url:string,text:string,moment:number){
    const audio=this.audio;
    if(this.playing===id&&audio?.duration&&moment>=0&&moment<=1)audio.currentTime=moment*audio.duration;else this.toggle(id,url,text);
  }
  step(e:KeyboardEvent,id:string){
    const by={ArrowLeft:-1,ArrowRight:1}[e.key],audio=this.audio;
    if(by&&this.playing===id&&audio){e.preventDefault();e.stopPropagation();audio.currentTime+=by}
  }
  broke=()=>{if(this.playing){this.stop();this.failed()}};
  stop=()=>{
    if(!this.playing)return;
    this.playing='';this.text='';this.audio?.pause();this.repaint();
  };
}
