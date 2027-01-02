// The light of the intro, one frame at a time: a moving AVIF has no player, so its frames are taken out by their number.
import {INTRO} from '../../../shared/video-intro.js';
import {openIntroLight} from '../../data/edit-video.js';

export class IntroLight{
  shown=-1;wanted=-1;busy=false;
  /** Paints the light as it is `time` seconds after the beginning. Frames asked for meanwhile are passed over but the last. */
  async paint(canvas,time){
    if(this.canvas!==canvas){this.canvas=canvas;this.shown=-1}
    this.wanted=time;
    if(this.busy||this.failed)return;
    this.busy=true;
    try{
      this.decoder??=await openIntroLight();
      const {frameCount}=this.decoder.tracks.selectedTrack,number=()=>Math.min(frameCount-1,Math.floor(this.wanted/INTRO.seconds*frameCount));
      while(this.shown!==number()){
        const frameIndex=number(),{image}=await this.decoder.decode({frameIndex}),{canvas:at}=this;
        at.getContext('2d').drawImage(image,0,0,at.width,at.height);image.close();
        this.shown=frameIndex;at.dataset.frame=frameIndex;
      }
    }catch{this.failed=true;/* Without the light the film still comes up out of black; the export draws its own. */}
    finally{this.busy=false}
  }
}
