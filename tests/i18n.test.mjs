import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_LANGUAGE_SETTING,
  FALLBACK_LANGUAGE,
  applyLanguageSetting,
  getLanguage,
  matchLanguage,
  resolveLanguage,
  t
} from '../lib/i18n.js';
import { LOCALE_MESSAGES } from '../lib/messages.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(root, file), 'utf8');
const loadCatalog = (locale) => JSON.parse(read(`_locales/${locale}/messages.json`));

test('Chinese and English locale catalogs have matching messages and placeholders', () => {
  const zh = loadCatalog('zh_CN');
  const en = loadCatalog('en');
  assert.deepEqual(Object.keys(zh), Object.keys(en));
  assert.ok(Object.keys(en).length > 200);
  for (const key of Object.keys(en)) {
    const zhMessage = zh[key].message;
    const enMessage = en[key].message;
    assert.equal(typeof zhMessage, 'string', `${key} zh_CN message`);
    assert.equal(typeof enMessage, 'string', `${key} en message`);
    assert.ok(zhMessage.trim().length > 0, `${key} zh_CN message is empty`);
    assert.ok(enMessage.trim().length > 0, `${key} en message is empty`);
    const tokens = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    assert.deepEqual(tokens(enMessage), tokens(zhMessage), `${key} placeholder mismatch`);
  }
  assert.ok([...zh.extDescription.message].length <= 132, 'zh_CN manifest description exceeds Chrome limit');
  assert.ok([...en.extDescription.message].length <= 132, 'en manifest description exceeds Chrome limit');
});

test('every localized manifest, HTML and JavaScript key exists in both catalogs', () => {
  const en = loadCatalog('en');
  const zh = loadCatalog('zh_CN');
  const keys = new Set();
  const manifest = JSON.parse(read('manifest.json'));

  assert.equal(manifest.default_locale, 'en');
  for (const match of JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)) keys.add(match[1]);

  const attributes = ['i18n', 'i18n-html', 'i18n-placeholder', 'i18n-title', 'i18n-aria-label', 'i18n-alt'];
  for (const file of ['dashboard.html', 'options.html']) {
    const html = read(file);
    for (const attribute of attributes) {
      const pattern = new RegExp(`data-${attribute}="([A-Za-z0-9_]+)"`, 'g');
      for (const match of html.matchAll(pattern)) keys.add(match[1]);
    }
  }

  for (const file of ['dashboard.js', 'options.js', 'background.js', 'lib/ui.js', 'lib/i18n.js']) {
    const source = read(file);
    for (const match of source.matchAll(/\bt\('([A-Za-z0-9_]+)'/g)) keys.add(match[1]);
    for (const match of source.matchAll(/i18nKey\s*=\s*'([A-Za-z0-9_]+)'/g)) keys.add(match[1]);
    for (const match of source.matchAll(/'((?:err|data|source|actionTitle)[A-Z][A-Za-z0-9]+)'/g)) {
      if (match[1] in en) keys.add(match[1]);
    }
  }

  for (const key of keys) {
    assert.ok(key in en, `missing en message: ${key}`);
    assert.ok(key in zh, `missing zh_CN message: ${key}`);
  }
  assert.ok(readdirSync(path.join(root, '_locales')).includes('zh_CN'));
});

test('runtime dictionaries match the Chrome catalogs for both languages', () => {
  for (const [locale, folder] of [['en', 'en'], ['zh-CN', 'zh_CN']]) {
    const catalog = loadCatalog(folder);
    const flat = Object.fromEntries(Object.keys(catalog).map((key) => [key, catalog[key].message]));
    assert.deepEqual(LOCALE_MESSAGES[locale], flat);
  }
});

test('language settings default to auto, match supported browser locales and switch at runtime', () => {
  assert.equal(FALLBACK_LANGUAGE, 'en');
  assert.equal(DEFAULT_LANGUAGE_SETTING, 'auto');
  assert.equal(matchLanguage('en-US'), 'en');
  assert.equal(matchLanguage('zh_CN'), 'zh-CN');
  assert.equal(matchLanguage('zh-Hans-CN'), 'zh-CN');
  assert.equal(matchLanguage('zh-TW'), '');
  assert.equal(matchLanguage('fr-FR'), '');
  assert.equal(resolveLanguage('zh-CN'), 'zh-CN');
  assert.equal(resolveLanguage('en'), 'en');
  applyLanguageSetting('auto');
  assert.equal(getLanguage(), resolveLanguage('auto'));
  applyLanguageSetting('en');
  assert.equal(getLanguage(), 'en');
  assert.equal(t('save'), 'Save');
  assert.equal(applyLanguageSetting('zh-CN'), true);
  assert.equal(getLanguage(), 'zh-CN');
  assert.equal(t('save'), '保存');
  assert.equal(t('tabsCount', { count: 3 }), '3 个标签页');
  assert.equal(applyLanguageSetting('zh-CN'), false);
  applyLanguageSetting('en');
  applyLanguageSetting('unknown');
  assert.equal(getLanguage(), resolveLanguage('auto'));
  applyLanguageSetting('en');
  assert.equal(getLanguage(), 'en');
  assert.equal(t('save'), 'Save');
  assert.equal(t('tabsCount', { count: 3 }), 'Tabs: 3');
});
