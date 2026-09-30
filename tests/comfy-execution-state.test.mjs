import assert from 'node:assert/strict';
import test from 'node:test';
import { createExecutionState } from '../resources/awiw-comfy-nodes/web/ExecutionProgress/execution_state.js';

function graph() {
    return {
        1: { class_type: 'Loader', inputs: {}, _meta: { title: 'Chosen model' } },
        2: { class_type: 'Encoder', inputs: { model: ['1', 0], tags: ['red', 'blue'] } },
        3: { class_type: 'Latent', inputs: { dimensions: [512, 512] } },
        4: { class_type: 'Sampler', inputs: { model: ['1', 0], positive: ['2', 0], latent: ['3', 0] } },
        5: { class_type: 'Preview', inputs: { image: ['4', 0] } },
        6: { class_type: 'Archive', inputs: { image: ['4', 0] } },
        99: { class_type: 'Disconnected orphan', inputs: {} },
    };
}
function fixture() {
    let time = 1000;
    const model = createExecutionState({ now: () => time });
    return { model, advance: value => { time += value; }, start: () => { model.setGraph('run', graph(), ['5', '6']); return model.event('execution_start', { prompt_id: 'run' }); } };
}
function states(model, nodes, prompt_id = 'run') { return model.event('progress_state', { prompt_id, nodes }); }

test('idle and unknown graph stay indeterminate; elapsed time never fabricates progress', () => {
    const f = fixture();
    assert.deepEqual(f.model.snapshot(), { status: 'idle', promptId: null, startedAt: null, endedAt: null, completed: 0, total: null, percent: null, node: null, queueRemaining: null });
    const running = f.model.event('execution_start', { prompt_id: 'run' });
    assert.equal(running.startedAt, 1000);
    assert.equal(running.total, null);
    f.advance(900000);
    assert.deepEqual(f.model.snapshot(), running);
    f.model.event('progress', { prompt_id: 'run', node: '4', value: 5, max: 10 });
    assert.equal(f.model.snapshot().node.percent, 50);
    assert.equal(f.model.snapshot().percent, null);
});

test('counts only dependencies reachable from validated outputs, deduplicating shared nodes and cached nodes', () => {
    const f = fixture();
    f.start();
    assert.equal(f.model.snapshot().total, 6);
    const cached = f.model.event('execution_cached', { prompt_id: 'run', nodes: ['1', '2', '99', '1'] });
    assert.equal(cached.completed, 2);
    assert.ok(Math.abs(cached.percent - 100 / 3) < 1e-10);
    assert.equal(f.model.event('execution_cached', { prompt_id: 'run', nodes: ['2'] }).completed, 2);
});

test('per-node progress displays metadata titles and fractional work but only success can reach 100%', () => {
    const f = fixture();
    f.start();
    let state = f.model.event('executing', '1');
    assert.deepEqual(state.node, { id: '1', label: 'Chosen model', value: null, max: null, percent: null });
    f.model.event('execution_cached', { prompt_id: 'run', nodes: ['1', '2', '3', '5', '6'] });
    state = f.model.event('progress', { prompt_id: 'run', node: '4', value: 5, max: 10 });
    assert.equal(state.node.label, 'Sampler');
    assert.equal(state.percent, 5.5 / 6 * 100);
    state = f.model.event('progress', { prompt_id: 'run', node: '4', value: 10, max: 10 });
    assert.equal(state.node.percent, 100);
    assert.equal(state.percent, 99);
    assert.equal(state.status, 'running');
    state = f.model.event('executing', null);
    assert.equal(state.status, 'running');
    assert.equal(state.endedAt, null);
    assert.equal(state.node, null);
    f.advance(2000);
    state = f.model.event('execution_success', { prompt_id: 'run' });
    assert.equal(state.percent, 100);
    assert.equal(state.completed, 6);
    assert.equal(state.endedAt, 3000);
});

test('progress_state running and finished states are authoritative and real node completion counts once', () => {
    const f = fixture(); f.start();
    states(f.model, { 1: { state: 'running', value: 0, max: 1, node_id: '1' } });
    f.model.event('executed', { prompt_id: 'run', node: '1', output: {} });
    assert.equal(f.model.snapshot().completed, 0, 'UI output can precede dynamic child execution');
    let result = states(f.model, { 1: { state: 'finished', value: 1, max: 1, node_id: '1' }, 2: { state: 'running', value: 2, max: 10, node_id: '2' } });
    assert.equal(result.completed, 1);
    assert.equal(result.node.id, '2');
    assert.equal(result.node.percent, 20);
    f.model.event('executed', { prompt_id: 'run', node: '1' });
    result = states(f.model, { 1: { state: 'finished', value: 1, max: 1, node_id: '1' }, 2: { state: 'running', value: 2, max: 10, node_id: '2' } });
    assert.equal(result.completed, 1);
});

test('dynamic children display their parent without increasing the total or finishing the parent early', () => {
    const f = fixture(); f.start();
    states(f.model, {
        4: { node_id: '4', state: 'running', value: 0, max: 1 },
        '4.child': { node_id: '4.child', parent_node_id: '4', display_node_id: '4', real_node_id: '4', state: 'running', value: 8, max: 10 },
    });
    let result = f.model.snapshot();
    assert.equal(result.node.id, '4');
    assert.equal(result.node.label, 'Sampler');
    assert.equal(result.node.percent, 80);
    assert.equal(result.total, 6);
    assert.equal(result.percent, 0, 'one dynamic child fraction is not the entire parent fraction');
    result = states(f.model, {
        4: { node_id: '4', state: 'running', value: 0, max: 1 },
        '4.child': { node_id: '4.child', parent_node_id: '4', display_node_id: '4', real_node_id: '4', state: 'finished', value: 10, max: 10 },
    });
    assert.equal(result.completed, 0);
    result = states(f.model, { 4: { node_id: '4', state: 'finished', value: 1, max: 1 } });
    assert.equal(result.completed, 1);
    assert.equal(result.total, 6);
});

test('nested dynamic parent links resolve to a real node and cycles do not recurse indefinitely', () => {
    const f = fixture(); f.start();
    const result = states(f.model, {
        '4.child': { node_id: '4.child', parent_node_id: '4', state: 'running', value: 0, max: 1 },
        '4.grandchild': { node_id: '4.grandchild', parent_node_id: '4.child', state: 'running', value: 1, max: 2 },
    });
    assert.equal(result.node.id, '4');
    assert.equal(result.node.label, 'Sampler');
    assert.doesNotThrow(() => states(f.model, { a: { parent_node_id: 'b', state: 'running' }, b: { parent_node_id: 'a', state: 'running' } }));
});

test('legacy executed events count real nodes, while string/null executing details do not imply success', () => {
    const f = fixture(); f.start();
    f.model.event('executing', '1');
    f.model.event('executed', { prompt_id: 'run', node: '1' });
    f.model.event('executed', { prompt_id: 'run', node: '1' });
    f.model.event('executed', { prompt_id: 'run', node: '4.child', display_node: '4' });
    assert.equal(f.model.snapshot().completed, 1);
    f.model.event('executing', { prompt_id: 'run', node: null });
    assert.equal(f.model.snapshot().status, 'running');
    assert.equal(f.model.snapshot().endedAt, null);
});

test('late graph data reconciles cached or finished events without resetting the run or terminal state', () => {
    const f = fixture();
    f.model.event('execution_start', { prompt_id: 'run', timestamp: 800 });
    f.model.event('execution_cached', { prompt_id: 'run', nodes: ['1', '99'] });
    assert.equal(f.model.snapshot().total, null);
    f.model.setGraph('run', graph(), ['5', '6']);
    assert.equal(f.model.snapshot().completed, 1);
    assert.equal(f.model.snapshot().startedAt, 800);
    f.model.event('execution_success', { prompt_id: 'run', timestamp: 900 });
    const finished = f.model.setGraph('run', graph(), ['5']);
    assert.equal(finished.status, 'success');
    assert.equal(finished.total, 5);
    assert.equal(finished.completed, 5);
    assert.equal(finished.percent, 100);
    assert.equal(finished.endedAt, 900);
});

test('absent output IDs or unresolved dependency links remain indeterminate, including a fast completed run', () => {
    const f = fixture();
    f.model.setGraph('run', graph());
    f.model.event('execution_start', { prompt_id: 'run' });
    assert.equal(f.model.snapshot().total, null);
    f.model.event('execution_success', { prompt_id: 'run' });
    assert.equal(f.model.snapshot().percent, null);
    const broken = graph(); broken[4].inputs.extra = ['missing', 0];
    f.model.setGraph('run', broken, ['5']);
    assert.equal(f.model.snapshot().total, null);
    assert.equal(f.model.setGraph('run', graph(), ['5']).percent, 100);
});

test('old prompt events and graph responses cannot mutate a new run, and terminal events cannot restart it', () => {
    const f = fixture(); f.start();
    f.model.event('execution_cached', { prompt_id: 'run', nodes: ['1'] });
    f.advance(50);
    const next = f.model.event('execution_start', { prompt_id: 'next' });
    assert.equal(next.completed, 0);
    assert.equal(next.total, null);
    assert.equal(next.startedAt, 1050);
    for (const type of ['progress', 'execution_cached', 'execution_success', 'execution_error', 'execution_interrupted', 'progress_state']) {
        f.model.event(type, { prompt_id: 'run', nodes: ['1'], value: 3, max: 10 });
        assert.deepEqual(f.model.snapshot(), next);
    }
    assert.deepEqual(f.model.setGraph('run', graph(), ['5']), next);
    f.model.event('execution_success', { prompt_id: 'next' });
    const terminal = f.model.snapshot();
    f.model.event('progress', { prompt_id: 'next', node: '1', value: 1, max: 2 });
    f.model.event('executing', '1');
    assert.deepEqual(f.model.snapshot(), terminal);
});

test('errors and interruptions retain partial progress and server-confirmed completed nodes', () => {
    for (const type of ['execution_error', 'execution_interrupted']) {
        const f = fixture(); f.start();
        f.model.event('progress', { prompt_id: 'run', node: '4', value: 3, max: 10 });
        f.advance(40);
        const stopped = f.model.event(type, { prompt_id: 'run', node_id: '4', executed: ['1', '2', '3'] });
        assert.equal(stopped.status, type === 'execution_error' ? 'error' : 'interrupted');
        assert.equal(stopped.completed, 3);
        assert.equal(stopped.percent, 3.3 / 6 * 100);
        assert.equal(stopped.node.percent, 30);
        assert.equal(stopped.endedAt, 1040);
        f.advance(1000);
        assert.deepEqual(f.model.snapshot(), stopped);
    }
});

test('disconnect stops stale running UI and same-run recovery preserves an actual known start time', () => {
    const f = fixture(); f.start();
    f.model.event('progress', { prompt_id: 'run', node: '4', value: 2, max: 10 });
    const disconnected = f.model.event('disconnected');
    assert.equal(disconnected.status, 'disconnected');
    assert.equal(disconnected.startedAt, 1000);
    assert.equal(disconnected.node.percent, 20);
    assert.equal(f.model.event('reconnected').status, 'disconnected');
    const recovered = f.model.event('recover', { prompt_id: 'run', timestamp: 5555 });
    assert.equal(recovered.status, 'running');
    assert.equal(recovered.startedAt, 1000);
    assert.equal(recovered.node.percent, 20);
    f.model.event('disconnected');
    assert.equal(f.model.event('progress', { prompt_id: 'run', node: '4', value: 3, max: 10 }).status, 'running');
});

test('recovering a newly discovered queued execution leaves unknown start time null', () => {
    const f = fixture();
    const state = f.model.event('recover', { prompt_id: 'already-running' });
    assert.equal(state.status, 'running');
    assert.equal(state.promptId, 'already-running');
    assert.equal(state.startedAt, null);
    f.model.event('execution_success', { prompt_id: 'already-running', timestamp: 3000 });
    assert.equal(f.model.snapshot().startedAt, null);
    assert.equal(f.model.snapshot().endedAt, 3000);
});

test('history recovery can fill a previously unknown actual start without resetting terminal state or completed work', () => {
    const f = fixture();
    f.model.event('recover', { prompt_id: 'run' });
    f.model.setGraph('run', graph(), ['5', '6']);
    f.model.event('execution_cached', { prompt_id: 'run', nodes: ['1', '2'] });
    f.model.event('progress', { prompt_id: 'run', node: '4', value: 3, max: 10 });
    const interrupted = f.model.event('execution_interrupted', { prompt_id: 'run', timestamp: 2000 });
    assert.equal(interrupted.startedAt, null);
    assert.equal(interrupted.completed, 2);
    assert.deepEqual(f.model.event('recover', { prompt_id: 'run', timestamp: 750 }), { ...interrupted, startedAt: 750 });
    assert.deepEqual(f.model.event('recover', { prompt_id: 'run', timestamp: 999 }), { ...interrupted, startedAt: 750 }, 'a later recovery cannot replace a known start');
    assert.equal(f.model.event('recover', { prompt_id: 'new-run', timestamp: 3000 }).startedAt, 3000);
    assert.equal(f.model.event('recover', { prompt_id: 'unknown-run', timestamp: NaN }).startedAt, null);
});

test('queue status is separate from execution status and invalid progress values never become NaN or fake zero', () => {
    const f = fixture(); f.start();
    assert.equal(f.model.event('status', { status: { exec_info: { queue_remaining: 3 } } }).queueRemaining, 3);
    assert.equal(f.model.event('status', { exec_info: { queue_remaining: 0 } }).status, 'running');
    assert.equal(f.model.snapshot().queueRemaining, 0);
    f.model.event('status', { queue_remaining: null });
    assert.equal(f.model.snapshot().queueRemaining, 0);
    for (const [value, max] of [[null, 10], [5, 0], [NaN, 10], [2, Infinity], ['2', 10]]) {
        const state = f.model.event('progress', { prompt_id: 'run', node: '4', value, max });
        assert.equal(state.node.percent, null);
        assert.ok(Number.isFinite(state.percent));
    }
    const copy = f.model.snapshot(); copy.node.label = 'mutated'; copy.status = 'error';
    assert.equal(f.model.snapshot().status, 'running');
    assert.equal(f.model.snapshot().node.label, 'Sampler');
});

test('bridge snapshots bound node labels and reject oversized prompt and node identifiers', () => {
    const f = fixture(), apiGraph = graph();
    apiGraph[1]._meta.title = 'x'.repeat(600);
    f.model.setGraph('run', apiGraph, ['5']);
    f.model.event('execution_start', { prompt_id: 'run' });
    assert.equal(f.model.event('executing', '1').node.label.length, 512);
    const before = f.model.snapshot();
    assert.deepEqual(f.model.event('execution_start', { prompt_id: 'x'.repeat(257) }), before);
    assert.deepEqual(f.model.setGraph('x'.repeat(257), apiGraph, ['5']), before);
    const result = states(f.model, { ['x'.repeat(257)]: { state: 'running', value: 1, max: 2 } });
    assert.equal(result.node.id, '1');
    assert.ok(result.node.id.length <= 256);
});

test('the registry default 0/1 is indeterminate until actual measured progress is available', () => {
    const f = fixture(); f.start();
    let result = states(f.model, { 1: { node_id: '1', state: 'running', value: 0, max: 1 } });
    assert.deepEqual(result.node, { id: '1', label: 'Chosen model', value: null, max: null, percent: null });
    result = f.model.event('progress', { prompt_id: 'run', node: '1', value: 0, max: 1 });
    assert.equal(result.node.value, 0);
    assert.equal(result.node.max, 1);
    assert.equal(result.node.percent, 0, 'an explicit measured 0/1 event is real progress');
    result = states(f.model, { 2: { node_id: '2', state: 'running', value: 0, max: 20 } });
    assert.equal(result.node.percent, 0, 'a real multi-step maximum makes zero meaningful');
    result = states(f.model, { 3: { node_id: '3', state: 'running', value: 0.5, max: 1 } });
    assert.equal(result.node.percent, 50);
});
