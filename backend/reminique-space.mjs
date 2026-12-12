// The overview never needs message bodies, prompts, settings or paths.
// One vertex per asset, active work and general conversation. A saved
// result is itself the endpoint for its recorded inputs, not a second dot.
export function memorySpace(graph, sources, talks) {
  const nodes = [], indices = new Map(), pairs = new Set(), links = [];
  const index = node => {
    if (!indices.has(node.id)) {
      indices.set(node.id, nodes.length);
      nodes.push(node);
    }
    return indices.get(node.id);
  };
  const asset = id => {
    const row = graph.assets.get(id);
    return row && index({ id:'a:' + id, name:row.name, kind:row.media });
  };
  function connect(a, b) {
    if (a == null || b == null || a === b) return;
    const key = a < b ? a + '/' + b : b + '/' + a;
    if (!pairs.has(key)) { pairs.add(key); links.push([a,b]); }
  }
  for (const entry of graph.links) {
    const work = graph.summaries.get(entry.owner);
    if (!work || !graph.assets.has(entry.asset)) continue;
    const source = asset(entry.asset);
    if (work.receipt) connect(source,asset(work.cover.id));
    else connect(source,index({ id:'w:' + work.key, name:work.title, kind:'work', type:work.kind,
      cover:work.cover.id, media:work.cover.media }));
  }
  const rooms = new Map();
  for (const source of sources) {
    if (!['attachment','preview'].includes(source.kind) || !graph.assets.has(source.asset)) continue;
    if (!rooms.has(source.owner)) {
      const room = talks.reminiqueExcerpt(source.owner, source.anchor);
      const point = room && { id:'t:' + source.owner, name:room.title, kind:'talk', message:source.anchor };
      rooms.set(source.owner, { point, at:source.at });
    }
    const entry = rooms.get(source.owner);
    if (!entry.point) continue;
    if (source.at > entry.at) { entry.at = source.at; entry.point.message = source.anchor; }
    connect(asset(source.asset),index(entry.point));
  }
  return { nodes, links };
}
