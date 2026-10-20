import { projectDirectorCompactSeparatedBriefs } from './director-compact-chronological-direction.mjs';
import { directorCompactOwnedPerformanceMessages, runDirectorCompactOwnedPerformance } from './director-compact-owned-performance.mjs';

export { projectDirectorCompactSeparatedBriefs, restoreDirectorCompactSeparatedBriefs } from './director-compact-chronological-direction.mjs';

// Layout-only experiment: original system and proposal role/text remain exact.
export function directorCompactSeparatedBriefsMessages(project, story, plan, allocation) {
  const messages = directorCompactOwnedPerformanceMessages(project, story, plan, allocation);
  messages[1].content = JSON.stringify(projectDirectorCompactSeparatedBriefs(JSON.parse(messages[1].content)));
  return messages;
}
export function runDirectorCompactSeparatedBriefs(options = {}) {
  return runDirectorCompactOwnedPerformance({ ...options, performanceMessages: directorCompactSeparatedBriefsMessages, performanceLayout: 'separated-proposals' });
}
