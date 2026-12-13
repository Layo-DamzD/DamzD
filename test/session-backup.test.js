// The session backup — the fix for Render's ephemeral disk wiping the
// WhatsApp session on every deploy (which burned through WhatsApp's daily
// new-device pairing limit and left the dashboard unable to issue codes).
// Real tar, real temp dirs, a stub Postgres pool capturing the upserts.
import test from "node:test";
import assert from "node:assert/strict";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  createSessionBackup,
  createMongoStore,
  binaryToBuffer,
  isPairedCredsFile,
  pickBackupStoreKind
} from "../lib/session-backup.js";

async function tmpDir(label) {
  return fs.mkdtemp(path.join(os.tmpdir(), "damzd-backup-" + label + "-"));
}

function pairedCreds() {
  return JSON.stringify({
    registered: true,
    noiseKey: { private: "k" },
    encKeyPrivate: "enc"
  });
}

test("isPairedCredsFile: only a real session counts as worth backing up", async () => {
  const dir = await tmpDir("creds");
  const p = path.join(dir, "creds.json");
  await fs.writeFile(p, JSON.stringify({ registered: false }));
  assert.equal(isPairedCredsFile(p), false, "unpaired Baileys init creds are not a session");
  await fs.writeFile(p, pairedCreds());
  assert.equal(isPairedCredsFile(p), true, "registered creds are a session");
  await fs.writeFile(p, JSON.stringify({ registered: false, encKeyPrivate: "x" }));
  assert.equal(isPairedCredsFile(p), true, "enc keys present → usable session even pre-flag");
  await fs.writeFile(p, "{broken");
  assert.equal(isPairedCredsFile(p), false, "corrupt creds never count");
  assert.equal(isPairedCredsFile(path.join(dir, "missing.json")), false);
});

function stubPool() {
  const stored = new Map();
  return {
    queries: [],
    async query(sql, params) {
      this.queries.push({ sql, params });
      if (/CREATE TABLE/.test(sql)) return { rows: [] };
      if (/INSERT INTO/.test(sql)) {
        stored.set(params[0], Buffer.from(params[1]));
        return { rows: [] };
      }
      if (/SELECT payload/.test(sql)) {
        const payload = stored.get(params[0]);
        return { rows: payload ? [{ payload }] : [] };
      }
      return { rows: [] };
    },
    async end() {}
  };
}

test("save → wipe → restore round-trip through a (stub) Postgres pool", async () => {
  const parent = await tmpDir("parent");
  const dir = path.join(parent, "auth_info_baileys");
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, "creds.json"), pairedCreds());
  await fs.writeFile(path.join(dir, "session-XYZ.json"), JSON.stringify({ secret: 1 }));

  const pool = stubPool();
  const backup = createSessionBackup({
    sessionDirectory: dir,
    mongoUri: "",
    connectionString: "postgres://stub",
    poolFactory: () => pool
  });
  assert.equal(backup.enabled, true, "pool present → backup enabled");

  const saved = await backup.flush();
  assert.equal(saved.saved, true, "paired session is backed up");
  assert.ok(saved.bytes > 100, "payload carries real bytes");
  const upsert = pool.queries.find(q => /INSERT INTO/.test(q.sql));
  assert.equal(upsert.params[0], "auth_info_baileys", "slot is the session dir name");

  // Simulate the deploy: destroy the local directory entirely.
  await fs.rm(dir, { recursive: true, force: true });

  const restored = await backup.restoreIfMissing();
  assert.equal(restored.restored, true, "missing session is restored from the backup");
  assert.equal(
    await fs.readFile(path.join(dir, "session-XYZ.json"), "utf8"),
    JSON.stringify({ secret: 1 }),
    "every session file comes back"
  );
  assert.equal(isPairedCredsFile(path.join(dir, "creds.json")), true, "creds come back paired");
  await backup.close();
});

test("restore never clobbers a live session, and refuses to save unpaired state", async () => {
  const parent = await tmpDir("parent2");
  const dir = path.join(parent, "auth_info_baileys");
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, "creds.json"), pairedCreds());

  const pool = stubPool();
  const backup = createSessionBackup({
    sessionDirectory: dir,
    mongoUri: "",
    connectionString: "postgres://stub",
    poolFactory: () => pool
  });
  const present = await backup.restoreIfMissing();
  assert.equal(present.restored, false, "existing creds.json is left alone");
  assert.equal(present.reason, "already-present");

  const unpaired = path.join(parent, "unpaired");
  await fs.mkdir(unpaired);
  await fs.writeFile(path.join(unpaired, "creds.json"), JSON.stringify({ registered: false }));
  const backup2 = createSessionBackup({
    sessionDirectory: unpaired,
    mongoUri: "",
    connectionString: "postgres://stub",
    poolFactory: () => stubPool()
  });
  const result = await backup2.flush();
  assert.equal(result.saved, false, "unpaired creds are never backed up");
  assert.equal(result.reason, "not-paired");
  await backup.close();
  await backup2.close();
});

test("no DATABASE_URL → clean no-op, boot never blocked", async () => {
  const dir = await tmpDir("nodb");
  const backup = createSessionBackup({ sessionDirectory: dir, connectionString: "" });
  assert.equal(backup.enabled, false);
  const restored = await backup.restoreIfMissing();
  assert.deepEqual(restored, { restored: false, reason: "no-database" });
  backup.scheduleSave();
  await backup.flush();
  await backup.close();
});

test("a failed restore wipes the half-extracted dir so Baileys starts fresh", async () => {
  const parent = await tmpDir("parent3");
  const dir = path.join(parent, "auth_info_baileys");
  const pool = stubPool();
  pool.query = async sql => {
    if (/SELECT payload/.test(sql)) return { rows: [{ payload: Buffer.from("not a tarball") }] };
    return { rows: [] };
  };
  const backup = createSessionBackup({
    sessionDirectory: dir,
    mongoUri: "",
    connectionString: "postgres://stub",
    poolFactory: () => pool
  });
  const restored = await backup.restoreIfMissing();
  assert.equal(restored.restored, false, "garbage payload refuses to restore");
  assert.equal(fsSync.existsSync(dir), false, "partial extraction is cleaned up");
});

test("store selection: MongoDB wins when set, Postgres is the fallback, none is honest", () => {
  assert.equal(pickBackupStoreKind({ mongoUri: "mongodb+srv://u:p@cluster0.x.mongodb.net/damzd" }), "mongodb");
  assert.equal(pickBackupStoreKind({ mongoUri: "mongodb://localhost:27017/damzd" }), "mongodb");
  assert.equal(pickBackupStoreKind({ connectionString: "postgresql://u:p@host/db" }), "postgres");
  assert.equal(pickBackupStoreKind({ connectionString: "postgres://u:p@host/db" }), "postgres");
  // Both set → MongoDB, the never-expires store, is the owner's choice.
  assert.equal(pickBackupStoreKind({ mongoUri: "mongodb://x", connectionString: "postgres://y" }), "mongodb");
  assert.equal(pickBackupStoreKind({ mongoUri: "", connectionString: "" }), "none");
  assert.equal(pickBackupStoreKind({ mongoUri: "  ", connectionString: "mysql://nope" }), "none", "unknown schemes are refused");
});

function stubMongoClient() {
  const docs = new Map();
  const col = {
    indexes: [],
    async createIndex(spec, opts) { this.indexes.push({ spec, opts }); return "slot_1"; },
    async updateOne(filter, update) {
      const slot = filter.slot;
      const existing = docs.get(slot);
      docs.set(slot, { slot, payload: update.$set.payload, updatedAt: update.$set.updatedAt });
      return { matchedCount: existing ? 1 : 0, modifiedCount: existing ? 1 : 0, upsertedCount: existing ? 0 : 1 };
    },
    async findOne(filter) {
      return docs.get(filter.slot) || null;
    },
    async deleteOne(filter) {
      const had = docs.delete(filter.slot);
      return { deletedCount: had ? 1 : 0 };
    }
  };
  return {
    async connect() {},
    db() {
      return { collection: () => col };
    },
    async close() {},
    _col: col,
    _docs: docs
  };
}

test("save → wipe → restore round-trip through MongoDB (the owner's store)", async () => {
  const parent = await tmpDir("mongoparent");
  const dir = path.join(parent, "auth_info_baileys");
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, "creds.json"), pairedCreds());
  await fs.writeFile(path.join(dir, "session-MONGO.json"), JSON.stringify({ mongo: true }));

  const client = stubMongoClient();
  const backup = createSessionBackup({
    sessionDirectory: dir,
    mongoUri: "mongodb+srv://u:p@cluster0.x.mongodb.net/damzd",
    connectionString: "",
    clientFactory: () => client
  });
  assert.equal(backup.enabled, true, "Mongo URI → backup enabled");
  assert.equal(backup.kind, "mongodb");
  assert.deepEqual(backup.status(), { enabled: true, kind: "mongodb", lastSavedAt: null, lastError: "" });

  const saved = await backup.flush();
  assert.equal(saved.saved, true, "paired session lands in Mongo");
  assert.ok(saved.bytes > 100);
  assert.ok(client._col.indexes.some(i => i.spec.slot === 1 && i.opts.unique), "unique slot index exists");
  assert.equal(client._docs.get("auth_info_baileys").slot, "auth_info_baileys", "one doc per session slot");

  await fs.rm(dir, { recursive: true, force: true });
  const restored = await backup.restoreIfMissing();
  assert.equal(restored.restored, true, "deploy-wiped session comes back from Mongo");
  assert.equal(
    await fs.readFile(path.join(dir, "session-MONGO.json"), "utf8"),
    JSON.stringify({ mongo: true })
  );
  assert.ok(backup.status().lastSavedAt, "status carries the save time");
  await backup.close();
});

test("Mongo connection failure degrades to a fresh start, never blocks the boot", async () => {
  const parent = await tmpDir("mongofail");
  const dir = path.join(parent, "auth_info_baileys");
  const client = stubMongoClient();
  client.connect = async () => { throw new Error("ETIMEDOUT server selection"); };
  const backup = createSessionBackup({
    sessionDirectory: dir,
    mongoUri: "mongodb://down-host:27017/damzd",
    connectionString: "",
    clientFactory: () => client
  });
  const restored = await backup.restoreIfMissing();
  assert.equal(restored.restored, false, "unreachable Mongo → start fresh");
  assert.match(restored.reason, /ETIMEDOUT/);
  assert.ok(backup.status().lastError.includes("ETIMEDOUT"), "status surfaces the failure");
  await backup.close();
});

test("binaryToBuffer: the live Atlas shape round-trips byte for byte", () => {
  const bytes = Buffer.from("\x1f\x8b\x08tarball-ish payload", "latin1");
  assert.ok(Buffer.isBuffer(binaryToBuffer(bytes)), "plain Buffer passes through");
  assert.equal(binaryToBuffer(bytes).toString(), bytes.toString(), "no conversion loss");

  // The exact BSON Binary shape live Atlas returned: { buffer, position }.
  const backing = Buffer.concat([bytes, Buffer.alloc(64, 0xEE)]); // oversized backing
  const binary = { buffer: backing, position: bytes.length };
  const out = binaryToBuffer(binary);
  assert.equal(out.length, bytes.length, "only the USED bytes survive (position, not the backing)");
  assert.equal(out.toString(), bytes.toString(), "bytes identical");
  assert.equal(binaryToBuffer(Buffer.from("x")).toString(), "x", "simple case stays simple");
});

// The bug that bit the live cluster: Buffer.from(Binary) silently produced a
// ZERO-byte buffer, so load() honestly reported "no-backup" for a doc that was
// there. This stub stores the payload in the Binary shape Atlas actually uses.
function stubMongoClientBinaryShape() {
  const docs = new Map();
  const col = {
    async createIndex() { return "slot_1"; },
    async updateOne(filter, update) {
      const payload = Buffer.from(update.$set.payload);
      // Store it the way bson deserialization hands it back on Atlas.
      docs.set(filter.slot, { slot: filter.slot, payload: { buffer: Buffer.concat([payload, Buffer.alloc(16, 0xFF)]), position: payload.length } });
      return { upsertedCount: 1 };
    },
    async findOne(filter) { return docs.get(filter.slot) || null; }
  };
  return {
    async connect() {},
    db() { return { collection: () => col }; },
    async close() {}
  };
}

test("save → restore round-trip when findOne returns BSON-Binary-shaped payloads (live Atlas)", async () => {
  const parent = await tmpDir("mongobinary");
  const dir = path.join(parent, "auth_info_baileys");
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, "creds.json"), pairedCreds());
  await fs.writeFile(path.join(dir, "session-BIN.json"), JSON.stringify({ shape: "binary" }));

  const backup = createSessionBackup({
    sessionDirectory: dir,
    mongoUri: "mongodb+srv://u:p@cluster0.x.mongodb.net/damzd",
    connectionString: "",
    clientFactory: () => stubMongoClientBinaryShape()
  });
  assert.equal((await backup.flush()).saved, true, "save lands as before");

  await fs.rm(dir, { recursive: true, force: true });
  const restored = await backup.restoreIfMissing();
  assert.equal(restored.restored, true, "Binary-shaped payloads restore — no more phantom no-backup");
  assert.equal(
    await fs.readFile(path.join(dir, "session-BIN.json"), "utf8"),
    JSON.stringify({ shape: "binary" })
  );
  await backup.close();
});

// v2.6.9: WhatsApp logged the device out server-side → the stored backup is
// provably dead and must burn (Atlas doc + local dir), or a stale identity
// would restore-loop into endless logouts. The fresh pair overwrites the slot.
test("clear() burns the dead backup: Atlas doc gone, local dir gone, next restore says no-backup", async () => {
  const parent = await tmpDir("burnparent");
  const dir = path.join(parent, "auth_info_baileys");
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, "creds.json"), pairedCreds());

  const client = stubMongoClient();
  const backup = createSessionBackup({
    sessionDirectory: dir,
    mongoUri: "mongodb+srv://u:p@cluster0.x.mongodb.net/damzd",
    connectionString: "",
    clientFactory: () => client
  });
  assert.equal((await backup.flush()).saved, true, "save lands first");
  assert.equal(client._docs.size, 1, "one doc in Atlas");

  const statusBefore = backup.status();
  assert.ok(statusBefore.lastSavedAt, "lastSavedAt was set by the save");

  await backup.clear();
  assert.equal(client._docs.size, 0, "Atlas doc deleted — dead identity cannot resurrect");
  assert.ok(!fsSync.existsSync(dir), "local session dir wiped");
  assert.equal(backup.status().lastSavedAt, null, "status resets");

  const after = await backup.restoreIfMissing();
  assert.equal(after.restored, false, "nothing to restore after the burn");
  assert.equal(after.reason, "no-backup");
  await backup.close();
});

test("disabledBackup.clear() is a no-op (no Mongo configured)", async () => {
  const parent = await tmpDir("burndisabled");
  const dir = path.join(parent, "auth_info_baileys");
  await fs.mkdir(dir);
  await fs.writeFile(path.join(dir, "creds.json"), pairedCreds());
  const backup = createSessionBackup({ sessionDirectory: dir, connectionString: "", mongoUri: "" });
  await backup.clear(); // must not throw, must not touch the dir
  assert.ok(fsSync.existsSync(path.join(dir, "creds.json")), "disabled backup leaves the session alone");
});
