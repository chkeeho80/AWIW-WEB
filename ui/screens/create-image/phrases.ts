import {getLocale} from '../../../shared/i18n.js';

// How a chosen word reads on after the person's own words: "골든 아워에, 로우 앵글로, 그리움이 느껴지게" /
// "at golden hour, from a low angle, feeling nostalgic". Only what the screen shows: the request sends the material's own text.
export const PHRASE_ORDER=['environment','action','lighting','composition','camera','mood','colors','styles'];

const DOING:Record<string,string>={standing:'서 있는',walking:'걷는',running:'달리는',sitting:'앉은',reaching:'손을 뻗는',turning:'돌아서는',jumping:'뛰어오르는',
  crouching:'웅크린',leaning:'몸을 기울인',floating:'떠 있는',falling:'떨어지는',spinning:'빙글 도는',gliding:'미끄러지듯 움직이는',resting:'쉬는'};
const LEAD:Record<string,Record<string,string>>={
  environment:{studio:'in a',forest:'in a',beach:'on a',city:'on a',interior:'in a',mountain:'in the',desert:'in the',meadow:'in a',snow:'in a',industrial:'in an',library:'in a',subway:'on a',underwater:'',space:'in'},
  action:{},
  lighting:{'golden-hour':'at','blue-hour':'at',silhouette:'as a'},
  composition:{'close-up':'in','upper-body':'showing the','full-body':'showing the',wide:'as a',thirds:'on the',symmetry:'in','negative-space':'with',diagonal:'with a',
    'frame-within-frame':'as a','leading-lines':'with','layered-depth':'with','detail-crop':'as a','portrait-frame':'in a',panoramic:'in a'},
  camera:{'eye-level':'at','low-angle':'from a','high-angle':'from a',overhead:'from',telephoto:'through a','wide-angle':'through a','dutch-angle':'at a',macro:'through a',
    'shallow-focus':'in','deep-focus':'in',isometric:'in an','ground-level':'from','rear-view':'in a','three-quarter':'in a'}
};
const FALLBACK:Record<string,string>={environment:'in',action:'',lighting:'in',composition:'with',camera:'with',mood:'feeling',colors:'in',styles:'in'};
const LENS=new Set(['telephoto','wide-angle','macro']);

// The consonant a Korean word ends in: 0 for none, 8 for ㄹ.
const ending=(word:string)=>{const code=word.charCodeAt(word.length-1)-0xac00;return code>=0&&code<11172?code%28:0};
const by=(word:string)=>[0,8].includes(ending(word))?'로':'으로';
const KO:Record<string,(word:string,key:string)=>string>={
  environment:()=>'에서',action:(_,key)=>DOING[key]?' 모습으로':by(_),lighting:(word,key)=>key.endsWith('-hour')?'에':by(word),composition:by,camera:by,
  mood:word=>(ending(word)?'이':'가')+' 느껴지게',colors:()=>' 색으로',styles:()=>' 스타일로'
};
type Word={id:string;name:string;nameKo?:string};
const keyOf=(category:string,id:string)=>id.startsWith(category+'_')?id.slice(category.length+1):id;
const plain=(name:string)=>name.replace(/ Style$/,'');
const short=(name:string)=>name.length>24?name.slice(0,22).trimEnd()+'…':name;

export function phraseWord(category:string,item:Word){
  if(getLocale()==='ko')return category==='action'&&DOING[keyOf(category,item.id)]||short(plain(item.nameKo||item.name));
  return ['styles','colors'].includes(category)?short(plain(item.name)):item.name.toLowerCase();
}
/** What stands before and after the word. */
export function phraseAround(category:string,item:Word):[string,string]{
  const key=keyOf(category,item.id);
  if(getLocale()==='ko')return ['',KO[category](phraseWord(category,item),key)];
  const lead=LEAD[category]?.[key]??FALLBACK[category];
  return [lead&&lead+' ',category==='colors'?' colors':category==='styles'?' style':category==='camera'&&LENS.has(key)?' lens':''];
}
