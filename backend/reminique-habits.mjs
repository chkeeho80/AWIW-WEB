// What the person always does with work like this: counted on this PC from the earlier works that mean the same. One vote for each day, so that
// an evening of trying does not count as a habit; a thing is one when it was so on at least three days and nearly every time.
const fewest=3,nearly=.9;
const stem=name=>String(name||'').split(/[\\/]/).pop().replace(/\.(?:safetensors|ckpt|pt|pth|bin|gguf|sft)$/i,'').toLowerCase();
export const shapeOf=(width,height)=>!(width>0 && height>0)?undefined:width>height*1.05?'landscape':height>width*1.05?'portrait':'square';
const most=(counts)=>[...counts].sort((a,b)=>b[1]-a[1])[0];
const count=(map,key,n=1)=>map.set(key,(map.get(key)||0)+n);

/** `rows`: each {id,at,width,height,seconds?,model?,loras?}. `now`: what the work at hand has; what it does not say has not been decided. */
export function habitsIn(rows,now={}) {
  const days=new Map();
  for (const row of rows) {const day=new Date(row.at-5*3_600_000).toDateString();if (!days.has(day)) days.set(day,[]);days.get(day).push(row);}
  // What each day was mostly so. `of`: what it is so in, where not everything says it.
  function held(read) {
    const votes=new Map();let of=0;
    for (const list of days.values()) {
      const counts=new Map();
      for (const row of list) {const value=read(row);if (value!==undefined && value!=='') count(counts,value);}
      if (!counts.size) continue;
      of++;const [value,n]=most(counts);if (n>list.length/2) count(votes,value);
    }
    const top=most(votes);
    return top && top[1]>=fewest && top[1]>=of*nearly?{value:top[0],days:top[1]}:undefined;
  }
  const same=(read,value)=>rows.filter(row=>read(row)===value).sort((a,b)=>b.at-a.at),found=[];
  const add=(what,read,is)=>{
    const habit=held(read);
    if (!habit || is(habit.value)) return;
    const like=same(read,habit.value),seen=new Set(),pictures=like.filter(row=>{const day=new Date(row.at).toDateString();return !seen.has(day) && seen.add(day);}).slice(0,5);
    found.push({what,value:habit.value,days:habit.days,pictures:pictures.map(({id,at})=>({id,at})),like});
  };
  const shape=row=>shapeOf(row.width,row.height),[width,height]=String(now.size||'').split(/[×x]/i).map(Number),own=now.shape||shapeOf(width,height);
  add('shape',shape,value=>value===own);
  const last=found.at(-1);
  if (last) {
    // The size those pictures mostly had.
    const sizes=new Map();for (const row of last.like) count(sizes,row.width+'x'+row.height);
    const [size]=most(sizes);[last.width,last.height]=size.split('x').map(Number);
  }
  add('seconds',row=>row.seconds && Math.round(row.seconds),value=>value===(now.seconds===undefined?undefined:Math.round(now.seconds)));
  add('model',row=>row.model && stem(row.model),value=>!now.model || value===stem(now.model));
  const loras=new Set(rows.flatMap(row=>(row.loras||[]).map(stem))),mine=(now.loras||[]).map(row=>stem(row.name));
  // A LoRA belongs to its model: with another one it says nothing.
  const fits=rows.some(row=>row.model && stem(row.model)===stem(now.model));
  if (fits) for (const name of loras) add('lora',row=>(row.loras||[]).some(lora=>stem(lora)===name)?name:'-',value=>value==='-' || mine.includes(value));
  return found.map(({like:_,...habit})=>habit);
}
