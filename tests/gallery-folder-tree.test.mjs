import test from 'node:test';
import assert from 'node:assert/strict';
import {buildGalleryFolderTree,folderTreeKey} from '../src/gallery-folder-tree.js';

test('Gallery reconstructs intermediate folders and counts each image once in its ancestors',()=>{
 const sources=[{id:'library',name:'Pictures',path:'D:\\Pictures',count:13}];
 const folders=[
  {sourceId:'library',folder:'',count:2},
  {sourceId:'library',folder:'Trips\\2026\\Seoul',count:4},
  {sourceId:'library',folder:'Trips\\2026\\Busan',count:3},
  {sourceId:'library',folder:'Trips',count:1},
  {sourceId:'library',folder:'Portraits',count:3},
 ];
 const [root]=buildGalleryFolderTree(sources,folders);
 assert.equal(root.sourceId,'library');assert.equal(root.path,'');assert.equal(root.fullPath,'D:\\Pictures');
 assert.equal(root.name,'Pictures');assert.equal(root.count,13);assert.equal(root.directCount,2);
 const trips=root.children.find(node=>node.name==='Trips'),year=trips.children[0];
 assert.equal(trips.path,'Trips');assert.equal(trips.directCount,1);assert.equal(trips.count,8);
 assert.equal(year.name,'2026');assert.equal(year.path,'Trips\\2026');assert.equal(year.directCount,0);assert.equal(year.count,7);
 assert.equal(year.fullPath,'D:\\Pictures\\Trips\\2026');
 assert.deepEqual(year.children.map(node=>[node.name,node.count]),[['Busan',3],['Seoul',4]]);
 assert.equal(root.children.reduce((total,node)=>total+node.count,root.directCount),root.count);
});

test('root totals remain the source totals while a scan has not returned every folder yet',()=>{
 const [root]=buildGalleryFolderTree([{id:'scan',name:'Scanning',path:'/home/user/Images',count:40000}],[{sourceId:'scan',folder:'ready',count:7}]);
 assert.equal(root.count,40000);assert.equal(root.directCount,0);assert.equal(root.children[0].count,7);
});

test('identical names in separate source roots and branches remain independently selectable',()=>{
 const roots=buildGalleryFolderTree([
  {id:'first',name:'Pictures',path:'D:\\First\\Pictures',count:6},
  {id:'second',name:'Pictures',path:'D:\\Second\\Pictures',count:8},
 ],[
  {sourceId:'first',folder:'A\\Shared',count:2},
  {sourceId:'first',folder:'B\\Shared',count:4},
  {sourceId:'second',folder:'A\\Shared',count:8},
 ]);
 const leaves=roots.flatMap(root=>root.children.flatMap(branch=>branch.children));
 assert.deepEqual(leaves.map(node=>node.name),['Shared','Shared','Shared']);
 assert.deepEqual(leaves.map(node=>node.count),[2,4,8]);
 assert.equal(new Set(leaves.map(node=>folderTreeKey(node.sourceId,node.path))).size,3);
 assert.equal(leaves[2].fullPath,'D:\\Second\\Pictures\\A\\Shared');
});

test('Windows drive and UNC roots use Windows separators without losing the share path',()=>{
 const roots=buildGalleryFolderTree([
  {id:'drive',name:'Pictures',path:'D:\\',count:1},
  {id:'share',name:'Media',path:'\\\\nas\\Media',count:2},
 ],[
  {sourceId:'drive',folder:'Folder\\Child',count:1},
  {sourceId:'share',folder:'Folder\\Child',count:2},
 ]);
 assert.equal(roots.find(root=>root.sourceId==='drive').children[0].children[0].fullPath,'D:\\Folder\\Child');
 assert.equal(roots.find(root=>root.sourceId==='share').children[0].children[0].fullPath,'\\\\nas\\Media\\Folder\\Child');
 assert.equal(roots.find(root=>root.sourceId==='share').children[0].children[0].path,'Folder\\Child');
});

test('POSIX paths preserve backslashes as filename characters rather than splitting them',()=>{
 const [root]=buildGalleryFolderTree([{id:'posix',name:'Images',path:'/home/user/Images',count:3}],[
  {sourceId:'posix',folder:'literal\\name/Child',count:2},
  {sourceId:'posix',folder:'literal/name/Child',count:1},
 ]);
 assert.deepEqual(root.children.map(node=>node.name).sort(),['literal','literal\\name']);
 const literal=root.children.find(node=>node.name==='literal\\name');
 assert.equal(literal.children[0].path,'literal\\name/Child');
 assert.equal(literal.children[0].fullPath,'/home/user/Images/literal\\name/Child');
 assert.equal(literal.count,2);
});

test('folder selection keys preserve punctuation and cannot collide at a separator boundary',()=>{
 const sourceId='source|with:"quoted"',path='50%_!/[raw]\\folder';
 assert.deepEqual(JSON.parse(folderTreeKey(sourceId,path)),[sourceId,path]);
 assert.notEqual(folderTreeKey('a','b|c'),folderTreeKey('a|b','c'));
 const [root]=buildGalleryFolderTree([{id:sourceId,name:'Images',path:'/images',count:2}],[{sourceId,folder:path,count:2}]);
 const child=root.children[0].children[0];
 assert.equal(child.name,'[raw]\\folder');assert.equal(child.path,path);
 assert.equal(folderTreeKey(child.sourceId,child.path),folderTreeKey(sourceId,path));
});

test('folder construction leaves cached API objects unchanged and sorts sibling names',()=>{
 const sources=[{id:'source',name:'Images',path:'/images',count:3}],folders=[
  {sourceId:'source',folder:'zebra',count:1},
  {sourceId:'source',folder:'alpha',count:2},
 ];
 const original=structuredClone({sources,folders});
 assert.deepEqual(buildGalleryFolderTree(sources,folders)[0].children.map(node=>node.name),['alpha','zebra']);
 assert.deepEqual({sources,folders},original);
});

test('Gallery count ordering sorts sibling sets while preserving hierarchy, identities and subtree totals',()=>{
 const sources=[{id:'z',name:'Library 10',path:'/z',count:8},{id:'a',name:'Library 2',path:'/a',count:8},{id:'b',name:'Archive',path:'/b',count:1}];
 const folders=[{sourceId:'z',folder:'Branch 10/Leaf',count:2},{sourceId:'z',folder:'Branch 2/Leaf',count:5},{sourceId:'z',folder:'Branch 2/Other',count:1},{sourceId:'a',folder:'Separate',count:8}];
 const before=structuredClone({sources,folders}),tree=buildGalleryFolderTree(sources,folders,'en','count-desc');
 assert.deepEqual(tree.map(node=>node.sourceId),['a','z','b']);
 const z=tree.find(node=>node.sourceId==='z');
 assert.deepEqual(z.children.map(node=>[node.name,node.count]),[['Branch 2',6],['Branch 10',2]]);
 assert.deepEqual(z.children[0].children.map(node=>[node.path,node.count]),[['Branch 2/Leaf',5],['Branch 2/Other',1]]);
 assert.equal(folderTreeKey(z.children[0].children[0].sourceId,z.children[0].children[0].path),'["z","Branch 2/Leaf"]');
 const ascending=buildGalleryFolderTree(sources,folders,'en','count');
 assert.deepEqual(ascending.map(node=>node.sourceId),['b','a','z']);
 assert.deepEqual(ascending.find(node=>node.sourceId==='z').children.map(node=>node.name),['Branch 10','Branch 2']);
 assert.deepEqual({sources,folders},before);
});

test('Gallery descendant file timestamps propagate to intermediate folders and registered roots',()=>{
 const sources=[{id:'first',name:'First',path:'/first',count:4,lastScanAt:'2099-01-01'},{id:'second',name:'Second',path:'/second',count:1},{id:'empty',name:'Empty',path:'/empty',count:0,lastScanAt:'2099-01-01'}];
 const folders=[
  {sourceId:'first',folder:'',count:1,latestModified:'2024-01-01',oldestModified:'2024-01-01'},
  {sourceId:'first',folder:'Parent/Newest',count:2,latestModified:'2026-09-01',oldestModified:'2025-06-01'},
  {sourceId:'first',folder:'Parent/Oldest',count:1,latestModified:'2025-01-01',oldestModified:'2020-01-01'},
  {sourceId:'second',folder:'Album',count:1,latestModified:'2026-10-01',oldestModified:'2022-01-01'},
 ];
 const before=structuredClone({sources,folders}),recent=buildGalleryFolderTree(sources,folders,'en','recent');
 assert.deepEqual(recent.map(node=>node.sourceId),['second','first','empty']);
 const first=recent.find(node=>node.sourceId==='first'),parent=first.children[0];
 assert.equal(first.latestModified,'2026-09-01');assert.equal(first.oldestModified,'2020-01-01');
 assert.equal(parent.latestModified,'2026-09-01');assert.equal(parent.oldestModified,'2020-01-01');
 assert.deepEqual(parent.children.map(node=>node.name),['Newest','Oldest']);
 const oldest=buildGalleryFolderTree(sources,folders,'en','oldest');
 assert.deepEqual(oldest.map(node=>node.sourceId),['first','second','empty']);
 assert.deepEqual(oldest[0].children[0].children.map(node=>node.name),['Oldest','Newest']);
 assert.deepEqual({sources,folders},before);
});
