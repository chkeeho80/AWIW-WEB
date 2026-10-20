import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createActivityService } from '../backend/activity.mjs';
import { activityId } from '../backend/activity-store.mjs';

const id = n => n.toString(16).padStart(32, '0');
const at = n => new Date(Date.parse('2026-10-18T01:00:00Z') + n * 1000).toISOString();
function warning(n, { sourceId = 'pictures', sourceKind = 'gallery', status = 'partial', time = n, action = 'scan', ...extra } = {}) {
  return { id:id(n), domain:'assets', action, status, titleEn:'Folder scan', titleKo:'폴더 스캔',
    createdAt:at(time), updatedAt:at(time), progress:{completed:1,total:1,unit:'files'},
    detail:{sourceId,sourceKind,facts:[{labelEn:'metadata',labelKo:'메타데이터',value:'1 / 1'}, {labelEn:'thumbnails',labelKo:'썸네일',value:'0 / 1 (1 failed)'}],errors:[{message:'The original decoder failure.'}]}, ...extra };
}
async function fixture(t) {
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-task-triage-'));
  let service=await createActivityService({dataDir,clock:()=>Date.parse(at(120)),pollMs:3600000});
  const sql=new DatabaseSync(join(dataDir,'activity.sqlite3'));
  t.after(async()=>{
    await service.close();sql.close();
    const child=relative(tmpdir(),dataDir);assert.ok(child&&!child.startsWith('..')&&!isAbsolute(child));
    await rm(dataDir,{recursive:true,force:true});
  });
  return {sql,get service(){return service;},async reopen(){await service.close();service=await createActivityService({dataDir,clock:()=>Date.parse(at(120)),pollMs:3600000});return service;}};
}

test('Tasks group old warnings per exact folder without changing their recorded failures or resolving them on success',async t=>{
  const f=await fixture(t),store=f.service.store;
  for(const row of [warning(1),warning(2),warning(3),warning(4,{sourceId:'other'}),warning(5,{sourceKind:'models'}),warning(6,{status:'running'}),warning(7,{status:'complete'})])store.record(row);
  const tasks=store.list();
  assert.deepEqual(tasks.items.map(item=>item.id).sort(),[id(3),id(4),id(5),id(6),id(7)]);
  assert.equal(tasks.counts.attention,3);assert.equal(tasks.counts.attentionRaw,5);assert.equal(tasks.counts.active,1);
  assert.deepEqual(tasks.items.find(item=>item.id===id(3)).scanHistory,{sourceId:'pictures',sourceKind:'gallery',earlierWarningCount:2});
  const history=store.list({view:'history'});assert.equal(history.total,7);
  assert.ok(history.items.filter(item=>[id(1),id(2),id(3)].includes(item.id)).every(item=>item.status==='partial'&&item.dismissedAt===null));
  assert.equal(store.read(id(1)).detail.errors[0].message,'The original decoder failure.');
  const older=await f.reopen();assert.equal(older.store.list().counts.attention,3);assert.equal(older.store.list().counts.attentionRaw,6,'Restart records the unfinished scan as a real new interruption.');
});

test('Legacy cards identify failed preparation stages without reading retained logs or rewriting history',async t=>{
  const f=await fixture(t),row=warning(1);
  f.service.store.record(row);
  const encoded=f.sql.prepare('SELECT summary,detail FROM activity WHERE id=?').get(row.id);
  const legacy=JSON.parse(encoded.summary);delete legacy.messageEn;delete legacy.messageKo;
  f.sql.prepare('UPDATE activity SET summary=? WHERE id=?').run(JSON.stringify(legacy),row.id);
  const item=f.service.store.list().items[0];
  assert.match(item.messageEn,/File indexing complete.*thumbnails: 1 failed/);
  assert.match(item.messageKo,/파일 색인 완료.*썸네일 1개 실패/);
  assert.equal(item.detail,undefined);
  assert.equal(f.sql.prepare('SELECT detail FROM activity WHERE id=?').get(row.id).detail,encoded.detail);
  assert.equal(JSON.parse(f.sql.prepare('SELECT summary FROM activity WHERE id=?').get(row.id).summary).messageEn,undefined);
});

test('Selecting a representative closes only its earlier same-folder warnings and keeps every history record',async t=>{
  const f=await fixture(t),store=f.service.store;
  for(const row of [warning(1),warning(2),warning(3),warning(4,{sourceId:'other'}),warning(5,{sourceKind:'models'}),warning(6,{status:'running'}),warning(7,{status:'complete'})])store.record(row);
  const result=await f.service.operations.dismissSelectedTasks({activityIds:[id(3)]});
  assert.equal(result.dismissed,3);assert.equal(result.selectedCount,1);assert.equal(result.groupedCount,2);assert.equal(result.historyRetained,true);
  assert.deepEqual(result.dismissedIds.sort(),[id(1),id(2),id(3)]);
  const remaining=store.list();assert.equal(remaining.counts.attention,2);assert.equal(remaining.counts.attentionRaw,2);
  for(const n of [1,2,3])assert.ok(store.read(id(n)).dismissedAt);
  for(const n of [4,5,6,7])assert.equal(store.read(id(n)).dismissedAt,null);
  assert.equal(store.list({view:'history'}).total,7);
  assert.equal((await f.service.operations.dismissSelectedTasks({activityIds:[id(3)]})).dismissed,0);
  const restored=await f.reopen();assert.equal(restored.store.list().counts.attention,3,'The unfinished scan becomes a fresh warning rather than resurrecting dismissed attempts.');
  for(const n of [1,2,3])assert.ok(restored.store.read(id(n)).dismissedAt);
});

test('Warnings arriving after selection survive both newer and late-delivered older timestamps',async t=>{
  const f=await fixture(t),store=f.service.store;
  store.record(warning(2,{time:20}));store.record(warning(3,{time:30}));
  const selected=store.list().items[0].id;assert.equal(selected,id(3));
  store.record(warning(4,{time:40}));store.record(warning(1,{time:10}));
  const result=await f.service.operations.dismissSelectedTasks({activityIds:[selected]});
  assert.deepEqual(result.dismissedIds.sort(),[id(2),id(3)]);
  assert.equal(store.read(id(4)).dismissedAt,null);assert.equal(store.read(id(1)).dismissedAt,null);
  assert.equal(store.list().counts.attention,1);assert.equal(store.list().counts.attentionRaw,2);
});

test('An older running attempt that reports a new failure after the selected warning is not silently closed',async t=>{
  const f=await fixture(t),store=f.service.store;
  store.record(warning(1,{status:'running'}));store.record(warning(2));
  store.record(warning(1,{updatedAt:at(20)}));
  const result=await f.service.operations.dismissSelectedTasks({activityIds:[id(2)]});
  assert.deepEqual(result.dismissedIds,[id(2)]);assert.equal(store.read(id(1)).dismissedAt,null);
});

test('Single-card dismissal also retires its older group so the next old warning cannot reappear',async t=>{
  const f=await fixture(t),store=f.service.store;store.record(warning(1));store.record(warning(2));
  const response=await f.service.handle({method:'POST',path:`/api/activity/${id(2)}/dismiss`,body:{}});
  assert.equal(response.data.id,id(2));assert.ok(response.data.dismissedAt);
  assert.equal(store.list().counts.attention,0);assert.ok(store.read(id(1)).dismissedAt);assert.equal(store.list({view:'history'}).total,2);
});

test('Batch dismissal is atomic for missing records, active tasks and a storage write failure',async t=>{
  const f=await fixture(t),store=f.service.store;store.record(warning(1));store.record(warning(2,{status:'running'}));store.record(warning(3));
  for(const [ids,code] of [[[id(1),id(2)],409],[[id(1),id(99)],404]]){
    await assert.rejects(f.service.operations.dismissSelectedTasks({activityIds:ids}),{statusCode:code});
    assert.equal(store.read(id(1)).dismissedAt,null);assert.equal(store.read(id(3)).dismissedAt,null);
  }
  f.sql.exec(`CREATE TRIGGER block_triage BEFORE UPDATE OF dismissed_at ON activity WHEN NEW.id='${id(1)}' BEGIN SELECT RAISE(ABORT,'fixture storage failure'); END;`);
  await assert.rejects(f.service.operations.dismissSelectedTasks({activityIds:[id(3)]}),/fixture storage failure/);
  assert.equal(store.read(id(1)).dismissedAt,null);assert.equal(store.read(id(3)).dismissedAt,null);
  f.sql.exec('DROP TRIGGER block_triage');
  assert.equal((await f.service.operations.dismissSelectedTasks({activityIds:[id(3)]})).dismissed,2);
});

test('Bulk boundary validates copied IDs, limits, request fields and aborts before changing records',async t=>{
  const f=await fixture(t),ops=f.service.operations;f.service.store.record(warning(1));
  for(const activityIds of [null,[],['bad'],[id(1),id(1)],Array.from({length:101},(_,n)=>id(n+1))])await assert.rejects(ops.dismissSelectedTasks({activityIds}),{statusCode:400});
  await assert.rejects(ops.dismissSelectedTasks({activityIds:[id(1)],all:true}),{statusCode:400});
  const controller=new AbortController();controller.abort();await assert.rejects(ops.dismissSelectedTasks({activityIds:[id(1)]},{signal:controller.signal}),{statusCode:499});
  assert.equal(f.service.store.read(id(1)).dismissedAt,null);
  const input={activityIds:[id(1)]},pending=ops.dismissSelectedTasks(input);input.activityIds[0]=id(99);
  assert.equal((await pending).dismissed,1);
});

test('Expanded groups can exceed 100 rows while only 100 selected representatives are accepted',async t=>{
  const f=await fixture(t),store=f.service.store;
  for(let n=1;n<=140;n++)store.record(warning(n));
  const result=await f.service.operations.dismissSelectedTasks({activityIds:[id(140)]});
  assert.equal(result.dismissed,140);assert.equal(result.groupedCount,139);assert.equal(store.list().counts.attention,0);assert.equal(store.list({view:'history'}).total,140);
});

test('Scoped history links expose all attempts with stable page boundaries while Tasks counts stay grouped',async t=>{
  const f=await fixture(t),store=f.service.store;
  for(const row of [warning(1),warning(2),warning(3),warning(4,{sourceId:'other'}),warning(5,{sourceKind:'models'})])store.record(row);
  const filters={view:'history',sourceId:'pictures',sourceKind:'gallery',limit:2};
  const first=await f.service.operations.listActivity(filters);assert.equal(first.total,3);assert.equal(first.counts.attention,1);assert.equal(first.counts.attentionRaw,3);
  const next=await f.service.operations.listActivity({...filters,before:first.nextCursor});assert.equal(next.items.length,1);
  assert.deepEqual([...first.items,...next.items].map(item=>item.id),[id(3),id(2),id(1)]);
  for(const invalid of [{sourceId:'pictures'},{sourceKind:'gallery'},{sourceId:'pictures',sourceKind:'music'}])await assert.rejects(f.service.operations.listActivity(invalid),{statusCode:400});
});

test('HTTP bulk contract supports optional summary queries and rejects unsupported mutations',async t=>{
  const f=await fixture(t);f.service.store.record(warning(1));
  for(const query of ['view=full','view=summary&view=summary','all=true'])await assert.rejects(f.service.handle({method:'POST',path:'/api/activity/dismiss-selected',query:new URLSearchParams(query),body:{activityIds:[id(1)]}}),{statusCode:400});
  const result=await f.service.handle({method:'POST',path:'/api/activity/dismiss-selected',query:new URLSearchParams('view=summary'),body:{activityIds:[id(1)]}});
  assert.deepEqual(result.data,{dismissed:1,selectedCount:1,groupedCount:0,dismissedIds:[id(1)],historyRetained:true});
});

test('Non-scan warnings and unidentified sources remain independent tasks',async t=>{
  const f=await fixture(t),store=f.service.store;
  store.record(warning(1,{action:'model-delete'}));store.record(warning(2,{action:'model-delete'}));
  store.record(warning(3,{detail:{facts:[],errors:[]}}));store.record(warning(4,{detail:{facts:[],errors:[]}}));
  assert.equal(store.list().counts.attention,4);assert.equal(store.list().counts.attentionRaw,4);
  const result=await f.service.operations.dismissSelectedTasks({activityIds:[id(2),id(4)]});assert.equal(result.dismissed,2);assert.equal(result.groupedCount,0);
});

test('Producer scan events keep actual warning status and provide stage failure summaries',async t=>{
  const f=await fixture(t),data={id:'pictures',name:'Pictures',path:'C:\\fixture-pictures',progress:{runId:'one',startedAt:at(1),updatedAt:at(2),phase:'complete',status:'complete',indexed:3,total:3,metadata:{completed:2,total:3,failed:1},thumbnails:{completed:1,total:3,failed:2},search:{completed:3,total:3,failed:0}}};
  f.service.capture({kind:'scan',sourceKind:'gallery',data});
  const item=f.service.store.read(activityId('scan:gallery:pictures:one'));
  assert.equal(item.status,'partial');assert.match(item.messageKo,/메타데이터 1개 실패.*썸네일 2개 실패/);assert.equal(item.progress.completed,3);
});
