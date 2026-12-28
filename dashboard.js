import {
  STORAGE_KEY,
  cleanGroupTitle,
  countActiveTabs,
  countTrashTabs,
  isRestorableUrl,
  sanitizeState,
  trashEntryLabel
} from './lib/model.js';
import { hydrateStaticIcons, iconSpan } from './lib/icons.js';
import { $, errorMessage, send } from './lib/ui.js';
import { splitHighlight } from './lib/highlight.js';
import { RELEASE } from './lib/version.js';
import {
  missingShortcutCount,
  readShortcutStates,
  openShortcutSettings,
  renderShortcutList
} from './lib/shortcuts.js';
import {
  applyLanguageSetting,
  getLanguage,
  localizeDataLabel,
  localizeDocument,
  t
} from './lib/i18n.js';

// ---------------------------------------------------------------------------
// Tiny DOM helpers
// ---------------------------------------------------------------------------

function node(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'on') {
      for (const [eventName, handler] of Object.entries(value)) {
        el.addEventListener(eventName, handler);
      }
    } else if (key === 'value') el.value = value;
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, String(value));
  }
  appendChildren(el, children);
  return el;
}

function appendChildren(el, children) {
  for (const child of children) {
    if (child == null || child === false) continue;
    if (Array.isArray(child)) appendChildren(el, child);
    else el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
}

function renderHighlightedText(text, query) {
  return splitHighlight(text, query).map((part) => (
    part.match ? node('mark', { class: 'search-hit' }, part.text) : part.text
  ));
}

const els = {
  search: $('search'),
  searchClear: $('search-clear'),
  errorBanner: $('error-banner'),
  overviewSub: $('overview-sub'),
  btnTrash: $('btn-trash'),
  btnSponsor: $('btn-sponsor'),
  trashBadge: $('trash-badge'),
  groups: $('groups'),
  emptyState: $('empty-state'),
  noResults: $('no-results'),
  noResultsText: $('no-results-text'),
  noResultsClear: $('no-results-clear'),
  trashDialog: $('trash-dialog'),
  trashClose: $('trash-close'),
  trashList: $('trash-list'),
  trashEmpty: $('trash-empty'),
  trashFootnote: $('trash-footnote'),
  tabEditDialog: $('tab-edit-dialog'),
  tabEditForm: $('tab-edit-form'),
  tabEditTitleInput: $('tab-edit-title-input'),
  tabEditUrlInput: $('tab-edit-url-input'),
  tabEditError: $('tab-edit-error'),
  tabEditClose: $('tab-edit-close'),
  tabEditCancel: $('tab-edit-cancel'),
  tabEditSave: $('tab-edit-save'),
  sponsorDialog: $('sponsor-dialog'),
  sponsorClose: $('sponsor-close'),
  sponsorWechatTab: $('sponsor-wechat-tab'),
  sponsorAlipayTab: $('sponsor-alipay-tab'),
  sponsorWechatPanel: $('sponsor-wechat-panel'),
  sponsorAlipayPanel: $('sponsor-alipay-panel'),
  shortcutHint: $('shortcut-hint'),
  shortcutList: $('shortcut-list'),
  shortcutSettingsBtn: $('shortcut-settings-btn'),
  shortcutSettingsHint: $('shortcut-settings-hint'),
  toast: $('toast'),
  toastText: $('toast-text'),
  toastAction: $('toast-action'),
  appVersion: $('app-version')
};

const view = {
  state: null,
  query: '',
  editingGroupId: null,
  shortcutsReady: false,
  shortcutStates: {},
  shortcutGuideRequested: false
};

let dragState = null;
let toastTimer = 0;
let tabEditTarget = null;
let tabEditBusy = false;

// ---------------------------------------------------------------------------
// Background messaging + toasts
// ---------------------------------------------------------------------------

function hideToast() {
  clearTimeout(toastTimer);
  els.toast.classList.remove('show');
}

function showToast(message, { actionLabel = '', onAction = null, tone = 'info', duration = 6200 } = {}) {
  clearTimeout(toastTimer);
  els.toast.classList.toggle('error', tone === 'error');
  els.toastText.textContent = message;
  els.toastAction.hidden = !actionLabel;
  if (actionLabel) {
    els.toastAction.textContent = actionLabel;
    els.toastAction.disabled = false;
    els.toastAction.onclick = async () => {
      hideToast();
      if (!onAction) return;
      try {
        await onAction();
      } catch (error) {
        showToast(errorMessage(error), { tone: 'error', duration: 8000 });
      }
    };
  } else {
    els.toastAction.onclick = null;
  }
  els.toast.classList.add('show');
  toastTimer = setTimeout(hideToast, duration);
}

function showErrorBanner(message) {
  els.errorBanner.textContent = message;
  els.errorBanner.hidden = false;
}

function hideErrorBanner() {
  els.errorBanner.hidden = true;
}

/** Disable the clicked button while its async action runs; surface errors as a toast. */
async function runButtonAction(button, task) {
  if (button?.disabled) return;
  if (button) button.disabled = true;
  try {
    await task();
  } catch (error) {
    showToast(errorMessage(error), { tone: 'error', duration: 8000 });
  } finally {
    if (button?.isConnected) button.disabled = false;
  }
}

function openModal(dialog) {
  if (!dialog.open) dialog.showModal();
}

function closeModal(dialog) {
  if (dialog.open) dialog.close();
}

function closeModalOnBackdrop(dialog, close) {
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    const inside = event.clientX >= rect.left && event.clientX <= rect.right
      && event.clientY >= rect.top && event.clientY <= rect.bottom;
    if (!inside) close();
  });
}

function showDeleteUndoToast(message, trashId) {
  showToast(message, {
    actionLabel: t('undo'),
    onAction: async () => {
      await send('restoreTrashEntry', { trashId });
      showToast(t('undoDelete'));
    }
  });
}

// ---------------------------------------------------------------------------
// Formatting helpers
// ---------------------------------------------------------------------------

const dateFormatters = new Map();

function formatDate(timestamp) {
  try {
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return '';
    const language = getLanguage();
    let formatter = dateFormatters.get(language);
    if (!formatter) {
      formatter = new Intl.DateTimeFormat(language, {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
      });
      dateFormatters.set(language, formatter);
    }
    return formatter.format(date);
  } catch {
    return '';
  }
}

function displayUrl(url, mode = 'truncated') {
  if (mode === 'none') return '';
  try {
    const parsed = new URL(url);
    if (mode === 'domain') {
      if (parsed.protocol === 'file:') return t('dataLocalFile');
      return parsed.hostname || parsed.protocol.replace(':', '');
    }
    if (parsed.protocol === 'file:') return mode === 'full' ? url : url.slice(0, 110);
    const pathPart = parsed.pathname === '/' ? '' : parsed.pathname;
    if (mode === 'full') return `${parsed.host}${pathPart}${parsed.search || ''}${parsed.hash || ''}`;
    const text = `${parsed.hostname || parsed.protocol}${pathPart}${parsed.search || ''}`;
    return text.length > 110 ? `${text.slice(0, 107)}…` : text;
  } catch {
    return mode === 'domain' ? '' : url;
  }
}

function faviconUrl(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return chrome.runtime.getURL(`/_favicon/?pageUrl=${encodeURIComponent(url)}&size=32`);
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------------------
// Edit tab dialog
// ---------------------------------------------------------------------------

function hideTabEditError() {
  els.tabEditError.textContent = '';
  els.tabEditError.hidden = true;
}

function showTabEditError(message) {
  els.tabEditError.textContent = message;
  els.tabEditError.hidden = false;
}

function setTabEditBusy(busy) {
  tabEditBusy = busy;
  for (const control of [els.tabEditSave, els.tabEditCancel, els.tabEditClose]) {
    control.disabled = busy;
  }
}

function openTabEditDialog(groupId, tab) {
  if (tabEditBusy) return;
  tabEditTarget = { groupId, tabId: tab.id };
  hideTabEditError();
  els.tabEditTitleInput.value = tab.title;
  els.tabEditUrlInput.value = tab.url;
  openModal(els.tabEditDialog);
  els.tabEditTitleInput.focus();
  els.tabEditTitleInput.select();
}

function closeTabEditDialog() {
  if (tabEditBusy) return;
  closeModal(els.tabEditDialog);
}

async function submitTabEdit() {
  if (tabEditBusy || !tabEditTarget) return;
  hideTabEditError();
  const title = els.tabEditTitleInput.value;
  const url = els.tabEditUrlInput.value.trim();
  if (!url) {
    showTabEditError(t('editUrlRequired'));
    els.tabEditUrlInput.focus();
    return;
  }
  if (!isRestorableUrl(url)) {
    showTabEditError(t('editUrlInvalid'));
    els.tabEditUrlInput.focus();
    return;
  }

  const target = tabEditTarget;
  setTabEditBusy(true);
  try {
    await send('editTab', {
      groupId: target.groupId,
      tabId: target.tabId,
      title,
      url
    });
    els.tabEditDialog.close();
    showToast(t('tabUpdated'));
  } catch (error) {
    showTabEditError(errorMessage(error));
  } finally {
    setTabEditBusy(false);
  }
}

// ---------------------------------------------------------------------------
// Sponsor dialog
// ---------------------------------------------------------------------------

const sponsorMethods = [
  ['wechat', els.sponsorWechatTab, els.sponsorWechatPanel],
  ['alipay', els.sponsorAlipayTab, els.sponsorAlipayPanel]
];

function selectSponsorMethod(method = '') {
  for (const [name, tab, panel] of sponsorMethods) {
    const open = method === name;
    tab.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
  }
}

function toggleSponsorMethod(method) {
  const tab = sponsorMethods.find(([name]) => name === method)[1];
  selectSponsorMethod(tab.getAttribute('aria-expanded') === 'true' ? '' : method);
}

function openSponsorDialog() {
  selectSponsorMethod('wechat');
  openModal(els.sponsorDialog);
}

function closeSponsorDialog() {
  closeModal(els.sponsorDialog);
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function computeVisible(state) {
  const q = view.query.trim().toLowerCase();
  const items = [];
  let matchedTabs = 0;
  for (const group of state.groups) {
    if (!q) {
      items.push({ group, tabs: group.tabs, labelMatch: false });
      continue;
    }
    const label = localizeDataLabel(group.title) || t('dataUntitledGroup');
    if (label.toLowerCase().includes(q)) {
      items.push({ group, tabs: group.tabs, labelMatch: true });
      matchedTabs += group.tabs.length;
      continue;
    }
    const matched = group.tabs.filter((tab) => (
      localizeDataLabel(tab.title).toLowerCase().includes(q)
      || tab.title.toLowerCase().includes(q)
      || tab.url.toLowerCase().includes(q)
    ));
    if (matched.length > 0) {
      items.push({ group, tabs: matched, labelMatch: false });
      matchedTabs += matched.length;
    }
  }
  return { q, items, matchedTabs };
}

function render() {
  if (!view.state) return;
  const state = view.state;
  const visible = computeVisible(state);
  const total = countActiveTabs(state);
  const trashTotal = countTrashTabs(state);
  const hasQuery = visible.q.length > 0;

  document.title = total > 0
    ? t('pageTitleDashboardCount', { count: total })
    : t('pageTitleDashboard');

  // Header / overview
  if (hasQuery) {
    els.overviewSub.textContent = visible.items.length > 0
      ? t('searchMatch', {
        query: view.query.trim(),
        tabs: visible.matchedTabs,
        groups: visible.items.length
      })
      : t('searchNoMatch', { query: view.query.trim() });
  } else if (total > 0) {
    els.overviewSub.textContent = t('overviewStats', {
      groups: state.groups.length,
      tabs: total
    });
  } else {
    els.overviewSub.textContent = t('overviewEmpty');
  }
  els.trashBadge.hidden = trashTotal === 0;
  els.trashBadge.textContent = String(trashTotal);

  // Empty states
  els.emptyState.hidden = !(state.groups.length === 0 && !hasQuery);
  els.noResults.hidden = !(hasQuery && visible.items.length === 0);
  els.noResultsText.textContent = hasQuery
    ? t('noResultsQuery', { query: view.query.trim() })
    : '';

  // Groups
  const fragment = document.createDocumentFragment();
  const query = view.query.trim();
  for (const item of visible.items) {
    fragment.append(renderGroup(item.group, item.tabs, { searching: hasQuery, query }));
  }
  els.groups.replaceChildren(fragment);

  if (els.trashDialog.open) renderTrashDialog();
}

function renderGroup(group, tabsToShow, { searching, query = '' }) {
  const collapsed = group.collapsed && !searching;
  const pinnedCount = group.tabs.filter((tab) => tab.pinned).length;
  const editable = view.editingGroupId === group.id;
  const card = node('article', {
    class: `group${collapsed ? ' collapsed' : ''}`,
    dataset: { groupId: group.id }
  });

  const chevron = node('button', {
    class: 'icon-btn chevron',
    type: 'button',
    title: collapsed ? t('expandGroup') : t('collapseGroup'),
    'aria-label': collapsed ? t('expandGroup') : t('collapseGroup'),
    'aria-expanded': String(!collapsed)
  }, iconSpan('chevron'));
  chevron.addEventListener('click', () => {
    void runButtonAction(chevron, async () => {
      await send('toggleCollapse', { groupId: group.id });
    });
  });

  let titleRow;
  if (editable) {
    const input = node('input', {
      class: 'title-input',
      type: 'text',
      maxlength: '120',
      placeholder: t('groupNamePlaceholder'),
      value: localizeDataLabel(group.title),
      'aria-label': t('groupNameAria')
    });
    let finished = false;
    const finish = async (save) => {
      if (finished) return;
      finished = true;
      const value = input.value;
      view.editingGroupId = null;
      if (!save || cleanGroupTitle(value) === group.title) {
        render();
        return;
      }
      try {
        await send('renameGroup', { groupId: group.id, title: value });
      } catch (error) {
        showToast(errorMessage(error), { tone: 'error' });
        render();
      }
    };
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        finished = true;
        view.editingGroupId = null;
        render();
      }
    });
    input.addEventListener('blur', () => void finish(true));
    titleRow = node('div', { class: 'group-title-row' }, input);
  } else {
    const titleText = group.title
      ? localizeDataLabel(group.title)
      : t('dataUntitledGroup');
    const titleContent = renderHighlightedText(titleText, query);
    const titleButton = node('button', {
      class: 'group-title-btn',
      type: 'button',
      title: t('renameGroupTitle')
    }, group.title ? titleContent : node('span', { class: 'untitled' }, titleContent));
    titleButton.addEventListener('click', () => startRename(group.id));
    titleRow = node(
      'div',
      { class: 'group-title-row' },
      titleButton,
      group.locked ? node('span', { class: 'group-badge' }, t('locked')) : null
    );
  }

  const metaParts = [
    t('tabsCount', { count: group.tabs.length }),
    t('createdAt', { date: formatDate(group.createdAt) })
  ];
  if (pinnedCount > 0) metaParts.push(t('pinnedCount', { count: pinnedCount }));
  const heading = node(
    'div',
    { class: 'group-heading' },
    titleRow,
    node('p', { class: 'group-meta' }, metaParts.join(' · '))
  );

  const hasRestorable = group.tabs.some((tab) => isRestorableUrl(tab.url));
  const restoreButton = node('button', {
    class: 'icon-btn group-restore-btn',
    type: 'button',
    disabled: !hasRestorable,
    'aria-label': t('restoreGroup'),
    title: t('restoreGroup')
  }, iconSpan('restore'));
  restoreButton.addEventListener('click', () => {
    void runButtonAction(restoreButton, async () => {
      const result = await send('restoreGroup', { groupId: group.id });
      if (result.restored === 0) {
        showToast(t('noRestorableTabs'));
        return;
      }
      let message = t('restoredCount', { count: result.restored });
      if (result.kept > 0) {
        message += t('restoredKeptSuffix', { count: result.kept });
      }
      showToast(message);
    });
  });

  const lockButton = node('button', {
    class: `icon-btn${group.locked ? ' is-active' : ''}`,
    type: 'button',
    title: group.locked ? t('unlockGroup') : t('lockGroup'),
    'aria-label': group.locked ? t('unlockGroup') : t('lockGroup'),
    'aria-pressed': String(group.locked)
  }, iconSpan(group.locked ? 'lock' : 'unlock'));
  lockButton.addEventListener('click', () => {
    void runButtonAction(lockButton, async () => {
      const result = await send('toggleLock', { groupId: group.id });
      showToast(result.locked
        ? t('lockedToast')
        : t('unlockedToast'));
    });
  });

  const deleteButton = node('button', {
    class: 'icon-btn is-danger',
    type: 'button',
    title: t('deleteGroup'),
    'aria-label': t('deleteGroup')
  }, iconSpan('trash'));
  deleteButton.addEventListener('click', () => {
    void runButtonAction(deleteButton, async () => {
      const result = await send('deleteGroup', { groupId: group.id });
      showDeleteUndoToast(t('movedTabsToTrash', { count: result.tabCount }), result.trashId);
    });
  });

  const actions = node(
    'div',
    { class: 'group-actions' },
    restoreButton,
    lockButton,
    deleteButton
  );

  card.append(node('header', { class: 'group-head' }, chevron, heading, actions));

  if (collapsed) {
    card.append(node('p', { class: 'group-collapsed-note' }, t('collapsedNote', { count: group.tabs.length })));
    return card;
  }

  const list = node('ol', { class: 'tabs', 'aria-label': group.title || t('dataUntitledGroup') });
  for (const tab of tabsToShow) list.append(renderTab(group, tab, { query }));
  attachDropTarget(card, list, group);
  card.append(list);
  return card;
}

function renderTab(group, tab, { query = '' } = {}) {
  const li = node('li', {
    class: `tab${tab.pinned ? ' pinned' : ''}`,
    dataset: { tabId: tab.id, groupId: group.id },
    draggable: 'true'
  });

  const tabTitle = localizeDataLabel(tab.title);
  li.append(node('span', {
    class: 'drag-handle',
    title: t('dragHint'),
    'aria-hidden': 'true'
  }, iconSpan('grip')));

  const favicon = node('span', { class: 'favicon', 'aria-hidden': 'true' }, iconSpan('globe'));
  const iconUrl = faviconUrl(tab.url);
  if (iconUrl) {
    const image = node('img', {
      src: iconUrl,
      alt: '',
      width: '16',
      height: '16',
      loading: 'lazy',
      decoding: 'async',
      referrerpolicy: 'no-referrer'
    });
    image.addEventListener('error', () => image.remove());
    favicon.append(image);
  }

  const titleButton = node('button', {
    class: 'tab-title',
    type: 'button'
  }, renderHighlightedText(tabTitle, query));
  titleButton.addEventListener('click', () => {
    void runButtonAction(titleButton, async () => {
      const result = await send('restoreTab', { groupId: group.id, tabId: tab.id });
      if (result.kept) {
        showToast(group.locked
          ? t('restoredLocked')
          : t('restoredPinned'));
      } else {
        showToast(result.groupRemoved ? t('restoredGroupCleared') : t('restoredTab'));
      }
    });
  });

  const urlDisplay = view.state?.settings?.urlDisplay || 'full';
  const urlText = displayUrl(tab.url, urlDisplay);
  const urlRow = urlText
    ? node('div', { class: `tab-url-row${urlDisplay === 'full' ? ' is-full' : ''}` },
      node('span', { class: 'tab-url' }, renderHighlightedText(urlText, query)))
    : null;
  const main = node('div', { class: 'tab-main' }, titleButton, urlRow);

  const editButton = node('button', {
    class: 'icon-btn tab-edit-btn',
    type: 'button',
    title: t('editTabTooltip'),
    'aria-label': t('editTabTooltip')
  }, iconSpan('edit'));
  editButton.addEventListener('click', () => {
    openTabEditDialog(group.id, tab);
  });

  const pinButton = node('button', {
    class: `icon-btn pin-button${tab.pinned ? ' is-active' : ''}`,
    type: 'button',
    title: tab.pinned ? t('unpinTab') : t('pinTab'),
    'aria-label': tab.pinned ? t('unpinTab') : t('pinTab'),
    'aria-pressed': String(tab.pinned)
  }, iconSpan(tab.pinned ? 'pin' : 'pinOutline'));
  pinButton.addEventListener('click', () => {
    void runButtonAction(pinButton, async () => {
      const result = await send('togglePinTab', { groupId: group.id, tabId: tab.id });
      showToast(result.pinned ? t('pinnedToast') : t('unpinnedToast'));
    });
  });

  const removeButton = node('button', {
    class: 'icon-btn is-danger',
    type: 'button',
    title: t('deleteTab'),
    'aria-label': t('deleteTab')
  }, iconSpan('x'));
  removeButton.addEventListener('click', () => {
    void runButtonAction(removeButton, async () => {
      const result = await send('deleteTab', { groupId: group.id, tabId: tab.id });
      showDeleteUndoToast(t('movedTabToTrash'), result.trashId);
    });
  });

  const actions = node('div', { class: 'tab-actions' }, editButton, pinButton, removeButton);
  li.append(favicon, main, actions);
  attachDragSource(li, group, tab);
  return li;
}

// ---------------------------------------------------------------------------
// Rename
// ---------------------------------------------------------------------------

function startRename(groupId) {
  if (view.editingGroupId === groupId) return;
  view.editingGroupId = groupId;
  render();
  requestAnimationFrame(() => {
    const input = els.groups.querySelector('.title-input');
    if (input) {
      input.focus();
      input.select();
    }
  });
}

// ---------------------------------------------------------------------------
// Drag & drop (pointer affordance; every action also has regular buttons)
// ---------------------------------------------------------------------------

let tabDropPlaceholder = null;
let groupDropPlaceholder = null;

function getTabDropPlaceholder() {
  if (!tabDropPlaceholder) {
    tabDropPlaceholder = node('li', { class: 'tab-drop-placeholder', 'aria-hidden': 'true' });
  }
  return tabDropPlaceholder;
}

function ensureGroupDropPlaceholder() {
  if (!groupDropPlaceholder) {
    groupDropPlaceholder = node('div', { class: 'group-drop-placeholder', 'aria-hidden': 'true' });
  }
  if (groupDropPlaceholder.parentElement !== els.groups) els.groups.append(groupDropPlaceholder);
  return groupDropPlaceholder;
}

function clearDropMarks() {
  if (tabDropPlaceholder) tabDropPlaceholder.remove();
  if (groupDropPlaceholder) groupDropPlaceholder.remove();
  for (const list of document.querySelectorAll('.tabs')) delete list.dataset.dropBefore;
}

function attachDragSource(li, group, tab) {
  li.addEventListener('dragstart', (event) => {
    if (view.editingGroupId) {
      event.preventDefault();
      return;
    }
    dragState = { groupId: group.id, tabId: tab.id, beforeGroupId: null };
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      try {
        event.dataTransfer.setData('text/plain', tab.url);
      } catch {
        // Some browsers require data; ignore failures for exotic URLs.
      }
    }
    requestAnimationFrame(() => li.classList.add('dragging'));
  });
  li.addEventListener('dragend', () => {
    li.classList.remove('dragging');
    dragState = null;
    clearDropMarks();
  });
}

function attachDropTarget(card, list, group) {
  const clearOnLeave = (event) => {
    if (!card.contains(event.relatedTarget)) {
      if (tabDropPlaceholder && tabDropPlaceholder.parentElement === list) tabDropPlaceholder.remove();
      delete list.dataset.dropBefore;
    }
  };

  const handleCardDrag = (event) => {
    if (!dragState) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (groupDropPlaceholder) groupDropPlaceholder.remove();

    const rows = [...list.querySelectorAll('.tab')].filter((row) => {
      return !(dragState.groupId === group.id && row.dataset.tabId === dragState.tabId);
    });
    let anchor = null;
    for (const row of rows) {
      const rect = row.getBoundingClientRect();
      if (event.clientY < rect.top + rect.height / 2) {
        anchor = row;
        break;
      }
    }
    const placeholder = getTabDropPlaceholder();
    if (anchor) {
      list.insertBefore(placeholder, anchor);
      list.dataset.dropBefore = anchor.dataset.tabId || '';
    } else {
      list.append(placeholder);
      list.dataset.dropBefore = '';
    }
  };
  card.addEventListener('dragenter', handleCardDrag);
  card.addEventListener('dragover', handleCardDrag);
  card.addEventListener('dragleave', clearOnLeave);
  card.addEventListener('drop', (event) => {
    if (!dragState) return;
    event.preventDefault();
    const drag = { ...dragState };
    const beforeTabId = list.dataset.dropBefore || null;
    dragState = null;
    clearDropMarks();
    delete list.dataset.dropBefore;
    void (async () => {
      try {
        await send('moveTab', {
          fromGroupId: drag.groupId,
          tabId: drag.tabId,
          toGroupId: group.id,
          beforeTabId
        });
      } catch (error) {
        showToast(errorMessage(error), { tone: 'error' });
      }
    })();
  });
}

async function moveDraggedTabToNewGroup(drag) {
  try {
    await send('moveTabToNewGroup', {
      fromGroupId: drag.groupId,
      tabId: drag.tabId,
      beforeGroupId: drag.beforeGroupId ?? null
    });
    showToast(t('groupCreated'));
  } catch (error) {
    showToast(errorMessage(error), { tone: 'error' });
  }
}

function handleOutsideDragOver(event) {
  if (!dragState) return;
  if (event.target instanceof Element && event.target.closest('.group')) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
  if (tabDropPlaceholder) tabDropPlaceholder.remove();
  for (const list of document.querySelectorAll('.tabs')) delete list.dataset.dropBefore;

  const cards = [...els.groups.querySelectorAll(':scope > .group')];
  if (cards.length === 0) return;
  const groupsRect = els.groups.getBoundingClientRect();
  const rects = cards.map((card) => card.getBoundingClientRect());
  let index = cards.length;
  for (let i = 0; i < rects.length; i += 1) {
    if (event.clientY < rects[i].top + rects[i].height / 2) {
      index = i;
      break;
    }
  }
  dragState.beforeGroupId = cards[index]?.dataset.groupId || null;
  const line = ensureGroupDropPlaceholder();
  let y;
  if (index === 0) {
    y = rects[0].top - groupsRect.top - 5;
  } else if (index < cards.length) {
    y = (rects[index - 1].bottom + rects[index].top) / 2 - groupsRect.top;
  } else {
    y = rects[rects.length - 1].bottom - groupsRect.top + 7;
  }
  line.style.top = `${Math.round(y)}px`;
}

// ---------------------------------------------------------------------------
// Trash dialog
// ---------------------------------------------------------------------------

function openTrashDialog() {
  openModal(els.trashDialog);
  renderTrashDialog();
}

function closeTrashDialog() {
  closeModal(els.trashDialog);
}

function renderTrashDialog() {
  if (!view.state) return;
  const entries = view.state.trash;
  els.trashFootnote.textContent = entries.length > 0
    ? t('trashCount', { count: entries.length })
    : t('maxHundred');
  els.trashEmpty.disabled = entries.length === 0;

  const fragment = document.createDocumentFragment();
  if (entries.length === 0) {
    fragment.append(node('div', { class: 'trash-empty' },
      node('strong', {}, t('trashEmptyTitle')),
      t('trashEmptyDesc')
    ));
    els.trashList.replaceChildren(fragment);
    return;
  }

  for (const entry of entries) {
    const label = localizeDataLabel(trashEntryLabel(entry));
    const preview = entry.tabs.slice(0, 4).map((tab) => localizeDataLabel(tab.title)).join(' · ');
    const main = node('div', { class: 'trash-item-main' },
      node('h3', { class: 'trash-item-title', title: label }, label),
      node('p', { class: 'trash-item-meta' },
        t('trashMeta', { count: entry.tabs.length, date: formatDate(entry.deletedAt) })
          + (entry.kind === 'group' ? t('trashGroupSuffix') : '')
      ),
      node('p', { class: 'trash-item-preview' }, preview + (entry.tabs.length > 4 ? ' …' : ''))
    );

    const restoreButton = node('button', {
      class: 'trash-btn',
      type: 'button',
      title: t('restoreToList')
    }, iconSpan('restore'), node('span', {}, t('restore')));
    restoreButton.addEventListener('click', () => {
      void runButtonAction(restoreButton, async () => {
        const result = await send('restoreTrashEntry', { trashId: entry.id });
        showToast(t('restoredToList', { count: result.tabCount }));
      });
    });

    const deleteButton = node('button', {
      class: 'trash-btn danger',
      type: 'button',
      title: t('deleteForever')
    }, iconSpan('trash'), node('span', {}, t('deleteForeverButton')));
    deleteButton.addEventListener('click', () => {
      void runButtonAction(deleteButton, async () => {
        if (!window.confirm(t('confirmDeleteEntry', { count: entry.tabs.length }))) return;
        await send('deleteTrashEntry', { trashId: entry.id });
        showToast(t('deletedForever'));
      });
    });

    fragment.append(node('div', { class: 'trash-item' },
      main,
      node('div', { class: 'trash-item-actions' }, restoreButton, deleteButton)
    ));
  }
  els.trashList.replaceChildren(fragment);
}

function applySearch(value) {
  view.query = value;
  els.searchClear.hidden = value.length === 0;
  render();
}

function clearSearch() {
  els.search.value = '';
  applySearch('');
  els.search.focus();
}

// ---------------------------------------------------------------------------
// Keyboard shortcut labels and binding status
// ---------------------------------------------------------------------------

function renderShortcutRows() {
  renderShortcutList(els.shortcutList, {
    states: view.shortcutStates,
    ready: view.shortcutsReady,
    variant: 'hint'
  });
  const showGuide = view.shortcutsReady
    && (missingShortcutCount(view.shortcutStates) > 0 || view.shortcutGuideRequested);
  els.shortcutSettingsHint.hidden = !showGuide;
  els.shortcutSettingsBtn.hidden = !view.shortcutsReady;
}

async function refreshShortcutStates() {
  try {
    view.shortcutStates = await readShortcutStates();
    view.shortcutsReady = true;
  } catch {
    view.shortcutsReady = false;
  }
  renderShortcutRows();
}

function isTypingTarget(event) {
  const target = event.target;
  if (!(target instanceof Element)) return false;
  return target.closest('input, textarea, select, [contenteditable="true"], dialog[open]') !== null;
}

function handleDashboardKeydown(event) {
  if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  const typing = isTypingTarget(event);
  if (event.key === 'Escape' && (els.search.value || document.activeElement === els.search)) {
    if (typing && event.target !== els.search) return;
    if (els.search.value) {
      event.preventDefault();
      clearSearch();
    } else {
      els.search.blur();
    }
    return;
  }
  if (typing || event.key !== '/') return;
  event.preventDefault();
  els.search.focus();
  els.search.select();
}

function wireEvents() {
  els.search.addEventListener('input', () => applySearch(els.search.value));
  els.searchClear.addEventListener('click', clearSearch);
  els.noResultsClear.addEventListener('click', clearSearch);
  document.addEventListener('keydown', handleDashboardKeydown);
  els.shortcutSettingsBtn.addEventListener('click', () => {
    view.shortcutGuideRequested = true;
    renderShortcutRows();
    void openShortcutSettings().catch((error) => {
      showToast(errorMessage(error), { tone: 'error' });
    });
  });
  els.shortcutHint.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    view.shortcutGuideRequested = false;
    renderShortcutRows();
  });

  // Dropping a dragged tab anywhere outside a group card creates a new group.
  const groupsMain = els.groups.parentElement;
  groupsMain.addEventListener('dragenter', handleOutsideDragOver);
  groupsMain.addEventListener('dragover', handleOutsideDragOver);
  groupsMain.addEventListener('drop', (event) => {
    if (!dragState) return;
    if (event.target instanceof Element && event.target.closest('.group')) return;
    event.preventDefault();
    const drag = { ...dragState };
    dragState = null;
    clearDropMarks();
    void moveDraggedTabToNewGroup(drag);
  });

  els.btnTrash.addEventListener('click', openTrashDialog);
  els.trashClose.addEventListener('click', closeTrashDialog);
  closeModalOnBackdrop(els.trashDialog, closeTrashDialog);
  els.trashEmpty.addEventListener('click', () => {
    void (async () => {
      await runButtonAction(els.trashEmpty, async () => {
        if (!window.confirm(t('confirmEmptyTrash'))) return;
        const result = await send('emptyTrash');
        showToast(t('emptiedTrash', {
          entries: result.removedEntries,
          tabs: result.removedTabs
        }));
      });
      // runButtonAction re-enables its button in `finally`; the trash state is
      // authoritative, so re-apply the disabled state after the action ends.
      if (els.trashDialog.open) renderTrashDialog();
    })();
  });

  els.btnSponsor.addEventListener('click', openSponsorDialog);
  els.sponsorClose.addEventListener('click', closeSponsorDialog);
  els.sponsorWechatTab.addEventListener('click', () => toggleSponsorMethod('wechat'));
  els.sponsorAlipayTab.addEventListener('click', () => toggleSponsorMethod('alipay'));
  closeModalOnBackdrop(els.sponsorDialog, closeSponsorDialog);

  els.tabEditForm.addEventListener('submit', (event) => {
    event.preventDefault();
    void submitTabEdit();
  });
  els.tabEditClose.addEventListener('click', closeTabEditDialog);
  els.tabEditCancel.addEventListener('click', closeTabEditDialog);
  els.tabEditDialog.addEventListener('cancel', (event) => {
    if (tabEditBusy) event.preventDefault();
  });
  els.tabEditDialog.addEventListener('close', () => {
    tabEditTarget = null;
    hideTabEditError();
  });
  closeModalOnBackdrop(els.tabEditDialog, closeTabEditDialog);

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    const nextState = sanitizeState(changes[STORAGE_KEY].newValue, Date.now());
    const languageChanged = applyLanguageSetting(nextState.settings.language);
    view.state = nextState;
    if (languageChanged) {
      localizeDocument();
      updateVersionTitle();
      renderShortcutRows();
    }
    if (view.editingGroupId && !view.state.groups.some((group) => group.id === view.editingGroupId)) {
      view.editingGroupId = null;
    }
    render();
  });

  window.addEventListener('focus', () => {
    void refreshShortcutStates();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void refreshShortcutStates();
  });
}

async function loadInitialState() {
  try {
    const result = await send('getState');
    applyLanguageSetting(result.state.settings.language);
    localizeDocument();
    updateVersionTitle();
    renderShortcutRows();
    view.state = result.state;
    hideErrorBanner();
    render();
  } catch (error) {
    showErrorBanner(t('loadDataFailed', { detail: errorMessage(error) }));
  }
}

function updateVersionTitle() {
  els.appVersion.title = RELEASE.commitId && RELEASE.commitId !== 'dev'
    ? t('versionCommit', { version: RELEASE.version, commit: RELEASE.commitId })
    : t('sourceRepo');
}

localizeDocument();
els.appVersion.textContent = RELEASE.version;
els.appVersion.href = RELEASE.commitUrl;
updateVersionTitle();
hydrateStaticIcons();
wireEvents();
renderShortcutRows();
void refreshShortcutStates();
void loadInitialState();
