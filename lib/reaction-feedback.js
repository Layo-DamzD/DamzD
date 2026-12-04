// Execution feedback — the DamzD face answers as a sticker, the way the big
// bots confirm a command without dumping text. Success = face + green tick in
// the chat that ran the command; failure = face + red cross, and ONLY in the
// owner's own DM so a broken command is never advertised to a group. .ggs
// stays out of this entirely: its save confirmation is the plain 👍 reaction
// (owner rule — nothing in that chat may look tool-branded).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = {
  true: path.join(here, "../assets/reaction-tick.webp"),
  false: path.join(here, "../assets/reaction-x.webp")
};
const cache = new Map();

function stickerFor(ok) {
  const file = ASSETS[String(Boolean(ok))];
  if (cache.has(file)) return cache.get(file);
  try {
    const buffer = fs.readFileSync(file);
    if (!buffer.length) throw new Error("empty sticker asset");
    cache.set(file, buffer);
    return buffer;
  } catch {
    cache.set(file, null);
    return null;
  }
}

// The owner's switches: feedback is on unless explicitly disabled, and .ggs
// never takes the branded sticker (its 👍 stays the only trace). The typed
// name reaches us here — .gg resolves through the alias table, so both forms
// must be excluded by hand.
export function feedbackAllowed(config, commandName) {
  const name = String(commandName || "").toLowerCase().trim();
  if (name === "ggs" || name === "gg") return false;
  if (config && config.reactionFeedback === false) return false;
  return true;
}

// Failures speak only where nobody else is listening: the owner's own DM.
export function failureFeedbackTarget(jid, config) {
  const ownerDigits = String(config?.ownerNumber || "").replace(/\D/g, "");
  if (!ownerDigits) return "";
  const ownerJid = ownerDigits + "@s.whatsapp.net";
  return String(jid || "") === ownerJid ? ownerJid : "";
}

export async function reactResult({ sock, jid, msg, config, commandName }, ok) {
  try {
    if (!sock || !msg || !jid) return;
    if (!feedbackAllowed(config, commandName)) return;
    const sticker = stickerFor(ok);
    if (!sticker) return;
    const target = ok ? jid : failureFeedbackTarget(jid, config);
    if (!target) return;
    await sock.sendMessage(target, { sticker }, { quoted: msg });
  } catch { /* feedback is cosmetic — never break the command flow */ }
}
