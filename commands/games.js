/**
 * GAMES — rate, love, calc, poll, coinflip, dice, choose, trivia, riddle,
 * activity. All local (no network needed except nothing — fully offline).
 */

function hash(str) {
  let h = 7;
  for (const ch of String(str)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function pick(pool) {
  return pool[Math.floor(Math.random() * pool.length)];
}

const RATE_COMMENTS = {
  high: ['absolute W 🔥', 'no notes 🤝', 'elite company 👑', 'certified legend ⭐'],
  mid: ['solid, could be anybody 😌', 'respectable middle ground 👌', 'potential is there 📈'],
  low: ['tough one 😬', 'we move regardless 💪', 'the algorithm is ruthless today 🤖'],
};

const TRIVIA = [
  { q: 'What is the capital of Japan?', a: 'Tokyo' },
  { q: 'How many continents are there?', a: '7' },
  { q: 'Who is known as the father of computers?', a: 'Charles Babbage' },
  { q: 'What does "WWW" stand for?', a: 'World Wide Web' },
  { q: 'Which planet is closest to the sun?', a: 'Mercury' },
  { q: 'What year did Nigeria gain independence?', a: '1960' },
  { q: 'What is the largest ocean on Earth?', a: 'Pacific Ocean' },
  { q: 'In football, how many players does one team have on the pitch?', a: '11' },
];

const RIDDLES = [
  { q: 'What has keys but can\'t open locks?', a: 'A piano 🎹' },
  { q: 'What goes up but never comes down?', a: 'Your age 🎂' },
  { q: 'I\'m tall when I\'m young and short when I\'m old. What am I?', a: 'A candle 🕯️' },
  { q: 'What has a head, a tail, but no body?', a: 'A coin 🪙' },
  { q: 'The more you take, the more you leave behind. What am I?', a: 'Footsteps 👣' },
  { q: 'What can travel around the world while staying in one corner?', a: 'A stamp 📮' },
];

const ACTIVITIES = [
  'Everyone share one thing you\'re grateful for today 🙏',
  'Two truths and a lie — who\'s first? 🕵️',
  'Describe your week in exactly 3 emojis 👇',
  'Recommend one song to the person above you 🎵',
  'Hot take time — everyone drops one mild hot take 🌶️',
  'What\'s one skill you want to learn before the year ends? 📚',
  'Post the last photo in your gallery (no cheating 😄)',
  'Debate: jollof rice vs fried rice — defend your side 🍚',
];

module.exports = [
  {
    name: 'rate',
    aliases: [],
    category: 'games',
    desc: 'Rate anything out of ten',
    short: 'rate anything /10',
    usage: 'rate <thing>',
    async run(ctx) {
      const target = ctx.text;
      if (!target) return ctx.reply('Rate what? e.g. *rate my playlist*.');
      const n = hash(target.toLowerCase()) % 11;
      const pool = n >= 7 ? RATE_COMMENTS.high : n >= 4 ? RATE_COMMENTS.mid : RATE_COMMENTS.low;
      await ctx.reply(`⭐ *${target}*: ${n}/10 — ${pick(pool)}`);
    },
  },
  {
    name: 'love',
    aliases: ['match'],
    category: 'games',
    desc: 'Match two names, separated by |',
    short: 'match two names 💘',
    usage: 'love Ada | Musa',
    async run(ctx) {
      const parts = ctx.text.split('|').map((s) => s.trim()).filter(Boolean);
      if (parts.length < 2) return ctx.reply('Give me two names — e.g. *love Ada | Musa*.');
      const n = hash(parts.join('❤️').toLowerCase()) % 101;
      const verdict =
        n >= 80 ? 'meant to be 💍' : n >= 55 ? 'strong potential 🔥' : n >= 30 ? 'there is something there 👀' : 'abeg, run 😂';
      await ctx.reply(`💘 ${parts[0]} × ${parts[1]} = *${n}%* — ${verdict}`);
    },
  },
  {
    name: 'calc',
    aliases: ['math'],
    category: 'games',
    desc: 'Safely calculate a basic arithmetic expression',
    short: 'quick maths',
    usage: 'calc (12 + 8) * 2',
    async run(ctx) {
      const expr = ctx.text.replace(/\s+/g, '');
      if (!expr) return ctx.reply('Send an expression — e.g. *calc (12 + 8) * 2*.');
      if (!/^[\d+\-*/%().^]+$/.test(expr)) {
        return ctx.reply('Only numbers and + - * / % ( ) ^ are allowed — that keeps it safe.');
      }
      const result = Function(`"use strict"; return (${expr.replace(/\^/g, '**')})`)();
      await ctx.reply(`🧮 ${ctx.text} = *${result}*`);
    },
  },
  {
    name: 'poll',
    aliases: [],
    category: 'games',
    desc: 'Create a WhatsApp poll with 2–12 options',
    short: 'run a poll',
    usage: 'poll Best artist? | Wizkid | Davido | Burna',
    groupOnly: true,
    adminOnly: true,
    async run(ctx) {
      const parts = ctx.text.split('|').map((s) => s.trim()).filter(Boolean);
      if (parts.length < 3) {
        return ctx.reply('Format: *poll Question? | option 1 | option 2* (2–12 options).');
      }
      const [name, ...values] = parts;
      if (values.length > 12) return ctx.reply('Max 12 options — trim the list.');
      await ctx.send({ poll: { name, values, selectableCount: 1 } }, { quoted: ctx.m });
    },
  },
  {
    name: 'coinflip',
    aliases: ['flip'],
    category: 'games',
    desc: 'Flip a virtual coin',
    short: 'heads or tails',
    usage: 'coinflip',
    async run(ctx) {
      const side = Math.random() < 0.5 ? 'HEADS' : 'TAILS';
      await ctx.reply(`🪙 It landed on… *${side}*!`);
    },
  },
  {
    name: 'dice',
    aliases: ['roll'],
    category: 'games',
    desc: 'Roll a six-sided die',
    short: 'roll a die 🎲',
    usage: 'dice',
    async run(ctx) {
      const n = 1 + Math.floor(Math.random() * 6);
      await ctx.reply(`🎲 You rolled a *${n}*!`);
    },
  },
  {
    name: 'choose',
    aliases: ['pick'],
    category: 'games',
    desc: 'Choose randomly between options separated by |',
    short: 'let me decide',
    usage: 'choose rice | beans | indomie',
    async run(ctx) {
      const options = ctx.text.split('|').map((s) => s.trim()).filter(Boolean);
      if (options.length < 2) return ctx.reply('Give me options separated by | — e.g. *choose rice | beans | indomie*.');
      await ctx.reply(`🤖 I choose: *${pick(options)}*`);
    },
  },
  {
    name: 'trivia',
    aliases: [],
    category: 'games',
    desc: 'Play a quick trivia challenge',
    short: 'trivia challenge',
    usage: 'trivia',
    async run(ctx) {
      const t = pick(TRIVIA);
      await ctx.reply(`🧠 *Trivia*\n${t.q}\n\n.\n.\nAnswer: *${t.a}* — no peeking 😄`);
    },
  },
  {
    name: 'riddle',
    aliases: [],
    category: 'games',
    desc: 'Play a quick riddle challenge',
    short: 'riddle challenge',
    usage: 'riddle',
    async run(ctx) {
      const t = pick(RIDDLES);
      await ctx.reply(`🤔 *Riddle*\n${t.q}\n\n.\n.\nAnswer: *${t.a}*`);
    },
  },
  {
    name: 'activity',
    aliases: ['starter'],
    category: 'games',
    desc: 'Get a light group activity or conversation starter',
    short: 'group activity idea',
    usage: 'activity',
    groupOnly: true,
    async run(ctx) {
      await ctx.reply(`🎉 ${pick(ACTIVITIES)}`);
    },
  },
];
