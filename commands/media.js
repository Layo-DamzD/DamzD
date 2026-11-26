/**
 * MEDIA — sticker, toimg, ytmp3, ytmp4.
 */
const config = require('../config');
const { contentToBuffer, fmtBytes, MAX_MEDIA_BYTES } = require('../lib/utils');

const wf = require('wa-sticker-formatter');
const StickerClass = wf.Sticker || wf.default || wf;
const sharp = require('sharp');
const downloader = require('../lib/downloader');

/**
 * Download any direct media URL into a Buffer (custom-API links and
 * JioSaavn links both land here), with a hard size cap.
 */
async function urlToBuffer(url, maxBytes) {
  const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} while fetching the file`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len && len > maxBytes) {
    throw new Error(`file is larger than ${fmtBytes(maxBytes)} — too big for WhatsApp`);
  }
  const ab = await res.arrayBuffer();
  if (ab.byteLength > maxBytes) {
    throw new Error(`file is larger than ${fmtBytes(maxBytes)} — too big for WhatsApp`);
  }
  return Buffer.from(ab);
}

/** Friendly note for the two failure kinds the user can actually fix. */
function providerNote(err) {
  const msg = String(err?.message || err || '');
  if (/not a bot|confirm you|Could not prepare player|Status code: 403/i.test(msg)) {
    return '• YouTube blocked this server\'s IP ("confirm you\'re not a bot" — cloud hosts like Render always get that). On your own phone/PC data connection it usually works.';
  }
  return `• ${msg}`;
}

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
    desc: "Download any YouTube video as audio (MP3) — send a song NAME and I'll find it, or paste a YouTube link. Tries your custom API first, then YouTube direct, then the JioSaavn song fallback",
    short: 'song → audio (by name or link)',
    usage: 'song calm down by rema · ytmp3 https://youtu.be/…',
    async run(ctx) {
      const query = ctx.args.join(' ').trim();
      if (!query) {
        return ctx.reply(
          "Send a song name or a YouTube link, like: *song calm down by rema* or *ytmp3 https://youtu.be/…* — I'll pull the audio for you."
        );
      }
      await ctx.react('⏬');

      // find the video (YouTube search works from any network)
      let found;
      try {
        found = await downloader.findOnYouTube(query);
      } catch (e) {
        return ctx.reply(`Couldn't find/read that one: ${e.message}\n(If it's a link, it may be private or age-restricted — try other words or another link.)`);
      }
      const title = found.title;
      if (found.lengthSeconds > 20 * 60) {
        return ctx.reply(`"${title}" is ${Math.round(found.lengthSeconds / 60)} minutes long — too big for WhatsApp audio. Try something under 20 minutes.`);
      }

      const failures = [];

      // 1 — your custom downloader API (the NABEES slot)
      if (config.downloader?.api?.audio) {
        try {
          const media = await downloader.viaCustomApi('audio', found.url);
          const buf = await urlToBuffer(media.url, 80 * 1024 * 1024);
          await ctx.send({ audio: buf, mimetype: 'audio/mpeg' }, { quoted: ctx.m });
          return void (await ctx.reply(`🎧 ${media.title || title} — ${fmtBytes(buf.length)}`));
        } catch (e) {
          failures.push(`custom API: ${e.message}`);
        }
      }

      // 2 — YouTube direct (great on your own connection; cloud IPs get walled)
      try {
        if (!found.info) throw found.infoError || new Error('video details unavailable');
        const format = downloader.chooseFormat(found.info.formats, { quality: 'highestaudio' });
        const buf = await streamToBuffer(downloader.yt.download(found.info, { format }), 80 * 1024 * 1024);
        await ctx.send({ audio: buf, mimetype: 'audio/mpeg' }, { quoted: ctx.m });
        return void (await ctx.reply(`🎧 ${title} — ${fmtBytes(buf.length)}\nsend *video <name or link>* if you want the video instead.`));
      } catch (e) {
        failures.push(`YouTube direct: ${e.message}`);
      }

      // 3 — JioSaavn song fallback (no YouTube involved, 320kbps)
      if (config.downloader?.songApi) {
        try {
          const song = await downloader.songViaSaavn(query);
          const buf = await urlToBuffer(song.url, 80 * 1024 * 1024);
          await ctx.send({ audio: buf, mimetype: 'audio/mpeg' }, { quoted: ctx.m });
          return void (await ctx.reply(`🎧 ${song.title} — ${fmtBytes(buf.length)} (via the song fallback API)`));
        } catch (e) {
          failures.push(`song fallback: ${e.message}`);
        }
      }

      await ctx.react('😭');
      return ctx.reply(
        `⚠️ Every song source failed for *${title}*:\n` +
          failures.map((f) => `• ${f}`).join('\n') +
          '\n\nFix it in 30 seconds:\n' +
          providerNote(failures.find((f) => f.startsWith('YouTube direct'))) +
          '\n• Or paste a downloader API into `config.downloader.api.audio` — any NABEES-style endpoint works (see README).'
      );
    },
  },
  {
    name: 'ytmp4',
    aliases: ['yt', 'video'],
    category: 'tools',
    desc: "Download any YouTube video as MP4 — send a NAME and I'll find it, or paste a link; best quality that fits WhatsApp. Tries your custom API first, then YouTube direct",
    short: 'video → MP4 (by name or link)',
    usage: 'video calm down by rema · ytmp4 https://youtu.be/…',
    async run(ctx) {
      const query = ctx.args.join(' ').trim();
      if (!query) {
        return ctx.reply(
          "Send a video name or a YouTube link, like: *video calm down by rema* or *ytmp4 https://youtu.be/…* — I'll grab it."
        );
      }
      await ctx.react('⏬');

      let found;
      try {
        found = await downloader.findOnYouTube(query);
      } catch (e) {
        return ctx.reply(`Couldn't find/read that one: ${e.message}\n(If it's a link, it may be private or age-restricted — try other words or another link.)`);
      }
      const title = found.title;
      if (found.lengthSeconds > 15 * 60) {
        return ctx.reply(`"${title}" is ${Math.round(found.lengthSeconds / 60)} minutes long — too big for WhatsApp video. Try *song ${query}* for the audio instead.`);
      }

      const failures = [];

      // 1 — your custom downloader API (the NABEES slot)
      if (config.downloader?.api?.video) {
        try {
          const media = await downloader.viaCustomApi('video', found.url);
          const buf = await urlToBuffer(media.url, 110 * 1024 * 1024);
          await ctx.send({ video: buf, mimetype: 'video/mp4', caption: `🎬 ${media.title || title}` }, { quoted: ctx.m });
          return;
        } catch (e) {
          failures.push(`custom API: ${e.message}`);
        }
      }

      // 2 — YouTube direct
      try {
        if (!found.info) throw found.infoError || new Error('video details unavailable');
        const CAP = 110 * 1024 * 1024;
        const candidates = (found.info.formats || [])
          .filter((f) => f.hasVideo && f.hasAudio && Number(f.contentLength) > 0 && Number(f.contentLength) <= CAP)
          .sort((a, b) => (b.height || 0) - (a.height || 0));
        if (!candidates.length) {
          return ctx.reply(`No video stream small enough for WhatsApp came back for "${title}" — try *song ${query}* for the audio, or a shorter video.`);
        }
        const buf = await streamToBuffer(downloader.yt.download(found.info, { format: candidates[0] }), CAP);
        await ctx.send(
          { video: buf, mimetype: 'video/mp4', caption: `🎬 ${title} (${candidates[0].height || '?'}p)` },
          { quoted: ctx.m }
        );
        return;
      } catch (e) {
        failures.push(`YouTube direct: ${e.message}`);
      }

      await ctx.react('😭');
      return ctx.reply(
        `⚠️ Every video source failed for *${title}*:\n` +
          failures.map((f) => `• ${f}`).join('\n') +
          '\n\nFix it in 30 seconds:\n' +
          providerNote(failures.find((f) => f.startsWith('YouTube direct'))) +
          '\n• Or paste a downloader API into `config.downloader.api.video` (see README "Downloader providers").'
      );
    },
  },
];
