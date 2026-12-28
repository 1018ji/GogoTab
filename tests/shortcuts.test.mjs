import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SHORTCUTS_PATH,
  isMacPlatform,
  missingShortcutCount,
  shortcutTokens
} from '../lib/shortcuts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifest = JSON.parse(readFileSync(path.join(root, 'manifest.json'), 'utf8'));

test('keyboard commands have platform-specific default shortcuts', () => {
  assert.equal(SHORTCUTS_PATH, 'chrome://extensions/shortcuts');
  assert.deepEqual(manifest.commands['open-dashboard'].suggested_key, {
    default: 'Alt+Shift+1',
    mac: 'Command+Shift+6'
  });
  assert.deepEqual(manifest.commands['stash-window'].suggested_key, {
    default: 'Alt+Shift+2',
    mac: 'Command+Shift+7'
  });
  assert.deepEqual(manifest.commands['stash-current'].suggested_key, {
    default: 'Alt+Shift+3',
    mac: 'Command+Shift+8'
  });
  assert.deepEqual(shortcutTokens('open-dashboard', true), ['⌘', '⇧', '6']);
  assert.deepEqual(shortcutTokens('stash-window', true), ['⌘', '⇧', '7']);
  assert.deepEqual(shortcutTokens('stash-current', true), ['⌘', '⇧', '8']);
  assert.deepEqual(shortcutTokens('stash-current', false), ['Alt', 'Shift', '3']);
  assert.deepEqual(shortcutTokens('not-a-command', true), []);
  assert.equal(isMacPlatform('MacIntel'), true);
  assert.equal(isMacPlatform('Win32'), false);
});

test('missing shortcut status counts commands without an active binding', () => {
  assert.equal(missingShortcutCount({ 'open-dashboard': true, 'stash-window': true, 'stash-current': true }), 0);
  assert.equal(missingShortcutCount({ 'open-dashboard': false, 'stash-window': true, 'stash-current': false }), 2);
});
