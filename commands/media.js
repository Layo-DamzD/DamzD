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

/** Send an audio result: ≤30 min (and ≤24 MB) plays right in chat; anything
 *  longer — montagem/DJ sets, mixes — goes out as an .mp3 document that
 *  downloads and plays clean. Genre never matters, only length does. */
async function sendAudioResult(ctx, buf, title, lengthSeconds, note) {
  const inlineCap = config.downloader?.audioInlineMaxSeconds ?? 30 * 60;
  const mins = Math.round((lengthSeconds || 0) / 60);
  const long = (lengthSeconds && lengthSeconds > inlineCap) || buf.length > 24 * 1024 * 1024;
  const label = `${title} — ${fmtBytes(buf.length)}${mins ? ` · ${mins} min` : ''}`;
  if (long) {
    const safe = (title || 'song').replace(/[^\w\s()&-]/g, '').trim().slice(0, 60) || 'song';
    await ctx.send({ document: buf, mimetype: 'audio/mpeg', fileName: `${safe}.mp3` }, { quoted: ctx.m });
    return ctx.reply(`🎧 ${label} — long set, sent as a document so nothing gets cut${note ? `\n${note}` : ''}`);
  }
  await ctx.send({ audio: buf, mimetype: 'audio/mpeg' }, { quoted: ctx.m });
  return ctx.reply(`🎧 ${label}${note ? `\n${note}` : ''}`);
}

/** Same idea for video: ≤15 min (and ≤60 MB) plays inline, longer (montagem
 *  video sets, clips) goes as an .mp4 document. */
async function sendVideoResult(ctx, buf, title, quality, lengthSeconds) {
  const inlineCap = config.downloader?.videoInlineMaxSeconds ?? 15 * 60;
  const mins = Math.round((lengthSeconds || 0) / 60);
  const long = (lengthSeconds && lengthSeconds > inlineCap) || buf.length > 60 * 1024 * 1024;
  const label = `${title} — ${fmtBytes(buf.length)}${quality ? ` · ${quality}` : ''}${mins ? ` · ${mins} min` : ''}`;
  if (long) {
    const safe = (title || 'video').replace(/[^\w\s()&-]/g, '').trim().slice(0, 60) || 'video';
    await ctx.send({ document: buf, mimetype: 'video/mp4', fileName: `${safe}.mp4` }, { quoted: ctx.m });
    return ctx.reply(`🎬 ${label} — long video, sent as a document`);
  }
  await ctx.send({ video: buf, mimetype: 'video/mp4', caption: `🎬 ${label}` }, { quoted: ctx.m });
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
    desc: "Download any YouTube video as audio (MP3) — send a song NAME and I'll find it, or paste a YouTube link. Every genre works: western, pop, rock, type beats, montagem/DJ sets, afrobeats. Chain: JioSaavn (Indian) → Audius (phonk/electronic, keyless) → Spotify (western/afrobeats/game OSTs — anonymous search, 320kbps); sets 30–60 min arrive as a document",
    short: 'song → audio (all genres, long sets OK)',
    usage: 'song calm down by rema · song montagem phonk set · ytmp3 https://youtu.be/…',
    async run(ctx) {
      const query = ctx.args.join(' ').trim();
      if (!query) {
        return ctx.reply(
          "Send a song name or a YouTube link, like: *song calm down by rema* or *song montagem phonk set* — any genre works, I'll pull the audio for you."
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
      const docCap = config.downloader?.audioDocMaxSeconds ?? 60 * 60;
      if (found.lengthSeconds > docCap) {
        return ctx.reply(`"${title}" is ${Math.round(found.lengthSeconds / 60)} minutes long — over the ${Math.round(docCap / 60)}-minute limit for WhatsApp. For a full mixtape, send me a shorter part of it.`);
      }

      const failures = [];

      // 1 — your custom downloader API (the NABEES slot)
      if (config.downloader?.api?.audio) {
        try {
          const media = await downloader.viaCustomApi('audio', found.url);
          const buf = await urlToBuffer(media.url, 80 * 1024 * 1024);
          return void (await sendAudioResult(ctx, buf, media.title || title, found.lengthSeconds, 'your API'));
        } catch (e) {
          failures.push(`custom API: ${e.message}`);
        }
      }

      // 2 — YouTube direct (great on your own connection; cloud IPs get walled)
      try {
        if (!found.info) throw found.infoError || new Error('video details unavailable');
        const format = downloader.chooseFormat(found.info.formats, { quality: 'highestaudio' });
        const buf = await streamToBuffer(downloader.yt.download(found.info, { format }), 80 * 1024 * 1024);
        return void (await sendAudioResult(ctx, buf, title, found.lengthSeconds, 'send *video <name or link>* if you want the video too'));
      } catch (e) {
        failures.push(`YouTube direct: ${e.message}`);
      }

      // 3 — free public bot APIs (GiftedTech → DavidCyril → Siputzx …): the
      //     workaround when YouTube walls this server's IP
      try {
        const media = await downloader.viaFreeApis('audio', found.url);
        const buf = await urlToBuffer(media.url, 80 * 1024 * 1024);
        return void (await sendAudioResult(ctx, buf, media.title || title, found.lengthSeconds, `via ${media.via}`));
      } catch (e) {
        failures.push(`free APIs: ${e.message}`);
      }

      // 4 — Siputzx's dedicated YouTube engine (keyless, PoW) — off until their
      //     extraction backend recovers; flip config.downloader.siputzxYtdl.enabled
      if (config.downloader?.siputzxYtdl?.enabled) {
        try {
          const media = await downloader.viaSiputzxYtdl('audio', found.url);
          const buf = await urlToBuffer(media.url, 80 * 1024 * 1024);
          return void (await sendAudioResult(ctx, buf, media.title || title, found.lengthSeconds, 'via Siputzx ytdl'));
        } catch (e) {
          failures.push(`Siputzx ytdl: ${e.message}`);
        }
      }

      // 5 — JioSaavn song fallback (no YouTube involved, 320kbps) — results
      //     are scored against the YouTube title so a loose match never ships
      if (config.downloader?.songApi) {
        try {
          const song = await downloader.songViaSaavn(query, title);
          const buf = await urlToBuffer(song.url, 80 * 1024 * 1024);
          return void (await sendAudioResult(ctx, buf, song.title, 0, 'via the song fallback API'));
        } catch (e) {
          failures.push(`song fallback: ${e.message}`);
        }
      }

      // 6 — Audius (keyless, no quota — phonk/electronic home turf): the
      //     stream serves 320kbps from datacenter IPs; honest title match
      //     plus ±8s duration check keeps sped-up/remix edits out
      try {
        const au = await downloader.songViaAudius(query, title, found.lengthSeconds);
        const buf = await urlToBuffer(au.url, 80 * 1024 * 1024);
        return void (await sendAudioResult(ctx, buf, au.title, found.lengthSeconds, 'via Audius'));
      } catch (e) {
        failures.push(`Audius: ${e.message}`);
      }

      // 7 — Spotify via DavidCyril — the international unlock (phonk,
      //     Nigerian, game OSTs, everything JioSaavn lacks): live-verified
      //     320kbps MP3 that serves from datacenter IPs. Bridges: DavidCyril
      //     search or odesli with a key; requests rotate across the key pool.
      if (config.downloader?.davidcyril) {
        try {
          const sp = await downloader.songViaSpotify(query, found.url, title);
          const buf = await urlToBuffer(sp.url, 80 * 1024 * 1024);
          return void (await sendAudioResult(ctx, buf, sp.title || title, found.lengthSeconds, 'via Spotify'));
        } catch (e) {
          failures.push(`spotify: ${e.message}`);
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
    desc: "Download any YouTube video as MP4 — send a NAME and I'll find it, or paste a link. Chain: your API → YouTube direct → free bot APIs; videos 15–45 min arrive as a document",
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
      const docCap = config.downloader?.videoDocMaxSeconds ?? 45 * 60;
      if (found.lengthSeconds > docCap) {
        return ctx.reply(`"${title}" is ${Math.round(found.lengthSeconds / 60)} minutes long — over the ${Math.round(docCap / 60)}-minute video limit. Try *song ${query}* for the audio instead.`);
      }

      const failures = [];

      // 1 — your custom downloader API (the NABEES slot)
      if (config.downloader?.api?.video) {
        try {
          const media = await downloader.viaCustomApi('video', found.url);
          const buf = await urlToBuffer(media.url, 110 * 1024 * 1024);
          return void (await sendVideoResult(ctx, buf, media.title || title, '', found.lengthSeconds));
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
        return void (await sendVideoResult(ctx, buf, title, `${candidates[0].height || '?'}p`, found.lengthSeconds));
      } catch (e) {
        failures.push(`YouTube direct: ${e.message}`);
      }

      // 3 — free public bot APIs (video variants)
      try {
        const media = await downloader.viaFreeApis('video', found.url);
        const buf = await urlToBuffer(media.url, 110 * 1024 * 1024);
        return void (await sendVideoResult(ctx, buf, media.title || title, '', found.lengthSeconds));
      } catch (e) {
        failures.push(`free APIs: ${e.message}`);
      }

      // 4 — Siputzx's dedicated YouTube engine (keyless, PoW)
      if (config.downloader?.siputzxYtdl?.enabled) {
        try {
          const media = await downloader.viaSiputzxYtdl('video', found.url);
          const buf = await urlToBuffer(media.url, 110 * 1024 * 1024);
          return void (await sendVideoResult(ctx, buf, media.title || title, '', found.lengthSeconds));
        } catch (e) {
          failures.push(`Siputzx ytdl: ${e.message}`);
        }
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
