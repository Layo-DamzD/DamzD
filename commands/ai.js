/**
 * AI & CHAT + AI MEDIA — the .claude smart router (old .fable / opus-5.5
 * entries replaced by this one), translate, summarize, and .flux image
 * generation. AI commands use the bridge in config.js → config.ai
 * (any OpenAI-compatible endpoint); .flux uses pollinations.ai (free, no key).
 */
const config = require('../config');
const { aiAsk, fluxImage, aiReady } = require('../lib/ai');

const CLAUDE_SYSTEM = `You are ${config.botName}, ${config.ownerName}'s WhatsApp AI and a smart router: you handle code, maths, creative writing and quick general questions with equal care. Answer in the same language the user writes in. Use plain WhatsApp text (short paragraphs, *bold*, no markdown headers, no code fences unless the user asked for code).`;

function quotedText(ctx) {
  if (!ctx.quoted) return '';
  return String(
    ctx.quoted.conversation ||
      ctx.quoted.extendedTextMessage?.text ||
      ctx.quoted.imageMessage?.caption ||
      ctx.quoted.videoMessage?.caption ||
      ''
  ).trim();
}

module.exports = [
  {
    name: 'claude',
    aliases: ['chatgpt', 'fable', 'ai', 'ask', 'gpt'],
    category: 'ai',
    desc: 'The smart router — reads your question and picks the best brain for it: code, maths, creative or quick answers',
    short: 'smart AI — ask it anything',
    usage: 'claude <your question> (or reply to a message with it)',
    async run(ctx) {
      const q = ctx.text || quotedText(ctx);
      if (!q) {
        return ctx.reply(
          'Ask me anything — e.g. *claude explain recursion like I\'m five*.\n' +
            'One-time setup: put an OpenAI-compatible endpoint + key in config.js (config.ai) and this becomes fully conversational.'
        );
      }
      if (!aiReady()) {
        return ctx.reply(
          '🧠 My AI brain isn\'t plugged in yet — open config.js and set `config.ai` (endpoint + apiKey + model, any OpenAI-compatible API), then restart me. Until then I can\'t answer free questions.'
        );
      }
      await ctx.react('🧠');
      await ctx.sock.sendPresenceUpdate('composing', ctx.jid).catch(() => {});
      const answer = await aiAsk(q, CLAUDE_SYSTEM);
      if (!answer) throw new Error('the AI returned nothing — try again');
      await ctx.reply(answer);
    },
  },
  {
    name: 'translate',
    aliases: ['tr'],
    category: 'ai',
    desc: 'Translate text into a requested language — or reply to a message and just add the language',
    short: 'translate text',
    usage: 'translate <language> <text> — e.g. translate pidgin how are you',
    async run(ctx) {
      const lang = (ctx.args[0] || '').replace(/[^a-zA-Z-]/g, '');
      const body = ctx.text.slice(lang.length).trim() || quotedText(ctx);
      if (!lang || !body) {
        return ctx.reply('Tell me the language and the text — e.g. *translate french good morning my friend* (or reply to a message and add the language).');
      }
      await ctx.react('🌍');
      const answer = await aiAsk(
        `Translate the following text into ${lang}. Reply with ONLY the translation, nothing else.\n\n${body}`
      );
      await ctx.reply(`🌍 ${lang}: ${answer}`);
    },
  },
  {
    name: 'summarize',
    aliases: ['summary', 'tldr'],
    category: 'ai',
    desc: 'Summarize text into clear, concise points — send it after the command or reply to a long message',
    short: 'summarize long text',
    usage: 'summarize <text> (or reply to a message)',
    async run(ctx) {
      const body = ctx.text || quotedText(ctx);
      if (!body || body.length < 40) {
        return ctx.reply('Give me something long enough to summarize — send it after the command or reply to the message.');
      }
      await ctx.react('📝');
      const answer = await aiAsk(
        `Summarize the following into clear, concise bullet points (start each line with •). Keep the original language.\n\n${body}`
      );
      await ctx.reply(`📝 ${answer}`);
    },
  },
  {
    name: 'flux',
    aliases: ['pollination', 'draw', 'imagine'],
    category: 'aimedia',
    desc: 'Generate an image from a text prompt (free, no key needed)',
    short: 'text → image',
    usage: 'flux a neon cat running through lagos at night',
    async run(ctx) {
      const prompt = ctx.text;
      if (!prompt) {
        return ctx.reply('Describe the image you want — e.g. *flux a purple Lamborghini in the rain*.');
      }
      await ctx.react('🎨');
      const buf = await fluxImage(prompt);
      await ctx.send(
        { image: buf, caption: `🎨 "${prompt.slice(0, 140)}"` },
        { quoted: ctx.m }
      );
    },
  },
];
