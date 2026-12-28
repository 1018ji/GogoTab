import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'dashboard.html'), 'utf8');

test('sponsor dialog links to PayPal in a new tab', () => {
  const link = html.match(/<a\b[^>]*href="https:\/\/www\.paypal\.com\/paypalme\/1018ji"[^>]*>/)?.[0];
  assert.ok(link, 'PayPal sponsor link is missing');
  assert.match(link, /\bid="sponsor-paypal"/);
  assert.match(link, /\btarget="_blank"/);
  assert.match(link, /\brel="noopener noreferrer"/);
});

test('sponsor dialog offers WeChat and Alipay QR buttons alongside PayPal', () => {
  assert.match(html, /id="sponsor-wechat-tab"[^>]*aria-controls="sponsor-wechat-panel"[^>]*aria-expanded="false"/);
  assert.match(html, /id="sponsor-alipay-tab"[^>]*aria-controls="sponsor-alipay-panel"[^>]*aria-expanded="false"/);
  assert.match(html, /id="sponsor-wechat-panel"[^>]*hidden/);
  assert.match(html, /id="sponsor-alipay-panel"[^>]*hidden/);
  assert.match(html, /src="img\/wechat-pay\.png"/);
  assert.match(html, /src="img\/alipay-pay\.png"/);
  assert.match(html, /class="sponsor-method sponsor-method-wechat"/);
  assert.match(html, /class="sponsor-method sponsor-method-alipay"/);
  assert.match(html, /class="sponsor-method sponsor-method-paypal"/);
});
