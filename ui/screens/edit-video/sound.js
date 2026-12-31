import {chooseAudio} from '../../data/audio-assets.ts';
import {createVoiceMicrophone,microphoneProblem} from '../../../shared/voice-microphone.js';
import {videoEditMediaUrl,videoEditSoundGain,videoEditSoundSpan,videoEditSeconds as f} from '../../../shared/edit-video-state.js';
import {koEn as tr} from '../../../shared/i18n.js';

const clamp=(n,min,max)=>Math.min(max,Math.max(min,n));
const cents=n=>Math.round(n*100)/100;
const SHORTEST=.3;

/** The one sound laid over the film: bringing it in, saying it and hearing it (film.js draws its line). */
export class AddedSound {
  player=new Audio();
  known=new Map();
  /** A voice being recorded: where it began on the film (null until the microphone is open) and how loud it has been. */
  rec=null;
  /** Whether the ways to bring in another sound are open. */
  swapping=false;
  constructor(view){this.v=view}
  get w(){return this.v.w}
  get value(){return this.v.stage.draft.sound}
  get recording(){return !!this.rec&&!this.rec.done}
  get shown(){return !!(this.value||this.rec)}
  source(sound=this.value){return this.known.get(sound?.sourceId)?.source}
  name(sound=this.value){return this.source(sound)?.name.replace(/\.(mp3|wav|flac|m4a|aac|ogg|opus|webm)$/i,'')||''}
  keep(source){
    const entry={source,peaks:[]};
    this.known.set(source.id,entry);
    this.w.api.waveform(source,this.w.scope.signal).then(peaks=>{entry.peaks=peaks;this.w.paint()}).catch(()=>{});
  }
  /** A saved work, or an undo, names a sound this screen may not have read yet. */
  sync(){
    const id=this.value?.sourceId;
    if(!id||this.known.has(id))return;
    this.known.set(id,{peaks:[]});
    this.w.run(async()=>{
      try{this.keep((await this.w.api.request('/sources/'+id)).source);this.w.paint()}
      catch(error){this.known.delete(id);throw error}
    });
  }
  async take(input,patch){
    const w=this.w,source=await w.importSound(input);
    if(!source)return;
    this.keep(source);this.swapping=false;this.laid=performance.now();
    const {trim,sound,audio}=w.draft,end=trim.end??w.work.source.duration;
    // Beside the film's own voice it starts softer. A sound put in another's place keeps where and how it was heard.
    const beside=w.work.source.hasAudio&&!audio.muted;
    w.set('sound',{at:cents(clamp(this.v.time,trim.start,Math.max(trim.start,end-1))),gainDb:beside?-6:0,fadeIn:0,fadeOut:1.5,
      ...sound,...patch,sourceId:source.id,start:patch?.start||0,end:null});
  }
  async choose(){
    const w=this.w,owner=w.owner;
    // An autosave renews the work's record while the window is open: the open work is told by its owner.
    const sound=await chooseAudio({ctx:w.ctx,signal:owner.signal,get work(){return w.owner},get busy(){return !!w.locked}},
      {assetsTitle:tr('넣을 소리 고르기','Choose a sound'),search:tr('음악과 음성 검색','Search music and voices'),choose:tr('영상에 넣기','Lay it over the film'),
        empty:tr('자산에 아직 소리가 없습니다.','The Library has no sounds yet.'),loading:tr('불러오는 중','Loading')});
    if(sound&&w.owns(owner))await this.take({assetId:sound.id,name:sound.name});
  }
  /** Say it while the film plays: it lands where it was said. */
  async record(){
    const w=this.w,stage=this.v.stage,film=stage.media;
    if(w.locked||this.rec||!film)return;
    const {start,end}=w.draft.trim;
    if(stage.time<start||stage.time>(end??w.work.source.duration)-1)stage.seek(start);
    const rec=this.rec={at:null,peaks:[],owner:w.owner};
    rec.mic=(w.ctx.microphoneFactory||createVoiceMicrophone)({onState:state=>{if(this.rec===rec&&state.stopReason&&state.status==='processing')void this.finish()}});
    w.paint();
    try{
      await rec.mic.start();
      if(this.rec!==rec)return;
      const heard=performance.now();
      await film.play();
      if(this.rec!==rec)return;
      rec.at=stage.time-(performance.now()-heard)/1000;
      this.listen(rec);w.paint();
    }catch(error){
      if(this.rec!==rec)return;
      film.pause();this.drop();w.fail(Error(microphoneProblem(error)));
    }
  }
  listen(rec){
    const stream=rec.mic.getStream();
    if(!stream)return;
    const sound=rec.sound=new AudioContext(),ear=sound.createAnalyser(),wave=new Float32Array(ear.fftSize=2048);
    sound.createMediaStreamSource(stream).connect(ear);
    rec.timer=setInterval(()=>{
      ear.getFloatTimeDomainData(wave);
      rec.peaks.push(Math.min(1,Math.sqrt(wave.reduce((sum,n)=>sum+n*n,0)/wave.length)*4));
      rec.to=this.v.time;this.v.stage.wake();
    },60);
  }
  quiet(rec){clearInterval(rec.timer);rec.sound?.close();rec.sound=null}
  drop(){
    const rec=this.rec;
    if(!rec)return;
    this.rec=null;this.quiet(rec);rec.mic.dispose();this.w.paint();
  }
  async finish(){
    const rec=this.rec,w=this.w;
    if(!rec||rec.done)return;
    if(rec.at===null)return this.drop();
    rec.done=true;this.quiet(rec);this.v.stage.media?.pause();
    try{
      const made=await rec.mic.stop();
      if(!made||!w.owns(rec.owner))return;
      const file=new File([made.file],tr('녹음 ','Recording ')+f(made.duration)+tr('초',' s')+'.wav',{type:'audio/wav'});
      await this.take(file,{at:cents(Math.max(0,rec.at)),start:cents(Math.max(0,-rec.at)),gainDb:0,fadeIn:0,fadeOut:0});
    }catch(error){if(w.owns(rec.owner))w.fail(Error(microphoneProblem(error)))}
    finally{if(this.rec===rec)this.drop()}
  }
  stop(){this.drop();this.player.pause();this.player.removeAttribute('src')}
  /** Follows the film: `time` is where it stands, `on` whether it is playing the edit. */
  tick(time,start,end,on){
    const sound=this.value,source=this.source(sound),p=this.player;
    const url=videoEditMediaUrl(source?.url);
    if(url&&p.getAttribute('src')!==url)p.setAttribute('src',url);
    const span=source&&!this.rec?videoEditSoundSpan(sound,source.duration,start,end):null;
    if(!on||!url||!span||time<span.from||time>=span.to){if(!p.paused)p.pause();return}
    p.volume=clamp(videoEditSoundGain(sound,span,time),0,1);
    const place=span.file+time-span.from;
    if(!p.seeking&&Math.abs(p.currentTime-place)>.16)p.currentTime=place;
    if(p.paused)p.play().catch(()=>{});
  }
  /** Where the line ends on the film. */
  end(sound=this.value){
    const film=this.w.work.source.duration,length=this.source(sound)?.duration;
    return length?Math.min(film,sound.at+Math.min(sound.end??length,length)-sound.start):film;
  }
  /** What a hand on the line does, by so many seconds: its body moves it, its ends cut it. */
  dragged(before,key,by){
    const film=this.w.work.source.duration,length=this.source(before)?.duration||film,to=this.end(before);
    if(key==='sound-start'){
      const cut=clamp(by,Math.max(-before.at,-before.start),to-before.at-SHORTEST);
      return {...before,at:cents(before.at+cut),start:cents(before.start+cut)};
    }
    if(key==='sound-end'){
      const end=before.start+clamp(to+by,before.at+SHORTEST,film)-before.at;
      return {...before,end:end>=length-.01?null:cents(end)};
    }
    return {...before,at:cents(clamp(before.at+by,0,film-SHORTEST))};
  }
}
