import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_LANGUAGE_SETTING,
  FALLBACK_LANGUAGE,
  SUPPORTED_LANGUAGES,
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
const CATALOGS = [
  ['en', 'en'],
  ['zh-CN', 'zh_CN'],
  ['zh-TW', 'zh_TW'],
  ['ja', 'ja'],
  ['de', 'de'],
  ['ko', 'ko']
];

test('all locale catalogs have matching message keys and placeholders', () => {
  const en = loadCatalog('en');
  assert.ok(Object.keys(en).length > 200);
  assert.deepEqual(CATALOGS.map(([locale]) => locale), [...SUPPORTED_LANGUAGES]);
  for (const [locale, folder] of CATALOGS) {
    const catalog = loadCatalog(folder);
    assert.deepEqual(Object.keys(catalog), Object.keys(en), `${locale} message keys`);
    for (const key of Object.keys(en)) {
      const message = catalog[key].message;
      const enMessage = en[key].message;
      assert.equal(typeof message, 'string', `${key} ${locale} message`);
      assert.ok(message.trim().length > 0, `${key} ${locale} message is empty`);
      const tokens = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      assert.deepEqual(tokens(message), tokens(enMessage), `${key} ${locale} placeholder mismatch`);
    }
    assert.ok([...catalog.extDescription.message].length <= 132, `${locale} manifest description exceeds Chrome limit`);
  }
});

test('every localized manifest, HTML and JavaScript key exists in every catalog', () => {
  const en = loadCatalog('en');
  const catalogs = Object.fromEntries(CATALOGS.map(([locale, folder]) => [locale, loadCatalog(folder)]));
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
    for (const locale of SUPPORTED_LANGUAGES) {
      assert.ok(key in catalogs[locale], `missing ${locale} message: ${key}`);
    }
  }
  const localeFolders = readdirSync(path.join(root, '_locales'));
  for (const [, folder] of CATALOGS) assert.ok(localeFolders.includes(folder), `missing _locales/${folder}`);
});

test('runtime dictionaries match the Chrome catalogs for every language', () => {
  for (const [locale, folder] of CATALOGS) {
    const catalog = loadCatalog(folder);
    const flat = Object.fromEntries(Object.keys(catalog).map((key) => [key, catalog[key].message]));
    assert.deepEqual(LOCALE_MESSAGES[locale], flat);
  }
});

test('browser locales match the shipped languages, including Traditional Chinese variants', () => {
  assert.equal(matchLanguage('en-US'), 'en');
  assert.equal(matchLanguage('zh_CN'), 'zh-CN');
  assert.equal(matchLanguage('zh-Hans-CN'), 'zh-CN');
  assert.equal(matchLanguage('zh-SG'), 'zh-CN');
  assert.equal(matchLanguage('zh'), 'zh-CN');
  assert.equal(matchLanguage('zh-TW'), 'zh-TW');
  assert.equal(matchLanguage('zh-HK'), 'zh-TW');
  assert.equal(matchLanguage('zh-Hant'), 'zh-TW');
  assert.equal(matchLanguage('zh-Hant-TW'), 'zh-TW');
  assert.equal(matchLanguage('ja-JP'), 'ja');
  assert.equal(matchLanguage('de-AT'), 'de');
  assert.equal(matchLanguage('ko-KR'), 'ko');
  assert.equal(matchLanguage('fr-FR'), '');
});

test('language settings default to auto and switch all supported languages at runtime', () => {
  assert.equal(FALLBACK_LANGUAGE, 'en');
  assert.equal(DEFAULT_LANGUAGE_SETTING, 'auto');
  assert.equal(resolveLanguage('zh-CN'), 'zh-CN');
  assert.equal(resolveLanguage('en'), 'en');
  const expected = {
    en: ['Save', 'Tabs: 3'],
    'zh-CN': ['保存', '3 个标签页'],
    'zh-TW': ['儲存', '3 個分頁'],
    ja: ['保存', 'タブ: 3 個'],
    de: ['Speichern', 'Tabs: 3'],
    ko: ['저장', '탭: 3개']
  };
  applyLanguageSetting('auto');
  assert.equal(getLanguage(), resolveLanguage('auto'));
  for (const locale of SUPPORTED_LANGUAGES) {
    applyLanguageSetting(locale);
    assert.equal(getLanguage(), locale);
    assert.equal(resolveLanguage(locale), locale);
    assert.equal(t('save'), expected[locale][0], `${locale} save label`);
    assert.equal(t('tabsCount', { count: 3 }), expected[locale][1], `${locale} tab count`);
    assert.equal(applyLanguageSetting(locale), false, `${locale} should already be active`);
  }
  applyLanguageSetting('en');
  applyLanguageSetting('unknown');
  assert.equal(getLanguage(), resolveLanguage('auto'));
});
