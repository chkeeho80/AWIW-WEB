// Tasks is a view of retained observations. None of these predicates rewrites
// an outcome, acknowledges a warning, deletes a record, or retries any work.
export const TASK_ATTENTION_DAYS = 7;
const sourceId = "json_extract(detail,'$.sourceId')";
const sourceKind = "json_extract(detail,'$.sourceKind')";
const scan = "domain='assets' AND action='scan'";
const validSource = `${sourceId} IS NOT NULL AND ${sourceKind} IN ('gallery','models')`;
const sourceKey = `'source:' || ${sourceKind} || ':' || ${sourceId}`;
const successKey = `'task-scan-completion:' || ${sourceKind} || ':' || ${sourceId}`;

export const TASK_RESOLVED_SQL = `(${scan}) AND (${validSource}) AND (
  EXISTS (SELECT 1 FROM activity_state WHERE key=(${sourceKey}) AND json_extract(value,'$.removed')=1)
  OR EXISTS (SELECT 1 FROM activity_state WHERE key=(${successKey})
    AND json_extract(value,'$.verified')=1
    AND json_extract(value,'$.startedAt')>=activity.created_at
    AND json_extract(value,'$.finishedAt')>=activity.updated_at)
)`;

// Recoverable downloads, file/environment repair and unconfirmed external
// writes must not quietly age out. A missing/unknown effect is conservative.
export const TASK_PERSISTENT_SQL = `(
  domain='assets'
  OR (domain='civitai' AND action='source-sync')
  OR (domain='comfy' AND action NOT IN ('execution','launch','video-sequence','influencer-assembly'))
  OR json_extract(summary,'$.resumeAvailable')=1
  OR (domain<>'mcp' AND json_extract(summary,'$.observationStatus')='disconnected')
  OR (domain='mcp' AND (status='interrupted' OR json_extract(summary,'$.observationStatus')='disconnected')
    AND NOT EXISTS (SELECT 1 FROM json_each(detail,'$.facts') AS gateway
      WHERE gateway.type='object' AND json_extract(gateway.value,'$.labelEn')='Gateway'
      AND json_extract(gateway.value,'$.value')='awiw_app_read')
    AND NOT EXISTS (SELECT 1 FROM json_each(detail,'$.facts') AS effect
      WHERE effect.type='object' AND json_extract(effect.value,'$.labelEn')='Effect'
      AND (json_extract(effect.value,'$.value') LIKE '% · read'
        OR json_extract(effect.value,'$.value') LIKE '% · query'
        OR json_extract(effect.value,'$.value') LIKE '% · search'
        OR json_extract(effect.value,'$.value') LIKE '% · list'
        OR json_extract(effect.value,'$.value') LIKE '% · inspect'
        OR json_extract(effect.value,'$.value') LIKE '% · describe'
        OR json_extract(effect.value,'$.value') LIKE '% · discover')))
)`;

export function taskAttentionPolicy(clock) {
  const cutoff = new Date(clock() - TASK_ATTENTION_DAYS * 86400000).toISOString();
  const earlier = `NOT COALESCE((${TASK_PERSISTENT_SQL}),0) AND COALESCE(finished_at,updated_at,created_at)<'${cutoff}'`;
  const unresolved = `NOT COALESCE((${TASK_RESOLVED_SQL}),0)`;
  return { cutoff, unresolved, earlier,
    current: `${unresolved} AND NOT (${earlier})`,
    archived: `${unresolved} AND (${earlier})` };
}
