// Bot-superiority mode (".botwar on|off", group admins only) — lib/botwar.js.
// Honesty first: a rival bot cannot be silenced from here — it runs on its
// owner's server and answers what it wants. What this module makes real is
// DamzD visibly OWNING the group:
//   1. Claim — every media command in a war group gets an instant 👑
//      reaction, so the crown lands before any rival bot can answer.
//   2. Taunt — if within 90s of a claimed media command a DIFFERENT
//      participant (not the commander, not this bot) drops media — which is
//      how rival bots deliver songs/videos — DamzD answers with a supremacy
//      line, at most once per command. Plain human text never triggers it,
//      and only media-delivery commands are claimed/taunted so a human
//      sharing a track isn't clapped at.
// State persists in .data/botwar.json so Render restarts keep the switch.
const fs = require('fs');
const path = require('path');
const config = require('../config');

const FILE = path.join(__dirname, '..', '.data', 'botwar.json');
const CLAIM = '👑';
const TAUNTS = [
  '👑 *DamzD supremacy* — nice try, the crown stays here.',
  '👑 Too slow. *DamzD* already claimed that one.',
  '👑 *DamzD* serves first and serves better. Bow down.',
  '👑 The other bot tried. *DamzD* delivered. As always.',
];
// Only commands that make bots fetch media are claimed/taunted — a human
// sharing an audio file after a .kick must never get clapped at.
const MEDIA_CMDS = new Set([
  'song', 'play', 'music', 'video', 'ytmp3', 'ytmp4', 'audio', 'mp3', 'mp4',
  'apk', 'tiktok', 'insta', 'instagram', 'twitter', 'x', 'fb', 'facebook',
  'media', 'download', 'ytdl', 'spotify', 'spotifydl', 'aio', 'sc',
  'soundcloud', 'audius', 'telegram', 'wallpaper', 'sticker', 'ss', 'git',
  'repo', 'yts', 'ytsearch', 'playlist',
]);

let warState = {};
let lastClaim = {}; // jid → { sender, cmd, at, taunted }
try { warState = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { warState = {}; }
function save() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(warState));
  } catch { /* best effort — war mode still works in-memory */ }
}
function isOn(jid) { return Boolean(warState[jid]); }
function setWar(jid, on) {
  if (on) warState[jid] = Date.now();
  else {
    delete warState[jid];
    delete lastClaim[jid];
  }
  save();
  return isOn(jid);
}
function normJid(j) { return String(j || '').split(':')[0]; }
function commandWord(text) {
  const p = (config.prefix || '.')[0] === '.' || (config.prefix || '.').length ? config.prefix : '.';
  if (!text || !text.startsWith(p)) return '';
  const first = text.slice(p.length).trim().split(/\s+/)[0] || '';
  return first.toLowerCase().replace(/[^\w]/g, '');
}
async function observe(sock, m) {
  try {
    const jid = m.key?.remoteJid;
    if (!jid || !jid.endsWith('@g.us') || m.key.fromMe || !isOn(jid)) return;
    const sender = normJid(m.key.participant || jid);
    const me = normJid(sock.user?.id);
    const text = m.message?.conversation || m.message?.extendedTextMessage?.text || '';
    const word = commandWord(text);
    if (word && MEDIA_CMDS.has(word)) {
      // Claim instantly — the crown lands before any rival bot can answer.
      lastClaim[jid] = { sender, cmd: word, at: Date.now(), taunted: false };
      await sock.sendMessage(jid, { react: { text: CLAIM, key: m.key } }).catch(() => {});
      return;
    }
    // Rival-bot media answer inside the claim window → one taunt, once.
    const claim = lastClaim[jid];
    if (!claim || claim.taunted || claim.sender === sender || sender === me) return;
    if (Date.now() - claim.at > 90_000) return;
    const msg = m.message || {};
    const hasMedia = Boolean(msg.audioMessage || msg.documentMessage || msg.imageMessage
      || msg.videoMessage || msg.documentWithCaptionMessage);
    if (!hasMedia) return;
    claim.taunted = true;
    const line = TAUNTS[Math.floor(Math.random() * TAUNTS.length)];
    await sock.sendMessage(jid, { text: line }, { quoted: m }).catch(() => {});
  } catch { /* war mode must never break the message loop */ }
}
module.exports = { observe, isOn, setWar };
