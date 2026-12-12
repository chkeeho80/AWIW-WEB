// Layout is independent of the order in which the different workspaces load.
export const tones = {
  work:'#ffba78', image:'#55efdf', video:'#78adff', audio:'#c595ff', voice:'#c595ff', talk:'#ff95bb',
};
export const group = point => point.kind === 'voice' ? 'audio' : point.kind;
const hub = point => point.kind === 'work' || point.kind === 'talk';
const turn = Math.PI * 2;
function fraction(key) {
  let n = 2166136261;
  for (let i=0; i<key.length; i++) n = Math.imul(n ^ key.charCodeAt(i),16777619);
  n = Math.imul(n ^ n >>> 16,0x45d9f3b);
  return ((n ^ n >>> 16) >>> 0) / 4294967296;
}

export function arrangeMemories({ nodes, links }) {
  const points = nodes.map((row,index) => ({
    ...row, index, adjacent:new Set(), seed:fraction(row.id), tone:tones[row.kind], hub:hub(row),
  }));
  for (const [a,b] of links) {
    points[a].adjacent.add(points[b]);
    points[b].adjacent.add(points[a]);
  }
  const priority = (a,b) => b.adjacent.size-a.adjacent.size || b.hub-a.hub || a.seed-b.seed;
  const ordered = points.slice().sort(priority);
  const roots = ordered.filter(p => p.hub || p.adjacent.size >= 5);
  // The remaining components can be small groups of outputs with shared inputs.
  for (const p of roots) p.root = true;
  for (const p of ordered) {
    if (!p.root && p.adjacent.size && ![...p.adjacent].some(n=>n.root)) {
      p.root = true;
      roots.push(p);
    }
  }
  roots.sort(priority);
  const major = [[-.13,.025],[.42,-.29],[-.49,.32],[.30,.42],[-.38,-.44],[.71,.17],[-.76,-.13],[.04,-.59]];
  const small = roots.length < 9;
  const anchors = small ? [[0,0],[-.42,.18],[.42,-.18],[-.24,-.48],[.28,.49],[-.7,-.29],[.73,.19],[.05,-.67],[-.27,.64]] : major;
  roots.forEach((p,i)=>{
    const theta = 2.4*i + .18*p.seed;
    const r = .24 + .65*Math.sqrt(i/roots.length);
    const [x,y] = roots.length === 2 ? anchors[i+1] : anchors[i] || [r*Math.cos(theta),r*Math.sin(theta)];
    Object.assign(p,{ x,y,z:(p.seed-.5)*(i<5?.4:.95), rank:i, leaves:[] });
  });
  const lonely = [];
  for (const p of ordered) {
    if (p.root) continue;
    if (!p.adjacent.size) { lonely.push(p); continue; }
    const parents = [...p.adjacent].filter(n=>n.root).sort(priority);
    const parent = parents[Math.floor(p.seed*parents.length)];
    parent.leaves.push(p);
    p.parents = parents;
  }
  // Several fibres leave a bright hub together before fanning out. Their
  // endpoints still correspond one-to-one to the recorded asset IDs.
  for (const p of roots) {
    const n = p.leaves.length;
    const spread = small ? .39 : Math.min(.42,.08+Math.sqrt(p.adjacent.size)*.026);
    const arms = Math.max(3,Math.ceil(Math.sqrt(n)*.78));
    p.leaves.forEach((q,i)=>{
      const f = fraction(q.id+'f'), d = .27+.73*Math.sqrt(f);
      const arm = (i%arms)/arms;
      const a = turn*(arm+p.seed)+d*.95+(q.seed-.5)*.56;
      const r = spread*d*(.85+.31*Math.cos(arm*turn*3));
      q.x = p.x + Math.cos(a)*r;
      q.y = p.y + Math.sin(a)*r*1.17;
      q.z = p.z + (fraction(q.id+'z')-.5)*spread*1.7;
      if (q.parents.length>1) {
        for (const axis of ['x','y','z']) {
          const mean = q.parents.reduce((v,h)=>v+h[axis],0)/q.parents.length;
          q[axis] += (mean-p[axis])*.66;
        }
      }
    });
  }
  lonely.forEach((p,i)=>{
    const a = i*2.4, r = Math.sqrt((i+.3)/lonely.length);
    const radius = (roots.length ? .48+.49*r : .86*r);
    p.x = Math.cos(a)*radius;
    p.y = Math.sin(a)*radius*.89;
    p.z = fraction(p.id+'z')-.5;
    if (points.length === 1) p.x=p.y=p.z=0;
  });
  const edges = links.map(([a,b])=>{
    const [from,to] = priority(points[a],points[b])<=0 ? [points[a],points[b]] : [points[b],points[a]];
    return { from,to, seed:fraction(from.id+to.id), tone:to.hub ? from.tone : to.tone };
  });
  return { points, ordered, edges, roots };
}
