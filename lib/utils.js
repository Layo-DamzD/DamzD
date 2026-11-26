/**
 * Shared helpers: media extraction (incl. view-once unwrap), jids, formatting.
 */
const { downloadContentFromMessage, jidNormalizedUser } = require('./baileys');

const MAX_MEDIA_BYTES = 150 * 1024 * 1024; // hard cap for any single download

const MEDIA_TYPES = {
  imageMessage: 'image',
  videoMessage: 'video',
  audioMessage: 'audio',
  stickerMessage: 'sticker',
  documentMessage: 'document',
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fmtBytes(n) {
  if (!Number.isFinite(n)) return '?';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

function fmtUptime(seconds, withSeconds = false) {
  const s = Math.floor(Number(seconds) || 0);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h || d) parts.push(`${h}h`);
  parts.push(`${m}m`);
  if (withSeconds) parts.push(`${s % 60}s`);
  return parts.join(' ');
}

/** "12:23 am" in the configured timezone (WAT by default). */
function timeIn(tz) {
  try {
    return new Intl.DateTimeFormat('en-NG', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: tz || 'Africa/Lagos',
    })
      .format(new Date())
      .toLowerCase();
  } catch {
    return new Date().toTimeString().slice(0, 5);
  }
}

/** Full date ("Wednesday, 26 November 2025") in the configured timezone. */
function dateIn(tz) {
  try {
    return new Intl.DateTimeFormat('en-NG', {
      dateStyle: 'full',
      timeZone: tz || 'Africa/Lagos',
    }).format(new Date());
  } catch {
    return new Date().toDateString();
  }
}

/** Seconds when a message was sent (baileys may give a Long or a number). */
function msgTimeSec(m) {
  const ts = m?.messageTimestamp;
  try {
    if (typeof ts === 'number') return ts;
    if (ts && typeof ts.toNumber === 'function') return ts.toNumber();
    if (ts && typeof ts.low === 'number') return ts.low + ts.high * 0x100000000;
  } catch {}
  return Math.floor(Date.now() / 1000);
}

/**
 * Peel view-once / ephemeral / edited wrappers until the real content shows.
 * Handles viewOnceMessage, viewOnceMessageV2, viewOnceMessageV2Extension,
 * documentWithCaptionMessage, ephemeralMessage, editedMessage.
 */
function unwrapMessage(message) {
  let current = message || {};
  for (let depth = 0; depth < 6; depth++) {
    const inner =
      current.viewOnceMessage?.message ||
      current.viewOnceMessageV2?.message ||
      current.viewOnceMessageV2Extension?.message ||
      current.documentWithCaptionMessage?.message ||
      current.ephemeralMessage?.message ||
      current.editedMessage?.message;
    if (!inner) break;
    current = inner;
  }
  return current;
}

/** First media content found in a (possibly wrapped) message object. */
function pickMediaContent(message) {
  const body = unwrapMessage(message);
  for (const [key, type] of Object.entries(MEDIA_TYPES)) {
    const content = body[key];
    if (content) {
      return { key, type, content, caption: String(content.caption || '') };
    }
  }
  return null;
}

/** Stream a baileys media download into a Buffer, with a size cap. */
// baileys ≥7 returns a Promise<Transform> from downloadContentFromMessage;
// the indirection also lets tests inject a fake downloader.
let downloader = (...args) => downloadContentFromMessage(...args);
function setMediaDownloader(fn) {
  downloader = fn;
}

async function contentToBuffer(content, type, maxBytes = MAX_MEDIA_BYTES) {
  if (!downloader) {
    throw new Error('media download unavailable in this baileys version');
  }
  let stream = downloader(content, type);
  if (stream && typeof stream.then === 'function') stream = await stream;
  const chunks = [];
  let size = 0;
  for await (const chunk of stream) {
    size += chunk.length;
    if (size > maxBytes) {
      throw new Error(`media is larger than ${fmtBytes(maxBytes)} — too big to handle`);
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** '2348012…' → '2348012…@s.whatsapp.net' (or null if it is not a plausible number). */
function numberToJid(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  return `${digits}@s.whatsapp.net`;
}

module.exports = {
  MEDIA_TYPES,
  MAX_MEDIA_BYTES,
  sleep,
  fmtBytes,
  fmtUptime,
  timeIn,
  dateIn,
  msgTimeSec,
  unwrapMessage,
  pickMediaContent,
  contentToBuffer,
  setMediaDownloader,
  numberToJid,
  jidNormalizedUser,
};
