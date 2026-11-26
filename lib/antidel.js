/**
 * ANTIDELETE — keeps a short-lived copy of incoming messages (texts, media,
 * view-once included) so that when someone unsends/deletes a message, the
 * original is recovered and quietly delivered to your DM (your "message
 * yourself" chat). Nothing is ever said in the chat where the deletion
 * happened — no trace, exactly like ggs.
 *
 * Toggle with the `antidel on` / `antidel off` command (store.data.antidel,
 * ON by default).
 */
const config = require('../config');
const store = require('./store');
const {
  pickMediaContent,
  unwrapMessage,
  contentToBuffer,
  jidNormalizedUser,
} = require('./utils');

const CACHE_MAX = 600; // newest 600 messages are recoverable
const CACHE_TTL = 6 * 60 * 60e3; // …and only for 6 hours

const cache = new Map(); // "jid:messageId" → { m, sender, at }

function isEnabled() {
  return store.data.antidel !== false; // ON unless explicitly switched off
}

function keyOf(jid, id) {
  return `${jid}:${id}`;
}

function prune() {
  const now = Date.now();
  for (const [k, v] of cache) {
    if (now - v.at > CACHE_TTL) cache.delete(k);
    else break; // insertion-ordered — everything after is newer
  }
}

function remember(m) {
  if (m.key?.fromMe) return; // your own sends are deliberate — track others only
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  const jid = m.key.remoteJid;
  cache.set(keyOf(jid, m.key.id), {
    m,
    sender: jidNormalizedUser(m.key.participant || jid),
    at: Date.now(),
  });
}

function meJid(sock) {
  return jidNormalizedUser(sock?.user?.id || '');
}

function ownerJidOf(sock) {
  return config.ownerNumber
    ? `${String(config.ownerNumber).replace(/\D/g, '')}@s.whatsapp.net`
    : meJid(sock);
}

async function chatName(sock, jid, ownerJid) {
  if (jid.endsWith('@g.us')) {
    try {
      return `the group *${(await sock.groupMetadata(jid)).subject}*`;
    } catch {}
    return 'a group';
  }
  if (jidNormalizedUser(jid) === ownerJid) return 'your DM';
  return `your chat with +${String(jid).split('@')[0]}`;
}

/** Deliver a recovered message to the owner's DM. */
async function recover(sock, hit, origJid, origSender, actor) {
  const ownerJid = ownerJidOf(sock);
  const where = await chatName(sock, origJid, ownerJid);
  const isMe = actor === meJid(sock);
  const actorBit =
    actor && actor !== origSender
      ? `\n🗑 deleted by: +${String(actor).split('@')[0]}${isMe ? ' (you)' : ''}`
      : '';

  const header =
    `⚠️ *Deleted message recovered*\n` +
    `┃ from: ${where}\n` +
    `┃ sender: +${String(origSender).split('@')[0]}${actorBit}\n` +
    `╰────────────────`;

  const found = pickMediaContent(hit.m.message);

  // media (photo / video / voice note / document / sticker / view-once)
  if (found) {
    const cap = header + (found.caption ? `\n\n${found.caption}` : '');
    if (found.type === 'sticker') {
      const buf = await contentToBuffer(found.content, 'sticker');
      await sock.sendMessage(ownerJid, { sticker: buf });
      await sock.sendMessage(ownerJid, { text: header }).catch(() => {});
      return;
    }
    const buf = await contentToBuffer(found.content, found.type);
    if (found.type === 'image') await sock.sendMessage(ownerJid, { image: buf, caption: cap });
    else if (found.type === 'video') await sock.sendMessage(ownerJid, { video: buf, caption: cap });
    else if (found.type === 'audio')
      await sock.sendMessage(ownerJid, {
        audio: buf,
        mimetype: found.content.mimetype || 'audio/mpeg',
        ptt: !!found.content.ptt,
      });
    else
      await sock.sendMessage(ownerJid, {
        document: buf,
        mimetype: found.content.mimetype || 'application/octet-stream',
        fileName: found.content.fileName || 'recovered-file',
        caption: cap,
      });
    return;
  }

  // plain text / link / reply
  const body = unwrapMessage(hit.m.message || {});
  const text =
    body.conversation ||
    body.extendedTextMessage?.text ||
    body.buttonsResponseMessage?.selectedButtonId ||
    '';
  if (!text) return; // nothing meaningful to recover
  await sock.sendMessage(ownerJid, { text: `${header}\n\n${text}` });
}

/** A REVOKE (message deleted for everyone) came in — try to recover it. */
async function onRevoke(sock, m) {
  if (!isEnabled()) return;
  const proto = m.message.protocolMessage;
  const origKey = proto?.key;
  if (!origKey?.id) return;
  const origJid = jidNormalizedUser(origKey.remoteJid || m.key.remoteJid || '');
  if (!origJid || origJid === 'status@broadcast') return;

  const hit = cache.get(keyOf(origJid, origKey.id));
  if (!hit) return; // deleted something sent before we saw it — stay quiet

  // the actor: whoever sent the revoke (self / peer / group admin)
  const isGroup = (m.key.remoteJid || '').endsWith('@g.us');
  const actor = m.key.fromMe
    ? meJid(sock)
    : jidNormalizedUser(
        isGroup ? m.key.participant || '' : m.key.remoteJid || ''
      ) || hit.sender;

  try {
    await recover(sock, hit, origJid, hit.sender, actor);
  } catch {
    // media expired or delivery failed — say what happened, never stay silent wrong
    try {
      await sock.sendMessage(
        ownerJidOf(sock),
        {
          text:
            `⚠️ *A deleted message slipped away*\n` +
            `┃ from: ${await chatName(sock, origJid, ownerJidOf(sock))}\n` +
            `┃ sender: +${String(hit.sender).split('@')[0]}\n` +
            `╰────────────────\n` +
            `(the content expired before it could be pulled back)`,
        }
      );
    } catch {}
  }
  cache.delete(keyOf(origJid, origKey.id));
}

/**
 * Feed every incoming message through here (before the command handler).
 * Normal messages are cached; REVOKE protocol messages trigger recovery.
 */
async function observe(sock, m) {
  try {
    if (!m?.message || !m.key?.remoteJid) return;
    if (m.key.remoteJid === 'status@broadcast') return;

    const proto = m.message.protocolMessage;
    if (proto) {
      // ProtocolMessageType.REVOKE === 0 — "deleted for everyone"
      if (proto.type === 0 || proto.type === 'REVOKE') await onRevoke(sock, m);
      return;
    }
    if (m.message.reactionMessage || m.message.pollUpdateMessage) return;
    if (!isEnabled()) return;
    prune();
    remember(m);
  } catch {
    // antidelete must never break message handling
  }
}

module.exports = { observe, isEnabled, CACHE_MAX, CACHE_TTL };
