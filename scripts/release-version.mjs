// Release version helpers shared by the build script and tests.
// The user enters a three-part numeric version; the build adds UTC+8 date
// and the short commit as SemVer build metadata.

const MAX_CHROME_VERSION_PART = 65535;
const VERSION_PART_PATTERN = /^(0|[1-9]\d{0,4})$/;

function parseVersion(input) {
  if (typeof input !== 'string') return null;
  const parts = input.trim().replace(/^v/i, '').split('.');
  if (parts.length !== 3 || !parts.every((part) => VERSION_PART_PATTERN.test(part))) return null;
  const numbers = parts.map(Number);
  return numbers.every((part) => part <= MAX_CHROME_VERSION_PART) ? numbers : null;
}

/** Return a normalized Chrome-compatible version, or '' when invalid. */
export function normalizeReleaseVersion(input) {
  const parts = parseVersion(input);
  return parts ? parts.join('.') : '';
}

/** Compare two normalized release versions. */
export function compareReleaseVersions(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) throw new TypeError('Invalid release version');
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return Math.sign(a[index] - b[index]);
  }
  return 0;
}

/** Build the single version/tag string used by the extension and Release. */
export function buildReleaseTag(version, dateStamp, commit) {
  return `v${version}+${dateStamp}.${commit.slice(0, 7).toLowerCase()}`;
}
