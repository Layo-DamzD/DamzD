import test from "node:test";
import assert from "node:assert/strict";

import {
  commandWordOf,
  isWarMedia,
  planWarReaction
} from "../src/damzd/botwar.js";

const CLAIM = { sender: "2348000000001", command: "song", at: 1000, taunted: false };

test("commandWordOf reads the word with or without the prefix", () => {
  assert.equal(commandWordOf(".song calm down", "."), "song");
  assert.equal(commandWordOf("song calm down", "."), "song");
  assert.equal(commandWordOf("hello there", "."), "hello");
  assert.equal(commandWordOf("", "."), "");
});

test("isWarMedia sees audio/document/image/video but not text", () => {
  assert.equal(isWarMedia({ audioMessage: {} }), true);
  assert.equal(isWarMedia({ documentWithCaptionMessage: {} }), true);
  assert.equal(isWarMedia({ conversation: "hi" }), false);
  assert.equal(isWarMedia(undefined), false);
});

test("a media command from any member is claimed", () => {
  assert.equal(planWarReaction({
    claim: null,
    sender: "2348000000002",
    fromMe: false,
    media: false,
    isCommand: true,
    command: "song",
    now: 2000
  }), "claim");
});

test("plain chatter and non-media commands are never claimed", () => {
  assert.equal(planWarReaction({
    claim: null,
    sender: "2348000000002",
    fromMe: false,
    media: false,
    isCommand: true,
    command: "kick",
    now: 2000
  }), null);
  assert.equal(planWarReaction({
    claim: CLAIM,
    sender: "2348000000002",
    fromMe: false,
    media: false,
    isCommand: false,
    command: "",
    now: 2000
  }), null);
});

test("a rival bot's media inside the window earns one taunt", () => {
  assert.equal(planWarReaction({
    claim: CLAIM,
    sender: "2348000000009",
    fromMe: false,
    media: true,
    isCommand: false,
    command: "",
    now: 1000 + 30_000
  }), "taunt");
});

test("the taunt fires once, not for the commander, not late, not for text", () => {
  const base = { claim: CLAIM, sender: "2348000000009", fromMe: false, media: true, isCommand: false, command: "" };
  assert.equal(planWarReaction({ ...base, now: 1000 + 91_000 }), null); // window over
  assert.equal(planWarReaction({ ...base, sender: "2348000000001", now: 2000 }), null); // commander himself
  assert.equal(planWarReaction({ ...base, media: false, now: 2000 }), null); // plain text
  assert.equal(planWarReaction({ ...base, fromMe: true, now: 2000 }), null); // our own send
  const taunted = planWarReaction({ ...base, claim: { ...CLAIM, taunted: true }, now: 2000 });
  assert.equal(taunted, null); // already clapped at
});
