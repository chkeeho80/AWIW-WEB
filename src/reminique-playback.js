import { arrangeMemories } from './reminique-layout.js';

function lastAt(list,at) {
  let lo=0, hi=list.length;
  while (lo<hi) {
    const middle=Math.floor((lo+hi)/2);
    if (list[middle]<=at) lo=middle+1;
    else hi=middle;
  }
  return lo-1;
}

// Place each point once, then replay only its dated appearances. The map is
// cumulative. A detached asset is still a memory, while its line disappears.
export function compilePlayback({nodes,moments}) {
  const touches=nodes.map(()=>[]), transitions=new Map(), links=[];
  const key=(a,b)=>a<b?a+'/'+b:b+'/'+a;
  const workLinks=new Map();
  function setLine(a,b,i,connected) {
    if (a===b) return;
    const id=key(a,b);
    if (!transitions.has(id)) {
      if (!connected) return;
      transitions.set(id,[]);
      links.push([a,b]);
      if (nodes[a].kind==='work') {
        if (!workLinks.has(a)) workLinks.set(a,[]);
        workLinks.get(a).push(b);
      }
    }
    const list=transitions.get(id);
    if ((list.length%2===1)!==connected) list.push(i);
  }
  moments.forEach(({point,action,asset,inputs},i)=>{
    touches[point].push(i);
    if (action==='restored') for (const b of workLinks.get(point)||[]) setLine(point,b,i,false);
    if (asset!=null) {
      touches[asset].push(i);
      setLine(point,asset,i,action!=='removed');
    }
    for (const input of inputs||[]) {
      touches[input].push(i);
      setLine(point,input,i,true);
    }
  });
  const layout=arrangeMemories({nodes,links});
  const dates=layout.edges.map(e=>transitions.get(key(e.from.index,e.to.index)));
  const visible=(p,i)=>touches[p.index][0]<=i;
  const lastTouch=(p,i)=>{
    const list=touches[p.index];
    return list[lastAt(list,i)];
  };
  // Binary search each edge's switch points so seeking backwards never
  // depends on the preceding frame. Reuse render objects across frames.
  function frame(i) {
    const points=layout.points.filter(p=>visible(p,i));
    for (const p of points) p.adjacent.clear();
    const edges=layout.edges.filter((e,k)=>{
      if (lastAt(dates[k],i)%2!==0) return false;
      e.from.adjacent.add(e.to);
      e.to.adjacent.add(e.from);
      return true;
    });
    const roots=layout.roots.filter(p=>visible(p,i)&&(p.hub||p.adjacent.size));
    const ordered=layout.ordered.filter(p=>visible(p,i));
    const marker=layout.points[moments[i].point];
    return {points,edges,ordered,roots,marker,replay:true};
  }
  return {frame,lastTouch,points:layout.points};
}
