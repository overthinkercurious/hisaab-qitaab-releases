import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  validateRelease,
  parseGitHubRelease,
  fetchLatestRelease,
  RELEASE_ORIGIN,
  RELEASE_PATH,
  FALLBACK_URL,
  LOCAL_MANIFEST_URL,
  MANIFEST_URL,
  RELEASES_API_URL,
} from './app.js';
import { renderQr } from './qr.js';

const release = { version_code: 76, version_name: '0.4.0.76', apk_url: `${RELEASE_ORIGIN}${RELEASE_PATH}Hisaab-Qitaab-76.apk`, size_bytes: 9000000, sha256: 'a'.repeat(64), created_at: '2026-10-13T04:04:36Z' };
test('accepts a complete current release without hardcoding its version', () => {
  assert.equal(validateRelease(release).version_code, 76);
  assert.equal(validateRelease({ ...release, version_code: 108, apk_url: `${RELEASE_ORIGIN}${RELEASE_PATH}Hisaab-Qitaab-108.apk` }).version_code, 108);
});
test('rejects external, executable and mismatched release URLs', () => {
  for (const apk_url of ['javascript:alert(1)', 'https://example.com/app.apk', `${RELEASE_ORIGIN}${RELEASE_PATH}Hisaab-Qitaab-75.apk`, release.apk_url + '?redirect=bad']) assert.throws(() => validateRelease({ ...release, apk_url }));
});
test('rejects incomplete or corrupt metadata instead of displaying misleading details', () => {
  for (const change of [{ size_bytes: 0 }, { sha256: 'bad' }, { created_at: 'invalid' }, { version_code: -1 }, { version_name: '' }]) assert.throws(() => validateRelease({ ...release, ...change }));
});
test('parses GitHub Releases API payload using asset digest or body checksum', () => {
  const apiRelease = parseGitHubRelease({
    tag_name: 'v0.4.0.113',
    draft: false,
    prerelease: false,
    published_at: '2026-12-10T18:30:02.896Z',
    assets: [{ name: 'Hisaab-Qitaab-113.apk', size: 8180664, digest: `sha256:${'b'.repeat(64)}` }],
  });
  assert.equal(apiRelease.version_code, 113);
  assert.equal(apiRelease.version_name, '0.4.0');
  assert.equal(apiRelease.apk_url, `${RELEASE_ORIGIN}${RELEASE_PATH}Hisaab-Qitaab-113.apk`);
  assert.equal(apiRelease.sha256, 'b'.repeat(64));
});
test('fetchLatestRelease falls back across local manifest and GitHub API and picks newest build', async () => {
  const seen = [];
  const fakeFetch = async url => {
    seen.push(url);
    if (url.startsWith(MANIFEST_URL)) throw new Error('blocked');
    if (url.startsWith(LOCAL_MANIFEST_URL)) {
      return {
        ok: true,
        json: async () => ({ ...release, version_code: 112, apk_url: `${RELEASE_ORIGIN}${RELEASE_PATH}Hisaab-Qitaab-112.apk` }),
      };
    }
    if (url === RELEASES_API_URL) {
      return {
        ok: true,
        json: async () => ({
          tag_name: 'v0.4.0.113',
          draft: false,
          prerelease: false,
          published_at: '2026-12-10T18:30:02.896Z',
          assets: [{ name: 'Hisaab-Qitaab-113.apk', size: 8180664, digest: `sha256:${'c'.repeat(64)}` }],
        }),
      };
    }
    throw new Error(`unexpected ${url}`);
  };
  const chosen = await fetchLatestRelease(fakeFetch);
  assert.equal(chosen.version_code, 113);
  assert.equal(seen.length, 3);
});
test('fallback remains a valid releases page and QR is generated locally', () => {
  assert.equal(FALLBACK_URL, 'https://github.com/overthinkercurious/hisaab-qitaab-releases/releases/latest');
  const svg = renderQr('https://overthinkercurious.github.io/hisaab-qitaab-releases/');
  assert.match(svg, /<svg[^>]+viewBox/);
  assert.doesNotMatch(svg, /<script|(?:href|src)=["']https?:/);
});
