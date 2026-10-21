// A compact read-only projection of externally authored work. The legacy local
// editor must not silently rewrite it or imply that authoring is production.
export const isExternalDirectorWork = project => project?.authoring?.mode === 'external-mcp';

export function renderExternalDirectorWork(project, { tr, escape }) {
  const field = (label, value) => `<section class="cd-summary"><strong>${escape(label)}</strong><p>${escape(value || tr('externalNotWritten'))}</p></section>`;
  const requirements = project.authoring.requirements || [];
  const story = project.story, shots = project.plan?.shots || [];
  return `<header class="cd-storybar"><div><h2>${escape(project.name)}</h2><p class="cd-muted">${escape(tr('externalRevision', { revision: project.revision }))}</p></div><span class="cd-state">${escape(tr('externalAuthoring'))}</span></header>
    <p class="cd-message" role="status">${escape(tr('externalAuthoringHelp'))}</p>
    ${field(tr('externalOriginalRequest'), project.authoring.originalRequest)}
    ${requirements.length ? `<section class="cd-summary"><strong>${escape(tr('externalRequirements'))}</strong><ul>${requirements.map(row => `<li><span class="cd-muted">${escape(tr('externalKind_' + row.kind))}</span> · ${escape(row.text)}</li>`).join('')}</ul></section>` : ''}
    ${field(tr('storyDraft'), story ? [story.title, story.synopsis, story.script].filter(Boolean).join('\n\n') : '')}
    <section class="cd-summary"><strong>${escape(tr('storyboard'))}</strong>${project.authoring.planStale ? `<p class="cd-message">${escape(tr('externalPlanStale'))}</p>` : ''}
    ${shots.length ? `<ol>${shots.map(shot => `<li><strong>${escape(shot.title || shot.id)}</strong> · ${escape(tr('duration', { seconds: shot.duration }))}<p>${escape(shot.description || shot.action)}</p><details><summary>${escape(tr('prompt'))}</summary><p>${escape(shot.prompt)}</p></details></li>`).join('')}</ol>` : `<p>${escape(tr('externalNotWritten'))}</p>`}</section>`;
}
