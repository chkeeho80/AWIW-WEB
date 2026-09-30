import test from 'node:test';
import assert from 'node:assert/strict';
import { inferNodeFolderName, nodeInstallPreview, validNodeFolderName } from '../src/comfy-install-path.js';

test('repository basename becomes the folder, not the author or the .git suffix', () => {
  assert.equal(inferNodeFolderName('https://github.com/example/My-Comfy-Node.git/', 'git'), 'My-Comfy-Node');
  assert.equal(inferNodeFolderName('https://gitlab.com/group/subgroup/MyNode', 'git'), 'MyNode');
  for (const url of ['https://github.com/example', 'https://github.com/example/MyNode/tree/main', 'https://user:pass@github.com/example/MyNode', 'https://github.com/example/MyNode?foo=bar', 'file:///tmp/node', 'https://github.com/example/a%2Fb.git']) assert.equal(inferNodeFolderName(url, 'git'), '');
});

test('destination follows the selected installation and optional name, on Windows and POSIX', () => {
  const source = 'https://github.com/example/MyNode';
  assert.equal(nodeInstallPreview({ root:'E:\\AI Apps\\Comfy', source }).path, 'E:\\AI Apps\\Comfy\\custom_nodes\\MyNode');
  assert.equal(nodeInstallPreview({ root:'/home/user/Comfy', source }).path, '/home/user/Comfy/custom_nodes/MyNode');
  assert.equal(nodeInstallPreview({ root:'/unused',customNodesPath:'/verified/Comfy/custom_nodes',source,name:'MyNode-test' }).path, '/verified/Comfy/custom_nodes/MyNode-test');
  assert.equal(nodeInstallPreview({ root:'/Comfy',source,name:'' }).name, 'MyNode');
});

test('local import uses the source basename and rejects unsafe override names', () => {
  assert.equal(inferNodeFolderName('E:\\Node development\\내 노드\\', 'local'), '내 노드');
  assert.equal(inferNodeFolderName('/home/user/my node/', 'local'), 'my node');
  for (const name of ['../escape','foo/bar','foo\\bar','CON','nul.txt','.hidden','foo.disabled','foo.','foo ','a..b','a*','😀']) assert.equal(validNodeFolderName(name), false, name);
  assert.equal(nodeInstallPreview({root:'/Comfy',source:'/tmp/my-node',kind:'local',name:'../escape'}).valid, false);
});

test('active and disabled collisions are blocked, but unrelated installations are not', () => {
  const options={root:'E:\\Comfy',source:'https://github.com/example/MyNode'};
  assert.equal(nodeInstallPreview({...options,nodes:[{path:'e:\\comfy\\custom_nodes\\mynode'}]}).collision,true);
  assert.equal(nodeInstallPreview({...options,nodes:[{path:'E:\\Comfy\\custom_nodes\\MyNode.disabled'}]}).collision,true);
  assert.equal(nodeInstallPreview({...options,nodes:[{path:'E:\\Comfy\\custom_nodes\\.disabled\\MyNode'}]}).collision,true);
  assert.equal(nodeInstallPreview({root:'/Comfy',source:options.source,nodes:[{path:'/Comfy/custom_nodes/mynode'}]}).collision,true);
  assert.equal(nodeInstallPreview({...options,nodes:[{path:'D:\\OtherComfy\\custom_nodes\\MyNode'}]}).collision,false);
});

test('safe override adapts a reserved basename, never an invalid repository route', () => {
  assert.equal(nodeInstallPreview({root:'/Comfy',source:'https://github.com/example/CON.git',name:'SafeNode'}).valid,true);
  for (const source of ['https://github.com/example/a%2Fb.git','https://github.com/ex%2Fample/Node','https://github.com/example//Node']) assert.equal(nodeInstallPreview({root:'/Comfy',source,name:'SafeNode'}).valid,false);
  assert.equal(validNodeFolderName('COM¹'),false);
  assert.equal(validNodeFolderName('Cafe\u0301'),true);
});
