// Spotify bridge — the keyless tier that unlocks western/afrobeats/game-OST
// songs the YouTube-tier sources cannot serve (verified live 2026-12-02:
// "ariana grande bye" → the real Ariana track, "burna boy last last" → the
// real Burna track, "kordhell murder in my mind" → Kordhell; all delivered
// as 320kbps MP3 from datacenter IPs).
//
// How it works, no key and no account:
//   1. every open.spotify.com embed page embeds a working web-player token
//      in its __NEXT_DATA__ JSON
//      (.props.pageProps.state.settings.session.accessToken) — minting one
//      needs no login and works from datacenter IPs (only the
//      /get_access_token endpoint is blocked);
//   2. api.spotify.com/v1/search then answers the canonical track URL;
//   3. the DavidCyril /spotifydl endpoint converts it to a direct MP3 link
//      (each key carries its own 50/month pool; burnt keys rotate away).
//
// Honesty guards, both live-proven: Spotify results carry remix traps ("Last
// Last - Sped Up Version" credited to fake artist "sped up nightcore"), so
// candidates are scored by title/artist token overlap with edit-marked names
// penalised HARD, the delivered title is guarded against the query, and a
// refused candidate falls through to the next best one.
const EMBED_URL = "https://open.spotify.com/embed/track/3rPtS4nfpy7PsARctAWpzd";
const SPOTIFY_API = "https://api.spotify.com/v1/search?type=track&limit=8&q=";
const BROWSER_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";

// The owner's DavidCyril pools — each dc_live_ key is its own 50/month quota
// and MONTHLY_LIMIT hits are common, so requests rotate across the keys.
// Override with DAVIDCYRIL_KEYS (comma-separated) without touching code.
const DEFAULT_DAVIDCYRIL_BASE = "https://apis.davidcyril.name.ng";
const DEFAULT_DAVIDCYRIL_KEYS = [
  "dc_live_u-ZhP1X_lbCYyWerQgOwmckkZtc_XOGg",
  "dc_live_KF6hoFr0_CHPHJ61ybtMep3FpnoVokS7",
  "dc_live_L5rCjPW56jo3kmcpERmxOkwg1lXcfkyQ"
];

function davidcyrilBase() {
  return String(process.env.DAVIDCYRIL_BASE || DEFAULT_DAVIDCYRIL_BASE).replace(/\/$/, "");
}

function davidcyrilKeys() {
  const fromEnv = String(process.env.DAVIDCYRIL_KEYS || "")
    .split(",")
    .map(key => key.trim())
    .filter(Boolean);
  return fromEnv.length ? fromEnv : DEFAULT_DAVIDCYRIL_KEYS;
}

// ---- the owner's Nabees hub (apis.nabeestech.com) ----
// The anonymous embed-token pool is IP-rate-limited (persistent 429 on
// Render, 2026-12-13) and the official developer credentials answer 403
// "Active premium subscription required" without Premium on the app owner's
// account (2026-12-14 live probe with valid creds). The hub's public shared
// key is the brand name itself (owner, 2026-12-19: "the api key is
// nabeestech") — it rides both the Spotify SEARCH and the track→MP3
// conversion on the hub's servers. Shapes are live-probed as of 2026-12-19
// and still parsed defensively: search currently answers count:0 (their
// extraction backend is down), download/spotify carries metadata only
// (downloadAvailable:false by design), youtube-mp3/aio flap — every rung
// falls through on anything unexpected so the ladder never dead-ends.
const NABEES_BASE = "https://apis.nabeestech.com/api/v1";

function nabeesKey() {
  // Public shared key by default; a personal key on NABEES_API_KEY overrides.
  return String(process.env.NABEES_API_KEY || "nabeestech").trim();
}

// Nabees search answers several wrapper shapes across releases; walk the
// usual suspects and normalise every hit into the Spotify-API track shape
// the scorer and the guard already speak. Live shape (2026-12-19): the
// tracks ride a top-level `results` array.
function nabeesTracksFromPayload(payload) {
  const buckets = [
    payload?.results,
    payload?.data?.results,
    payload?.data?.tracks?.items,
    payload?.data?.tracks,
    payload?.data,
    payload?.tracks?.items,
    payload?.tracks,
    payload?.result?.tracks?.items,
    payload?.result?.tracks,
    payload?.result,
    payload?.items
  ];
  for (const bucket of buckets) {
    if (!Array.isArray(bucket) || !bucket.length) continue;
    const items = bucket.map(entry => {
      if (!entry || typeof entry !== "object") return null;
      const url = String(entry?.external_urls?.spotify || entry?.url || entry?.link ||
        (entry?.id ? "https://open.spotify.com/track/" + entry.id : "")).trim();
      if (!/open\.spotify\.com\/track\//.test(url)) return null;
      const artist = Array.isArray(entry?.artists) && entry.artists.length
        ? String(entry.artists[0]?.name || "")
        : String(entry?.artist || entry?.artist_name || entry?.channel || "");
      return {
        name: String(entry?.name || entry?.title || ""),
        artists: [{ name: artist }],
        external_urls: { spotify: url }
      };
    }).filter(Boolean);
    if (items.length) return items;
  }
  throw new Error("nabees search returned no track list");
}

export async function nabeesSpotifySearch(query, apiKey, { fetchImpl } = {}) {
  const doFetch = fetchImpl || fetch;
  const response = await doFetch(
    NABEES_BASE + "/search/spotify?q=" + encodeURIComponent(query.slice(0, 120)) +
    "&apikey=" + encodeURIComponent(apiKey),
    { headers: { accept: "application/json" }, signal: AbortSignal.timeout(30000) }
  );
  if (!response.ok) throw new Error("nabees search HTTP " + response.status);
  const payload = await response.json().catch(() => null);
  if (!payload || payload.status === false || payload.success === false) {
    throw new Error(String(payload?.message || "nabees search refused the request"));
  }
  return nabeesTracksFromPayload(payload);
}

// The Nabees conversion rung — same role as DavidCyril /spotifydl, on the
// owner's own hub (tried first there). Falls back to the search candidate's
// title/artist when the payload omits them so the honest-match guard still
// has something to vet.
export async function nabeesSpotifyDl(trackUrl, apiKey, fallback = {}, { fetchImpl } = {}) {
  const doFetch = fetchImpl || fetch;
  const response = await doFetch(
    NABEES_BASE + "/download/spotify?url=" + encodeURIComponent(trackUrl) +
    "&apikey=" + encodeURIComponent(apiKey),
    { headers: { accept: "application/json" }, signal: AbortSignal.timeout(90000) }
  );
  if (!response.ok) throw new Error("nabees spotifydl HTTP " + response.status);
  const payload = await response.json().catch(() => null);
  if (!payload || payload.status === false || payload.success === false) {
    throw new Error(String(payload?.message || "nabees spotifydl refused the request"));
  }
  const data = payload?.data?.data || payload?.data || payload?.result || payload || {};
  // Live shape (2026-12-19): the endpoint is metadata + previews only —
  // downloadAvailable:false means no full-track file exists. Refuse honestly
  // instead of letting a thumbnail or a 30-second preview stand in for audio.
  if (payload?.downloadAvailable === false || data?.downloadAvailable === false) {
    throw new Error("nabees spotifydl carries no full-track file");
  }
  const medias = Array.isArray(data?.medias) ? data.medias : Array.isArray(data?.media) ? data.media : [];
  const audio = medias.find(item => String(item?.type || item?.mimeType || "").toLowerCase().includes("audio"));
  const download = audio?.url || data?.url || data?.downloadUrl || data?.download ||
    data?.audio || data?.link ||
    Object.values(data).find(value =>
      typeof value === "string" && /^https?:\/\//.test(value) &&
      !/i\.scdn\.co|ytimg|spotifycdn\.com|preview|thumb|image|\.jpe?g|\.png|\.webp/i.test(value)
    ) || "";
  if (!download) throw new Error("nabees spotifydl returned no download link");
  return {
    title: String(data?.title || data?.name || fallback.title || ""),
    channel: String(data?.channel || data?.artist || data?.artist_name || fallback.artist || ""),
    duration: Number(data?.duration || fallback.duration || 0),
    download: String(download)
  };
}

// Spotify search does not need the keys — only the final conversion does.
let keyIndex = 0;
let cachedToken = "";
let cachedTokenAt = 0;

const STOP_WORDS = new Set([
  "the", "a", "an", "and", "or", "of", "by", "feat", "ft", "with", "official",
  "video", "audio", "lyrics", "song", "music", "full", "hq"
]);

export function titleTokens(value) {
  return new Set(
    String(value || "")
      .toLowerCase()
      .replace(/\([^)]*\)/g, " ")
      .replace(/[^\p{L}\p{N}\s]/gu, " ")
      .split(/\s+/)
      .filter(token => token && !STOP_WORDS.has(token))
  );
}

// Edit traps ride the title OR the (often fake) artist name.
const VARIANT_MARKERS = /sped[\s-]?up|slowed|reverb|nightcore|remix|cover|karaoke|instrumental|8d|lofi|live\s?version|edit|hyper|mashup/i;

export function scoreSpotifyCandidate(track, queryTokens) {
  const name = String(track?.name || "");
  const artist = (track?.artists || []).map(entry => entry?.name || "").join(" ");
  const tokens = titleTokens(name);
  const artistTokens = titleTokens(artist);
  let score = 0;
  for (const token of tokens) if (queryTokens.has(token)) score += 2;
  for (const token of artistTokens) if (queryTokens.has(token)) score += 3;
  if (VARIANT_MARKERS.test(name) || VARIANT_MARKERS.test(artist)) score -= 2;
  return score;
}

// Scored best-first, ready for the guard to vet one by one. meta keeps the
// search-side name/artist so a conversion tier that omits them (Nabees)
// still hands the guard something honest to vet.
export function orderSpotifyCandidates(items, query) {
  const queryTokens = titleTokens(query);
  return (Array.isArray(items) ? items : [])
    .map(track => ({
      url: String(track?.external_urls?.spotify || ""),
      score: scoreSpotifyCandidate(track, queryTokens),
      meta: {
        title: String(track?.name || ""),
        artist: (track?.artists || []).map(entry => entry?.name || "").join(" "),
        duration: Number(track?.duration_ms || 0) / 1000
      }
    }))
    .filter(candidate => /open\.spotify\.com\/track\//.test(candidate.url))
    .sort((a, b) => b.score - a.score);
}

// The honest-match guard: the converted title+artist must share tokens with
// the query — a sped-up remix that slipped through ranking gets refused.
export function titleGuard(query, title, artist) {
  const queryTokens = titleTokens(query);
  const nameTokens = titleTokens(title);
  const artistTokens = titleTokens(artist);
  const shared = [...nameTokens].filter(token => queryTokens.has(token));
  if (!nameTokens.size || !shared.length) {
    return { ok: false, reason: `spotify delivered "${title || "?"}" which shares no title word with "${query}"` };
  }
  const outliers = [...nameTokens].filter(token => !queryTokens.has(token));
  if (nameTokens.size >= 3 && outliers.length > 1) {
    return { ok: false, reason: `spotify delivered "${title || "?"}" which is not "${query}"` };
  }
  if (VARIANT_MARKERS.test(String(title || "")) && !VARIANT_MARKERS.test(String(query || ""))) {
    return { ok: false, reason: `spotify delivered a variant ("${title}") of "${query}"` };
  }
  const alienArtist = [...artistTokens].some(token =>
    !queryTokens.has(token) && !VARIANT_MARKERS.test(token) && token.length > 3
  );
  if (alienArtist && artistTokens.size > 1) {
    return { ok: false, reason: `spotify credited "${artist || "?"}" — not the artist asked for ("${query}")` };
  }
  return { ok: true };
}

async function anonymousToken(force = false) {
  if (!force && cachedToken && Date.now() - cachedTokenAt < 3600_000) return cachedToken;
  const response = await fetch(EMBED_URL, {
    headers: { "user-agent": BROWSER_UA, accept: "text/html" },
    signal: AbortSignal.timeout(20000)
  });
  const html = await response.text();
  const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!match) throw new Error("spotify embed page served no __NEXT_DATA__ (blocked?)");
  let token = "";
  try {
    token = JSON.parse(match[1])?.props?.pageProps?.state?.settings?.session?.accessToken || "";
  } catch { /* keep empty */ }
  if (!token) throw new Error("spotify embed page carried no anonymous token");
  cachedToken = token;
  cachedTokenAt = Date.now();
  return token;
}

// Tokens are rate-limited: on a 429 a fresh embed page mints a fresh token.
async function anonymousSpotifySearch(query) {
  let lastMessage = "unknown error";
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const token = await anonymousToken(attempt > 0);
      const response = await fetch(SPOTIFY_API + encodeURIComponent(query.slice(0, 120)), {
        headers: { authorization: `Bearer ${token}`, accept: "application/json" },
        signal: AbortSignal.timeout(30000)
      });
      const payload = await response.json().catch(() => null);
      const items = payload?.tracks?.items || [];
      if (items.length) return items;
      if (payload?.error?.status === 429) {
        lastMessage = "anonymous search rate-limited";
        continue;
      }
      lastMessage = payload?.error?.message || `HTTP ${response.status}`;
      break;
    } catch (error) {
      lastMessage = error?.message || String(error);
      break;
    }
  }
  throw new Error("anonymous spotify search failed: " + lastMessage);
}

// ---- official search rung: free developer.spotify.com creds ----
// The anonymous embed-token pool is IP-rate-limited on datacenter hosts
// (2026-12-13 probe: persistently 429, retries did not lift it). With
// SPOTIFY_CLIENT_ID + SPOTIFY_CLIENT_SECRET (free, any Spotify account) the
// same /v1/search runs on a real app quota — client-credentials token, cached
// ~55 minutes of its 60. Anonymous search stays as the fallback rung.
let officialToken = "";
let officialTokenAt = 0;

export function officialCredentials() {
  const clientId = String(process.env.SPOTIFY_CLIENT_ID || "").trim();
  const clientSecret = String(process.env.SPOTIFY_CLIENT_SECRET || "").trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

// Test hook: reset the module token caches so tests are order-independent.
export function resetSpotifyCachesForTest() {
  officialToken = "";
  officialTokenAt = 0;
  cachedToken = "";
  cachedTokenAt = 0;
}

async function officialTokenFetch(fetchImpl) {
  if (officialToken && Date.now() - officialTokenAt < 3300_000) return officialToken;
  const { clientId, clientSecret } = officialCredentials();
  const response = await (fetchImpl || fetch)("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: {
      authorization: "Basic " + Buffer.from(clientId + ":" + clientSecret).toString("base64"),
      "content-type": "application/x-www-form-urlencoded"
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(20000)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.access_token) {
    throw new Error(`official spotify token failed (HTTP ${response.status})`);
  }
  officialToken = String(payload.access_token);
  officialTokenAt = Date.now();
  return officialToken;
}

export async function officialSpotifySearch(query, { fetchImpl } = {}) {
  if (!officialCredentials()) throw new Error("no SPOTIFY_CLIENT_ID/SECRET configured");
  const token = await officialTokenFetch(fetchImpl);
  const response = await (fetchImpl || fetch)(SPOTIFY_API + encodeURIComponent(query.slice(0, 120)), {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    signal: AbortSignal.timeout(30000)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`official spotify search failed (HTTP ${response.status})`);
  const items = payload?.tracks?.items || [];
  if (!items.length) throw new Error("official spotify search returned no tracks");
  return items;
}

// Official first, anonymous behind it; the error names both attempts so the
// chat knows exactly which tiers were tried.
export async function spotifySearch(query) {
  const attempts = [];
  if (officialCredentials()) {
    try {
      return await officialSpotifySearch(query);
    } catch (error) {
      attempts.push("official: " + String(error?.message || error).slice(0, 90));
    }
  } else {
    attempts.push("official: SPOTIFY_CLIENT_ID/SECRET not set");
  }
  if (nabeesKey()) {
    try {
      return await nabeesSpotifySearch(query, nabeesKey());
    } catch (error) {
      attempts.push("nabees: " + String(error?.message || error).slice(0, 90));
    }
  }
  try {
    return await anonymousSpotifySearch(query);
  } catch (error) {
    attempts.push("anonymous: " + String(error?.message || error).slice(0, 90));
  }
  throw new Error("spotify search failed — " + attempts.join(" | "));
}

async function spotifyDl(trackUrl) {
  const keys = davidcyrilKeys();
  let lastMessage = "no keys configured";
  for (let attempt = 0; attempt < keys.length; attempt += 1) {
    const key = keys[(keyIndex + attempt) % keys.length];
    try {
      const response = await fetch(
        `${davidcyrilBase()}/spotifydl?url=${encodeURIComponent(trackUrl)}&apikey=${encodeURIComponent(key)}`,
        { headers: { accept: "application/json" }, signal: AbortSignal.timeout(90000) }
      );
      const payload = await response.json().catch(() => null);
      if (payload?.code === "MONTHLY_LIMIT" || (response.status === 429 && /monthly limit/i.test(String(payload?.message || "")))) {
        lastMessage = `key ${attempt + 1}/${keys.length} monthly cap burnt`;
        continue;
      }
      if (!payload) {
        lastMessage = `HTTP ${response.status} non-JSON`;
        continue;
      }
      keyIndex = (keyIndex + attempt) % keys.length;
      const download = payload.DownloadLink ||
        Object.values(payload).find(value =>
          typeof value === "string" && /^https?:\/\//.test(value) && !/i\.scdn\.co|ytimg/.test(value)
        ) || "";
      if (!download) throw new Error(payload.message || "spotifydl returned no download link");
      return {
        title: String(payload.title || ""),
        channel: String(payload.channel || ""),
        duration: Number(payload.duration || 0),
        download: String(download)
      };
    } catch (error) {
      lastMessage = error?.message || String(error);
    }
  }
  throw new Error("spotifydl exhausted: " + lastMessage);
}

// Full bridge: query → official-or-nabees-or-anonymous search → scored
// candidates → the owner's Nabees conversion first, DavidCyril keys as the
// fallback pool → honest guard, with candidate fallback. Throws with a
// plain-language message when nothing honest can be served.
export async function spotifyFullTrack(query) {
  const clean = String(query || "").trim();
  if (!clean) throw new Error("A song title is required.");
  const items = await spotifySearch(clean);
  const candidates = orderSpotifyCandidates(items, clean);
  if (!candidates.length) throw new Error("No Spotify track matched that search.");
  let guardError = null;
  let conversionError = null;
  for (const candidate of candidates.slice(0, 2)) {
    // The owner's preferred provider leads the conversion whenever the
    // hub key is set; DavidCyril's monthly-capped keys stay the fallback.
    let hit = null;
    if (nabeesKey()) {
      hit = await nabeesSpotifyDl(candidate.url, nabeesKey(), candidate.meta).catch(error => {
        conversionError = error;
        return null;
      });
    }
    if (!hit) {
      hit = await spotifyDl(candidate.url).catch(error => {
        conversionError = error;
        return null;
      });
    }
    if (!hit) continue;
    const guard = titleGuard(clean, hit.title, hit.channel);
    if (!guard.ok) {
      guardError = new Error(guard.reason);
      continue; // vet the next candidate instead
    }
    return {
      url: hit.download,
      title: [hit.title, hit.channel].filter(Boolean).join(" — "),
      duration: hit.duration,
      via: "spotify"
    };
  }
  throw guardError || conversionError ||
    new Error("No Spotify candidate passed the honest-match guard.");
}
