// The execution-feedback reactions, the auto-extract pipeline and the session
// manager's pure rules — the v2.6.0 owner requests (feedback is emoji now,
// Batman-style: the face stickers are retired).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { feedbackAllowed, reactResult, reactProgress, reactGgs } from "../lib/reaction-feedback.js";
import {
  shouldAutoExtract,
  autoExtractChatLabel,
  describeAutoExtractSource
} from "../src/damzd/autoextract.js";
import {
  normalizeSessionNumber,
  isValidSessionNumber,
  canAcceptSession,
  connectSession,
  banSession,
  unbanSession
} from "../src/session-manager.js";
import { loadCommands } from "../handlers/command-loader.js";

const here = path.dirname(fileURLToPath(import.meta.url));

test("the delivery sticker asset still ships (used outside feedback)", () => {
  const buffer = fs.readFileSync(path.join(here, "../assets", "delivery-sticker.webp"));
  assert.ok(buffer.length > 1000, "delivery-sticker.webp should carry real pixels");
  assert.equal(buffer.slice(0, 4).toString("ascii"), "RIFF", "RIFF container");
  assert.equal(buffer.slice(8, 12).toString("ascii"), "WEBP", "webp");
});

test("feedback gates: .ggs never takes the branded reaction, the switch can turn it off", () => {
  assert.equal(feedbackAllowed({}, "menu"), true);
  assert.equal(feedbackAllowed({ reactionFeedback: false }, "menu"), false);
  assert.equal(feedbackAllowed({}, "ggs"), false, ".ggs keeps its plain 👍");
  assert.equal(feedbackAllowed({}, "gg"), false, ".gg is a .ggs alias");
  assert.equal(feedbackAllowed({}, ""), true);
});

test("reactResult reacts ✅ on the command and ❌ in the same chat (Batman-style)", async () => {
  const sends = [];
  const sock = { sendMessage: async (jid, content, options) => { sends.push({ jid, content, options }); } };
  const msg = { key: { id: "cmd1", remoteJid: "2348012345678@s.whatsapp.net" }, message: { conversation: ".menu" } };

  await reactResult({ sock, jid: msg.key.remoteJid, msg, config: {}, commandName: "menu" }, true);
  assert.equal(sends.length, 1, "success → ✅ in the chat that ran the command");
  assert.equal(sends[0].content.react.text, "✅");
  assert.equal(sends[0].content.react.key.id, "cmd1", "the reaction lands on the command message");
  assert.equal(sends[0].jid, msg.key.remoteJid);
  assert.equal(sends[0].options, undefined, "reactions need no quoting");

  await reactResult({
    sock, jid: "120363020@g.us", msg,
    config: { ownerNumber: "2347000000000" }, commandName: "menu"
  }, false);
  assert.equal(sends.length, 2, "failure reacts ❌ in the SAME chat, groups included (Batman-md song.js/spam.js)");
  assert.equal(sends[1].content.react.text, "❌");
  assert.equal(sends[1].jid, "120363020@g.us");
  assert.equal(sends[1].content.react.key.id, "cmd1");

  await reactResult({ sock, jid: msg.key.remoteJid, msg, config: {}, commandName: "ggs" }, true);
  assert.equal(sends.length, 2, ".ggs is excluded from the branded feedback");

  await reactResult({ sock, jid: msg.key.remoteJid, config: {}, commandName: "menu" }, true);
  assert.equal(sends.length, 2, "no quoted message object → no-op");
});

test("reactProgress rides the Batman song lifecycle and honours the same gates", async () => {
  const sends = [];
  const sock = { sendMessage: async (jid, content) => { sends.push({ jid, content }); } };
  const ctx = {
    sock, jid: "120363020@g.us", config: {}, commandName: "song",
    msg: { key: { id: "song1", remoteJid: "120363020@g.us" } }
  };
  for (const emoji of ["🔍", "⏳", "📥"]) {
    await reactProgress(ctx, emoji);
  }
  assert.equal(sends.length, 3, "search → work → deliver, three reactions");
  assert.deepEqual(sends.map(s => s.content.react.text), ["🔍", "⏳", "📥"]);
  assert.equal(sends[2].content.react.key.id, "song1", "each reaction lands on the command message");

  await reactProgress({ ...ctx, config: { reactionFeedback: false } }, "🔍");
  await reactProgress({ ...ctx, commandName: "ggs" }, "🔍");
  await reactProgress({ ...ctx, msg: undefined }, "🔍");
  await reactProgress(ctx, "");
  assert.equal(sends.length, 3, "switch off, .ggs, missing message and empty emoji are all no-ops");
});

test("auto-extract gates: the switch, the owner's own sends, malformed keys", () => {
  const msg = { key: { id: "M1", remoteJid: "2348012345678@s.whatsapp.net", fromMe: false } };
  assert.equal(shouldAutoExtract(msg, {}), true);
  assert.equal(shouldAutoExtract(msg, { autoViewOnce: false }), false, "the switch turns it off");
  assert.equal(shouldAutoExtract({ ...msg, key: { ...msg.key, fromMe: true } }, {}), false, "owner's own sends stay put");
  assert.equal(shouldAutoExtract({ key: {} }, {}), false);
  assert.equal(shouldAutoExtract(null, {}), false);
});

test("the caption resolves real numbers and labels groups", async () => {
  assert.equal(autoExtractChatLabel("120363020@g.us"), "a group");
  assert.equal(autoExtractChatLabel("2348012345678@s.whatsapp.net"), "");
  const source = await describeAutoExtractSource({}, { sender: "2348012345678@s.whatsapp.net" }, "120363020@g.us");
  assert.equal(source, "+2348012345678 · in a group");
  const dm = await describeAutoExtractSource({}, { sender: "" }, "2347087299884@s.whatsapp.net");
  assert.equal(dm, "+2347087299884");
  const hidden = await describeAutoExtractSource({}, { sender: "123456@lid" }, "120363020@g.us");
  assert.equal(hidden, "a hidden number · in a group", "unresolvable LID falls back honestly");
});

test("session numbers normalize and the slot cap gates", () => {
  assert.equal(normalizeSessionNumber("08012345678"), "2348012345678");
  assert.equal(normalizeSessionNumber("+234 801 234 5678"), "2348012345678");
  assert.equal(normalizeSessionNumber("2348012345678"), "2348012345678");
  assert.equal(isValidSessionNumber("2348012345678"), true);
  assert.equal(isValidSessionNumber("123"), false);
  assert.equal(canAcceptSession(0, 2), true);
  assert.equal(canAcceptSession(2, 2), false);
  assert.equal(canAcceptSession(0, 0), false);
});

test("session admin refuses to run before the manager is initialized", async () => {
  const result = await connectSession("08012345678");
  assert.equal(result.ok, false);
  assert.match(result.error, /session manager is not running/);
  assert.equal((await banSession("08012345678")).ok, false);
  assert.equal((await unbanSession("08012345678")).ok, false);
});

test("the sessions admin commands are registered", async () => {
  const { lookup } = await loadCommands();
  for (const name of ["sessions", "ban", "unban"]) {
    assert.ok(lookup.has(name), "." + name + " must be registered");
  }
});

// v2.7.0 — the owner's field report: "typing ggs does not even react thumbs
// up to it". .ggs is excluded from the generic ✅/❌ machinery, so it must
// run its own quiet lifecycle on the command message: 🔍 hunt start, 👍 save
// landed, ❌ WhatsApp held the bytes back. Gated only by the global kill
// switch (reactionFeedback === false), never by the ggs exclusion.
test("reactGgs: fires the lifecycle reaction on the command message", async () => {
  const sent = [];
  const ctx = {
    sock: { sendMessage: async (jid, c) => sent.push({ jid, react: c.react?.text }) },
    msg: { key: { id: "CMD1" } },
    jid: "2348012345678@s.whatsapp.net",
    config: {}
  };
  await reactGgs(ctx, "🔍");
  await reactGgs(ctx, "👍");
  await reactGgs(ctx, "❌");
  assert.deepEqual(sent, [
    { jid: "2348012345678@s.whatsapp.net", react: "🔍" },
    { jid: "2348012345678@s.whatsapp.net", react: "👍" },
    { jid: "2348012345678@s.whatsapp.net", react: "❌" }
  ]);
});

test("reactGgs: global kill switch (reactionFeedback === false) silences it", async () => {
  const sent = [];
  const ctx = {
    sock: { sendMessage: async (jid, c) => sent.push(c.react?.text) },
    msg: { key: { id: "CMD2" } },
    jid: "2348012345678@s.whatsapp.net",
    config: { reactionFeedback: false }
  };
  await reactGgs(ctx, "🔍");
  assert.equal(sent.length, 0);
});

test("reactGgs: never throws on a stub ctx — cosmetic, never breaks the flow", async () => {
  await reactGgs(null, "🔍");
  await reactGgs({ sock: null, msg: null, jid: null }, "👍");
  await reactGgs({ sock: { sendMessage: async () => { throw new Error("offline"); } }, msg: { key: {} }, jid: "x@s.whatsapp.net", config: {} }, "❌");
});

test("ggs stays excluded from the generic ✅/❌ feedback (unchanged contract)", () => {
  assert.equal(feedbackAllowed({}, "ggs"), false);
  assert.equal(feedbackAllowed({}, "gg"), false);
  assert.equal(feedbackAllowed({}, "song"), true);
});
