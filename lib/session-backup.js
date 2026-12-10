// WhatsApp session backup — the fix for Render's ephemeral disk. Every deploy
// wipes ./auth_info_baileys, which forced a fresh pairing after each push;
// WhatsApp caps NEW-DEVICE linkings per number per day, so repeated deploys
// eventually leave the dashboard unable to issue a code at all. With a
// DATABASE_URL present, the paired auth directory is tarred into Postgres and
// restored before Baileys boots — deploys reconnect instead of re-pairing.
// No DATABASE_URL (or any backup failure) → everything degrades to the old
// behaviour, never blocks the boot.
import { execFile } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { createDatabasePool } from "./database.js";

const runFile = promisify(execFile);
const TABLE = "damzd_session_backup";
const SAVE_DEBOUNCE_MS = 30000;
const MAX_BACKUP_BUFFER = 64 * 1024 * 1024;

function silentLogger() {
  return { warn() {}, info() {}, error() {} };
}

// Only a PAIRED session is worth backing up — an unpaired creds.json (Baileys
// writes one on first touch) must never overwrite a good backup.
export function isPairedCredsFile(credsPath) {
  try {
    const creds = JSON.parse(fsSync.readFileSync(credsPath, "utf8"));
    return creds?.registered === true || Boolean(creds?.encKeyPrivate);
  } catch {
    return false;
  }
}

export function createSessionBackup(options = {}) {
  const dir = path.resolve(String(options.sessionDirectory || ""));
  const parent = path.dirname(dir);
  const base = path.basename(dir);
  const logger = options.logger || silentLogger();
  const newPool = options.poolFactory || (() =>
    createDatabasePool({ connectionString: options.connectionString || "" }));

  const pool = newPool();
  if (!pool) {
    return {
      enabled: false,
      status: () => ({ enabled: false, lastSavedAt: null, lastError: "" }),
      async restoreIfMissing() { return { restored: false, reason: "no-database" }; },
      scheduleSave() {},
      async flush() {},
      async close() {}
    };
  }

  let lastSavedAt = null;
  let lastError = "";
  let tableReady = null;
  let saveTimer = null;
  let saveChain = Promise.resolve();

  async function ensureTable() {
    if (!tableReady) {
      tableReady = pool.query(
        `CREATE TABLE IF NOT EXISTS ${TABLE} (
          slot TEXT PRIMARY KEY,
          payload BYTEA NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`
      );
    }
    await tableReady;
  }

  async function saveNow() {
    const credsPath = path.join(dir, "creds.json");
    if (!fsSync.existsSync(credsPath)) return { saved: false, reason: "no-session" };
    if (!isPairedCredsFile(credsPath)) return { saved: false, reason: "not-paired" };
    await ensureTable();
    // encoding: "buffer" — a tarball through the default utf8 decoding is mush.
    const tarred = await runFile("tar", ["-czf", "-", "-C", parent, base], {
      maxBuffer: MAX_BACKUP_BUFFER,
      encoding: "buffer"
    });
    const payload = Buffer.from(tarred.stdout);
    if (!payload.length) throw new Error("tar produced an empty backup");
    await pool.query(
      `INSERT INTO ${TABLE} (slot, payload) VALUES ($1, $2)
       ON CONFLICT (slot) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
      [base, payload]
    );
    lastSavedAt = Date.now();
    lastError = "";
    return { saved: true, bytes: payload.length };
  }

  function scheduleSave() {
    if (saveTimer) clearTimeout(saveTimer);
    // Serialized trailing debounce: one tar+upsert at a time, 30s after the
    // last creds.update burst settles.
    saveChain = saveChain
      .then(() => new Promise(resolve => {
        saveTimer = setTimeout(resolve, SAVE_DEBOUNCE_MS);
      }))
      .then(() => saveNow())
      .then(result => {
        if (result.saved) logger.info({ bytes: result.bytes, slot: base }, "WhatsApp session backed up");
      })
      .catch(error => {
        lastError = String(error?.message || error).slice(0, 140);
        logger.warn({ err: error }, "WhatsApp session backup failed");
      });
    return saveChain;
  }

  return {
    enabled: true,
    status: () => ({ enabled: true, lastSavedAt, lastError }),
    scheduleSave,

    // Runs BEFORE useMultiFileAuthState touches the directory: it creates an
    // empty creds.json, which would otherwise read as "session present".
    async restoreIfMissing() {
      const credsPath = path.join(dir, "creds.json");
      if (fsSync.existsSync(credsPath) && fsSync.statSync(credsPath).size > 2) {
        return { restored: false, reason: "already-present" };
      }
      try {
        await ensureTable();
        const found = await pool.query(`SELECT payload FROM ${TABLE} WHERE slot = $1`, [base]);
        const payload = found.rows?.[0]?.payload;
        if (!payload || !payload.length) return { restored: false, reason: "no-backup" };
        await fs.mkdir(dir, { recursive: true });
        const tmp = path.join(parent, `.${base}.restore.tgz`);
        await fs.writeFile(tmp, Buffer.from(payload));
        try {
          await runFile("tar", ["-xzf", tmp, "-C", parent], { maxBuffer: MAX_BACKUP_BUFFER });
        } finally {
          await fs.rm(tmp, { force: true });
        }
        if (!fsSync.existsSync(credsPath)) throw new Error("backup extracted without creds.json");
        logger.info({ slot: base, bytes: payload.length }, "WhatsApp session restored from backup");
        return { restored: true, bytes: payload.length };
      } catch (error) {
        lastError = String(error?.message || error).slice(0, 140);
        logger.warn({ err: error }, "WhatsApp session restore failed — starting fresh");
        // A half-extracted directory would confuse Baileys — wipe it.
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
        return { restored: false, reason: lastError };
      }
    },

    async flush() {
      if (saveTimer) clearTimeout(saveTimer);
      saveTimer = null;
      await saveChain.catch(() => {});
      try { return await saveNow(); } catch (error) {
        lastError = String(error?.message || error).slice(0, 140);
        return { saved: false, reason: lastError };
      }
    },

    async close() {
      await this.flush();
      await pool.end().catch(() => {});
    }
  };
}
