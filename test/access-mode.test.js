import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import {
  createAccessModeStore,
  getAccessMode,
  normalizeAccessMode,
  setAccessMode
} from "../src/damzd/access-mode.js";

test("normalizeAccessMode only ever answers public or private", () => {
  assert.equal(normalizeAccessMode("private"), "private");
  assert.equal(normalizeAccessMode("PRIVATE"), "private");
  assert.equal(normalizeAccessMode("public"), "public");
  assert.equal(normalizeAccessMode("garbage"), "public");
  assert.equal(normalizeAccessMode(""), "public");
});

test("the mode persists across store instances (Render restarts)", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "damzd-access-mode-"));
  const filePath = path.join(directory, "access-mode.json");
  try {
    const store = createAccessModeStore({ filePath, defaults: { mode: "public" } });
    assert.equal(await getAccessMode(store), "public");

    await setAccessMode("private", store);
    assert.equal(await getAccessMode(store), "private");
    await store.flush();

    const reopened = createAccessModeStore({ filePath, defaults: { mode: "public" } });
    assert.equal(await getAccessMode(reopened), "private");

    await setAccessMode("nonsense", reopened);
    assert.equal(await getAccessMode(reopened), "public");
    await reopened.flush();

    const saved = JSON.parse(await readFile(filePath, "utf8"));
    assert.equal(saved.mode, "public");
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
