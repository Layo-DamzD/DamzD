import test from "node:test";
import assert from "node:assert/strict";

import {
  normalizeJid,
  numberFromJid,
  unwrapMessage,
  messageText,
  getMessageSender,
  formatCommandError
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
