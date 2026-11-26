/**
 * DamzD menu / connect / help builders.
 * Everything is auto-generated from the command registry, so the menu can
 * never drift out of sync with what the bot actually does.
 */
const { fmtUptime, timeIn } = require('./utils');

// ── unicode sans-bold (𝗔𝗕𝗖…) — the DamzD WhatsApp style ────────
const UA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const Ua = 'abcdefghijklmnopqrstuvwxyz';
const UD = '0123456789';

function bold(text) {
  return [...String(text)]
    .map((ch) => {
      let i = UA.indexOf(ch);
      if (i >= 0) return String.fromCodePoint(0x1d5d4 + i); // 𝗔
      i = Ua.indexOf(ch);
      if (i >= 0) return String.fromCodePoint(0x1d5ee + i); // 𝗮
      i = UD.indexOf(ch);
      if (i >= 0) return String.fromCodePoint(0x1d7ec + i); // 𝟬
      return ch;
    })
    .join('');
}

const SECTIONS = [
  { key: 'ai', icon: '💬', title: 'AI & CHAT' },
  { key: 'aimedia', icon: '🎨', title: 'AI MEDIA' },
  { key: 'general', icon: '🤖', title: 'GENERAL' },
  { key: 'owner', icon: '👑', title: 'OWNER' },
  { key: 'fun', icon: '🎉', title: 'FUN' },
  { key: 'games', icon: '🎮', title: 'GAMES' },
  { key: 'group', icon: '👥', title: 'GROUP' },
  { key: 'privacy', icon: '🔒', title: 'PRIVACY' },
  { key: 'tools', icon: '🛠', title: 'TOOLS' },
];

function footer(config) {
  return config.footer || '';
}

function visible(cmds) {
  return (cmds || []).filter((c) => !c.hidden);
}

/** Match ".menu fun" / ".menu games" / ".menu group" → section key (or null). */
function resolveSection(name) {
  const q = String(name || '').toLowerCase().trim();
  if (!q) return null;
  const hit = SECTIONS.find(
    (s) => s.key === q || s.title.toLowerCase() === q || s.title.toLowerCase().replace(/[^a-z]/g, '') === q.replace(/[^a-z]/g, '')
  );
  return hit ? hit.key : null;
}

/** The main menu — DamzD box style, sent with your image. */
function mainMenu(config, cmds, uptimeSec, accessMode, humanMode) {
  const all = visible(cmds);
  const lines = [
    `╭──〔 ⚡ ${config.botName} 〕`,
    `│  ◇ ${bold('VERSION')}: ${config.botVersion}`,
    `│  ◇ ${bold('OWNER')}: ${config.ownerName}`,
    `│  ◇ ${bold('MODE')}: ${String(accessMode || 'public').toUpperCase()}`,
    `│  ◇ ${bold('UPTIME')}: ${fmtUptime(uptimeSec, true)}`,
    `│  ◇ ${bold('COMMANDS LOADED')}: ${all.length}`,
    '│',
    `╭──〔 ⌂ ${bold('SECTIONS')} 〕`,
  ];
  for (const s of SECTIONS) {
    const n = all.filter((c) => c.category === s.key).length;
    if (!n) continue;
    lines.push(`│  › ${s.icon} ${bold(s.title)} — ${n} command${n === 1 ? '' : 's'}`);
  }
  lines.push('╰────────────────');
  lines.push('');
  lines.push(`Send ${config.prefix}menu <section> to open one — e.g. ${config.prefix}menu fun.`);
  lines.push(
    humanMode
      ? 'Beyond commands: just talk to me in a normal message and I will reply like a person would.'
      : `Every command works with or without the dot (${config.prefix}).`
  );
  lines.push(`YouTube links work with ${config.prefix}ytmp3 / ${config.prefix}ytmp4.`);
  lines.push('');
  const f = footer(config);
  if (f) lines.push(f);
  return lines.join('\n');
}

/** One section, opened with ".menu <section>". */
function sectionMenu(config, key, cmds) {
  const s = SECTIONS.find((x) => x.key === key) || { icon: '📂', title: key };
  const list = visible(cmds).filter((c) => c.category === key);
  const lines = [
    `╭──〔 ${s.icon} ${bold(s.title)} 〕`,
    ...list.map((c) => `│  › ${config.prefix}${c.name}${c.aliases && c.aliases.length ? ` [${c.aliases.join(', ')}]` : ''} — ${c.short || c.desc}`),
    '╰────────────────',
    '',
    footer(config),
  ];
  return lines.join('\n');
}

/** The connect message — DamzD style, filled in live when the bot links. */
function connectMessage(config, { uptimeSec, accessMode, humanMode }) {
  const lines = [
    `╭━━〔 ⚡ ${config.botName} 〕━━┈⊷`,
    '┃ ◇ STATUS: connected and online ✅',
    `┃ ◇ VERSION: ${config.botVersion}`,
    `┃ ◇ OWNER: ${config.ownerName}`,
    `┃ ◇ MODE: ${String(accessMode || 'public').toUpperCase()}`,
    `┃ ◇ UPTIME: ${fmtUptime(uptimeSec, true)}`,
    `┃ ◇ PREFIX: ${config.prefix}`,
    `┃ ◇ MY TIME: ${timeIn(config.timezone)}`,
    '│',
    '╰━━━━━━━━━━━━┈⊷',
    '',
    humanMode
      ? 'I am online and linked to this account. Talk to me in normal words, or send .menu to see everything I can do.'
      : `I am online and linked to this account. Send .menu to see everything I can do.`,
    '',
    footer(config),
  ];
  return lines.join('\n');
}

/** ".help <command>" — plain-words explanation. */
function buildHelp(config, cmd) {
  const lines = [];
  lines.push(`⚡ *${cmd.name}*`);
  lines.push(`┃ ${cmd.desc}`);
  lines.push(`┃ category: ${cmd.category}`);
  if (cmd.usage) lines.push(`┃ usage: ${cmd.usage.replace(/^\./, config.prefix)}`);
  if (cmd.aliases && cmd.aliases.length) lines.push(`┃ aliases: ${cmd.aliases.join(', ')}`);
  lines.push(`┃ works without the prefix: ${noPrefix(config, cmd) ? 'yes' : 'this one wants the dot'}`);

  const gates = [];
  if (cmd.groupOnly) gates.push('groups only');
  if (cmd.privateOnly) gates.push('private chat only');
  if (cmd.adminOnly) gates.push('admins only');
  if (cmd.needsBotAdmin) gates.push('I must be an admin');
  if (cmd.ownerOnly) gates.push('owner only');
  if (gates.length) lines.push(`┃ ⚠️ ${gates.join(' · ')}`);
  lines.push('');
  const f = footer(config);
  if (f) lines.push(f);
  return lines.join('\n');
}

function noPrefix(config, cmd) {
  const { private: pv, group: gr } = config.prefixless || {};
  if ((config.alwaysRequirePrefix || []).includes(cmd.name)) return false;
  return (
    pv === 'all' || gr === 'all' ||
    (Array.isArray(pv) && pv.includes(cmd.category)) ||
    (Array.isArray(gr) && gr.includes(cmd.category))
  );
}

module.exports = { bold, SECTIONS, resolveSection, mainMenu, sectionMenu, connectMessage, buildHelp };
