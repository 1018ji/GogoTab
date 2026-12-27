// GogoTab data model — pure functions shared by the service worker, pages and tests.
// No DOM or chrome.* dependency here.

export const STORAGE_KEY = 'gogotab_state_v1';
// Read-only compatibility: data saved by the pre-rename TabVault build is
// migrated to STORAGE_KEY the next time GogoTab starts or reads its state.
export const LEGACY_STORAGE_KEYS = Object.freeze(['tabvault_state_v1']);
export const SCHEMA_VERSION = 1;
// Bumped when a stored default needs a one-time migration. Revision 1 had
// iconClickAction default to 'stash'; revision 2 defaults to 'stashCurrent';
// revision 3 defaults language to 'auto' instead of the earlier English-only default.
export const SETTINGS_REVISION = 3;
export const MAX_TRASH_ENTRIES = 100;
export const MAX_TITLE_LENGTH = 512;
export const MAX_GROUP_TITLE_LENGTH = 120;
export const URL_DISPLAY_MODES = Object.freeze(['none', 'domain', 'truncated', 'full']);

export const DEFAULT_SETTINGS = Object.freeze({
  dedupeOnStash: true,
  skipPinnedTabs: false,
  groupRestoreNewWindow: true,
  singleRestoreBackground: false,
  iconClickAction: 'stashCurrent',
  urlDisplay: 'full',
  language: 'auto'
});

const RESTORABLE_PROTOCOLS = new Set(['http:', 'https:', 'file:', 'ftp:']);
const ICON_CLICK_ACTIONS = new Set(['stash', 'stashCurrent', 'open']);
const URL_DISPLAY_VALUES = new Set(URL_DISPLAY_MODES);
const LANGUAGES = new Set(['auto', 'en', 'zh-CN', 'zh-TW', 'ja', 'de', 'ko']);
const BOOLEAN_SETTINGS = [
  'dedupeOnStash',
  'skipPinnedTabs',
  'groupRestoreNewWindow',
  'singleRestoreBackground'
];

// Invisible/blank characters that can be captured in page titles (zero-width
// marks, bidi controls, Hangul/Braille fillers, variation selectors, etc.).
// Strip them from the edges only so intentional emoji sequences in the middle
// of a title (for example 👩‍💻) are preserved.
const TITLE_EDGE_CHARS =
  '\\s\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F' +
  '\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\u2800\\u3164\\uFE00-\\uFE0F' +
  '\\uFEFF\\uFFA0\\uFFF9-\\uFFFB\\u{E0000}-\\u{E007F}\\u{E0100}-\\u{E01EF}';
const TITLE_EDGE_NOISE = new RegExp(`^[${TITLE_EDGE_CHARS}]+|[${TITLE_EDGE_CHARS}]+$`, 'gu');

function cleanTitleText(value) {
  return value.replace(TITLE_EDGE_NOISE, '').replace(/\s+/g, ' ').trim();
}

/** 16-character URL-safe random id. Uses Web Crypto in both browsers and Node 20+. */
export function uid() {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function isRestorableUrl(url) {
  if (typeof url !== 'string' || url.length > 20000) return false;
  try {
    return RESTORABLE_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

export function hostLabel(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') return '本地文件';
    return parsed.hostname || parsed.protocol.replace(':', '');
  } catch {
    return '';
  }
}

export function cleanGroupTitle(value) {
  if (typeof value !== 'string') return '';
  return cleanTitleText(value).slice(0, MAX_GROUP_TITLE_LENGTH);
}

export function safeTitle(rawTitle, url) {
  let title = typeof rawTitle === 'string' ? cleanTitleText(rawTitle) : '';
  if (!title) title = hostLabel(url) || '未命名标签页';
  return title.slice(0, MAX_TITLE_LENGTH);
}

export function asTimestamp(value, fallback) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function createInitialState(now = Date.now()) {
  return {
    version: SCHEMA_VERSION,
    groups: [],
    trash: [],
    settings: { ...DEFAULT_SETTINGS },
    meta: { createdAt: now, updatedAt: now, settingsRevision: SETTINGS_REVISION }
  };
}

export function sanitizeSettings(base, patch) {
  const next = { ...base };
  if (!patch || typeof patch !== 'object') return next;
  for (const key of BOOLEAN_SETTINGS) {
    if (typeof patch[key] === 'boolean') next[key] = patch[key];
  }
  if (ICON_CLICK_ACTIONS.has(patch.iconClickAction)) next.iconClickAction = patch.iconClickAction;
  if (URL_DISPLAY_VALUES.has(patch.urlDisplay)) next.urlDisplay = patch.urlDisplay;
  if (LANGUAGES.has(patch.language)) next.language = patch.language;
  return next;
}

function takeId(raw, usedIds) {
  let id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : uid();
  if (usedIds.has(id)) id = uid();
  usedIds.add(id);
  return id;
}

function sanitizeTabs(rawTabs, now, usedIds) {
  const tabs = [];
  for (const rawTab of rawTabs) {
    const tab = sanitizeTab(rawTab, now, usedIds);
    if (tab) tabs.push(tab);
  }
  return tabs;
}

function sanitizeTab(raw, now, usedIds) {
  if (!raw || typeof raw !== 'object') return null;
  const url = typeof raw.url === 'string' ? raw.url.trim() : '';
  if (!isRestorableUrl(url)) return null;
  return {
    id: takeId(raw, usedIds),
    url,
    title: safeTitle(raw.title, url),
    createdAt: asTimestamp(raw.createdAt, now),
    pinned: raw.pinned === true
  };
}

function sanitizeGroup(raw, now, usedIds) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tabs)) return null;
  const tabs = sanitizeTabs(raw.tabs, now, usedIds);
  if (tabs.length === 0) return null;
  const createdAt = asTimestamp(raw.createdAt, now);
  return {
    id: takeId(raw, usedIds),
    title: cleanGroupTitle(raw.title),
    createdAt,
    updatedAt: asTimestamp(raw.updatedAt, createdAt),
    collapsed: raw.collapsed === true,
    locked: raw.locked === true,
    tabs
  };
}

function sanitizeTrashEntry(raw, now, usedIds) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tabs)) return null;
  const tabs = sanitizeTabs(raw.tabs, now, usedIds);
  if (tabs.length === 0) return null;
  const kind = raw.kind === 'tab' ? 'tab' : 'group';
  return {
    id: takeId(raw, usedIds),
    kind,
    title: cleanGroupTitle(raw.title),
    createdAt: asTimestamp(raw.createdAt, now),
    deletedAt: asTimestamp(raw.deletedAt, now),
    locked: kind === 'group' && raw.locked === true,
    groupIndex: Number.isInteger(raw.groupIndex) && raw.groupIndex >= 0 ? raw.groupIndex : null,
    sourceGroupId: kind === 'tab' && typeof raw.sourceGroupId === 'string' ? raw.sourceGroupId : null,
    sourceIndex: kind === 'tab' && Number.isInteger(raw.sourceIndex) && raw.sourceIndex >= 0
      ? raw.sourceIndex
      : null,
    tabs
  };
}

/**
 * Fill missing fields and drop anything that cannot safely be restored.
 * Used when loading from storage as well as after reading an external backup.
 */
export function sanitizeState(raw, now = Date.now()) {
  const state = createInitialState(now);
  if (!raw || typeof raw !== 'object') return state;

  state.settings = sanitizeSettings(state.settings, raw.settings);
  let savedSettingsRevision = 1;
  if (raw.meta && typeof raw.meta === 'object') {
    state.meta.createdAt = asTimestamp(raw.meta.createdAt, now);
    state.meta.updatedAt = asTimestamp(raw.meta.updatedAt, now);
    if (Number.isInteger(raw.meta.settingsRevision) && raw.meta.settingsRevision > 0) {
      savedSettingsRevision = raw.meta.settingsRevision;
    }
  }
  // One-time migration of the old default: clicking the toolbar icon used to
  // stash the whole window. Keep explicit 'open'/'stashCurrent' choices and
  // only move the previous default to the new default, the current tab.
  if (savedSettingsRevision < 2 && state.settings.iconClickAction === 'stash') {
    state.settings.iconClickAction = 'stashCurrent';
  }
  // Revision 2 only knew an English default. Move that stored default to
  // automatic browser matching; an explicit Chinese choice stays untouched.
  if (savedSettingsRevision < 3 && state.settings.language === 'en') {
    state.settings.language = 'auto';
  }
  state.meta.settingsRevision = Math.max(savedSettingsRevision, SETTINGS_REVISION);

  const usedIds = new Set();
  if (Array.isArray(raw.groups)) {
    for (const rawGroup of raw.groups) {
      const group = sanitizeGroup(rawGroup, now, usedIds);
      if (group) state.groups.push(group);
    }
  }
  if (Array.isArray(raw.trash)) {
    for (const rawEntry of raw.trash) {
      const entry = sanitizeTrashEntry(rawEntry, now, usedIds);
      if (entry) state.trash.push(entry);
    }
  }
  truncateTrash(state);
  return state;
}

function truncateTrash(state) {
  if (state.trash.length > MAX_TRASH_ENTRIES) {
    state.trash.length = MAX_TRASH_ENTRIES;
  }
}

export function countActiveTabs(state) {
  return state.groups.reduce((sum, group) => sum + group.tabs.length, 0);
}

export function countTrashTabs(state) {
  return state.trash.reduce((sum, entry) => sum + entry.tabs.length, 0);
}

export function collectActiveUrls(state) {
  const urls = new Set();
  for (const group of state.groups) {
    for (const tab of group.tabs) urls.add(tab.url);
  }
  return urls;
}

export function findGroup(state, groupId) {
  return state.groups.find((group) => group.id === groupId) || null;
}

export function findTab(group, tabId) {
  return group ? group.tabs.find((tab) => tab.id === tabId) || null : null;
}

function requireGroup(state, groupId) {
  const group = findGroup(state, groupId);
  if (!group) throw new Error('找不到该分组');
  return group;
}

/**
 * Save browser tabs into a new group at the top of the list.
 * `inputs` is [{url, title, pinned, sourceId}] — sourceId is only passed back so the
 * service worker knows which browser tabs were actually accepted.
 */
export function stashTabs(state, inputs, options = {}) {
  const now = options.now ?? Date.now();
  const settings = state.settings;
  const seen = settings.dedupeOnStash ? collectActiveUrls(state) : null;
  const added = [];
  const sourceIds = [];
  let skippedPinned = 0;
  let skippedDuplicate = 0;
  let skippedUnsupported = 0;

  for (const input of inputs) {
    if (!input || typeof input !== 'object') continue;
    if (settings.skipPinnedTabs && input.pinned === true) {
      skippedPinned += 1;
      continue;
    }
    const url = typeof input.url === 'string' ? input.url.trim() : '';
    if (!isRestorableUrl(url)) {
      skippedUnsupported += 1;
      continue;
    }
    if (seen && seen.has(url)) {
      skippedDuplicate += 1;
      continue;
    }
    if (seen) seen.add(url);
    added.push({
      id: uid(),
      url,
      title: safeTitle(input.title, url),
      createdAt: now,
      pinned: false
    });
    sourceIds.push(Number.isInteger(input.sourceId) ? input.sourceId : null);
  }

  if (added.length === 0) {
    return {
      added: 0,
      groupId: null,
      tabIds: [],
      sourceIds,
      skippedPinned,
      skippedDuplicate,
      skippedUnsupported
    };
  }

  const group = {
    id: uid(),
    title: cleanGroupTitle(options.title),
    createdAt: now,
    updatedAt: now,
    collapsed: false,
    locked: false,
    tabs: added
  };
  state.groups.unshift(group);
  state.meta.updatedAt = now;
  return {
    added: added.length,
    groupId: group.id,
    tabIds: added.map((tab) => tab.id),
    sourceIds,
    skippedPinned,
    skippedDuplicate,
    skippedUnsupported
  };
}

/**
 * What happens to a group's tabs when it is restored:
 * - every restorable tab is opened;
 * - pinned tabs and every tab of a locked group stay in the list;
 * - URLs Chrome cannot open stay visible but are not restored.
 */
export function planGroupRestore(group) {
  const restore = [];
  const keep = [];
  for (const tab of group.tabs) {
    if (!isRestorableUrl(tab.url)) {
      keep.push(tab);
      continue;
    }
    restore.push(tab);
    if (group.locked || tab.pinned) keep.push(tab);
  }
  return { restore, keep };
}

export function planAllRestore(state) {
  const plans = [];
  const urls = [];
  let restored = 0;
  for (const group of state.groups) {
    const { restore, keep } = planGroupRestore(group);
    if (restore.length === 0) continue;
    const plan = {
      groupId: group.id,
      tabIds: restore.map((tab) => tab.id),
      keep
    };
    plans.push(plan);
    restored += restore.length;
    for (const tab of restore) urls.push(tab.url);
  }
  return { plans, urls, restored };
}

/** Remove tabs that were opened, leaving pinned/locked items where required. */
export function applyRestorePlans(state, plans, now = Date.now()) {
  const keepByGroup = new Map(plans.map((plan) => [plan.groupId, new Set(plan.keep.map((tab) => tab.id))]));
  for (const group of state.groups) {
    const keep = keepByGroup.get(group.id);
    if (!keep) continue;
    group.tabs = group.tabs.filter((tab) => keep.has(tab.id));
    group.updatedAt = now;
  }
  state.groups = state.groups.filter((group) => group.tabs.length > 0);
  state.meta.updatedAt = now;
}

/** Returns true when the entry should stay after restoring this single tab. */
export function keepAfterSingleRestore(group, tab) {
  return group.locked || tab.pinned;
}

/** State-only part of restoring one tab. Call after chrome.tabs.create succeeds. */
export function markSingleRestored(state, groupId, tabId, now = Date.now()) {
  const group = findGroup(state, groupId);
  if (!group) return { removed: false, groupRemoved: false };
  const tab = findTab(group, tabId);
  if (!tab) return { removed: false, groupRemoved: false };
  if (keepAfterSingleRestore(group, tab)) return { removed: false, groupRemoved: false };
  group.tabs = group.tabs.filter((item) => item.id !== tabId);
  group.updatedAt = now;
  state.meta.updatedAt = now;
  let groupRemoved = false;
  if (group.tabs.length === 0) {
    state.groups = state.groups.filter((item) => item.id !== groupId);
    groupRemoved = true;
  }
  return { removed: true, groupRemoved };
}

/** Move/reorder a tab. beforeTabId === null means "append to the target group". */
export function moveTab(state, { fromGroupId, tabId, toGroupId, beforeTabId = null }, now = Date.now()) {
  const source = findGroup(state, fromGroupId);
  const target = findGroup(state, toGroupId);
  if (!source || !target) throw new Error('找不到要移动的分组');
  const sourceIndex = source.tabs.findIndex((tab) => tab.id === tabId);
  if (sourceIndex < 0) throw new Error('找不到要移动的标签页');
  const [tab] = source.tabs.splice(sourceIndex, 1);

  if (source !== target && source.tabs.length === 0) {
    state.groups = state.groups.filter((group) => group.id !== source.id);
  }
  let insertAt = target.tabs.length;
  if (beforeTabId) {
    const anchor = target.tabs.findIndex((item) => item.id === beforeTabId);
    if (anchor >= 0) insertAt = anchor;
  }
  target.tabs.splice(insertAt, 0, tab);
  target.updatedAt = now;
  if (source !== target) source.updatedAt = now;
  state.meta.updatedAt = now;
  return { groupId: target.id };
}

/**
 * Drag a tab out of its group into a brand-new (untitled) group. By default
 * the new group is appended at the bottom; `beforeGroupId` inserts it just
 * before that group (used for dropping into a gap between groups). If the
 * source group becomes empty it is removed.
 */
export function moveTabToNewGroup(state, { fromGroupId, tabId, beforeGroupId = null, title = '' }, now = Date.now()) {
  const sourceGroupIndex = state.groups.findIndex((group) => group.id === fromGroupId);
  if (sourceGroupIndex < 0) throw new Error('找不到要移动的分组');
  const source = state.groups[sourceGroupIndex];
  const sourceTabIndex = source.tabs.findIndex((item) => item.id === tabId);
  if (sourceTabIndex < 0) throw new Error('找不到要移动的标签页');
  const [tab] = source.tabs.splice(sourceTabIndex, 1);
  const sourceGroupRemoved = source.tabs.length === 0;
  if (sourceGroupRemoved) {
    state.groups = state.groups.filter((group) => group.id !== source.id);
  } else {
    source.updatedAt = now;
  }
  const group = {
    id: uid(),
    title: cleanGroupTitle(title),
    createdAt: now,
    updatedAt: now,
    collapsed: false,
    locked: false,
    tabs: [tab]
  };
  let insertAt = state.groups.length;
  if (beforeGroupId) {
    const anchorIndex = state.groups.findIndex((item) => item.id === beforeGroupId);
    if (anchorIndex >= 0) insertAt = anchorIndex;
    else if (beforeGroupId === fromGroupId && sourceGroupRemoved) {
      insertAt = Math.min(sourceGroupIndex, state.groups.length);
    }
  }
  state.groups.splice(insertAt, 0, group);
  state.meta.updatedAt = now;
  return { groupId: group.id, tabId: tab.id, sourceGroupRemoved };
}

export function renameGroup(state, groupId, title, now = Date.now()) {
  const group = requireGroup(state, groupId);
  group.title = cleanGroupTitle(title);
  group.updatedAt = now;
  state.meta.updatedAt = now;
  return { title: group.title };
}

export function editTab(state, { groupId, tabId, title, url } = {}, now = Date.now()) {
  const group = findGroup(state, groupId);
  const tab = findTab(group, tabId);
  if (!group || !tab) throw new Error('找不到要编辑的标签页');
  const nextUrl = typeof url === 'string' ? url.trim() : '';
  if (!isRestorableUrl(nextUrl)) {
    throw new Error('请输入有效的网址（支持 http://、https://、file://、ftp://）');
  }
  tab.url = nextUrl;
  tab.title = safeTitle(typeof title === 'string' ? title : '', nextUrl);
  group.updatedAt = now;
  state.meta.updatedAt = now;
  return { tab: { ...tab } };
}

export function toggleCollapse(state, groupId, now = Date.now()) {
  const group = requireGroup(state, groupId);
  group.collapsed = !group.collapsed;
  group.updatedAt = now;
  return { collapsed: group.collapsed };
}

export function toggleLock(state, groupId, now = Date.now()) {
  const group = requireGroup(state, groupId);
  group.locked = !group.locked;
  group.updatedAt = now;
  return { locked: group.locked };
}

export function togglePinTab(state, groupId, tabId, now = Date.now()) {
  const group = findGroup(state, groupId);
  const tab = findTab(group, tabId);
  if (!group || !tab) throw new Error('找不到该标签页');
  tab.pinned = !tab.pinned;
  group.updatedAt = now;
  return { pinned: tab.pinned };
}

function pushTrash(state, entry) {
  state.trash.unshift(entry);
  truncateTrash(state);
}

export function deleteGroup(state, groupId, now = Date.now()) {
  const index = state.groups.findIndex((group) => group.id === groupId);
  if (index < 0) throw new Error('找不到该分组');
  const [group] = state.groups.splice(index, 1);
  const entry = {
    id: uid(),
    kind: 'group',
    title: group.title,
    createdAt: group.createdAt,
    deletedAt: now,
    locked: group.locked,
    groupIndex: index,
    tabs: group.tabs
  };
  pushTrash(state, entry);
  state.meta.updatedAt = now;
  return { entry };
}

export function deleteTab(state, groupId, tabId, now = Date.now()) {
  const group = findGroup(state, groupId);
  if (!group) throw new Error('找不到该标签页');
  const tabIndex = group.tabs.findIndex((item) => item.id === tabId);
  if (tabIndex < 0) throw new Error('找不到该标签页');
  const groupIndex = state.groups.findIndex((item) => item.id === groupId);
  const [tab] = group.tabs.splice(tabIndex, 1);
  let groupRemoved = false;
  if (group.tabs.length === 0) {
    state.groups.splice(groupIndex, 1);
    groupRemoved = true;
  } else {
    group.updatedAt = now;
  }
  const entry = {
    id: uid(),
    kind: 'tab',
    title: group.title,
    createdAt: tab.createdAt,
    deletedAt: now,
    locked: false,
    groupIndex,
    sourceGroupId: groupId,
    sourceIndex: tabIndex,
    tabs: [tab]
  };
  pushTrash(state, entry);
  state.meta.updatedAt = now;
  return { entry, groupRemoved };
}

export function restoreTrashEntry(state, trashId, now = Date.now()) {
  const entry = state.trash.find((item) => item.id === trashId);
  if (!entry) throw new Error('找不到回收站条目');
  state.trash = state.trash.filter((item) => item.id !== trashId);
  // Undoing a removed single tab puts it back where it was when the original
  // group still exists. Otherwise it becomes a group of its own.
  if (entry.kind === 'tab' && entry.sourceGroupId) {
    const originalGroup = findGroup(state, entry.sourceGroupId);
    if (originalGroup) {
      const restoredTab = { ...entry.tabs[0] };
      const insertAt = Number.isInteger(entry.sourceIndex)
        ? Math.max(0, Math.min(entry.sourceIndex, originalGroup.tabs.length))
        : 0;
      originalGroup.tabs.splice(insertAt, 0, restoredTab);
      originalGroup.updatedAt = now;
      state.meta.updatedAt = now;
      return { group: originalGroup, mergedIntoExisting: true };
    }
  }
  const group = {
    id: uid(),
    title: entry.title,
    createdAt: entry.kind === 'tab' ? entry.tabs[0].createdAt : entry.createdAt,
    updatedAt: now,
    collapsed: false,
    locked: entry.kind === 'group' && entry.locked,
    tabs: entry.tabs.map((tab) => ({ ...tab }))
  };
  // Undoing a deletion restores the item group at its remembered position.
  // Older trash entries without a recorded index still fall back to the top.
  const originalIndex = Number.isInteger(entry.groupIndex) ? entry.groupIndex : 0;
  const insertAt = Math.max(0, Math.min(originalIndex, state.groups.length));
  state.groups.splice(insertAt, 0, group);
  state.meta.updatedAt = now;
  return { group };
}

export function removeTrashEntry(state, trashId) {
  const before = state.trash.length;
  state.trash = state.trash.filter((item) => item.id !== trashId);
  if (state.trash.length === before) throw new Error('找不到回收站条目');
  return { removed: true };
}

export function emptyTrash(state, now = Date.now()) {
  const removedEntries = state.trash.length;
  const removedTabs = countTrashTabs(state);
  state.trash = [];
  state.meta.updatedAt = now;
  return { removedEntries, removedTabs };
}

export function buildBackup(state, now = Date.now()) {
  return {
    format: 'gogotab-backup',
    version: SCHEMA_VERSION,
    exportedAt: new Date(now).toISOString(),
    groups: state.groups,
    trash: state.trash
  };
}

export function trashEntryLabel(entry) {
  if (entry.kind === 'tab') {
    return entry.tabs[0]?.title || '已删除的标签页';
  }
  return entry.title || '未命名分组';
}
