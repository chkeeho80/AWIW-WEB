import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

test('node-only verifier preserves strict bundles and verifies installed private prompts against independent originals',t=>{
 const python=process.env.AWIW_TEST_PYTHON||(process.platform==='win32'?'python':'python3');
 const probe=spawnSync(python,['--version'],{encoding:'utf8',windowsHide:true});
 if(probe.error?.code==='ENOENT')return t.skip('Python is required for the standalone distribution verifier.');
 assert.equal(probe.status,0,probe.stderr);
 const result=spawnSync(python,['-B',fileURLToPath(new URL('./test_verify_node_only_pack.py',import.meta.url))],{encoding:'utf8',windowsHide:true});
 assert.equal(result.status,0,result.stdout+result.stderr);
 assert.match(result.stderr,/Ran 7 tests/);
});
