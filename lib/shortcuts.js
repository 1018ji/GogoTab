// The shortcut labels are fixed defaults; Chrome's actual binding state is
// queried separately so the UI can tell when a command needs to be bound.

import { t } from './i18n.js';

export const SHORTCUTS_PATH = 'chrome://extensions/shortcuts';

const SHORTCUT_DEFINITIONS = Object.freeze([
  {
    name: 'open-dashboard',
    labelKey: 'shortcutOpenPage',
    mac: Object.freeze(['⌘', '⇧', '6']),
    default: Object.freeze(['Alt', 'Shift', '1'])
  },
  {
    name: 'stash-window',
    labelKey: 'shortcutStashWindow',
    mac: Object.freeze(['⌘', '⇧', '7']),
    default: Object.freeze(['Alt', 'Shift', '2'])
  },
  {
    name: 'stash-current',
    labelKey: 'commandStashCurrent',
    mac: Object.freeze(['⌘', '⇧', '8']),
    default: Object.freeze(['Alt', 'Shift', '3'])
  }
]);

function platformName() {
  if (typeof navigator === 'undefined') return '';
  return navigator.userAgentData?.platform || navigator.platform || '';
}

export function isMacPlatform(platform = platformName()) {
  return /mac/i.test(platform);
}

/** Defaults shown in the UI; actual bindings are intentionally not displayed. */
export function shortcutTokens(name, mac = isMacPlatform()) {
  const definition = SHORTCUT_DEFINITIONS.find((item) => item.name === name);
  return definition ? definition[mac ? 'mac' : 'default'] : [];
}

function createShortcutRow(definition, {
  label,
  status = '',
  bound = null,
  variant = 'hint',
  mac = isMacPlatform()
} = {}) {
  const settings = variant === 'settings';
  const row = document.createElement(settings ? 'div' : 'span');
  row.className = settings ? 'shortcut-setting-row' : 'shortcut-item';
  row.dataset.command = definition.name;

  const keys = document.createElement('span');
  keys.className = 'shortcut-keys';
  const tokens = shortcutTokens(definition.name, mac);
  tokens.forEach((token, index) => {
    if (index > 0) {
      const separator = document.createElement('span');
      separator.className = 'shortcut-op';
      separator.textContent = '+';
      keys.append(separator);
    }
    const key = document.createElement('kbd');
    key.textContent = token;
    keys.append(key);
  });

  const labelEl = document.createElement('span');
  labelEl.className = settings ? 'shortcut-setting-label' : 'shortcut-action';
  labelEl.textContent = label;

  const statusEl = document.createElement('span');
  statusEl.className = 'shortcut-status';
  statusEl.hidden = bound == null;
  if (bound != null) {
    statusEl.classList.add(bound ? 'is-bound' : 'is-unbound');
    statusEl.textContent = status;
  }
  row.append(keys, labelEl, statusEl);
  return row;
}

/** Render every shortcut with its fixed default keys and optional binding status. */
export function renderShortcutList(container, {
  states = {},
  ready = false,
  variant = 'hint',
  mac = isMacPlatform()
} = {}) {
  container.replaceChildren(...SHORTCUT_DEFINITIONS.map((definition) => {
    const bound = states[definition.name];
    return createShortcutRow(definition, {
      label: t(definition.labelKey),
      bound: ready ? bound : null,
      status: ready ? t(bound ? 'shortcutBound' : 'shortcutUnbound') : '',
      variant,
      mac
    });
  }));
}

/** Read which commands have a non-empty binding in Chrome. */
export async function readShortcutStates() {
  const commands = await chrome.commands.getAll();
  const boundNames = new Set(commands
    .filter((command) => typeof command.shortcut === 'string' && command.shortcut.trim())
    .map((command) => command.name));
  return Object.fromEntries(SHORTCUT_DEFINITIONS
    .map(({ name }) => [name, boundNames.has(name)]));
}

export function missingShortcutCount(states) {
  return SHORTCUT_DEFINITIONS.filter(({ name }) => !states[name]).length;
}

export function openShortcutSettings() {
  return chrome.tabs.create({ url: SHORTCUTS_PATH });
}
