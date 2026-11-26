/**
 * DOWNLOADER PROVIDER CHAIN — the replacement for the dead NABEES API.
 *
 * Tried in order for every download:
 *   1. YOUR custom API (config.downloader.api) — paste any NABEES-style
 *      downloader endpoint here and it takes priority. Leave '' and it's
 *      skipped.
 *   2. YouTube direct (search works everywhere; the media stream needs a
 *      clean IP — your own phone/PC connection is fine, but most cloud
 *      hosts like Render get YouTube's "confirm you're not a bot" wall).
 *   3. Songs only: JioSaavn (config.downloader.songApi) — free, no key,
 *      320 kbps MP3s by name.
 *
 * Every step fails gracefully into the next; the caller gets either media
 * bytes + title, or an error whose message says exactly what to do.
 */
const config = require('../config');
const { Ytdl, chooseFormat, SearchType } = require('@distube/ytdl-core');

// one shared instance — keeps YouTube session state (visitor data) warm
const yt = new Ytdl();

const YT_URL_RE = /^https?:\/\/((www\.)?(youtube\.com|youtu\.be))/i;

/** "calm down by rema" or a YouTube URL → { url, title, lengthSeconds, info, infoError }.
 *  Search-by-name goes through YouTube's own search, which works from any IP.
 *  The full player lookup (info) is OPTIONAL: cloud IPs get bot-walled there,
 *  but the custom-API slot only needs url + title — so info may be null and
 *  the chain keeps working via your API instead of dying at lookup. */
async function findOnYouTube(query) {
  const q = String(query || '').trim();
  if (YT_URL_RE.test(q)) {
    try {
      const info = await yt.getInfo(q);
      return { url: q, title: info.videoDetails.title, lengthSeconds: Number(info.videoDetails.lengthSeconds) || 0, info, infoError: null };
    } catch (e) {
      return { url: q, title: '', lengthSeconds: 0, info: null, infoError: e };
    }
  }
  const results = await yt.search(q, { type: SearchType.Video, limit: 8 });
  const playable = results.filter((v) => !v.isLive && !v.isUpcoming);
  if (!playable.length) throw new Error(`no video found for "${q}" — try different words`);
  const top = playable[0];
  let info = null;
  let infoError = null;
  try {
    info = await yt.getInfo(top.url);
  } catch (e) {
    infoError = e; // bot-walled IP — the search summary still gives us url + title
  }
  return { url: top.url, title: top.title, lengthSeconds: top.lengthSeconds || 0, info, infoError };
}

/**
 * Step 1 — your custom downloader API (the NABEES slot).
 * config.downloader.api = { audio: 'https://…/ytmp3?url={url}', video: 'https://…/ytmp4?url={url}' }
 * The endpoint gets the YouTube URL substituted for {url} (or appended as ?url=).
 * The JSON answer is scanned for the first http(s) media link, which covers
 * the usual shapes ({ url }, { audio }, { result: { link } }, { downloadUrl } …).
 * If your API uses something exotic, tweak `pluckMediaUrl` below — one function.
 */
function pluckMediaUrl(obj, depth = 0) {
  if (depth > 5) return null;
  if (typeof obj === 'string') return /^https?:\/\//i.test(obj) ? obj : null;
  if (Array.isArray(obj)) {
    for (const v of obj) {
      const hit = pluckMediaUrl(v, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (obj && typeof obj === 'object') {
    // prefer obvious keys first
    for (const k of ['url', 'audio', 'video', 'link', 'downloadUrl', 'download_url', 'result', 'data', 'hd', 'sd', 'mp3', 'mp4']) {
      if (k in obj) {
        const hit = pluckMediaUrl(obj[k], depth + 1);
        if (hit) return hit;
      }
    }
    for (const v of Object.values(obj)) {
      const hit = pluckMediaUrl(v, depth + 1);
      if (hit) return hit;
    }
  }
  return null;
}

async function viaCustomApi(kind, ytUrl) {
  const endpoint = config.downloader?.api?.[kind];
  if (!endpoint) throw new Error('no custom api configured');
  const full = endpoint.includes('{url}')
    ? endpoint.replace('{url}', encodeURIComponent(ytUrl))
    : `${endpoint}${endpoint.includes('?') ? '&' : '?'}url=${encodeURIComponent(ytUrl)}`;
  const res = await fetch(full, { signal: AbortSignal.timeout(45000) });
  if (!res.ok) throw new Error(`custom api answered HTTP ${res.status}`);
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    // some APIs answer with a bare link
    if (/^https?:\/\//.test(text.trim())) return { url: text.trim(), title: '' };
    throw new Error('custom api did not answer with JSON');
  }
  const url = pluckMediaUrl(json);
  if (!url) throw new Error('custom api answer had no media link');
  const title = typeof json?.title === 'string' ? json.title : '';
  return { url, title };
}

/**
 * Step 3 (songs only) — JioSaavn by name, no key, no YouTube. Points at the
 * saavn.dev-style API; if that host is down/renamed, set
 * config.downloader.songApi to any compatible base URL.
 */
async function songViaSaavn(query) {
  const base = config.downloader?.songApi;
  if (!base) throw new Error('no song api configured');
  const res = await fetch(`${base}/search/songs?query=${encodeURIComponent(query)}`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`song api answered HTTP ${res.status}`);
  const json = await res.json();
  const results = json?.data?.results || json?.results || [];
  const song = results[0];
  if (!song) throw new Error(`no song found for "${query}"`);
  const urls = song.downloadUrl || song.download_url || [];
  const best = urls.filter((u) => (u.quality || '').startsWith('320')).pop() || urls[urls.length - 1];
  const link = best?.link || best?.url;
  if (!link) throw new Error('song api returned no download link');
  const artist = song.artists?.primary?.map((a) => a.name).filter(Boolean).join(', ');
  return { url: link, title: artist ? `${song.name} — ${artist}` : String(song.name || query) };
}

module.exports = { yt, chooseFormat, SearchType, findOnYouTube, viaCustomApi, songViaSaavn, pluckMediaUrl };
