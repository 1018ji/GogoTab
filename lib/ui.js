// Small browser-page helpers shared by the dashboard and options pages.

export const $ = (id) => document.getElementById(id);

export function errorMessage(error) {
  return error?.message || String(error ?? '') || '操作失败';
}

/** Send a message to the service worker and unwrap its `{ ok, ... }` reply. */
export async function send(type, payload = {}) {
  let response;
  try {
    response = await chrome.runtime.sendMessage({ type, ...payload });
  } catch (error) {
    throw new Error(error?.message || '无法连接扩展后台，请重新加载扩展后再试');
  }
  if (!response) throw new Error('扩展后台没有响应，请刷新本页后再试');
  if (!response.ok) throw new Error(response.error || '操作失败');
  return response;
}
