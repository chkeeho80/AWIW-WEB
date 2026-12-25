import {LitElement,css,html,nothing} from 'lit';
import {createRef,ref} from 'lit/directives/ref.js';
import type {HomeKind,LyricLine,Lyrics} from '../../data/home.ts';
import {original} from '../../data/library-media.ts';
import {base,emit,motionReduced} from '../../parts/base.ts';
import {clamp} from './light.ts';
import {loudAt,type SoundBody,type Spot} from './sound-body.ts';
import type {Loudness} from './sounds.ts';
import {tr} from './text.ts';

/** The stage a sound is drawn on: the sky, which knows its own size and the page's zoom. */
type Stage={width:number;height:number;layer(canvas:HTMLCanvasElement):CanvasRenderingContext2D};
/** An opened sound: what it looks like, what it sings or says, and where in the sky it came from. */
export type Heard={body:SoundBody;loudness:Loudness;line:string;lyrics?:Lyrics|null;from?:Spot&{opacity:number};late?:number};

/**
 * When each word of a spoken text is heard, told from its share of the letters and of the time that is not silent:
 * nobody has aligned these words with the voice.
 */
function spokenLine(text:string,{peaks,seconds}:Loudness):LyricLine{
  const heard=[0];
  for(const peak of peaks)heard.push(heard.at(-1)!+(peak>.08?1:0));
  const words=text.split(/\s+/).filter(Boolean),letters=words.join('').length,all=heard.at(-1)!,step=seconds/peaks.length;
  let count=0;
  return {text,start:0,end:seconds,words:words.map(word=>{
    const from=count/letters*all,to=(count+=word.length)/letters*all;
    return {text:word,start:Math.max(0,heard.findIndex(value=>value>from)-1)*step,end:heard.findIndex(value=>value>=to-1e-6)*step};
  })};
}

/**
 * A sound played in its own shape: it grows from its place in the sky to the middle, and shrinks back when `open` ends.
 * A place on a galaxy's arm jumps there, and so does a word. A song's lyrics run like karaoke.
 */
class HomePlayer extends LitElement {
  static override properties={asset:{},kind:{},heard:{attribute:false},stage:{attribute:false},open:{type:Boolean},under:{type:Boolean},time:{state:true},playing:{state:true}};
  declare asset:string;
  declare kind:HomeKind|'audio';
  declare heard:Heard;
  declare stage:Stage;
  declare open:boolean;
  /** The sentence it was made from stands above it. */
  declare under:boolean;
  declare private time:number;
  declare private playing:boolean;
  private audio=createRef<HTMLAudioElement>();
  private canvas=createRef<HTMLCanvasElement>();
  private g?:CanvasRenderingContext2D;
  private size='';
  private frame=0;
  private last=0;
  private grown=0;
  private loud=0;
  private spot?:Spot;
  private said?:{line:string;words:LyricLine};
  private life?:AbortController;
  constructor(){super();this.open=true;this.under=false;this.time=0;this.playing=false}
  override connectedCallback(){
    super.connectedCallback();
    this.life=new AbortController();
    document.addEventListener('keydown',event=>{
      if(event.key!==' '||!this.open||(event.composedPath()[0] as Element).matches?.('button,input,textarea,[contenteditable]'))return;
      event.preventDefault();this.toggle();
    },{signal:this.life.signal});
    this.frame=requestAnimationFrame(this.draw);
  }
  override disconnectedCallback(){super.disconnectedCallback();this.life!.abort();cancelAnimationFrame(this.frame);this.pause()}
  protected override firstUpdated(){void this.play()}
  get media(){return this.audio.value!}
  /** The browser may refuse sound before the first touch; the play button is there for that. */
  play(){return this.media.play().catch(()=>{})}
  pause(){this.media?.pause()}
  private toggle(){if(this.playing)this.pause();else void this.play()}
  private get length(){return this.audio.value?.duration||this.heard.loudness.seconds}
  private jump(seconds:number){this.media.currentTime=seconds;void this.play()}

  private draw=(now:number)=>{
    this.frame=requestAnimationFrame(this.draw);
    const {stage,heard,media}=this,canvas=this.canvas.value;
    if(!canvas||!media||document.hidden)return;
    const size=`${stage.width} ${stage.height}`,step=Math.min(50,now-(this.last||now))/16.7,{from,body,loudness}=heard;
    this.last=now;
    if(size!==this.size){this.g=stage.layer(canvas);this.size=size;}
    this.grown=!from||motionReduced()?Number(this.open):this.grown+(Number(this.open)-this.grown)*.085*step;
    if(!this.open&&this.grown<.004){cancelAnimationFrame(this.frame);emit(this,'settled');return;}
    const g=this.g!,to=body.place(stage.width,stage.height,this.under),k=this.grown,at=media.currentTime,part=at/this.length;
    const between=(a:number,b:number)=>a+(b-a)*k;
    this.spot=from?{unit:to.unit,x:between(from.x,to.x),y:between(from.y,to.y),scale:between(from.scale,to.scale)}:to;
    this.loud+=((media.paused?0:loudAt(loudness.peaks,part))-this.loud)*Math.min(1,.3*step);
    this.time=at;
    g.clearRect(0,0,stage.width,stage.height);
    g.globalCompositeOperation='lighter';
    body.draw(g,this.spot,from?Math.max(from.opacity,k):1,this.clock(now),{at,part,loud:this.loud});
    g.globalAlpha=1;g.globalCompositeOperation='source-over';
  };
  /** The sky's own time, so a sound opens as it was turning; a landed one goes on from where its dots gathered. */
  private clock(now:number){return now/1000-(this.heard.late??0)}
  private partAt({clientX,clientY}:MouseEvent){
    const {left,top,width}=this.canvas.value!.getBoundingClientRect(),zoom=width/this.stage.width;
    return this.spot&&this.heard.body.partAt?.((clientX-left)/zoom,(clientY-top)/zoom,this.spot,this.clock(performance.now()));
  }
  private touch(event:MouseEvent){
    const part=this.partAt(event);
    if(part===undefined)emit(this,'away');
    else this.jump(part*this.length);
  }
  private point(event:PointerEvent){this.canvas.value!.style.cursor=this.partAt(event)===undefined?'':'pointer'}

  /**
   * The words of a line, each filling in as it is heard. The aligner splits words more finely than they are written (a
   * Korean particle comes as its own piece), so the pieces are laid back into the line as written, with its own spaces.
   */
  private filling(line:LyricLine){
    let at=0;
    const pieces=(line.words?.length?line.words:[line]).map(({text,start,end})=>{
      const found=line.text.indexOf(text,at),sung=clamp((this.time-start)/Math.max(.05,end-start))*100;
      const between=found<0?' ':line.text.slice(at,found);
      if(found>=0)at=found+text.length;
      return html`${between}<span style="--sung:${sung.toFixed(1)}%" @click=${()=>this.jump(start)}>${text}</span>`;
    });
    return html`${pieces}${line.text.slice(at)}`;
  }
  private words(){
    const {time,kind,heard:{line,lyrics,loudness}}=this,lines=lyrics?.lines;
    if(kind==='voice'&&line){
      if(this.said?.line!==line)this.said={line,words:spokenLine(line,loudness)};
      return html`<p class="said ${line.length>180?'long':''}">${this.filling(this.said.words)}</p>`;
    }
    if(!lines?.length)return line?html`<p class="said title">${line}</p>`:nothing;
    if(!lyrics!.timed)return html`<div class="lyrics plain">${lines.map((line,i)=>html`${
      line.section&&line.section!==lines[i-1]?.section?html`<i>${line.section}</i>`:nothing}<p>${line.text}</p>`)}</div>`;
    const at=lines.filter(line=>line.start<=time+.05).length-1,now=lines[at];
    const moved=at%2?'moved odd':'moved';
    return html`<div class="lyrics ${moved}"><i>${lines[Math.max(0,at)]!.section}</i>
      <p>${lines[at-1]?.text}</p><p class="now">${now?this.filling(now):nothing}</p><p>${lines[at+1]?.text}</p></div>`;
  }
  protected override render(){
    const {open,playing}=this,follow=()=>{this.playing=!this.media.paused};
    return html`${this.heard.from?html`<div class="shade ${open?'in':''}"></div>`:nothing}
      <canvas ${ref(this.canvas)} @click=${this.touch} @pointermove=${this.point}></canvas>
      <div class="info ${open?'in':''}">${this.words()}<slot name="about"></slot>
        <div class="row"><button type="button" @click=${this.toggle}>${tr(playing?'pause':'play')}</button><slot name="links"></slot></div></div>
      <audio ${ref(this.audio)} src=${original(this.asset)} preload="auto" @play=${follow} @pause=${follow} @ended=${follow}></audio>`;
  }
  static override styles=[base,css`
    :host{position:absolute;inset:0;font:inherit}
    audio{display:none}
    canvas{position:absolute;inset:0;width:100%;height:100%}
    .shade{position:absolute;inset:0;background:var(--color-home-veil);backdrop-filter:blur(10px);opacity:0;transition:opacity .7s}
    .shade.in{opacity:1}
    @starting-style{.shade.in{opacity:0}.info.in{opacity:0;transform:translateY(14px)}}
    .info{position:absolute;left:0;right:0;bottom:calc(60px*var(--unit));display:flex;flex-direction:column;align-items:center;gap:calc(14px*var(--unit));text-align:center;pointer-events:none;
      opacity:0;transform:translateY(14px);transition:opacity .3s,transform .5s var(--ease-home)}
    .info.in{opacity:1;transform:none;transition:opacity .6s .25s,transform .8s .25s var(--ease-home)}
    .in :is(button,span,.plain,.long,slot){pointer-events:auto}
    .row{display:flex;align-items:center;gap:28px;font-size:var(--font-size-home-word)}
    button{border:0;border-bottom:1px solid;background:none;padding:2px 0;color:var(--light);font:inherit;cursor:pointer}
    button:hover{color:var(--color-home-ink)}
    p{margin:0}
    span{cursor:pointer;background:linear-gradient(90deg,var(--light) var(--sung),var(--unsung) var(--sung));background-clip:text;color:transparent}
    .said{--unsung:color-mix(in srgb,var(--color-home-lyric) 55%,transparent);max-width:min(calc(1100px*var(--unit)),84%);color:var(--unsung);font-size:var(--font-size-home-heard);
      font-weight:650;line-height:1.45;letter-spacing:-.02em;word-break:keep-all;text-wrap:balance}
    .title{color:var(--color-home-ink)}
    .long{max-height:calc(230px*var(--unit));overflow:auto;scrollbar-width:thin;font-size:var(--font-size-home-spoken);text-wrap:wrap}
    .lyrics{width:min(56vw,calc(820px*var(--unit)))}
    .lyrics i{display:block;min-height:1.3em;font-style:normal;font-size:var(--font-size-home-section);letter-spacing:.16em;color:color-mix(in srgb,var(--light) 75%,transparent)}
    .lyrics p{line-height:1.45;min-height:1.45em;font-size:var(--font-size-home-lyric);color:color-mix(in srgb,var(--color-home-lyric) 30%,transparent)}
    .lyrics .now{--unsung:color-mix(in srgb,var(--color-home-lyric) 55%,transparent);font-size:var(--font-size-home-heard);font-weight:650;letter-spacing:-.02em;margin:calc(4px*var(--unit)) 0;color:var(--unsung)}
    .moved p{animation:line .45s var(--ease-home)}
    .odd p{animation-name:line-again}
    @keyframes line{from{transform:translateY(.6em);opacity:.2}}
    @keyframes line-again{from{transform:translateY(.6em);opacity:.2}}
    .plain{max-height:calc(190px*var(--unit));overflow:auto;scrollbar-width:thin}
    .plain p{color:color-mix(in srgb,var(--color-home-lyric) 75%,transparent)}
    .plain i{margin-top:calc(10px*var(--unit))}
    :host-context([data-motion=reduced]) .moved p{animation:none}
    :host-context([data-motion=reduced]) :is(.shade,.info){transition:none}
  `];
}
customElements.define('awiw-home-player',HomePlayer);
declare global{interface HTMLElementTagNameMap{'awiw-home-player':HomePlayer}}
