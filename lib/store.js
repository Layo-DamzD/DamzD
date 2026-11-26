/**
 * Tiny JSON settings store — per-chat options (antilink, welcome text…)
 * saved to data/settings.json so they survive restarts.
 */
const fs = require('fs');
const path = require('path');

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'settings.json');
    fs.mkdirSync(dir, { recursive: true });
    this.data = { chats: {} };
    try {
      if (fs.existsSync(this.file)) {
        this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      }
    } catch (e) {
      console.warn('[store] settings.json unreadable, starting fresh:', e.message);
      this.data = { chats: {} };
    }
  }

  chat(jid) {
    if (!this.data.chats[jid]) this.data.chats[jid] = {};
    return this.data.chats[jid];
  }

  save() {
    try {
      fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
    } catch (e) {
      console.error('[store] could not save settings:', e.message);
    }
  }
}

module.exports = new Store(require('../config').dataDir);
