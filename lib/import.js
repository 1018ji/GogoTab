// Backup readers for GogoTab and OneTab data. Pure functions, no chrome.* dependency.
//
// Supported inputs:
//   1. GogoTab backup JSON: {format:"gogotab-backup", version:1, groups:[...], trash:[...]}
//   2. OneTab local-storage backup JSON (the shape found in the LevelDB log):
//      {v:1, date, attrs, items:[{type:"tab"|"group", ...}]}
//   3. JSON containing a top-level `groups` array with `tabs` children.
//   4. Plain text containing one or more http(s)/file/ftp URLs (OneTab "Export URLs" style).

import {
  MAX_TRASH_ENTRIES,
  asTimestamp,
  cleanGroupTitle,
  collectActiveUrls,
  countActiveTabs,
  countTrashTabs,
  isRestorableUrl,
  safeTitle,
  sanitizeState,
  uid
} from './model.js';

const BACKUP_FORMAT_LABELS = new Map([
  ['gogotab-backup', 'GogoTab 备份'],
  ['tabvault-backup', 'GogoTab 备份（旧格式）']
]);
const URL_TRAILING_PUNCTUATION = new Set(['.', ',', ';', ':', '!', '?']);
const CLOSING_BRACKETS = { ')': '(', ']': '[', '}': '{' };

function summarize(groups, trash, skippedUnsupported = 0) {
  return {
    groupCount: groups.length,
    tabCount: groups.reduce((count, group) => count + group.tabs.length, 0),
    trashEntryCount: trash.length,
    trashTabCount: trash.reduce((count, entry) => count + entry.tabs.length, 0),
    skippedUnsupported
  };
}

function rawTabCountOf(obj) {
  let count = 0;
  for (const collection of [obj.groups, obj.trash]) {
    if (!Array.isArray(collection)) continue;
    for (const entry of collection) {
      if (!entry || typeof entry !== 'object' || !Array.isArray(entry.tabs)) continue;
      count += entry.tabs.filter((tab) => tab && typeof tab === 'object').length;
    }
  }
  return count;
}

function parseGroupsJson(obj, now, sourceLabel) {
  if (!Array.isArray(obj.groups)) throw new Error('备份文件缺少 groups 数组');
  const state = sanitizeState({ groups: obj.groups, trash: obj.trash }, now);
  const acceptedTabs = countActiveTabs(state) + countTrashTabs(state);
  return {
    kind: BACKUP_FORMAT_LABELS.has(obj.format) ? 'gogotab-backup' : 'groups-json',
    sourceLabel,
    groups: state.groups,
    trash: state.trash,
    summary: summarize(state.groups, state.trash, Math.max(0, rawTabCountOf(obj) - acceptedTabs))
  };
}

function oneTabTabToTab(item, now) {
  const url = typeof item.url === 'string' ? item.url.trim() : '';
  if (!isRestorableUrl(url)) return null;
  return {
    id: uid(),
    url,
    title: safeTitle(item.title, url),
    createdAt: asTimestamp(item.createDate ?? item.modifyDate, now),
    pinned: item.pinned === true || item.isPinned === true
  };
}

/**
 * Convert OneTab's own on-disk local backup (chrome.storage.local dump) into groups.
 * Active groups are taken from the `root` folder; tabs that only exist in `trash`
 * become one "OneTab 回收站" trash entry so nothing is silently thrown away.
 */
export function parseOneTabLocalBackup(obj, now = Date.now()) {
  if (!obj || !Array.isArray(obj.items)) {
    throw new Error('这不是有效的旧版本地备份（缺少 items 数组）');
  }
  const byId = new Map();
  for (const item of obj.items) {
    if (item && typeof item === 'object' && typeof item.id === 'string') byId.set(item.id, item);
  }
  const root = byId.get('root');
  if (!root || !Array.isArray(root.childIds)) {
    throw new Error('这不是有效的旧版本地备份（缺少 root 节点）');
  }

  const activeTabIds = new Set();
  const visitedGroups = new Set();
  const groups = [];
  let skippedUnsupported = 0;

  const buildGroup = (rawGroup, tabIds, fallbackTitle = '') => {
    if (rawGroup && visitedGroups.has(rawGroup.id)) return;
    if (rawGroup) visitedGroups.add(rawGroup.id);
    const tabs = [];
    for (const tabId of Array.isArray(tabIds) ? tabIds : []) {
      if (activeTabIds.has(tabId)) continue;
      const item = byId.get(tabId);
      if (!item || item.type !== 'tab') continue;
      const tab = oneTabTabToTab(item, now);
      if (!tab) {
        skippedUnsupported += 1;
        continue;
      }
      tabs.push(tab);
      activeTabIds.add(tabId);
    }
    if (tabs.length === 0) return;

    const pinnedCount = Number.isInteger(rawGroup?.pinnedCount)
      ? Math.max(0, Math.min(tabs.length, rawGroup.pinnedCount))
      : 0;
    for (let i = 0; i < pinnedCount; i += 1) tabs[i].pinned = true;

    const createdAt = asTimestamp(rawGroup?.createDate, now);
    groups.push({
      id: uid(),
      title: cleanGroupTitle(rawGroup?.label ?? rawGroup?.title ?? fallbackTitle),
      createdAt,
      updatedAt: asTimestamp(rawGroup?.modifyDate, createdAt),
      collapsed: rawGroup?.folded === true,
      locked: rawGroup?.locked === true || rawGroup?.lock === true,
      tabs
    });
  };

  // OneTab normally lists active groups under `root`; keep their exact order.
  for (const childId of root.childIds) {
    const item = byId.get(childId);
    if (!item) continue;
    if (item.type === 'group' && item.groupType !== 'folder') {
      buildGroup(item, item.childIds);
    } else if (item.type === 'tab') {
      buildGroup(null, [childId]);
    } else if (item.type === 'group' && item.groupType === 'folder') {
      for (const nestedId of Array.isArray(item.childIds) ? item.childIds : []) {
        const nested = byId.get(nestedId);
        if (nested?.type === 'group' && nested.groupType !== 'folder') {
          buildGroup(nested, nested.childIds);
        }
      }
    }
  }

  // Recover any top-level tabs not referenced by root.childIds.
  for (const item of obj.items) {
    if (item?.type === 'tab' && !activeTabIds.has(item.id)) {
      const parents = Array.isArray(item.parentIds) ? item.parentIds : [];
      const inTrash = parents.includes('trash');
      const belongsToGroup = parents.some((id) => byId.get(id)?.type === 'group');
      if (!inTrash && !belongsToGroup) buildGroup(null, [item.id]);
    }
  }

  const trashTabs = [];
  const trash = byId.get('trash');
  const seenTrashTabs = new Set();
  if (trash && Array.isArray(trash.childIds)) {
    for (const tabId of trash.childIds) {
      if (activeTabIds.has(tabId) || seenTrashTabs.has(tabId)) continue;
      seenTrashTabs.add(tabId);
      const item = byId.get(tabId);
      if (!item || item.type !== 'tab') continue;
      const tab = oneTabTabToTab(item, now);
      if (!tab) {
        skippedUnsupported += 1;
        continue;
      }
      trashTabs.push(tab);
    }
  }

  const trashEntries = [];
  if (trashTabs.length > 0) {
    trashEntries.push({
      id: uid(),
      kind: 'group',
      title: '旧版备份回收站',
      createdAt: Math.min(...trashTabs.map((tab) => tab.createdAt)),
      deletedAt: now,
      locked: false,
      tabs: trashTabs
    });
  }
  if (groups.length === 0 && trashEntries.length === 0) {
    throw new Error('备份里没有可导入的网页标签页');
  }

  return {
    kind: 'onetab-local-backup',
    sourceLabel: '旧版本地备份',
    groups,
    trash: trashEntries,
    summary: summarize(groups, trashEntries, skippedUnsupported)
  };
}

function parseUrlText(text, now) {
  const urls = [];
  const pattern = /(?:https?|ftp):\/\/[^\s<>"']+|file:\/\/\/[^\s<>"']+/gi;
  const trimPunctuation = (raw) => {
    let url = raw;
    while (url.length > 0) {
      const last = url[url.length - 1];
      if (URL_TRAILING_PUNCTUATION.has(last)) {
        url = url.slice(0, -1);
        continue;
      }
      if (CLOSING_BRACKETS[last]) {
        const open = CLOSING_BRACKETS[last];
        const opens = url.split(open).length - 1;
        const closes = url.split(last).length - 1;
        // Keep balanced parens that are part of the URL (e.g. Wikipedia).
        if (closes > opens) {
          url = url.slice(0, -1);
          continue;
        }
      }
      break;
    }
    return url;
  };
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const url = trimPunctuation(match[0]);
    if (isRestorableUrl(url)) urls.push(url);
  }
  if (urls.length === 0) throw new Error('没有在文本中找到可导入的网址');
  const seen = new Set();
  const tabs = [];
  for (const url of urls) {
    if (seen.has(url)) continue;
    seen.add(url);
    tabs.push({
      id: uid(),
      url,
      title: safeTitle('', url),
      createdAt: now,
      pinned: false
    });
  }
  const group = {
    id: uid(),
    title: '导入的链接',
    createdAt: now,
    updatedAt: now,
    collapsed: false,
    locked: false,
    tabs
  };
  return {
    kind: 'url-text',
    sourceLabel: '网址文本',
    groups: [group],
    trash: [],
    summary: summarize([group], [], 0)
  };
}

/**
 * Detect and parse any supported backup. Throws Error with a Chinese, user-facing
 * message when the input cannot be understood.
 */
export function parseBackupText(text, now = Date.now()) {
  if (typeof text !== 'string' || text.trim() === '') throw new Error('文件内容为空');
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  let obj = null;
  let jsonError = null;
  try {
    obj = JSON.parse(trimmed);
  } catch (error) {
    jsonError = error;
  }

  if (obj !== null) {
    if (typeof obj !== 'object') throw new Error('无法识别的备份格式');
    if (Array.isArray(obj.items)) return parseOneTabLocalBackup(obj, now);
    if (Array.isArray(obj.groups)) {
      return parseGroupsJson(obj, now, BACKUP_FORMAT_LABELS.get(obj.format) || '分组 JSON');
    }
    throw new Error('无法识别的 JSON 备份格式（需要 GogoTab 备份或旧版本地备份）');
  }

  // A broken JSON object should not be mistaken for a URL list.
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const detail = jsonError?.message || '格式错误';
    const parseError = new Error(`JSON 解析失败：${detail}`);
    parseError.i18nKey = 'errJsonParse';
    parseError.i18nVars = { detail };
    throw parseError;
  }
  return parseUrlText(trimmed, now);
}

/**
 * Merge normalized imported groups into the current state. Tabs whose URL already
 * exists in the active list are skipped when `dedupe` is true. Returns counts.
 */
export function mergeImportedGroups(state, imported, { dedupe = true, now = Date.now(), trash = true } = {}) {
  const existingUrls = dedupe ? collectActiveUrls(state) : new Set();
  let addedGroups = 0;
  let addedTabs = 0;
  let skippedDuplicates = 0;

  for (const rawGroup of imported.groups) {
    const tabs = [];
    for (const tab of rawGroup.tabs) {
      if (dedupe && existingUrls.has(tab.url)) {
        skippedDuplicates += 1;
        continue;
      }
      if (dedupe) existingUrls.add(tab.url);
      tabs.push({ ...tab });
    }
    if (tabs.length === 0) continue;
    state.groups.push({
      ...rawGroup,
      id: uid(),
      tabs,
      updatedAt: now
    });
    addedGroups += 1;
    addedTabs += tabs.length;
  }

  let addedTrashEntries = 0;
  if (trash && Array.isArray(imported.trash)) {
    const signatures = new Set(state.trash.map(trashSignature));
    for (const entry of imported.trash) {
      if (entry.tabs.length === 0) continue;
      const signature = trashSignature(entry);
      if (signatures.has(signature)) continue;
      signatures.add(signature);
      state.trash.push({ ...entry, id: uid(), tabs: entry.tabs.map((tab) => ({ ...tab })) });
      addedTrashEntries += 1;
    }
  }
  if (state.trash.length > MAX_TRASH_ENTRIES) state.trash.length = MAX_TRASH_ENTRIES;
  state.meta.updatedAt = now;
  return { addedGroups, addedTabs, skippedDuplicates, addedTrashEntries };
}

function trashSignature(entry) {
  return `${entry.kind}|${entry.title}|${entry.tabs.map((tab) => tab.url).join('\u0001')}`;
}

export function replaceWithImportedGroups(state, imported, now = Date.now()) {
  state.groups = imported.groups.map((group) => ({
    ...group,
    id: uid(),
    tabs: group.tabs.map((tab) => ({ ...tab, id: uid() }))
  }));
  state.trash = (imported.trash || []).map((entry) => ({
    ...entry,
    id: uid(),
    tabs: entry.tabs.map((tab) => ({ ...tab }))
  }));
  if (state.trash.length > MAX_TRASH_ENTRIES) state.trash.length = MAX_TRASH_ENTRIES;
  state.meta.updatedAt = now;
  return {
    addedGroups: state.groups.length,
    addedTabs: state.groups.reduce((n, group) => n + group.tabs.length, 0),
    addedTrashEntries: state.trash.length
  };
}
