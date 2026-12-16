// Build a replay from the same visible events as the history panel. Entries
// reference a compact point dictionary. No present-day work links are copied.
export function createFlashback(graph,omitted) {
  const nodes=[], indices=new Map(), moments=[];
  function index({id,kind,type,name}) {
    if (!indices.has(id)) {
      indices.set(id,nodes.length);
      nodes.push({id,kind,type,name});
    }
    return indices.get(id);
  }
  const exports=new Map();
  for (const link of graph.links) {
    const receipt=graph.summaries.get(link.owner);
    if (!receipt?.receipt || receipt.cover.id===link.asset || omitted.has(link.asset)) continue;
    const output=receipt.cover.id;
    if (!exports.has(output)) exports.set(output,[]);
    exports.get(output).push({asset:link.asset,at:receipt.at,fingerprint:graph.receiptKeys.get(receipt.key)});
  }
  function add(item,row) {
    const {point,asset,action,prior,at}=item;
    if (!Number.isFinite(Date.parse(at))) return;
    const event={at,point:index(point),action,seq:row.seq||0};
    if (prior) event.prior=true;
    if (asset) event.asset=index(asset);
    if (item.was) event.was=item.was;
    if (item.now) event.now=item.now;
    if (action==='saved') {
      const inputs=new Set();
      for (const entry of exports.get(point.id.slice(2))||[]) {
        // Imported history comes from a dated receipt. New saves need the
        // same receipt, even if an asset ID has since been reused.
        if (prior ? entry.at!==at : !row.anchor || row.anchor!==entry.fingerprint) continue;
        const a=graph.assets.get(entry.asset);
        if (a) inputs.add(index({id:'a:'+entry.asset,name:a.name,kind:a.media}));
      }
      if (inputs.size) event.inputs=[...inputs];
    }
    moments.push(event);
  }
  function finish(settings) {
    moments.sort((a,b)=>a.at.localeCompare(b.at)||a.seq-b.seq);
    for (const event of moments) delete event.seq;
    return {nodes,moments,...settings};
  }
  return {add,finish};
}
