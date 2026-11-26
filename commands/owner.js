/**
 * OWNER — access mode (public/private), human mode, runtime prefix change.
 * The linked account is always treated as the owner.
 */
const store = require('../lib/store');
const config = require('../config');

module.exports = [
  {
    name: 'mode',
    aliases: ['accessmode'],
    category: 'owner',
    desc: 'Show or change my access mode — public: everyone can use me · private: only you',
    short: 'access mode public/private',
    usage: 'mode public · mode private · mode (show current)',
    ownerOnly: true,
    async run(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      if (!['public', 'private'].includes(arg)) {
        return ctx.reply(
          `Current MODE: *${(store.data.accessMode || config.defaultAccessMode).toUpperCase()}*\n` +
            `• *public* — everyone in any chat can use me\n` +
            `• *private* — only you (the linked account) can use me\n\n` +
            `Switch with: *mode public* · *mode private*`
        );
      }
      store.data.accessMode = arg;
      store.save();
      await ctx.reply(
        arg === 'private'
          ? '🔒 MODE: PRIVATE — I will only respond to you (the linked account) from now on. Switch back with *mode public*.'
          : '🌐 MODE: PUBLIC — everyone can use me again. Lock me down anytime with *mode private*.'
      );
    },
  },
  {
    name: 'public',
    aliases: [],
    category: 'owner',
    desc: 'Switch to public mode — everyone can use the bot',
    short: 'everyone can use me',
    usage: 'public',
    ownerOnly: true,
    async run(ctx) {
      store.data.accessMode = 'public';
      store.save();
      await ctx.reply('🌐 MODE: PUBLIC — everyone can use me. Lock me down anytime with *mode private*.');
    },
  },
  {
    name: 'private',
    aliases: [],
    category: 'owner',
    desc: 'Switch to private mode — only you can use the bot',
    short: 'only you can use me',
    usage: 'private',
    ownerOnly: true,
    async run(ctx) {
      store.data.accessMode = 'private';
      store.save();
      await ctx.reply('🔒 MODE: PRIVATE — I will only respond to you. Switch back with *mode public*.');
    },
  },
  {
    name: 'human',
    aliases: ['humanmode'],
    category: 'owner',
    desc: 'Human mode on/off — I answer plain DMs like a real person (AI bridge in config.js makes it fully conversational)',
    short: 'talk like a real person',
    usage: 'human on · human off',
    ownerOnly: true,
    async run(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(arg)) {
        const on = store.data.humanMode !== undefined ? store.data.humanMode : config.defaultHumanMode;
        const aiReady = !!(config.ai && config.ai.endpoint && config.ai.apiKey);
        return ctx.reply(
          `Human mode is *${on ? 'ON' : 'OFF'}*${aiReady ? ' (AI bridge configured — real conversations)' : ' (no AI bridge yet — I use short natural one-liners; add config.ai for real conversation)'}.\n` +
            `Turn it with: *human on* · *human off*`
        );
      }
      store.data.humanMode = arg === 'on';
      store.save();
      await ctx.reply(
        store.data.humanMode
          ? '🗣 Human mode ON — send me a normal message (no command) and I\'ll reply like a person.'
          : '🤖 Human mode OFF — plain messages are ignored unless they are commands.'
      );
    },
  },
  {
    name: 'prefix',
    aliases: ['setprefix'],
    category: 'owner',
    desc: 'Change my command mark — prefix ! makes !menu work (everything still works without any prefix)',
    short: 'change the command mark',
    usage: 'prefix <symbol> — e.g. prefix !',
    ownerOnly: true,
    async run(ctx) {
      const p = (ctx.args[0] || '').trim();
      if (!p) {
        return ctx.reply(
          `Current prefix: *"${store.data.prefix || config.prefix}"*\n` +
            `Change it: *prefix !* (1–3 symbols). Everything keeps working without any prefix regardless.`
        );
      }
      if (p.length > 3) {
        return ctx.reply('Keep it short — 1 to 3 symbols, like *prefix !* or *prefix #*.');
      }
      store.data.prefix = p;
      store.save();
      await ctx.reply(`✅ Prefix changed to *"${p}"* — ${p}menu now works. Everything still works without any prefix.`);
    },
  },
];
