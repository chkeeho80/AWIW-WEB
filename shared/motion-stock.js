import { motionText as tr } from './locales/composer-motion.js';
import { STOCK_LENGTHS } from './motion-authoring.js';
export const stockKey = item => `${item.site}:${item.id}`;

// Picker state is ephemeral. Never carry the key text into a snapshot or search.
export function motionStock({state,api,route,paint,toast,choose}) {
  let query=0;
  function closePicker(){
    query++;
    if(state.picker)state.lastPicker=state.picker;
    state.picker=null;paint();
  }
  function stockShown() {
    const p = state.picker, range = STOCK_LENGTHS[p.length];
    return (p.results || []).filter(item => (!p.orientation || (p.orientation === 'vertical' ? item.height > item.width : item.width >= item.height))
      && (!range || item.duration >= range[0] && item.duration < range[1]) && (p.solo === false || !item.badges?.includes('group')));
  }
  async function openStock(kind){
    const previous = state.picker || state.lastPicker;
    state.picker = { kind, tab: 'search', query: previous?.query || 'dance', selected: previous?.selected || [], orientation: previous?.orientation || '', length: previous?.length || '', solo: previous?.solo !== false, chosen: previous?.chosen || null, results: previous?.results || [], sites: previous?.sites, searched: previous?.searched && !previous.loading, keys: previous?.keys || false, error: '' };
    paint();
    const p=state.picker;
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
    const seq=++query, p = state.picker, sites = (p.sites || []).filter(row => p.selected.includes(row.id) && row.configured);
    p.loading = true; p.chosen = null; p.searched = true; paint();
    try {
      const answers = await Promise.allSettled(sites.map(row => api(route(`stock/search?${new URLSearchParams({ site: row.id, q: p.query || 'dance' })}`))));
      if(seq!==query||p!==state.picker)return;
      const lists = answers.filter(row => row.status === 'fulfilled').map(row => row.value.items.sort((a, b) => b.badges.includes('dance') - a.badges.includes('dance')));
      // Sites take turns, so one site does not fill the first rows.
      p.results = []; for (let index = 0; lists.some(list => list[index]); index++) for (const list of lists) if (list[index]) p.results.push(list[index]);
      const failed = answers.find(row => row.status === 'rejected'); p.error = failed && !p.results.length ? failed.reason.message : '';
    } catch (error) { if(seq!==query)return; p.error = error.message; p.results = []; } finally { if(seq===query)p.loading = false; paint(); }
  }
  async function useHit() {
    const p = state.picker, [site, id] = String(p.chosen || '').split(':'), item = stockShown().find(row => row.site === site && String(row.id) === id); if (!item || p.importing) return;
    p.importing = true; paint();
    try {
      const saved = await api(route(`stock/${item.site}/${item.id}/import`), { method: 'POST', body: {} });
      if(p!==state.picker)return;
      choose('ref', { id: saved.id, from: 'search', name: item.title || `${item.site} #${item.id}`, url: saved.url, duration: item.duration, width: item.width, height: item.height, source: saved.source });
    } catch (error) { p.error = error.message; p.importing = false; paint(); }
  }
  // An empty key removes the site's key; a newly connected site joins the search at once, a removed one leaves it.
  async function saveKey(id,remove=false,input=''){
    const p = state.picker; if (!p || !id || p.keyBusy) return;
    const value=remove?'':input.trim();
    if (!remove && !value) { p.error = tr('keyFirst'); p.keyFocus = id; paint(); return; }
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
  return {openStock,closePicker,stockShown,stockSearch,saveKey,useHit};
}
