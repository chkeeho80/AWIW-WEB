// A compact read-only projection of externally authored work. The legacy local
// editor must not silently rewrite it or imply that authoring is production.
export const isExternalDirectorWork = project => project?.authoring?.mode === 'external-mcp';

export function renderExternalDirectorWork(project, { tr, escape }) {
  const field = (label, value) => `<section class="cd-summary"><strong>${escape(label)}</strong><p>${escape(value || tr('externalNotWritten'))}</p></section>`;
  const requirements = project.authoring.requirements || [];
  const story = project.story, shots = project.plan?.shots || [];
  const film = project.externalFilm;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : 0;
  const assetId = film?.delivery?.assetId;
  const assetLink = typeof assetId === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(assetId)
    ? `<a href="#assets/videos?asset=${encodeURIComponent(assetId)}">${escape(tr('externalOpenResult'))}</a>` : '';
  const currentVerified = film?.completed === true && film?.currentOutput?.valid === true;
  const historical = film?.recordedCompleted === true || (film?.completed === true && !currentVerified);
  const outputStatus = film?.currentOutput?.status || 'not-checked';
  const outputKey = outputStatus === 'verified' && film?.currentOutput?.valid === true ? 'externalOutputVerified'
    : outputStatus === 'no-current-delivery' ? 'externalOutputNone'
      : outputStatus === 'not-checked' ? 'externalOutputUnchecked' : 'externalOutputInvalid';
  const checkLabel = value => tr(value === true ? 'externalCheckYes' : value === false ? 'externalCheckNo' : 'externalCheckUnknown');
  const progress = film ? `<section class="cd-summary" data-cd-external-film-state><strong>${escape(tr('externalFilmProgress'))} · ${escape(tr(currentVerified ? 'externalFilmCompleted' : 'externalFilmAwaiting'))}</strong>
    <p class="cd-muted">${escape(tr('externalFilmCounts', { edit: count(film.editVersion), placements: count(film.placementCount), renders: count(film.counts?.operations), reviews: count(film.counts?.reviews) }))}</p>
    ${historical ? `<p data-cd-historical-delivery>${escape(tr('externalHistoricalDelivery'))}</p>` : ''}
    <p data-cd-current-output>${escape(tr(outputKey))}</p>
    <p class="cd-muted" data-cd-current-output-checks>${escape(tr('externalFileAccessible'))}: ${escape(checkLabel(film.currentOutput?.accessible))} · ${escape(tr('externalRevisionMatches'))}: ${escape(checkLabel(film.currentOutput?.revisionMatches))} · ${escape(tr('externalReviewsMatch'))}: ${escape(checkLabel(film.currentOutput?.reviewsMatch))}</p>${assetLink}</section>` : '';
  return `<header class="cd-storybar"><div><h2>${escape(project.name)}</h2><p class="cd-muted">${escape(tr('externalRevision', { revision: project.revision }))}</p></div><span class="cd-state">${escape(tr('externalAuthoring'))}</span></header>
    <p class="cd-message" role="status">${escape(tr('externalAuthoringHelp'))}</p>
    ${progress}
    ${field(tr('externalOriginalRequest'), project.authoring.originalRequest)}
    ${requirements.length ? `<section class="cd-summary"><strong>${escape(tr('externalRequirements'))}</strong><ul>${requirements.map(row => `<li><span class="cd-muted">${escape(tr('externalKind_' + row.kind))}</span> · ${escape(row.text)}</li>`).join('')}</ul></section>` : ''}
    ${field(tr('storyDraft'), story ? [story.title, story.synopsis, story.script].filter(Boolean).join('\n\n') : '')}
    <section class="cd-summary"><strong>${escape(tr('storyboard'))}</strong>${project.authoring.planStale ? `<p class="cd-message">${escape(tr('externalPlanStale'))}</p>` : ''}
    ${shots.length ? `<ol>${shots.map(shot => `<li><strong>${escape(shot.title || shot.id)}</strong> · ${escape(tr('duration', { seconds: shot.duration }))}<p>${escape(shot.description || shot.action)}</p><details><summary>${escape(tr('prompt'))}</summary><p>${escape(shot.prompt)}</p></details></li>`).join('')}</ol>` : `<p>${escape(tr('externalNotWritten'))}</p>`}</section>`;
}
