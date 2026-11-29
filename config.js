/**
 * ════════════════════════════════════════════════════════════════
 *  DamzD BOT — every setting lives in this ONE file.
 *  Edit the values, save, restart the bot. No code changes needed.
 * ════════════════════════════════════════════════════════════════
 */

const path = require('path');

const config = {
  // ─── Branding (this is what people see) ────────────────────────
  botName: 'DamzD',
  botEmoji: '⚡',
  botVersion: '2.4.2',
  ownerName: 'Layo DamzD',
  // Your WhatsApp number (country code + number, NO "+"), e.g. '2348012345678'.
  // Leave '' and the bot uses the number it is linked to (recommended).
  ownerNumber: '',
  // Shown at the bottom of menu / connect / help messages
  footer: '✦ 𝗣𝗢𝗪𝗘𝗥𝗘𝗗 𝗕𝗬 𝗚𝗥𝗘𝗔𝗧 𝗗𝗔𝗠𝗭𝗗',

  // ─── Commands ──────────────────────────────────────────────────
  prefix: '.',
  // Extra prefixes that also count as a command start (set to [] to only allow the main one)
  extraPrefixes: ['!', '#', '/'],
  // Every command works WITHOUT the prefix (in DMs and groups)…
  prefixless: {
    private: 'all',
    group: 'all',
  },
  // …except these sensitive ones, which always want the dot — so casual
  // typing like "leave me alone" or "save me" never fires them by accident.
  alwaysRequirePrefix: [
    'hidetag', 'closegc', 'opengc', 'leave',
    'block', 'unblock', 'save', 'edit', 'forward', 'poll', 'warn',
  ],

  // Access mode — changed at runtime with:  mode private  /  mode public
  //   public  → everyone in any chat can use the bot
  //   private → only you (the linked account) can use the bot
  defaultAccessMode: 'public',

  // Human mode — the bot answers plain (non-command) DMs like a person.
  // Toggle at runtime with:  human off  /  human on
  defaultHumanMode: true,

  // ─── AI (the .claude smart router) ─────────────────────────────
  // Point this at ANY OpenAI-compatible API and .claude / .translate /
  // .summarize + human-mode conversations come alive. Example:
  //   ai: { endpoint: 'https://api.openai.com/v1', apiKey: 'sk-…', model: 'gpt-4o-mini' },
  ai: { endpoint: '', apiKey: '', model: 'gpt-4o-mini' },

  // ─── Downloaders (song / ytmp3 / ytmp4) ────────────────────────
  // Replaces the dead NABEES API. Every download tries, in order:
  //   1. api      — YOUR custom/NABEES-style endpoint (highest priority; '' = skip).
  //                 The YouTube URL is substituted for {url}; the JSON answer is
  //                 scanned for the first media link, so almost any API shape works.
  //                 e.g. api: { audio: 'https://api.example.com/ytmp3?url={url}',
  //                            video: 'https://api.example.com/ytmp4?url={url}' }
  //   2. YouTube direct — used when the video could be read on this connection
  //      (your own phone/PC data = clean IP). Cloud hosts (Render etc.) usually
  //      hit YouTube's "confirm you're not a bot" wall → falls through to 3.
  //   3. freeApis — public bot APIs, tried top to bottom until one answers.
  //      Edit/replace a line here when hosts change — no code changes needed.
  //      [] disables the step entirely.
  //   4. songApi  — songs-only fallback (JioSaavn-style, 320kbps, no key).
  // Genre note: search is plain YouTube search, so ALL genres work — western,
  // pop, rock, type beats, montagem/DJ sets, afrobeats, K-pop, anything. Long
  // mixes/sets are sent as a document instead of inline audio (caps below).
  downloader: {
    api: { audio: '', video: '' },
    // All endpoints live-tested 2026-11-28 (DNS via DoH + real HTTP requests):
    //   ✗ GiftedTech   — api.giftedtech.co.ke is DEAD (domain NXDOMAIN)
    //   ✗ DavidCyril   — api.davidcyriltech.my.id is DEAD (NXDOMAIN)
    //   ✗ Botcahx      — api.botcahx.biz.id is DEAD (NXDOMAIN, retest 2026-11-28)
    //   ✗ Agatz        — api.agatz.xyz is bot-walled (JS challenge on every API
    //                    path) — unusable server-to-server
    //   ✗ Siputzx main — CORRECTED 2026-11-29 by reading their own source
    //                    (github.com/siputzx/apisku): the main API has NO
    //                    YouTube downloader routes at all — router/downloader/
    //                    only has tiktok/spotify/facebook/etc. The yta/ytv
    //                    calls never existed: keyless → 404 upstream, and the
    //                    429s we saw were the rate limiter answering BEFORE
    //                    route matching (a paid apikey system — Midtrans in
    //                    .env.example). A registered key could never have
    //                    fixed this; the freeApis entry below was a phantom
    //                    route and is now removed. YouTube lives ONLY on the
    //                    dedicated engine (siputzxYtdl below).
    //   ✗ Cobalt        — public community instances are YouTube-walled from
    //                    datacenter IPs: pybalt's aggregator (dwnld.nichind.dev,
    //                    160 instances) returned content.no_valid_content on
    //                    15/15 candidates for every test video (2026-11-29).
    //                    Community fleets get banned by YouTube fast.
    //   ✗ Lyrics        — hosted Siputzx musixmatch route is 503 "All nodes
    //                    failed" (2026-11-29); no working lyrics source wired.
    //   ✗ DavidCyril   — RELOCATED, not dead: the API lives at
    //                    apis.davidcyril.name.ng (api.davidcyriltech.my.id is
    //                    NXDOMAIN). Live-tested 2026-11-29 with the owner's
    //                    dc_live_ key: extraction WORKS — /download/aiov2 and
    //                    /youtube/mp444 return real titles + googlevideo URLs,
    //                    /download/y2mate/mp3 returns an audio tunnel link.
    //                    /download/y2mate/mp3 returns an audio tunnel link,
    //                    and /download/savetube is broken too (null extraction).
    //                    BUT every media link 403s from a DATACENTER IP (both
    //                    UAs, ranged GETs): googlevideo URLs are IP-locked to
    //                    their extraction server, and their yt-dl.click tunnels
    //                    are Cloudflare-blocked. The dc_live_ key changed
    //                    nothing (keyless gets identical answers). That's why
    //                    200+ GitHub bots integrate it — they run on IPs the
    //                    links accept. If the bot ever moves to such a host,
    //                    paste these into downloader.api to activate instantly:
    //                      audio: https://apis.davidcyril.name.ng/download/y2mate/mp3?url={url}&apikey=<key>
    //                      video: https://apis.davidcyril.name.ng/download/aiov2?url={url}&apikey=<key>
    //   ✓ DavidCyril /spotifydl — EXCEPTION (2026-11-29, late): SPOTIFY URLs
    //     deliver fine — signed dlapi.app MP3, ranged-GET verified audio/mpeg
    //     at 320 kbps. No IP-lock (unlike every YouTube path). Free plan caps
    //     ALL DavidCyril requests at 50/month (2026-11 pool burnt while
    //     testing; resets 2026-12-01). Wired as the international song source:
    //     step 6 in commands/media.js → downloader.songViaSpotify. Name→URL
    //     bridges: their /search/spotify (text param) or odesli with a key.
    //   ✓ Audius       — LIVE 2026-11-29: api.audius.co /v1/tracks/search +
    //                    /v1/tracks/{id}/stream serve 320kbps MP3 from
    //                    datacenter IPs, keyless, no quota, ranged GETs work.
    //                    Phonk/electronic exact; Nigerian/mainstream game OSTs
    //                    = fan remixes only → the title+duration guard in
    //                    songViaAudius rejects them honestly. Song step 6.
    //   ✗ Audiomack    — OAuth search works (public web-player key from
    //                    DamzD-Bot) but /music/play answers 403 "Not
    //                    authorized" from datacenter IPs (2026-11-29).
    //   ✗ SoundCloud   — DavidCyril /download/soundcloud upstream is 530-dead;
    //                    /search/soundcloud works but delivery doesn't.
    // Kept empty: the only listed entry pointed at the phantom Siputzx route
    // (see census above). The framework stays — any working GET-style endpoint
    // can be dropped in here anytime.
    freeApis: [],
    // Spotify bridge config (used by downloader.songViaSpotify — song step 7).
    // Fresh keys 2026-11-29: the first dc_live_ key burnt its 50/month pool
    // during testing. Each key is its OWN 50/month pool and burnt keys are
    // skipped automatically (rotation in lib/downloader.js davidcyrilJson).
    davidcyril: {
      base: 'https://apis.davidcyril.name.ng',
      keys: [
        'dc_live_u-ZhP1X_lbCYyWerQgOwmckkZtc_XOGg',
        'dc_live_KF6hoFr0_CHPHJ61ybtMep3FpnoVokS7',
        'dc_live_L5rCjPW56jo3kmcpERmxOkwg1lXcfkyQ',
      ],
    },
    // odesli (song.link) free key — alternate YouTube→Spotify bridge, from
    // odesli.co (anonymous API answers 401 since 2026-11-29)
    odesliKey: '',
    // Siputzx's DEDICATED YouTube engine — youtubedl.siputzx.my.id. Open source
    // (github.com/siputzx/youtubedl, MIT): Rust + ffmpeg + YouTube cookies on
    // their side, and instead of an apikey every client solves a tiny
    // Proof-of-Work hash (difficulty 1 ≈ 6 sha256 tries, sub-millisecond).
    // Our client (lib/downloader.js viaSiputzxYtdl) is implemented and the
    // full handshake was live-verified 2026-11-29 end to end (challenge →
    // solve → verify → pow_session → poll), but their extraction backend is
    // broken that day — every task fails with "All format attempts failed"
    // (matches their own status-page incident). Flip enabled to true when
    // they fix it; nothing else to change. Re-test: scripts/test-siputzx-ytdl.js
    siputzxYtdl: { enabled: false, host: 'https://youtubedl.siputzx.my.id' },
    // ✓ songApi — JioSaavn is BACK: the project's official demo host moved
    //   from the dead saavn.dev to saavn.sumit.co. Live-tested 2026-11-28:
    //   /api/search/songs answers real songs and the 320 kbps link
    //   (aac.saavncdn.com) serves real audio (8 MB, HTTP 200). If this host
    //   ever dies too, the project is a 1-click free self-deploy:
    //   github.com/sumitkolhe/jiosaavn-api → Cloudflare Workers → paste URL.
    songApi: 'https://saavn.sumit.co/api',
    // Length caps (seconds). Inline media plays right in chat; anything longer
    // (montagem sets, mixes) is sent as a downloadable .mp3/.mp4 document.
    audioInlineMaxSeconds: 30 * 60,
    audioDocMaxSeconds: 60 * 60,
    videoInlineMaxSeconds: 15 * 60,
    videoDocMaxSeconds: 45 * 60,
  },

  // ─── Messages ──────────────────────────────────────────────────
  messages: {
    // Caption under media unlocked with .ggs ('' = original caption only)
    ggsCaption: '🔓 view-once unlocked',
  },

  // ─── Look & feel ───────────────────────────────────────────────
  timezone: 'Africa/Lagos', // WAT — used by .time, .date and the connect message
  sticker: { pack: 'DamzD Bot', author: 'Layo DamzD' },

  // ─── Files & folders ───────────────────────────────────────────
  // YOUR image — menu and connect messages are sent as image first,
  // text below, in the same message (exactly how DamzD does it).
  menuImage: path.join(__dirname, 'assets', 'menu.png'),
  // Linked-device session — KEEP THIS FOLDER PRIVATE (full account access)
  sessionDir: path.join(__dirname, 'session'),
  // Runtime settings (mode, human, prefix, per-group antilink/welcome/warns)
  dataDir: path.join(__dirname, 'data'),

  // ─── Pairing (how you link the account) ────────────────────────
  pairing: {
    mode: 'qr',        // 'qr' → scan a QR | 'code' → 8-digit pairing code
    phone: '',         // for mode 'code': your number, e.g. '2348012345678'
    saveQrImage: true, // also save the QR as assets/qr.png
  },

  // ─── Web dashboard ─────────────────────────────────────────────
  // When the bot runs with a PORT (Render etc.) it serves a dashboard:
  //   • everyone with the URL → live status (online/offline, uptime, commands)
  //   • you with this PIN     → the live QR, pairing-code linking, logout
  // The QR links a FULL-ACCESS device, so keep this PIN private. On Render
  // you can set the DASHBOARD_PIN environment variable instead. Leave '' and
  // the owner features stay locked (status page still works).
  dashboard: { pin: process.env.DASHBOARD_PIN || '' },

  // ─── Self-hosted API (our own NABEES) ─────────────────────────
  // The bot serves its own downloader endpoints on its HTTP port:
  //   /api/search?q=…  /api/ytmp3?url=…  /api/ytmp4?url=…  /api/song?q=…
  // in NABEES-style JSON ({ status:true, result:{ title, url } }). Your key
  // goes in ?apikey= (or the x-api-key header); '' = open access, which is
  // fine at home but SET ONE on Render — the URL is public there.
  // useInChain: the bot automatically uses its own endpoint as download step
  // 1 over loopback (unless you pasted your own API above). On your own
  // phone/PC that makes the whole chain self-hosted; on Render, YouTube
  // walls every datacenter IP, so it falls through exactly like before.
  selfApi: { key: process.env.SELFAPI_KEY || '', useInChain: true },
};

module.exports = config;
