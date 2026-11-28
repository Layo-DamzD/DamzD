/**
 * SELF-API — our own NABEES-style endpoint, served by the bot itself on the
 * same port as the dashboard. This is the answer to "why can't we build our
 * own endpoint like NABEES": we can, and here it is — with one honest caveat.
 *
 *   GET /api/search?q=calm down rema   → top YouTube results (works from any IP)
 *   GET /api/ytmp3?url=<yt-url>        → direct audio stream link (NABEES shape)
 *   GET /api/ytmp4?url=<yt-url>        → direct video stream link (NABEES shape)
 *   GET /api/song?q=<name>             → search + resolve in one call
 *   GET /api/endpoints                 → this catalog, machine-readable
 *
 *   → answers look like { status: true, result: { title, url, … } } and
 *     { status: false, error: "…" }, exactly the shape viaCustomApi and
 *     every Baileys bot's NABEES client expects.
 *   → auth: config.selfApi.key (or SELFAPI_KEY env), sent as ?apikey= or the
 *     x-api-key header. Empty key = open (fine at home; SET ONE on Render).
 *
 * Why 5 endpoints and not 194: NABEES's 194 were thin wrappers over other
 * people's servers — and we watched that model die in real time (NABEES,
 * GiftedTech, DavidCyril, saavn.dev all gone within two days). Every endpoint
 * we add must be something WE can actually serve: search and YouTube streams
 * we own (ytdl-core in-process). TikTok/IG/AI "endpoints" would just re-wrap
 * third parties again — the thing that keeps breaking.
 *
 * The IP caveat, stated plainly: stream links extracted here are tied to this
 * machine's IP. Same-IP callers (the bot's own chain over loopback, or you
 * on the same connection) always work. Cross-IP callers get best-effort —
 * exactly like every free downloader API ever, including NABEES itself.
 */
const config = require('../config');
const { chooseFormat } = require('@distube/ytdl-core');
const downloader = require('./downloader');

const YT_URL_RE = /^https?:\/\/((www\.)?(youtube\.com|youtu\.be))/i;

const ROUTES = ['/api/search', '/api/ytmp3', '/api/ytmp4', '/api/song', '/api/endpoints'];

function send(res, code, obj) {
  const out = typeof obj === 'string' ? obj : JSON.stringify(obj);
  res.writeHead(code, {
    'content-type': typeof obj === 'string' ? 'text/html; charset=utf-8' : 'application/json',
    'access-control-allow-origin': '*',
  });
  res.end(out);
}

function keyOk(req, url) {
  const want = config.selfApi?.key;
  if (!want) return true;
  const given = url.searchParams.get('apikey') || req.headers['x-api-key'] || '';
  return String(given) === String(want);
}

/** Best audio stream: direct googlevideo link + a human-readable quality. */
function bestAudio(info) {
  const f = chooseFormat(info.formats, { quality: 'highestaudio' });
  return { url: f.url, quality: f.audioBitrate ? `${f.audioBitrate} kbps` : 'audio' };
}

/** Best video stream: highest progressive (video+audio in one file). */
function bestVideo(info) {
  try {
    const f = chooseFormat(info.formats, { quality: 'highest' });
    if (f?.url) return { url: f.url, quality: f.qualityLabel || 'video' };
  } catch { /* fall through to manual scan */ }
  const prog = (info.formats || [])
    .filter((f) => f.hasVideo && f.hasAudio && f.url)
    .sort((a, b) => (b.height || 0) - (a.height || 0));
  return prog[0] ? { url: prog[0].url, quality: prog[0].qualityLabel || 'video' } : null;
}

function baseResult(info) {
  return {
    title: info.videoDetails?.title || '',
    duration: Number(info.videoDetails?.lengthSeconds) || 0,
    thumbnail: info.videoDetails?.thumbnails?.slice(-1)[0]?.url || '',
  };
}

function blockedAnswer(e) {
  return {
    status: false,
    error: 'extraction blocked on this connection (YouTube bot-wall) — this endpoint works from a clean IP (home/Termux); cloud IPs should let the chain fall through',
    detail: e?.message || String(e),
  };
}

async function tryHandle(req, res) {
  const url = new URL(req.url, 'http://selfapi');
  if (!ROUTES.includes(url.pathname)) return false;

  if (!keyOk(req, url)) {
    send(res, 403, { status: false, error: config.selfApi?.key ? 'wrong or missing apikey (?apikey= or x-api-key)' : 'self-api key not set — fine, access is open' });
    return true;
  }

  try {
    if (url.pathname === '/api/endpoints') {
      send(res, 200, {
        status: true,
        creator: 'DamzD self-api',
        endpoints: {
          '/api/search?q=': 'YouTube search, top 5 (works from any IP)',
          '/api/ytmp3?url=': 'direct audio stream link (needs a clean IP)',
          '/api/ytmp4?url=': 'direct video stream link (needs a clean IP)',
          '/api/song?q=': 'search + audio link in one call',
        },
        note: 'stream links are IP-bound — same-IP callers always work, cross-IP is best-effort',
      });
      return true;
    }

    if (url.pathname === '/api/search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) {
        send(res, 400, { status: false, error: 'send ?q= — e.g. /api/search?q=calm down rema' });
        return true;
      }
      const results = await downloader.yt.search(q, { type: downloader.SearchType.Video, limit: 8 });
      const top = results.filter((v) => !v.isLive && !v.isUpcoming).slice(0, 5).map((v) => ({
        title: v.title, url: v.url, duration: Number(v.lengthSeconds) || 0,
        author: v.author?.name || '', thumbnail: v.thumbnail || '',
      }));
      if (!top.length) {
        send(res, 200, { status: false, error: `no video found for "${q}"` });
        return true;
      }
      send(res, 200, { status: true, creator: 'DamzD self-api', result: top });
      return true;
    }

    if (url.pathname === '/api/ytmp3' || url.pathname === '/api/ytmp4') {
      const target = (url.searchParams.get('url') || '').trim();
      if (!YT_URL_RE.test(target)) {
        send(res, 400, { status: false, error: 'send a YouTube URL (?url=https://youtube.com/watch?v=…)' });
        return true;
      }
      const found = await downloader.findOnYouTube(target);
      if (!found.info) return send(res, 200, blockedAnswer(found.infoError)), true;
      const pick = url.pathname === '/api/ytmp3' ? bestAudio(found.info) : bestVideo(found.info);
      if (!pick?.url) {
        send(res, 200, { status: false, error: 'no suitable stream found for this video' });
        return true;
      }
      send(res, 200, {
        status: true,
        creator: 'DamzD self-api',
        result: { ...baseResult(found.info), url: pick.url, quality: pick.quality },
      });
      return true;
    }

    if (url.pathname === '/api/song') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) {
        send(res, 400, { status: false, error: 'send ?q= — e.g. /api/song?q=calm down rema' });
        return true;
      }
      const found = await downloader.findOnYouTube(q);
      if (!found.info) return send(res, 200, blockedAnswer(found.infoError)), true;
      const pick = bestAudio(found.info);
      send(res, 200, {
        status: true,
        creator: 'DamzD self-api',
        result: { ...baseResult(found.info), url: pick.url, quality: pick.quality },
      });
      return true;
    }
  } catch (e) {
    console.error(`[self-api] ${req.method} ${req.url} →`, e?.message || e);
    if (!res.headersSent) send(res, 500, { status: false, error: e?.message || 'self-api error' });
  }
  return true;
}

module.exports = { tryHandle, ROUTES };
