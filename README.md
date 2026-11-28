# ⚡ DamzD Bot v2.4.2

A clean, descriptive WhatsApp bot that links to your account as a **"linked device"** (exactly like WhatsApp Web does) — built on [Baileys](https://github.com/WhiskeySockets/Baileys). Your branding, your commands, zero spam footers.

## What makes it DamzD

| Old FEI-XMD style | DamzD |
| --- | --- |
| Every reply ends with a promo footer | **No footers.** Replies actually answer you |
| `.vv` / `.vv2` for view-once | **`.ggs`** — the media is unlocked and **saved straight to your DM**, only a 🔓 reaction shows in the chat (old `.vv`/`.vv2` names are retired) |
| Prefix required everywhere | **Every command works without the dot** — in DMs and groups |
| Branding frozen in code | Name, owner, menu image, connect text, sticker pack — all in one `config.js` |
| One giant menu | **Sections** — `menu fun`, `menu group`, `menu privacy`… opens just that section |
| No modes | **`mode public` / `mode private`** + **`human`** mode (talks like a person) |

**94 commands** across 9 sections. The menu and connect message are sent as **your image first, text below, one message** — exactly like DamzD.

## Sections

- 💬 **AI & CHAT** — `claude` (the smart router — old `.fable`/`.chatgpt` names are aliases of it), `translate`, `summarize`
- 🎨 **AI MEDIA** — `flux` — text → image, free, no key
- 🤖 **GENERAL** — menu, help, ping, alive, about, version, runtime, time, date, jid, whoami, owner
- 👑 **OWNER** — `mode` (public/private), `human` on/off, `prefix` (change the command mark live)
- 🎉 **FUN** — quote, joke, dadjoke, progjoke, fact, catfact, advice, echo, quoted, react, dog, cat, fox, 8ball
- 🎮 **GAMES** — rate, love, calc, poll, coinflip, dice, choose, trivia, riddle, activity
- 👥 **GROUP** — kick, add, promote, demote, tagall, hidetag, admins, groupinfo, groupjid, groupcount, getgcpp, groupname, groupdesc, antilink, warn, warnlist, welcome, goodbye, linkgc, revoke, closegc, opengc, leave
- 🔒 **PRIVACY** — ggs, antidel, delete/unsend, edit, forward, pp, pin, unpin, archive, unarchive, mutechat, unmutechat, readchat, unreadchat, disappear, block, unblock, banchecker
- 🛠 **TOOLS** — sticker, toimg, sendvv, save, shortenurl, bible, song (by name!), ytmp3, ytmp4

A few sensitive commands (`hidetag`, `leave`, `block`, `warn`, `poll`, `edit`, `forward`, `save`, `closegc`, `opengc`) still want the dot — so casual typing never fires them by accident. Everything else: just type it.

## Quick start

### On a PC / VPS (Node ≥ 20.9)

```bash
cd ggs-bot
npm install
npm start
```

A QR appears in the terminal **and** is saved to `assets/qr.png`. On your phone:
**WhatsApp → Settings → Linked devices → Link a device** → scan.
The DamzD connect message (your image + status box) lands in your DM right after linking.

Prefer a pairing code instead of the QR?

```bash
npm start -- --phone 2348012345678   # your number, country code included
# then: Settings → Linked devices → Link a device → "Link with phone number instead"
```

### On Termux (Android)

```bash
pkg update -y && pkg install nodejs-lts git ffmpeg -y
cd ggs-bot
npm install
npm start
```

Keep Termux alive (notification → *Acquire wakelock*). The session is saved in `session/` — after the first scan, restarts reconnect **without** a new QR, until you unlink the device from your phone.

### On Render

This repo ships a **`render.yaml`** blueprint. In Render: **New → Blueprint** → pick this repo → **Apply**. The service boots, prints the QR **in the logs** (Render → your service → Events/Logs), scan it from your phone, done. Prefer the 8-character pairing code? Set the **`PAIRING_PHONE`** env var in the dashboard (your number, e.g. `2348012345678`) and the code appears in the logs instead — no QR scanning needed.

Two honest warnings about Render:

1. **Free-tier disk is ephemeral.** Every restart or redeploy wipes `session/`, so you scan the QR again. For an always-on bot, attach a persistent disk (paid) or run the bot at home/Termux.
2. **YouTube blocks Render's IPs.** `song`/`ytmp3`/`ytmp4` use a provider chain (next section). On Render the YouTube step gets "confirm you're not a bot" — paste a downloader API into `config.downloader.api` and it takes over automatically. On your own phone/PC connection YouTube direct usually just works.

## Web dashboard — link WhatsApp from your browser

When the bot runs with a `PORT` (Render does this automatically), the same server also serves a **dashboard** at your Render URL (`https://damzd.onrender.com/` or whatever your service is called). No extra setup, no extra service.

- **Everyone with the link** sees the live status: online/linking pill, uptime, command count, version — and a short "how to use the bot" card. No PIN needed. That's the "other users" view.
- **You (the owner)** unlock the owner panel with the dashboard PIN (`config.js` → `dashboard.pin`, or set the `DASHBOARD_PIN` env var on Render — then restart). Unlocked, you get:
  - the **live QR**, refreshing itself while WhatsApp waits for a scan — no more reading QRs from the Render logs;
  - **pairing-code linking**: type your number (`2348012345678`), get the 8-digit code on screen, enter it on your phone under *Linked devices → Link with phone number instead*;
  - **Unlink / clear session**, for when you want to re-link fresh.

The PIN is required for everything that touches the session, because the QR links a **full-access** device — never share it. Health checks can point at `/` or `/healthz` (both answer 200).

## Our own endpoint (self-api) — the honest NABEES answer

"Can't we just build our own NABEES?" — we did. The bot serves its own downloader endpoints on its port (same host as the dashboard):

| Endpoint | What it returns |
|---|---|
| `/api/search?q=calm down rema` | top 5 YouTube results — works from **any** IP |
| `/api/ytmp3?url=<yt-link>` | direct audio stream link, NABEES JSON shape |
| `/api/ytmp4?url=<yt-link>` | direct video stream link |
| `/api/song?q=<name>` | search + audio link in one call |
| `/api/endpoints` | this catalog, machine-readable |

Auth is `?apikey=` (or the `x-api-key` header) checked against `config.selfApi.key` / the `SELFAPI_KEY` env var — leave it empty at home, **set one on Render** (the URL is public). Answers are `{ status: true, result: { title, url } }`, so you can paste these URLs into *any* Baileys bot's NABEES slot — or point `config.downloader.api` at the bot's own loopback, which `selfApi.useInChain: true` does automatically: chain step 1 becomes our own endpoint.

Two honest limits, because they're the whole reason NABEES died:

1. **We ship 5 endpoints, not 194.** NABEES's 194 were thin wrappers over other people's servers, and we watched that model die in real time — NABEES, GiftedTech, DavidCyril and saavn.dev all vanished within two days of each other. A "free" endpoint is only free until its bills, keys or scrapers break; we only ship what we can serve ourselves, in-process.
2. **Stream links are IP-bound.** The same machine that extracted them (the bot's own chain over loopback, you on the same connection) always works; a different IP calling our `/api/ytmp3` gets best-effort — exactly like every public downloader API ever, NABEES included. On cloud IPs extraction itself is bot-walled; the endpoint answers `status:false` honestly and the chain falls through.

## Downloader providers — `song` / `ytmp3` / `ytmp4` (the NABEES replacement)

`song calm down by rema` and `video calm down by rema` work **by name** (YouTube's own search, no API key) or with a link. Downloads walk a provider chain, first success wins:

1. **Your custom API** — paste any NABEES-style endpoint into `config.downloader.api` and it takes priority:
   ```js
   downloader: {
     api: { audio: 'https://api.example.com/ytmp3?url={url}',   // {url} is replaced with the YouTube link
            video: 'https://api.example.com/ytmp4?url={url}' },
     songApi: '',                                               // optional JioSaavn fallback (see step 4)
   },
   ```
   The JSON answer is scanned for the first media link (handles `{ url }`, `{ audio }`, `{ result: { link } }`, `{ downloadUrl }` …). If your API uses something exotic, edit one function: `pluckMediaUrl` in `lib/downloader.js`.
2. **YouTube direct** — no key, works on your own phone/PC data connection; most cloud hosts get bot-walled (see the Render warning above).
3. **Free public bot APIs** — built into `config.downloader.freeApis`, tried top to bottom until one answers. Live-tested 2026-11-28: **GiftedTech's domain is gone** (NXDOMAIN) and **DavidCyril's API is gone** (404 on every path) — both removed. The only survivor is Siputzx:
   ```js
   freeApis: [
     { name: 'Siputzx', audio: 'https://api.siputzx.my.id/api/d/yta?apikey=demo&url={url}', video: 'https://api.siputzx.my.id/api/d/ytv?apikey=demo&url={url}' },
   ],
   ```
   Siputzx is up but its shared demo key is rate-limited (HTTP 429) — swap `demo` for a free key from docs.siputzx.my.id (community: t.me/siputzxapi) and it becomes a solid provider. A host being down or throttled just means the next step gets tried; set the list to `[]` to disable the step.
4. **JioSaavn fallback** (songs only) — free, no key, 320 kbps MP3s. ⚠️ The old public host `saavn.dev` is dead (NXDOMAIN), so `songApi` ships empty. The project is a one-click free deploy: [sumitkolhe/jiosaavn-api](https://github.com/sumitkolhe/jiosaavn-api) → "Deploy with Cloudflare Workers" → paste your URL:
   ```js
   songApi: 'https://your-worker.you.workers.dev/api',
   ```

**Genres & long sets:** search is plain YouTube search, so every genre works — western, pop, rock, hip-hop, type beats, montagem/DJ sets, afrobeats, K-pop, latin. Audio up to 30 minutes (and ≤24 MB) plays right in chat; longer sets up to 60 minutes are sent as an `.mp3` document. Video: 15 minutes inline, up to 45 minutes as an `.mp4` document. The caps live in `config.downloader` (`audioInlineMaxSeconds` / `audioDocMaxSeconds` / `videoInlineMaxSeconds` / `videoDocMaxSeconds`).

When everything fails you get a message saying exactly which step failed and how to fix it — no silent errors.

## Modes & switches (all runtime, no restarts)

| Command | What it does |
| --- | --- |
| `mode private` | Only you (the linked account) can use the bot |
| `mode public` | Everyone can use the bot |
| `human off` / `human on` | Plain (non-command) DMs: ignored vs answered like a person |
| `prefix !` | `!menu` starts working — everything still works prefixless |

From **your own phone always use the dot** (`.menu`) — the bot deliberately never triggers on its own outgoing text without a prefix (that's the anti-loop guard).

## Stealth features — ggs · antidel · pp

These three never leave a sign of the bot in the chat you're using them on — everything lands in your **DM** (your personal "Message yourself" chat):

- **`ggs` — view-once unlock.** Reply to any view-once photo/video/voice note with `ggs`: the media is unlocked and **saved straight to your DM**, with a caption saying which chat it came from. In the chat itself the bot only drops a 🔓 **reaction** on the message — no message, no trace. `ggs file` saves it as a raw file instead (no re-compression). The old `.vv`/`.vv2` names are retired.
- **`antidel` — deleted-message recovery.** ON by default (`antidel off` / `antidel on` to switch). If someone unsends a message — text, photo, video, voice note, or even a **view-once** — the original is recovered to your DM within seconds, with the sender and chat named. Nothing is said in the chat where the deletion happened. Keep in mind it only covers messages sent while the bot is running (it keeps the newest few hundred for 6 hours).
- **`pp` — profile picture of the person you're chatting with.** In a DM, just send `pp`: you get **their** photo, never yours. In a group, reply to their message or @mention them.

## Make it yours — `config.js`

```js
botName: 'DamzD',  botVersion: '2.4.2',  ownerName: 'Layo DamzD',
footer: '✦ 𝗣𝗢𝗪𝗘𝗥𝗘𝗗 𝗕𝗬 𝗚𝗥𝗘𝗔𝗧 𝗗𝗔𝗠𝗭𝗗',
prefixless: { private: 'all', group: 'all' },
defaultAccessMode: 'public',   // or 'private'
defaultHumanMode: true,
sticker: { pack: 'DamzD Bot', author: 'Layo DamzD' },
```

- **Your image**: `assets/menu.png` (already yours) — menu + connect are sent as image + text in one message.
- **AI commands**: set `config.ai` to any OpenAI-compatible API (`endpoint`, `apiKey`, `model`) — `.claude`, `.translate`, `.summarize` and human-mode conversations go live. `.flux` image generation works with no key at all.

## Add your own command (2 minutes)

Create `commands/mycmds.js`:

```js
module.exports = [
  {
    name: 'joke2',
    category: 'fun',          // ai | aimedia | general | owner | fun | games | group | privacy | tools
    desc: 'Tell a random joke',
    short: 'random joke',
    usage: 'joke2',
    async run(ctx) {
      await ctx.reply('Why did the bot go to school? To improve its *reply* rate 😄');
    },
  },
];
```

Add `'mycmds'` to the loader list in `index.js` — the menu, sections and `.help` pick it up automatically.

## Files

```
index.js          entry point: connection, QR/pairing, connect message
config.js         ← all your branding & settings
lib/handler.js    command parsing, prefixless rules, access mode, human mode, antilink
lib/antidel.js    deleted-message recovery to your DM (view-once included)
lib/downloader.js song/ytmp3/ytmp4 provider chain: custom API → YouTube → JioSaavn
lib/menu.js       DamzD-style menu/sections/connect/help builders (auto from registry)
lib/ai.js         AI bridge (any OpenAI-compatible endpoint) + .flux generator
lib/store.js      saves settings (mode, human, prefix, group antilink/welcome/warns)
lib/utils.js      media download incl. view-once unwrap
commands/         general · privacy · group · media · fun · games · ai · tools · owner
session/          linked-device keys — NEVER share this folder
data/             runtime settings json (auto-created)
assets/           menu.png (yours), qr.png (auto, when pairing)
```

## Honest notes

- **This is an unofficial client.** Linking a bot to your account bends WhatsApp's Terms of Service; small personal bots are common but not risk-free. Use a spare number if you're worried, keep the volume human, never run bulk messaging through it.
- **`session/` = full access to the account.** Anyone with that folder can act as you. Don't commit it, don't share it.
- `.claude`/`.translate`/`.summarize` need `config.ai` set (any OpenAI-compatible API). `.flux` image generation works with no key at all.
- **Song/video downloads** walk the provider chain in the "Downloader providers" section — YouTube direct needs a clean IP; on cloud hosts paste a downloader API into `config.downloader.api`.
- **Revoked the GitHub token you pasted in chat? Do it now if you haven't** (GitHub → Settings → Developer settings → Personal access tokens).
