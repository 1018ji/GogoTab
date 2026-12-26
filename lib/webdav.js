// WebDAV backup helpers shared by the settings page and the service worker.
// No chrome.* dependency here.

export const WEBDAV_CONFIG_KEY = 'gogotab_webdav_v1';
export const WEBDAV_ALARM_NAME = 'gogotab-webdav-backup';
export const WEBDAV_DEFAULT_INTERVAL_HOURS = 24;
export const WEBDAV_MIN_INTERVAL_HOURS = 1;
export const WEBDAV_MAX_INTERVAL_HOURS = 8760;

export const DEFAULT_WEBDAV_CONFIG = Object.freeze({
  url: '',
  username: '',
  password: '',
  intervalHours: WEBDAV_DEFAULT_INTERVAL_HOURS,
  enabled: false,
  lastBackupAt: 0,
  lastAttemptAt: 0,
  lastError: '',
  lastFileName: ''
});

function timestamp(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.round(value)
    : 0;
}

export function sanitizeWebdavConfig(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const interval = Number(source.intervalHours);
  return {
    url: typeof source.url === 'string' ? source.url.trim().slice(0, 2048) : '',
    username: typeof source.username === 'string' ? source.username.trim().slice(0, 200) : '',
    password: typeof source.password === 'string' ? source.password.slice(0, 1000) : '',
    intervalHours: Number.isInteger(interval)
      && interval >= WEBDAV_MIN_INTERVAL_HOURS
      && interval <= WEBDAV_MAX_INTERVAL_HOURS
      ? interval
      : WEBDAV_DEFAULT_INTERVAL_HOURS,
    enabled: source.enabled === true,
    lastBackupAt: timestamp(source.lastBackupAt),
    lastAttemptAt: timestamp(source.lastAttemptAt),
    lastError: typeof source.lastError === 'string' ? source.lastError.slice(0, 500) : '',
    lastFileName: typeof source.lastFileName === 'string' ? source.lastFileName.slice(0, 200) : ''
  };
}

export function validateWebdavUrl(value) {
  let parsed;
  try {
    parsed = new URL(typeof value === 'string' ? value.trim() : '');
  } catch {
    throw new Error('WebDAV 地址格式不正确');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('WebDAV 地址必须以 http:// 或 https:// 开头');
  }
  if (parsed.username || parsed.password) {
    throw new Error('请不要把账号密码写在地址里，分别填到用户名和密码框');
  }
  if (parsed.search || parsed.hash) {
    throw new Error('WebDAV 地址不要带 ? 或 # 参数，请填写目录地址');
  }
  return parsed;
}

/** Chrome match-pattern origin for permissions.request(). */
export function webdavHostPattern(value) {
  const parsed = validateWebdavUrl(value);
  return `${parsed.protocol}//${parsed.hostname}/*`;
}

export function backupFileName(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  const datePart = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const timePart = `${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
  return `gogotab-backup-${datePart}-${timePart}.json`;
}

export function webdavFileUrl(baseUrl, fileName) {
  const parsed = validateWebdavUrl(baseUrl);
  if (!parsed.pathname.endsWith('/')) parsed.pathname += '/';
  parsed.pathname += fileName;
  return parsed.toString();
}

export function basicAuthHeader(username, password) {
  if (!username && !password) return '';
  const bytes = new TextEncoder().encode(`${username}:${password}`);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `Basic ${btoa(binary)}`;
}

export function formatLocalBackupTime(value) {
  const ms = timestamp(value);
  if (!ms) return '';
  const date = new Date(ms);
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
    `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export async function uploadWebdavBackup({
  url,
  username = '',
  password = '',
  fileName,
  body,
  fetchImpl = globalThis.fetch
}) {
  const target = webdavFileUrl(url, fileName);
  const headers = { 'Content-Type': 'application/json; charset=utf-8' };
  const authorization = basicAuthHeader(username, password);
  if (authorization) headers.Authorization = authorization;

  let response;
  try {
    response = await fetchImpl(target, {
      method: 'PUT',
      headers,
      body,
      credentials: 'omit',
      cache: 'no-store'
    });
  } catch (error) {
    const detail = error?.message || error;
    const connectError = new Error(`无法连接 WebDAV 服务器：${detail}`);
    connectError.i18nKey = 'errWebdavConnect';
    connectError.i18nVars = { detail };
    throw connectError;
  }

  if (!response.ok) {
    let detail = '';
    try {
      if (typeof response.text === 'function') {
        detail = (await response.text()).replace(/\s+/g, ' ').trim().slice(0, 180);
      }
    } catch {
      // The status is enough when a WebDAV server returns no readable body.
    }
    const key = response.status === 401 || response.status === 403
      ? 'errWebdavAuthStatus'
      : response.status === 404
        ? 'errWebdavNotFoundStatus'
        : response.status === 409
          ? 'errWebdavRemoteDirStatus'
          : 'errWebdavUploadFailedStatus';
    const reason = response.status === 401 || response.status === 403
      ? '认证失败，请检查用户名和密码'
      : response.status === 404
        ? '地址不存在'
        : response.status === 409
          ? '远程目录不存在'
          : '上传失败';
    const uploadError = new Error(
      `WebDAV ${reason}（HTTP ${response.status}${detail ? `：${detail}` : ''}）`
    );
    uploadError.i18nKey = key;
    uploadError.i18nVars = {
      status: response.status,
      detail: detail ? `: ${detail}` : ''
    };
    throw uploadError;
  }
  return { url: target, status: response.status };
}
