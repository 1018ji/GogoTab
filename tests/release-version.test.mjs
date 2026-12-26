import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildReleaseTag,
  compareReleaseVersions,
  normalizeReleaseVersion
} from '../scripts/release-version.mjs';

test('release input accepts strict three-part Chrome numeric versions', () => {
  assert.equal(normalizeReleaseVersion('1.0.1'), '1.0.1');
  assert.equal(normalizeReleaseVersion(' v1.0.1 '), '1.0.1');
  assert.equal(normalizeReleaseVersion('65535.65535.65535'), '65535.65535.65535');
  for (const value of ['', '1.0', '1.0.1.0', '01.0.1', '1.0.1-beta', '1.0.1+meta', '65536.0.0', '1.0.x', null]) {
    assert.equal(normalizeReleaseVersion(value), '', String(value));
  }
  assert.equal(compareReleaseVersions('1.0.1', '1.0.0'), 1);
  assert.equal(compareReleaseVersions('1.0.1', '1.0.1'), 0);
  assert.equal(compareReleaseVersions('1.0.0', '1.0.1'), -1);
  assert.equal(compareReleaseVersions('1.10.0', '1.9.9'), 1);
  assert.equal(compareReleaseVersions('v1.0.1', '1.0.1'), 0);
  assert.throws(() => compareReleaseVersions('1.0', '1.0.0'), TypeError);
});

test('release tags append UTC+8 date and short commit as build metadata', () => {
  const commit = 'a6471b7c416cbc1dbff32ea478ec99adb4737dc6';
  assert.equal(buildReleaseTag('1.0.1', '20261225', commit), 'v1.0.1+20261225.a6471b7');
  assert.equal(buildReleaseTag('1.0.1', '20261225', commit.toUpperCase()), 'v1.0.1+20261225.a6471b7');
});
