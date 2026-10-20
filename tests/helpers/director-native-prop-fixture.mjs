import assert from 'node:assert/strict';

// Explicit test-authored objects select native identity IDs in record slots. This helper
// performs no semantic inventory judgment, repair, deduplication or approval.
export function directorNativePropFixture(schema, rows) {
  const slots = schema.properties.causalProps.properties;
  assert.ok(slots && Array.isArray(rows));
  const causalProps = Object.fromEntries(Object.keys(slots).map(slot => [slot, null]));
  const branches = directorNativePropBranches(schema), ids = new Set();
  assert.ok(rows.length <= Object.keys(slots).length, 'the authored fixture stays within the native physical record count');
  let index = 0;
  for (const { id, description, ...prop } of rows) {
    const branch = branches.find(branch => branch.properties.id.enum.includes(id));
    assert.ok(branch, 'the fixture chooses a supplied native identity selector');
    assert.ok(!ids.has(id), 'the authored fixture must not silently merge duplicate identities'); ids.add(id);
    causalProps[Object.keys(slots)[index++]] = { id, ...(branch.properties.description ? { description } : {}), ...structuredClone(prop) };
  }
  return { causalProps };
}

export function directorNativePropBranches(schema) {
  return (schema.$defs?.physicalRecord?.oneOf || []).filter(branch => branch.type === 'object');
}

export const directorNativePropRecord = (value, id) => Object.values(value.causalProps).find(prop => prop?.id === id);
export const directorNativePropSlot = (value, id) => Object.keys(value.causalProps).find(slot => value.causalProps[slot]?.id === id);

export function directorNativePropCoverageSchema(schema) {
  return directorNativePropBranches(schema).some(branch => branch.properties.usedByEventIds);
}
