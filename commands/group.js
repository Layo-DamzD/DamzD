/**
 * GROUP — admin & moderation tools (kick, add, promote, demote, tagall,
 * hidetag, groupinfo, antilink, welcome, goodbye, linkgc, closegc, opengc,
 * leave, revoke, admins, groupjid, getgcpp, groupcount, groupname,
 * groupdesc, warn, warnlist).
 */
const store = require('../lib/store');
const botwar = require('../lib/botwar');
const config = require('../config');

function digits(jid) {
  return String(jid || '').split('@')[0];
}

function at(jid) {
  return '@' + digits(jid);
}

/** From: quoted message → @mention → bare number in args. Returns a full jid or null. */
function resolveTarget(ctx, preferArgs = false) {
  if (!preferArgs) {
    if (ctx.quotedSender) return ctx.quotedSender;
    if (ctx.mentioned.length) return ctx.mentioned[0];
    const n = (ctx.args[0] || '').replace(/\D/g, '');
    if (n.length >= 7) return `${n}@s.whatsapp.net`;
    return null;
  }
  const n = (ctx.args[0] || '').replace(/\D/g, '');
  if (n.length >= 7) return `${n}@s.whatsapp.net`;
  if (ctx.quotedSender) return ctx.quotedSender;
  if (ctx.mentioned.length) return ctx.mentioned[0];
  return null;
}

async function participants(ctx) {
  const meta = ctx.meta || (await ctx.sock.groupMetadata(ctx.jid));
  return meta.participants || [];
}

module.exports = [
  {
    name: 'kick',
    aliases: ['remove'],
    category: 'group',
    desc: 'Remove someone from the group — reply to their message, @mention them, or send their number',
    short: 'remove a member',
    usage: 'kick (@user · reply · kick 23480…)',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      const target = resolveTarget(ctx);
      if (!target) {
        return ctx.reply('Who am I removing? Reply to their message with *kick*, @mention them, or send *kick 23480…*.');
      }
      if (at(target) === at(ctx.sender)) {
        return ctx.reply("That's you 😅 — if you want out, leave the group the normal way (group info → exit group).");
      }
      if (at(target) === at(ctx.botJid)) {
        return ctx.reply('You want me to remove… myself? I pass 😄');
      }
      if (ctx.isAdmin(target)) {
        return ctx.reply(`${at(target)} is an *admin* — I won't remove an admin. Demote them first (*demote ${digits(target)}*), then kick.`);
      }
      await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'remove');
      await ctx.reply(`✅ Removed ${at(target)}. The group owner can re-add them if this was a mistake.`, { mentions: [target] });
    },
  },
  {
    name: 'add',
    aliases: [],
    category: 'group',
    desc: 'Add someone to the group by phone number (country code + number, no +)',
    short: 'add a member by number',
    usage: 'add 2348012345678',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      const target = resolveTarget(ctx, true);
      if (!target) {
        return ctx.reply('Send the number with country code, like *add 2348012345678* (you can also reply to a message they sent before).');
      }
      if ((await participants(ctx)).some((p) => at(p.id) === at(target))) {
        return ctx.reply(`${at(target)} is already in the group.`);
      }
      await ctx.react('⏳');
      try {
        const res = await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'add');
        const status = res?.[0]?.status;
        if (status === 200) return ctx.reply(`✅ Added ${at(target)}. Welcome! 👋`, { mentions: [target] });
        if (status === 403) {
          return ctx.reply(`⚠️ WhatsApp blocked the direct add — ${at(target)} restricts who can add them.\nWorkaround: send the group link instead (*linkgc*).`, { mentions: [target] });
        }
        return ctx.reply(`⚠️ Couldn't add them (WhatsApp status ${status}). Their privacy settings or region may block it — try *linkgc*.`);
      } catch (e) {
        return ctx.reply(`⚠️ The add failed: ${e.message}. Try sharing the link with *linkgc* instead.`);
      }
    },
  },
  {
    name: 'promote',
    aliases: ['admin'],
    category: 'group',
    desc: 'Make someone a group admin',
    short: 'make a member an admin',
    usage: 'promote (@user · reply · promote 23480…)',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      const target = resolveTarget(ctx);
      if (!target) return ctx.reply('Who gets promoted? Reply, @mention, or *promote 23480…*.');
      if (ctx.isAdmin(target)) return ctx.reply(`${at(target)} is already an admin.`);
      await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'promote');
      await ctx.reply(`👑 ${at(target)} is now an admin.`, { mentions: [target] });
    },
  },
  {
    name: 'demote',
    aliases: [],
    category: 'group',
    desc: 'Remove admin rights from someone',
    short: 'strip admin rights',
    usage: 'demote (@user · reply · demote 23480…)',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      const target = resolveTarget(ctx);
      if (!target) return ctx.reply('Who gets demoted? Reply, @mention, or *demote 23480…*.');
      if (!ctx.isAdmin(target)) return ctx.reply(`${at(target)} isn't an admin.`);
      await ctx.sock.groupParticipantsUpdate(ctx.jid, [target], 'demote');
      await ctx.reply(`⬇️ ${at(target)} is no longer an admin.`, { mentions: [target] });
    },
  },
  {
    name: 'tagall',
    aliases: ['mentionall'],
    category: 'group',
    desc: 'Tag every member with your message — e.g. tagall meeting at 4pm',
    short: 'tag everyone',
    usage: 'tagall <optional message>',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      const list = await participants(ctx);
      const note = ctx.text || '📢 Attention everyone';
      const lines = [`*${note}*`, '', ...list.map((p, i) => `${i + 1}. ${at(p.id)}`)];
      await ctx.send({ text: lines.join('\n'), mentions: list.map((p) => p.id) }, { quoted: ctx.m });
    },
  },
  {
    name: 'hidetag',
    aliases: ['silenttag'],
    category: 'group',
    desc: 'Send a message that silently tags everyone (no visible tag list)',
    short: 'notify everyone, quietly',
    usage: 'hidetag <message>',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      if (!ctx.text) return ctx.reply('What should I say to everyone? e.g. *hidetag meeting moved to 4pm*');
      const list = await participants(ctx);
      await ctx.send({ text: ctx.text, mentions: list.map((p) => p.id) }, { quoted: ctx.m });
    },
  },
  {
    name: 'admins',
    aliases: ['adminlist'],
    category: 'group',
    desc: 'Mention the current group admins',
    short: 'who are the admins?',
    usage: 'admins',
    groupOnly: true,
    async run(ctx) {
      const admins = (await participants(ctx)).filter((p) => p.admin);
      if (!admins.length) return ctx.reply('No admins found — that is unusual. 🤨');
      await ctx.send(
        { text: `👑 Admins of *${ctx.meta?.subject || 'this group'}*:\n${admins.map((p) => `› ${at(p.id)}`).join('\n')}`, mentions: admins.map((p) => p.id) },
        { quoted: ctx.m }
      );
    },
  },
  {
    name: 'groupinfo',
    aliases: ['gcinfo'],
    category: 'group',
    desc: 'Info about this group: members, admins, settings',
    short: 'group details',
    usage: 'groupinfo',
    groupOnly: true,
    async run(ctx) {
      const meta = ctx.meta || (await ctx.sock.groupMetadata(ctx.jid));
      const admins = (meta.participants || []).filter((p) => p.admin);
      const lines = [
        `👥 *${meta.subject}*`,
        `┃ id: ${meta.id}`,
        `┃ members: ${meta.participants.length}`,
        `┃ admins: ${admins.length ? admins.map((p) => at(p.id)).join(' ') : '—'}`,
        `┃ only admins can send: ${meta.announce ? 'yes (closed)' : 'no (open)'}`,
        `┃ settings locked by owner: ${meta.locked ? 'yes' : 'no'}`,
        `┃ created: ${meta.creation ? new Date(meta.creation * 1000).toISOString().slice(0, 10) : '—'}`,
      ];
      if (meta.desc) lines.push('', `📝 ${String(meta.desc).slice(0, 500)}`);
      await ctx.send({ text: lines.join('\n'), mentions: admins.map((p) => p.id) }, { quoted: ctx.m });
    },
  },
  {
    name: 'groupjid',
    aliases: ['gjid'],
    category: 'group',
    desc: "Show this group's WhatsApp JID",
    short: 'group JID',
    usage: 'groupjid',
    groupOnly: true,
    async run(ctx) {
      await ctx.reply(`┃ group jid: ${ctx.jid}`);
    },
  },
  {
    name: 'groupcount',
    aliases: ['gcount'],
    category: 'group',
    desc: 'Show the number of members and admins in this group',
    short: 'member count',
    usage: 'groupcount',
    groupOnly: true,
    async run(ctx) {
      const list = await participants(ctx);
      const admins = list.filter((p) => p.admin).length;
      await ctx.reply(`👥 *${ctx.meta?.subject || 'This group'}*: ${list.length} members (${admins} admin${admins === 1 ? '' : 's'}).`);
    },
  },
  {
    name: 'getgcpp',
    aliases: ['gcpp'],
    category: 'group',
    desc: "Fetch this group's profile picture",
    short: 'group picture',
    usage: 'getgcpp',
    groupOnly: true,
    async run(ctx) {
      let url = null;
      try {
        url = await ctx.sock.profilePictureUrl(ctx.jid, 'image');
      } catch {}
      if (!url) return ctx.reply('This group has no profile picture set (or WhatsApp won\'t show it to me).');
      await ctx.send({ image: { url }, caption: `👥 ${ctx.meta?.subject || 'group picture'}` }, { quoted: ctx.m });
    },
  },
  {
    name: 'groupname',
    aliases: ['setgname'],
    category: 'group',
    desc: 'Change the group name',
    short: 'rename the group',
    usage: 'groupname <new name>',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      if (!ctx.text) return ctx.reply('Send the new name — e.g. *groupname DamzD HQ*.');
      await ctx.sock.groupUpdateSubject(ctx.jid, ctx.text.slice(0, 60));
      await ctx.reply(`✅ Group renamed to *${ctx.text.slice(0, 60)}*.`);
    },
  },
  {
    name: 'groupdesc',
    aliases: ['setgdesc'],
    category: 'group',
    desc: 'Change the group description',
    short: 'set group description',
    usage: 'groupdesc <new description>',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      if (!ctx.text) return ctx.reply('Send the new description after the command.');
      await ctx.sock.groupUpdateDescription(ctx.jid, ctx.text.slice(0, 500));
      await ctx.reply('✅ Group description updated.');
    },
  },
  {
    name: 'antilink',
    aliases: [],
    category: 'group',
    desc: 'Toggle link blocking — non-admins who post links get their message removed and a warning',
    short: 'block link spam',
    usage: 'antilink on / antilink off',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      const chat = store.chat(ctx.jid);
      if (!['on', 'off'].includes(arg)) {
        return ctx.reply(
          `antilink is currently *${chat.antilink ? 'ON' : 'OFF'}* in this group.\nTurn it on/off with: *antilink on* · *antilink off*`
        );
      }
      chat.antilink = arg === 'on';
      store.save();
      await ctx.reply(
        chat.antilink
          ? '🛡️ antilink is ON — links from non-admins will be removed automatically (and warned). Admins can still post links.'
          : '🛡️ antilink is OFF — anyone can post links.'
      );
    },
  },
  {
    name: 'warn',
    aliases: [],
    category: 'group',
    desc: 'Give a member a warning — reply/@mention/number + optional reason',
    short: 'warn a member',
    usage: 'warn (@user · reply · number) [reason]',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      const target = resolveTarget(ctx);
      if (!target) return ctx.reply('Warn who? Reply to their message, @mention them, or send *warn 23480… reason*.');
      const chat = store.chat(ctx.jid);
      chat.warnings = chat.warnings || {};
      chat.warnings[target] = (chat.warnings[target] || 0) + 1;
      const n = chat.warnings[target];
      const reason = ctx.args.slice(1).join(' ');
      store.save();
      await ctx.reply(
        `⚠️ ${at(target)} has been warned (*${n}* warning${n === 1 ? '' : 's'})${reason ? ` — ${reason}` : ''}.\nSee everyone: *warnlist*`,
        { mentions: [target] }
      );
    },
  },
  {
    name: 'warnlist',
    aliases: [],
    category: 'group',
    desc: 'List members with recorded warnings in this group',
    short: 'who has warnings?',
    usage: 'warnlist',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      const warns = store.chat(ctx.jid).warnings || {};
      const entries = Object.entries(warns).filter(([, n]) => n > 0);
      if (!entries.length) return ctx.reply('✅ Nobody has warnings in this group. Clean sheet!');
      const lines = entries
        .sort((a, b) => b[1] - a[1])
        .map(([jid, n], i) => `${i + 1}. ${at(jid)} — ${n} warning${n === 1 ? '' : 's'}`);
      await ctx.reply(`⚠️ *Warnings in this group*\n${lines.join('\n')}`, { mentions: entries.map(([jid]) => jid) });
    },
  },
  {
    name: 'welcome',
    aliases: [],
    category: 'group',
    desc: 'Greet new members. welcome on / off / set <text> — @user and {group} get filled in',
    short: 'greet new members',
    usage: 'welcome on · welcome off · welcome set Welcome @user to {group}!',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      const chat = store.chat(ctx.jid);
      chat.welcome = chat.welcome || { on: false, text: '' };
      if (arg === 'on') {
        chat.welcome.on = true;
        if (!chat.welcome.text) chat.welcome.text = '👋 Welcome @user to *{group}*!';
        store.save();
        return ctx.reply(`✅ Welcome messages are ON.\nText: _${chat.welcome.text}_\nChange it: *welcome set <text>* — @user and {group} get filled in automatically.`);
      }
      if (arg === 'off') {
        chat.welcome.on = false;
        store.save();
        return ctx.reply('✅ Welcome messages are OFF.');
      }
      if (arg === 'set') {
        if (!ctx.text) return ctx.reply('Send the text too, e.g. *welcome set Welcome @user to {group}* — @user and {group} get replaced.');
        chat.welcome.text = ctx.text;
        store.save();
        return ctx.reply(`✅ Saved: _${ctx.text}_${chat.welcome.on ? '\nIt is already ON.' : '\nTurn it on with *welcome on*.'}`);
      }
      if (!ctx.senderAdmin && !ctx.isOwner) return;
      return ctx.reply(`welcome is *${chat.welcome.on ? 'ON' : 'OFF'}*\nText: _${chat.welcome.text || 'default'}_\n\n*welcome on* · *welcome off* · *welcome set <text>*`);
    },
  },
  {
    name: 'goodbye',
    aliases: [],
    category: 'group',
    desc: 'Farewell members who leave. goodbye on / off / set <text>',
    short: 'farewell leavers',
    usage: 'goodbye on · goodbye off · goodbye set <text>',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      const chat = store.chat(ctx.jid);
      chat.goodbye = chat.goodbye || { on: false, text: '' };
      if (arg === 'on') {
        chat.goodbye.on = true;
        if (!chat.goodbye.text) chat.goodbye.text = '👋 {group} will miss @user!';
        store.save();
        return ctx.reply(`✅ Goodbye messages are ON.\nText: _${chat.goodbye.text}_`);
      }
      if (arg === 'off') {
        chat.goodbye.on = false;
        store.save();
        return ctx.reply('✅ Goodbye messages are OFF.');
      }
      if (arg === 'set') {
        if (!ctx.text) return ctx.reply('Send the text too, e.g. *goodbye set {group} will miss @user*.');
        chat.goodbye.text = ctx.text;
        store.save();
        return ctx.reply(`✅ Saved: _${ctx.text}_${chat.goodbye.on ? '\nIt is already ON.' : '\nTurn it on with *goodbye on*.'}`);
      }
      if (!ctx.senderAdmin && !ctx.isOwner) return;
      return ctx.reply(`goodbye is *${chat.goodbye.on ? 'ON' : 'OFF'}*\nText: _${chat.goodbye.text || 'default'}_`);
    },
  },
  {
    name: 'linkgc',
    aliases: ['link', 'gclink'],
    category: 'group',
    desc: "Get this group's invite link",
    short: 'group invite link',
    usage: 'linkgc',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      const code = await ctx.sock.groupInviteCode(ctx.jid);
      await ctx.reply(`🔗 Invite link for *${ctx.meta?.subject || 'this group'}*:\nhttps://chat.whatsapp.com/${code}\n\nAnyone with this link can join — share carefully.`);
    },
  },
  {
    name: 'revoke',
    aliases: ['resetlink'],
    category: 'group',
    desc: "Reset the group's invite link — the old link stops working",
    short: 'reset invite link',
    usage: 'revoke',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      const code = await ctx.sock.groupRevokeInvite(ctx.jid);
      await ctx.reply(`✅ Old invite link revoked. New link:\nhttps://chat.whatsapp.com/${code}`);
    },
  },
  {
    name: 'closegc',
    aliases: ['close', 'lockgc'],
    category: 'group',
    desc: 'Close the group — only admins can send messages',
    short: 'admin-only mode',
    usage: 'closegc',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      await ctx.sock.groupSettingUpdate(ctx.jid, 'announcement');
      await ctx.reply('🔒 Group closed — only admins can send messages now. Open it again with *opengc*.');
    },
  },
  {
    name: 'opengc',
    aliases: ['open', 'unlockgc'],
    category: 'group',
    desc: 'Open the group — everyone can send messages again',
    short: 'everyone can chat',
    usage: 'opengc',
    groupOnly: true,
    adminOnly: true,
    needsBotAdmin: true,
    async run(ctx) {
      await ctx.sock.groupSettingUpdate(ctx.jid, 'not_announcement');
      await ctx.reply('🔓 Group opened — everyone can send messages again.');
    },
  },
  {
    name: 'leave',
    aliases: [],
    category: 'group',
    desc: 'Make me leave this group (needs "leave confirm" — I like it here)',
    short: 'make me leave the group',
    usage: 'leave confirm',
    groupOnly: true,
    ownerOnly: true,
    async run(ctx) {
      if (ctx.text.toLowerCase() !== 'confirm') {
        return ctx.reply('⚠️ This makes me leave the group for real — no undo. If you are sure: *leave confirm*');
      }
      await ctx.reply('👋 Alright — goodbye everyone! (leaving now)');
      await ctx.sock.groupLeave(ctx.jid);
    },
  },
  {
    name: 'botwar',
    aliases: ['supremacy', 'crown'],
    category: 'group',
    desc: 'Bot-superiority mode: every media command gets an instant 👑 claim, and if a rival bot answers with media afterwards, DamzD taunts it. Honest limits: a rival bot runs on its owner\'s server and cannot be silenced remotely — but the crown lands first, every time.',
    short: '👑 claim every command + taunt rival bots',
    usage: 'botwar on | off',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      const arg = (ctx.args?.[0] || '').toLowerCase();
      if (!['on', 'off'].includes(arg)) {
        const st = botwar.isOn(ctx.jid)
          ? '*ON* — media commands are 👑-claimed and rival bot media answers get taunted'
          : '*OFF*';
        const p = store.data.prefix || config.prefix;
        return ctx.reply(
          `👑 Bot-superiority is ${st}.\nFlip it: *${p}botwar on* / *${p}botwar off*\n\n`
          + '_Honest limits: I cannot switch a rival bot off — it runs on its owner\'s server. '
          + 'What I do is land the 👑 on every command before they answer, and clap back the moment they drop media in my shadow._'
        );
      }
      const on = botwar.setWar(ctx.jid, arg === 'on');
      return ctx.reply(on
        ? '👑 *Bot-superiority ON.* Every command gets the crown first — rivals eat the taunt.'
        : '👑 Bot-superiority *OFF* for this group. The crown rests.');
    },
  },
];
