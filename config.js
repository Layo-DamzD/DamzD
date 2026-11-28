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
    //   ✗ DavidCyril   — api.davidcyriltech.my.id is DEAD (NXDOMAIN); the bare
    //                    domain still answers but 404s on every API path
    //   ✓ Siputzx      — only survivor. Route /api/d/yta is valid and the host
    //                    is up, but the shared demo key is rate-limited (429).
    //                    Grab a free key at docs.siputzx.my.id (community:
    //                    t.me/siputzxapi) and swap it in place of 'demo'.
    freeApis: [
      { name: 'Siputzx', audio: 'https://api.siputzx.my.id/api/d/yta?apikey=demo&url={url}', video: 'https://api.siputzx.my.id/api/d/ytv?apikey=demo&url={url}' },
    ],
    // ⚠️ saavn.dev — the old public JioSaavn API — is DEAD (NXDOMAIN, 2026-11-28).
    // The project is a 1-click self-deploy: github.com/sumitkolhe/jiosaavn-api
    // → "Deploy with Cloudflare Workers" (free) → paste your URL here:
    //   songApi: 'https://your-worker.you.workers.dev/api',
    songApi: '',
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
