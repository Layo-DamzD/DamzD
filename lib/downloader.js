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
 * Step 5 (songs only) — JioSaavn by name, no key, no YouTube. Points at the
 * saavn.dev-style API; if that host is down/renamed, set
 * config.downloader.songApi to any compatible base URL.
 */
// JioSaavn's search loves loose matches ("burna boy last last" → "Mera Na —
// …, Burna Boy"; "do me" → "Do You Love Me"; a knockoff "Minecraft" for C418):
// results that merely share an artist or one word. Sending the WRONG song is
// the worst way to fail, so each candidate must pass an honest-match test:
//   • its name is clearly the one asked for — every significant name token
//     appears in the YouTube title (one stray word tolerated for names of
//     3+ tokens, e.g. "Kesariya - Brahmastra Version"), and at least one
//     token genuinely matches;
//   • the artist matches too — every artist token appears in the title
//     ("Good Knight Productions" never appears in "C418 Sweden Minecraft").
// Diacritics are folded first so "Brahmāstra" stays one word.
const normTitle = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ') // drop bracketed tags like [Official Video]
    .replace(/\b(official|video|audio|lyrics?|music|song|full|hd|4k|feat\.?|ft\.?|remaster(ed)?)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
const titleTokens = (s) => new Set(normTitle(s).split(' ').filter((w) => w.length > 1));
async function songViaSaavn(query, expectTitle = '') {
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
  // keep only candidates whose name AND artist are genuinely the asked song
  const reference = expectTitle || query;
  const refT = titleTokens(reference);
  const passing = clean.filter((s) => {
    const artist = s.primaryArtists || (s.artists?.primary || []).map((a) => a.name).filter(Boolean).join(' ');
    const nameT = titleTokens(s.name);
    if (!nameT.size || ![...nameT].some((t) => refT.has(t))) return false;
    const outliers = [...nameT].filter((t) => !refT.has(t)).length;
    if (outliers > (nameT.size >= 3 ? 1 : 0)) return false;
    const artistT = titleTokens(artist);
    return [...artistT].every((t) => refT.has(t));
  });
  if (!passing.length) {
    throw new Error(`no honest match for "${reference}" on JioSaavn — closest was "${clean[0]?.name || '?'}" and it isn't the same song`);
  }
  const song = passing[0];
  const urls = song.downloadUrl || song.download_url || [];
  const best320 = urls.filter((u) => (u.quality || '').startsWith('320')).pop() || urls[urls.length - 1];
  const link = best320?.link || best320?.url;
  if (!link) throw new Error('song api returned no download link');
  const artist = song.artists?.primary?.map((a) => a.name).filter(Boolean).join(', ');
  return { url: link, title: artist ? `${song.name} — ${artist}` : String(song.name || query) };
}

/**
 * Step 6 (songs only) — Spotify via DavidCyril /spotifydl — LIVE-VERIFIED
 * 2026-11-29: the one international delivery that serves from datacenter
 * hosts. Their answer carries metadata (title/channel/duration) plus a
 * signed dlapi.app MP3 whose ranged GET returned audio/mpeg at 320 kbps.
 * Every YouTube path fails differently from a datacenter IP (their googlevideo
 * links are signed with ip=<their server>; their tunnels are Cloudflare-walled),
 * but Spotify delivery has no such lock.
 * Bridge name→Spotify-URL, in order:
 *   0. ANONYMOUS official search — every open.spotify.com embed page carries
 *      a working web-player token in its __NEXT_DATA__ JSON
 *      (.props.pageProps.state.settings.session.accessToken). Keyless, no
 *      account, no quota; api.spotify.com/v1/search then answers the
 *      canonical track URL. LIVE-VERIFIED 2026-11-29: "ariana grande bye" →
 *      the real Ariana track, and /spotifydl delivered it as 320kbps MP3.
 *      Tokens are rate-limited, so they are cached an hour and refetched on
 *      rejection (a fresh embed page minted a working token after a 429).
 *   1. DavidCyril /search/spotify (text param) — upstream has answered
 *      "try again later" since 2026-11-28; kept as fallback for when it
 *      recovers. The Free plan caps ALL davidcyril requests at 50/month per
 *      key; MONTHLY_LIMIT rotates to the next key.
 *   2. odesli (song.link) resolving the YouTube URL the caller already found
 *      — keys are request-only via their form (the user tried; none issued),
 *      and anonymous access answers 401 as of 2026-11-29.
 * A track picked by bridges 0/1 is checked against the YouTube title with
 * the same honest-match rule songViaSaavn uses; odesli needs no check (it
 * resolves the same recording by construction).
 */
// DavidCyril key pool — every dc_live_ key carries its own 50 requests/month
// cap and MONTHLY_LIMIT hits are common, so requests rotate across the keys
// in config.downloader.davidcyril.keys and burnt keys are skipped in-session.
const dcState = { keyIdx: 0 };
async function davidcyrilJson(path, timeout = 60000) {
  const dc = config.downloader?.davidcyril || {};
  const keys = Array.isArray(dc.keys) && dc.keys.length ? dc.keys : [dc.key].filter(Boolean);
  if (!dc?.base || !keys.length) throw new Error('no davidcyril config');
  let lastMsg = 'no keys';
  for (let i = 0; i < keys.length; i++) {
    const idx = (dcState.keyIdx + i) % keys.length;
    try {
      const res = await fetch(`${dc.base}${path}`, { headers: { 'X-API-Key': keys[idx], accept: 'application/json' }, signal: AbortSignal.timeout(timeout) });
      const j = await res.json().catch(() => null);
      if (j && (j.code === 'MONTHLY_LIMIT' || (res.status === 429 && /monthly limit/i.test(String(j.message || ''))))) {
        lastMsg = `key ${idx + 1}/${keys.length} monthly cap burnt`;
        continue; // rotate to the next key's fresh pool
      }
      if (j) { dcState.keyIdx = idx; return j; }
      lastMsg = `HTTP ${res.status} ${String(j?.message || j?.error || 'non-JSON').slice(0, 60)}`;
    } catch (e) { lastMsg = e.message; }
  }
  throw new Error(`davidcyril exhausted: ${lastMsg}`);
}
// Bridge 0 helpers — the anonymous web-player token is scraped from any
// track's embed page; minting one needs no account and works from
// datacenter IPs (only the /get_access_token endpoint is blocked, not this).
let spAnonToken = '';
let spAnonTokenAt = 0;
async function anonymousSpotifyToken(force = false) {
  if (!force && spAnonToken && Date.now() - spAnonTokenAt < 3600_000) return spAnonToken;
  const res = await fetch('https://open.spotify.com/embed/track/3rPtS4nfpy7PsARctAWpzd', { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', accept: 'text/html' }, signal: AbortSignal.timeout(20000) });
  const html = await res.text();
  const m = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('spotify embed page served no __NEXT_DATA__ (blocked?)');
  let tok = '';
  try { tok = JSON.parse(m[1])?.props?.pageProps?.state?.settings?.session?.accessToken || ''; } catch { /* keep empty */ }
  if (!tok) throw new Error('spotify embed page carried no anonymous token');
  spAnonToken = tok;
  spAnonTokenAt = Date.now();
  return tok;
}
// Token-overlap scoring keeps the search honest: the top hit for a two-word
// query is often a remix by a different artist, so title words count 2 and
// artist words 3, and edit-marked names are penalised HARD — Spotify results
// carry fake spam artists like "sped up nightcore", so the artist field is
// checked too (LIVE 2026-11-29: "burna boy last last" top-5 included a
// "Sped Up Version" credited to exactly such an artist).
function scoreSpotifyCandidate(track, qT) {
  const name = String(track?.name || '');
  const artistStr = (track?.artists || []).map((a) => a?.name || '').join(' ');
  const nameT = titleTokens(name);
  const artistT = titleTokens(artistStr);
  let score = 0;
  for (const t of nameT) if (qT.has(t)) score += 2;
  for (const t of artistT) if (qT.has(t)) score += 3;
  if (AUDIUS_EDIT.test(name) || AUDIUS_EDIT.test(artistStr)) score -= 2;
  return score;
}
async function anonymousSpotifySearch(query) {
  let lastMsg = 'unknown error';
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const tok = await anonymousSpotifyToken(attempt > 0);
      const res = await fetch(`https://api.spotify.com/v1/search?q=${encodeURIComponent(String(query).slice(0, 120))}&type=track&limit=8`, { headers: { authorization: `Bearer ${tok}`, accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      const j = await res.json().catch(() => null);
      const items = j?.tracks?.items || [];
      if (items.length) return items;
      if (j?.error?.status === 429) { lastMsg = 'anonymous search rate-limited (will retry with a fresh token)'; continue; }
      lastMsg = j?.error?.message || `HTTP ${res.status}`;
      break;
    } catch (e) { lastMsg = e.message; break; }
  }
  throw new Error(`anonymous spotify search: ${lastMsg}`);
}
async function songViaSpotify(query, ytUrl, expectTitle = '') {
  let trackUrl = null;
  let viaBridge = 'search';
  let candidates = []; // scored best-first — the guard vets them in order
  // Bridge 0 — anonymous official search (keyless, live 2026-11-29)
  try {
    const items = await anonymousSpotifySearch(query);
    const qT = titleTokens(query);
    candidates = items
      .map((t) => ({ url: t?.external_urls?.spotify || '', s: scoreSpotifyCandidate(t, qT) }))
      .filter((c) => c.url && /open\.spotify\.com\/track\//.test(c.url))
      .sort((a, b) => b.s - a.s);
    trackUrl = candidates[0]?.url || null;
  } catch { /* bridge 1 */ }
  // Bridge 1 — DavidCyril /search/spotify (upstream flaky since 2026-11-28)
  if (!trackUrl) {
    try {
      const j = await davidcyrilJson(`/search/spotify?text=${encodeURIComponent(query)}`, 40000);
      const m = j && JSON.stringify(j).match(/open\.spotify\.com\/(?:intl-[a-z]{2}\/)?track\/([A-Za-z0-9]{22})/);
      if (m) trackUrl = `https://open.spotify.com/track/${m[1]}`;
    } catch { /* bridge 2 */ }
  }
  // Bridge 2 — odesli with a key
  if (!trackUrl && config.downloader?.odesliKey && ytUrl) {
    try {
      const res = await fetch(`https://api.song.link/v1-alpha.1/links?url=${encodeURIComponent(ytUrl)}&key=${config.downloader.odesliKey}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(40000) });
      const j = await res.json().catch(() => null);
      const ent = j?.entitiesByUniqueId || {};
      const key = Object.keys(ent).find((k) => k.startsWith('spotify'));
      if (key) { trackUrl = ent[key].url; viaBridge = 'odesli'; }
    } catch { /* no bridge available */ }
  }
  if (!trackUrl) throw new Error('no spotify bridge available (anonymous search failed, DavidCyril upstream down and no odesli key)');
  // Candidates in score order — the guard vets each one; a remix that slips
  // through search ranking gets refused and the next candidate is tried
  // (each attempt costs one davidcyril request, so cap at two).
  const order = candidates.length ? candidates.slice(0, 2) : [{ url: trackUrl }];
  let guardErr = null;
  for (const cand of order) {
    const j2 = await davidcyrilJson(`/spotifydl?url=${encodeURIComponent(cand.url)}`, 90000);
    const dl = j2?.DownloadLink || (j2 && Object.values(j2).find((v) => typeof v === 'string' && /^https?:\/\//.test(v) && !/i\.scdn\.co|ytimg/.test(v)));
    if (!dl) throw new Error(j2?.message || 'spotifydl returned no download link');
    const name = [j2?.title, j2?.channel].filter(Boolean).join(' — ');
    if (viaBridge !== 'odesli' && expectTitle) {
      const refT = titleTokens(expectTitle);
      const nameT = titleTokens(j2?.title);
      const artistT = titleTokens(j2?.channel);
      const outliers = [...nameT].filter((t) => !refT.has(t)).length;
      const okName = nameT.size && [...nameT].some((t) => refT.has(t)) && outliers <= (nameT.size >= 3 ? 1 : 0);
      const okArtist = ![...artistT].some((t) => !refT.has(t));
      if (!okName || !okArtist) {
        guardErr = new Error(`spotify search returned "${name || '?'}" which isn't "${expectTitle}" — refusing to send the wrong song`);
        continue; // vet the next candidate instead
      }
    }
    return { url: dl, title: name || expectTitle || query, via: 'Spotify' };
  }
  throw guardErr || new Error('no spotify candidate passed the honest-match guard');
}

/**
 * Step 6 (songs only) — Audius — keyless decentralized music platform, the
 * home turf of phonk/electronic. LIVE-VERIFIED 2026-11-29: /v1/tracks/search
 * + /v1/tracks/{id}/stream?app_name= serve 320kbps MP3 with working ranged
 * GETs (HTTP 206) — no quota, no IP-lock, no key. It is a fan-upload
 * platform, so the honest match needs BOTH the title rule songViaSaavn uses
 * AND a duration check (±8s of the YouTube duration): "sped up"/"slowed"/
 * "remix"/"riddim" edits of the same song are everywhere, and a 151s riddim
 * cut must never ship for a 174s original ("Burna Boy - Last Last" case).
 */
const AUDIUS_HOSTS = ['https://api.audius.co', 'https://discoveryprovider.audius.co'];
const AUDIUS_EDIT = /\b(remix|edit|sped.?up|slowed|nightcore|reverb|bass.?boost(ed)?|riddim|cover|mixtape|vip|flip)\b|\blive\b/i;
async function songViaAudius(query, expectTitle = '', expectSeconds = 0) {
  const refT = titleTokens(expectTitle || query);
  const expectHasEdit = AUDIUS_EDIT.test(expectTitle || '');
  for (const host of AUDIUS_HOSTS) {
    try {
      const res = await fetch(`${host}/v1/tracks/search?query=${encodeURIComponent(String(query).slice(0, 120))}&app_name=DamzD`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(30000) });
      if (!res.ok) continue;
      const j = await res.json().catch(() => null);
      const tracks = j?.data || [];
      let best = null;
      for (const t of tracks) {
        const name = String(t.title || '');
        const nameT = titleTokens(name);
        if (!nameT.size || ![...nameT].some((x) => refT.has(x))) continue;
        const outliers = [...nameT].filter((x) => !refT.has(x)).length;
        if (outliers > (nameT.size >= 3 ? 1 : 0)) continue;
        if (!expectHasEdit && AUDIUS_EDIT.test(name)) continue;
        if (expectSeconds && t.duration && Math.abs(t.duration - expectSeconds) > 8) continue;
        const dist = Math.abs((t.duration || 0) - (expectSeconds || 0));
        if (!best || dist < Math.abs((best.duration || 0) - (expectSeconds || 0))) best = t;
      }
      if (!best) continue;
      const artist = best.user?.name ? ` — ${best.user.name}` : '';
      return { url: `${host}/v1/tracks/${best.id}/stream?app_name=DamzD`, title: `${best.title}${artist}`, via: 'Audius' };
    } catch { /* next host */ }
  }
  throw new Error('no honest match on Audius (originals only — edits/remixes are rejected)');
}

module.exports = { yt, chooseFormat, SearchType, findOnYouTube, viaCustomApi, viaFreeApis, viaSiputzxYtdl, songViaSaavn, songViaAudius, songViaSpotify, pluckMediaUrl };
