// The star on Home: it sees the sentence, and what they always do with works like it is settled beside the sentence before anything is made.
import type {Change} from '../../data/ask-star.ts';
import type {HomeKind,Shape} from '../../data/home.ts';
import type {Habit} from '../../data/star-voice.ts';
import {changedText,habitText,StarHost,swapped,type Done} from '../../parts/star/host.ts';
import type {Settled} from './making.ts';

type Hooks={root:()=>ParentNode;usable:()=>boolean;working:()=>boolean;idea:()=>string;write:(idea:string)=>void;kind:()=>HomeKind|'auto';
  settled:()=>Settled;settle:(settled:Settled)=>Promise<unknown>};
/** As it is counted: only which way it lies. */
const SIZES={portrait:'2 × 3',landscape:'3 × 2',square:'1 × 1'};

export class HomeStar extends StarHost{
  private at:Hooks;
  constructor(at:Hooks){super();this.at=at}
  protected usable(){return this.at.usable()}
  protected changed(){}
  protected get working(){return this.at.working()}
  get making(){const kind=this.at.kind();return kind==='video'||kind==='music'?kind:'image' as const}
  work(){return undefined}
  words(){return this.at.idea()}
  values(){const {shape,seconds}=this.at.settled();return {...shape?{size:SIZES[shape]}:{},...seconds?{seconds}:{}}}
  marks(){const root=this.at.root();return {words:root.querySelector('.sentence'),values:root.querySelector('.adjust')}}
  /** Over the question, a little to the left of the middle; its own words stand to the right of that. */
  sky(){
    const front=this.at.root().querySelector('.front h1')?.getBoundingClientRect(),right=innerWidth*.71,left=innerWidth*.1;
    if(!front||front.top<innerHeight*.2)return;
    return new DOMRect(left,innerHeight*.02,right-left,front.top-innerHeight*.04);
  }
  place(){
    const sky=this.sky(),room=new DOMRect(innerWidth*.71,0,innerWidth*.26,innerHeight);
    return sky?{room,picture:new DOMRect(sky.x+sky.width*.25,sky.y+sky.height*.1,sky.width*.5,sky.height*.8)}:{room};
  }
  kept(){return this.at.root().querySelector('.kept i')}
  habitual(){const kind=this.at.kind();return kind==='auto'||kind==='image'?{making:'image' as const,values:this.values()}:kind==='video'?{making:'video' as const,values:this.values()}:undefined}
  settle(habit:Habit){
    const {what,value}=habit,was=this.at.settled();
    if(what!=='shape'&&what!=='seconds')return;
    return async():Promise<Done>=>{
      await this.at.settle({...was,...what==='shape'?{shape:value as Shape}:{seconds:Number(value)}});
      return {text:habitText(habit),undo:()=>void this.at.settle(was)};
    };
  }
  change(change:Change):Done|undefined{
    if(change.what!=='words'||this.working)return;
    const put=swapped(this.words(),change);if(!put||put.text.length>600)return;
    this.at.write(put.text);return {text:changedText(change),undo:()=>this.at.write(put.back(this.words()))};
  }
}
