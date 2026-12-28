// GogoTab MV3 service worker.
// All state mutations are serialized here, then persisted with chrome.storage.local.

import {
  LEGACY_STORAGE_KEYS,
  SETTINGS_REVISION,
  STORAGE_KEY,
  applyRestorePlans,
  buildBackup,
  countActiveTabs,
  createInitialState,
  deleteGroup,
  deleteTab,
  editTab,
  emptyTrash,
  findGroup,
  findTab,
  isRestorableUrl,
  markSingleRestored,
  moveTab,
  moveTabToNewGroup,
  planAllRestore,
  planGroupRestore,
  removeTrashEntry,
  renameGroup,
  restoreTrashEntry,
  sanitizeSettings,
  sanitizeState,
  stashTabs,
  toggleCollapse,
  toggleLock,
  togglePinTab
} from './lib/model.js';
import { mergeImportedGroups, replaceWithImportedGroups } from './lib/import.js';
import {
  WEBDAV_ALARM_NAME,
  WEBDAV_CONFIG_KEY,
  backupFileName,
  sanitizeWebdavConfig,
  uploadWebdavBackup,
  validateWebdavUrl,
  webdavHostPattern
} from './lib/webdav.js';
import { applyLanguageSetting, errorText, t } from './lib/i18n.js';

const DASHBOARD_PATH = 'dashboard.html';
// Toolbar-icon menu only. No 'page' contexts, so the page right-click
// "extensions" list stays clean.
const MENU_IDS = {
  stashTab: 'gogotab-stash-tab',
  stashWindow: 'gogotab-stash-window',
  stashOtherWindows: 'gogotab-stash-other-windows',
  open: 'gogotab-open'
};
const ACTION_TITLE_KEYS = {
  stash: 'actionTitleStash',
  stashCurrent: 'actionTitleStashCurrent',
  open: 'actionTitleOpen'
};

function dashboardUrl() {
  return chrome.runtime.getURL(DASHBOARD_PATH);
}

function isDashboardUrl(url) {
  const base = dashboardUrl();
  return typeof url === 'string' && (url === base || url.startsWith(`${base}?`) || url.startsWith(`${base}#`));
}

function isOwnPage(tab) {
  const base = chrome.runtime.getURL('');
  return typeof tab?.url === 'string' && tab.url.startsWith(base);
}

function tabInput(tab) {
  return {
    url: tab.url || tab.pendingUrl || '',
    title: tab.title || '',
    pinned: tab.pinned === true,
    sourceId: tab.id
  };
}

function isStashCandidate(tab) {
  return Number.isInteger(tab?.id)
    && !isOwnPage(tab)
    && isRestorableUrl(tab.url || tab.pendingUrl || '');
}

// ---------------------------------------------------------------------------
// Serialized state access
// ---------------------------------------------------------------------------

let queue = Promise.resolve();

function enqueue(task) {
  const run = queue.then(task);
  queue = run.catch(() => {});
  return run;
}

async function loadState() {
  const record = await readStoredStateRecord();
  const state = sanitizeState(record.value, Date.now());
  applyLanguageSetting(state.settings.language);
  return state;
}

/**
 * Read the GogoTab state key, falling back to a pre-rename TabVault key.
 * If only a legacy key exists it is copied to STORAGE_KEY so the old build's
 * storage keeps working and no tabs are lost after the rename.
 */
async function readStoredStateRecord() {
  const keys = [STORAGE_KEY, ...LEGACY_STORAGE_KEYS];
  const stored = await chrome.storage.local.get(keys);
  if (stored[STORAGE_KEY] !== undefined) return { value: stored[STORAGE_KEY], migrated: false };
  for (const legacyKey of LEGACY_STORAGE_KEYS) {
    if (stored[legacyKey] !== undefined) {
      await chrome.storage.local.set({ [STORAGE_KEY]: stored[legacyKey] });
      await refreshBadge(sanitizeState(stored[legacyKey], Date.now()));
      return { value: stored[legacyKey], migrated: true };
    }
  }
  return { value: undefined, migrated: false };
}

async function refreshBadge(state) {
  try {
    const count = countActiveTabs(state);
    // No numeric badge on the toolbar icon: clear any badge left by older builds.
    await chrome.action.setBadgeText({ text: '' });
    const action = state?.settings?.iconClickAction;
    const emptyTitle = t(ACTION_TITLE_KEYS[action] || ACTION_TITLE_KEYS.stashCurrent);
    await chrome.action.setTitle({
      title: count > 0 ? t('actionTitleStashed', { count }) : emptyTitle
    });
  } catch (error) {
    console.warn('GogoTab: badge update failed', error);
  }
}

async function saveState(state) {
  const languageChanged = applyLanguageSetting(state.settings.language);
  await chrome.storage.local.set({ [STORAGE_KEY]: state });
  if (languageChanged) await setupContextMenus();
  await refreshBadge(state);
}

/** Run a read-only task with fresh state, serialized behind pending mutations. */
function withState(task) {
  return enqueue(async () => {
    const state = await loadState();
    return task(state);
  });
}

/** Run a state mutation, then persist it whether the task is sync or async. */
function mutateState(task) {
  return withState(async (state) => {
    const result = await task(state);
    await saveState(state);
    return result;
  });
}

async function ensureInitialState() {
  const record = await readStoredStateRecord();
  if (record.value === undefined) {
    const state = createInitialState();
    await saveState(state);
    return state;
  }
  const state = sanitizeState(record.value, Date.now());
  applyLanguageSetting(state.settings.language);
  const storedRevision = Number.isInteger(record.value?.meta?.settingsRevision)
    ? record.value.meta.settingsRevision
    : 1;
  if (record.migrated || storedRevision < SETTINGS_REVISION) await saveState(state);
  await refreshBadge(state);
  return state;
}

// ---------------------------------------------------------------------------
// WebDAV automatic backup
// ---------------------------------------------------------------------------

async function readWebdavConfig() {
  const stored = await chrome.storage.local.get(WEBDAV_CONFIG_KEY);
  return sanitizeWebdavConfig(stored[WEBDAV_CONFIG_KEY]);
}

async function writeWebdavConfig(config) {
  const safe = sanitizeWebdavConfig(config);
  await chrome.storage.local.set({ [WEBDAV_CONFIG_KEY]: safe });
  return safe;
}

async function syncWebdavAlarm() {
  const config = await readWebdavConfig();
  const existing = await chrome.alarms.get(WEBDAV_ALARM_NAME);
  if (config.enabled && config.url) {
    const period = config.intervalHours * 60;
    if (existing?.periodInMinutes === period) return;
    if (existing) await chrome.alarms.clear(WEBDAV_ALARM_NAME);
    await chrome.alarms.create(WEBDAV_ALARM_NAME, {
      delayInMinutes: period,
      periodInMinutes: period
    });
  } else if (existing) {
    await chrome.alarms.clear(WEBDAV_ALARM_NAME);
  }
}

async function saveWebdavConfig(input) {
  const previous = await readWebdavConfig();
  const patch = input && typeof input === 'object' ? input : {};
  const nextInput = { ...previous };
  for (const key of ['url', 'username', 'password', 'intervalHours', 'enabled']) {
    if (patch[key] !== undefined) nextInput[key] = patch[key];
  }
  const next = sanitizeWebdavConfig(nextInput);
  if (next.url) validateWebdavUrl(next.url);
  else if (next.enabled) throw new Error(t('errWebdavMissingUrl'));
  const saved = await writeWebdavConfig(next);
  await syncWebdavAlarm();
  return saved;
}

async function updateWebdavStatus(patch) {
  const latest = await readWebdavConfig();
  await writeWebdavConfig({ ...latest, ...patch });
}

let webdavBackupInFlight = null;

function runWebdavBackup() {
  if (!webdavBackupInFlight) {
    webdavBackupInFlight = performWebdavBackup().finally(() => {
      webdavBackupInFlight = null;
    });
  }
  return webdavBackupInFlight;
}

async function performWebdavBackup() {
  const config = await readWebdavConfig();
  const attemptAt = Date.now();
  let fileName = '';
  try {
    if (!config.url) throw new Error(t('errWebdavMissingUrlConfig'));
    validateWebdavUrl(config.url);
    const originPattern = webdavHostPattern(config.url);
    let granted = false;
    try {
      granted = await chrome.permissions.contains({ origins: [originPattern] });
    } catch {
      granted = false;
    }
    if (!granted) {
      throw new Error(t('errWebdavPermissionMissing'));
    }
    const state = await enqueue(async () => loadState());
    const backup = buildBackup(state, attemptAt);
    fileName = backupFileName(new Date(attemptAt));
    const body = `${JSON.stringify(backup, null, 2)}\n`;
    await uploadWebdavBackup({
      url: config.url,
      username: config.username,
      password: config.password,
      fileName,
      body
    });
    const doneAt = Date.now();
    await updateWebdavStatus({
      lastBackupAt: doneAt,
      lastAttemptAt: doneAt,
      lastError: '',
      lastFileName: fileName
    });
    return {
      fileName,
      bytes: new TextEncoder().encode(body).length,
      lastBackupAt: doneAt,
      lastAttemptAt: doneAt
    };
  } catch (error) {
    const message = errorText(error);
    await updateWebdavStatus({
      lastAttemptAt: attemptAt,
      lastError: message.slice(0, 500)
    });
    throw new Error(message);
  }
}

// ---------------------------------------------------------------------------
// Browser tab helpers
// ---------------------------------------------------------------------------

async function removeTabsBestEffort(ids) {
  const results = await Promise.allSettled(ids.map((id) => chrome.tabs.remove(id)));
  return results.filter((result) => result.status === 'rejected').length;
}

async function resolveWindowId(sender) {
  if (Number.isInteger(sender?.tab?.windowId)) return sender.tab.windowId;
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (Number.isInteger(tab?.windowId)) return tab.windowId;
  } catch {
    // ignore
  }
  try {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] });
    return win?.id ?? null;
  } catch {
    return null;
  }
}

async function resolveTargetTab(tab) {
  return tab || (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0];
}

async function openDashboard({ windowId = null } = {}) {
  const base = dashboardUrl();
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch {
    tabs = [];
  }
  const dashboards = tabs.filter((tab) => isDashboardUrl(tab.url || tab.pendingUrl || ''));
  const existing = dashboards.find((tab) => tab.windowId === windowId) || dashboards[0];
  if (existing) {
    await chrome.tabs.update(existing.id, { active: true });
    try {
      await chrome.windows.update(existing.windowId, { focused: true });
    } catch {
      // window operations are best effort
    }
    return existing;
  }
  const createProps = { url: base, active: true };
  if (Number.isInteger(windowId)) createProps.windowId = windowId;
  return chrome.tabs.create(createProps);
}

async function openRestoreWindow(urls) {
  try {
    return await chrome.windows.create({ url: urls, focused: true });
  } catch (error) {
    throw new Error(t('errOpenWindow', { detail: error?.message || error }));
  }
}

// ---------------------------------------------------------------------------
// Stash (send tabs to GogoTab)
// ---------------------------------------------------------------------------

/**
 * Stash every eligible tab in one window and turn the window into the GogoTab
 * list page. Runs inside the state queue. The state is only persisted after the
 * landing tab was navigated (or an existing list tab was found).
 */
async function stashWindowInternal(state, windowId, { activeTabId = null } = {}) {
  const tabs = await chrome.tabs.query({ windowId });
  const dashboards = tabs.filter((tab) => isDashboardUrl(tab.url || tab.pendingUrl || ''));
  const candidates = tabs.filter(isStashCandidate);
  const now = Date.now();
  const result = stashTabs(state, candidates.map(tabInput), { now });
  const base = {
    added: result.added,
    groupId: result.groupId,
    skippedPinned: result.skippedPinned,
    skippedDuplicate: result.skippedDuplicate,
    skippedUnsupported: result.skippedUnsupported,
    windowId,
    dashboardOpened: false
  };
  if (result.added === 0) return base;

  const addedTabIds = result.sourceIds.filter((id) => Number.isInteger(id));
  if (dashboards.length > 0) {
    // The window already has a GogoTab page: keep it, close only the stashed tabs.
    const failed = await removeTabsBestEffort(addedTabIds);
    await chrome.tabs.update(dashboards[0].id, { active: true }).catch(() => {});
    await saveState(state);
    return { ...base, dashboardOpened: true, dashboardTabId: dashboards[0].id, closeFailed: failed };
  }

  const landingId = addedTabIds.includes(activeTabId) ? activeTabId : addedTabIds[0];
  if (!Number.isInteger(landingId)) {
    // Should not happen because every added tab came from this window.
    throw new Error(t('errLandingTabMissing'));
  }
  // Navigate first: if this fails, state has not been saved yet and tabs stay put.
  await chrome.tabs.update(landingId, { url: dashboardUrl(), active: true });
  const closeFailed = await removeTabsBestEffort(addedTabIds.filter((id) => id !== landingId));
  await saveState(state);
  try {
    await chrome.windows.update(windowId, { focused: true });
  } catch {
    // ignore
  }
  return { ...base, dashboardOpened: true, dashboardTabId: landingId, closeFailed };
}

/** Stash one tab. Runs inside the state queue. */
async function stashSingleTabInternal(state, tab) {
  if (!tab || !isStashCandidate(tab)) {
    return { added: 0, skippedPinned: 0, skippedDuplicate: 0, skippedUnsupported: 1 };
  }
  const peers = await chrome.tabs.query({ windowId: tab.windowId });
  const result = stashTabs(state, [tabInput(tab)], { now: Date.now() });
  const base = {
    added: result.added,
    groupId: result.groupId,
    skippedPinned: result.skippedPinned,
    skippedDuplicate: result.skippedDuplicate,
    skippedUnsupported: result.skippedUnsupported,
    windowId: tab.windowId
  };
  if (result.added === 0) return base;

  if (peers.length <= 1) {
    // Last tab in the window: show the list instead of leaving an empty window.
    await chrome.tabs.update(tab.id, { url: dashboardUrl(), active: true });
    await saveState(state);
    return { ...base, dashboardOpened: true, dashboardTabId: tab.id };
  }
  const failed = await removeTabsBestEffort([tab.id]);
  await saveState(state);
  return { ...base, dashboardOpened: false, closeFailed: failed };
}

/** Stash all tabs from every other normal window into groups. Runs inside the state queue. */
async function stashOtherWindowsInternal(state, currentWindowId) {
  const windows = await chrome.windows.getAll({ populate: true, windowTypes: ['normal'] });
  const now = Date.now();
  let added = 0;
  let groups = 0;
  let closeFailed = 0;
  for (const win of windows) {
    if (win.id === currentWindowId) continue;
    const candidates = (win.tabs || []).filter(isStashCandidate);
    if (candidates.length === 0) continue;
    const result = stashTabs(state, candidates.map(tabInput), { now });
    if (result.added === 0) continue;
    added += result.added;
    groups += 1;
    const ids = result.sourceIds.filter((id) => Number.isInteger(id));
    closeFailed += await removeTabsBestEffort(ids);
  }
  if (added > 0) await saveState(state);
  return { added, groups, closeFailed, currentWindowId };
}

// ---------------------------------------------------------------------------
// Restore
// ---------------------------------------------------------------------------

/** Runs inside the state queue. */
async function restoreTabInternal(state, sender, groupId, tabId) {
  const group = findGroup(state, groupId);
  const tab = findTab(group, tabId);
  if (!group || !tab) throw new Error(t('errTabGone'));
  if (!isRestorableUrl(tab.url)) throw new Error(t('errUrlNotRestorable'));
  const now = Date.now();
  const windowId = await resolveWindowId(sender);
  const createProps = {
    url: tab.url,
    active: !state.settings.singleRestoreBackground
  };
  if (Number.isInteger(windowId)) createProps.windowId = windowId;
  const created = await chrome.tabs.create(createProps);
  const { removed, groupRemoved } = markSingleRestored(state, groupId, tabId, now);
  if (removed) await saveState(state);
  return {
    restored: 1,
    title: tab.title,
    url: tab.url,
    newTabId: created.id,
    removed,
    kept: !removed,
    groupRemoved
  };
}

/** Runs inside the state queue. */
async function restoreGroupInternal(state, sender, groupId) {
  const group = findGroup(state, groupId);
  if (!group) throw new Error(t('errGroupGone'));
  const { restore, keep } = planGroupRestore(group);
  if (restore.length === 0) {
    return { restored: 0, kept: keep.length, keptPending: keep.length, groupRemoved: false };
  }
  const now = Date.now();
  if (state.settings.groupRestoreNewWindow) {
    await openRestoreWindow(restore.map((tab) => tab.url));
  } else {
    const windowId = await resolveWindowId(sender);
    for (let index = 0; index < restore.length; index += 1) {
      const createProps = { url: restore[index].url, active: index === restore.length - 1 };
      if (Number.isInteger(windowId)) createProps.windowId = windowId;
      await chrome.tabs.create(createProps);
    }
  }
  applyRestorePlans(
    state,
    [{ groupId, tabIds: restore.map((tab) => tab.id), keep }],
    now
  );
  await saveState(state);
  return {
    restored: restore.length,
    kept: keep.length,
    keptPending: keep.length,
    groupRemoved: keep.length === 0,
    keptByPin: keep.filter((tab) => tab.pinned && !group.locked).length,
    locked: group.locked
  };
}

/** Runs inside the state queue. */
async function restoreAllInternal(state) {
  const { plans, urls, restored } = planAllRestore(state);
  if (restored === 0) return { restored: 0, kept: countActiveTabs(state) };
  await openRestoreWindow(urls);
  const kept = plans.reduce((sum, plan) => sum + plan.keep.length, 0);
  applyRestorePlans(state, plans, Date.now());
  await saveState(state);
  return { restored, kept, groupCount: plans.length };
}

// ---------------------------------------------------------------------------
// Message API used by the dashboard and options pages
// ---------------------------------------------------------------------------

async function handleGetState() {
  return { state: await loadState() };
}

async function handleStashWindow(sender) {
  return withState(async (state) => {
    const windowId = await resolveWindowId(sender);
    if (!Number.isInteger(windowId)) throw new Error(t('errCurrentWindowMissing'));
    return stashWindowInternal(state, windowId, {
      activeTabId: sender?.tab?.id ?? null
    });
  });
}

async function handleMessage(message, sender) {
  switch (message.type) {
    case 'getState':
      return handleGetState();
    case 'stashWindow':
      return handleStashWindow(sender);
    case 'restoreTab':
      return withState((state) => restoreTabInternal(state, sender, message.groupId, message.tabId));
    case 'restoreGroup':
      return withState((state) => restoreGroupInternal(state, sender, message.groupId));
    case 'restoreAll':
      return withState((state) => restoreAllInternal(state));
    case 'renameGroup':
      return mutateState((state) => renameGroup(state, message.groupId, message.title));
    case 'editTab':
      return mutateState((state) => editTab(state, {
        groupId: message.groupId,
        tabId: message.tabId,
        title: message.title,
        url: message.url
      }));
    case 'toggleCollapse':
      return mutateState((state) => toggleCollapse(state, message.groupId));
    case 'toggleLock':
      return mutateState((state) => toggleLock(state, message.groupId));
    case 'togglePinTab':
      return mutateState((state) => togglePinTab(state, message.groupId, message.tabId));
    case 'moveTab':
      return mutateState((state) => moveTab(state, {
        fromGroupId: message.fromGroupId,
        tabId: message.tabId,
        toGroupId: message.toGroupId,
        beforeTabId: message.beforeTabId ?? null
      }));
    case 'moveTabToNewGroup':
      return mutateState((state) => moveTabToNewGroup(state, {
        fromGroupId: message.fromGroupId,
        tabId: message.tabId,
        beforeGroupId: message.beforeGroupId ?? null
      }));
    case 'deleteGroup':
      return mutateState((state) => {
        const { entry } = deleteGroup(state, message.groupId);
        return { trashId: entry.id, title: entry.title, tabCount: entry.tabs.length };
      });
    case 'deleteTab':
      return mutateState((state) => {
        const { entry, groupRemoved } = deleteTab(state, message.groupId, message.tabId);
        return {
          trashId: entry.id,
          title: entry.tabs[0]?.title || t('dataUntitledTab'),
          tabCount: 1,
          groupRemoved
        };
      });
    case 'restoreTrashEntry':
      return mutateState((state) => {
        const { group, mergedIntoExisting } = restoreTrashEntry(state, message.trashId);
        return {
          groupId: group.id,
          title: group.title,
          tabCount: mergedIntoExisting ? 1 : group.tabs.length,
          mergedIntoExisting: mergedIntoExisting === true
        };
      });
    case 'deleteTrashEntry':
      return mutateState((state) => {
        removeTrashEntry(state, message.trashId);
        return { removed: true };
      });
    case 'emptyTrash':
      return mutateState((state) => emptyTrash(state));
    case 'setSettings':
      return mutateState((state) => {
        state.settings = sanitizeSettings(state.settings, message.patch);
        state.meta.updatedAt = Date.now();
        return { settings: state.settings };
      });
    case 'importData':
      return mutateState((state) => {
        const mode = message.mode === 'replace' ? 'replace' : 'merge';
        const payload = message.payload;
        if (!payload || !Array.isArray(payload.groups)) throw new Error(t('errInvalidImportPayload'));
        const now = Date.now();
        const sanitized = sanitizeState({ groups: payload.groups, trash: payload.trash }, now);
        const result = mode === 'replace'
          ? replaceWithImportedGroups(state, sanitized, now)
          : mergeImportedGroups(state, sanitized, { dedupe: true, trash: true, now });
        return { mode, ...result };
      });
    case 'getBackup':
      return withState((state) => ({ backup: buildBackup(state) }));
    case 'getWebdavConfig':
      return { config: await readWebdavConfig() };
    case 'saveWebdavConfig':
      return enqueue(async () => ({ config: await saveWebdavConfig(message.config) }));
    case 'runWebdavBackup':
      return runWebdavBackup();
    default:
      throw new Error(t('errUnknownOperation', { type: String(message.type) }));
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message.type !== 'string') return undefined;
  handleMessage(message, sender).then(
    (result) => sendResponse({ ok: true, ...result }),
    (error) => sendResponse({ ok: false, error: errorText(error) })
  );
  return true;
});

// ---------------------------------------------------------------------------
// Entry points: toolbar icon, context menus, keyboard commands, installation
// ---------------------------------------------------------------------------

async function handleActionClick(tab) {
  const fallbackTab = await resolveTargetTab(tab);
  const windowId = fallbackTab?.windowId ?? (await resolveWindowId(null));
  const behavior = await withState((state) => state.settings.iconClickAction);
  if (behavior === 'open' || !Number.isInteger(windowId)) {
    await openDashboard({ windowId });
    return;
  }
  // Clicking the icon on the GogoTab list itself should not try to stash it.
  if (isDashboardUrl(fallbackTab?.url || '')) {
    await openDashboard({ windowId });
    return;
  }
  if (behavior === 'stashCurrent') {
    const result = await withState((state) => stashSingleTabInternal(state, fallbackTab));
    if (result.added === 0) await openDashboard({ windowId });
    return;
  }
  const result = await withState((state) => stashWindowInternal(state, windowId, {
    activeTabId: fallbackTab?.id ?? null
  }));
  if (result.added === 0) {
    // Nothing was stashable (duplicates, pinned tabs, unsupported pages...):
    // show the list so the user can see why.
    await openDashboard({ windowId });
  }
}

async function handleStashWindowCommand(tab) {
  const target = await resolveTargetTab(tab);
  const windowId = target?.windowId ?? (await resolveWindowId(null));
  if (!Number.isInteger(windowId)) return;
  const result = await withState((state) => stashWindowInternal(state, windowId, {
    activeTabId: target?.id ?? null
  }));
  if (result.added === 0) await openDashboard({ windowId });
}

async function handleStashCurrentCommand(tab) {
  const target = await resolveTargetTab(tab);
  if (!target) return;
  if (isDashboardUrl(target.url || target.pendingUrl || '')) {
    await openDashboard({ windowId: target.windowId });
    return;
  }
  const result = await withState((state) => stashSingleTabInternal(state, target));
  if (result.added === 0) await openDashboard({ windowId: target.windowId ?? null });
}

async function handleMenuClick(info, tab) {
  const target = await resolveTargetTab(tab);
  switch (info.menuItemId) {
    case MENU_IDS.open:
      await openDashboard({ windowId: target?.windowId ?? null });
      break;
    case MENU_IDS.stashWindow:
      await handleStashWindowCommand(target);
      break;
    case MENU_IDS.stashTab: {
      if (!target) break;
      const result = await withState((state) => stashSingleTabInternal(state, target));
      if (result.added === 0) await openDashboard({ windowId: target.windowId ?? null });
      break;
    }
    case MENU_IDS.stashOtherWindows: {
      const currentWindowId = target?.windowId ?? (await resolveWindowId(null));
      if (!Number.isInteger(currentWindowId)) break;
      const result = await withState((state) => stashOtherWindowsInternal(state, currentWindowId));
      if (result.added > 0) await openDashboard({ windowId: currentWindowId });
      break;
    }
    default:
      break;
  }
}

chrome.action.onClicked.addListener((tab) => {
  void handleActionClick(tab).catch((error) => console.error('GogoTab action click failed', error));
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== WEBDAV_ALARM_NAME) return;
  void runWebdavBackup().catch((error) => console.warn('GogoTab: automatic WebDAV backup failed', error));
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  void handleMenuClick(info, tab).catch((error) => console.error('GogoTab menu click failed', error));
});

chrome.commands.onCommand.addListener((command, tab) => {
  let run = Promise.resolve();
  if (command === 'open-dashboard') {
    run = openDashboard({ windowId: tab?.windowId ?? null });
  } else if (command === 'stash-window') {
    run = handleStashWindowCommand(tab);
  } else if (command === 'stash-current') {
    run = handleStashCurrentCommand(tab);
  }
  void run.catch((error) => console.error('GogoTab command failed', error));
});

async function setupContextMenus() {
  try {
    await chrome.contextMenus.removeAll();
    for (const [id, title] of [
      [MENU_IDS.stashTab, t('menuStashTab')],
      [MENU_IDS.stashWindow, t('menuStashWindow')],
      [MENU_IDS.stashOtherWindows, t('menuStashOtherWindows')]
    ]) {
      chrome.contextMenus.create({ id, title, contexts: ['action'] });
    }
    chrome.contextMenus.create({
      id: 'gogotab-separator',
      type: 'separator',
      contexts: ['action']
    });
    chrome.contextMenus.create({
      id: MENU_IDS.open,
      title: t('commandOpenDashboard'),
      contexts: ['action']
    });
  } catch (error) {
    console.warn('GogoTab: context menu setup failed', error);
  }
}

async function initializeExtension() {
  await enqueue(ensureInitialState);
  await setupContextMenus();
  await syncWebdavAlarm();
}

async function openWelcomeDashboard() {
  try {
    const existing = (await chrome.tabs.query({})).find((tab) => isDashboardUrl(tab.url || ''));
    if (!existing) await chrome.tabs.create({ url: dashboardUrl() });
  } catch {
    // Opening the welcome page is a convenience only.
  }
}

chrome.runtime.onInstalled.addListener((details) => {
  void (async () => {
    await initializeExtension();
    if (details.reason === 'install') {
      await openWelcomeDashboard();
    }
  })().catch((error) => console.error('GogoTab install setup failed', error));
});

chrome.runtime.onStartup.addListener(() => {
  void (async () => {
    await initializeExtension();
  })().catch((error) => console.error('GogoTab startup failed', error));
});
