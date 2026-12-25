import {videoEditMediaUrl} from '../../../shared/edit-video-state.js';

const HEIGHT=160,KEEP=300;
/** The frames of the film: a second, muted decoder fetches those the film asks for, the ones first asked for first. */
export class Frames {
  kept=new Map();wanted=[];
  constructor(changed){this.changed=changed}
  open(source,signal){
    this.kept=new Map();this.wanted=[];this.reading=null;
    this.fps=source.fps||30;this.duration=source.duration;
    const video=this.video=document.createElement('video');
    video.muted=true;video.playsInline=true;video.preload='auto';
    video.addEventListener('loadedmetadata',()=>{this.ready=video;this.next()},{once:true,signal});
    video.addEventListener('seeked',()=>{
      const frame=document.createElement('canvas');
      frame.height=HEIGHT;frame.width=Math.max(1,Math.round(HEIGHT*video.videoWidth/video.videoHeight));
      frame.getContext('2d').drawImage(video,0,0,frame.width,frame.height);
      this.kept.set(this.reading,{frame,born:performance.now()});
      if(this.kept.size>KEEP)this.kept.delete(this.kept.keys().next().value);
      this.reading=null;this.changed();this.next();
    },{signal});
    signal.addEventListener('abort',()=>{video.removeAttribute('src');video.load();if(this.video===video)this.video=this.ready=null},{once:true});
    video.src=videoEditMediaUrl(source.url);
  }
  /** The kept frame nearest to `time`; one farther than half a `span` is used until the right one is here. */
  at(time,span){
    const key=Math.round(time*this.fps);
    let best=null,away=Infinity;
    for(const [n,item] of this.kept){const d=Math.abs(n-key);if(d<away){away=d;best=item}}
    if(away>Math.max(.5,span*this.fps/2))this.wanted.push(key);
    return best;
  }
  /** Asks anew each time the film is drawn: what is no longer in sight is not fetched. */
  forget(){this.wanted=[]}
  next(){
    if(!this.ready||this.reading!==null||!this.wanted.length)return;
    this.reading=this.wanted.shift();
    this.ready.currentTime=Math.min(Math.max(0,this.duration-.02),(this.reading+.25)/this.fps);
  }
}
