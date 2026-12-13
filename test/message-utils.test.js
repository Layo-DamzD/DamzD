import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizeJid,
  numberFromJid,
  unwrapMessage,
  messageText,
  getMessageSender,
  formatCommandError,
  reportCommandFailure
} from "../lib/message-utils.js";

test("normalizes WhatsApp JIDs and device suffixes", () => {
  assert.equal(normalizeJid("2348012345678:4@s.whatsapp.net"), "2348012345678@s.whatsapp.net");
  assert.equal(numberFromJid("2348012345678:4@s.whatsapp.net"), "2348012345678");
});

test("unwraps supported message wrappers and extracts text", () => {
  const message = {
    ephemeralMessage: {
      message: {
        extendedTextMessage: { text: "  .ping  " }
      }
    }
  };
  assert.equal(messageText(message), ".ping");
  assert.deepEqual(unwrapMessage(message), {
    extendedTextMessage: { text: "  .ping  " }
  });
});

test("extracts image captions and sender identity", () => {
  assert.equal(messageText({ imageMessage: { caption: ".menu" } }), ".menu");
  assert.equal(
    getMessageSender(
      { key: { remoteJid: "group@g.us", participant: "2348012345678:2@s.whatsapp.net" } },
      {}
    ),
    "2348012345678@s.whatsapp.net"
  );
});

test("formatCommandError speaks the reason, keeps the generic line for mute errors", () => {
  assert.equal(
    formatCommandError(new Error("Voice-note transcription needs a free Whisper API key.\n1. Create one\n2. Add the key")),
    "❌ Voice-note transcription needs a free Whisper API key.\n1. Create one\n2. Add the key",
    "multi-line setup steps survive intact — numbered steps must stay steps"
  );
  assert.equal(
    formatCommandError(new Error("official spotify token failed (HTTP 400)")),
    "❌ official spotify token failed (HTTP 400)"
  );
  const capped = formatCommandError(new Error("x".repeat(500)));
  assert.ok(capped.length <= 322, "long traces are capped for the chat");
  assert.equal(
    formatCommandError(new Error("   ")),
    "❌ The command could not be completed. Please try again.",
    "whitespace-only messages fall back to the generic line"
  );
  assert.equal(
    formatCommandError(undefined),
    "❌ The command could not be completed. Please try again."
  );
});

test("reportCommandFailure: group failure → owner DM only, chat silent", async () => {
  const sent = [];
  const sock = { sendMessage: async (jid, content) => sent.push({ jid, text: content.text }) };
  const route = await reportCommandFailure({
    sock,
    config: { ownerNumbers: ["+234 801 234 5678"] },
    jid: "120363@g.us",
    commandName: "vn2text",
    error: new Error("Voice-note transcription needs a free Whisper API key.\n1. Create one at https://console.groq.com")
  });
  assert.equal(route, "owner-dm", "group failure routes to the owner's DM");
  assert.equal(sent.length, 1, "exactly ONE message — the DM; the group hears nothing but the ❌ reaction");
  assert.match(sent[0].jid, /^2348012345678@s\.whatsapp\.net$/, "digits-only owner number → proper WhatsApp jid");
  assert.match(sent[0].text, /⚠️ \.vn2text failed in 120363@g\.us/);
  assert.match(sent[0].text, /GROQ|Whisper/, "the DM carries the actionable reason");
});

test("reportCommandFailure: failure in the owner's own DM shows the reason in place", async () => {
  const sent = [];
  const sock = { sendMessage: async (jid, content) => sent.push({ jid, text: content.text }) };
  const ownerJid = "2348012345678@s.whatsapp.net";
  const route = await reportCommandFailure({
    sock,
    config: { ownerNumbers: ["2348012345678"] },
    jid: ownerJid,
    commandName: "song",
    error: new Error("I could not find that song anywhere.")
  });
  assert.equal(route, "chat", "owner's own DM → reply where it failed");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].jid, ownerJid);
  assert.match(sent[0].text, /❌ I could not find that song anywhere\./);
});

test("reportCommandFailure: no owner configured → falls back to the chat", async () => {
  const sent = [];
  const sock = { sendMessage: async (jid, content) => sent.push({ jid, text: content.text }) };
  const route = await reportCommandFailure({
    sock,
    config: { ownerNumbers: [] },
    jid: "120363@g.us",
    commandName: "song",
    error: new Error("boom")
  });
  assert.equal(route, "chat");
  assert.equal(sent[0].jid, "120363@g.us", "no owner → the chat still gets the reason");
});
