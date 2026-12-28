import {
  DEFAULT_SETTINGS,
  STORAGE_KEY,
  countActiveTabs,
  sanitizeState
} from './lib/model.js';
import { parseBackupText } from './lib/import.js';
import { hydrateStaticIcons, setIcon } from './lib/icons.js';
import { $, errorMessage, send } from './lib/ui.js';
import {
  missingShortcutCount,
  openShortcutSettings,
  readShortcutStates,
  renderShortcutList
} from './lib/shortcuts.js';
import {
  applyLanguageSetting,
  localizeDataLabel,
  localizeDocument,
  t
} from './lib/i18n.js';
import {
  WEBDAV_CONFIG_KEY,
  WEBDAV_MAX_INTERVAL_HOURS,
  WEBDAV_MIN_INTERVAL_HOURS,
  backupFileName,
  formatLocalBackupTime,
  sanitizeWebdavConfig,
  validateWebdavUrl,
  webdavHostPattern
} from './lib/webdav.js';

const els = {
  errorBanner: $('error-banner'),
  setDedupe: $('set-dedupe'),
  setSkipPinned: $('set-skip-pinned'),
  setNewWindow: $('set-new-window'),
  setBackground: $('set-background'),
  setIconAction: $('set-icon-action'),
  languageSelect: $('set-language'),
  urlDisplayInputs: [...document.querySelectorAll('input[name="url-display"]')],
  resetSettings: $('reset-settings'),
  shortcutList: $('shortcut-settings-list'),
  shortcutOpen: $('shortcut-settings-open'),
  shortcutGuide: $('shortcut-settings-guide'),
  importSection: $('import'),
  importFile: $('import-file'),
  importError: $('import-error'),
  importPreview: $('import-preview'),
  previewKind: $('preview-kind'),
  previewSummary: $('preview-summary'),
  previewGroups: $('preview-groups'),
  previewWarning: $('preview-warning'),
  importConfirm: $('import-confirm'),
  importClear: $('import-clear'),
  exportBackup: $('export-backup'),
  webdavUrl: $('webdav-url'),
  webdavUsername: $('webdav-username'),
  webdavPassword: $('webdav-password'),
  webdavPasswordToggle: $('webdav-password-toggle'),
  webdavInterval: $('webdav-interval'),
  webdavEnabled: $('webdav-enabled'),
  webdavEdit: $('webdav-edit'),
  webdavBackupNow: $('webdav-backup-now'),
  webdavLastBackup: $('webdav-last-backup'),
  webdavLastError: $('webdav-last-error'),
  webdavDialog: $('webdav-dialog'),
  webdavDialogTitle: $('webdav-dialog-title'),
  webdavDialogForm: $('webdav-form'),
  webdavDialogClose: $('webdav-dialog-close'),
  webdavDialogCancel: $('webdav-dialog-cancel'),
  webdavDialogSave: $('webdav-dialog-save'),
  webdavDialogError: $('webdav-dialog-error'),
  toast: $('toast'),
  toastText: $('toast-text')
};

let state = null;
let settings = null;
let parsedImport = null;
let importBusy = false;
let toastTimer = 0;
let webdavConfig = sanitizeWebdavConfig();
let webdavBusy = false;
let webdavDialogMode = 'enable';
let reloadRequested = false;
let shortcutStates = {};
let shortcutsReady = false;
let shortcutGuideRequested = false;

function showToast(message, { tone = 'info', duration = 4200 } = {}) {
  clearTimeout(toastTimer);
  els.toast.classList.toggle('error', tone === 'error');
  els.toastText.textContent = message;
  els.toast.classList.add('show');
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), duration);
}

function showErrorBanner(message) {
  els.errorBanner.textContent = message;
  els.errorBanner.hidden = false;
}

function requestReload() {
  if (reloadRequested) return;
  reloadRequested = true;
  location.reload();
}

function activateLanguage(setting) {
  const changed = applyLanguageSetting(setting);
  if (changed) {
    localizeDocument();
    renderShortcutSettings();
  }
  return changed;
}

function syncSettingsUI() {
  if (!settings) return;
  els.setDedupe.checked = settings.dedupeOnStash === true;
  els.setSkipPinned.checked = settings.skipPinnedTabs === true;
  els.setNewWindow.checked = settings.groupRestoreNewWindow === true;
  els.setBackground.checked = settings.singleRestoreBackground === true;
  els.setIconAction.value = settings.iconClickAction;
  els.languageSelect.value = settings.language;
  for (const input of els.urlDisplayInputs) {
    input.checked = input.value === settings.urlDisplay;
  }
}

function syncStatsDependentControls() {
  if (!state) return;
  els.exportBackup.disabled = countActiveTabs(state) === 0 && state.trash.length === 0;
}

// ---------------------------------------------------------------------------
// Shortcut settings and binding guidance
// ---------------------------------------------------------------------------

function renderShortcutSettings() {
  renderShortcutList(els.shortcutList, {
    states: shortcutStates,
    ready: shortcutsReady,
    variant: 'settings'
  });
  const showGuide = shortcutsReady
    && (missingShortcutCount(shortcutStates) > 0 || shortcutGuideRequested);
  els.shortcutGuide.hidden = !showGuide;
}

async function refreshShortcutSettings() {
  try {
    shortcutStates = await readShortcutStates();
    shortcutsReady = true;
  } catch {
    shortcutsReady = false;
  }
  renderShortcutSettings();
}

async function saveSetting(key, value) {
  try {
    const response = await send('setSettings', { patch: { [key]: value } });
    settings = response.settings;
    syncSettingsUI();
    showToast(t('savedToast'), { duration: 1600 });
  } catch (error) {
    syncSettingsUI();
    showToast(errorMessage(error), { tone: 'error', duration: 7000 });
  }
}

async function changeLanguage(value) {
  if (!settings || value === settings.language) return;
  try {
    const response = await send('setSettings', { patch: { language: value } });
    settings = response.settings;
    syncSettingsUI();
    if (activateLanguage(settings.language)) requestReload();
  } catch (error) {
    syncSettingsUI();
    showToast(errorMessage(error), { tone: 'error', duration: 7000 });
  }
}

// ---------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------

function showImportError(message) {
  els.importError.textContent = message;
  els.importError.hidden = false;
}

function hideImportError() {
  els.importError.hidden = true;
  els.importError.textContent = '';
}

function getImportMode() {
  const checked = document.querySelector('input[name="import-mode"]:checked');
  return checked && checked.value === 'replace' ? 'replace' : 'merge';
}

function makePreviewRow(name, countText, more = false) {
  const li = document.createElement('li');
  if (more) li.className = 'preview-more';
  const nameSpan = document.createElement('span');
  nameSpan.className = 'preview-group-name';
  nameSpan.textContent = name;
  li.append(nameSpan);
  if (!more) {
    const countSpan = document.createElement('span');
    countSpan.className = 'preview-group-count';
    countSpan.textContent = countText;
    li.append(countSpan);
  }
  return li;
}

function renderImportPreview(result) {
  const { summary } = result;
  els.previewKind.textContent = localizeDataLabel(result.sourceLabel || 'JSON 备份');
  els.previewSummary.textContent =
    t('previewSummary', { groups: summary.groupCount, tabs: summary.tabCount }) +
    (summary.trashTabCount > 0
      ? t('previewTrashSummary', {
        entries: summary.trashEntryCount,
        tabs: summary.trashTabCount
      })
      : '');

  els.previewGroups.replaceChildren();
  const groups = result.groups;
  if (groups.length === 0) {
    els.previewGroups.append(makePreviewRow(t('previewNoGroups'), '', true));
  }
  for (const group of groups.slice(0, 6)) {
    els.previewGroups.append(makePreviewRow(
      localizeDataLabel(group.title) || t('dataUntitledGroup'),
      t('tabsCount', { count: group.tabs.length })
    ));
  }
  if (groups.length > 6) {
    els.previewGroups.append(makePreviewRow(
      t('previewMoreGroups', { count: groups.length - 6 }),
      '',
      true
    ));
  }

  if (summary.skippedUnsupported > 0) {
    els.previewWarning.textContent = t('previewSkipped', {
      count: summary.skippedUnsupported
    });
    els.previewWarning.hidden = false;
  } else {
    els.previewWarning.hidden = true;
  }
  els.importPreview.hidden = false;
}

function resetImportPreview() {
  parsedImport = null;
  els.importPreview.hidden = true;
  els.importConfirm.disabled = true;
  hideImportError();
}

function clearImportSelection() {
  resetImportPreview();
  els.importFile.value = '';
  els.importClear.hidden = true;
}

async function handleImportFile(file) {
  resetImportPreview();
  els.importClear.hidden = !file;
  if (!file) return;
  if (file.size > 25 * 1024 * 1024) {
    showImportError(t('importFileTooLarge'));
    return;
  }
  let text;
  try {
    text = await file.text();
  } catch (error) {
    showImportError(t('importReadFailed', { detail: errorMessage(error) }));
    return;
  }
  let result;
  try {
    result = parseBackupText(text);
  } catch (error) {
    showImportError(errorMessage(error));
    return;
  }
  parsedImport = result;
  renderImportPreview(result);
  els.importConfirm.disabled = false;
}

async function confirmImport() {
  if (importBusy || !parsedImport) return;
  const mode = getImportMode();
  if (mode === 'replace' && !window.confirm(t('importConfirmReplace'))) {
    return;
  }
  importBusy = true;
  els.importConfirm.disabled = true;
  const result = parsedImport;
  try {
    const response = await send('importData', {
      mode,
      payload: { groups: result.groups, trash: result.trash }
    });
    let message;
    if (mode === 'replace') {
      message = t('importReplaced', {
        groups: response.addedGroups,
        tabs: response.addedTabs
      });
    } else {
      message = t('importMerged', {
        groups: response.addedGroups,
        tabs: response.addedTabs
      });
      if (response.skippedDuplicates > 0) {
        message += t('importSkippedDuplicates', { count: response.skippedDuplicates });
      }
      if (response.addedTrashEntries > 0) {
        message += t('importAddedTrash', { entries: response.addedTrashEntries });
      }
      if (response.addedGroups === 0) message += t('importNothingNew');
    }
    showToast(message, { duration: 5200 });
    clearImportSelection();
  } catch (error) {
    showImportError(errorMessage(error));
  } finally {
    importBusy = false;
    if (parsedImport) els.importConfirm.disabled = false;
  }
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

function downloadText(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

async function exportBackup() {
  if (els.exportBackup.disabled) return;
  els.exportBackup.disabled = true;
  try {
    const response = await send('getBackup');
    const backup = response.backup;
    const tabCount = countActiveTabs(backup);
    downloadText(
      backupFileName(),
      `${JSON.stringify(backup, null, 2)}\n`,
      'application/json'
    );
    showToast(t('exportedBackup', {
      groups: backup.groups.length,
      tabs: tabCount
    }));
  } catch (error) {
    showToast(errorMessage(error), { tone: 'error', duration: 7000 });
  } finally {
    syncStatsDependentControls();
  }
}

// ---------------------------------------------------------------------------
// WebDAV automatic backup
// ---------------------------------------------------------------------------

function fillWebdavForm(config) {
  els.webdavUrl.value = config.url;
  els.webdavUsername.value = config.username;
  els.webdavPassword.value = config.password;
  els.webdavInterval.value = String(config.intervalHours);
  els.webdavEnabled.checked = config.enabled;
}

function renderWebdavStatus(config) {
  const last = formatLocalBackupTime(config.lastBackupAt);
  els.webdavLastBackup.textContent = last
    ? t('lastBackupAt', { time: last })
    : t('lastBackupNever');
  if (config.lastError) {
    els.webdavLastError.textContent = t('lastBackupFailed', { detail: config.lastError });
    els.webdavLastError.hidden = false;
  } else {
    els.webdavLastError.textContent = '';
    els.webdavLastError.hidden = true;
  }
  els.webdavEnabled.checked = config.enabled;
  els.webdavEdit.hidden = !config.url;
  els.webdavBackupNow.disabled = webdavBusy || !config.enabled;
}

async function readStoredWebdavConfig() {
  const stored = await chrome.storage.local.get(WEBDAV_CONFIG_KEY);
  return sanitizeWebdavConfig(stored[WEBDAV_CONFIG_KEY]);
}

async function loadWebdavSettings() {
  try {
    webdavConfig = await readStoredWebdavConfig();
    fillWebdavForm(webdavConfig);
    renderWebdavStatus(webdavConfig);
  } catch (error) {
    showToast(t('webdavConfigReadFailed', { detail: errorMessage(error) }), {
      tone: 'error',
      duration: 7000
    });
  }
}

async function refreshWebdavStatus() {
  webdavConfig = await readStoredWebdavConfig();
  renderWebdavStatus(webdavConfig);
}

function readWebdavForm({
  enabled = webdavConfig.enabled,
  intervalHours = Number(els.webdavInterval.value)
} = {}) {
  return sanitizeWebdavConfig({
    ...webdavConfig,
    url: els.webdavUrl.value,
    username: els.webdavUsername.value,
    password: els.webdavPassword.value,
    intervalHours,
    enabled
  });
}

function showWebdavDialogError(message) {
  els.webdavDialogError.textContent = message;
  els.webdavDialogError.hidden = false;
}

function hideWebdavDialogError() {
  els.webdavDialogError.textContent = '';
  els.webdavDialogError.hidden = true;
}

function setWebdavPasswordVisible(visible) {
  els.webdavPassword.type = visible ? 'text' : 'password';
  els.webdavPasswordToggle.setAttribute('aria-label', visible ? t('hidePassword') : t('showPassword'));
  els.webdavPasswordToggle.setAttribute('aria-pressed', String(visible));
  const icon = els.webdavPasswordToggle.querySelector('[data-icon]');
  if (icon) setIcon(icon, visible ? 'eyeOff' : 'eye');
}

function setWebdavBusy(busy) {
  webdavBusy = busy;
  for (const control of [
    els.webdavEdit,
    els.webdavDialogSave,
    els.webdavDialogCancel,
    els.webdavDialogClose
  ]) {
    control.disabled = busy;
  }
  els.webdavBackupNow.disabled = busy || !webdavConfig.enabled;
}

async function withWebdavBusy(task) {
  if (webdavBusy) return;
  setWebdavBusy(true);
  try {
    await task();
  } finally {
    setWebdavBusy(false);
  }
}

function openWebdavDialog(mode) {
  if (webdavBusy) return;
  webdavDialogMode = mode;
  fillWebdavForm(webdavConfig);
  setWebdavPasswordVisible(false);
  hideWebdavDialogError();
  els.webdavDialogTitle.textContent = mode === 'enable' ? t('webdavDialogEnable') : t('webdavDialogEdit');
  els.webdavDialogSave.textContent = mode === 'edit' ? t('webdavSaveChanges') : t('webdavSaveEnable');
  els.webdavDialog.showModal();
  requestAnimationFrame(() => els.webdavUrl.focus());
}

async function disableWebdavAutoBackup() {
  if (webdavBusy) return;
  await withWebdavBusy(async () => {
    try {
      const response = await send('saveWebdavConfig', { config: { enabled: false } });
      webdavConfig = sanitizeWebdavConfig(response.config);
      fillWebdavForm(webdavConfig);
      renderWebdavStatus(webdavConfig);
      showToast(t('webdavDisabledToast'));
    } catch (error) {
      renderWebdavStatus(webdavConfig);
      showToast(errorMessage(error), { tone: 'error', duration: 7000 });
    }
  });
}

async function runImmediateWebdavBackup() {
  try {
    const result = await send('runWebdavBackup');
    await refreshWebdavStatus();
    showToast(t('webdavBackedUp', { fileName: result.fileName }), { duration: 5200 });
  } catch (error) {
    try {
      await refreshWebdavStatus();
    } catch {
      // The toast below still reports the original failure.
    }
    showToast(errorMessage(error), { tone: 'error', duration: 7000 });
  }
}

async function submitWebdavDialog() {
  hideWebdavDialogError();
  const url = els.webdavUrl.value.trim();
  if (!url) {
    showWebdavDialogError(t('webdavUrlRequired'));
    els.webdavUrl.focus();
    return;
  }
  try {
    validateWebdavUrl(url);
  } catch (error) {
    showWebdavDialogError(errorMessage(error));
    els.webdavUrl.focus();
    return;
  }
  const interval = Number(els.webdavInterval.value);
  if (
    !Number.isInteger(interval) ||
    interval < WEBDAV_MIN_INTERVAL_HOURS ||
    interval > WEBDAV_MAX_INTERVAL_HOURS
  ) {
    showWebdavDialogError(t('webdavIntervalInvalid', {
      min: WEBDAV_MIN_INTERVAL_HOURS,
      max: WEBDAV_MAX_INTERVAL_HOURS
    }));
    els.webdavInterval.focus();
    return;
  }

  const mode = webdavDialogMode;
  const config = readWebdavForm({
    enabled: mode === 'enable' ? true : webdavConfig.enabled,
    intervalHours: interval
  });
  await withWebdavBusy(async () => {
    try {
      const granted = await chrome.permissions.request({
        origins: [webdavHostPattern(config.url)]
      });
      if (!granted) throw new Error(t('webdavPermissionDenied'));
      const response = await send('saveWebdavConfig', { config });
      webdavConfig = sanitizeWebdavConfig(response.config);
      fillWebdavForm(webdavConfig);
      renderWebdavStatus(webdavConfig);
      els.webdavDialog.close();
      showToast(mode === 'enable' ? t('webdavEnabledToast') : t('webdavSavedToast'));
    } catch (error) {
      if (els.webdavDialog.open) {
        showWebdavDialogError(errorMessage(error));
      } else {
        showToast(errorMessage(error), { tone: 'error', duration: 7000 });
      }
    }
  });
}

function wireWebdavEvents() {
  els.webdavEnabled.addEventListener('click', (event) => {
    event.preventDefault();
    if (webdavBusy) return;
    if (webdavConfig.enabled) {
      void disableWebdavAutoBackup();
    } else {
      openWebdavDialog('enable');
    }
  });
  els.webdavEdit.addEventListener('click', () => {
    if (!webdavConfig.url) return;
    openWebdavDialog('edit');
  });
  els.webdavBackupNow.addEventListener('click', () => {
    if (webdavBusy || !webdavConfig.enabled) return;
    void withWebdavBusy(async () => {
      await runImmediateWebdavBackup();
    });
  });
  els.webdavDialogForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitWebdavDialog();
  });
  els.webdavPasswordToggle.addEventListener('click', () => {
    setWebdavPasswordVisible(els.webdavPassword.type === 'password');
    els.webdavPassword.focus();
  });
  const closeDialog = () => {
    if (!webdavBusy) els.webdavDialog.close();
  };
  els.webdavDialogClose.addEventListener('click', closeDialog);
  els.webdavDialogCancel.addEventListener('click', closeDialog);
  els.webdavDialog.addEventListener('cancel', (event) => {
    if (webdavBusy) event.preventDefault();
  });
  els.webdavDialog.addEventListener('close', () => {
    setWebdavPasswordVisible(false);
    hideWebdavDialogError();
    renderWebdavStatus(webdavConfig);
  });
}

// ---------------------------------------------------------------------------
// Wiring and load
// ---------------------------------------------------------------------------

function wireEvents() {
  const booleanBindings = [
    [els.setDedupe, 'dedupeOnStash'],
    [els.setSkipPinned, 'skipPinnedTabs'],
    [els.setNewWindow, 'groupRestoreNewWindow'],
    [els.setBackground, 'singleRestoreBackground']
  ];
  for (const [input, key] of booleanBindings) {
    input.addEventListener('change', () => void saveSetting(key, input.checked));
  }
  els.setIconAction.addEventListener('change', () => void saveSetting('iconClickAction', els.setIconAction.value));
  els.languageSelect.addEventListener('change', () => void changeLanguage(els.languageSelect.value));
  for (const input of els.urlDisplayInputs) {
    input.addEventListener('change', () => {
      if (input.checked) void saveSetting('urlDisplay', input.value);
    });
  }
  els.resetSettings.addEventListener('click', () => void resetSettings());
  els.shortcutOpen.addEventListener('click', () => {
    shortcutGuideRequested = true;
    renderShortcutSettings();
    void openShortcutSettings().catch((error) => {
      showToast(errorMessage(error), { tone: 'error', duration: 7000 });
    });
  });

  els.importFile.addEventListener('change', () => {
    void handleImportFile(els.importFile.files?.[0] || null);
  });
  els.importClear.addEventListener('click', () => clearImportSelection());
  els.importConfirm.addEventListener('click', () => void confirmImport());
  els.exportBackup.addEventListener('click', () => void exportBackup());
  wireWebdavEvents();

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes[STORAGE_KEY]) {
      state = sanitizeState(changes[STORAGE_KEY].newValue, Date.now());
      settings = { ...state.settings };
      if (activateLanguage(settings.language)) {
        requestReload();
        return;
      }
      syncSettingsUI();
      syncStatsDependentControls();
    }
    if (changes[WEBDAV_CONFIG_KEY]) {
      webdavConfig = sanitizeWebdavConfig(changes[WEBDAV_CONFIG_KEY].newValue);
      renderWebdavStatus(webdavConfig);
    }
  });
  window.addEventListener('focus', () => {
    void refreshShortcutSettings();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshShortcutSettings();
  });
}

async function resetSettings() {
  if (!window.confirm(t('confirmResetSettings'))) return;
  try {
    const response = await send('setSettings', { patch: { ...DEFAULT_SETTINGS } });
    settings = response.settings;
    syncSettingsUI();
    if (activateLanguage(settings.language)) {
      requestReload();
      return;
    }
    showToast(t('resetDoneToast'));
  } catch (error) {
    showToast(errorMessage(error), { tone: 'error', duration: 7000 });
  }
}

async function loadOptions() {
  try {
    const response = await send('getState');
    state = response.state;
    settings = { ...state.settings };
    activateLanguage(settings.language);
    syncSettingsUI();
    syncStatsDependentControls();
  } catch (error) {
    showErrorBanner(t('loadSettingsFailed', { detail: errorMessage(error) }));
  }
}

async function init() {
  localizeDocument();
  hydrateStaticIcons();
  wireEvents();
  renderShortcutSettings();
  void refreshShortcutSettings();
  await loadOptions();
  await loadWebdavSettings();
  if (location.hash === '#import') {
    requestAnimationFrame(() => els.importSection.scrollIntoView({ block: 'start' }));
  }
}

void init();
