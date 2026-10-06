import test from 'node:test';
import assert from 'node:assert/strict';
import { graphFor, checkValue, definitions, choices, kind } from '../backend/comfy-composer-graph.mjs';
import { audioGraphFor, audioCheckValue, audioDefinitions, audioChoices, audioKind } from '../backend/comfy-audio-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';

const node = (class_type, inputs, title = class_type) => ({class_type,inputs,_meta:{title}});
const previewSchema = () => ({
  input:{required:{source:['*',{}]}},input_order:{required:['source']},
  output:['STRING'],output_name:['STRING'],output_node:true,python_module:'comfy_extras.nodes_preview_any',
});

test('native PreviewAny keeps its wildcard socket and records actual source types in round-trippable Composer links', () => {
  for (const outputType of ['STRING','IMAGE','AUDIO','INT']) {
    const schemas = {
      Producer:{input:{required:{instruction:['STRING',{multiline:true}]}},input_order:{required:['instruction']},output:[outputType],output_name:['value']},
      PreviewAny:previewSchema(),
    };
    const prompt = {'1':node('Producer',{instruction:'설명할 장면'},'My prompt source'),'2':node('PreviewAny',{source:['1',0]},'Generated prompt')};
    const before = structuredClone(schemas), graph = graphFor(prompt,schemas);
    assert.equal(graph.nodes[1].inputs[0].type,'*');
    assert.equal(graph.links[0][5],outputType);
    assert.equal(graph.nodes[0].outputs[0].type,outputType);
    assert.equal(graph.nodes[1].inputs[0].link,graph.links[0][0]);
    assert.deepEqual(normalizeWorkflow(graph,schemas).prompt,prompt);
    assert.deepEqual(schemas,before,'Serializing a preview must not rewrite the native wildcard schema');
  }
});

test('wildcard acceptance does not relax typed sockets, output slots, ordering or connected-input validation', () => {
  const schemas = {
    Producer:{input:{required:{text:['STRING',{}]}},output:['STRING']},
    PreviewAny:previewSchema(),
    TypedSink:{input:{required:{value:['IMAGE',{}]}},output:[]},
  };
  const invalid = inputs => ({'1':node('Producer',{text:'A scene'}),'2':node('PreviewAny',inputs)});
  for (const source of [['1',1],['missing',0]]) assert.throws(()=>graphFor(invalid({source}),schemas),{code:'invalid_music_graph',statusCode:400});
  assert.throws(()=>graphFor({'1':node('Producer',{text:'A scene'}),'2':node('TypedSink',{value:['1',0]})},schemas),{code:'invalid_music_graph'});
  assert.throws(()=>graphFor({'1':node('PreviewAny',{source:['2',0]}),'2':node('Producer',{text:'A scene'})},schemas),{code:'invalid_music_graph'});
  assert.throws(()=>graphFor(invalid({source:'Unconnected text'}),schemas),{code:'incompatible_music_node'});
});

test('nested native DynamicCombo dotted controls and generation seeds survive the editable workflow parser', () => {
  const schema = {
    input:{required:{text:['STRING',{}],mode:['COMFY_DYNAMICCOMBO_V3',{options:[
      {key:'compose',inputs:{required:{quality:[['V0','V2'],{default:'V0'}],seed:['INT',{min:0,max:100,control_after_generate:true}],tone:['COMFY_DYNAMICCOMBO_V3',{options:[
        {key:'warm',inputs:{required:{gain:['FLOAT',{min:0,max:2,default:1}]}}},
        {key:'clean',inputs:{required:{}}},
      ]}]}}},
      {key:'simple',inputs:{required:{}}},
    ]}]}},input_order:{required:['text','mode']},output:['STRING'],
  };
  const schemas = {Composer:schema,PreviewAny:previewSchema()};
  const prompt = {'1':node('Composer',{text:'A quiet evening',mode:'compose','mode.quality':'V2','mode.seed':42,'mode.tone':'warm','mode.tone.gain':1.5}),'2':node('PreviewAny',{source:['1',0]})};
  const graph = graphFor(prompt,schemas), first = graph.nodes[0];
  assert.equal(first.widgets_values_named['mode.tone.gain'],1.5);
  assert.equal(first.widgets_values_named.control_after_generate,'fixed');
  assert.deepEqual(first.widgets_values,['A quiet evening','compose','V2',42,'fixed','warm',1.5]);
  assert.deepEqual(normalizeWorkflow(graph,schemas).prompt,prompt);
  const changed = structuredClone(prompt);changed['1'].inputs['mode.tone.gain']=3;
  assert.throws(()=>graphFor(changed,schemas),{code:'incompatible_music_node'});
  const inactive = structuredClone(prompt);inactive['1'].inputs.mode='simple';
  assert.throws(()=>graphFor(inactive,schemas),{code:'incompatible_music_node'});
});

test('audio helper exports retain their identity and diagnostic codes after generic Composer extraction', () => {
  assert.equal(audioGraphFor,graphFor);assert.equal(audioCheckValue,checkValue);
  assert.equal(audioDefinitions,definitions);assert.equal(audioChoices,choices);assert.equal(audioKind,kind);
  assert.throws(()=>audioCheckValue('KSampler','steps',['INT',{min:1,max:100}],0),{code:'incompatible_music_node',statusCode:400});
});
