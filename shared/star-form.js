// How the star looks when it has written itself: formulas for where its threads and its dust of light are. They are read here and
// nothing else can be written in them; nothing of what an AI wrote is ever run. The server holds an answer to this, ui/parts/star/body.ts draws it.
const fract=x=>x-Math.floor(x),step=(from,x)=>x<from?0:1;
const smoothstep=(from,to,x)=>{const t=Math.min(1,Math.max(0,divide(x-from,to-from)));return t*t*(3-2*t);};
const divide=(a,b)=>a/(Math.abs(b)<1e-4?(b<0?-1e-4:1e-4):b);
const cell=(i,j)=>fract(Math.sin(i*12.9898+j*78.233)*437.585);
function noise(x,y) {
  const i=Math.floor(x),j=Math.floor(y),f=x-i,g=y-j,u=f*f*(3-2*f),v=g*g*(3-2*g);
  return (cell(i,j)*(1-u)+cell(i+1,j)*u)*(1-v)+(cell(i,j+1)*(1-u)+cell(i+1,j+1)*u)*v;
}
/** Every function it knows: how it is worked out, and its name on the graphics card where that is another. */
const FUNCTIONS={sin:[Math.sin],cos:[Math.cos],abs:[Math.abs],exp:[Math.exp],floor:[Math.floor],sign:[Math.sign],fract:[fract],sqrt:[x=>Math.sqrt(Math.max(0,x)),'sq'],
  min:[Math.min],max:[Math.max],pow:[(x,y)=>Math.max(0,x)**y,'pw'],mod:[(x,y)=>x-y*Math.floor(divide(x,y)),'md'],atan:[(y,x)=>Math.atan2(y,x)],step:[step],noise:[noise,'nz'],
  mix:[(a,b,t)=>a+(b-a)*t],clamp:[(x,a,b)=>Math.min(b,Math.max(a,x))],smoothstep:[smoothstep,'ss']};
const known=name=>Object.hasOwn(FUNCTIONS,name);

/** One formula: `card` for the graphics card, `at(values)` worked out here with the values of `names`, in their order. */
export function readFormula(text,names) {
  const words=String(text).match(/\d+\.?\d*(?:e-?\d+)?|\.\d+|[A-Za-z_]\w*|[-+*/(),]|\S/g)||[];
  let at=0;
  if (words.length>400) throw Error('a formula is too long');
  const take=word=>{if (words[at++]!==word) throw Error(`missing "${word}" in ${text}`);};
  function sum() {
    let left=product();
    while (words[at]==='+' || words[at]==='-') {
      const a=left,plus=words[at++]==='+',b=product();
      left={card:`(${a.card}${plus?'+':'-'}${b.card})`,at:plus?v=>a.at(v)+b.at(v):v=>a.at(v)-b.at(v)};
    }
    return left;
  }
  function product() {
    let left=signed();
    while (words[at]==='*' || words[at]==='/') {
      const a=left,times=words[at++]==='*',b=signed();
      left=times?{card:`(${a.card}*${b.card})`,at:v=>a.at(v)*b.at(v)}:{card:`dv(${a.card},${b.card})`,at:v=>divide(a.at(v),b.at(v))};
    }
    return left;
  }
  function signed() {
    if (words[at]==='+') {at++;return signed();}
    if (words[at]!=='-') return single();
    at++;const of=signed();return {card:`(-${of.card})`,at:v=>-of.at(v)};
  }
  function single() {
    const word=words[at++];
    if (word===undefined) throw Error('unfinished: '+text);
    if (/^[\d.]/.test(word)) {
      const value=Number(word);
      if (!Number.isFinite(value) || value>1e6) throw Error('the number '+word);
      return {card:/[.e]/.test(String(value))?String(value):value+'.',at:()=>value};
    }
    if (word==='(') {const inner=sum();take(')');return inner;}
    if (known(word)) {
      const [work,card=word]=FUNCTIONS[word],given=[];
      take('(');
      do given.push(sum()); while (words[at]===',' && ++at);
      take(')');
      if (given.length!==work.length) throw Error(`${word} takes ${work.length}`);
      const [a,b,c]=given;
      return {card:`${card}(${given.map(one=>one.card)})`,at:c?v=>work(a.at(v),b.at(v),c.at(v)):b?v=>work(a.at(v),b.at(v)):v=>work(a.at(v))};
    }
    if (word==='pi') return {card:'3.14159265',at:()=>Math.PI};
    const place=names.indexOf(word);
    if (place<0) throw Error(`unknown "${word}"`);
    return {card:'v_'+word,at:v=>v[place]};
  }
  const whole=sum();
  if (at<words.length) throw Error(`unexpected "${words[at]}" in ${text}`);
  return whole;
}

const OUT=['x','y','z','light','hue'],THREAD=['a','b','r','t'],DUST=['a','b','c','t'];
/** A layer of threads or of dust; `at` gives x, y, z, light and hue. */
function readLayer(layer,inputs,most) {
  const names=[...inputs],steps=[];
  for (const {name,is} of layer.let) {
    if (!/^[a-z]\w{0,14}$/i.test(name) || known(name) || name==='pi' || names.includes(name) || OUT.includes(name)) throw Error(`the name "${name}"`);
    steps.push(readFormula(is,names));names.push(name);
  }
  const out=OUT.map(key=>readFormula(layer[key],names));
  return {count:Math.round(Math.min(most,Math.max(1,layer.count))),
    card:steps.map((step,at)=>`float v_${names[inputs.length+at]}=${step.card};`).join('')+out.map((one,at)=>`float o_${OUT[at]}=${one.card};`).join(''),
    at(...given) {for (const step of steps) given.push(step.at(given));return out.map(one=>one.at(given));}};
}
/** The same number for the same thread, here and on the graphics card. */
export const chance=seed=>fract(Math.sin(seed*127.1)*4375.85);
/**
 * Reads a whole look and measures it, so that whatever is written stands in the same place at the same size: `middle`, and `fit`, which makes it 62 in radius.
 * Throws, saying why, when it cannot be drawn.
 * @param {import('../ui/data/star-voice.ts').Look} look
 */
export function readForm(look) {
  const threads=look.threads.map(layer=>readLayer(layer,THREAD,120)),dust=look.dust.map(layer=>readLayer(layer,DUST,900));
  const lights=look.lights.map(row=>[row.x,row.y,row.light].map(text=>readFormula(text,['t'])));
  const xs=[],ys=[];let broken=0,all=0;
  for (const t of [0,3.1,7.7,13.3]) for (const layer of threads) for (let n=0;n<900;n++) {
    const b=(n%30)/30,point=layer.at(Math.floor(n/30)/30,b,chance(Math.round(b*layer.count)+1),t);
    all++;
    if (!point.every(Number.isFinite)) broken++;
    else if (point[3]>.03) {xs.push(point[0]);ys.push(point[1]);}
  }
  if (broken>all*.02) throw Error('its threads break up: a formula has no value');
  if (xs.length<all*.04) throw Error('almost nothing of it is lit');
  const ends=row=>{row.sort((a,b)=>a-b);return [.02,.98].map(part=>row[Math.floor(part*(row.length-1))]);};
  const [left,right]=ends(xs),[top,bottom]=ends(ys),half=Math.max(right-left,bottom-top)/2;
  if (!(half>1 && half<4000)) throw Error('it has no size to be seen');
  for (const layer of dust) if (!layer.at(.3,.6,.4,2).every(Number.isFinite)) throw Error('its dust has no place');
  return {threads,dust,lights,middle:[(left+right)/2,(top+bottom)/2],fit:62/half};
}
