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
 *   3. Free public bot APIs (config.downloader.freeApis) — GiftedTech,
 *      DavidCyril, Siputzx … tried top to bottom until one answers. This is
 *      what keeps songs working from cloud IPs, and no single wrapper
 *      server can break the command: one host down just means the next one.
 *   4. Songs only: JioSaavn (config.downloader.songApi) — free, no key,
 *      320 kbps MP3s by name.
 *
 * Every step fails gracefully into the next; the caller gets either media
 * bytes + title, or an error whose message says exactly what to do.
 */
const config = require('../config');
const { Ytdl, chooseFormat, SearchType } = require('@distube/ytdl-core');
const crypto = require('crypto'); // PoW solving for the Siputzx dedicated engine

// one shared instance — keeps YouTube session state (visitor data) warm
const yt = new Ytdl();

const YT_URL_RE = /^https?:\/\/((www\.)?(youtube\.com|youtu\.be))/i;

// the Siputzx dedicated engine binds its session to ip + user-agent, so every
// call of the PoW handshake must send this exact header
const YTDL_UA = 'DamzD/1.0 (WhatsApp bot; github.com/Layo-DamzD/DamzD)';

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
 * Step 3 — free public bot APIs (GiftedTech → DavidCyril → Siputzx …).
 * Every entry lives in config.downloader.freeApis; each one gets the YouTube
 * URL substituted for {url} and its JSON is scanned for the first media link
 * (covers result.download_url / data.dl / url / … shapes). One entry failing
 * (down, moved, rate-limited) just falls through to the next — the whole
 * point: no single wrapper server can break .song again.
 */
async function viaFreeApis(kind, ytUrl) {
  const list = Array.isArray(config.downloader?.freeApis) ? config.downloader.freeApis : [];
  const failures = [];
  for (const api of list) {
    const template = api?.[kind];
    if (!template) continue;
    const name = api.name || template;
    try {
      const full = template.includes('{url}')
        ? template.replace('{url}', encodeURIComponent(ytUrl))
        : `${template}${template.includes('?') ? '&' : '?'}url=${encodeURIComponent(ytUrl)}`;
      const res = await fetch(full, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(25000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        // a couple of APIs answer with a bare link instead of JSON
        if (/^https?:\/\//.test(text.trim())) json = { url: text.trim() };
        else throw new Error('not JSON');
      }
      const url = pluckMediaUrl(json);
      if (!url || !/^https?:\/\//i.test(url)) throw new Error('answer had no media link');
      const title =
        (typeof json?.result?.title === 'string' && json.result.title) ||
        (typeof json?.data?.title === 'string' && json.data.title) ||
        (typeof json?.title === 'string' && json.title) ||
        '';
      return { url, title, via: name };
    } catch (e) {
      failures.push(`${name}: ${e.message}`);
    }
  }
  throw new Error(failures.length ? failures.join(' · ') : 'no free APIs configured');
}

/**
 * Siputzx's dedicated YouTube engine (youtubedl.siputzx.my.id). Open-source
 * Rust service (github.com/siputzx/youtubedl, MIT): ffmpeg + YouTube cookies
 * on their side, and instead of an apikey every client solves a tiny
 * Proof-of-Work hash (difficulty usually 1 → a handful of sha256 tries).
 * The session binds ip + user-agent + url + type, so all three handshake
 * calls share one fixed User-Agent. Routes are literally named after an
 * Indonesian joke: /akumaudownload issues the challenge, /cekpunyaku verifies
 * it and mints the pow_session cookie. Status: protocol live-verified
 * 2026-11-29 (end to end), but their extraction backend is broken that day
 * ("All format attempts failed" on every video — matches their own status
 * page incident), so this step sits behind config.downloader.siputzxYtdl
 * and stays disabled until they fix it. Re-test: scripts/test-siputzx-ytdl.js
 */
async function viaSiputzxYtdl(kind, ytUrl) {
  const cfg = config.downloader?.siputzxYtdl || {};
  if (!cfg.enabled) throw new Error('disabled in config (downloader.siputzxYtdl.enabled)');
  const type = kind === 'video' ? 'video' : 'audio';
  const H = { 'content-type': 'application/json', 'user-agent': YTDL_UA, accept: 'application/json' };

  const ch = await fetch(`${cfg.host}/akumaudownload`, {
    method: 'POST', headers: H, body: JSON.stringify({ url: ytUrl, type }), signal: AbortSignal.timeout(30000),
  });
  if (!ch.ok) throw new Error(`challenge HTTP ${ch.status}`);
  const { challenge, difficulty } = await ch.json();
  if (!challenge) throw new Error('no challenge issued');
  // solve sha256(challenge + nonce) hex prefix "0" × difficulty
  const prefix = '0'.repeat(Math.max(1, difficulty || 1));
  let nonce = '';
  for (let n = 0; n < 50000000; n++) {
    if (crypto.createHash('sha256').update(challenge + String(n)).digest('hex').startsWith(prefix)) { nonce = String(n); break; }
  }
  if (!nonce) throw new Error(`PoW too hard (difficulty ${difficulty})`);

  const vr = await fetch(`${cfg.host}/cekpunyaku`, {
    method: 'POST', headers: H, body: JSON.stringify({ url: ytUrl, type, nonce }), signal: AbortSignal.timeout(30000),
  });
  if (!vr.ok) throw new Error(`verify HTTP ${vr.status}`);
  const cookie = (vr.headers.get('set-cookie') || '').split(';')[0];
  if (!cookie.startsWith('pow_session=')) throw new Error('no pow_session cookie issued');

  let task = null;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, i === 0 ? 1500 : 3000));
    const dr = await fetch(`${cfg.host}/download?url=${encodeURIComponent(ytUrl)}&type=${type}`, {
      headers: { cookie, 'user-agent': YTDL_UA, accept: 'application/json' }, signal: AbortSignal.timeout(30000),
    });
    task = await dr.json().catch(() => null);
    if (!task) continue;
    if (task.status === 'failed') throw new Error(task.error || 'task failed');
    if (task.status === 'completed' && task.fileUrl) {
      const url = cfg.host + task.fileUrl;
      const h = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(30000) });
      if (!h.ok) throw new Error(`media file HTTP ${h.status}`);
      return { url, title: '', via: 'Siputzx ytdl' };
    }
  }
  throw new Error('timed out waiting for the task');
}

/**
 * Step 4 (songs only) — JioSaavn by name, no key, no YouTube. Points at the
 * saavn.dev-style API; if that host is down/renamed, set
 * config.downloader.songApi to any compatible base URL.
 */
async function songViaSaavn(query) {
  const base = config.downloader?.songApi;
  if (!base) throw new Error('no song api configured');
  const res = await fetch(`${base}/search/songs?query=${encodeURIComponent(query)}&limit=10`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`song api answered HTTP ${res.status}`);
  const json = await res.json();
  const results = json?.data?.results || json?.results || [];
  if (!results.length) throw new Error(`no song found for "${query}"`);
  // search engines love karaoke/instrumental rereleases — if that's ALL the
  // catalog has for this query (the real track just isn't on JioSaavn), say
  // so instead of silently sending a karaoke cover
  const clean = results.filter((s) => !/instrumental|karaoke/i.test(s.name || ''));
  if (!clean.length) throw new Error(`only cover/karaoke versions found for "${query}" — the original isn't on JioSaavn`);
  const song = clean[0];
  const urls = song.downloadUrl || song.download_url || [];
  const best = urls.filter((u) => (u.quality || '').startsWith('320')).pop() || urls[urls.length - 1];
  const link = best?.link || best?.url;
  if (!link) throw new Error('song api returned no download link');
  const artist = song.artists?.primary?.map((a) => a.name).filter(Boolean).join(', ');
  return { url: link, title: artist ? `${song.name} — ${artist}` : String(song.name || query) };
}

module.exports = { yt, chooseFormat, SearchType, findOnYouTube, viaCustomApi, viaFreeApis, viaSiputzxYtdl, songViaSaavn, pluckMediaUrl };
