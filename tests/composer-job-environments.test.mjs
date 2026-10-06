import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreComposerJobEnvironments, rememberComposerJobEnvironment, composerJobEnvironment, composerJobEnvironmentGroups } from '../src/composer-job-environments.js';

test('saved result owners survive changing the current target and ignore unrelated saved entries',()=>{
  const value={'first':'original','second':'another','unrelated':'ignored'},state={environmentId:'current',jobIds:['first','second'],jobEnvironments:restoreComposerJobEnvironments(value,['first','second'],'original')};
  assert.equal(composerJobEnvironment(state,'first'),'original');assert.deepEqual(composerJobEnvironmentGroups(state),['current','original','another']);assert.deepEqual(state.jobEnvironments,{first:'original',second:'another'});assert.deepEqual(value,{first:'original',second:'another',unrelated:'ignored'});
  rememberComposerJobEnvironment(state,'new');state.jobIds.push('new');assert.equal(composerJobEnvironment(state,'new'),'current');assert.equal(composerJobEnvironment(state,'first'),'original');
});

test('an existing job uses its recorded draft environment until a new generation records its own owner',()=>{
  const state={environmentId:'old',jobIds:['saved'],jobEnvironments:restoreComposerJobEnvironments(undefined,['saved'],'old')};state.environmentId='replacement';rememberComposerJobEnvironment(state,'next');state.jobIds.push('next');assert.deepEqual(state.jobEnvironments,{saved:'old',next:'replacement'});assert.deepEqual(composerJobEnvironmentGroups(state),['replacement','old']);
});
