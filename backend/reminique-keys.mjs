import { createHash } from 'node:crypto';

// Persisted memory keys depend on JSON field order and the exact tuple shape.
// Raw file signatures are a separate format.
export const receiptKey = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const keyOf = (domain, id) => receiptKey([domain, id]);
export const cardAnchor = (board, item) => keyOf('canvas', [board.id, item.id]);
