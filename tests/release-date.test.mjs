import test from 'node:test';
import assert from 'node:assert/strict';

import { utc8DateStamp } from '../scripts/release-date.mjs';

test('release build dates use the UTC+8 calendar day', () => {
  assert.equal(utc8DateStamp(new Date('2026-12-24T15:59:59Z')), '20261224');
  assert.equal(utc8DateStamp(new Date('2026-12-24T16:00:00Z')), '20261225');
  assert.equal(utc8DateStamp(new Date('2026-12-31T16:00:00Z')), '20270101');
  assert.equal(utc8DateStamp(new Date('2026-12-25T09:30:00Z')), '20261225');
});
