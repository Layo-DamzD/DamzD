// Bot-superiority mode (".botwar on|off", group admins only).
//
// Honesty first: a rival bot cannot be silenced from here — it runs on its
// owner's server and answers what it wants. What this module makes real is
// DamzD visibly OWNING the room:
//   1. Claim — every media command in a war group gets an instant 👑
//      reaction, so the crown lands before any rival bot can answer.
//   2. Taunt — if within 90s of a claimed command a DIFFERENT participant
//      (not the commander, not this bot) drops media — which is how rival
//      bots deliver songs/videos — DamzD answers with a supremacy line, at
//      most once per command. Plain human text never triggers it, and only
//      media-delivery commands are claimed so a human sharing a track after
//      ".kick" is never clapped at.
//
// State persists through the shared JSON state store (data/botwar.json), so
// Render restarts keep the switch flipped.
import path from "node:path";

import botConfig from "../../config/bot.config.js";
import { normalizeJid } from "../../lib/message-utils.js";
import { createJsonStateStore } from "../../lib/state-store.js";

const CLAIM_EMOJI = "👑";
const CLAIM_WINDOW_MS = 90_000;

const TAUNT_LINES = [
  "👑 *DamzD supremacy* — nice try, the crown stays here.",
  "👑 Too slow. *DamzD* already claimed that one.",
  "👑 *DamzD* serves first and serves better. Bow down.",
  "👑 The other bot tried. *DamzD* delivered. As always."
];

// Only commands that make bots fetch media are claimed/taunted.
const MEDIA_COMMANDS = new Set([
  "song", "play", "play2", "music", "video", "yt", "ytmp3", "ytmp4", "audio",
  "mp3", "mp4", "apk", "tiktok", "tiktok2", "insta", "instagram", "twitter",
  "x", "fb", "facebook", "media", "download", "ytdl", "aio", "spotify",
  "spotifydl", "sc", "soundcloud", "audius", "telegram", "wallpaper",
  "sticker", "ss", "git", "repo", "yts", "ytsearch", "playlist", "save"
]);

const store = createJsonStateStore({
  filePath: path.resolve(String(botConfig.dataDirectory || "./data"), "botwar.json"),
  defaults: { warGroups: {} }
});

// The per-group claim memory lives in-process: it only matters within a
// 90-second window, so a restart wiping it is harmless.
const claims = new Map(); // jid → { sender, command, at, taunted }

export function commandWordOf(text, prefix) {
  const mark = String(prefix || ".");
  const source = String(text || "");
  const body = source.startsWith(mark) ? source.slice(mark.length) : source;
  const first = body.trim().split(/\s+/)[0] || "";
  return first.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export function isWarMedia(message) {
  return Boolean(
    message?.audioMessage || message?.documentMessage || message?.imageMessage ||
    message?.videoMessage || message?.documentWithCaptionMessage
  );
}

// Pure decision core (unit-tested): what should the war engine do with this
// arrival? "claim" | "taunt" | null.
export function planWarReaction({ claim, sender, fromMe, media, isCommand, command, now = Date.now() }) {
  if (fromMe) return null;
  // A media command claims the crown even when no claim is on file yet —
  // this is how every new command gets its 👑.
  if (isCommand && MEDIA_COMMANDS.has(command)) return "claim";
  if (!claim || claim.taunted || claim.sender === sender) return null;
  if (now - claim.at > CLAIM_WINDOW_MS) return null;
  return media ? "taunt" : null;
}

export async function botWarEnabled(jid) {
  const state = await store.load();
  return Boolean(state.warGroups?.[jid]);
}

export async function setBotWar(jid, on) {
  const next = Boolean(on);
  await store.update(draft => {
    draft.warGroups = draft.warGroups || {};
    if (next) draft.warGroups[jid] = Date.now();
    else delete draft.warGroups[jid];
  });
  if (!next) claims.delete(jid);
  return next;
}

// Called for every real chat arrival from lib/whatsapp-runtime.js, before
// prefix routing, so both commands and rival answers are seen.
export async function maybeBotWar({ sock, msg, jid, text, prefix, config }) {
  if (!jid || !jid.endsWith("@g.us") || !msg?.key || msg.key.fromMe) return;
  if (!(await botWarEnabled(jid))) return;

  const sender = normalizeJid(String(msg.key.participant || jid));
  const selfIds = [sock?.user?.id, sock?.user?.lid].map(normalizeJid).filter(Boolean);
  if (sender && selfIds.includes(sender)) return;
  const command = commandWordOf(text, prefix);
  const isCommand = Boolean(command) && String(text || "").startsWith(String(prefix || "."));

  const reaction = planWarReaction({
    claim: claims.get(jid) || null,
    sender,
    fromMe: false,
    media: isWarMedia(msg.message),
    isCommand,
    command,
    now: Date.now()
  });

  if (reaction === "claim") {
    claims.set(jid, { sender, command, at: Date.now(), taunted: false });
    await sock.sendMessage(jid, { react: { text: CLAIM_EMOJI, key: msg.key } }).catch(() => {});
    return;
  }
  if (reaction === "taunt") {
    const claim = claims.get(jid);
    if (claim) claim.taunted = true;
    const line = TAUNT_LINES[Math.floor(Math.random() * TAUNT_LINES.length)];
    await sock.sendMessage(jid, { text: line }, { quoted: msg }).catch(() => {});
  }
}
