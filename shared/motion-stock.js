import { motionText as tr } from './locales/composer-motion.js';
export const stockKey = item => `${item.site}:${item.id}`;

// The movements that can be looked for. `ask` is what a site is asked: a thin subject is asked in several ways and the
// answers are joined. `fits` is what a listing must say to count, because a site answers with whatever is near.
export const STOCK_MOVES = [
  { id: 'dance', ask: ['dancer solo'], fits: /danc|ballet|ballerina|choreo/i },
  { id: 'street', ask: ['hip hop dance', 'breakdance', 'street dance'], fits: /hip.?hop|break.?danc|street.?danc|urban danc|b-?boy/i },
  { id: 'modern', ask: ['contemporary dance', 'modern dance'], fits: /contemporary|modern|improvis|danc/i },
  { id: 'ballet', ask: ['ballet dancer'], fits: /ballet|ballerina|danc/i },
  { id: 'walk', ask: ['person walking'], fits: /walk|hik|stroll/i },
  { id: 'run', ask: ['person running'], fits: /\brun|jog|sprint/i },
  { id: 'workout', ask: ['fitness workout'], fits: /./ },
  { id: 'boxing', ask: ['boxing training'], fits: /\bbox(ing|er)|shadowbox|kickbox/i },
  { id: 'martial', ask: ['martial arts'], fits: /martial|karate|kung|taekwondo|tai.?chi|judo|kick/i },
  { id: 'yoga', ask: ['yoga'], fits: /yoga|stretch|pose/i },
  { id: 'skate', ask: ['skateboarding', 'roller skating'], fits: /skat/i },
  { id: 'gymnast', ask: ['gymnastics', 'acrobat'], fits: /gymnast|acroba|cartwheel|somersault|flip/i },
];
// Sites have no length filter in their search; results carry their length, so it is filtered here.
export const STOCK_LENGTHS = { short: [0, 15], mid: [15, 60], long: [60, Infinity] };
const PERSON = /\b(wom[ae]n|m[ae]n|girls?|boys?|person|people|dancers?|ballerina|guy|lady|male|female|athlete|boxer|model|child|children|kids?|teen|couple|friends|performer|runner|solo|breakdanc\w*|yoga|workout|fitness|boxing|sport|karate|taekwondo|martial\w*|skater|skateboarder|gymnast|acrobat)\b/i;
const NOBODY = /\b(flamingos?|peacock|sparrow|wren|birds?|cube|bokeh|laser|dj|crowd|audience|dogs?|cats?|horses?|animation|animated|cartoon|3d|cgi|render|abstract|music box|miniature|jewelry|dolls?|robots?|puppet|architecture|parade|procession|auto show)\b/i;
const TOGETHER = /\b(waltz|couple|duo|children|friends|team|group|bride|wedding|tango)\b/i;
// Kept apart by commas, so that "city street" beside "dance" is not read as street dance.
const wordsOf = item => [item.title, ...item.tags || []].join(', ');
const names = (item, own) => { const words = wordsOf(item).toLowerCase(); return own.toLowerCase().split(/\s+/).some(word => word.length > 1 && words.includes(word)); };
/** Whether a listing says it shows a person doing what was asked. Told from its words alone: a drawing with a person's words still passes. */
export function stockFits(item, move, own = '') {
  const words = wordsOf(item);
  // A listing in another language cannot be read by these words, so it stays.
  if (own && !/[a-z]{3}/i.test(words)) return true;
  // The title holds what the clip is mostly of: a landscape names its walker only further down.
  return PERSON.test(item.title) && !NOBODY.test(words) && (Boolean(own) || (STOCK_MOVES.find(row => row.id === move) || STOCK_MOVES[0]).fits.test(words));
}
export const stockAlone = item => !item.badges?.includes('group') && !TOGETHER.test(wordsOf(item));

// Picker state is ephemeral. Never carry the key text into a snapshot or search.
export function motionStock({state,api,route,paint,toast,choose}) {
  let query=0;
  function closePicker(){
    query++;
    if(state.picker)state.lastPicker={...state.picker,importing:false,chosen:''};
    state.picker=null;paint();
  }
  // Asked in one's own words, the clips that carry one of those words push out the ones that do not.
  const fits=item=>{const{move,own,results}=state.picker;return stockFits(item,move,own)&&(!own||names(item,own)||!results.some(row=>names(row,own)))};
  function inShape(){
    const p=state.picker,range=STOCK_LENGTHS[p.length];
    return p.results.filter(item=>(!p.orientation||(p.orientation==='vertical'?item.height>item.width:item.width>=item.height))
      &&(!range||item.duration>=range[0]&&item.duration<range[1]));
  }
  const stockShown=()=>inShape().filter(item=>fits(item)&&(!state.picker.solo||stockAlone(item)));
  /** How many of what the sites sent is not the movement asked for. */
  const stockLeftOut=()=>inShape().filter(item=>!fits(item)).length;
  async function openStock(){
    const last=state.picker||state.lastPicker;
    const p=state.picker={move:'dance',own:'',solo:true,orientation:'',length:'',selected:[],results:[],...last,chosen:'',importing:false,keyBusy:'',error:''};
    if(last?.loading)p.searched=p.loading=false;
    paint();
    if(!p.sites){
      try{
        const answer=await api(route('stock/sites'));
        if(p!==state.picker)return;
        p.sites=answer.items;
        if(!p.selected.length)p.selected=p.sites.filter(row=>row.configured).map(row=>row.id);
      }catch(error){p.error=error.message;paint();return}
      paint();
    }
    if(!p.searched&&!p.loading)await stockSearch();
  }
  async function stockSearch() {
    const seq=++query,p=state.picker,sites=(p.sites||[]).filter(row=>p.selected.includes(row.id)&&row.configured);
    const asked=p.own?[p.own]:(STOCK_MOVES.find(row=>row.id===p.move)||STOCK_MOVES[0]).ask;
    p.loading=true;p.chosen='';p.searched=true;p.error='';paint();
    const answers=await Promise.allSettled(sites.flatMap(row=>asked.map(q=>api(route(`stock/search?${new URLSearchParams({site:row.id,q})}`)))));
    if(seq!==query||p!==state.picker)return;
    const lists=answers.filter(row=>row.status==='fulfilled').map(row=>row.value.items),found=new Map();
    // The answers take turns, so one site or one way of asking does not fill the first rows.
    for(let index=0;lists.some(list=>list[index]);index++)for(const list of lists)if(list[index])found.set(stockKey(list[index]),list[index]);
    p.results=[...found.values()];
    const failed=answers.find(row=>row.status==='rejected');p.error=failed&&!p.results.length?failed.reason.message:'';
    p.loading=false;paint();
  }
  /** Brings the chosen video in; `start` is the moment it is followed from, `name` what it is called in the work. */
  async function useHit(start=0,name='') {
    const p=state.picker,item=stockShown().find(row=>stockKey(row)===p.chosen);if(!item||p.importing)return;
    p.importing=true;p.error='';paint();
    try{
      const saved=await api(route(`stock/${item.site}/${item.id}/import`),{method:'POST',body:{}});
      if(p!==state.picker)return;
      choose('ref',{id:saved.id,from:'search',name:name||item.title||`${item.site} #${item.id}`,url:saved.url,duration:item.duration,width:item.width,height:item.height,source:saved.source},start);
    }catch(error){p.error=error.message;p.importing=false;paint()}
  }
  // An empty key removes the site's key; a newly connected site joins the search at once, a removed one leaves it.
  async function saveKey(id,remove=false,input=''){
    const p = state.picker; if (!p || !id || p.keyBusy) return;
    const value=remove?'':input.trim();
    if (!remove && !value) { p.error = tr('keyFirst'); paint(); return; }
    p.keyBusy = id; p.error = ''; paint();
    try {
      p.sites = (await api(route(`stock/keys/${encodeURIComponent(id)}`), { method: 'PUT', body: { key: value } })).items;
      if(p!==state.picker)return;
      const connected = p.sites.find(row => row.id === id)?.configured;
      p.selected = connected ? [...new Set([...p.selected, id])] : p.selected.filter(site => site !== id);
      toast(tr(remove ? 'keyRemoved' : 'keySaved'));
      if (connected && !remove) { p.keyBusy = ''; stockSearch(); return; }
    } catch (error) { p.error = error.message; }
    p.keyBusy = ''; paint();
  }
  return {openStock,closePicker,stockShown,stockLeftOut,stockSearch,saveKey,useHit};
}
