/**
 * GENERAL — menu (with sections), help, ping, runtime, owner + the
 * about/alive/time/date/version/jid/whoami status commands.
 */
const fs = require('fs');
const config = require('../config');
const commandsApi = require('../lib/commands');
const store = require('../lib/store');
const { SECTIONS, resolveSection, mainMenu, sectionMenu, buildHelp } = require('../lib/menu');
const { fmtUptime, timeIn, dateIn, msgTimeSec } = require('../lib/utils');

function humanModeOn() {
  return store.data.humanMode !== undefined ? store.data.humanMode : config.defaultHumanMode;
}

function accessModeNow() {
  return store.data.accessMode || config.defaultAccessMode || 'public';
}

async function sendWithImage(ctx, text) {
  if (config.menuImage && fs.existsSync(config.menuImage)) {
    await ctx.send(
      { image: fs.readFileSync(config.menuImage), caption: text },
      { quoted: ctx.m }
    );
  } else {
    await ctx.reply(text);
  }
}

module.exports = [
  {
    name: 'menu',
    aliases: ['commands', 'allcmds'],
    category: 'general',
    desc: 'The sections at a glance — open one with menu <section>',
    short: 'show my sections',
    usage: 'menu <section> — e.g. menu fun',
    async run(ctx) {
      const all = commandsApi.list();
      const arg = (ctx.args[0] || '').toLowerCase();
      if (arg) {
        const key = resolveSection(arg);
        if (!key) {
          return ctx.reply(
            `No section called *"${arg}"*. Sections: ${SECTIONS.map((s) => s.title.toLowerCase()).join(' · ')}`
          );
        }
        return sendWithImage(ctx, sectionMenu(config, key, all));
      }
      await sendWithImage(ctx, mainMenu(config, all, process.uptime(), accessModeNow(), humanModeOn()));
    },
  },
  {
    name: 'help',
    aliases: ['h'],
    category: 'general',
    desc: 'The full list of every section, or explain one command in plain words',
    short: 'how does <command> work?',
    usage: 'help <command> — e.g. help ggs',
    async run(ctx) {
      const q = (ctx.args[0] || '').toLowerCase();
      if (!q) {
        const sectionKey = resolveSection(''); // placeholder to keep linters calm
        void sectionKey;
        return sendWithImage(ctx, mainMenu(config, commandsApi.list(), process.uptime(), accessModeNow(), humanModeOn()));
      }
      const cmd = commandsApi.find(q);
      if (!cmd) {
        return ctx.reply(
          `I don't know *"${q}"* — open a section with ${config.prefix}menu <section>, then try again.`
        );
      }
      await ctx.reply(buildHelp(config, cmd));
    },
  },
  {
    name: 'ping',
    aliases: ['pong'],
    category: 'general',
    desc: 'Check that I am online, plus my response speed',
    short: 'am I online?',
    usage: 'ping',
    async run(ctx) {
      const latency = Math.max(0, Math.round(Date.now() - msgTimeSec(ctx.m) * 1000));
      const shown = latency > 9999 ? '~1s+' : `${Math.min(latency, 9999)} ms`;
      await ctx.reply(
        `${config.botEmoji} Pong — I'm awake.\n` +
          `┃ response time: ${shown}\n` +
          `┃ online for: ${fmtUptime(process.uptime(), true)}\n` +
          `┃ commands loaded: ${commandsApi.list().filter((c) => !c.hidden).length}\n` +
          `┃ mode: ${accessModeNow().toUpperCase()}`
      );
    },
  },
  {
    name: 'alive',
    aliases: [],
    category: 'general',
    desc: 'Show my status, mode and uptime at a glance',
    short: 'status + mode + uptime',
    usage: 'alive',
    async run(ctx) {
      const chat = ctx.isGroup ? store.chat(ctx.jid) : null;
      await ctx.reply(
        `╭━━〔 ⚡ ${config.botName} 〕━━┈⊷\n` +
          `┃ ◇ STATUS: alive and replying ✅\n` +
          `┃ ◇ VERSION: ${config.botVersion}\n` +
          `┃ ◇ OWNER: ${config.ownerName}\n` +
          `┃ ◇ MODE: ${accessModeNow().toUpperCase()}\n` +
          `┃ ◇ UPTIME: ${fmtUptime(process.uptime(), true)}\n` +
          `┃ ◇ PREFIX: ${store.data.prefix || config.prefix}\n` +
          `┃ ◇ MY TIME: ${timeIn(config.timezone)}\n` +
          `╰━━━━━━━━━━━━┈⊷${chat && chat.antilink ? '\n┃ 🛡 antilink: ON in this group' : ''}`
      );
    },
  },
  {
    name: 'about',
    aliases: [],
    category: 'general',
    desc: 'Who I am',
    short: 'who am I?',
    usage: 'about',
    async run(ctx) {
      await ctx.reply(
        `${config.botEmoji} *${config.botName}* — ${config.ownerName}'s WhatsApp assistant.\n\n` +
          `I unlock view-once media, run groups (kick, antilink, welcomes, warnings), download YouTube media, make stickers, generate images, and I talk like a person — no spam footers, ever.\n\n` +
          `Every command works with or without the dot. Just talk to me.`
      );
    },
  },
  {
    name: 'version',
    aliases: ['v'],
    category: 'general',
    desc: 'Show my version and connection status',
    short: 'version + connection',
    usage: 'version',
    async run(ctx) {
      await ctx.reply(`${config.botEmoji} ${config.botName} v${config.botVersion} — connection online ✓ (uptime ${fmtUptime(process.uptime(), true)})`);
    },
  },
  {
    name: 'runtime',
    aliases: ['uptime'],
    category: 'general',
    desc: 'How long I have been running',
    short: 'my uptime',
    usage: 'runtime',
    async run(ctx) {
      await ctx.reply(`⏱ ${config.botName} has been online for ${fmtUptime(process.uptime(), true)}.`);
    },
  },
  {
    name: 'time',
    aliases: ['mytime'],
    category: 'general',
    desc: 'The current time in Nigeria (WAT)',
    short: 'current time (WAT)',
    usage: 'time',
    async run(ctx) {
      await ctx.reply(`🕐 It's ${timeIn(config.timezone)} (WAT) right now.`);
    },
  },
  {
    name: 'date',
    aliases: ['today'],
    category: 'general',
    desc: 'The current date in Nigeria',
    short: 'today\'s date (WAT)',
    usage: 'date',
    async run(ctx) {
      await ctx.reply(`📅 Today is ${dateIn(config.timezone)}.`);
    },
  },
  {
    name: 'jid',
    aliases: ['chatjid'],
    category: 'general',
    desc: 'Show the JID of this chat (and the sender in groups)',
    short: 'this chat\'s JID',
    usage: 'jid',
    async run(ctx) {
      const lines = [`┃ chat jid: ${ctx.jid}`];
      if (ctx.isGroup) lines.push(`┃ your jid: ${ctx.sender}`);
      await ctx.reply(lines.join('\n'));
    },
  },
  {
    name: 'whoami',
    aliases: [],
    category: 'general',
    desc: 'Show your WhatsApp sender information',
    short: 'your sender info',
    usage: 'whoami',
    async run(ctx) {
      const num = String(ctx.sender).split('@')[0];
      await ctx.reply(
        `👤 ${ctx.pushName ? `*${ctx.pushName}*` : 'You'} (+${num})\n` +
          `┃ jid: ${ctx.sender}\n` +
          `┃ chat: ${ctx.isGroup ? 'group' : 'private'}\n` +
          (ctx.isGroup ? `┃ admin here: ${ctx.senderAdmin ? 'yes' : 'no'}` : '').trim()
      );
    },
  },
  {
    name: 'owner',
    aliases: ['support', 'vcf'],
    category: 'general',
    desc: "Get the owner's contact card",
    short: 'who runs me?',
    usage: 'owner',
    async run(ctx) {
      const num = String(config.ownerNumber || ctx.botJid).replace(/\D/g, '');
      const vcard =
        `BEGIN:VCARD\nVERSION:3.0\nFN:${config.ownerName}\n` +
        `TEL;type=CELL;type=VOICE;waid=${num}:+${num}\n` +
        `END:VCARD`;
      await ctx.send(
        { contacts: { displayName: config.ownerName, contacts: [{ vcard }] } },
        { quoted: ctx.m }
      );
    },
  },
];
