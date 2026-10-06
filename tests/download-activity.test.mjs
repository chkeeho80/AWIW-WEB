import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createActivityService } from '../backend/activity.mjs';
import { hubJobSummary } from '../backend/comfy-model-hub-projections.mjs';
import { civitaiDownloadJobSummary } from '../backend/civitai-mcp-projections.mjs';

test('download activity persists safe engine/resume metadata and offers the existing retry endpoint as resume', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-download-activity-'));
  let activity = await createActivityService({ dataDir });
  t.after(async () => { await activity.close(); await rm(dataDir, { recursive: true, force: true }); });
  for (const kind of ['civitai', 'comfy-model-download']) activity.capture({ kind, data: { id: 'fixture-job', kind: 'download', status: 'canceled', createdAt: new Date().toISOString(), completed: 100, total: 200, completedBytes: 100, totalBytes: 200, transfer: { engine: 'aria2', resumed: true, executable: 'private-executable', sourceUrl: 'private-provider' }, resumeAvailable: true } });
  await activity.close(); activity = await createActivityService({ dataDir });
  const items = activity.store.list({ view: 'history' }).items;
  assert.equal(items.length, 2);
  for (const item of items) {
    assert.deepEqual(item.transfer, { engine: 'aria2', resumed: true }); assert.equal(item.resumeAvailable, true);
    assert.equal(item.controls[0].labelEn, 'Resume download'); assert.match(item.controls[0].url, /\/retry$/);
  }
  assert.doesNotMatch(JSON.stringify(items), /private-executable|private-provider/);
});

test('download MCP summaries expose the engine and resumability without process or provider details', () => {
  for (const summarize of [hubJobSummary, civitaiDownloadJobSummary]) {
    const result = summarize({ transfer: { engine: 'aria2', resumed: true, executable: 'private', version: 'private', sourceUrl: 'private' }, resumeAvailable: true });
    assert.deepEqual(result.transfer, { engine: 'aria2', resumed: true }); assert.equal(result.resumeAvailable, true);
    assert.doesNotMatch(JSON.stringify(result), /private/);
    assert.equal(summarize({ transfer: { engine: 'untrusted' } }).transfer, undefined);
  }
});
