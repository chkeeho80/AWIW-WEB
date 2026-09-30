const diagnostics = [
  /^[A-Za-z0-9][A-Za-z0-9_.-]* \S+ has requirement .+, but you have [A-Za-z0-9][A-Za-z0-9_.-]* \S+\.$/,
  /^[A-Za-z0-9][A-Za-z0-9_.-]* \S+ requires [A-Za-z0-9][A-Za-z0-9_.-]*, which is not installed\.$/,
  /^[A-Za-z0-9][A-Za-z0-9_.-]* \S+ is not supported on this platform$/,
];

export function parseDependencyCheck(result) {
  if (!result?.captured || !result.complete || result.signal || result.overflow || result.timedOut || result.canceled) throw new Error('The dependency check did not return a complete result.');
  if (![0, 1].includes(result.exitCode)) throw new Error(`The dependency check exited with code ${result.exitCode}.`);
  if (typeof result.stdout !== 'string' || typeof result.stderr !== 'string') throw new Error('The dependency check returned invalid output.');
  // pip's diagnostics are stdout, while stderr may contain warnings about broken
  // package metadata. Such warnings mean the inventory is incomplete, not clean.
  if (result.stderr.trim()) throw new Error(`The dependency check reported an inspection problem: ${result.stderr.trim()}`);
  const lines = result.stdout.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (result.exitCode === 0 && lines.length === 1 && lines[0] === 'No broken requirements found.') return [];
  if (result.exitCode !== 1 || !lines.length || lines.some(line => !diagnostics.some(pattern => pattern.test(line)))) throw new Error(`The dependency check returned unrecognized output: ${result.stdout.trim() || '(empty)'}`);
  return [...new Set(lines)].sort();
}

export function compareDependencyChecks(before, after) {
  const identity = line => {
    const names = line.match(/^([A-Za-z0-9][A-Za-z0-9_.-]*) \S+ (?:has requirement |requires )([A-Za-z0-9][A-Za-z0-9_.-]*)/);
    if (names) return names.slice(1).map(name => name.toLowerCase().replace(/[-_.]+/g, '-')).join(':');
    return line.replace(/^(\S+) \S+ is not supported on this platform$/, '$1:unsupported-platform').toLowerCase();
  };
  const old = new Set(before), currentRelationships = new Set(after.map(identity));
  // A different installed version can still violate the same requirement. It is
  // a changed conflict (blocking), never a conflict that was actually resolved.
  return { unchanged: after.filter(line => old.has(line)), introduced: after.filter(line => !old.has(line)), resolved: before.filter(line => !currentRelationships.has(identity(line))) };
}

export async function verifyComfyDependencies({ plan, job, phase, runCommand, append, persist }) {
  const previous = job.dependencyCheck;
  job.dependencyCheck = { status: 'checking', phase, before: previous?.before || [], after: [], unchanged: [], introduced: [], resolved: [] };
  job.stage = `checking-dependencies-${phase}`; await persist();
  try {
    const result = await runCommand(job, plan.python, ['-I', '-m', 'pip', '--isolated', 'check'], plan.root, { timeout: 120_000, capture: true, maxOutputBytes: 5 * 1024 ** 2, acceptedExitCodes: [0, 1] });
    const conflicts = parseDependencyCheck(result);
    const check = job.dependencyCheck;
    if (phase === 'before') {
      check.before = conflicts; check.status = conflicts.length ? 'warning' : 'passed';
      append(job, `Dependency baseline: ${conflicts.length} existing conflict(s).\n`);
    } else {
      check.after = conflicts; Object.assign(check, compareDependencyChecks(check.before, conflicts));
      check.status = check.introduced.length ? 'failed' : check.unchanged.length ? 'warning' : 'passed';
      append(job, `Dependency verification: ${check.unchanged.length} unchanged, ${check.introduced.length} new or changed, ${check.resolved.length} resolved conflict(s).\n`);
      if (check.introduced.length) {
        check.error = `Dependency verification found ${check.introduced.length} new or changed conflict(s):\n${check.introduced.join('\n')}`;
        job.errorCode = 'dependency_conflicts';
        throw Object.assign(new Error(check.error), { statusCode: 409, dependencyConflict: true });
      }
    }
  } catch (error) {
    if (!error.dependencyConflict) {
      const check = job.dependencyCheck;
      check.status = 'unverified'; check.error = `Dependency verification could not complete ${phase} changes: ${error.message}`;
      job.errorCode = 'dependency_check_unverified';
      error.message = check.error;
    }
    throw error;
  } finally { await persist(); }
}
