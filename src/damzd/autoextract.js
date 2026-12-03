// Auto-extract — the owner rule that made .ggs worth building, taken to its
// end: a view-once that arrives in full is forwarded to the owner's own chat
// the moment its bytes are captured, with the REAL phone number of who sent
// it (WhatsApp LIDs hide numbers, so the caption resolves the LID back to a
// phone through the runtime's lid mapping). Nothing appears in the original
// chat — no reaction, no message — the media simply lands in the owner's DM.
// .ggs keeps working on the same stash; this only removes the typing.
import fs from "node:fs";
import path from "node:path";

import { normalizeJid } from "../../lib/message-utils.js";
import { POWERED_FOOTER } from "../../lib/api-client.js";
import { resolveJidNumber } from "./lid.js";
import { findCachedViewOnce, readCachedMedia } from "./viewonce.js";

const MAX_WAIT_MS = 28000; // covers the stash's 1.2s / 6s / 20s capture ladder
const POLL_MS = 1500;
const MAX_DELIVERED = 500;

let delivered = null; // Set of "chat|stanzaId" — survives restarts on disk
let deliveredPath = "";

function loadDelivered(dataDirectory) {
  if (delivered) return delivered;
  deliveredPath = path.join(path.resolve(String(dataDirectory || "./data")), "autoextract-delivered.json");
  try {
    const raw = JSON.parse(fs.readFileSync(deliveredPath, "utf8"));
    delivered = new Set(Array.isArray(raw.ids) ? raw.ids.slice(-MAX_DELIVERED) : []);
  } catch {
    delivered = new Set();
  }
  return delivered;
}

function markDelivered(key) {
  if (!delivered) return;
  delivered.add(key);
  if (delivered.size > MAX_DELIVERED) {
    delivered = new Set([...delivered].slice(-MAX_DELIVERED));
  }
  try { fs.writeFileSync(deliveredPath, JSON.stringify({ ids: [...delivered] })); } catch { /* passive */ }
}

export function shouldAutoExtract(msg, config) {
  if (!config || config.autoViewOnce === false) return false;
  if (!msg?.key?.id) return false;
  if (msg.key.fromMe === true) return false; // the owner's own sends already live on their phone
  return true;
}

export function autoExtractChatLabel(chatJid) {
  return String(chatJid || "").endsWith("@g.us") ? "a group" : "";
}

// LIDs hide phone numbers — resolve the sender (participant first, then the
// DM peer) back to real digits for the caption, with a plain fallback.
export async function describeAutoExtractSource(sock, entry, chat) {
  const candidates = [entry?.sender, chat].filter(Boolean);
  for (const candidate of candidates) {
    const resolved = await resolveJidNumber(sock, candidate);
    if (resolved?.number) {
      const where = autoExtractChatLabel(chat);
      return "+" + resolved.number + (where ? " · in " + where : "");
    }
  }
  const where = autoExtractChatLabel(chat);
  return where ? "a hidden number · in " + where : "a hidden number";
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function payloadFor(kind, buffer, node) {
  if (kind === "video") return { video: buffer, mimetype: node?.mimetype || "video/mp4" };
  if (kind === "audio") return { audio: buffer, mimetype: node?.mimetype || "audio/mpeg", ptt: node?.ptt === true };
  if (kind === "sticker") return { sticker: buffer };
  return { image: buffer };
}

export async function deliverAutoViewOnce({ sock, msg, config }) {
  try {
    if (!sock || !shouldAutoExtract(msg, config)) return;
    const ownerDigits = String(config.ownerNumber || "").replace(/\D/g, "");
    if (!ownerDigits) return;
    const chat = normalizeJid(String(msg.key.remoteJid || ""));
    const stanzaId = String(msg.key.id || "");
    if (!chat || !stanzaId) return;
    const key = chat + "|" + stanzaId;
    loadDelivered(config.dataDirectory);
    if (delivered.has(key)) return;

    // The capture ladder needs its passes — poll until the bytes exist.
    let buffer = null;
    let entry = null;
    for (let waited = 0; waited <= MAX_WAIT_MS && !buffer; waited += POLL_MS) {
      await sleep(POLL_MS);
      entry = findCachedViewOnce(chat, stanzaId) || findCachedViewOnce("", stanzaId);
      buffer = entry ? readCachedMedia(entry) : null;
    }
    if (!buffer || !entry) return; // withheld or slow — the stash keeps it for .ggs

    const ownerJid = ownerDigits + "@s.whatsapp.net";
    const source = await describeAutoExtractSource(sock, entry, chat);
    const kind = entry.kind || "image";
    if (kind === "audio") {
      await sock.sendMessage(ownerJid, payloadFor(kind, buffer, entry.node));
      await sock.sendMessage(ownerJid, { text: "👀 Auto-saved voice note\nFrom: " + source + "\n\n" + POWERED_FOOTER });
    } else if (kind === "sticker") {
      await sock.sendMessage(ownerJid, payloadFor(kind, buffer, entry.node));
      await sock.sendMessage(ownerJid, { text: "👀 Auto-saved sticker\nFrom: " + source + "\n\n" + POWERED_FOOTER });
    } else {
      await sock.sendMessage(ownerJid, {
        ...payloadFor(kind, buffer, entry.node),
        caption: "👀 Auto-saved view-once\nFrom: " + source + "\n\n" + POWERED_FOOTER
      });
    }
    markDelivered(key);
  } catch { /* auto-extract is best-effort and must never break the runtime */ }
}
