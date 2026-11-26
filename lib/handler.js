/**
 * Message dispatcher: prefix parsing, prefixless rules, permission checks,
 * antilink moderation, and group welcome greetings.
 */
const config = require('../config');
const store = require('./store');
const commandsApi = require('./commands');
const {
  jidNormalizedUser,
  pickMediaContent,
  contentToBuffer,
} = require('./utils');

// prefix can be changed at runtime with the .prefix command (store.data.prefix).
// The original config prefix and the extra prefixes ALWAYS keep working too,
// so you can never lock yourself out.
function getPrefixes() {
  const p = store.data.prefix || config.prefix;
  return [...new Set([p, config.prefix, ...(config.extraPrefixes || [])].filter(Boolean))];
}
const LINK_RE = /(https?:\/\/\S+|www\.\S+|chat\.whatsapp\.com\/\S+|wa\.me\/\S+)/i;

const metaCache = new Map(); // group jid → { meta, at }
const META_TTL = 60_000;

function extractText(m) {
  const c = m.message || {};
  return (
    c.conversation ||
    c.extendedTextMessage?.text ||
    c.imageMessage?.caption ||
    c.videoMessage?.caption ||
    c.documentMessage?.caption ||
    c.buttonsResponseMessage?.selectedButtonId ||
    c.listResponseMessage?.singleSelectReply?.selectedRowId ||
    ''
  );
}

async function getGroupMeta(sock, jid) {
  const hit = metaCache.get(jid);
  if (hit && Date.now() - hit.at < META_TTL) return hit.meta;
  const meta = await sock.groupMetadata(jid);
  metaCache.set(jid, { meta, at: Date.now() });
  return meta;
}

function participantIsAdmin(meta, jid) {
  if (!meta) return false;
  const target = jidNormalizedUser(jid);
  const p = (meta.participants || []).find((x) => jidNormalizedUser(x.id) === target);
  return !!p && (p.admin === 'admin' || p.admin === 'superadmin');
}

async function replyText(sock, m, text) {
  try {
    await sock.sendMessage(m.key.remoteJid, { text }, { quoted: m });
  } catch {}
}

function buildCtx(sock, m, opts) {
  const jid = m.key.remoteJid;
  const ctxInfo = m.message?.extendedTextMessage?.contextInfo;
  const quoted = ctxInfo?.quotedMessage || null;
  const quotedSender = ctxInfo?.participant ? jidNormalizedUser(ctxInfo.participant) : null;
  const mentioned = (ctxInfo?.mentionedJid || []).map((x) => jidNormalizedUser(x));

  return {
    sock,
    m,
    jid,
    sender: opts.sender,
    botJid: opts.botJid,
    ownerJid: opts.ownerJid,
    accessMode: opts.accessMode,
    isGroup: opts.isGroup,
    meta: opts.meta,
    senderAdmin: opts.senderAdmin,
    botAdmin: opts.botAdmin,
    isOwner: opts.isOwner,
    cmd: opts.cmd,
    name: opts.cmd.name,
    args: opts.tokens.slice(1),
    text: opts.tokens.slice(1).join(' ').trim(),
    raw: opts.raw,
    pushName: m.pushName || '',
    quoted,
    quotedSender,
    mentioned,

    reply(content, extra = {}) {
      return sock.sendMessage(
        jid,
        typeof content === 'string' ? { text: content } : content,
        { quoted: m, ...extra }
      );
    },
    send(content, extra = {}) {
      return sock.sendMessage(jid, content, extra);
    },
    react(emoji) {
      return sock.sendMessage(jid, { react: { text: emoji, key: m.key } }).catch(() => {});
    },

    // Media helpers -------------------------------------------------
    mediaFromSelfOrQuoted() {
      return pickMediaContent(m.message) || (quoted ? pickMediaContent(quoted) : null);
    },
    mediaFromQuoted() {
      return quoted ? pickMediaContent(quoted) : null;
    },
    async downloadMedia(found, maxBytes) {
      return contentToBuffer(found.content, found.type, maxBytes);
    },

    isAdmin(who) {
      return participantIsAdmin(opts.meta, who || opts.sender);
    },
  };
}

/** Group antilink: delete link messages from non-admins when enabled for that chat. */
async function maybeAntilink(sock, m, raw) {
  try {
    const jid = m.key.remoteJid;
    if (!jid.endsWith('@g.us') || m.key.fromMe) return;
    const chat = store.chat(jid);
    if (!chat.antilink) return;
    if (!LINK_RE.test(raw)) return;

    const sender = jidNormalizedUser(m.key.participant || '');
    const botJid = jidNormalizedUser(sock.user?.id || '');
    if (!sender || sender === botJid) return;
    const meta = await getGroupMeta(sock, jid).catch(() => null);
    if (participantIsAdmin(meta, sender)) return;

    // count a warning against the sender too
    chat.warnings = chat.warnings || {};
    chat.warnings[sender] = (chat.warnings[sender] || 0) + 1;
    store.save();

    await sock
      .sendMessage(jid, {
        delete: { remoteJid: jid, fromMe: false, id: m.key.id, participant: m.key.participant },
      })
      .catch(() => {});
    await sock
      .sendMessage(jid, {
        text: `🔗 @${sender.split('@')[0]} links aren't allowed here — message removed. (warning ${chat.warnings[sender]})`,
        mentions: [m.key.participant],
      })
      .catch(() => {});
  } catch {}
}

/** Group greetings: welcome on 'add', goodbye on 'remove' (per-chat, off by default). */
async function onGroupParticipants(sock, evt) {
  try {
    const { id: jid, action, participants } = evt || {};
    if (!jid || (action !== 'add' && action !== 'remove')) return;
    const chat = store.chat(jid);
    const setting = action === 'add' ? chat.welcome : chat.goodbye;
    if (!setting || !setting.on) return;

    const meta = await getGroupMeta(sock, jid).catch(() => null);
    const who = (participants || []).map((x) => jidNormalizedUser(x)).filter(Boolean);
    if (!who.length) return;

    let text =
      (setting.text && String(setting.text).trim()) ||
      (action === 'add' ? '👋 Welcome @user to *{group}*!' : '👋 {group} will miss @user — safe travels!');
    text = text
      .replace(/\{bot\}/g, config.botName)
      .replace(/\{group\}/g, meta?.subject || 'the group')
      .replace(/@user/g, '@' + who[0].split('@')[0]);

    await sock.sendMessage(jid, { text, mentions: who });
  } catch {}
}

/** Human mode: reply to a plain DM like a person (AI bridge if configured). */
async function humanChat(sock, m, jid, raw) {
  try {
    const { aiAsk } = require('./ai');
    const { humanReply } = require('./human');
    let text;
    if (config.ai && config.ai.endpoint && config.ai.apiKey) {
      await sock.sendPresenceUpdate('composing', jid).catch(() => {});
      text = await aiAsk(
        raw,
        `You are ${config.ownerName}'s WhatsApp assistant "${config.botName}" chatting casually on WhatsApp like a real person. Keep it short (1-3 sentences), warm, use plain WhatsApp text, no markdown headers or bullet lists.`
      );
    } else {
      text = humanReply();
    }
    await sock.sendMessage(jid, { text }, { quoted: m });
  } catch {
    try {
      const { humanReply } = require('./human');
      await sock.sendMessage(jid, { text: humanReply() }, { quoted: m });
    } catch {}
  }
}

async function handleMessage(sock, m) {
  try {
    if (!m?.message) return;
    const jid = m.key.remoteJid;
    if (!jid || jid === 'status@broadcast') return;
    if (
      m.message.protocolMessage ||
      m.message.reactionMessage ||
      m.message.pollUpdateMessage
    )
      return;

    const isGroup = jid.endsWith('@g.us');
    const raw = String(extractText(m) || '').trim();

    // ── identity (early — access mode and owner checks need it) ─
    const botJid = jidNormalizedUser(sock.user?.id || '');
    const sender = isGroup
      ? jidNormalizedUser(m.key.participant || jid)
      : jidNormalizedUser(jid);
    const ownerJid = config.ownerNumber
      ? `${String(config.ownerNumber).replace(/\D/g, '')}@s.whatsapp.net`
      : botJid; // no number configured → the linked account IS the owner

    // ── access mode: PRIVATE → only the owner can use the bot ──
    const accessMode = store.data.accessMode || config.defaultAccessMode || 'public';
    if (accessMode === 'private' && !m.key.fromMe && sender !== ownerJid) return;

    // ── prefix parsing ─────────────────────────────────────────
    let body = raw;
    let usedPrefix = false;
    for (const p of getPrefixes()) {
      if (body.startsWith(p)) {
        usedPrefix = true;
        body = body.slice(p.length).trimStart();
        break;
      }
    }
    const tokens = body.split(/\s+/).filter(Boolean);
    if (!tokens.length) return;

    // The bot's own outgoing texts must never fire prefixless commands
    // (loop guard). From your own phone, use the prefix: ".menu".
    if (m.key.fromMe && !usedPrefix) return;

    let cmd = commandsApi.find(tokens[0]);
    if (cmd && !usedPrefix) {
      const rule = isGroup ? config.prefixless.group : config.prefixless.private;
      const allowed =
        rule === 'all' || (Array.isArray(rule) && rule.includes(cmd.category));
      if (!allowed || (config.alwaysRequirePrefix || []).includes(cmd.name)) cmd = null;
    }

    // antilink only applies to plain (non-command) group messages
    if (!cmd && isGroup) await maybeAntilink(sock, m, raw);

    // human mode: plain (non-command) DMs get a natural, person-like reply
    if (!cmd) {
      const humanOn =
        store.data.humanMode !== undefined ? store.data.humanMode : config.defaultHumanMode;
      if (
        humanOn &&
        !isGroup &&
        !m.key.fromMe &&
        !jid.endsWith('@broadcast') &&
        raw.length >= 2
      ) {
        await humanChat(sock, m, jid, raw);
      }
      return;
    }

    // ── permission checks (with descriptive messages) ──────────
    const isOwner = m.key.fromMe || sender === ownerJid; // the linked account IS the owner

    if (cmd.privateOnly && isGroup) {
      return void (await replyText(sock, m, `❌ *${cmd.name}* works in private chat only — DM me and send it there.`));
    }
    if (cmd.groupOnly && !isGroup) {
      return void (await replyText(sock, m, `❌ *${cmd.name}* is a group command — add me to a group and send it there.`));
    }

    let meta = null;
    if (isGroup) meta = await getGroupMeta(sock, jid).catch(() => null);
    const senderAdmin = participantIsAdmin(meta, sender);
    const botAdmin = participantIsAdmin(meta, botJid);

    if (cmd.adminOnly && !senderAdmin && !isOwner) {
      // Fired without the prefix → stay quiet: casual words like "welcome to
      // our group" must not nag the chat. With the prefix → explain the rule.
      if (usedPrefix) {
        await replyText(sock, m, `🔒 *${cmd.name}* is for group admins only.`);
      }
      return;
    }
    if (cmd.needsBotAdmin && !botAdmin) {
      return void (await replyText(sock, m, `🤖 I need to be an *admin* for that — open the group → participants → tap me → *make admin*, then try again.`));
    }
    if (cmd.ownerOnly && !isOwner) {
      return void (await replyText(sock, m, `👑 *${cmd.name}* is for my owner only.`));
    }

    const ctx = buildCtx(sock, m, {
      cmd, tokens, raw, isGroup, meta, sender, botJid, ownerJid, accessMode,
      senderAdmin, botAdmin, isOwner,
    });
    await cmd.run(ctx);
  } catch (err) {
    console.error('[command error]', err?.message || err);
    await replyText(sock, m, `⚠️ Something broke while running that: ${err?.message || 'unknown error'}`);
  }
}

module.exports = { handleMessage, onGroupParticipants, getGroupMeta, participantIsAdmin };
