import { renderQr } from './qr.js';

// GitHub Releases public distribution endpoint
export const RELEASE_ORIGIN = 'https://github.com';
export const RELEASE_PATH = '/overthinkercurious/hisaab-qitaab-releases/releases/latest/download/';
export const LOCAL_MANIFEST_URL = './latest.json';
export const MANIFEST_URL = 'https://raw.githubusercontent.com/overthinkercurious/hisaab-qitaab-releases/main/latest.json';
export const RELEASES_API_URL = 'https://api.github.com/repos/overthinkercurious/hisaab-qitaab-releases/releases/latest';
export const FALLBACK_URL = 'https://github.com/overthinkercurious/hisaab-qitaab-releases/releases/latest';

const TAG_VERSION_RE = /^v?([0-9.]+)\.([0-9]+)$/;
const BODY_SHA_RE = /SHA-256 Checksum\*\*:\s*`([a-fA-F0-9]{64})`/;

export function validateRelease(data) {
  if (!data || !Number.isSafeInteger(data.version_code) || data.version_code < 1) throw new Error('Invalid release version');
  const url = new URL(data.apk_url);
  if (url.origin !== RELEASE_ORIGIN || url.pathname !== `${RELEASE_PATH}Hisaab-Qitaab-${data.version_code}.apk` || url.search || url.hash) throw new Error('Unexpected APK URL');
  if (!Number.isSafeInteger(data.size_bytes) || data.size_bytes < 1 || !/^[a-f0-9]{64}$/.test(data.sha256)) throw new Error('Missing download verification details');
  if (typeof data.version_name !== 'string' || !data.version_name.trim() || !Number.isFinite(Date.parse(data.created_at))) throw new Error('Invalid release details');
  return data;
}

export function parseGitHubRelease(dto) {
  if (!dto || dto.draft || dto.prerelease || typeof dto.tag_name !== 'string') {
    throw new Error('Invalid GitHub release payload');
  }
  const tagMatch = TAG_VERSION_RE.exec(dto.tag_name.trim());
  if (!tagMatch) throw new Error('Unexpected release tag');
  const version_name = tagMatch[1];
  const version_code = Number(tagMatch[2]);
  const expectedName = `Hisaab-Qitaab-${version_code}.apk`;
  const asset = Array.isArray(dto.assets)
    ? dto.assets.find(a => a && a.name === expectedName) ||
      dto.assets.find(a => a && typeof a.name === 'string' && a.name.toLowerCase().endsWith('.apk'))
    : null;
  if (!asset) throw new Error('Missing APK asset');
  const shaFromDigest = typeof asset.digest === 'string'
    ? asset.digest.replace(/^sha256:/i, '').toLowerCase()
    : '';
  const shaFromBody = typeof dto.body === 'string'
    ? (BODY_SHA_RE.exec(dto.body)?.[1] || '').toLowerCase()
    : '';
  return validateRelease({
    version_code,
    version_name,
    apk_url: `${RELEASE_ORIGIN}${RELEASE_PATH}Hisaab-Qitaab-${version_code}.apk`,
    size_bytes: asset.size,
    sha256: shaFromDigest || shaFromBody,
    created_at: dto.published_at || dto.created_at,
    release_notes: `Official release for Hisaab Qitaab Android App (Build ${version_code}).`,
  });
}

export function pickLatestRelease(candidates) {
  let best = null;
  for (const candidate of candidates) {
    if (!candidate) continue;
    if (!best || candidate.version_code > best.version_code) {
      best = candidate;
    }
  }
  return best;
}

export async function fetchLatestRelease(fetchImpl = fetch, onCandidate = null) {
  const cacheBust = `t=${Date.now()}`;
  let best = null;
  const accept = candidate => {
    if (!best || candidate.version_code > best.version_code) {
      best = candidate;
      if (onCandidate) onCandidate(best);
    }
    return candidate;
  };
  const timeoutSignal = () => (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(8_000)
    : undefined);
  const sources = [
    async () => {
      const res = await fetchImpl(`${LOCAL_MANIFEST_URL}?${cacheBust}`, {
        cache: 'no-store',
        signal: timeoutSignal(),
      });
      if (!res.ok) throw new Error('Local manifest unavailable');
      return accept(validateRelease(await res.json()));
    },
    async () => {
      const res = await fetchImpl(`${MANIFEST_URL}?${cacheBust}`, {
        cache: 'no-store',
        signal: timeoutSignal(),
      });
      if (!res.ok) throw new Error('Raw manifest unavailable');
      return accept(validateRelease(await res.json()));
    },
    async () => {
      const res = await fetchImpl(RELEASES_API_URL, {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store',
        signal: timeoutSignal(),
      });
      if (!res.ok) throw new Error('GitHub Releases API unavailable');
      return accept(parseGitHubRelease(await res.json()));
    },
  ];
  await Promise.allSettled(sources.map(load => load()));
  if (!best) throw new Error('Release metadata is unavailable');
  return best;
}

if (typeof document !== 'undefined') {
  const byId = id => document.getElementById(id);
  let currentRelease;
  let pending = false;
  let downloadFeedbackTimer;

  function applyRelease(release) {
    currentRelease = release;
    byId('download-link').href = release.apk_url;
    byId('version').textContent = `v${release.version_name}`;
    byId('size').textContent = `${(release.size_bytes / 1024 / 1024).toFixed(1)} MB`;
    byId('release-date').textContent = `v${release.version_name} · ${new Intl.DateTimeFormat(undefined, { dateStyle: 'long' }).format(new Date(release.created_at))}`;
    byId('release-notes').textContent = release.release_notes?.trim() || 'No release notes were provided for this build.';
    byId('checksum').textContent = release.sha256;
    byId('technical-meta').textContent = `Build ${release.version_code} · com.hisaabqitaab.app`;
    byId('verification').hidden = false;
    byId('release-status').textContent = 'Latest release checked just now.';
    byId('release-status').classList.remove('error');
  }

  function applyFallback() {
    currentRelease = undefined;
    byId('download-link').href = FALLBACK_URL;
    byId('version').textContent = 'Latest Android release';
    byId('size').textContent = 'APK';
    byId('release-status').textContent = 'Release details are unavailable. The button opens GitHub Releases.';
    byId('release-status').classList.add('error');
    byId('release-date').textContent = 'Live release details are temporarily unavailable.';
    byId('release-notes').textContent = 'Please check back shortly for the latest release notes.';
    byId('verification').hidden = true;
  }

  async function refresh() {
    if (pending) return;
    pending = true;
    try {
      await fetchLatestRelease(fetch, applyRelease);
    } catch {
      // Never leave an old version pinned when a later refresh fails.
      applyFallback();
    } finally { pending = false; }
  }
  async function copy(button, value, original) {
    try {
      await navigator.clipboard.writeText(value);
      button.textContent = 'Copied!';
      setTimeout(() => { button.textContent = original; }, 2500);
    } catch { button.textContent = 'Copy unavailable in this browser'; }
  }
  const pageUrl = new URL('.', location.href).href;
  const qr = byId('qr-code');
  qr.src = 'data:image/svg+xml,' + encodeURIComponent(renderQr(pageUrl));
  byId('download-link').addEventListener('click', () => {
    const status = byId('release-status');
    status.classList.remove('error');
    status.textContent = 'Starting APK download…';
    clearTimeout(downloadFeedbackTimer);
    downloadFeedbackTimer = setTimeout(() => {
      if (document.hidden) return;
      status.textContent = '';
      status.append('Download started in your browser. Not seeing it? ');
      const link = document.createElement('a');
      link.href = FALLBACK_URL;
      link.target = '_blank';
      link.rel = 'noopener';
      link.textContent = 'Open release on GitHub ↗';
      status.append(link);
    }, 2500);
  });
  byId('share-link').addEventListener('click', event => copy(event.currentTarget, pageUrl, 'Copy page link ↗'));
  byId('copy-checksum').addEventListener('click', event => { if (currentRelease) copy(event.currentTarget, currentRelease.sha256, 'Copy checksum'); });
  refresh();
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
}
