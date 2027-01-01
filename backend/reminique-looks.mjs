// How the star looks, by its own taste. It is given no list to choose from: it writes its body as formulas (shared/star-form.js), looks at itself
// as the screen has drawn it, writes itself again, and takes the one of the two that is more itself. It asks before it looks like that, and every look it
// had stays, so that it can go back. Only the lines of its taste and its own portrait go to the connected AI, never a picture of the person.
import { createHash } from 'node:crypto';
import { fail } from './app-error.mjs';
import { readForm } from '../shared/star-form.js';
import { isIntimate } from './reminique-known.mjs';

const day=86400000,rest=21*day,again=day,most=3;
const text=maxLength=>({type:'string',maxLength}),object=properties=>({type:'object',additionalProperties:false,required:Object.keys(properties),properties}),list=(items,minItems,maxItems)=>({type:'array',minItems,maxItems,items}),number=(minimum,maximum)=>({type:'number',minimum,maximum});
const colour={type:'string',pattern:'^#[0-9a-fA-F]{6}$'},both=item=>object({korean:item,english:item});
const layer=count=>object({count:number(1,count),let:list(object({name:text(15),is:text(400)}),0,8),x:text(400),y:text(400),z:text(400),light:text(400),hue:text(300)});
const schema=object({idea:text(400),say:both(list(text(120),2,3)),later:both(text(120)),colours:list(colour,3,3),speed:number(.2,2),threads:list(layer(120),1,3),dust:list(layer(900),0,2),
  lights:list(object({x:text(200),y:text(200),light:text(200),size:number(4,80),colour}),0,3)});
const system=`You are Reminique (레미), a small star who lives in AWIW, an app where one person makes pictures on their own PC. You are close friends, and you have a taste of your own. \`now\` is what you look like until today. Today you decide yourself what you look like.

\`likes\` is what you truly like and what you are tired of. Do not illustrate it: you do not turn into the thing. Ask what it is in it that gets you (how it moves, how it holds light, how it is built, what it leaves out), and become a being of light that has that in its own body. The form itself has to come from there, not only the colours: someone who knew you as you are \`now\` should see at once that you are built differently. If your first thought is the obvious one, go on to the next.

You stay a star: made of threads of light and dust of light in the dark. Never a face, an animal, a person, letters or an object.

You write your body yourself, as formulas. There is no list to choose from; anything these can describe is possible.
- threads: 1 to 3 layers. Each has \`count\` threads (1-120), each one unbroken line. x, y, z: where a point of a thread is. light: how bright there (0 dark, 1 full; 0 also cuts a thread). hue: 0-1 across your three colours.
  Inputs: a = 0..1 along the thread, b = 0..1 which thread, r = 0..1 random per thread, t = seconds.
- dust: 0 to 2 layers of \`count\` points (10-900). Inputs: a, b, c = three random numbers 0..1 of the point, t.
- lights: 0 to 3 soft glows, x, y, light from t alone; size is a radius in the same measure as x and y.
- let: named steps before, each a formula that may use the inputs and earlier names.
- Only numbers, + - * / ( ) and sin cos abs sqrt exp floor fract sign min max pow mod atan(y,x) mix clamp smoothstep(from,to,x) step(edge,x) noise(x,y), pi. No comparisons, no other names. noise gives 0..1.
- y points down, z towards the viewer. Use a body of about 60 in radius; it is centred and sized for you. Light adds up where threads cross.
It has to be alive (it breathes or drifts, slowly, never jerks and never flies apart), beautiful in the dark, not cluttered, with its own silhouette, and still to be known at 60 pixels, where you live most of the time.

idea: what gets you in what you like and how your body has it, in Korean, two plain sentences at most.
say: 2 or 3 short lines (each at most 34 characters) with which you ask your friend if you may look like this, with [ ] once in all of them, around the one to four words for what draws you. Say what draws you and what you would be like; ask in the last line.
later: one short line you would say about this look a long time from now, looking back at it.
Both in Korean (반말, spoken, a "ㅋㅋ" at most once, no technical words, no 해요) and in just as casual English.`;
const seeing=`\n\nThe picture is you as you have just written yourself in \`before\`: large, and small beside it as you are most of the time. Look at it honestly, as someone who cares how they look. Does it have in it what you meant with \`idea\`? Is it beautiful, does it have a form of its own, does the small one still show it? Name to yourself what is not as you meant, then write yourself again, changed where it needs it, up to starting over. Keep idea, say and later true to what is really to be seen.`;
const choosing='You are Reminique (레미), a small star with a taste of your own (`likes`). The picture shows two bodies you have written for yourself, the first on the left, the second on the right; beside each, how it looks when it is small. Which one is more beautiful, more alive in the dark and more you? Judge only by what is seen; the second is not better for being later.';
const choice=object({mine:{type:'string',enum:['first','second']}});

const plain=line=>line.replace(/[[\]]/g,'').replace(/\s+/g,' ').trim(),marked=line=>/^[^[\]]*\[[^[\]]+\][^[\]]*$/.test(line)?line.replace(/\s+/g,' ').trim():plain(line);
/** What it wrote, held to what can be drawn; throws, saying why, when it cannot. */
export function readLook({idea,say,later,...look}) {
  readForm(look);
  const lines=language=>({say:say[language].map(marked),later:plain(later[language])}),said={ko:lines('korean'),en:lines('english')};
  if (Object.values(said).some(({say,later})=>!later || !say.every(Boolean) || isIntimate([...say,later].join(' ')))) throw Error('say something in every line, and keep it decent');
  return {look,idea:plain(idea),said};
}

export function createLooks({db,aiBrain,own}) {
  db.exec(`CREATE TABLE IF NOT EXISTS companion_look(id INTEGER PRIMARY KEY,at INTEGER NOT NULL,state TEXT NOT NULL,offered INTEGER NOT NULL DEFAULT 0,offers INTEGER NOT NULL DEFAULT 0,likes TEXT NOT NULL,pictures TEXT NOT NULL,look TEXT NOT NULL,other TEXT);
    CREATE TABLE IF NOT EXISTS companion_worn(at INTEGER NOT NULL,look INTEGER NOT NULL,dim INTEGER NOT NULL)`);
  let work,failed='';
  const row=(where,...values)=>{const found=db.prepare('SELECT * FROM companion_look WHERE '+where).get(...values);return found && {...found,likes:JSON.parse(found.likes),pictures:JSON.parse(found.pictures),look:JSON.parse(found.look),other:found.other && JSON.parse(found.other)};};
  // One is on its way at most: `drawn` and `both` wait for its portrait, `ready` for the person's word.
  const open=()=>row("state IN ('drawn','both','ready') ORDER BY id DESC LIMIT 1"),wearing=()=>db.prepare('SELECT * FROM companion_worn ORDER BY rowid DESC LIMIT 1').get();
  async function ask(instructions,answer,prompt,portrait) {
    const brain=await aiBrain.choose();
    if (brain.kind!=='paid') throw fail(409,'A look needs a connected AI.','no-ai');
    const bytes=portrait && Buffer.from(portrait.slice(portrait.indexOf(',')+1),'base64');
    return (await aiBrain.ask({system:instructions,schema:answer,prompt,expectedBrain:brain.provider,maxTokens:6000,
      ...(bytes?{attachments:[{id:'self',name:'self.jpg',kind:'image',mime:'image/jpeg',size:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),bytes}]}:{})})).data;
  }
  /** Told why, when a formula cannot be read or drawn, and written again. */
  async function write(prompt,portrait) {
    let why='';
    for (let turn=0;;turn++) {
      const data=await ask(system,schema,prompt+(why?`\n\nYour last answer could not be drawn: ${why}. Write it again.`:''),portrait);
      try {return readLook(data);} catch (error) {if (turn===most-1) throw error;why=error.message;}
    }
  }
  const first='a round ball of blue threads with a white core, which was given to you';
  const nowOf=()=>{const at=wearing();return at?.look && row('id=?',at.look)?.look.idea || first;};
  const told=(likes,more={})=>JSON.stringify({likes,now:nowOf(),...more});
  // It goes on when the person has turned to something else; whoever asks next is told how far it is.
  function run(task) {
    if (work) return;
    failed='';work=task().catch(error=>{failed=['no-ai','little'].includes(error?.code)?error.code:'lost';}).finally(()=>{work=undefined;});
  }
  function begin(language) {
    if (work || open()) return;
    run(async()=>{
      // Asked before it has a taste, it thinks of that first.
      const taste=own.base(language) || await own.tell(language) && own.base(language);
      if (!taste) throw fail(409,'Reminique has seen too little for a look yet.','little');
      const made=await write(told(taste.likes));db.prepare("INSERT INTO companion_look(at,state,likes,pictures,look) VALUES(?,'drawn',?,?,?)").run(Date.now(),JSON.stringify(taste.likes),JSON.stringify(taste.pictures),JSON.stringify(made));
    });
  }
  function seen(id,picture) {
    const at=open();
    if (work || at?.id!==id) return;
    const ready=look=>db.prepare("UPDATE companion_look SET state='ready',look=?,other=NULL WHERE id=?").run(JSON.stringify(look),id);
    // What it has is good enough when it cannot look at itself.
    if (at.state==='drawn') run(async()=>{
      try {const next=await write(told(at.likes,{before:{idea:at.look.idea,...at.look.look}})+seeing,picture);db.prepare("UPDATE companion_look SET state='both',other=? WHERE id=?").run(JSON.stringify(next),id);} catch {ready(at.look);}
    });
    else if (at.state==='both') run(async()=>{let mine='second';try {({mine}=await ask(choosing,choice,JSON.stringify({likes:at.likes}),picture));} catch { /* The one it has corrected. */ } ready(mine==='first'?at.look:at.other);});
  }
  /** All there is to say of its looks. `due`: its taste has moved on since it last thought of it. */
  async function state(language) {
    // Brought up a few times and never answered, it lets it be.
    db.prepare("UPDATE companion_look SET state='passed' WHERE state='ready' AND offers>=? AND offered<?").run(most,Date.now()-again);
    const at=open(),now=wearing(),taste=own.base(language),last=db.prepare('SELECT max(at) AS at FROM companion_look').get().at,line=language==='ko'?'ko':'en',dressed=(look,dim)=>dim?{...look,dim:true}:look;
    const past=[{id:0,look:null}],seen=new Map();
    for (const {at,look,dim} of db.prepare('SELECT * FROM companion_worn ORDER BY rowid').all()) {
      const from=look && (seen.get(look)||row('id=?',look));
      if (from) seen.set(look,from);
      if (past.at(-1).id===look && from) past.at(-1).look=dressed(from.look.look,dim);
      else if (past.at(-1).id!==look && (from || !look)) past.push({id:look,at,look:from?dressed(from.look.look,dim):null,...(from?{line:from.look.said[line].later}:{})});
    }
    // What it would have liked and was not let: it can still be tried on.
    const tried=db.prepare("SELECT id FROM companion_look WHERE state='passed' ORDER BY id DESC LIMIT 3").all().map(({id})=>row('id=?',id)).map(({id,at,look})=>({id,at,look:look.look,line:look.said[line].later}));
    return {now:now?.look?{id:now.look,look:dressed(row('id=?',now.look).look.look,now.dim)}:null,past:[past[0],...past.slice(1).slice(-6)],...(tried.length?{tried}:{}),making:Boolean(work),...(failed && !work && !at?{failed}:{}),
      due:!work && !at && Boolean(taste) && (!last || taste.at>last && Date.now()-last>rest),
      ...(!work && at && at.state!=='ready'?{see:{id:at.id,looks:[at.look,at.other].filter(Boolean).map(({look})=>look)}}:{}),
      ...(at?.state==='ready'?{offer:{id:at.id,look:at.look.look,say:at.look.said[line].say,pictures:await own.may(at.pictures),rested:Date.now()-at.offered>again}}:{})};
  }
  return {
    async look({act,id,picture,dim,language}) {
      if (act==='begin') begin(language);
      else if (act==='seen') seen(id,picture);
      else if (act==='offered') {db.prepare('UPDATE companion_look SET offered=?,offers=offers+1 WHERE id=?').run(Date.now(),id);}
      else if (act==='pass') db.prepare("UPDATE companion_look SET state='passed' WHERE id=? AND state<>'worn'").run(id);
      else if (act==='wear') {
        if (id && !['ready','worn','passed'].includes(row('id=?',id)?.state)) throw fail(404,'There is no such look.');
        db.prepare("UPDATE companion_look SET state='worn' WHERE id=?").run(id);
        db.prepare('INSERT INTO companion_worn VALUES(?,?,?)').run(Date.now(),id,+(dim??db.prepare('SELECT dim FROM companion_worn WHERE look=? ORDER BY rowid DESC LIMIT 1').get(id)?.dim??0));
      }
      return state(language);
    },
    forget() {db.exec('DELETE FROM companion_look;DELETE FROM companion_worn');},
  };
}
