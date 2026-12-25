import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildBackup,
  createInitialState,
  deleteGroup,
  sanitizeState,
  stashTabs
} from '../lib/model.js';
import {
  mergeImportedGroups,
  parseBackupText,
  parseOneTabLocalBackup,
  replaceWithImportedGroups
} from '../lib/import.js';

const NOW = 1_700_000_000_000;

function tab(id, url, extra = {}) {
  return { id, url, title: `Title ${id}`, createdAt: NOW, pinned: false, ...extra };
}

function group(id, tabs, extra = {}) {
  return { id, title: '', createdAt: NOW, updatedAt: NOW, collapsed: false, locked: false, tabs, ...extra };
}

function oneTabFixture() {
  return {
    v: 1,
    date: NOW,
    dbId: 'db',
    installId: 'install',
    attrs: { browserAction: 'sendCurrentTab' },
    items: [
      { id: 'root', type: 'group', groupType: 'folder', parentIds: [], childIds: ['g1', 'g2', 'loose'] },
      {
        id: 'g1', type: 'group', groupType: 'window', label: '资料', parentIds: ['root'],
        childIds: ['t1', 't2', 't9'], pinnedCount: 1, folded: true,
        createDate: 1000, modifyDate: 1100
      },
      { id: 'g2', type: 'group', groupType: 'window', parentIds: ['root'], childIds: ['t3'], createDate: 900, modifyDate: 950 },
      { id: 't1', type: 'tab', title: 'Alpha', url: 'https://a.example/', parentIds: ['g1'], createDate: 1200 },
      { id: 't2', type: 'tab', title: 'Beta', url: 'https://b.example/x', parentIds: ['g1'], createDate: 1300 },
      { id: 't3', type: 'tab', title: 'Gamma', url: 'https://c.example/', parentIds: ['g2', 'trash'], createDate: 800 },
      { id: 't9', type: 'tab', title: 'Bad', url: 'javascript:alert(1)', parentIds: ['g1'] },
      { id: 'loose', type: 'tab', title: 'Loose', url: 'https://loose.example/', parentIds: [], createDate: 500 },
      {
        id: 'trash', type: 'group', groupType: 'folder', parentIds: [], childIds: ['t3', 't4', 't5'],
        createDate: 1, modifyDate: 2
      },
      { id: 't4', type: 'tab', title: 'Deleted', url: 'https://deleted.example/', parentIds: ['trash'], createDate: 400 },
      { id: 't5', type: 'tab', title: 'Chrome page', url: 'chrome://settings', parentIds: ['trash'] },
      { id: 'quickList', type: 'group', groupType: 'quickList', parentIds: [], childIds: [], pinnedCount: 0 }
    ]
  };
}

test('parseOneTabLocalBackup converts active groups, labels, flags, pinned count and trash', () => {
  const parsed = parseOneTabLocalBackup(oneTabFixture(), NOW);
  assert.equal(parsed.kind, 'onetab-local-backup');
  assert.equal(parsed.sourceLabel, '旧版本地备份');
  assert.equal(parsed.groups.length, 3);
  assert.equal(parsed.groups[0].title, '资料');
  assert.equal(parsed.groups[0].collapsed, true);
  assert.equal(parsed.groups[0].createdAt, 1000);
  assert.equal(parsed.groups[0].updatedAt, 1100);
  assert.equal(parsed.groups[0].tabs.length, 2);
  assert.equal(parsed.groups[0].tabs[0].pinned, true);
  assert.equal(parsed.groups[0].tabs[1].pinned, false);
  assert.equal(parsed.groups[1].title, '');
  assert.equal(parsed.groups[1].tabs[0].url, 'https://c.example/');
  assert.equal(parsed.groups[2].tabs[0].url, 'https://loose.example/');
  assert.equal(parsed.groups[2].tabs[0].createdAt, 500);

  assert.equal(parsed.trash.length, 1);
  assert.equal(parsed.trash[0].title, '旧版备份回收站');
  assert.equal(parsed.trash[0].kind, 'group');
  assert.deepEqual(parsed.trash[0].tabs.map((item) => item.url), ['https://deleted.example/']);
  assert.deepEqual(parsed.summary, {
    groupCount: 3,
    tabCount: 4,
    trashEntryCount: 1,
    trashTabCount: 1,
    skippedUnsupported: 2
  });
});

test('parseOneTabLocalBackup rejects structures without items or root', () => {
  assert.throws(() => parseOneTabLocalBackup({}), /items/);
  assert.throws(() => parseOneTabLocalBackup({ items: [] }), /root/);
});

test('parseBackupText detects OneTab local backups', () => {
  const parsed = parseBackupText(JSON.stringify(oneTabFixture()), NOW);
  assert.equal(parsed.kind, 'onetab-local-backup');
  assert.equal(parsed.groups.length, 3);
});

test('parseBackupText re-imports a GogoTab backup losslessly', () => {
  const state = createInitialState(NOW);
  state.settings.dedupeOnStash = false;
  stashTabs(state, [
    { url: 'https://a.example/', title: 'A' },
    { url: 'https://b.example/', title: 'B' }
  ], { now: NOW, title: 'Saved' });
  state.groups[0].tabs[0].pinned = true;
  state.groups[0].locked = true;
  state.groups[0].collapsed = true;
  deleteGroup(state, state.groups[0].id, NOW + 5);
  const parsed = parseBackupText(JSON.stringify(buildBackup(state, NOW + 6)), NOW + 10);
  assert.equal(parsed.kind, 'gogotab-backup');
  assert.equal(parsed.sourceLabel, 'GogoTab 备份');
  assert.equal(parsed.summary.groupCount, 0);
  assert.equal(parsed.summary.trashEntryCount, 1);
  assert.equal(parsed.summary.trashTabCount, 2);
  assert.equal(parsed.trash[0].title, 'Saved');
  assert.equal(parsed.trash[0].tabs[0].pinned, true);
  assert.equal(parsed.trash[0].tabs[0].title, 'A');
  assert.equal(parsed.trash[0].locked, true);
});

test('legacy TabVault backup JSON is still accepted with a legacy label', () => {
  const legacy = {
    format: 'tabvault-backup',
    version: 1,
    groups: [group('legacy-group', [tab('legacy-tab', 'https://legacy.example/')], { title: '旧备份' })],
    trash: []
  };
  const parsed = parseBackupText(JSON.stringify(legacy), NOW);
  assert.equal(parsed.kind, 'gogotab-backup');
  assert.equal(parsed.sourceLabel, 'GogoTab 备份（旧格式）');
  assert.equal(parsed.groups.length, 1);
  assert.equal(parsed.groups[0].title, '旧备份');
  assert.equal(parsed.groups[0].tabs[0].url, 'https://legacy.example/');
});

test('parseBackupText accepts generic groups JSON and reports unsupported URLs', () => {
  const input = JSON.stringify({
    groups: [
      { title: 'One', tabs: [{ url: 'https://a.example/', title: 'A' }, { url: 'chrome://x', title: 'Chrome' }] },
      { title: 'Empty', tabs: [] }
    ],
    trash: []
  });
  const parsed = parseBackupText(input, NOW);
  assert.equal(parsed.kind, 'groups-json');
  assert.equal(parsed.groups.length, 1);
  assert.equal(parsed.summary.groupCount, 1);
  assert.equal(parsed.summary.tabCount, 1);
  assert.equal(parsed.summary.skippedUnsupported, 1);
});

test('parseBackupText parses URL text files, dedupes and trims trailing punctuation', () => {
  const text = [
    'Article: https://example.com/a).',
    'Duplicate https://example.com/a',
    'Wiki: https://example.com/wiki/Foo_(bar).',
    'And file:///tmp/local.txt;',
    'mailto:someone@example.com',
    'not a url'
  ].join('\n');
  const parsed = parseBackupText(text, NOW);
  assert.equal(parsed.kind, 'url-text');
  assert.equal(parsed.sourceLabel, '网址文本');
  assert.equal(parsed.groups.length, 1);
  assert.deepEqual(parsed.groups[0].tabs.map((tab) => tab.url), [
    'https://example.com/a',
    'https://example.com/wiki/Foo_(bar)',
    'file:///tmp/local.txt'
  ]);
  assert.equal(parsed.summary.skippedUnsupported, 0);
});

test('parseBackupText rejects empty, malformed JSON and unknown JSON', () => {
  assert.throws(() => parseBackupText(''), /空/);
  assert.throws(() => parseBackupText('{"groups": ['), /JSON 解析失败/);
  assert.throws(() => parseBackupText('{"foo": 1}'), /无法识别的 JSON 备份格式/);
  assert.throws(() => parseBackupText('no links here'), /没有在文本中找到/);
});

test('mergeImportedGroups adds groups, skips duplicate URLs, and is idempotent', () => {
  const state = createInitialState(NOW);
  stashTabs(state, [{ url: 'https://a.example/', title: 'A' }], { now: NOW });
  const imported = parseBackupText(JSON.stringify({
    format: 'gogotab-backup',
    version: 1,
    groups: [
      group('ignored-id', [
        tab('dup', 'https://a.example/', { title: 'Old A' }),
        tab('new', 'https://new.example/', { title: 'New' })
      ], { title: 'Imported', locked: true }),
      group('empty-after-dedupe', [tab('dup2', 'https://a.example/', { title: 'Old again' })])
    ],
    trash: [
      { id: 'tr1', kind: 'group', title: 'Trash one', tabs: [tab('trash-tab', 'https://trash.example/')] }
    ]
  }), NOW);

  const first = mergeImportedGroups(state, imported, { dedupe: true, now: NOW + 1 });
  assert.equal(first.addedGroups, 1);
  assert.equal(first.addedTabs, 1);
  assert.equal(first.skippedDuplicates, 2);
  assert.equal(first.addedTrashEntries, 1);
  assert.equal(state.groups.length, 2);
  const merged = state.groups.find((item) => item.title === 'Imported');
  assert.equal(merged.locked, true);
  assert.equal(merged.tabs.length, 1);
  assert.notEqual(merged.id, 'ignored-id');
  assert.equal(state.trash.length, 1);

  const second = mergeImportedGroups(state, imported, { dedupe: true, now: NOW + 2 });
  assert.equal(second.addedGroups, 0);
  assert.equal(second.addedTabs, 0);
  assert.equal(second.addedTrashEntries, 0);
  assert.equal(state.groups.length, 2);
  assert.equal(state.trash.length, 1);
});

test('replaceWithImportedGroups replaces groups/trash but keeps settings', () => {
  const state = createInitialState(NOW);
  state.settings.dedupeOnStash = false;
  stashTabs(state, [{ url: 'https://old.example/', title: 'Old' }], { now: NOW });
  deleteGroup(state, state.groups[0].id, NOW + 1);

  const imported = parseBackupText(JSON.stringify({
    format: 'gogotab-backup',
    version: 1,
    groups: [group('g-old', [tab('a-old', 'https://new.example/')], { title: 'Fresh' })],
    trash: []
  }), NOW);
  const result = replaceWithImportedGroups(state, imported, NOW + 2);
  assert.equal(result.addedGroups, 1);
  assert.equal(result.addedTabs, 1);
  assert.equal(state.groups.length, 1);
  assert.equal(state.trash.length, 0);
  assert.equal(state.groups[0].title, 'Fresh');
  assert.equal(state.settings.dedupeOnStash, false);
  assert.notEqual(state.groups[0].id, 'g-old');
  assert.notEqual(state.groups[0].tabs[0].id, 'a-old');
});

test('mergeImportedGroups can keep duplicate URLs when dedupe is disabled', () => {
  const state = createInitialState(NOW);
  stashTabs(state, [{ url: 'https://a.example/', title: 'A' }], { now: NOW });
  const imported = parseBackupText(JSON.stringify({
    groups: [group('g', [tab('t', 'https://a.example/')])]
  }), NOW);
  const result = mergeImportedGroups(state, imported, { dedupe: false, now: NOW + 1, trash: false });
  assert.equal(result.addedGroups, 1);
  assert.equal(result.addedTabs, 1);
  assert.equal(result.skippedDuplicates, 0);
  assert.equal(state.groups.length, 2);
});

test('sanitizeState accepts the output shape produced by parseBackupText', () => {
  const parsed = parseBackupText(JSON.stringify(oneTabFixture()), NOW);
  const state = sanitizeState({ groups: parsed.groups, trash: parsed.trash }, NOW);
  assert.equal(state.groups.length, 3);
  assert.equal(state.trash.length, 1);
  assert.equal(
    state.groups.reduce((count, group) => count + group.tabs.length, 0) + state.trash[0].tabs.length,
    5
  );
});
