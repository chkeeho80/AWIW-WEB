import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const sourceUrl=new URL('../resources/awiw-comfy-nodes/web/WorkflowTimer/workflow_timer.js',import.meta.url);
async function loadTimer(t){
  const extensions=[],registered=[];
  class BaseNode {
    constructor(title){this.title=title;this.properties={};}
    configure(data){this.properties=structuredClone(data.properties);this.onConfigure?.(data);}
    serialize(){const data={type:this.type,title:this.title,properties:structuredClone(this.properties)};this.onSerialize?.(data);return data;}
  }
  const previousLiteGraph=Object.getOwnPropertyDescriptor(globalThis,'LiteGraph');
  const previousNode=Object.getOwnPropertyDescriptor(globalThis,'LGraphNode');
  const previousDocument=Object.getOwnPropertyDescriptor(globalThis,'document');
  const registry={};
  globalThis.LiteGraph={LGraphNode:BaseNode,registered_node_types:registry,registerNodeType(type,ctor){registered.push(type);registry[type]=ctor;ctor.category='';}};
  globalThis.LGraphNode=BaseNode;
  Object.defineProperty(globalThis,'document',{configurable:true,writable:true,value:undefined});
  const key=`__awiwTimerLegacyTest_${Math.random().toString(36).slice(2)}`;
  globalThis[key]={app:{registerExtension(extension){extensions.push(extension);}},api:{},
    element(){throw new Error('Metadata registration must not create DOM');},installStyleOnce(){},setElementText(){},ensureComfyNodeBadge(){},
    mountV3Panel(){},refreshV3PanelLifecycle(){},registerV3PanelThemeExtension(){},
    TIMER_ENGINE:{snapshot(){return {running:false};}},clampDuration:value=>value,clockText:String,installWorkflowTimerEvents(){},parseClockString:()=>null};
  const raw=await readFile(sourceUrl,'utf8');
  const source=raw.replace(/^import[\s\S]*?from\s+["'][^"']+["'];\r?\n/gm,'');
  const prelude=`const {app,api,element,installStyleOnce,setElementText,ensureComfyNodeBadge,mountV3Panel,refreshV3PanelLifecycle,registerV3PanelThemeExtension,TIMER_ENGINE,clampDuration,clockText,installWorkflowTimerEvents,parseClockString}=globalThis[${JSON.stringify(key)}];\n`;
  const module=await import(`data:text/javascript;base64,${Buffer.from(prelude+source).toString('base64')}`);
  t.after(()=>{delete globalThis[key];for(const [name,descriptor] of [['LiteGraph',previousLiteGraph],['LGraphNode',previousNode],['document',previousDocument]]){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}});
  return {module,extension:extensions.find(item=>item.name==='Anythingwhatiwant.WorkflowTimer'),registry,registered};
}

test('timer stays registered under its saved type but is omitted from native Add Node menus',async t=>{
  const {module,extension,registry,registered}=await loadTimer(t);
  extension.registerCustomNodes();extension.registerCustomNodes();
  assert.deepEqual(registered,['Anythingwhatiwant_WorkflowTimer']);
  const Node=registry[module.NODE_ID];
  assert.equal(Node.skip_list,true);assert.equal(Node.title,'Workflow Timer');
  assert.equal(Node.category,'Anythingwhatiwant/Utility');
  assert.match(Node.description,/Legacy.*AWIW.*Workspace/);
  const restored=new Node();
  restored.configure({type:'Anythingwhatiwant_WorkflowTimer',properties:{elapsed_time_str:'01:23.456',userNote:'keep'}});
  assert.equal(restored.comfyClass,'Anythingwhatiwant_WorkflowTimer');assert.equal(restored.isVirtualNode,true);
  assert.deepEqual(restored.serialize(),{type:'Anythingwhatiwant_WorkflowTimer',title:'Workflow Timer',properties:{elapsed_time_str:'01:23.456',userNote:'keep'}});
});

test('Vue receives deprecated metadata even when Comfy skipped synthesizing the hidden frontend node',async t=>{
  const {module,extension}=await loadTimer(t);
  const other={name:'AnotherNode',category:'Tests',deprecated:false};const defs=[other];
  extension.beforeRegisterVueAppNodeDefs(defs);extension.beforeRegisterVueAppNodeDefs(defs);
  assert.equal(defs.length,2);assert.equal(defs[0],other);assert.equal(other.deprecated,false);
  const timer=defs.find(item=>item.name===module.NODE_ID);
  assert.equal(timer.deprecated,true);assert.equal(timer.display_name,'Workflow Timer');
  assert.equal(timer.python_module,'custom_nodes.Anythingwhatiwant');
  assert.deepEqual(timer.input,{required:{},optional:{}});assert.deepEqual(timer.output,[]);
  assert.deepEqual(timer.output_name,[]);assert.deepEqual(timer.output_is_list,[]);assert.equal(timer.output_node,false);
  assert.match(timer.description,/existing workflows/);
  assert.doesNotThrow(()=>extension.beforeRegisterVueAppNodeDefs(undefined));
});

test('an existing Vue definition is marked deprecated without losing its native metadata',async t=>{
  const {module,extension}=await loadTimer(t);
  const definition={name:module.NODE_ID,input:{required:{}},output:[],customMetadata:'preserved'};
  const defs=[definition];extension.beforeRegisterVueAppNodeDefs(defs);
  assert.equal(defs.length,1);assert.equal(defs[0],definition);
  assert.equal(definition.deprecated,true);assert.equal(definition.customMetadata,'preserved');
  assert.match(definition.description,/execution monitor/);
});
