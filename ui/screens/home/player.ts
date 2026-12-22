import {LitElement,css,html,nothing,svg} from 'lit';
import {createRef,ref} from 'lit/directives/ref.js';
import {waveformPaths} from '../../../shared/gallery-audio-waveforms.js';
import {original} from '../../data/library-media.ts';
import {waveform} from '../../data/library-tracks.ts';
import type {LyricLine,Lyrics} from '../../data/home.ts';
import {base,emit} from '../../parts/base.ts';
import {clamp,hash,seeded} from './light.ts';
import {tr} from './text.ts';

/** A calm made-up shape for a sound whose loudness has not been read, or cannot be. */
export function calmPeaks(assetId:string){
  const seed=hash(assetId)%97,random=seeded(seed);
  return Array.from({length:160},(_,i)=>.18+.5*Math.abs(Math.sin(i*.12+seed))*(.6+.4*random()));
}
/** How loud a sound is along its length, the loudest point being 1. */
export async function soundPeaks(assetId:string,signal:AbortSignal){
  try{
    const {peaks}=await waveform(assetId,signal),top=Math.max(...peaks);
    if(top>0)return peaks.map(value=>Math.max(.04,value/top));
  }catch{/* The calm shape stands in. */}
  return calmPeaks(assetId);
}

const words=(line:LyricLine)=>line.words?.length?line.words:[line];
/**
 * The words of a line, each filling in as it is sung. The aligner splits words more finely than they are written (a
 * Korean particle comes as its own piece), so the pieces are laid back into the line as written, with its own spaces.
 */
function sungLine(line:LyricLine,time:number){
  let at=0;
  const pieces=words(line).map(({text,start,end})=>{
    const found=line.text.indexOf(text,at),sung=clamp((time-start)/Math.max(.05,end-start))*100;
    const between=found<0?' ':line.text.slice(at,found);
    if(found>=0)at=found+text.length;
    return html`${between}<span style="--sung:${sung.toFixed(1)}%">${text}</span>`;
  });
  return html`${pieces}${line.text.slice(at)}`;
}

/** A sound in a waveform that lights up as it plays; touch it to jump. A song's lyrics run under it like karaoke. */
class HomePlayer extends LitElement {
  static override properties={asset:{},peaks:{attribute:false},lyrics:{attribute:false},time:{state:true},playing:{state:true}};
  declare asset:string;
  declare peaks:number[];
  declare lyrics:Lyrics|null|undefined;
  declare private time:number;
  declare private playing:boolean;
  private audio=createRef<HTMLAudioElement>();
  private frame=0;
  constructor(){super();this.time=0;this.playing=false}
  override disconnectedCallback(){super.disconnectedCallback();cancelAnimationFrame(this.frame);this.pause()}
  protected override firstUpdated(){void this.play()}
  get media(){return this.audio.value!}
  /** The browser may refuse sound before the first touch; the play button is there for that. */
  play(){return this.media.play().catch(()=>{})}
  pause(){this.media?.pause()}

  private follow=()=>{
    cancelAnimationFrame(this.frame);
    const {currentTime,paused}=this.media;
    this.time=currentTime;this.playing=!paused;
    if(!paused&&this.lyrics?.timed)this.frame=requestAnimationFrame(this.follow);
  };
  private jump(event:PointerEvent){
    const {left,width}=(event.currentTarget as Element).getBoundingClientRect(),{media}=this;
    if(!media.duration)return;
    media.currentTime=clamp((event.clientX-left)/width)*media.duration;
    void this.play();
  }
  private words(){
    const {lyrics,time}=this,lines=lyrics?.lines;
    if(!lines?.length)return nothing;
    if(!lyrics!.timed)return html`<div class="lyrics plain">${lines.map((line,i)=>html`${
      line.section&&line.section!==lines[i-1]?.section?html`<i>${line.section}</i>`:nothing}<p>${line.text}</p>`)}</div>`;
    const at=lines.filter(line=>line.start<=time+.05).length-1,now=lines[at];
    const moved=at%2?'moved odd':'moved';
    return html`<div class="lyrics ${moved}"><i>${lines[Math.max(0,at)]!.section}</i>
      <p>${lines[at-1]?.text}</p><p class="now">${now?sungLine(now,time):nothing}</p><p>${lines[at+1]?.text}</p></div>`;
  }
  protected override render(){
    const played=this.time/(this.audio.value?.duration||1)*100;
    const wave=svg`${waveformPaths(this.peaks,1000,100,.9,24).reverse().map(({d,alpha})=>
      svg`<path d=${d} style="opacity:${alpha}" vector-effect="non-scaling-stroke"/>`)}`;
    return html`<div class="player">
      <button type="button" class=${this.playing?'playing':''} aria-label=${tr(this.playing?'pause':'play')} @click=${()=>this.playing?this.pause():this.play()}><i></i></button>
      <div class="wave" @click=${this.jump}><svg viewBox="0 0 1000 100" preserveAspectRatio="none">${wave}</svg>
        <div class="played" style="--played:${played.toFixed(2)}%"><svg viewBox="0 0 1000 100" preserveAspectRatio="none">${wave}</svg></div></div>
      <audio ${ref(this.audio)} src=${original(this.asset)} preload="auto" @play=${this.follow} @pause=${this.follow} @timeupdate=${this.follow}
        @seeked=${this.follow} @loadedmetadata=${this.follow} @ended=${()=>{this.follow();emit(this,'played',null)}}></audio>
    </div>${this.words()}`;
  }
  static override styles=[base,css`
    :host{display:flex;flex-direction:column;align-items:center;gap:14px;font:inherit}
    .player{display:grid;grid-template-columns:auto 1fr;align-items:center;gap:calc(22px*var(--unit));width:var(--player-width,min(50vw,calc(760px*var(--unit))))}
    audio{display:none}
    button{position:relative;width:calc(58px*var(--unit));height:calc(58px*var(--unit));border-radius:50%;padding:0;cursor:pointer;
      border:1px solid color-mix(in srgb,var(--light) 55%,transparent);filter:drop-shadow(0 0 15px color-mix(in srgb,var(--light) 25%,transparent));transition:transform .3s var(--ease-home),filter .3s;
      background:radial-gradient(circle,color-mix(in srgb,var(--light) 22%,transparent),color-mix(in srgb,var(--light) 6%,transparent))}
    button:hover{transform:scale(1.06);filter:drop-shadow(0 0 22px color-mix(in srgb,var(--light) 40%,transparent))}
    button i{position:absolute;left:54%;top:50%;transform:translate(-50%,-50%);width:calc(15px*var(--unit));height:calc(18px*var(--unit));
      background:var(--light);clip-path:polygon(0 0,100% 50%,0 100%)}
    .playing i{left:50%;width:calc(14px*var(--unit));clip-path:polygon(0 0,36% 0,36% 100%,0 100%,0 0,64% 0,100% 0,100% 100%,64% 100%,64% 0)}
    .wave{position:relative;height:var(--wave-height,calc(150px*var(--unit)));cursor:pointer}
    svg{position:absolute;inset:0;width:100%;height:100%}
    path{fill:none;stroke:color-mix(in srgb,var(--light) 32%,transparent);stroke-width:1.6px;stroke-linejoin:round}
    .played{position:absolute;inset:0;clip-path:inset(0 calc(100% - var(--played)) 0 0);transition:clip-path .25s linear}
    .played path{stroke:var(--light);stroke-width:2px;filter:drop-shadow(0 0 5px color-mix(in srgb,var(--light) 70%,transparent))}
    .lyrics{width:var(--lyrics-width,min(56vw,calc(820px*var(--unit))));text-align:center;margin:calc(6px*var(--unit)) 0 calc(4px*var(--unit))}
    .lyrics i{display:block;min-height:1.3em;font-style:normal;font-size:var(--font-size-home-section);letter-spacing:.16em;color:color-mix(in srgb,var(--light) 75%,transparent)}
    p{margin:0;line-height:1.45;min-height:1.45em;font-size:var(--font-size-home-lyric);color:color-mix(in srgb,var(--color-home-lyric) 30%,transparent)}
    .now{--unsung:color-mix(in srgb,var(--color-home-lyric) 55%,transparent);font-size:var(--font-size-home-field);margin:calc(4px*var(--unit)) 0;color:var(--unsung)}
    .now span{background:linear-gradient(90deg,var(--light) var(--sung),var(--unsung) var(--sung));background-clip:text;color:transparent}
    .moved p{animation:line .45s var(--ease-home)}
    .odd p{animation-name:line-again}
    @keyframes line{from{transform:translateY(.6em);opacity:.2}}
    @keyframes line-again{from{transform:translateY(.6em);opacity:.2}}
    .plain{max-height:calc(190px*var(--unit));overflow:auto;scrollbar-width:thin}
    .plain p{color:color-mix(in srgb,var(--color-home-lyric) 75%,transparent)}
    .plain i{margin-top:calc(10px*var(--unit))}
    :host-context([data-motion=reduced]) .moved p{animation:none}
  `];
}
customElements.define('awiw-home-player',HomePlayer);
declare global{interface HTMLElementTagNameMap{'awiw-home-player':HomePlayer}}
