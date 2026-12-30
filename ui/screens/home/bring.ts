import {html} from 'lit';
import type {FoundFolder} from '../../data/first-run.ts';
import type {Welcome} from './first-run.ts';
import {sun,type Sun} from './first-run-light.ts';
import type {Scene} from './first-run-scene.ts';
import {smooth} from './first-run-space.ts';
import {count,tr} from './first-run-text.ts';

type Amounts={models:number;loras:number;images:number};
/** A star and the folders it stands for: one, or all that found no room of their own. */
export type Place=Sun&{folders:FoundFolder[]};
const useful=(item:FoundFolder|null|undefined):item is FoundFolder=>!!(item?.models||item?.images);
/** What a folder adds; a part the app already has adds nothing. */
function amounts({models,images}:FoundFolder):Amounts{
  const loras=models?.loras||0;
  return {models:models&&!models.registered?models.count-loras:0,loras:models&&!models.registered?loras:0,images:images&&!images.registered?images.count:0};
}
const sum=(folders:FoundFolder[])=>folders.map(amounts).reduce((a,b)=>({models:a.models+b.models,loras:a.loras+b.loras,images:a.images+b.images}),{models:0,loras:0,images:0});
const all=({models,loras,images}:Amounts)=>models+loras+images;
const listed=(of:Amounts)=>(['models','loras','images'] as const).filter(kind=>of[kind]).map(kind=>tr(kind)+' '+count(of[kind])).join(' · ');
/** The word beside a star: how much is there, what it is, and where. */
export function placeWords({folders}:Place){
  const [{app,root,models,images}]=folders as [FoundFolder],alone=folders.length===1,partial=folders.some(({models,images})=>models?.partial||images?.partial);
  const name=alone?({'models-folder':tr('appModels'),'images-folder':tr('appImages'),folder:tr('appFolder')} as Record<string,string>)[app]||app:tr('others',{n:folders.length});
  const where=folders.map(({root,models,images})=>models?.path||images?.path||root);
  return {many:count(all(sum(folders)))+(partial?'+':''),about:name+' · '+listed(sum(folders)),where:alone?models?.path||images?.path||root:where.slice(0,2).join(', ')+' …',title:where.join('\n')};
}

// Beside the words in the middle, the largest find first. A narrow window has them above and below.
const WIDE=[[.13,.24,-24],[.87,.2,-17],[.1,.75,-19],[.9,.76,-27],[.29,.11,-30],[.71,.89,-30],[.07,.5,-28],[.93,.48,-29]] as const;
const NARROW=[[.12,.14,-24],[.88,.2,-17],[.12,.27,-19],[.88,.76,-27],[.12,.82,-30],[.88,.89,-30]] as const;
function stars(scene:Scene,folders:FoundFolder[]):Place[]{
  const spots=scene.width<900?NARROW:WIDE,room=folders.length>spots.length?spots.length-1:folders.length;
  const groups=folders.slice(0,room).map(folder=>[folder]);
  if(folders.length>room)groups.push(folders.slice(room));
  return groups.map((group,i)=>({...sun(spots[i]![0],spots[i]![1],spots[i]![2],.62+Math.log10(1+all(sum(group)))*.16),folders:group}));
}

/** Step 1: the models and pictures already on this PC become assets. */
export async function bringAssets(welcome:Welcome){
  const {words,data,scene}=welcome;
  await scene.wait(700);
  let how=await words.ask(tr('bringQ'),tr('bringSub'),[['scan',tr('scan')],['pick',tr('pick')],['none',tr('none')]],{written:true}),found:FoundFolder[]=[];
  while(how!=='none'){
    if(how==='scan')found=await look(welcome,tr('scanning'),tr('scanningSub'),data.usualPlaces());
    else{
      const path=await welcome.context.chooseFolder({signal:words.signal});
      if(path)found=await look(welcome,tr('inspecting'),path,data.inspectFolder(path).then(item=>[item]));
      else how='cancelled';
    }
    if(found.length)break;
    await words.move();
    how=await words.ask(tr(how==='cancelled'?'cancelled':'foundNone'),tr('foundNoneSub'),[['pick',tr('pick')],['none',tr('noneGo')]]);
  }
  if(!found.length)return;
  const chosen=await keep(welcome,found);
  if(chosen.length)await bringIn(welcome,chosen);
}
/** Rings of light go out while the app looks; the ring that starts with the answer lets a star rise where it meets one. */
async function look({words,scene,show}:Welcome,title:string,sub:string,search:Promise<FoundFolder[]>):Promise<FoundFolder[]>{
  let found:FoundFolder[]|undefined;
  const looking=search.then(items=>{found=items.filter(item=>useful(item)&&all(amounts(item)));});
  looking.catch(()=>{});
  await words.move(700,30);
  const said=words.title(title);
  words.say(sub);
  await said;
  const heading=()=>{const at=words.find('h1');if(!at)return scene.middle;const {y}=scene.box(at);return {x:scene.width/2,y:y-60*scene.unit};};
  await scene.lead(heading,900);
  for(let last=false;!last;){
    last=!!found;
    scene.light.toSize=1.25;
    const ring=scene.ring(),from={x:scene.light.x,y:scene.light.y},rising=last?stars(scene,found!):[],left=new Set(rising);
    while(!ring.over()&&(last||!found)){
      if(ring.radius()>200*scene.unit)scene.light.toSize=1;
      for(const star of left){
        const at=scene.sunAt(star);
        if(Math.hypot(at.x-from.x,at.y-from.y)<ring.radius()){left.delete(star);show(star);}
      }
      if(!left.size&&rising.length)break;
      await scene.frame();
    }
    if(!found)await Promise.race([looking,scene.wait(200)]);
    for(const star of left)show(star);
  }
  await looking;
  await scene.wait(found!.length?500:0);
  return found!;
}
/** The found places as stars; the person puts out what should not come in, all of them too. */
async function keep(welcome:Welcome,found:FoundFolder[]):Promise<FoundFolder[]>{
  const {words,data,context,scene,show}=welcome,places=()=>scene.suns.filter((star):star is Place=>'folders' in star&&!star.leaving);
  let note='';
  words.pass();
  const title=words.title(found.length>1?tr('foundN',{n:found.length}):tr('found1'));
  words.say(tr('pickSub'));
  const go=()=>{
    const on=places().filter(({on})=>on).flatMap(({folders})=>folders).length;
    return !on?tr('bringNone'):on===places().flatMap(({folders})=>folders).length?tr('bringGo'):tr('bringN',{n:on});
  };
  const form=words.form<string>((done,checking)=>html`<div ?inert=${checking}>${words.buttons([['go',go],['more',tr('pickMore')]],done)}</div><p class="note" role="status">${note}</p>`,'.acts button',title);
  for(;;){
    if(await form.next()==='go')break;
    const path=await context.chooseFolder({signal:words.signal});
    if(!path)continue;
    note=tr('inspecting');words.changed();
    try{
      const item=await data.inspectFolder(path);
      note=useful(item)&&all(amounts(item))?'':tr(useful(item)?'registered':'emptyFolder');
      if(!note){
        const chosen=new Map(places().flatMap(({on,folders})=>folders.map(folder=>[folder,on] as const)));
        found=[...found,item];
        scene.clear();
        for(const star of stars(scene,found))show(Object.assign(star,{on:star.folders.some(folder=>chosen.get(folder)??true)}));
      }
    }catch(error){words.signal.throwIfAborted();note=tr('error')+': '+(error as Error).message;}
  }
  const chosen=places().filter(({on})=>on);
  if(!chosen.length)scene.clear();
  return chosen.flatMap(({folders})=>folders);
}
/** Registers the chosen folders. Everything in them pours into one galaxy, and the way on leads through it. */
async function bringIn(welcome:Welcome,chosen:FoundFolder[]){
  const {words,scene,data,background,flyPictures}=welcome,{space,light}=scene,expected=sum(chosen),total=all(expected);
  const fresh=(part:'models'|'images')=>chosen.flatMap(item=>item[part]&&!item[part].registered?item[part].path:[]);
  let share=0;
  words.pass();
  const from=scene.suns.filter((star):star is Place=>'folders' in star&&star.on&&!star.leaving);
  for(const star of scene.suns)if(!from.includes(star as Place))star.leaving=true;
  welcome.unname();
  const registered=data.bring(fresh('models'),fresh('images')).then(ids=>{for(const id of ids)background.sources.add(id);background.watch();});
  registered.catch(()=>{});
  space.pourFrom(from.map(({across,down,deep,folders})=>({at:space.place(across,down,deep),weight:1+Math.log10(1+all(sum(folders)))})));
  words.show(()=>html`<h1 class="count" aria-label=${count(total)}>${count(Math.round(total*share))}</h1><p class="sub">${listed({models:Math.round(expected.models*share),loras:Math.round(expected.loras*share),images:Math.round(expected.images*share)})}</p>`);
  light.toSize=1.15;
  void scene.lead(()=>scene.middle,1300);
  await scene.over(4300,u=>{
    space.pour=u*1.33;share=smooth(Math.max(0,Math.min(1,u*1.06-.05)));
    if(u>.35)for(const star of from)star.size=Math.max(.2,star.size*.998);
    words.changed();
  },u=>u);
  await registered;
  scene.clear();space.fill=.6;
  const engine=background.engine??=await words.quiet(data.engine());
  await scene.wait(900);
  if(expected.images)await flyPictures();
  words.pass();
  light.toSize=.8;space.toSpeed=30;
  void scene.over(2600,u=>{space.tilt=.95-.6*u;});
  void scene.over(3000,u=>{space.at=[0,0,-27+39*u];},u=>u*u*(2.2-1.2*u)).then(()=>{space.toShown=0;},()=>{});
  await scene.wait(500);
  const rest=background.bringing()?tr('keepGoing'):tr('allIn'),ready=engine?.status==='complete'?tr('engineToo'):'';
  words.show(()=>html`<p class="sub low">${rest} ${ready}</p>`);
  await scene.wait(2700);
  space.toSpeed=1.1;space.toShown=0;space.fill=1;light.toSize=1;
}
