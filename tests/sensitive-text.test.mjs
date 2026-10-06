import test from 'node:test';
import assert from 'node:assert/strict';
import { redactSensitiveText, redactSensitiveEntries } from '../backend/sensitive-text.mjs';
import { activityText } from '../backend/activity-store.mjs';

test('pure redaction preserves existing credential rules and ordinary text', () => {
  const samples = [
    ['{"token":"private value"} trailing', '{"token":[redacted]} trailing'],
    ["password='private value'; public", 'password=[redacted]; public'],
    ['--api-key "private value" --public yes', '--api-key [redacted] --public yes'],
    ['--secret private-value\nnext', '--secret [redacted]\nnext'],
    ['bEaReR private-value\nnext', 'Bearer [redacted]\nnext'],
    ['https://example.invalid/?key=private-value&public=yes', 'https://example.invalid/?key=[redacted]&public=yes'],
    ['access_token=private-value, public', 'access_token=[redacted], public'],
    ['Authorization: Bearer private-value\nnext', 'Authorization: [redacted] [redacted]\nnext'],
    ['API_KEY = 비밀🔒값; 다음', 'API_KEY = [redacted]; 다음'],
    ['계속 시작됨 ✅\n512 × 768', '계속 시작됨 ✅\n512 × 768'],
    [null, ''], [undefined, ''], [123, '123'],
  ];
  for (const [value, expected] of samples) assert.equal(redactSensitiveText(value), expected);
  assert.equal(redactSensitiveText('x'.repeat(1200)).length, 1200);
});

test('activity text still converts values, redacts before clipping and uses the same limits', () => {
  assert.equal(activityText('x'.repeat(1200)).length, 1000);
  assert.equal(activityText('token="a long private value" public', 12), 'token=[redac');
  assert.equal(activityText('public', -1), 'publi');
  assert.equal(activityText({ toString: () => 'token=PRIVATE public' }, Infinity), 'token=[redacted] public');
  assert.equal(activityText(undefined, 20), '');
});

test('entry redaction protects every split position for all credential forms and Unicode', () => {
  const samples = [
    'token=PRIVATEVALUE public',
    'Authorization: Bearer PRIVATEVALUE\npublic',
    'Bearer PRIVATEVALUE\npublic',
    '{"api_key":"PRIVATE VALUE"}\npublic',
    "secret='PRIVATE VALUE' public",
    '?token=PRIVATEVALUE&public=yes',
    '&key=PRIVATEVALUE&public=yes',
    '--token PRIVATEVALUE public',
    '--api_key "PRIVATE VALUE" public',
    '--password \'PRIVATE VALUE\' public',
    'password=비밀🔒값; 공개 ✅',
  ];
  for (const text of samples) {
    for (let split = 0; split <= text.length; split++) {
      const input = [
        Object.freeze({ seq: 17, at: 'first', stream: 'stdout', text: text.slice(0, split) }),
        Object.freeze({ seq: 18, at: 'second', stream: 'stdout', text: text.slice(split) }),
      ];
      const output = redactSensitiveEntries(input);
      assert.equal(output.map(entry => entry.text).join(''), redactSensitiveText(text), `split ${split}: ${text}`);
      assert.doesNotMatch(JSON.stringify(output), /PRIVATE|비밀|🔒값/);
      assert.deepEqual(output.map(({ text, ...metadata }) => metadata), input.map(({ text, ...metadata }) => metadata));
      assert.equal(input[0].text, text.slice(0, split));
      assert.notEqual(output[0], input[0]);
    }
  }
});

test('redaction before cursor paging prevents credentials leaking from continuation entries', () => {
  const input = [
    { seq: 1, at: 'a', stream: 'stdout', text: 'token=' },
    { seq: 2, at: 'b', stream: 'stdout', text: 'PRIVATE' },
    { seq: 3, at: 'c', stream: 'stdout', text: 'VALUE\npublic' },
  ];
  const output = redactSensitiveEntries(input);
  assert.equal(output[0].text, 'token=[redacted]');
  assert.equal(output[1].text, '');
  assert.equal(output[2].text, '\npublic');
  assert.equal(output.filter(entry => entry.seq > 1).map(entry => entry.text).join(''), '\npublic');
});

test('independent streams preserve interleaved context and their metadata without coercion', () => {
  const marker = { unexpected: true };
  const input = [
    { seq: 1, at: null, stream: 'stdout', text: 'token=' },
    { seq: 2, at: marker, stream: 'stderr', text: 'ordinary stderr\n' },
    { seq: 3, at: 42, stream: 'stdout', text: 'PRIVATEVALUE\n' },
    { seq: 4, stream: 'stderr', text: 'Bearer ' },
    { seq: 5, stream: 'stdout', text: 'ordinary stdout\n' },
    { seq: 6, stream: 'stderr', text: 'OTHERPRIVATE\n' },
    { text: null }, { seq: null, at: false, stream: 7, text: undefined },
  ];
  const output = redactSensitiveEntries(input);
  assert.deepEqual(output.map(row => row.text), ['token=[redacted]', 'ordinary stderr\n', '\n', 'Bearer [redacted]', 'ordinary stdout\n', '\n', '', '']);
  assert.equal(output[1].at, marker);
  assert.equal(Object.hasOwn(output[6], 'seq'), false);
  assert.equal(output[7].seq, null); assert.equal(output[7].at, false); assert.equal(output[7].stream, 7);
  assert.deepEqual(redactSensitiveEntries([]), []);
});

test('bounded retained logs keep later public entries and split secret coverage', () => {
  const input = Array.from({ length: 1200 }, (_, index) => ({ seq: index + 1, stream: 'stdout', text: 'public entry '.repeat(10) + '\n' }));
  input[600].text = 'public token=';
  input[601].text = 'PRIVATEVALUE\n';
  const output = redactSensitiveEntries(input);
  assert.equal(output.length, 1200);
  assert.equal(output[600].text, 'public token=[redacted]');
  assert.equal(output[601].text, '\n');
  assert.equal(output[1199].text, input[1199].text);
  assert.doesNotMatch(JSON.stringify(output), /PRIVATEVALUE/);
});
