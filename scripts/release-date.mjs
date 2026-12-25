const UTC8_OFFSET_MS = 8 * 60 * 60 * 1000;

/** Return the UTC+8 calendar date as YYYYMMDD, regardless of the host timezone. */
export function utc8DateStamp(date = new Date()) {
  return new Date(date.getTime() + UTC8_OFFSET_MS)
    .toISOString()
    .slice(0, 10)
    .replaceAll('-', '');
}
