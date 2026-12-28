// Split text into original-case segments for the dashboard's <mark> rendering.
// User input is matched literally, never as HTML or a regular expression.

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function splitHighlight(text, query) {
  const value = String(text ?? '');
  const needle = String(query ?? '').trim();
  if (!value) return [];
  if (!needle) return [{ text: value, match: false }];

  const pattern = new RegExp(escapeRegExp(needle), 'gi');
  const parts = [];
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    const start = match.index;
    if (start > cursor) {
      parts.push({ text: value.slice(cursor, start), match: false });
    }
    parts.push({ text: match[0], match: true });
    cursor = start + match[0].length;
  }
  if (cursor < value.length) {
    parts.push({ text: value.slice(cursor), match: false });
  }
  return parts.length > 0 ? parts : [{ text: value, match: false }];
}
