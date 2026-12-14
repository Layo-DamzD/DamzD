// Execution feedback — Batman-style emoji reactions on the command message
// itself (calibrated against Batman-md's own commands/song.js + spam.js:
// reactions ride the command message IN the chat that ran it — ❌ is not
// hidden to the owner's DM there, and it is not here anymore either).
// Success = ✅ on the command; failure = ❌ on the command, same chat.
// .ggs stays out of this entirely: its save confirmation is the plain 👍
// reaction (owner rule — nothing in that chat may look tool-branded).
export function feedbackAllowed(config, commandName) {
  const name = String(commandName || "").toLowerCase().trim();
  if (name === "ggs" || name === "gg") return false;
  if (config && config.reactionFeedback === false) return false;
  return true;
}

export async function reactResult({ sock, jid, msg, config, commandName }, ok) {
  try {
    if (!sock || !msg || !jid) return;
    if (!feedbackAllowed(config, commandName)) return;
    await sock.sendMessage(jid, { react: { text: ok ? "✅" : "❌", key: msg.key } });
  } catch { /* feedback is cosmetic — never break the command flow */ }
}

// The Batman song lifecycle — 🔍 searching, ⏳ working, 📥 delivering —
// driven from inside a command (commands/downloads.js .song). Same gates as
// the ✅/❌ feedback: the command's own chat, on its own message, .ggs excluded.
export async function reactProgress(ctx, emoji) {
  try {
    const text = String(emoji || "").trim().slice(0, 4);
    if (!text) return;
    if (!ctx || !ctx.sock || !ctx.msg || !ctx.jid) return;
    if (!feedbackAllowed(ctx.config, ctx.commandName)) return;
    await ctx.sock.sendMessage(ctx.jid, { react: { text, key: ctx.msg.key } });
  } catch { /* feedback is cosmetic — never break the command flow */ }
}

// .ggs runs its own quiet protocol ON the command message: 🔍 the moment a
// recovery attempt starts, 👍 when the save lands, ❌ when WhatsApp holds
// the bytes back. The ggs exclusion above only keeps the GENERIC ✅/❌
// machinery away — without this, a failed or slow .ggs gives the chat NO
// reaction at all (the owner's field report: "typing ggs does not even
// react"). Gated only by the global kill switch.
export async function reactGgs(ctx, emoji) {
  try {
    const text = String(emoji || "").trim().slice(0, 4);
    if (!text) return;
    if (!ctx || !ctx.sock || !ctx.msg || !ctx.jid) return;
    if (ctx.config && ctx.config.reactionFeedback === false) return;
    await ctx.sock.sendMessage(ctx.jid, { react: { text, key: ctx.msg.key } });
  } catch { /* feedback is cosmetic — never break the command flow */ }
}
