import test from 'node:test';
import assert from 'node:assert/strict';
import { renderExternalDirectorWork } from '../src/composer-director-authoring.js';
import { directorClientProject } from '../backend/director-client-project.mjs';

const escape = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const tr = key => key;
test('a retained completion never appears as a currently verified output without an explicit current probe', () => {
  for (const [currentOutput, completed, expected] of [
    [undefined, true, 'externalOutputUnchecked'],
    [{ status: 'unavailable', accessible: false, revisionMatches: null, valid: false }, false, 'externalOutputInvalid'],
    [{ status: 'revision-mismatch', accessible: true, revisionMatches: false, valid: false }, false, 'externalOutputInvalid'],
    [{ status: 'current-review-basis-changed', accessible: true, revisionMatches: true, reviewsMatch: false, valid: false }, false, 'externalOutputInvalid'],
    [{ status: 'verified', accessible: true, revisionMatches: true, reviewsMatch: true, valid: true }, true, 'externalOutputVerified'],
  ]) {
    const project = { name: 'retained', revision: 8, authoring: { requirements: [], originalRequest: '' },
      externalFilm: { recordedCompleted: true, completed, currentOutput, delivery: { assetId: 'asset-preserved' } } };
    const html = renderExternalDirectorWork(project, { tr, escape });
    assert.ok(html.includes(expected));
    assert.ok(html.includes('externalHistoricalDelivery'));
    assert.ok(html.includes('#assets/videos?asset=asset-preserved'));
    assert.ok(html.includes('externalFileAccessible'));
    assert.ok(html.includes('externalRevisionMatches'));
    assert.ok(html.includes('externalReviewsMatch'));
    assert.equal(html.includes('externalFilmCompleted'), currentOutput?.valid === true);
  }
});
test('an accessible matching historical file does not hide a changed review basis', () => {
  const project = { name: 'past delivery', authoring: { requirements: [] }, externalFilm: { recordedCompleted: true, completed: false,
    currentOutput: { status: 'current-review-basis-changed', accessible: true, revisionMatches: true, reviewsMatch: false, valid: false } } };
  const html = renderExternalDirectorWork(project, { tr, escape });
  assert.ok(html.includes('externalFileAccessible: externalCheckYes'));
  assert.ok(html.includes('externalRevisionMatches: externalCheckYes'));
  assert.ok(html.includes('externalReviewsMatch: externalCheckNo'));
  assert.equal(html.includes('externalFilmCompleted'), false);
});
test('current-output DTO preserves only bounded status facts and leaves retained completion untouched', () => {
  const currentOutput = { status: 'revision-mismatch', accessible: true, revisionMatches: false, reviewsMatch: false, valid: false,
    checkedAt: '2026-10-22T00:00:00Z', filePath: 'PRIVATE', exception: 'PRIVATE' };
  const original = { externalFilm: { completed: false, recordedCompleted: true, completionScope: 'current-output-and-retained-current-reviews', currentOutput } };
  const projected = directorClientProject(original);
  assert.equal(projected.externalFilm.recordedCompleted, true);
  assert.equal(projected.externalFilm.completed, false);
  assert.equal(projected.externalFilm.currentOutput.checkedAt, currentOutput.checkedAt);
  assert.equal(JSON.stringify(projected).includes('PRIVATE'), false);
  projected.externalFilm.currentOutput.status = 'changed';
  assert.equal(original.externalFilm.currentOutput.status, 'revision-mismatch');
});
