/**
 * PRIVACY — ggs (view-once unlock → saves to your DM, replacing .vv and .vv2),
 * antidel (deleted-message recovery to your DM, view-once included),
 * delete/unsend, pp, forward, edit, and chat management (pin, archive,
 * mute, disappear, read states, block, banchecker).
 */
const store = require('../lib/store');
const { contentToBuffer, jidNormalizedUser } = require('../lib/utils');

const EXT_BY_MIME = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'audio/ogg': 'ogg',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'application/pdf': 'pdf',
};

function quotedKey(ctx) {
  const ctxInfo = ctx.m.message?.extendedTextMessage?.contextInfo;
  if (!ctx.quoted || !ctxInfo?.stanzaId) return null;
  return {
    remoteJid: ctx.jid,
    fromMe: ctx.quotedSender === ctx.botJid,
    id: ctxInfo.stanzaId,
    participant: ctxInfo.participant,
  };
}

async function chatModify(ctx, mod, okText) {
  await ctx.sock.chatModify(mod, ctx.jid);
  await ctx.reply(okText);
}

module.exports = [
  {
    name: 'ggs',
    aliases: [],
    category: 'privacy',
    desc: "Unlock a view-once photo/video/voice note — reply to it with ggs and it is saved to your DM (your chat with yourself). Only a 🔓 reaction shows in the chat — no message from me, no trace",
    short: 'save view-once media to your DM',
    usage: 'ggs (reply to the view-once message) · ggs file = save as a raw file',
    async run(ctx) {
      const found = ctx.mediaFromQuoted();
      if (!ctx.quoted || !found) {
        return ctx.reply(
          '🔓 *ggs* — save view-once media to your DM\n' +
            "Reply to the view-once photo/video/voice note with *ggs* and I'll unlock it and save it to your DM (your personal chat with yourself).\n" +
            'In the chat where it was sent I only drop a 🔓 reaction on the message — nothing else, no trace of me.\n' +
            'Add *file* (*ggs file*) to save it as a raw file with no re-compression.'
        );
      }
      if (found.type === 'sticker') {
        return ctx.reply("View-once *stickers* can't be unlocked — WhatsApp doesn't send me the media for those. Photos, videos, voice notes and documents all work.");
      }
      await ctx.react('🔓');
      const buf = await contentToBuffer(found.content, found.type);

      // where the media came from, for the DM caption
      let source = 'a private chat';
      if (ctx.isGroup) {
        source = `the group *${(ctx.meta && ctx.meta.subject) || 'group'}*`;
      } else if (jidNormalizedUser(ctx.jid) !== ctx.ownerJid) {
        source = `your chat with +${String(ctx.jid).split('@')[0]}`;
      }
      const origCaption = found.caption.trim();
      const dmCaption =
        `🔓 *unlocked* — from ${source}` +
        (origCaption ? `\n\n${origCaption}` : '');

      // everything lands in the DM (your "message yourself" chat) —
      // the original chat only ever gets the 🔓 reaction, never a message.
      const dm = ctx.ownerJid;
      if ((ctx.args[0] || '').toLowerCase() === 'file') {
        const mime = found.content.mimetype || 'application/octet-stream';
        const ext = EXT_BY_MIME[mime] || String(found.content.fileName || '').split('.').pop() || 'bin';
        await ctx.sock.sendMessage(dm, {
          document: buf,
          mimetype: mime,
          fileName: found.content.fileName || `ggs-${Date.now()}.${ext}`,
          caption: dmCaption,
        });
        return;
      }
      if (found.type === 'image') await ctx.sock.sendMessage(dm, { image: buf, caption: dmCaption });
      else if (found.type === 'video') await ctx.sock.sendMessage(dm, { video: buf, caption: dmCaption });
      else if (found.type === 'audio')
        await ctx.sock.sendMessage(dm, { audio: buf, mimetype: found.content.mimetype || 'audio/mpeg', ptt: !!found.content.ptt });
      else
        await ctx.sock.sendMessage(dm, {
          document: buf,
          mimetype: found.content.mimetype || 'application/octet-stream',
          fileName: found.content.fileName || 'ggs-file',
          caption: dmCaption,
        });
    },
  },
  {
    name: 'antidel',
    aliases: ['antidelete'],
    category: 'privacy',
    desc: 'Antidelete — when someone unsends (deletes) a message, I quietly recover the original to your DM. Texts, photos, videos, voice notes and even view-once all work. Nothing is said in the chat where it was deleted',
    short: 'recover deleted messages to your DM',
    usage: 'antidel on · off',
    ownerOnly: true,
    async run(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      if (arg === 'on' || arg === 'off') {
        store.data.antidel = arg === 'on';
        store.save();
        return ctx.reply(
          arg === 'on'
            ? '🗑 Antidelete is *ON*.\nIf anyone unsends a message, the original lands in your DM (message yourself) — texts, photos, videos, voice notes, even *view-once*. The chat itself stays untouched, no trace.'
            : '🗑 Antidelete is *OFF* — deleted messages are gone for good.'
        );
      }
      const on = store.data.antidel !== false;
      return ctx.reply(
        `🗑 Antidelete is currently *${on ? 'ON' : 'OFF'}*.\n` +
          'When ON: anyone who unsends a message gets it recovered quietly to your DM — including view-once. The chat stays clean.\n' +
          'Switch with *antidel on* / *antidel off*.'
      );
    },
  },
  {
    name: 'delete',
    aliases: ['del', 'unsend'],
    category: 'privacy',
    desc: "Delete a message I sent — reply to it with delete",
    short: 'let me delete my own message',
    usage: 'delete (reply to one of my messages)',
    async run(ctx) {
      const key = quotedKey(ctx);
      if (!key) return ctx.reply('Reply to one of *my* messages with *delete* and I\'ll pull it back.');
      if (!key.fromMe && !ctx.botAdmin) {
        return ctx.reply("I can only pull back my own messages. (Make me a group admin and I'll also be able to delete anyone's link spam etc.)");
      }
      await ctx.send({ delete: key });
    },
  },
  {
    name: 'edit',
    aliases: [],
    category: 'privacy',
    desc: 'Edit a message I sent — reply to it with edit <new text>',
    short: 'edit my last message',
    usage: 'edit <new text> (reply to one of my messages)',
    async run(ctx) {
      const key = quotedKey(ctx);
      if (!key) return ctx.reply('Reply to one of *my* messages with *edit <new text>*.');
      if (!key.fromMe) return ctx.reply('I can only edit *my own* messages.');
      if (!ctx.text) return ctx.reply('What should the new text be? e.g. *edit actually, let\'s meet at 5pm*');
      await ctx.sock.sendMessage(ctx.jid, { text: ctx.text }, { edit: key });
    },
  },
  {
    name: 'forward',
    aliases: [],
    category: 'privacy',
    desc: 'Forward a replied-to message here — media keeps its quality',
    short: 'forward a message',
    usage: 'forward (reply to any message)',
    async run(ctx) {
      const key = quotedKey(ctx);
      if (!key) return ctx.reply('Reply to the message you want forwarded, then send *forward*.');
      await ctx.sock.sendMessage(ctx.jid, { forward: { key, message: ctx.quoted } }, { quoted: ctx.m });
    },
  },
  {
    name: 'pp',
    aliases: ['dp', 'profilepic'],
    category: 'privacy',
    desc: "Show the profile picture of the person you're chatting with — in a DM just send pp (their photo, never yours); in a group reply to their message or @mention them",
    short: "grab the other person's profile picture",
    usage: "pp (DM: no args needed · group: reply or @mention)",
    async run(ctx) {
      // "the person I'm chatting with": in a DM that's the chat itself —
      // never the linked account. In a group you have to point at someone.
      const dmPeer = ctx.isGroup ? null : jidNormalizedUser(ctx.jid);
      const target = ctx.quotedSender || ctx.mentioned[0] || dmPeer;
      if (!target) {
        return ctx.reply(
          "Who? In a group, reply to their message or @mention them — in a DM just send *pp* and I'll pull the profile picture of the person you're chatting with."
        );
      }
      const display = '@' + String(target).split('@')[0];
      let url = null;
      try {
        url = await ctx.sock.profilePictureUrl(target, 'image');
      } catch {}
      if (!url) return ctx.reply(`${display} has no profile photo set (or WhatsApp won't show it to me).`);
      await ctx.send({ image: { url }, caption: `🖼 profile picture of ${display}` }, { quoted: ctx.m });
    },
  },
  {
    name: 'pin',
    aliases: [],
    category: 'privacy',
    desc: 'Pin this chat to the top of your WhatsApp list',
    short: 'pin this chat',
    usage: 'pin',
    async run(ctx) {
      await chatModify(ctx, { pinned: Math.floor(Date.now() / 1000) }, '📌 Chat pinned — quick access sorted.');
    },
  },
  {
    name: 'unpin',
    aliases: [],
    category: 'privacy',
    desc: 'Unpin this chat',
    short: 'unpin this chat',
    usage: 'unpin',
    async run(ctx) {
      await chatModify(ctx, { pinned: null }, '📌 Chat unpinned.');
    },
  },
  {
    name: 'archive',
    aliases: [],
    category: 'privacy',
    desc: 'Archive this chat',
    short: 'archive this chat',
    usage: 'archive',
    async run(ctx) {
      await chatModify(ctx, { archived: true }, '🗄️ Chat archived.');
    },
  },
  {
    name: 'unarchive',
    aliases: [],
    category: 'privacy',
    desc: 'Unarchive this chat',
    short: 'unarchive this chat',
    usage: 'unarchive',
    async run(ctx) {
      await chatModify(ctx, { archived: false }, '🗄️ Chat unarchived.');
    },
  },
  {
    name: 'mutechat',
    aliases: [],
    category: 'privacy',
    desc: 'Mute this chat: mutechat 8h / 24h / 7d / forever',
    short: 'mute this chat',
    usage: 'mutechat 8h · 24h · 7d · forever',
    async run(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      const spans = { '8h': 8 * 3600e3, '24h': 24 * 3600e3, '7d': 7 * 86400e3, forever: -1 };
      if (!spans[arg]) {
        return ctx.reply('How long? *mutechat 8h* · *mutechat 24h* · *mutechat 7d* · *mutechat forever*');
      }
      await chatModify(ctx, { muted: spans[arg] === -1 ? -1 : Date.now() + spans[arg] }, `🔇 Chat muted (${arg}). Unmute with *unmutechat*.`);
    },
  },
  {
    name: 'unmutechat',
    aliases: [],
    category: 'privacy',
    desc: 'Unmute this chat',
    short: 'unmute this chat',
    usage: 'unmutechat',
    async run(ctx) {
      await chatModify(ctx, { muted: null }, '🔊 Chat unmuted.');
    },
  },
  {
    name: 'readchat',
    aliases: [],
    category: 'privacy',
    desc: 'Mark this chat as read',
    short: 'mark chat as read',
    usage: 'readchat',
    async run(ctx) {
      await chatModify(ctx, { markRead: true, lastMessagetimestamp: Math.floor(Date.now() / 1000) }, '✅ Marked as read.');
    },
  },
  {
    name: 'unreadchat',
    aliases: [],
    category: 'privacy',
    desc: 'Mark this chat as unread (the little badge comes back)',
    short: 'mark chat as unread',
    usage: 'unreadchat',
    async run(ctx) {
      await chatModify(ctx, { markRead: false, lastMessagetimestamp: Math.floor(Date.now() / 1000) }, '🔵 Marked as unread.');
    },
  },
  {
    name: 'disappear',
    aliases: ['ephemeral'],
    category: 'privacy',
    desc: 'Disappearing messages for this chat: off / 24h / 7d / 90d',
    short: 'disappearing messages',
    usage: 'disappear off · 24h · 7d · 90d',
    async run(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      const spans = { off: 0, '24h': 86400, '7d': 604800, '90d': 7776000 };
      if (!(arg in spans)) {
        return ctx.reply('Duration? *disappear off* · *disappear 24h* · *disappear 7d* · *disappear 90d*');
      }
      await chatModify(ctx, { disappearingMessages: { ephemeral: spans[arg] } }, `⏳ Disappearing messages: *${arg}* — new messages in this chat ${arg === 'off' ? 'stay forever.' : `vanish after ${arg}.`}`);
    },
  },
  {
    name: 'block',
    aliases: [],
    category: 'privacy',
    desc: 'Block a contact — reply to their message or send their number',
    short: 'block a contact',
    usage: 'block (@user · reply · number)',
    ownerOnly: true,
    async run(ctx) {
      const target = ctx.quotedSender || ctx.mentioned[0] || ((ctx.args[0] || '').replace(/\D/g, '').length >= 7 ? `${ctx.args[0].replace(/\D/g, '')}@s.whatsapp.net` : null);
      if (!target) return ctx.reply('Block who? Reply to their message, @mention them, or send *block 23480…*.');
      if (target === ctx.sender) return ctx.reply("That's you 😅 — you can't block yourself.");
      await ctx.sock.updateBlockStatus(target, 'block');
      await ctx.reply(`🚫 Blocked @${String(target).split('@')[0]}. Unblock anytime with *unblock ${String(target).split('@')[0]}*.`, { mentions: [target] });
    },
  },
  {
    name: 'unblock',
    aliases: [],
    category: 'privacy',
    desc: 'Unblock a contact',
    short: 'unblock a contact',
    usage: 'unblock <number>',
    ownerOnly: true,
    async run(ctx) {
      const target = ctx.quotedSender || ctx.mentioned[0] || ((ctx.args[0] || '').replace(/\D/g, '').length >= 7 ? `${ctx.args[0].replace(/\D/g, '')}@s.whatsapp.net` : null);
      if (!target) return ctx.reply('Unblock who? Send their number — e.g. *unblock 23480…*.');
      await ctx.sock.updateBlockStatus(target, 'unblock');
      await ctx.reply(`✅ Unblocked @${String(target).split('@')[0]}.`, { mentions: [target] });
    },
  },
  {
    name: 'banchecker',
    aliases: ['checkwa'],
    category: 'privacy',
    desc: 'Check if a number is on WhatsApp',
    short: 'is this number on WhatsApp?',
    usage: 'banchecker <number with country code>',
    async run(ctx) {
      const num = (ctx.args[0] || '').replace(/\D/g, '');
      if (num.length < 7) return ctx.reply('Send the number with country code — e.g. *banchecker 2348012345678*.');
      const res = await ctx.sock.onWhatsApp(`${num}@s.whatsapp.net`);
      if (res?.[0]?.exists) {
        await ctx.reply(`✅ +${num} is on WhatsApp.`);
      } else {
        await ctx.reply(`❌ +${num} is NOT on WhatsApp — the number is wrong or not registered.`);
      }
    },
  },
];
