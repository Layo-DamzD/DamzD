const WRAPPER_KEYS = [
  "ephemeralMessage",
  "viewOnceMessage",
  "viewOnceMessageV2",
  "viewOnceMessageV2Extension",
  "documentWithCaptionMessage",
  "deviceSentMessage"
];

export function normalizeJid(value) {
  if (typeof value !== "string" || !value.includes("@")) return "";
  const [name, ...domain] = value.trim().toLowerCase().split("@");
  return name.split(":")[0] + "@" + domain.join("@");
}

export function numberFromJid(value) {
  return String(value || "").split("@")[0].split(":")[0].replace(/\D/g, "");
}

export function unwrapMessage(message) {
  let current = message;
  for (let depth = 0; depth < 10 && current && typeof current === "object"; depth += 1) {
    const wrapper = WRAPPER_KEYS.find(key => current[key] && current[key].message);
    if (!wrapper) break;
    current = current[wrapper].message;
  }
  return current || {};
}

export function messageText(message) {
  const value = unwrapMessage(message);
  return String(
    value.conversation ||
    value.extendedTextMessage?.text ||
    value.imageMessage?.caption ||
    value.videoMessage?.caption ||
    value.documentMessage?.caption ||
    value.buttonsResponseMessage?.selectedDisplayText ||
    value.listResponseMessage?.title ||
    value.templateButtonReplyMessage?.selectedDisplayText ||
    ""
  ).trim();
}

export function getContextInfo(message) {
  const value = unwrapMessage(message);
  const keys = [
    "extendedTextMessage",
    "imageMessage",
    "videoMessage",
    "audioMessage",
    "documentMessage",
    "stickerMessage",
    "buttonsResponseMessage",
    "listResponseMessage",
    "templateButtonReplyMessage"
  ];
  for (const key of keys) {
    if (value[key]?.contextInfo) return value[key].contextInfo;
  }
  return null;
}

export function getMessageSender(msg, sock) {
  const key = msg?.key || {};
  if (key.participant) return normalizeJid(key.participant);
  if (key.fromMe) return normalizeJid(sock?.user?.id || sock?.user?.lid || key.remoteJid);
  return normalizeJid(key.remoteJid);
}

// Command failures speak their REASON, not a generic shrug — the owner asked
// "why" after the runtime's "could not be completed" mask hid actionable
// errors (a missing GROQ_API_KEY has a 3-step fix nobody could read). Tidy
// the whitespace so multi-line setup instructions stay readable, cap the
// length, and keep the generic line only for error-less throwables.
export function formatCommandError(error) {
  const detail = String(error?.message ?? "").replace(/[ \t]+/g, " ").trim().slice(0, 320);
  return detail ? "❌ " + detail : "❌ The command could not be completed. Please try again.";
}

// v2.6.8 (owner request): the reason then LEAVES the chat — group members see
// only the ❌ reaction, and the owner's DM gets the why (command, chat,
// reason). When the failure happens in the owner's own DM the reason is
// already private, so it shows right there. No owner configured → in-place.
export async function reportCommandFailure({ sock, config, jid, commandName, error }) {
  const ownerNumber = Array.isArray(config?.ownerNumbers) ? config.ownerNumbers.find(Boolean) : "";
  const ownerJid = ownerNumber ? String(ownerNumber).replace(/\D/g, "") + "@s.whatsapp.net" : "";
  const reason = formatCommandError(error);
  if (!ownerJid || jid === ownerJid) {
    await sock.sendMessage(jid, { text: reason });
    return "chat";
  }
  await sock.sendMessage(ownerJid, {
    text: "⚠️ ." + String(commandName || "command") + " failed in " +
      String(jid || "unknown chat") + ":\n" + reason
  });
  return "owner-dm";
}
