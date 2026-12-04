// Execution feedback — Batman-style emoji reactions on the command message
// itself (owner call: the face stickers read wrong, the classic bots react).
// Success = ✅ in the chat that ran the command; failure = ❌, and ONLY in the
// owner's own DM so a broken command is never advertised to a group. .ggs
// stays out of this entirely: its save confirmation is the plain 👍 reaction
// (owner rule — nothing in that chat may look tool-branded).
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
    const emoji = ok ? "✅" : "❌";
    const target = ok ? jid : failureFeedbackTarget(jid, config);
    if (!target) return;
    await sock.sendMessage(target, { react: { text: emoji, key: msg.key } });
  } catch { /* feedback is cosmetic — never break the command flow */ }
}
