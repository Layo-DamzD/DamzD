/**
 * ═══════════════════════════════════════════════════════════════
 *  DamzD BOT — entry point
 *  Links to WhatsApp as a "linked device" (same way WhatsApp Web does),
 *  shows a QR / pairing code, then answers messages.
 *
 *  Start:        npm start
 *  Pairing code: npm start -- --phone 2348012345678
 * ═══════════════════════════════════════════════════════════════
 */
const fs = require('fs');
const path = require('path');
const http = require('http');

const {
  makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  makeCacheableSignalKeyStore,
  DisconnectReason,
  Browsers,
  jidNormalizedUser,
} = require('./lib/baileys');

const pino = require('pino');
const QRCode = require('qrcode');
const qrTerm = require('qrcode-terminal');

const config = require('./config');
const commandsApi = require('./lib/commands');
const store = require('./lib/store');
const antidel = require('./lib/antidel');
const botwar = require('./lib/botwar');
const dashboard = require('./lib/dashboard');
const selfapi = require('./lib/selfapi');
const { handleMessage, onGroupParticipants } = require('./lib/handler');
const { connectMessage } = require('./lib/menu');

const logger = pino({ level: 'silent' });

// ── load all command packs ─────────────────────────────────────
for (const f of ['general', 'privacy', 'group', 'media', 'fun', 'games', 'ai', 'tools', 'owner']) {
  const pack = require(path.join(__dirname, 'commands', f));
  (Array.isArray(pack) ? pack : []).forEach((c) => commandsApi.register(c));
}

function pairingPhoneFromArgv() {
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--phone=')) return a.slice(8);
    if (a === '--phone' && argv[i + 1]) return argv[i + 1];
  }
  // cloud hosts (Render etc.): set the PAIRING_PHONE env var instead of argv
  return process.env.PAIRING_PHONE || null;
}

/**
 * Cloud hosting (Render free tier etc.): a Web Service must keep a port
 * open, so when PORT is set we serve the DamzD server stack:
 *   • lib/selfapi.js   — our own NABEES-style endpoints (/api/search, ytmp3, …)
 *   • lib/dashboard.js — public status page + PIN-gated owner panel
 * The Render health check can point at / or /healthz (both answer 200).
 */
let currentSock = null;
function startHealthServer() {
  const port = Number(process.env.PORT || 0);
  if (!port) return;
  const dash = dashboard.makeHandler({ getSock: () => currentSock, commandsCount: () => commandsApi.list().length });
  const server = http.createServer(async (req, res) => {
    try {
      if (await selfapi.tryHandle(req, res)) return;
    } catch (e) {
      console.error('[self-api] crashed:', e?.message);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end('{"status":false,"error":"self-api error"}');
      }
      return;
    }
    await dash(req, res);
  });
  server.listen(port, () => {
    console.log(`┃ dashboard + self-api + status server listening on :${port}`);
    wireSelfApiIntoChain(port);
  });
}

/** Download chain step 1 = OUR OWN endpoint over loopback — the self-hosted
 *  NABEES slot. Skipped when the owner already pasted their own API into
 *  config.downloader.api, or set selfApi.useInChain: false. On a clean IP
 *  (home/Termux) this makes the whole chain self-hosted; on cloud IPs the
 *  extraction wall makes it fall through to the next steps, same as before. */
function wireSelfApiIntoChain(port) {
  if (!config.selfApi?.useInChain) return;
  if (config.downloader.api.audio || config.downloader.api.video) return;
  const key = config.selfApi.key ? `apikey=${config.selfApi.key}&` : '';
  config.downloader.api.audio = `http://127.0.0.1:${port}/api/ytmp3?${key}url={url}`;
  config.downloader.api.video = `http://127.0.0.1:${port}/api/ytmp4?${key}url={url}`;
  console.log('┃ self-api wired as download step 1 (loopback) — set selfApi.useInChain:false to disable');
}

function renderQr(qr) {
  qrTerm.generate(qr, { small: true });
  console.log('┃ WhatsApp → Settings → Linked devices → Link a device → scan this');
  if (config.pairing.saveQrImage) {
    const out = path.join(__dirname, 'assets', 'qr.png');
    fs.mkdirSync(path.dirname(out), { recursive: true });
    QRCode.toFile(out, qr, { width: 512 })
      .then(() => console.log(`┃ the same QR was saved to ${path.relative(process.cwd(), out)} — open it and scan from there`))
      .catch(() => {});
  }
}

function menuImagePath() {
  return config.menuImage && fs.existsSync(config.menuImage) ? config.menuImage : null;
}

let restarts = 0;

async function start() {
  const { state, saveCreds } = await useMultiFileAuthState(config.sessionDir);
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }));

  const sock = makeWASocket({
    version,
    auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, logger) },
    logger,
    browser: Browsers.ubuntu('Chrome'),
    printQRInTerminal: false, // we render the QR ourselves (terminal + PNG)
    markOnlineOnConnect: false, // your phone keeps receiving notifications normally
    syncFullHistory: false,
  });
  currentSock = sock;

  let connectMsgSent = false;

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (u) => {
    const { connection, lastDisconnect, qr } = u;

    if (qr && !state.creds.registered) {
      dashboard.setQr(qr); // the dashboard shows this to the owner (PIN-gated)
      const phone =
        pairingPhoneFromArgv() ||
        (config.pairing.mode === 'code' ? config.pairing.phone : '');

      if (phone) {
        try {
          const code = await sock.requestPairingCode(phone.replace(/\D/g, ''));
          console.log('\n┃ 🔗 PAIRING CODE for +' + phone.replace(/\D/g, '') + ':  ' + code.match(/.{1,4}/g).join('-'));
          console.log('┃ On your phone: WhatsApp → Settings → Linked devices → Link a device');
          console.log('┃   → "Link with phone number instead" → type the code\n');
        } catch (e) {
          console.error('┃ pairing code failed:', e.message, '— falling back to QR');
          renderQr(qr);
        }
      } else {
        renderQr(qr);
      }
    }

    if (connection === 'open') {
      restarts = 0;
      dashboard.clearQr();
      const me = jidNormalizedUser(sock.user?.id || '');
      const ownerJid = config.ownerNumber
        ? `${String(config.ownerNumber).replace(/\D/g, '')}@s.whatsapp.net`
        : me;

      console.log(`\n✅ ${config.botName} connected as +${me}${sock.user?.name ? ` (${sock.user.name})` : ''}`);
      console.log(`   ${commandsApi.list().length} commands ready · access mode ${store.data.accessMode || config.defaultAccessMode}`);
      console.log(`   send "menu" or ".menu" in any chat to test\n`);

      // the DamzD connect message: your image first, text below, ONE message
      if (!connectMsgSent) {
        connectMsgSent = true;
        const text = connectMessage(config, {
          uptimeSec: process.uptime(),
          accessMode: store.data.accessMode || config.defaultAccessMode,
          humanMode: store.data.humanMode !== undefined ? store.data.humanMode : config.defaultHumanMode,
        });
        const img = menuImagePath();
        setTimeout(() => {
          sock
            .sendMessage(
              ownerJid,
              img ? { image: fs.readFileSync(img), caption: text } : { text }
            )
            .catch((e) => console.error('connect message failed:', e.message));
        }, 2000);
      }
    }

    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      if (code === DisconnectReason.loggedOut) {
        fs.rmSync(config.sessionDir, { recursive: true, force: true });
        console.log('🔑 The device was unlinked (logged out). Session cleared — start the bot again to link fresh.');
        return;
      }
      restarts++;
      if (restarts > 12) {
        console.error('✖ Too many reconnect attempts in a row — stopping. Check your internet and start again.');
        process.exit(1);
      }
      console.log(`↻ connection closed (${code || 'unknown'}) — reconnecting in 3s…`);
      setTimeout(start, 3000);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const m of messages || []) {
      // antidelete first: cache incoming messages / catch "deleted for
      // everyone" revokes (the command handler skips protocol messages)
      await antidel.observe(sock, m);
      // bot-superiority: 👑-claim commands / taunt rival bots when war mode
      // is on for this group (fire-and-forget — never slow the loop)
      botwar.observe(sock, m).catch(() => {});
      // eslint-disable-next-line no-await-in-loop
      await handleMessage(sock, m);
    }
  });

  sock.ev.on('group-participants.update', (evt) => {
    onGroupParticipants(sock, evt).catch(() => {});
  });

  return sock;
}

process.on('unhandledRejection', (e) => console.error('[unhandled]', e?.message || e));

console.log(`╭─────────────────────────────────────╮`);
console.log(`│  ⚡ ${config.botName}  v${config.botVersion}`);
console.log(`│  commands: ${commandsApi.list().length} loaded`);
console.log(`│  prefix: "${config.prefix}"  ·  every command works without it`);
console.log(`│  mode: ${config.defaultAccessMode}  ·  human mode: ${config.defaultHumanMode ? 'on' : 'off'}`);
console.log(`╰─────────────────────────────────────╯`);

startHealthServer();

start().catch((e) => {
  console.error('startup failed:', e?.stack || e?.message || e);
  process.exit(1);
});
