/**
 * Command registry. A command is a plain object:
 * {
 *   name: 'ggs',                 // required, unique
 *   aliases: ['vv'],             // optional extra names
 *   category: 'privacy',         // used for the menu + prefixless rules
 *   desc: '…', short: '…',       // desc = full text, short = one-liner for the menu
 *   usage: 'ggs (reply to…)',    // shown by .help
 *   groupOnly / privateOnly /    // permission gates, checked by the handler
 *   adminOnly / needsBotAdmin / ownerOnly: true,
 *   hidden: true,                // keep it out of the menu
 *   async run(ctx) { … }
 * }
 */
const registry = new Map(); // name or alias → command object
const all = [];
const categoryOrder = [];

function register(cmd) {
  if (!cmd || !cmd.name || typeof cmd.run !== 'function') {
    throw new Error(`invalid command registered: ${cmd && cmd.name}`);
  }
  all.push(cmd);
  registry.set(cmd.name.toLowerCase(), cmd);
  for (const a of cmd.aliases || []) registry.set(String(a).toLowerCase(), cmd);
  if (!categoryOrder.includes(cmd.category)) categoryOrder.push(cmd.category);
}

function find(name) {
  const clean = String(name || '').toLowerCase().replace(/^[.!#/&*]+/, '');
  return registry.get(clean) || null;
}

function list() {
  return all.slice();
}

function categories() {
  return categoryOrder.slice();
}

module.exports = { register, find, list, categories };
