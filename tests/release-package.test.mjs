import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { RUNTIME_ENTRIES, stageRuntimeExtension } from '../scripts/release-package.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('release staging copies runtime files and excludes README screenshots and development files', () => {
  const runtimeFiles = [
    'manifest.json',
    'background.js',
    'dashboard.html',
    'options.html',
    'lib/messages.js',
    '_locales/en/messages.json',
    '_locales/zh_CN/messages.json',
    '_locales/zh_TW/messages.json',
    '_locales/ja/messages.json',
    '_locales/de/messages.json',
    '_locales/ko/messages.json',
    'icons/icon128.png',
    'img/wechat-pay.png',
    'img/alipay-pay.png',
    'LICENSE'
  ];
  const excludedPaths = [
    'img/dashboard.png',
    'img/edit-tab.png',
    'img/search.png',
    'img/options.png',
    'img/webdav.png',
    'img/empty-state.png',
    'README.md',
    'PRIVACY.md',
    'tests',
    'tools',
    'scripts',
    '.github',
    'package.json',
    'icons/icon512.png',
    'icons/icon1024.png'
  ];
  const { stageRoot, extensionDir } = stageRuntimeExtension(root);
  try {
    for (const entry of RUNTIME_ENTRIES) {
      assert.ok(existsSync(path.join(extensionDir, entry)), `staged entry missing: ${entry}`);
    }
    for (const file of runtimeFiles) {
      assert.ok(existsSync(path.join(extensionDir, file)), `staged file missing: ${file}`);
    }
    for (const file of excludedPaths) {
      assert.ok(!existsSync(path.join(extensionDir, file)), `unexpected staged file: ${file}`);
    }
  } finally {
    rmSync(stageRoot, { recursive: true, force: true });
  }
});
