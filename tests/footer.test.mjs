import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'dashboard.html'), 'utf8');

test('dashboard footer places the copyright year between the brand and version', () => {
  const footer = html.match(/<footer class="app-footer">[\s\S]*?<\/footer>/)?.[0] || '';
  assert.match(footer, /<span class="footer-brand">GogoTab<\/span>\s*<span class="footer-copyright">© 2027<\/span>\s*<a id="app-version"/);
});
