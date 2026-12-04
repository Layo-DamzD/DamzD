// The execution-feedback reactions, the auto-extract pipeline and the session
// manager's pure rules — the v2.6.0 owner requests (feedback is emoji now,
// Batman-style: the face stickers are retired).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { feedbackAllowed, failureFeedbackTarget, reactResult } from "../lib/reaction-feedback.js";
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

test("failure reactions only speak in the owner's own DM", () => {
  const config = { ownerNumber: "2347087299884" };
  const ownerJid = "2347087299884@s.whatsapp.net";
  assert.equal(failureFeedbackTarget(ownerJid, config), ownerJid);
  assert.equal(failureFeedbackTarget("120363020@g.us", config), "", "groups never see failures");
  assert.equal(failureFeedbackTarget("2348012345678@s.whatsapp.net", config), "", "other DMs never see failures");
  assert.equal(failureFeedbackTarget(ownerJid, {}), "", "no owner number, no failure reaction");
});

test("reactResult reacts ✅ on the command and ❌ only in the owner's DM", async () => {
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
    sock, jid: "2348012345678@s.whatsapp.net", msg,
    config: { ownerNumber: "2347000000000" }, commandName: "menu"
  }, false);
  assert.equal(sends.length, 1, "failure outside the owner DM is silent");

  await reactResult({
    sock, jid: "2347000000000@s.whatsapp.net", msg,
    config: { ownerNumber: "2347000000000" }, commandName: "menu"
  }, false);
  assert.equal(sends.length, 2, "failure in the owner DM → ❌");
  assert.equal(sends[1].content.react.text, "❌");
  assert.equal(sends[1].content.react.key.id, "cmd1");

  await reactResult({ sock, jid: msg.key.remoteJid, msg, config: {}, commandName: "ggs" }, true);
  assert.equal(sends.length, 2, ".ggs is excluded from the branded feedback");

  await reactResult({ sock, jid: msg.key.remoteJid, config: {}, commandName: "menu" }, true);
  assert.equal(sends.length, 2, "no quoted message object → no-op");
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
