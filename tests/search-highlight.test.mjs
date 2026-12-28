import test from 'node:test';
import assert from 'node:assert/strict';

import { splitHighlight } from '../lib/highlight.js';

test('search highlight splits every case-insensitive match in original text order', () => {
  assert.deepEqual(splitHighlight('GitHub · github · GITHUB', 'github'), [
    { text: 'GitHub', match: true },
    { text: ' · ', match: false },
    { text: 'github', match: true },
    { text: ' · ', match: false },
    { text: 'GITHUB', match: true }
  ]);
  assert.deepEqual(splitHighlight('飞书 文档与飞书表格', '飞书'), [
    { text: '飞书', match: true },
    { text: ' 文档与', match: false },
    { text: '飞书', match: true },
    { text: '表格', match: false }
  ]);
});

test('search highlight treats query characters literally and handles empty input', () => {
  const parts = splitHighlight('a.b+ (test) [a.b+]', 'a.b+');
  assert.equal(parts.filter((part) => part.match).length, 2);
  assert.equal(parts.map((part) => part.text).join(''), 'a.b+ (test) [a.b+]');
  assert.deepEqual(splitHighlight('Hello', '   '), [{ text: 'Hello', match: false }]);
  assert.deepEqual(splitHighlight('Hello', 'missing'), [{ text: 'Hello', match: false }]);
  assert.deepEqual(splitHighlight('', 'hello'), []);
});
