/**
 * TOOLS — sendvv (resend as view-once), save (media → owner's DM),
 * shortenurl, bible lookup.
 */
const config = require('../config');
const { contentToBuffer, fmtBytes } = require('../lib/utils');

module.exports = [
  {
    name: 'sendvv',
    aliases: ['asvv'],
    category: 'tools',
    desc: 'Resend a photo/video as view-once — reply to it with sendvv',
    short: 'send media as view-once',
    usage: 'sendvv (reply to a photo or video)',
    async run(ctx) {
      const found = ctx.mediaFromSelfOrQuoted();
      if (!found || (found.type !== 'image' && found.type !== 'video')) {
        return ctx.reply('Reply to a *photo or video* with *sendvv* and I\'ll resend it as view-once — it can only be opened once.');
      }
      const buf = await contentToBuffer(found.content, found.type);
      if (found.type === 'image') {
        await ctx.send({ image: buf, caption: found.caption || config.messages.ggsCaption || '', viewOnce: true }, { quoted: ctx.m });
      } else {
        await ctx.send({ video: buf, caption: found.caption || config.messages.ggsCaption || '', viewOnce: true }, { quoted: ctx.m });
      }
    },
  },
  {
    name: 'save',
    aliases: [],
    category: 'tools',
    desc: "Save a replied-to status or media to your own DM — reply to it with save",
    short: 'save media to your DM',
    usage: 'save (reply to media or a status)',
    async run(ctx) {
      const found = ctx.mediaFromSelfOrQuoted();
      if (!found) {
        return ctx.reply('Reply to the media (or a status) with *save* and I\'ll drop a copy in your DM.');
      }
      await ctx.react('💾');
      const buf = await contentToBuffer(found.content, found.type);
      const from = ctx.isGroup ? (ctx.meta?.subject || 'a group') : 'a DM';
      const payload = {};
      if (found.type === 'image') payload.image = buf;
      else if (found.type === 'video') payload.video = buf;
      else if (found.type === 'sticker') payload.sticker = buf;
      else if (found.type === 'audio') { payload.audio = buf; payload.mimetype = found.content.mimetype || 'audio/mpeg'; }
      else { payload.document = buf; payload.mimetype = found.content.mimetype || 'application/octet-stream'; payload.fileName = found.content.fileName || 'damzd-file'; }
      await ctx.sock.sendMessage(ctx.ownerJid, { ...payload, caption: `💾 saved from ${from}` });
      await ctx.reply(`✅ Saved (${fmtBytes(buf.length)}) — check your DM. ${ctx.isGroup ? '' : '(it lands in your message-yourself chat)'}`);
    },
  },
  {
    name: 'shortenurl',
    aliases: ['shorten', 'tinyurl'],
    category: 'tools',
    desc: 'Shorten a link',
    short: 'shorten a link',
    usage: 'shortenurl https://…',
    async run(ctx) {
      const url = (ctx.args[0] || '').trim();
      if (!/^https?:\/\/\S+\.\S+/.test(url)) {
        return ctx.reply('Send the link after the command — e.g. *shortenurl https://example.com/very/long/link*.');
      }
      await ctx.react('🔗');
      const res = await fetch('https://tinyurl.com/api-create.php?url=' + encodeURIComponent(url));
      if (!res.ok) throw new Error(`the shortener service said ${res.status}`);
      const short = (await res.text()).trim();
      if (!/^https?:\/\//.test(short)) throw new Error('the shortener returned something unexpected — try again');
      await ctx.reply(`🔗 ${short}\n(original: ${url.slice(0, 100)})`);
    },
  },
  {
    name: 'bible',
    aliases: ['verse'],
    category: 'tools',
    desc: 'Look up a Bible verse — bible john 3:16',
    short: 'Bible verse lookup',
    usage: 'bible <book chapter:verse> — e.g. bible john 3:16',
    async run(ctx) {
      const ref = ctx.text;
      if (!ref) return ctx.reply('Which verse? e.g. *bible john 3:16* or *bible psalms 23:1-3*.');
      await ctx.react('📖');
      const res = await fetch('https://bible-api.com/' + encodeURIComponent(ref.replace(/\s+/g, ' ')));
      if (!res.ok) throw new Error(`couldn't find "${ref}" — check the spelling (e.g. bible john 3:16)`);
      const data = await res.json();
      if (!data?.text) throw new Error(`couldn't find "${ref}" — check the book/chapter/verse`);
      await ctx.reply(`📖 *${data.reference}*\n\n${data.text.trim()}`);
    },
  },
];
