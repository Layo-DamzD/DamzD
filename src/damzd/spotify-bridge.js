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

// Scored best-first, ready for the guard to vet one by one.
export function orderSpotifyCandidates(items, query) {
  const queryTokens = titleTokens(query);
  return (Array.isArray(items) ? items : [])
    .map(track => ({
      url: String(track?.external_urls?.spotify || ""),
      score: scoreSpotifyCandidate(track, queryTokens)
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

// Full bridge: query → official-or-anonymous search → scored candidates →
// spotifydl conversion → honest guard, with candidate fallback. Throws with
// a plain-language message when nothing honest can be served.
export async function spotifyFullTrack(query) {
  const clean = String(query || "").trim();
  if (!clean) throw new Error("A song title is required.");
  const items = await spotifySearch(clean);
  const candidates = orderSpotifyCandidates(items, clean);
  if (!candidates.length) throw new Error("No Spotify track matched that search.");
  let guardError = null;
  for (const candidate of candidates.slice(0, 2)) {
    const hit = await spotifyDl(candidate.url);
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
  throw guardError || new Error("No Spotify candidate passed the honest-match guard.");
}
