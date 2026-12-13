// WhatsApp session backup — the fix for Render's ephemeral disk. Every deploy
// wipes ./auth_info_baileys, which forced a fresh pairing after each push;
// WhatsApp caps NEW-DEVICE linkings per number per day, so repeated deploys
// eventually leave the dashboard unable to issue a code at all.
//
// Stores, in order of preference:
//   1. MongoDB (MONGODB_URI / MONGO_URL) — the owner's choice: Atlas M0 is
//      free FOREVER, unlike Render's Postgres which expires after 30 days.
//   2. Postgres (DATABASE_URL) — kept for anyone who already runs one.
//   3. Neither → clean no-op, the boot is never blocked.
// The paired auth directory is tarred into one blob and restored before
// Baileys touches the disk — deploys reconnect instead of re-pairing.
import { execFile } from "node:child_process";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { MongoClient } from "mongodb";
import { createDatabasePool } from "./database.js";

const runFile = promisify(execFile);
const SAVE_DEBOUNCE_MS = 30000;
const MAX_BACKUP_BUFFER = 64 * 1024 * 1024;
const PG_TABLE = "damzd_session_backup";
const MONGO_COLLECTION = "session_backups";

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

export function pickBackupStoreKind({ mongoUri, connectionString }) {
  if (/^mongodb(\+srv)?:\/\//i.test(String(mongoUri || "").trim())) return "mongodb";
  if (/^postgres(ql)?:\/\//i.test(String(connectionString || "").trim())) return "postgres";
  return "none";
}

// The storage backends. One interface each: ensureReady(), save(slot, payload),
// load(slot) → Buffer|null, close().
export function createMongoStore({ uri, logger, clientFactory }) {
  const dbName = (() => {
    try { return new URL(uri).pathname.replace(/^\/+/, "").split("?")[0] || "damzd"; }
    catch { return "damzd"; }
  })();
  const client = clientFactory
    ? clientFactory(uri)
    : new MongoClient(uri, {
        serverSelectionTimeoutMS: 8000,
        maxPoolSize: 3,
        appName: "DamzD-session-backup"
      });
  let ready = null;

  function collection() {
    if (!ready) {
      ready = (async () => {
        await client.connect();
        await client.db(dbName)
          .collection(MONGO_COLLECTION)
          .createIndex({ slot: 1 }, { unique: true });
        logger.info({ db: dbName }, "MongoDB session backup ready");
      })().catch(error => {
        ready = null; // next call retries — Mongo may just be waking up
        throw error;
      });
    }
    return ready.then(() => client.db(dbName).collection(MONGO_COLLECTION));
  }

  return {
    kind: "mongodb",
    async ensureReady() { await collection(); },
    async save(slot, payload) {
      const col = await collection();
      await col.updateOne(
        { slot },
        { $set: { payload, updatedAt: new Date() } },
        { upsert: true }
      );
    },
    async load(slot) {
      const col = await collection();
      const doc = await col.findOne({ slot }, { projection: { payload: 1 } });
      return doc?.payload ? binaryToBuffer(doc.payload) : null;
    },
    async clear(slot) {
      const col = await collection();
      await col.deleteOne({ slot });
    },
    async close() { await client.close().catch(() => {}); }
  };
}

// bson v7 hands findOne results back as BSON Binary, and Buffer.from(Binary)
// SILENTLY produces an empty buffer (found the hard way against live Atlas —
// the doc was there, the bytes were not). Peel the real bytes out of the
// Binary's backing buffer ourselves; plain Buffers and Uint8Arrays pass through.
export function binaryToBuffer(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value && Buffer.isBuffer(value.buffer)) {
    const end = Math.min(Number(value.position) || value.buffer.length, value.buffer.length);
    return Buffer.from(value.buffer.subarray(0, end));
  }
  return Buffer.from(value);
}

function createPostgresStore({ poolFactory, connectionString, logger }) {
  const pool = (poolFactory || (() => createDatabasePool({ connectionString })))();
  if (!pool) return null;
  let tableReady = null;

  return {
    kind: "postgres",
    async ensureReady() {
      if (!tableReady) {
        tableReady = pool.query(
          `CREATE TABLE IF NOT EXISTS ${PG_TABLE} (
            slot TEXT PRIMARY KEY,
            payload BYTEA NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
          )`
        );
      }
      await tableReady;
    },
    async save(slot, payload) {
      await this.ensureReady();
      await pool.query(
        `INSERT INTO ${PG_TABLE} (slot, payload) VALUES ($1, $2)
         ON CONFLICT (slot) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
        [slot, payload]
      );
    },
    async load(slot) {
      await this.ensureReady();
      const found = await pool.query(`SELECT payload FROM ${PG_TABLE} WHERE slot = $1`, [slot]);
      return found.rows?.[0]?.payload ? Buffer.from(found.rows[0].payload) : null;
    },
    async clear(slot) {
      await this.ensureReady();
      await pool.query(`DELETE FROM ${PG_TABLE} WHERE slot = $1`, [slot]);
    },
    async close() { await pool.end().catch(() => {}); }
  };
}

function createBackupController({ store, sessionDirectory, logger }) {
  const dir = path.resolve(String(sessionDirectory || ""));
  const parent = path.dirname(dir);
  const base = path.basename(dir);
  let lastSavedAt = null;
  let lastError = "";
  let saveTimer = null;
  let saveChain = Promise.resolve();

  async function saveNow() {
    const credsPath = path.join(dir, "creds.json");
    if (!fsSync.existsSync(credsPath)) return { saved: false, reason: "no-session" };
    if (!isPairedCredsFile(credsPath)) return { saved: false, reason: "not-paired" };
    // encoding: "buffer" — a tarball through the default utf8 decoding is mush.
    const tarred = await runFile("tar", ["-czf", "-", "-C", parent, base], {
      maxBuffer: MAX_BACKUP_BUFFER,
      encoding: "buffer"
    });
    const payload = Buffer.from(tarred.stdout);
    if (!payload.length) throw new Error("tar produced an empty backup");
    await store.save(base, payload);
    lastSavedAt = Date.now();
    lastError = "";
    return { saved: true, bytes: payload.length };
  }

  return {
    enabled: true,
    kind: store.kind,
    status: () => ({ enabled: true, kind: store.kind, lastSavedAt, lastError }),
    scheduleSave() {
      if (saveTimer) clearTimeout(saveTimer);
      // Serialized trailing debounce: one tar+upsert at a time, 30s after the
      // last creds.update burst settles.
      saveChain = saveChain
        .then(() => new Promise(resolve => {
          saveTimer = setTimeout(resolve, SAVE_DEBOUNCE_MS);
        }))
        .then(() => saveNow())
        .then(result => {
          if (result.saved) logger.info({ bytes: result.bytes, slot: base, store: store.kind }, "WhatsApp session backed up");
        })
        .catch(error => {
          lastError = String(error?.message || error).slice(0, 140);
          logger.warn({ err: error }, "WhatsApp session backup failed");
        });
      return saveChain;
    },

    // Runs BEFORE useMultiFileAuthState touches the directory: it creates an
    // empty creds.json, which would otherwise read as "session present".
    async restoreIfMissing() {
      const credsPath = path.join(dir, "creds.json");
      if (fsSync.existsSync(credsPath) && fsSync.statSync(credsPath).size > 2) {
        return { restored: false, reason: "already-present" };
      }
      try {
        const payload = await store.load(base);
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
        logger.info({ slot: base, bytes: payload.length, store: store.kind }, "WhatsApp session restored from backup");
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

    // WhatsApp logged this device identity out server-side — the stored
    // tarball is provably dead and must NOT come back: restoring dead creds
    // would logout-loop forever. Burn both ends (Atlas doc + local dir) so
    // the next boot pairs fresh, and the fresh session overwrites the slot.
    async clear() {
      lastSavedAt = null;
      await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      try {
        await store.clear(base);
      } catch (error) {
        lastError = String(error?.message || error).slice(0, 140);
        logger.warn({ err: error, slot: base }, "WhatsApp session backup clear failed");
      }
    },

    async close() {
      await this.flush();
      await store.close();
    }
  };
}

function disabledBackup(kind) {
  return {
    enabled: false,
    kind,
    status: () => ({ enabled: false, kind, lastSavedAt: null, lastError: "" }),
    async restoreIfMissing() { return { restored: false, reason: "no-database" }; },
    scheduleSave() {},
    async flush() {},
    async clear() {},
    async close() {}
  };
}

export function createSessionBackup(options = {}) {
  const logger = options.logger || silentLogger();
  // Explicit "" wins over env (tests); undefined falls through to env.
  const mongoUri = String(options.mongoUri ?? process.env.MONGODB_URI ?? process.env.MONGO_URL ?? "").trim();
  const connectionString = String(options.connectionString ?? process.env.DATABASE_URL ?? "").trim();
  const kind = pickBackupStoreKind({ mongoUri, connectionString });

  if (kind === "none") return disabledBackup("none");

  let store;
  try {
    store = kind === "mongodb"
      ? createMongoStore({ uri: mongoUri, logger, clientFactory: options.clientFactory })
      : createPostgresStore({ poolFactory: options.poolFactory, connectionString, logger });
  } catch (error) {
    logger.warn({ err: error }, "Session backup store setup failed — continuing without backup");
    return disabledBackup(kind);
  }
  if (!store) return disabledBackup("none");

  return createBackupController({ store, sessionDirectory: options.sessionDirectory, logger });
}
