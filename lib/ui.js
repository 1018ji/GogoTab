// Small browser-page helpers shared by the dashboard and options pages.

import { errorText, t } from './i18n.js';

export const $ = (id) => document.getElementById(id);

export function errorMessage(error) {
  return errorText(error, 'errOperationFailed');
}

/** Send a message to the service worker and unwrap its `{ ok, ... }` reply. */
export async function send(type, payload = {}) {
  let response;
  try {
    response = await chrome.runtime.sendMessage({ type, ...payload });
  } catch (error) {
    throw new Error(error?.message || t('errBackgroundUnavailable'));
  }
  if (!response) throw new Error(t('errBackgroundNoResponse'));
  if (!response.ok) throw new Error(response.error || t('errOperationFailed'));
  return response;
}
