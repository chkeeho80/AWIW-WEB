import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {NODE_GUIDE} from '../src/comfy-node-guide-data.js';

const root=new URL('../resources/awiw-comfy-nodes/',import.meta.url);
const contract=JSON.parse(await readFile(new URL('contracts/awiw_contracts.json',root),'utf8'));
const inventory=contract.pack.registration.registered_nodes;
const types={String:'STRING',Int:'INT',Float:'FLOAT',Model:'MODEL',Clip:'CLIP',Vae:'VAE',Image:'IMAGE',Latent:'LATENT',Conditioning:'CONDITIONING',Mask:'MASK',ControlNet:'CONTROL_NET',AnyType:'*',Autogrow:'STRING[]'};

// Read only literal schema declarations: importing the Python pack would load
// ComfyUI/model libraries and turn documentation validation into a runtime test.
function callBody(source,start){
  let depth=1,quote=null,escaped=false;
  for(let index=start;index<source.length;index++){
    const char=source[index];
    if(quote){if(escaped)escaped=false;else if(char==='\\')escaped=true;else if(char===quote)quote=null;continue;}
    if(char==='#'){const newline=source.indexOf('\n',index);index=newline<0?source.length:newline;continue;}
    if(char==='"'||char==="'"){quote=char;continue;}
    if(char==='(')depth++;
    if(char===')'&&!--depth)return source.slice(start,index);
  }
  assert.fail('Unclosed schema call');
}
function extract(schema,fullSource){
  const result={inputs:[],outputs:[],controls:[]};
  for(const match of schema.matchAll(/io\.(\w+(?:\([^)]*\))?)\.(Input|Output)\(/g)){
    const body=callBody(schema,match.index+match[0].length);
    const first=body.match(/^\s*(?:["']([^"']+)["']|([A-Z_]+))/);
    assert.ok(first,match[0]);
    let name=first[1];
    if(!name){name=fullSource.match(new RegExp(`^${first[2]}\\s*=\\s*["']([^"']+)["']`,'m'))?.[1];assert.ok(name,first[2]);}
    const control=match[2]==='Input'&&(/\bsocketless\s*=\s*True/.test(body)||(/\bdefault\s*=/.test(body)&&!/\bforce_input\s*=\s*True/.test(body)));
    if(control){
      const label=body.match(/\bdisplay_name\s*=\s*["']([^"']+)["']/)?.[1];
      const fallback=name.replaceAll('_',' ');result.controls.push(label||fallback[0].toUpperCase()+fallback.slice(1));
    }else{
      const type=match[1].startsWith('Custom(')?'FLOAT / INT':types[match[1]]||match[1].toUpperCase();
      result[match[2]==='Input'?'inputs':'outputs'].push(`${name} · ${type}`);
    }
  }
  return result;
}

test('node guide covers the canonical bundle once and separates internal nodes and frontend tools',()=>{
  assert.equal(inventory.length,22);
  assert.equal(new Set(NODE_GUIDE.map(row=>row.id)).size,NODE_GUIDE.length);
  assert.deepEqual(NODE_GUIDE.filter(row=>row.nodeId).map(row=>row.nodeId).sort(),inventory.map(row=>row.node_id).sort());
  for(const source of inventory){
    const entry=NODE_GUIDE.find(row=>row.nodeId===source.node_id);
    assert.equal(entry.name,source.display_name);
    assert.equal(entry.factory,source.factory);
    assert.equal(entry.source,`${source.module.slice(1).replaceAll('.','/')}.py`);
    assert.equal(entry.group==='internal',source.visibility==='internal');
  }
  const pocket=NODE_GUIDE.find(row=>row.id==='NodePocket');
  assert.equal(pocket.kind,'frontend-tool');assert.equal(pocket.nodeId,null);
  assert.deepEqual(pocket.inputs,[]);assert.deepEqual(pocket.outputs,[]);
  assert.ok(!NODE_GUIDE.some(row=>['ResourceMonitor','WorkflowTimer'].includes(row.id)));
});

test('guide ports and controls match the actual bundled V3 schema declarations',async()=>{
  for(const entry of NODE_GUIDE.filter(row=>row.nodeId)){
    const source=await readFile(new URL(entry.source,root),'utf8');
    const factoryStart=source.indexOf(`def ${entry.factory}(`);assert.ok(factoryStart>=0,entry.id);
    const schemaStart=source.indexOf('return io.Schema(',factoryStart);assert.ok(schemaStart>=0,entry.id);
    const nextMethod=source.indexOf('@classmethod',schemaStart);
    const actual=extract(source.slice(schemaStart,nextMethod<0?undefined:nextMethod),source);
    for(const key of ['inputs','outputs','controls'])assert.deepEqual(entry[key],actual[key],`${entry.id} ${key}`);
  }
  const pocketSource=await readFile(new URL(NODE_GUIDE.find(row=>row.id==='NodePocket').source,root),'utf8');
  for(const action of ['Pocket selected nodes','Unfold Node Pocket','Unfold all pockets'])assert.ok(pocketSource.includes(action),action);
});

test('every guide has readable English and Korean instructions and valid related links',()=>{
  const ids=new Set(NODE_GUIDE.map(row=>row.id));
  for(const entry of NODE_GUIDE){
    assert.ok(['core','prompt','utility','internal'].includes(entry.group),entry.id);
    for(const language of ['en','ko']){
      assert.ok(entry.summary[language]?.length>20,`${entry.id} summary ${language}`);
      for(const field of ['steps','notes']){
        assert.ok(entry[field][language]?.length>0,`${entry.id} ${field} ${language}`);
        assert.ok(entry[field][language].every(text=>typeof text==='string'&&text.trim().length>10));
      }
    }
    assert.ok(/[가-힣]/.test(entry.summary.ko));
    assert.ok(entry.related.every(id=>ids.has(id)&&id!==entry.id));
  }
});
