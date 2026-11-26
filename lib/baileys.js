/**
 * Small compatibility layer for @whiskeysockets/baileys exports
 * (works whether the package exposes CJS named exports, a .default
 * object, or both).
 */
const B = require('@whiskeysockets/baileys');

const root =
  B.default && (typeof B.default === 'object' || typeof B.default === 'function')
    ? B.default
    : B;

function pick(name) {
  return root[name] || B[name];
}

const api = {
  makeWASocket: root.makeWASocket || B.makeWASocket,
  useMultiFileAuthState: pick('useMultiFileAuthState'),
  fetchLatestBaileysVersion: pick('fetchLatestBaileysVersion'),
  makeCacheableSignalKeyStore: pick('makeCacheableSignalKeyStore'),
  DisconnectReason: pick('DisconnectReason'),
  Browsers: pick('Browsers'),
  jidNormalizedUser: pick('jidNormalizedUser'),
  downloadContentFromMessage: pick('downloadContentFromMessage'),
};

if (typeof api.makeWASocket !== 'function') {
  throw new Error(
    'Could not find makeWASocket in @whiskeysockets/baileys — the package version may be incompatible. Try: npm install @whiskeysockets/baileys@7.0.0-rc14'
  );
}

module.exports = api;
