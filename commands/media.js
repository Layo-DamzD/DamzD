/**
 * MEDIA — sticker, toimg, ytmp3, ytmp4.
 */
const config = require('../config');
const { contentToBuffer, fmtBytes, MAX_MEDIA_BYTES } = require('../lib/utils');

const wf = require('wa-sticker-formatter');
const StickerClass = wf.Sticker || wf.default || wf;
const sharp = require('sharp');
const ytdl = require('@distube/ytdl-core');

async function makeStickerBuffer(buf) {
  const st = new StickerClass(buf, {
    pack: config.sticker.pack,
    author: config.sticker.author,
    type: (wf.StickerTypes && wf.StickerTypes.FULL) || 'full',
  });
  return typeof st.toBuffer === 'function' ? st.toBuffer() : st.build();
}

async function streamToBuffer(stream, maxBytes) {
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes) throw new Error(`file is larger than ${fmtBytes(maxBytes)} — too big for WhatsApp`);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function parseYtUrl(ctx) {
  const raw = (ctx.args[0] || '').trim();
  if (!/^https?:\/\//i.test(raw)) return null;
  if (!/((youtube\.com)|(youtu\.be))/i.test(raw)) return null;
  return raw;
}

module.exports = [
  {
    name: 'sticker',
    aliases: ['s', 'stick'],
    category: 'tools',
    desc: 'Turn a photo/video into a sticker — send it with sticker in the caption, or reply to media with sticker',
    short: 'make a sticker',
    usage: 'sticker (send media with the caption, or reply to media)',
    async run(ctx) {
      const found = ctx.mediaFromSelfOrQuoted();
      if (!found) {
        return ctx.reply(
          '🎨 Send an image or video with *sticker* in the caption — or reply to one with *sticker* — and I\'ll pack it into a sticker.'
        );
      }
      if (found.type === 'audio' || found.type === 'document') {
        return ctx.reply(`Stickers come from photos, videos or other stickers — that one is a *${found.type}*, I can't sticker it.`);
      }
      await ctx.react('🎨');
      const buf = await contentToBuffer(found.content, found.type);
      const webp = await makeStickerBuffer(buf);
      await ctx.send({ sticker: webp }, { quoted: ctx.m });
      if (ctx.isGroup) {
        await ctx.reply(`✅ sticker ready — pack "${config.sticker.pack}"`);
      }
    },
  },
  {
    name: 'toimg',
    aliases: ['toimage'],
    category: 'tools',
    desc: 'Turn a sticker back into a normal photo — reply to the sticker with toimg',
    short: 'sticker → photo',
    usage: 'toimg (reply to a sticker)',
    async run(ctx) {
      const found = ctx.mediaFromQuoted();
      if (!ctx.quoted || !found || found.type !== 'sticker') {
        return ctx.reply('Reply to a *sticker* with *toimg* and I\'ll turn it back into a normal photo.');
      }
      const buf = await contentToBuffer(found.content, 'sticker');
      const png = await sharp(buf).png().toBuffer();
      await ctx.send({ image: png, caption: '🖼 here you go' }, { quoted: ctx.m });
    },
  },
  {
    name: 'ytmp3',
    aliases: ['yta', 'song'],
    category: 'tools',
    desc: 'Download a YouTube link as audio (MP3) — send the link after the command',
    short: 'YouTube → audio',
    usage: 'ytmp3 https://youtu.be/…',
    async run(ctx) {
      const url = parseYtUrl(ctx);
      if (!url) {
        return ctx.reply('Send the YouTube link, like: *ytmp3 https://youtu.be/…* — I\'ll pull the audio for you.');
      }
      await ctx.react('⏬');
      let info;
      try {
        info = await ytdl.getInfo(url);
      } catch (e) {
        return ctx.reply(`Couldn't read that video: ${e.message}\n(It may be private, age-restricted, or YouTube changed something — try another link.)`);
      }
      const title = info.videoDetails.title;
      const secs = Number(info.videoDetails.lengthSeconds) || 0;
      if (secs > 20 * 60) {
        return ctx.reply(`"${title}" is ${Math.round(secs / 60)} minutes long — too big for WhatsApp audio. Try something under 20 minutes.`);
      }
      const format = ytdl.chooseFormat(info.formats, { quality: 'highestaudio' });
      const buf = await streamToBuffer(
        ytdl.downloadFromInfo(info, { format }),
        80 * 1024 * 1024
      );
      await ctx.send(
        { audio: buf, mimetype: 'audio/mpeg' },
        { quoted: ctx.m }
      );
      await ctx.reply(`🎧 ${title} — ${fmtBytes(buf.length)}\nsend *ytmp4 <link>* if you want the video instead.`);
    },
  },
  {
    name: 'ytmp4',
    aliases: ['yt', 'video'],
    category: 'tools',
    desc: 'Download a YouTube link as video (MP4) — best quality that fits WhatsApp',
    short: 'YouTube → video',
    usage: 'ytmp4 https://youtu.be/…',
    async run(ctx) {
      const url = parseYtUrl(ctx);
      if (!url) {
        return ctx.reply('Send the YouTube link, like: *ytmp4 https://youtu.be/…* — I\'ll grab the video.');
      }
      await ctx.react('⏬');
      let info;
      try {
        info = await ytdl.getInfo(url);
      } catch (e) {
        return ctx.reply(`Couldn't read that video: ${e.message}\n(It may be private, age-restricted, or YouTube changed something — try another link.)`);
      }
      const title = info.videoDetails.title;
      const secs = Number(info.videoDetails.lengthSeconds) || 0;
      if (secs > 15 * 60) {
        return ctx.reply(`"${title}" is ${Math.round(secs / 60)} minutes long — too big for WhatsApp video. Try *ytmp3* for the audio instead.`);
      }
      const CAP = 110 * 1024 * 1024;
      const candidates = (info.formats || [])
        .filter((f) => f.hasVideo && f.hasAudio && Number(f.contentLength) > 0 && Number(f.contentLength) <= CAP)
        .sort((a, b) => (b.height || 0) - (a.height || 0));
      if (!candidates.length) {
        return ctx.reply('No video stream small enough for WhatsApp came back — try *ytmp3* for the audio, or a shorter video.');
      }
      const buf = await streamToBuffer(
        ytdl.downloadFromInfo(info, { format: candidates[0] }),
        CAP
      );
      await ctx.send(
        { video: buf, mimetype: 'video/mp4', caption: `🎬 ${title} (${candidates[0].height || '?'}p)` },
        { quoted: ctx.m }
      );
    },
  },
];
