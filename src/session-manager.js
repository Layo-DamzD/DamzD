// Session manager — multi-number pairing for the dashboard. Each connected
// WhatsApp becomes its own private DamzD runtime: own socket, own session
// directory, own ownerNumber, locked to private mode so commands answer only
// to that phone. The registry survives restarts on disk; slots cap how many
// extra runtimes fit (free hosting chokes beyond about two).
import fs from "node:fs";
import path from "node:path";

import { createWhatsAppRuntime } from "../lib/whatsapp-runtime.js";

export function normalizeSessionNumber(raw) {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.length >= 10 && digits.length <= 11 && digits.startsWith("0")) {
    return "234" + digits.slice(1); // local Nigerian format → international
  }
  return digits;
}

export function isValidSessionNumber(digits) {
  return /^\d{8,15}$/.test(String(digits || ""));
}

export function canAcceptSession(activeCount, slots) {
  return slots > 0 && activeCount < slots;
}

const manager = {
  baseConfig: null,
  theme: null,
  commands: null,
  lookup: null,
  slots: 0,
  sessionRoot: "",
  registry: [],
  live: new Map(),
  pending: new Set(),
  initialized: false
};

function registryPath() {
  return path.join(manager.sessionRoot, "sessions.json");
}

function loadRegistry() {
  try {
    const raw = JSON.parse(fs.readFileSync(registryPath(), "utf8"));
    manager.registry = Array.isArray(raw.sessions) ? raw.sessions.slice(0, 50) : [];
  } catch {
    manager.registry = [];
  }
}

function saveRegistry() {
  try {
    fs.mkdirSync(manager.sessionRoot, { recursive: true });
    fs.writeFileSync(registryPath(), JSON.stringify({ sessions: manager.registry }, null, 2));
  } catch { /* passive */ }
}

export function initSessionManager({ dataDirectory, baseConfig, theme, commands, lookup, slots }) {
  manager.baseConfig = baseConfig;
  manager.theme = theme;
  manager.commands = commands;
  manager.lookup = lookup;
  manager.slots = Number(slots ?? process.env.DAMZD_SESSION_SLOTS ?? 2);
  manager.sessionRoot = path.join(path.resolve(String(dataDirectory)), "sessions");
  loadRegistry();
  manager.registry.forEach(entry => { entry.banned = Boolean(entry.banned); });
  manager.initialized = true;
  // The dashboard talks to this handle: state stays module-private and the
  // API object carries the methods. The chat commands import the standalone
  // exports — same state underneath, both views stay in sync.
  return {
    isSessionManagerActive: () => manager.initialized,
    sessionSlots: () => manager.slots,
    sessionStatuses,
    connectSession,
    banSession,
    unbanSession
  };
}

export function isSessionManagerActive() {
  return manager.initialized;
}

// The sessions admin commands (.sessions / .ban / .unban) may ONLY run on the
// main bot. A session runtime's ownerNumber is the friend's own phone — the
// friend must never be able to ban other sessions or the main bot.
export function isMainOwner(ctx) {
  const mainDigits = String(manager.baseConfig?.ownerNumber || "").replace(/\D/g, "");
  const sender = String(ctx?.config?.ownerNumber || "").replace(/\D/g, "");
  return Boolean(mainDigits) && sender === mainDigits;
}

export function sessionSlots() {
  return manager.slots;
}

function registryEntry(digits) {
  return manager.registry.find(entry => entry.number === digits);
}

function activeCount() {
  return manager.registry.filter(entry => entry.banned !== true).length;
}

export function sessionStatuses() {
  return manager.registry.map(entry => {
    const live = manager.live.get(entry.number);
    const status = live ? live.runtime.getStatus() : null;
    return {
      number: entry.number,
      banned: entry.banned === true,
      connected: Boolean(status?.connected),
      pairingCode: live?.pairingCode || null,
      pairingCodeAgeSeconds: live?.pairingCodeAt
        ? Math.floor((Date.now() - live.pairingCodeAt) / 1000)
        : null,
      stale: Boolean(live?.restarting),
      uptimeSeconds: live ? Math.floor((Date.now() - live.startedAt) / 1000) : 0,
      appVersion: manager.baseConfig?.version || ""
    };
  });
}

export async function connectSession(rawNumber) {
  if (!manager.initialized) return { ok: false, error: "session manager is not running" };
  const digits = normalizeSessionNumber(rawNumber);
  if (!isValidSessionNumber(digits)) {
    return { ok: false, error: "type the full number, e.g. 2348012345678 (or local 08012345678)" };
  }
  const entry = registryEntry(digits);
  if (entry?.banned) return { ok: false, error: "that number is banned — unban it first with .unban " + digits };
  if (!canAcceptSession(activeCount(), manager.slots)) {
    return { ok: false, error: "all " + manager.slots + " extra slots are used — ban one first" };
  }
  if (manager.pending.has(digits)) return { ok: false, error: "already starting — give it a few seconds" };
  manager.pending.add(digits);
  try {
    let live = manager.live.get(digits);
    if (!live) {
      const runtime = createWhatsAppRuntime({
        config: {
          ...manager.baseConfig,
          ownerNumber: digits,
          defaultMode: "private",
          autoViewOnce: false, // owner-only feature; session phones opt out
          sessionDirectory: path.join(manager.sessionRoot, digits)
        },
        theme: manager.theme,
        commands: manager.commands,
        lookup: manager.lookup
      });
      live = { runtime, pairingCode: null, pairingCodeAt: null, restarting: false, startedAt: Date.now() };
      manager.live.set(digits, live);
      runtime.on("qr", () => { live.pairingCodeAt = Date.now(); });
      if (entry) entry.banned = false;
      else manager.registry.push({ number: digits, banned: false, addedAt: new Date().toISOString() });
      saveRegistry();
      await runtime.start();
    }
    const result = await live.runtime.requestPairingCode(digits);
    live.pairingCode = String(result?.code || live.pairingCode || "");
    live.pairingCodeAt = Date.now();
    return { ok: true, number: digits, code: live.pairingCode };
  } catch (error) {
    manager.live.delete(digits);
    return { ok: false, error: String(error?.message || "starting that bot failed").slice(0, 140) };
  } finally {
    manager.pending.delete(digits);
  }
}

export async function banSession(rawNumber) {
  if (!manager.initialized) return { ok: false, error: "session manager is not running" };
  const digits = normalizeSessionNumber(rawNumber);
  const entry = registryEntry(digits);
  if (!entry) return { ok: false, error: "no session for that number" };
  entry.banned = true;
  saveRegistry();
  const live = manager.live.get(digits);
  manager.live.delete(digits);
  if (live) {
    try { await live.runtime.stop(); } catch { /* already down */ }
  }
  return { ok: true, number: digits };
}

export async function unbanSession(rawNumber) {
  if (!manager.initialized) return { ok: false, error: "session manager is not running" };
  const digits = normalizeSessionNumber(rawNumber);
  const entry = registryEntry(digits);
  if (!entry) return { ok: false, error: "no session for that number — connect it from the dashboard" };
  entry.banned = false;
  saveRegistry();
  return { ok: true, number: digits };
}
