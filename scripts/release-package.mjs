// Only runtime files are copied into the installable archive.

import { cpSync, mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const RUNTIME_ENTRIES = Object.freeze([
  'manifest.json',
  'background.js',
  'common.css',
  'dashboard.html',
  'dashboard.css',
  'dashboard.js',
  'options.html',
  'options.css',
  'options.js',
  'lib',
  '_locales',
  'icons/icon16.png',
  'icons/icon32.png',
  'icons/icon48.png',
  'icons/icon128.png',
  'img/wechat-pay.png',
  'img/alipay-pay.png',
  'LICENSE'
]);

/** Copy the extension runtime files into a fresh GogoTab/ directory. */
export function stageRuntimeExtension(sourceRoot) {
  const stageRoot = mkdtempSync(path.join(os.tmpdir(), 'gogotab-release-'));
  const extensionDir = path.join(stageRoot, 'GogoTab');
  mkdirSync(extensionDir);
  for (const entry of RUNTIME_ENTRIES) {
    const destination = path.join(extensionDir, entry);
    mkdirSync(path.dirname(destination), { recursive: true });
    cpSync(path.join(sourceRoot, entry), destination, {
      recursive: true,
      filter: (source) => path.basename(source) !== '.DS_Store'
    });
  }
  return { stageRoot, extensionDir };
}
