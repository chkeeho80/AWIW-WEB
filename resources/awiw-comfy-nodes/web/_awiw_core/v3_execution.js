export function firstExecutionValue(output, name, fallback = undefined) {
    const value = output?.[name];
    return Array.isArray(value) ? (value[0] ?? fallback) : (value ?? fallback);
}


