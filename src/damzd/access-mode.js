// Access mode — the owner's private/public switch.
//
// "public" (the default, from BOT_MODE/config.defaultMode) lets everyone run
// commands; "private" restricts commands to the configured owner numbers.
// The runtime consults this per command dispatch (lib/whatsapp-runtime.js),
// and .mode / .public / .private (commands/owner-tools.js) flip it live.
// The choice persists through the shared JSON state store, so Render
// restarts keep the mode the owner left it in.
import path from "node:path";

import botConfig from "../../config/bot.config.js";
import { createJsonStateStore } from "../../lib/state-store.js";

export function createAccessModeStore({ filePath, defaults } = {}) {
  return createJsonStateStore({
    filePath,
    defaults: { mode: defaults?.mode || "public" }
  });
}

const defaultStore = createAccessModeStore({
  filePath: path.resolve(String(botConfig.dataDirectory || "./data"), "access-mode.json"),
  defaults: { mode: botConfig.defaultMode || "public" }
});

export function normalizeAccessMode(value) {
  return String(value || "").trim().toLowerCase() === "private" ? "private" : "public";
}

export async function getAccessMode(store = defaultStore) {
  const state = await store.load();
  return normalizeAccessMode(state.mode);
}

export async function setAccessMode(mode, store = defaultStore) {
  const next = normalizeAccessMode(mode);
  await store.set("mode", next);
  return next;
}
