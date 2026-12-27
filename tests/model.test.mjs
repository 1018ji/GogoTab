import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SETTINGS,
  LEGACY_STORAGE_KEYS,
  SETTINGS_REVISION,
  STORAGE_KEY,
  URL_DISPLAY_MODES,
  applyRestorePlans,
  buildBackup,
  countActiveTabs,
  countTrashTabs,
  createInitialState,
  deleteGroup,
  deleteTab,
  editTab,
  emptyTrash,
  findGroup,
  isRestorableUrl,
  keepAfterSingleRestore,
  markSingleRestored,
  moveTab,
  moveTabToNewGroup,
  planAllRestore,
  planGroupRestore,
  removeTrashEntry,
  renameGroup,
  restoreTrashEntry,
  sanitizeState,
  cleanGroupTitle,
  safeTitle,
  stashTabs,
  toggleCollapse,
  toggleLock,
  togglePinTab,
  trashEntryLabel
} from '../lib/model.js';

const NOW = 1_700_000_000_000;

function tab(id, url, extra = {}) {
  return {
    id,
    url,
    title: `Title ${id}`,
    createdAt: NOW,
    pinned: false,
    ...extra
  };
}

function group(id, tabs, extra = {}) {
  return {
    id,
    title: '',
    createdAt: NOW,
    updatedAt: NOW,
    collapsed: false,
    locked: false,
    tabs,
    ...extra
  };
}

function stateOf(groups, extra = {}) {
  return sanitizeState({ groups, trash: [], ...extra }, NOW);
}

test('createInitialState has empty lists and default settings', () => {
  const state = createInitialState(NOW);
  assert.deepEqual(state.settings, DEFAULT_SETTINGS);
  assert.equal(state.settings.iconClickAction, 'stashCurrent');
  assert.equal(state.settings.urlDisplay, 'full');
  assert.equal(state.settings.language, 'auto');
  assert.deepEqual(state.groups, []);
  assert.deepEqual(state.trash, []);
  assert.equal(state.meta.createdAt, NOW);
  assert.equal(state.meta.settingsRevision, SETTINGS_REVISION);
});

test('storage uses the GogoTab key while keeping the old TabVault key for migration', () => {
  assert.equal(STORAGE_KEY, 'gogotab_state_v1');
  assert.deepEqual([...LEGACY_STORAGE_KEYS], ['tabvault_state_v1']);
});

test('isRestorableUrl accepts web/file URLs and rejects unsafe schemes', () => {
  for (const url of ['https://example.com', 'http://example.com/a?b=1', 'file:///tmp/a.txt', 'ftp://example.com/a']) {
    assert.equal(isRestorableUrl(url), true, url);
  }
  for (const url of ['javascript:alert(1)', 'data:text/html,hi', 'chrome://settings', 'chrome-extension://abc/x', 'about:blank', 'not a url', '', null]) {
    assert.equal(isRestorableUrl(url), false, String(url));
  }
});

test('stashTabs adds new group at top and skips pinned, duplicate and unsupported tabs', () => {
  const state = createInitialState(NOW);
  state.settings.skipPinnedTabs = true;
  const result = stashTabs(state, [
    { url: 'https://a.example/', title: 'A', sourceId: 11 },
    { url: 'https://pinned.example/', title: 'Pinned', pinned: true, sourceId: 12 },
    { url: 'https://a.example/', title: 'A duplicate', sourceId: 13 },
    { url: 'chrome://settings', title: 'Chrome', sourceId: 14 },
    { url: 'https://b.example/', title: '', sourceId: 15 }
  ], { now: NOW + 5 });

  assert.equal(result.added, 2);
  assert.deepEqual(result.sourceIds, [11, 15]);
  assert.equal(result.skippedPinned, 1);
  assert.equal(result.skippedDuplicate, 1);
  assert.equal(result.skippedUnsupported, 1);
  assert.equal(state.groups.length, 1);
  assert.equal(state.groups[0].id, result.groupId);
  assert.equal(state.groups[0].tabs.length, 2);
  assert.equal(state.groups[0].title, '');
  assert.equal(state.groups[0].tabs[1].title, 'b.example');
  assert.equal(state.groups[0].createdAt, NOW + 5);
});

test('stashTabs checks existing URLs across every active group (not the trash)', () => {
  const state = stateOf([
    group('g1', [tab('t1', 'https://existing.example/')])
  ], {
    trash: [{
      id: 'tr1', kind: 'group', title: '', createdAt: NOW, deletedAt: NOW, locked: false,
      tabs: [tab('tt', 'https://trashed-only.example/')]
    }]
  });
  const result = stashTabs(state, [
    { url: 'https://existing.example/', title: 'Existing', sourceId: 1 },
    { url: 'https://trashed-only.example/', title: 'Trashed only', sourceId: 2 }
  ], { now: NOW });
  assert.equal(result.added, 1);
  assert.equal(result.skippedDuplicate, 1);
  assert.equal(state.groups[0].tabs[0].url, 'https://trashed-only.example/');
});

test('stash settings can allow pinned tabs and duplicate URLs', () => {
  const state = stateOf([group('g1', [tab('t1', 'https://a.example/')])]);
  state.settings.skipPinnedTabs = false;
  state.settings.dedupeOnStash = false;
  const result = stashTabs(state, [
    { url: 'https://a.example/', title: 'A', sourceId: 1 },
    { url: 'https://b.example/', title: 'B', pinned: true, sourceId: 2 },
    { url: 'https://b.example/', title: 'B again', sourceId: 3 }
  ], { now: NOW });
  assert.equal(result.added, 3);
  assert.equal(result.skippedPinned, 0);
  assert.equal(result.skippedDuplicate, 0);
  assert.equal(state.groups.length, 2);
  assert.equal(state.groups[0].tabs.length, 3);
});

test('stashTabs with nothing eligible does not create a group', () => {
  const state = createInitialState(NOW);
  state.settings.skipPinnedTabs = true;
  const result = stashTabs(state, [
    { url: 'https://a.example/', title: 'P', pinned: true },
    { url: 'javascript:alert(1)', title: 'X' }
  ], { now: NOW });
  assert.equal(result.added, 0);
  assert.equal(result.groupId, null);
  assert.equal(state.groups.length, 0);
});

test('planGroupRestore keeps pinned and unsupported tabs, and keeps everything in a locked group', () => {
  const state = stateOf([group('g1', [
    tab('normal', 'https://normal.example/'),
    tab('pinned', 'https://pinned.example/', { pinned: true })
  ])]);
  // sanitizeState drops non-restorable URLs, so add one by hand to exercise the
  // defensive branch for already-persisted legacy data.
  state.groups[0].tabs.push(tab('bad', 'javascript:alert(1)'));
  const normal = planGroupRestore(state.groups[0]);
  assert.deepEqual(normal.restore.map((item) => item.id), ['normal', 'pinned']);
  assert.deepEqual(normal.keep.map((item) => item.id), ['pinned', 'bad']);

  state.groups[0].locked = true;
  const locked = planGroupRestore(state.groups[0]);
  assert.deepEqual(locked.restore.map((item) => item.id), ['normal', 'pinned']);
  assert.deepEqual(locked.keep.map((item) => item.id), ['normal', 'pinned', 'bad']);
});

test('planAllRestore and applyRestorePlans leave pinned/locked/unsupported entries in place', () => {
  const state = stateOf([
    group('g1', [
      tab('a', 'https://a.example/'),
      tab('b', 'https://b.example/', { pinned: true })
    ]),
    group('g2', [
      tab('c', 'https://c.example/'),
      tab('d', 'https://d.example/')
    ], { locked: true })
  ]);
  state.groups.push(group('g3', [tab('x', 'chrome://settings')]));
  const plan = planAllRestore(state);
  assert.equal(plan.restored, 4);
  assert.deepEqual(plan.urls, [
    'https://a.example/', 'https://b.example/', 'https://c.example/', 'https://d.example/'
  ]);
  applyRestorePlans(state, plan.plans, NOW + 50);
  assert.deepEqual(state.groups.map((item) => item.id), ['g1', 'g2', 'g3']);
  assert.deepEqual(state.groups[0].tabs.map((item) => item.id), ['b']);
  assert.deepEqual(state.groups[1].tabs.map((item) => item.id), ['c', 'd']);
  assert.deepEqual(state.groups[2].tabs.map((item) => item.id), ['x']);
  assert.equal(countActiveTabs(state), 4);
});

test('applyRestorePlans removes a group once its last unpinned entry is restored', () => {
  const state = stateOf([group('g1', [tab('a', 'https://a.example/')])]);
  const plan = planAllRestore(state);
  applyRestorePlans(state, plan.plans, NOW + 1);
  assert.equal(state.groups.length, 0);
});

test('single restore removes a normal tab, keeps pinned/locked tabs, and drops an empty group', () => {
  const state = stateOf([
    group('g1', [
      tab('a', 'https://a.example/'),
      tab('p', 'https://p.example/', { pinned: true })
    ])
  ]);
  const g = findGroup(state, 'g1');
  assert.equal(keepAfterSingleRestore(g, g.tabs[0]), false);
  assert.equal(keepAfterSingleRestore(g, g.tabs[1]), true);

  let result = markSingleRestored(state, 'g1', 'a', NOW + 1);
  assert.deepEqual(result, { removed: true, groupRemoved: false });
  assert.deepEqual(g.tabs.map((item) => item.id), ['p']);

  result = markSingleRestored(state, 'g1', 'p', NOW + 2);
  assert.deepEqual(result, { removed: false, groupRemoved: false });
  assert.equal(state.groups.length, 1);

  g.locked = true;
  result = markSingleRestored(state, 'g1', 'p', NOW + 3);
  assert.equal(result.removed, false);

  state.groups[0].tabs = [tab('last', 'https://last.example/')];
  state.groups[0].locked = false;
  result = markSingleRestored(state, 'g1', 'last', NOW + 4);
  assert.deepEqual(result, { removed: true, groupRemoved: true });
  assert.equal(state.groups.length, 0);
});

test('moveTab moves across groups, preserves order, and deletes an emptied source group', () => {
  const state = stateOf([
    group('g1', [tab('a', 'https://a.example/'), tab('b', 'https://b.example/')]),
    group('g2', [tab('c', 'https://c.example/'), tab('d', 'https://d.example/')])
  ]);
  moveTab(state, { fromGroupId: 'g1', tabId: 'a', toGroupId: 'g2', beforeTabId: 'c' }, NOW + 1);
  assert.deepEqual(findGroup(state, 'g1').tabs.map((item) => item.id), ['b']);
  assert.deepEqual(findGroup(state, 'g2').tabs.map((item) => item.id), ['a', 'c', 'd']);

  moveTab(state, { fromGroupId: 'g1', tabId: 'b', toGroupId: 'g2', beforeTabId: null }, NOW + 2);
  assert.equal(findGroup(state, 'g1'), null);
  assert.deepEqual(findGroup(state, 'g2').tabs.map((item) => item.id), ['a', 'c', 'd', 'b']);

  moveTab(state, { fromGroupId: 'g2', tabId: 'b', toGroupId: 'g2', beforeTabId: 'a' }, NOW + 3);
  assert.deepEqual(findGroup(state, 'g2').tabs.map((item) => item.id), ['b', 'a', 'c', 'd']);

  moveTab(state, { fromGroupId: 'g2', tabId: 'c', toGroupId: 'g2', beforeTabId: 'd' }, NOW + 4);
  assert.deepEqual(findGroup(state, 'g2').tabs.map((item) => item.id), ['b', 'a', 'c', 'd']);
});

test('moveTab rejects missing groups or tabs', () => {
  const state = stateOf([group('g1', [tab('a', 'https://a.example/')])]);
  assert.throws(() => moveTab(state, { fromGroupId: 'nope', tabId: 'a', toGroupId: 'g1' }), /找不到/);
  assert.throws(() => moveTab(state, { fromGroupId: 'g1', tabId: 'nope', toGroupId: 'g1' }), /找不到/);
  assert.throws(() => moveTab(state, { fromGroupId: 'g1', tabId: 'a', toGroupId: 'nope' }), /找不到/);
});

test('moveTabToNewGroup appends an untitled group, keeps the source, and removes an emptied source', () => {
  const state = stateOf([
    group('g1', [tab('a', 'https://a.example/'), tab('b', 'https://b.example/')], { title: '原分组' }),
    group('g2', [tab('c', 'https://c.example/')])
  ]);
  const first = moveTabToNewGroup(state, { fromGroupId: 'g1', tabId: 'a' }, NOW + 1);
  assert.equal(first.sourceGroupRemoved, false);
  assert.equal(first.tabId, 'a');
  assert.deepEqual(findGroup(state, 'g1').tabs.map((item) => item.id), ['b']);
  assert.equal(state.groups.length, 3);
  assert.equal(state.groups.at(-1).id, first.groupId);
  assert.equal(state.groups.at(-1).title, '');
  assert.deepEqual(state.groups.at(-1).tabs.map((item) => item.id), ['a']);
  assert.equal(state.groups.at(-1).createdAt, NOW + 1);
  assert.equal(state.groups.at(-1).locked, false);
  assert.equal(state.meta.updatedAt, NOW + 1);

  const second = moveTabToNewGroup(state, { fromGroupId: 'g2', tabId: 'c' }, NOW + 2);
  assert.equal(second.sourceGroupRemoved, true);
  assert.equal(findGroup(state, 'g2'), null);
  assert.equal(state.groups.length, 3);
  assert.deepEqual(state.groups.at(-1).tabs.map((item) => item.id), ['c']);
  assert.throws(() => moveTabToNewGroup(state, { fromGroupId: 'nope', tabId: 'a' }), /找不到/);
  assert.throws(() => moveTabToNewGroup(state, { fromGroupId: 'g1', tabId: 'nope' }), /找不到/);
});

test('moveTabToNewGroup can insert into a gap before another group', () => {
  let state = stateOf([
    group('g1', [tab('a', 'https://a.example/'), tab('b', 'https://b.example/')]),
    group('g2', [tab('c', 'https://c.example/')]),
    group('g3', [tab('d', 'https://d.example/')])
  ]);
  const inserted = moveTabToNewGroup(state, { fromGroupId: 'g1', tabId: 'a', beforeGroupId: 'g2' }, NOW + 1);
  assert.deepEqual(state.groups.map((g) => g.id), ['g1', inserted.groupId, 'g2', 'g3']);
  assert.deepEqual(state.groups[1].tabs.map((t) => t.id), ['a']);

  // Emptying the first group and dropping before the next group keeps the gap position.
  state = stateOf([
    group('g1', [tab('a', 'https://a.example/')]),
    group('g2', [tab('b', 'https://b.example/')]),
    group('g3', [tab('c', 'https://c.example/')])
  ]);
  const first = moveTabToNewGroup(state, { fromGroupId: 'g1', tabId: 'a', beforeGroupId: 'g2' }, NOW + 2);
  assert.deepEqual(state.groups.map((g) => g.id), [first.groupId, 'g2', 'g3']);

  // Dropping before the group that was emptied keeps the emptied group's old slot.
  state = stateOf([
    group('g1', [tab('a', 'https://a.example/')]),
    group('g2', [tab('b', 'https://b.example/')]),
    group('g3', [tab('c', 'https://c.example/')])
  ]);
  const second = moveTabToNewGroup(state, { fromGroupId: 'g2', tabId: 'b', beforeGroupId: 'g2' }, NOW + 3);
  assert.deepEqual(state.groups.map((g) => g.id), ['g1', second.groupId, 'g3']);

  // A stale anchor falls back to appending at the bottom.
  state = stateOf([group('g1', [tab('a', 'https://a.example/'), tab('b', 'https://b.example/')])]);
  const stale = moveTabToNewGroup(state, { fromGroupId: 'g1', tabId: 'a', beforeGroupId: 'gone' }, NOW + 4);
  assert.deepEqual(state.groups.map((g) => g.id), ['g1', stale.groupId]);
});

test('rename, collapse, lock and pin toggles update the model', () => {
  const state = stateOf([group('g1', [tab('a', 'https://a.example/')])]);
  assert.equal(renameGroup(state, 'g1', '  Work   stuff  ', NOW + 1).title, 'Work stuff');
  assert.equal(toggleCollapse(state, 'g1', NOW + 2).collapsed, true);
  assert.equal(toggleCollapse(state, 'g1', NOW + 3).collapsed, false);
  assert.equal(toggleLock(state, 'g1', NOW + 4).locked, true);
  assert.equal(togglePinTab(state, 'g1', 'a', NOW + 5).pinned, true);
  assert.throws(() => renameGroup(state, 'missing', 'x'));
  assert.throws(() => toggleLock(state, 'missing'));
  assert.throws(() => togglePinTab(state, 'g1', 'missing'));
});

test('editTab updates title and URL while keeping pin, lock and identity', () => {
  const state = stateOf([
    group('g1', [tab('a', 'https://old.example/', { pinned: true })], { title: '资料', locked: true })
  ]);
  const result = editTab(state, {
    groupId: 'g1',
    tabId: 'a',
    title: '  新  标题\u3164 ',
    url: '  https://example.com/path?q=1#top  '
  }, NOW + 10);
  assert.equal(result.tab.id, 'a');
  assert.equal(result.tab.title, '新 标题');
  assert.equal(result.tab.url, 'https://example.com/path?q=1#top');
  assert.equal(result.tab.pinned, true);
  assert.equal(state.groups[0].locked, true);
  assert.equal(state.groups[0].updatedAt, NOW + 10);
  assert.equal(state.meta.updatedAt, NOW + 10);

  // An empty title falls back to the new URL's host.
  const fallback = editTab(state, {
    groupId: 'g1',
    tabId: 'a',
    title: '  ',
    url: 'https://docs.example.org/page'
  }, NOW + 11);
  assert.equal(fallback.tab.title, 'docs.example.org');
  assert.equal(fallback.tab.url, 'https://docs.example.org/page');

  // Unsupported URLs fail without changing the tab.
  assert.throws(
    () => editTab(state, { groupId: 'g1', tabId: 'a', title: 'x', url: 'javascript:alert(1)' }, NOW + 12),
    /有效的网址/
  );
  assert.equal(state.groups[0].tabs[0].url, 'https://docs.example.org/page');
  assert.equal(state.groups[0].tabs[0].title, 'docs.example.org');
  assert.throws(() => editTab(state, { groupId: 'g1', tabId: 'missing', title: 'x', url: 'https://x.example/' }));
  assert.throws(() => editTab(state, { groupId: 'missing', tabId: 'a', title: 'x', url: 'https://x.example/' }));
});

test('deleting groups/tabs moves them to trash and can be restored', () => {
  const state = stateOf([
    group('g1', [tab('a', 'https://a.example/'), tab('b', 'https://b.example/')], {
      title: '研究资料', locked: true
    }),
    group('g2', [tab('c', 'https://c.example/')])
  ]);
  const removed = deleteGroup(state, 'g1', NOW + 1);
  assert.equal(state.groups.length, 1);
  assert.equal(state.trash.length, 1);
  assert.equal(removed.entry.kind, 'group');
  assert.equal(removed.entry.title, '研究资料');
  assert.equal(removed.entry.locked, true);
  assert.equal(removed.entry.groupIndex, 0);
  assert.equal(countActiveTabs(state), 1);
  assert.equal(countTrashTabs(state), 2);

  const deletedTab = deleteTab(state, 'g2', 'c', NOW + 2);
  assert.equal(state.groups.length, 0);
  assert.equal(deletedTab.entry.kind, 'tab');
  assert.equal(trashEntryLabel(deletedTab.entry), 'Title c');
  assert.equal(state.trash.length, 2);
  assert.equal(state.trash[0].id, deletedTab.entry.id);

  const restored = restoreTrashEntry(state, removed.entry.id, NOW + 3);
  assert.equal(state.groups[0].id, restored.group.id);
  assert.equal(state.groups[0].title, '研究资料');
  assert.equal(state.groups[0].locked, true);
  assert.equal(state.groups[0].tabs.length, 2);
  assert.equal(restored.group.tabs[0].id, 'a');

  restoreTrashEntry(state, deletedTab.entry.id, NOW + 4);
  assert.equal(state.groups.length, 2);
  assert.equal(state.groups[0].title, '');
  assert.equal(state.groups[0].tabs[0].id, 'c');
  assert.equal(state.trash.length, 0);
});

test('trash helpers and size cap behave', () => {
  const state = stateOf([group('g1', [tab('a', 'https://a.example/')])]);
  const removed = deleteGroup(state, 'g1', NOW + 1);
  removeTrashEntry(state, removed.entry.id);
  assert.equal(state.trash.length, 0);
  assert.throws(() => removeTrashEntry(state, 'missing'));

  const big = createInitialState(NOW);
  big.groups = Array.from({ length: 120 }, (_, index) => group(`g${index}`, [tab(`t${index}`, `https://${index}.example/`)]));
  for (const g of [...big.groups]) deleteGroup(big, g.id, NOW + index(g));
  assert.equal(big.trash.length, 100);
  const empty = emptyTrash(big, NOW + 999);
  assert.equal(empty.removedEntries, 100);
  assert.equal(state.trash.length, 0);
  assert.equal(big.trash.length, 0);
});

test('undoing a removed single tab puts it back into its original group and index', () => {
  const state = stateOf([
    group('g1', [
      tab('a', 'https://a.example/'),
      tab('b', 'https://b.example/'),
      tab('c', 'https://c.example/')
    ], { title: '原分组' })
  ]);
  const removed = deleteTab(state, 'g1', 'b', NOW + 1);
  assert.deepEqual(findGroup(state, 'g1').tabs.map((item) => item.id), ['a', 'c']);
  assert.equal(removed.entry.sourceGroupId, 'g1');
  assert.equal(removed.entry.sourceIndex, 1);
  assert.equal(removed.entry.groupIndex, 0);
  const restored = restoreTrashEntry(state, removed.entry.id, NOW + 2);
  assert.equal(restored.mergedIntoExisting, true);
  assert.equal(state.groups.length, 1);
  assert.deepEqual(findGroup(state, 'g1').tabs.map((item) => item.id), ['a', 'b', 'c']);
});

test('undoing a deleted group puts it back at its remembered group index', () => {
  const state = stateOf([
    group('g1', [tab('a', 'https://a.example/')], { title: '第一组' }),
    group('g2', [tab('b', 'https://b.example/')], { title: '中间组' }),
    group('g3', [tab('c', 'https://c.example/')], { title: '最后一组' })
  ]);
  const removed = deleteGroup(state, 'g2', NOW + 1);
  assert.equal(removed.entry.groupIndex, 1);
  assert.deepEqual(state.groups.map((g) => g.id), ['g1', 'g3']);
  const restored = restoreTrashEntry(state, removed.entry.id, NOW + 2);
  assert.equal(restored.group.title, '中间组');
  assert.deepEqual(state.groups.map((g) => g.title), ['第一组', '中间组', '最后一组']);

  // A tab deleted from the middle group that gets removed with it recreates
  // that group in the same slot.
  const state2 = stateOf([
    group('g1', [tab('a', 'https://a.example/')]),
    group('g2', [tab('b', 'https://b.example/')], { title: '独苗' }),
    group('g3', [tab('c', 'https://c.example/')])
  ]);
  const removedTab = deleteTab(state2, 'g2', 'b', NOW + 3);
  assert.equal(removedTab.entry.groupIndex, 1);
  assert.deepEqual(state2.groups.map((g) => g.id), ['g1', 'g3']);
  const restoredTab = restoreTrashEntry(state2, removedTab.entry.id, NOW + 4);
  assert.deepEqual(state2.groups.map((g) => g.id), ['g1', restoredTab.group.id, 'g3']);
  assert.equal(restoredTab.group.title, '独苗');
  assert.deepEqual(restoredTab.group.tabs.map((t) => t.id), ['b']);

  // The remembered index survives sanitize/backup round-trips.
  const source = stateOf([
    group('g1', [tab('a', 'https://a.example/')], { title: '第一组' }),
    group('g2', [tab('b', 'https://b.example/')], { title: '中间组' }),
    group('g3', [tab('c', 'https://c.example/')], { title: '最后一组' })
  ]);
  deleteGroup(source, 'g2', NOW + 5);
  const roundTrip = sanitizeState({
    groups: source.groups,
    trash: source.trash.map((entry) => ({ ...entry }))
  }, NOW + 6);
  assert.equal(roundTrip.trash[0].groupIndex, 1);
  restoreTrashEntry(roundTrip, roundTrip.trash[0].id, NOW + 7);
  assert.deepEqual(roundTrip.groups.map((g) => g.title), ['第一组', '中间组', '最后一组']);

  // Stale indices are clamped instead of dropping the item.
  const clamped = stateOf([group('g1', [tab('a', 'https://a.example/')])]);
  clamped.trash.push({
    id: 'old', kind: 'group', title: '旧条目', createdAt: NOW, deletedAt: NOW,
    locked: false, groupIndex: 99, tabs: [tab('z', 'https://z.example/')]
  });
  restoreTrashEntry(clamped, 'old', NOW + 8);
  assert.deepEqual(clamped.groups.map((g) => g.title), ['', '旧条目']);
});

test('restoring a removed tab after its group is gone recreates a titled group', () => {
  const state = stateOf([group('g1', [tab('only', 'https://only.example/')], { title: '独苗' })]);
  const removed = deleteTab(state, 'g1', 'only', NOW + 1);
  assert.equal(state.groups.length, 0);
  const restored = restoreTrashEntry(state, removed.entry.id, NOW + 2);
  assert.equal(restored.mergedIntoExisting, undefined);
  assert.equal(state.groups.length, 1);
  assert.equal(state.groups[0].title, '独苗');
  assert.equal(state.groups[0].tabs[0].id, 'only');
});

function index(g) {
  return Number(g.id.slice(1));
}

test('titles strip leading and trailing invisible padding characters', () => {
  const blank = '\u3164\u00A0\u200B\u2800\u2060\uFEFF';
  assert.equal(safeTitle(`${blank}签名 - 飞书云文档${blank}`, 'https://a.example/'), '签名 - 飞书云文档');
  assert.equal(safeTitle('\u200B\u2060启动器 url 同步需求', 'https://b.example/'), '启动器 url 同步需求');
  assert.equal(safeTitle('\u2800Silver当前CDN域名整理', 'https://c.example/'), 'Silver当前CDN域名整理');
  assert.equal(safeTitle('👩‍💻 正常 emoji 标题', 'https://d.example/'), '👩‍💻 正常 emoji 标题');
  assert.equal(cleanGroupTitle(`${blank} 工作  组 ${blank}`), '工作 组');
  assert.equal(safeTitle('\u3164\u200B', 'https://e.example/'), 'e.example');
});

test('sanitizeState cleans URLs, ids, settings and timestamps', () => {
  const raw = {
    settings: { dedupeOnStash: false, skipPinnedTabs: 'yes', iconClickAction: 'nuke' },
    groups: [
      {
        id: 'dup', title: ' One  ', tabs: [
          { id: 'same', url: 'https://a.example/', title: 'A', createdAt: 'nope' },
          { id: 'same', url: 'https://b.example/', title: 'B' },
          { id: 'bad', url: 'javascript:alert(1)', title: 'Bad' }
        ]
      },
      {
        id: 'dup', title: 'Two', tabs: [{ id: 'same', url: 'https://c.example/' }]
      },
      { id: 'empty', tabs: [{ id: 'bad2', url: 'chrome://settings' }] }
    ],
    trash: [
      { id: 'same', kind: 'group', title: 'Trash', tabs: [{ id: 'same', url: 'https://d.example/' }] },
      { id: 'bad-trash', kind: 'tab', tab: 'not an array' }
    ]
  };
  const state = sanitizeState(raw, NOW);
  assert.equal(state.settings.dedupeOnStash, false);
  assert.equal(state.settings.skipPinnedTabs, false);
  assert.equal(state.settings.iconClickAction, 'stashCurrent');
  assert.equal(state.settings.language, 'auto');
  assert.equal(state.groups.length, 2);
  assert.equal(state.groups[0].title, 'One');
  assert.equal(state.groups[0].tabs.length, 2);
  assert.notEqual(state.groups[0].tabs[0].id, state.groups[0].tabs[1].id);
  assert.notEqual(state.groups[0].id, state.groups[1].id);
  assert.equal(state.trash.length, 1);
  assert.notEqual(state.trash[0].id, state.groups[0].tabs[0].id);
  assert.equal(sanitizeState(null, NOW).groups.length, 0);
});

test('buildBackup produces a JSON-safe export of groups and trash only', () => {
  const state = stateOf([group('g1', [tab('a', 'https://a.example/', { pinned: true })], { title: '工作' })]);
  deleteGroup(state, 'g1', NOW + 1);
  const backup = buildBackup(state, NOW + 2);
  assert.equal(backup.format, 'gogotab-backup');
  assert.equal(backup.version, 1);
  assert.equal(backup.exportedAt, new Date(NOW + 2).toISOString());
  assert.equal(backup.groups.length, 0);
  assert.equal(backup.trash.length, 1);
  assert.equal(backup.settings, undefined);
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(backup)));
});

test('sanitizeSettings accepts the three toolbar icon actions', () => {
  for (const action of ['stash', 'stashCurrent', 'open']) {
    const state = sanitizeState({
      settings: { iconClickAction: action },
      meta: { settingsRevision: SETTINGS_REVISION }
    }, NOW);
    assert.equal(state.settings.iconClickAction, action);
  }
  const invalid = sanitizeState({ settings: { iconClickAction: 'other' } }, NOW);
  assert.equal(invalid.settings.iconClickAction, 'stashCurrent');
});

test('URL display preference defaults to full and accepts four modes', () => {
  assert.equal(DEFAULT_SETTINGS.urlDisplay, 'full');
  assert.deepEqual([...URL_DISPLAY_MODES], ['none', 'domain', 'truncated', 'full']);
  for (const mode of URL_DISPLAY_MODES) {
    const state = sanitizeState({ settings: { urlDisplay: mode } }, NOW);
    assert.equal(state.settings.urlDisplay, mode);
  }
  const invalid = sanitizeState({ settings: { urlDisplay: 'short' } }, NOW);
  assert.equal(invalid.settings.urlDisplay, 'full');
  const language = sanitizeState({ settings: { language: 'zh-CN' } }, NOW);
  assert.equal(language.settings.language, 'zh-CN');
  for (const language of ['zh-TW', 'ja', 'de', 'ko']) {
    assert.equal(sanitizeState({ settings: { language } }, NOW).settings.language, language);
  }
  assert.equal(sanitizeState({ settings: { language: 'fr' } }, NOW).settings.language, 'auto');
  const olderLanguageDefault = sanitizeState({
    settings: { language: 'en' },
    meta: { settingsRevision: 2 }
  }, NOW);
  assert.equal(olderLanguageDefault.settings.language, 'auto');
  assert.equal(olderLanguageDefault.meta.settingsRevision, SETTINGS_REVISION);
  const chosenLanguage = sanitizeState({
    settings: { language: 'zh-CN' },
    meta: { settingsRevision: 2 }
  }, NOW);
  assert.equal(chosenLanguage.settings.language, 'zh-CN');
  const explicitNewEnglish = sanitizeState({
    settings: { language: 'en' },
    meta: { settingsRevision: SETTINGS_REVISION }
  }, NOW);
  assert.equal(explicitNewEnglish.settings.language, 'en');
  // Existing saved states that predate this preference get the safe default.
  const older = sanitizeState({ settings: { iconClickAction: 'open' } }, NOW);
  assert.equal(older.settings.urlDisplay, 'full');
  // A saved explicit choice is not migrated or overwritten.
  const chosen = sanitizeState({ settings: { urlDisplay: 'truncated' } }, NOW);
  assert.equal(chosen.settings.urlDisplay, 'truncated');
});

test('legacy stored icon action migrates once; the pinned-tab setting is never migrated', () => {
  // Revision 1 storage had iconClickAction: 'stash'; an existing skipPinnedTabs choice stays.
  const legacy = sanitizeState({
    settings: { iconClickAction: 'stash', skipPinnedTabs: true },
    meta: { createdAt: NOW, updatedAt: NOW }
  }, NOW);
  assert.equal(legacy.settings.iconClickAction, 'stashCurrent');
  assert.equal(legacy.settings.skipPinnedTabs, true);
  assert.equal(legacy.meta.settingsRevision, SETTINGS_REVISION);

  // Revision 2 already had the icon-choice migration; an explicit choice of
  // "收纳当前窗口" at revision 2 must stick.
  const rev2 = sanitizeState({
    settings: { iconClickAction: 'stash', skipPinnedTabs: true },
    meta: { createdAt: NOW, updatedAt: NOW, settingsRevision: 2 }
  }, NOW);
  assert.equal(rev2.settings.iconClickAction, 'stash');
  assert.equal(rev2.settings.skipPinnedTabs, true);
  assert.equal(rev2.meta.settingsRevision, SETTINGS_REVISION);

  // The new default is false for a fresh state, but a stored choice is preserved.
  assert.equal(createInitialState(NOW).settings.skipPinnedTabs, false);
  const chosen = sanitizeState({
    settings: { iconClickAction: 'stash', skipPinnedTabs: true },
    meta: { createdAt: NOW, updatedAt: NOW, settingsRevision: SETTINGS_REVISION }
  }, NOW);
  assert.equal(chosen.settings.iconClickAction, 'stash');
  assert.equal(chosen.settings.skipPinnedTabs, true);
  assert.equal(chosen.meta.settingsRevision, SETTINGS_REVISION);

  // Other saved choices are never rewritten by the migration.
  for (const action of ['stashCurrent', 'open']) {
    const kept = sanitizeState({ settings: { iconClickAction: action, skipPinnedTabs: false } }, NOW);
    assert.equal(kept.settings.iconClickAction, action);
    assert.equal(kept.settings.skipPinnedTabs, false);
  }
});
