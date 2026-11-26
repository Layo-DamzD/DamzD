/**
 * FUN — quotes, jokes, facts, advice, echo/quoted/react, animal photos.
 * Text pools are local (work offline); animal photos use free APIs and
 * fail with a friendly message if the internet misbehaves.
 */


function pick(pool) {
  return pool[Math.floor(Math.random() * pool.length)];
}

const QUOTES = [
  'Discipline beats motivation — show up anyway.',
  'Small daily wins beat rare big ones.',
  'Nobody is coming to save you. That\'s the good news — you get to.',
  'You don\'t need a new year, just a new standard.',
  'The data doesn\'t care about your feelings, but it will reward your consistency.',
  'Move in silence, let results make the noise.',
  'Comfort is a slow trap. Growth is uncomfortable on purpose.',
  'Learn in public, fail in private, win in both.',
  'If it matters, measure it. If you can\'t measure it, track your effort.',
  'You are one decision away from a completely different path.',
  'Pressure makes diamonds, but consistency makes fortunes.',
  'Every pro was once a beginner who refused to quit.',
];

const JOKES = [
  'Why do WhatsApp bots never panic? They keep everything in the chat. 🤖',
  'I told my phone I needed a break… now it won\'t stop showing me holiday ads.',
  'Why did the developer go broke? He used up all his cache. 💸',
  'My wifi and I have a lot in common — we both go down when things get heavy.',
  'Why don\'t skeletons fight? They don\'t have the guts. 💀',
  'I\'m reading a book about anti-gravity — it\'s impossible to put down.',
  'Why was the maths book sad? Too many problems. 📘',
  'Parallel lines have so much in common… shame they\'ll never meet. 📏',
  'I would tell you a UDP joke, but you might not get it.',
  'What do you call 8 hobbits? A hobbyte. 🧙',
];

const DADJOKES = [
  'I used to hate facial hair… but then it grew on me. 🧔',
  'Dad, can you put my shoes on? No, I don\'t think they\'ll fit me. 👟',
  'What did the janitor say when he jumped out of the closet? "SUPPLIES!"',
  'Why did the scarecrow win an award? He was outstanding in his field. 🌾',
  'I\'m on a seafood diet. I see food, and I eat it. 🍤',
  'How do you make a Kleenex dance? Put a little boogie in it. 🎶',
];

const PROGJOKES = [
  'There are 10 types of people: those who understand binary and those who don\'t. 0b1010',
  'A SQL query walks into a bar, approaches two tables and asks: "may I JOIN you?" 🍺',
  '!false — it\'s funny because it\'s true.',
  'I don\'t have bugs, I have randomly generated features. 🐛',
  'Why do programmers prefer dark mode? Because light attracts bugs. 🌚',
  'The best thing about a boolean is that even if you are wrong, you are only off by one bit.',
];

const FACTS = [
  'Honey never spoils — archaeologists have eaten 3,000-year-old honey. 🍯',
  'Octopuses have three hearts and blue blood. 🐙',
  'A day on Venus is longer than its year. 🪐',
  'Bananas are berries, but strawberries aren\'t. 🍌',
  'Nigeria has over 500 spoken languages — one of the highest counts in Africa. 🇳🇬',
  'The human brain uses about 20% of your body\'s energy. 🧠',
  'Sharks existed before trees. 🦈',
  'There are more possible chess games than atoms in the observable universe. ♟️',
  'Hot water can freeze faster than cold water — the Mpemba effect. ❄️',
  'The Eiffel Tower grows about 15 cm taller in summer heat. 🗼',
];

const CATFACTS = [
  'Cats sleep 12–16 hours a day — they\'re professionals. 😴',
  'A group of cats is called a clowder. 🐈',
  'Cats have 32 muscles in each ear. 👂',
  'A cat\'s purr vibrates at frequencies that may promote bone healing.',
  'Cats can\'t taste sweetness. 🍬',
  'The oldest pet cat lived about 38 years. 🎂',
];

const ADVICE = [
  'Send the message. The worst answer is silence, and silence you already have.',
  'Save small amounts often — boring beats dramatic.',
  'Learn to say "no" without explaining yourself. 🔒',
  'Drink water before you feel thirsty. 💧',
  'Never make a permanent decision on a temporary emotion.',
  'Back up your files TODAY. Future-you is begging.',
  'If someone shows you who they are, believe them the first time.',
  'Walk it out — 20 minutes fixes more moods than opinions do. 🚶',
];

const EIGHTBALL = [
  'It is certain ✅', 'Without a doubt ✅', 'Most likely 👍', 'Outlook good 👍',
  'Yes — definitely ✅', 'Signs point to yes 👉', 'Reply hazy, try again 🌫️',
  'Ask again later ⏳', 'Better not tell you now 🤐', 'Don\'t count on it 🚫',
  'My reply is no ❌', 'Very doubtful 😬',
];

async function fetchImage(url, { json = false } = {}) {
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`the photo service said ${res.status}`);
  if (json) return (await res.json());
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 1024) throw new Error('the photo service returned nothing usable');
  return buf;
}

module.exports = [
  {
    name: 'quote',
    aliases: ['qotd'],
    category: 'fun',
    desc: 'A short thought for the day',
    short: 'thought of the day',
    usage: 'quote',
    async run(ctx) {
      await ctx.reply(`💬 ${pick(QUOTES)}`);
    },
  },
  { name: 'joke', aliases: ['randomjoke'], category: 'fun', desc: 'Get a random joke', short: 'random joke', usage: 'joke', async run(ctx) { await ctx.reply(`😂 ${pick(JOKES)}`); } },
  { name: 'dadjoke', aliases: [], category: 'fun', desc: 'Get a random dad joke (groan included)', short: 'dad joke', usage: 'dadjoke', async run(ctx) { await ctx.reply(`🧔 ${pick(DADJOKES)}`); } },
  { name: 'progjoke', aliases: [], category: 'fun', desc: 'Get a programming joke', short: 'developer humour', usage: 'progjoke', async run(ctx) { await ctx.reply(`👩‍💻 ${pick(PROGJOKES)}`); } },
  { name: 'fact', aliases: ['fact2'], category: 'fun', desc: 'Get a random fact', short: 'random fact', usage: 'fact', async run(ctx) { await ctx.reply(`🧠 ${pick(FACTS)}`); } },
  { name: 'catfact', aliases: [], category: 'fun', desc: 'Get a random cat fact', short: 'cat fact', usage: 'catfact', async run(ctx) { await ctx.reply(`🐈 ${pick(CATFACTS)}`); } },
  { name: 'advice', aliases: [], category: 'fun', desc: 'Get a random piece of advice', short: 'quick advice', usage: 'advice', async run(ctx) { await ctx.reply(`💡 ${pick(ADVICE)}`); } },
  {
    name: 'echo',
    aliases: ['say'],
    category: 'fun',
    desc: 'Repeat your text back',
    short: 'repeat after you',
    usage: 'echo <text>',
    async run(ctx) {
      if (!ctx.text) return ctx.reply('Tell me what to repeat — e.g. *echo DamzD is the plug*.');
      await ctx.reply(ctx.text);
    },
  },
  {
    name: 'quoted',
    aliases: [],
    category: 'fun',
    desc: 'Repeat the text of a replied-to message',
    short: 'repeat a replied message',
    usage: 'quoted (reply to a message)',
    async run(ctx) {
      const t = ctx.quoted
        ? String(ctx.quoted.conversation || ctx.quoted.extendedTextMessage?.text || ctx.quoted.imageMessage?.caption || '').trim()
        : '';
      if (!t) return ctx.reply('Reply to a text message with *quoted* and I\'ll repeat what it said.');
      await ctx.reply(`↩️ ${t}`);
    },
  },
  {
    name: 'react',
    aliases: [],
    category: 'fun',
    desc: 'React to a message — reply to one and add the emoji, or the reaction lands on your message',
    short: 'react with an emoji',
    usage: 'react 🔥 (optionally reply to a message)',
    async run(ctx) {
      const emoji = (ctx.args[0] || '').trim();
      if (!emoji || emoji.length > 8) {
        return ctx.reply('Give me one emoji — e.g. *react 🔥* (reply to a message to aim it there).');
      }
      const ctxInfo = ctx.m.message?.extendedTextMessage?.contextInfo;
      const key = ctxInfo?.stanzaId
        ? { remoteJid: ctx.jid, id: ctxInfo.stanzaId, fromMe: ctx.quotedSender === ctx.botJid, participant: ctxInfo.participant }
        : ctx.m.key;
      await ctx.sock.sendMessage(ctx.jid, { react: { text: emoji, key } });
    },
  },
  {
    name: 'dog',
    aliases: ['dogpic'],
    category: 'fun',
    desc: 'Send a random dog photo',
    short: 'random 🐶',
    usage: 'dog',
    async run(ctx) {
      await ctx.react('🐶');
      const data = await fetchImage('https://dog.ceo/api/breeds/image/random', { json: true });
      await ctx.send({ image: { url: data.message }, caption: '🐶 random dog delivery' }, { quoted: ctx.m });
    },
  },
  {
    name: 'cat',
    aliases: ['catpic'],
    category: 'fun',
    desc: 'Send a random cat photo',
    short: 'random 🐱',
    usage: 'cat',
    async run(ctx) {
      await ctx.react('🐱');
      const buf = await fetchImage('https://cataas.com/cat');
      await ctx.send({ image: buf, caption: '🐱 random cat delivery' }, { quoted: ctx.m });
    },
  },
  {
    name: 'fox',
    aliases: ['foxpic'],
    category: 'fun',
    desc: 'Send a random fox photo',
    short: 'random 🦊',
    usage: 'fox',
    async run(ctx) {
      await ctx.react('🦊');
      const data = await fetchImage('https://randomfox.ca/floof/', { json: true });
      await ctx.send({ image: { url: data.image }, caption: '🦊 random fox delivery' }, { quoted: ctx.m });
    },
  },
  {
    name: '8ball',
    aliases: ['eightball'],
    category: 'fun',
    desc: 'Get a playful answer to a yes-or-no question',
    short: 'magic 8-ball',
    usage: '8ball will today go well?',
    async run(ctx) {
      if (!ctx.text) return ctx.reply('Ask a yes-or-no question — e.g. *8ball will tomorrow bring jollof?* 🎱');
      await ctx.reply(`🎱 ${ctx.text}\n\n${pick(EIGHTBALL)}`);
    },
  },
];
