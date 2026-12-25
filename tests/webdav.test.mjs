import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_WEBDAV_CONFIG,
  WEBDAV_CONFIG_KEY,
  WEBDAV_DEFAULT_INTERVAL_HOURS,
  WEBDAV_MAX_INTERVAL_HOURS,
  WEBDAV_MIN_INTERVAL_HOURS,
  backupFileName,
  basicAuthHeader,
  formatLocalBackupTime,
  sanitizeWebdavConfig,
  uploadWebdavBackup,
  validateWebdavUrl,
  webdavFileUrl,
  webdavHostPattern
} from '../lib/webdav.js';

test('WebDAV config is stored separately and sanitizes fields', () => {
  assert.equal(WEBDAV_CONFIG_KEY, 'gogotab_webdav_v1');
  assert.equal(WEBDAV_DEFAULT_INTERVAL_HOURS, 24);
  assert.equal(WEBDAV_MIN_INTERVAL_HOURS, 1);
  assert.equal(WEBDAV_MAX_INTERVAL_HOURS, 8760);
  assert.equal(DEFAULT_WEBDAV_CONFIG.intervalHours, 24);
  assert.equal(DEFAULT_WEBDAV_CONFIG.enabled, false);
  const clean = sanitizeWebdavConfig({
    url: '  https://nas.example.com/dav/GogoTab  ',
    username: '  alice  ',
    password: 'secret',
    intervalHours: 12,
    enabled: true,
    lastBackupAt: 1700000000000,
    lastError: 'oops'
  });
  assert.equal(clean.url, 'https://nas.example.com/dav/GogoTab');
  assert.equal(clean.username, 'alice');
  assert.equal(clean.password, 'secret');
  assert.equal(clean.intervalHours, 12);
  assert.equal(clean.enabled, true);
  assert.equal(clean.lastBackupAt, 1700000000000);

  assert.equal(sanitizeWebdavConfig({ intervalHours: 5 }).intervalHours, 5);
  assert.equal(sanitizeWebdavConfig({ intervalHours: 1.5 }).intervalHours, 24);
  assert.equal(sanitizeWebdavConfig({ intervalHours: 8761 }).intervalHours, 24);
  const invalid = sanitizeWebdavConfig({ intervalHours: 0, enabled: 'yes', lastBackupAt: -1 });
  assert.equal(invalid.intervalHours, 24);
  assert.equal(invalid.enabled, false);
  assert.equal(invalid.lastBackupAt, 0);
  assert.equal(sanitizeWebdavConfig(null).url, '');
});

test('WebDAV URLs are restricted to http(s) directory URLs', () => {
  const parsed = validateWebdavUrl('https://nas.example.com:5006/dav/GogoTab');
  assert.equal(parsed.protocol, 'https:');
  assert.equal(webdavHostPattern('https://nas.example.com:5006/dav/GogoTab'), 'https://nas.example.com/*');
  for (const bad of ['', 'smb://nas/share', 'ftp://nas/dav', 'not a url', 'https://u:p@nas/dav', 'https://nas/dav?x=1']) {
    assert.throws(() => validateWebdavUrl(bad), /WebDAV|http|账号密码/);
  }
});

test('backup filenames include local date, hour, minute and second', () => {
  const date = new Date(2026, 11, 25, 14, 15, 30);
  assert.equal(backupFileName(date), 'gogotab-backup-2026-12-25-14-15-30.json');
  assert.equal(backupFileName(new Date(2026, 0, 2, 3, 4, 5)), 'gogotab-backup-2026-01-02-03-04-05.json');
  assert.equal(formatLocalBackupTime(date.getTime()), '2026-12-25 14:15:30');
  assert.equal(formatLocalBackupTime(0), '');
});

test('WebDAV target URL joins an existing directory without dropping its path', () => {
  const file = 'gogotab-backup-2026-12-25-14-15-30.json';
  assert.equal(
    webdavFileUrl('https://nas.example.com:5006/dav/GogoTab', file),
    `https://nas.example.com:5006/dav/GogoTab/${file}`
  );
  assert.equal(
    webdavFileUrl('https://nas.example.com/dav/GogoTab/', file),
    `https://nas.example.com/dav/GogoTab/${file}`
  );
  assert.equal(basicAuthHeader('user', 'pass'), 'Basic dXNlcjpwYXNz');
  assert.equal(basicAuthHeader('', ''), '');
});

test('uploadWebdavBackup sends an authenticated PUT with the backup JSON', async () => {
  const calls = [];
  const result = await uploadWebdavBackup({
    url: 'https://nas.example.com/dav/GogoTab/',
    username: 'user',
    password: 'pass',
    fileName: 'gogotab-backup-2026-12-25-14-15-30.json',
    body: '{"format":"gogotab-backup"}\n',
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 201, text: async () => '' };
    }
  });
  assert.equal(result.status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://nas.example.com/dav/GogoTab/gogotab-backup-2026-12-25-14-15-30.json');
  assert.equal(calls[0].init.method, 'PUT');
  assert.equal(calls[0].init.headers.Authorization, 'Basic dXNlcjpwYXNz');
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json; charset=utf-8');
  assert.equal(calls[0].init.body, '{"format":"gogotab-backup"}\n');
  assert.equal(calls[0].init.cache, 'no-store');
  assert.equal(calls[0].init.credentials, 'omit');

  // Anonymous WebDAV directories omit the Authorization header.
  const anonymous = [];
  await uploadWebdavBackup({
    url: 'http://127.0.0.1:8080/dav/',
    fileName: 'gogotab-backup.json',
    body: '{}',
    fetchImpl: async (url, init) => {
      anonymous.push({ url, init });
      return { ok: true, status: 204 };
    }
  });
  assert.equal('Authorization' in anonymous[0].init.headers, false);
});

test('uploadWebdavBackup reports HTTP and connection failures clearly', async () => {
  await assert.rejects(
    () => uploadWebdavBackup({
      url: 'https://nas.example.com/dav/',
      username: 'user',
      password: 'bad',
      fileName: 'backup.json',
      body: '{}',
      fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'Unauthorized' })
    }),
    /认证失败.*HTTP 401.*Unauthorized/
  );
  await assert.rejects(
    () => uploadWebdavBackup({
      url: 'https://nas.example.com/dav/',
      fileName: 'backup.json',
      body: '{}',
      fetchImpl: async () => { throw new Error('ECONNREFUSED'); }
    }),
    /无法连接 WebDAV 服务器.*ECONNREFUSED/
  );
  await assert.rejects(
    () => uploadWebdavBackup({
      url: 'smb://nas/share',
      fileName: 'backup.json',
      body: '{}'
    }),
    /http/
  );
});
