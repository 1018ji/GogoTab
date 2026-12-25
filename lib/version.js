// Development fallback. scripts/build-release.mjs replaces this module only
// inside the packaged build artifact.
export const RELEASE = Object.freeze({
  version: 'v0.0.0-dev',
  commitId: 'dev',
  commitUrl: 'https://github.com/1018ji/GogoTab/commits/main/'
});
