import {html} from 'lit';
import type {FoundFolder} from '../../data/first-run.ts';
import {motionReduced} from '../../parts/base.ts';
import type {Welcome} from './first-run.ts';
import {smooth,steady,type Find,type Scene} from './first-run-scene.ts';
import {LIGHTS,type Vector} from './first-run-space.ts';
import {count,tr} from './first-run-text.ts';
import type {Said} from './first-run-words.ts';

type Amounts={models:number;loras:number;images:number};
/** A cluster and the folders it stands for: one, or all that found no room of their own. */
export type Place=Find&{folders:FoundFolder[]};
const KINDS=['models','loras','images'] as const;
const useful=(item:FoundFolder|null|undefined):item is FoundFolder=>!!(item?.models||item?.images);
/** What a folder adds; a part the app already has adds nothing. */
function amounts({models,images}:FoundFolder):Amounts{
  const loras=models?.loras||0;
  return {models:models&&!models.registered?models.count-loras:0,loras:models&&!models.registered?loras:0,images:images&&!images.registered?images.count:0};
}
const sum=(folders:FoundFolder[])=>folders.map(amounts).reduce((a,b)=>({models:a.models+b.models,loras:a.loras+b.loras,images:a.images+b.images}),{models:0,loras:0,images:0});
const all=({models,loras,images}:Amounts)=>models+loras+images;
const listed=(of:Amounts)=>KINDS.filter(kind=>of[kind]).map(kind=>tr(kind)+' '+count(of[kind])).join(' · ');
/** The words under a cluster: how much is there, what it is, and where. */
export function placeWords({folders}:Place){
  const [{app,root,models,images}]=folders as [FoundFolder],alone=folders.length===1,partial=folders.some(({models,images})=>models?.partial||images?.partial);
  const of=sum(folders),kinds=KINDS.filter(kind=>of[kind]),what=kinds.length>1?listed(of):kinds.map(kind=>tr(kind)).join('');
  // A folder of its own is told by where it is; an app that made it has a name.
  const name=!alone?tr('others',{n:folders.length}):['models-folder','images-folder','folder'].includes(app)?'':app;
  const where=folders.map(({root,models,images})=>models?.path||images?.path||root);
  return {many:count(all(of))+(partial?'+':''),about:[name,what].filter(Boolean).join(' · '),where:alone?models?.path||images?.path||root:where.slice(0,2).join(', ')+' …',title:where.join('\n')};
}

// The largest find first, all above the words. How large a cluster may be there comes last.
const WIDE=[[.28,.36,-6,8.5],[.755,.32,2,3.6],[.593,.547,6,2.8],[.84,.575,-2,2.4],[.55,.19,-4,1.8],[.93,.2,-3,1.6],[.09,.6,0,1.6],[.43,.66,3,1.6]] as const;
const NARROW=[[.32,.24,-6,5],[.72,.16,2,2.4],[.7,.44,4,2.2],[.24,.5,0,2]] as const;
/** Lays the folders out in the sky. The ones that were there already stay lit as they are. */
function layOut(scene:Scene,folders:FoundFolder[],before:Place[]=[]):Place[]{
  const spots=scene.width<900?NARROW:WIDE,sorted=[...folders].sort((a,b)=>all(amounts(b))-all(amounts(a))),room=sorted.length>spots.length?spots.length-1:sorted.length;
  const groups=sorted.slice(0,room).map(folder=>[folder]);
  if(sorted.length>room)groups.push(sorted.slice(room));
  let late=0;
  return groups.map((group,i)=>{
    const [across,down,deep,most]=spots[i]!,spot:Vector=[across,down,deep],many=all(sum(group)),old=before.find(({folders})=>folders.some(folder=>group.includes(folder)));
    return {folders:group,spot,at:scene.space.place(...spot),size:Math.min(most,.8*1.62**Math.log10(1+many)),count:many,shown:0,lit:1,on:old?.on??true,leaving:false,since:old?.since??scene.time+late++*.62};
  });
}

/** Step 1: the models and pictures already on this PC become assets. */
export async function bringAssets(welcome:Welcome){
  const {words,data,scene}=welcome;
  scene.begin();scene.fly({sky:.95},6000,smooth);
  await scene.wait(900);
  let how=await words.ask(()=>tr('bringQ'),()=>tr('bringSub'),[['scan',()=>tr('scan')],['pick',()=>tr('pick')],['none',()=>tr('none')]]),found:FoundFolder[]=[];
  while(how!=='none'){
    if(how==='scan')found=await look(welcome,()=>tr('scanning'),()=>tr('scanningSub'),data.usualPlaces());
    else{
      const path=await welcome.context.chooseFolder({signal:words.signal});
      if(path)found=await look(welcome,()=>tr('inspecting'),()=>path,data.inspectFolder(path).then(item=>[item]));
      else how='cancelled';
    }
    if(found.length)break;
    await words.move();
    const why=how==='cancelled'?'cancelled':'foundNone';
    how=await words.ask(()=>tr(why),()=>tr('foundNoneSub'),[['pick',()=>tr('pick')],['none',()=>tr('noneGo')]]);
  }
  if(!found.length)return words.move();
  const chosen=await keep(welcome,found);
  if(chosen.length)return bringIn(welcome,chosen);
  scene.clear();
  await words.move();
}
/** The app looks; what it finds comes out of the dark, one place after the other. */
async function look({words,scene,place}:Welcome,title:Said,sub:Said,search:Promise<FoundFolder[]>):Promise<FoundFolder[]>{
  search.catch(()=>{});
  await words.move();
  words.title(title);words.say(sub);
  scene.fly({sky:1},3000,smooth);
  // However quick the answer is, it can be read what was asked for.
  const [items]=await Promise.all([search,scene.wait(1600)]),found=items.filter(item=>useful(item)&&all(amounts(item)));
  words.signal.throwIfAborted();
  if(!found.length)return found;
  place(layOut(scene,found));
  await scene.wait(620*scene.finds.length+1100);
  await words.move();
  return found;
}
/** The found places; the person puts out what should not come in, all of them too. */
async function keep(welcome:Welcome,found:FoundFolder[]):Promise<Place[]>{
  const {words,data,context,scene,place}=welcome,places=()=>scene.finds as Place[];
  let note:Said|null=null;
  const heading=()=>found.length>1?tr('foundN',{n:found.length}):tr('found1');
  words.show(()=>html`<h1>${heading()}</h1>`);
  const few=places().reduce((files,{count})=>files+count,0)<=LIGHTS;
  words.say(()=>(few?tr('oneLight')+' ':'')+tr('pickSub'));
  const go=()=>{
    const on=places().filter(({on})=>on).flatMap(({folders})=>folders).length;
    return !on?tr('bringNone'):on===found.length?tr('bringGo'):tr('bringN',{n:on});
  };
  const form=words.form<string>((done,checking)=>html`<p class="note" role="status">${note?.()}</p><div ?inert=${checking}>${words.buttons([['go',go],['more',()=>tr('pickMore')]],done)}</div>`,'.acts button');
  for(;;){
    if(await form.next()==='go')break;
    const path=await context.chooseFolder({signal:words.signal});
    if(!path)continue;
    note=()=>tr('inspecting');words.changed();
    try{
      const item=await data.inspectFolder(path);
      note=useful(item)&&all(amounts(item))?null:()=>tr(useful(item)?'registered':'emptyFolder');
      if(!note){found=[...found,item];place(layOut(scene,found,places()));}
    }catch(error){words.signal.throwIfAborted();note=()=>tr('error')+': '+(error as Error).message;}
  }
  return places().filter(({on})=>on);
}
/** Registers the chosen folders. Every light in them flows into one galaxy. */
async function bringIn({words,scene,data,background,unname}:Welcome,places:Place[]){
  const chosen=places.flatMap(({folders})=>folders),expected=sum(chosen),total=all(expected);
  const fresh=(part:'models'|'images')=>chosen.flatMap(item=>item[part]&&!item[part].registered?item[part].path:[]);
  let share=0;
  const registered=data.bring(fresh('models'),fresh('images')).then(ids=>{for(const id of ids)background.sources.add(id);background.watch();});
  registered.catch(()=>{});
  unname();
  await words.move();
  words.show(()=>html`<h1 aria-label=${count(total)}>${count(Math.round(total*share))}</h1>`);
  words.say(()=>listed(expected));
  scene.fly({pour:1},7600,steady);scene.fly({pitch:.62,distance:33,yaw:.35},7600);scene.fly({galaxy:1,sky:.62},5200,smooth);
  for(const from=scene.time;share<1;await scene.frame()){share=motionReduced()?1:smooth(Math.min(1,(scene.time-from)/6.6));words.changed();}
  await registered;
  const engine=background.engine??=await words.quiet(data.engine());
  const going=background.bringing()?'keepGoing':'allIn';
  words.say(()=>[tr(going),engine?.status==='complete'?tr('engineToo'):''].filter(Boolean).join(' '));
  await scene.wait(2600);
}
