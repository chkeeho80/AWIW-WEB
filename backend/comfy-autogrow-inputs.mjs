// Native V3 autogrow sockets are serialized as flat API names, e.g.
// ref_images.ref_image_0. Use the runtime template for both graph directions.
export function expandAutogrowInputs(name, spec, inputNames) {
  const fail = message => { throw new Error(message); };
  const template = spec?.[1]?.template;
  const entries = Object.entries({ ...template?.input?.required, ...template?.input?.optional });
  if (!template || entries.length !== 1) fail(`${name} has an unsupported autogrow template.`);
  const socket = entries[0][1];
  const prefix = name + '.';
  const selected = inputNames.filter(input => input.startsWith(prefix));
  const names = Array.isArray(template.names) ? template.names : null;
  const maximum = names?.length ?? template.max;
  const minimum = template.min ?? 0;
  if (!Number.isSafeInteger(maximum) || maximum < 1 || maximum > 100 || !Number.isSafeInteger(minimum) || minimum < 0 || minimum > maximum
    || (!names && (typeof template.prefix !== 'string' || !template.prefix))) fail(`${name} has an unsupported autogrow range.`);
  if (selected.length > maximum || selected.length < minimum || new Set(selected).size !== selected.length) fail(`${name} needs ${minimum}–${maximum} inputs.`);
  for (const input of selected) {
    const shortName = input.slice(prefix.length);
    if (names ? !names.includes(shortName) : !shortName.startsWith(template.prefix)
      || !/^(0|[1-9]\d*)$/.test(shortName.slice(template.prefix.length))
      || Number(shortName.slice(template.prefix.length)) >= maximum) fail(`${input} is outside the runtime autogrow template.`);
  }
  return selected.map(input => [input, socket, 'optional']);
}
