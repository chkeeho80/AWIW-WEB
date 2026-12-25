import {html,nothing} from 'lit';
import {musicStyles,musicStyleName,musicThemeIdeas,musicThemeIdeaValues} from '../../../shared/music-writing-materials.js';
import {hasLyrics} from '../../../shared/music-writing-rules.js';
import {getLocale,koEn as k} from '../../../shared/i18n.js';
import {STORY_SOUND} from '../../data/music-stories.ts';
import type {MusicSession} from '../../data/create-music.ts';

type Story={id:string;title:string;hook:string;from:string;tint:string;disabled?:boolean;take:()=>void};
type PlanHost={s:MusicSession;repaint:()=>void;toNotebook:()=>void;write:()=>void;setUp:()=>void;leaveShelf:()=>void;openShelf:()=>void};
const SIDE=5,SIDES=Math.ceil(musicThemeIdeas.length/SIDE);
// Each story has its place on the record, from the edge inwards; the needle's angle follows from the arm's length and pivot.
const ring=(i:number)=>.425-i*.046;
const needle=(radius:number)=>49.9-Math.acos((.918-radius*radius)/.8964)*180/Math.PI;
export const sungLines=(lyrics='')=>lyrics.split('\n').filter(line=>line.trim()&&!/^\s*\[[^\]]*\]\s*$/.test(line));

/** Before a song is there: the record, and beside it what it will be about — the stories, the chosen one, its lyrics. */
export class SongPlan{
  private aim=-1;
  private side=Math.floor(Math.random()*SIDES);
  private told=false;
  /** The lyrics that were there when a story was chosen: they belong to another one. */
  private over?:string;
  private host:PlanHost;
  constructor(host:PlanHost){this.host=host}
  clear(){this.aim=-1;this.told=false;this.over=undefined}
  /** The colour of the story under the pointer. */
  get tint(){return this.stories()[this.aim]?.tint}
  private get news(){return this.host.s.writing.stories?.candidates?.filter(c=>this.host.s.writing.usable(c))||[]}
  private stories():Story[]{
    const {s}=this.host,a=s.writing;
    if(this.told&&this.news.length)return this.news.map(c=>({id:c.id,title:c.title||c.materials?.theme||'',hook:c.materials?.keyphrase||'',from:a.credit(a.stories)||'',tint:'',disabled:a.busy,take:()=>{
      if(a.touched&&!confirm(k('지금 가사를 이 이야기의 가사로 바꿀까요?','Replace your lyrics with the lyrics of this story?')))return;
      if(hasLyrics(c)?!a.apply(c,true):(void a.start('draft',c),false))return;
      this.leave();
    }}));
    return Array.from({length:SIDE},(_,i)=>musicThemeIdeas[(this.side*SIDE+i)%musicThemeIdeas.length]).map(item=>{
      const [preset]=STORY_SOUND[item.id];
      return {id:item.id,title:getLocale()==='ko'?item.ko:item.en,hook:musicThemeIdeaValues(item.id,s.work.materials.language).keyphrase,tint:preset,
        from:musicStyleName(musicStyles.find(x=>x.id===preset)),take:()=>{s.story(item.id);this.over=s.draft.lyrics;this.leave()}};
    });
  }
  private leave(){this.aim=-1;this.host.leaveShelf()}
  private look(aim:number){this.aim=aim;this.host.repaint()}
  private next(){
    this.aim=-1;
    if(this.told)this.told=false;
    else{this.side=(this.side+1)%SIDES;this.told=!this.side&&!!this.news.length}
    this.host.repaint();
  }
  private ask(){
    const a=this.host.s.writing;
    if(!a.ready){this.host.setUp();return}
    this.told=true;void a.start('ideas');
  }
  record(label:string,listing:boolean){
    const on=listing?this.aim:-1,{s}=this.host;
    return html`<div class="turntable" data-lean ?data-aim=${on>=0} style="--needle:${needle(ring(Math.max(0,on)))}deg" ?data-spinning=${!!s.running||s.sending} aria-hidden="true">
      <div class="vinyl"><i class="gleam"></i><div class="grooves">${listing?Array.from({length:SIDE},(_,i)=>html`<i style="--r:${ring(i)}" ?data-on=${on===i}></i>`):nothing}</div><i class="sheen"></i><div class="label">${label}</div></div>
      <svg class="arm" viewBox="0 0 60 200"><circle cx="30" cy="13" r="12"/><circle cx="30" cy="13" r="5"/>
        <path d="M30 14L48 122Q50 136 39 162" fill="none" stroke="currentColor" stroke-width="3"/><rect x="29" y="160" width="17" height="27" rx="3" transform="rotate(20 37 164)"/></svg>
    </div>`;
  }
  private list(){
    const {s}=this.host,a=s.writing,thinking=a.active?.kind==='ideas'||a.pending,failed=this.told&&a.stories?.status==='failed'?a.stories.error:'';
    return html`<h1>${k('어떤 이야기로 만들까요?','What shall it be about?')}</h1>
      <ol class="tracks" @pointerleave=${()=>this.look(-1)}>${this.stories().map((story,i)=>html`<li><button class="track" data-story=${story.id} data-tint=${story.tint||nothing} style="--n:${i}" ?disabled=${story.disabled||s.sending}
        @pointerenter=${()=>this.look(i)} @focus=${()=>this.look(i)} @blur=${()=>this.look(-1)} @click=${story.take}><b>${story.title}</b><span>${story.from}</span><q>${story.hook}</q></button></li>`)}</ol>
      <div class="then"><button data-cm-action="more-stories" @click=${()=>this.next()}>${k('다른 이야기','Other stories')}</button>
        ${thinking?html`<span role="status">${a.progress}</span>`:html`<button data-write="ideas" ?disabled=${a.ready&&!a.canStart||!a.asked} @click=${()=>this.ask()}>
          ${s.work.materials.theme.trim()?k('적은 말로 AI에게 받기','Have AI write some from my words'):k('AI에게 받기','Have AI write some')}</button>`}
        <button data-cm-action="write" @click=${this.host.toNotebook}>${k('직접 쓰기','Write it myself')}</button></div>
      ${failed?html`<p role="alert">${typeof failed==='string'?failed:failed.message}</p>`:nothing}`;
  }
  /** While a song is made its lyrics light up line by line. This is not how far it has got. */
  private lyrics(heading:unknown){
    return html`${heading}<button class="verse" title=${k('가사 펼치기','Open the lyrics')} @click=${this.host.toNotebook}>
      ${sungLines(this.host.s.draft.lyrics).slice(0,10).map((line,i)=>html`<span style="--n:${i}">${line}</span>`)}</button>`;
  }
  making(status:string,percent?:number){
    return html`<div class="beside" data-singing>${this.lyrics(html`<h1 role="status">${status}</h1>`)}
      ${Number.isFinite(percent)?html`<progress max="100" value=${percent!}></progress>`:nothing}</div>`;
  }
  beside(listing:boolean){
    const {s}=this.host,m=s.work.materials,a=s.writing,lyrics=!!s.draft.lyrics.trim();
    return html`<div class="beside">${listing?this.list():lyrics&&s.draft.lyrics!==this.over?this.lyrics(html`<h1>${m.theme.trim()||k('이름 없는 노래','Untitled song')}</h1>`):html`
      <div class="title"><h2>${m.theme}</h2><q>${m.keyphrase}</q></div>
      <div class="then"><button data-main ?disabled=${a.ready&&!a.canStart||!a.asked} @click=${this.host.write}>${a.executing?a.progress:lyrics?k('가사 새로 맡기기','Have new lyrics written'):k('가사 맡기기','Have the lyrics written')}</button>
        <button @click=${this.host.toNotebook}>${lyrics?k('지금 가사 보기','See the lyrics I have'):k('직접 쓰기','Write them myself')}</button><button @click=${this.host.openShelf}>${k('다른 이야기','Other stories')}</button></div>`}</div>`;
  }
}
